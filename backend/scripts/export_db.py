"""Export cleaned ISL 2021/22 StatsBomb Open Data + analytics models to SQLite.

Run from repo root using the research venv (which has mplsoccer, scipy, scikit-learn):
    .venv/Scripts/python.exe backend/scripts/export_db.py
"""

from __future__ import annotations

import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from mplsoccer import Sbopen
from scipy.spatial import ConvexHull, QhullError
from sklearn.calibration import calibration_curve
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score
from sklearn.model_selection import GroupKFold, GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

REPO_ROOT = Path(__file__).resolve().parents[2]
DB_PATH = REPO_ROOT / "backend" / "data" / "isl.db"

COMPETITION_ID = 1238
SEASON_ID = 108
NX, NY = 12, 8


def to_bins(x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    cx = np.clip((x / 120.0 * NX).astype(int), 0, NX - 1)
    cy = np.clip((y / 80.0 * NY).astype(int), 0, NY - 1)
    return cy, cx


def make_xg_features(df: pd.DataFrame) -> pd.DataFrame:
    dx = 120.0 - df["x"].to_numpy(dtype=float)
    dy = df["y"].to_numpy(dtype=float) - 40.0
    dist = np.sqrt(dx**2 + dy**2)
    ang = np.arctan2(8.0 * dx, dx**2 + dy**2 - 16.0)
    ang = np.where(ang < 0, ang + np.pi, ang)
    return pd.DataFrame(
        {
            "distance": dist,
            "angle": ang,
            "is_header": (df["body_part_name"] == "Head").astype(int),
            "is_open_play": (df["sub_type_name"] == "Open Play").astype(int),
            "under_pressure": df["under_pressure"].eq(True).astype(int),
            "first_time": df["shot_first_time"].eq(True).astype(int),
            "one_on_one": df["shot_one_on_one"].eq(True).astype(int),
        },
        index=df.index,
    )


def compute_network_centrality(pass_df: pd.DataFrame) -> float:
    if pass_df.empty:
        return 0.0
    counts = pd.concat([pass_df["player_name"], pass_df["pass_recipient_name"]]).value_counts()
    if len(counts) <= 1 or counts.sum() == 0:
        return 0.0
    p_max = counts.max()
    return float((p_max - counts).sum() / (len(counts) * counts.sum()))


def main() -> None:
    print("Fetching ISL 2021/22 matches from StatsBomb Open Data...")
    parser = Sbopen()
    matches_raw = parser.match(competition_id=COMPETITION_ID, season_id=SEASON_ID).sort_values("match_date")

    team_map: dict[int, str] = {}
    for _, row in matches_raw.iterrows():
        team_map[int(row["home_team_id"])] = str(row["home_team_name"])
        team_map[int(row["away_team_id"])] = str(row["away_team_name"])
    # Fix historical club rebrand IDs
    team_map[7282] = "Mohun Bagan SG"
    team_map[7289] = "Hyderabad (SC Delhi)"

    def fetch_match(mid: int):
        ev, _, _, tac = parser.event(mid)
        return ev, tac

    print(f"Downloading {len(matches_raw)} match event streams...")
    with ThreadPoolExecutor(max_workers=12) as executor:
        results = list(executor.map(fetch_match, matches_raw["match_id"].tolist()))

    events_raw = pd.concat([r[0] for r in results], ignore_index=True)
    tactics_all = pd.concat([r[1] for r in results], ignore_index=True)

    # Filter out penalty shootouts (period == 5)
    events = events_raw[events_raw["period"] < 5].copy()
    events["team_name"] = events["team_id"].map(team_map)
    events["possession_team_name"] = events["possession_team_id"].map(team_map)

    # 1. Matches table
    matches_df = pd.DataFrame(
        {
            "match_id": matches_raw["match_id"].astype(int),
            "match_date": pd.to_datetime(matches_raw["match_date"]).dt.strftime("%Y-%m-%d"),
            "kick_off": matches_raw["kick_off"].astype(str),
            "competition_stage": matches_raw["competition_stage_name"].astype(str),
            "match_week": matches_raw["match_week"].astype(int),
            "home_team": matches_raw["home_team_id"].map(team_map),
            "away_team": matches_raw["away_team_id"].map(team_map),
            "home_score": matches_raw["home_score"].astype(int),
            "away_score": matches_raw["away_score"].astype(int),
            "stadium": matches_raw["stadium_name"].fillna("Unknown").astype(str),
            "home_manager": matches_raw["home_team_managers_name"].fillna("Unknown").astype(str),
            "away_manager": matches_raw["away_team_managers_name"].fillna("Unknown").astype(str),
        }
    )

    match_lookup = matches_df.set_index("match_id")[["home_team", "away_team", "home_score", "away_score"]].to_dict("index")

    # 2. Expected Threat (12x8 Markov grid)
    passes = events[events["type_name"] == "Pass"].copy()
    passes["success"] = passes["outcome_name"].isna()
    carries = events[events["type_name"] == "Carry"].copy()
    carries["success"] = True
    moves = pd.concat([passes, carries], ignore_index=True)

    shots_np = events[(events["type_name"] == "Shot") & (events["sub_type_name"] != "Penalty")].copy()
    shots_np["is_goal"] = (shots_np["outcome_name"] == "Goal").astype(int)

    mr, mc = to_bins(moves["x"].to_numpy(), moves["y"].to_numpy())
    er, ec = to_bins(moves["end_x"].to_numpy(), moves["end_y"].to_numpy())
    sr, sc = to_bins(shots_np["x"].to_numpy(), shots_np["y"].to_numpy())
    moves["sr"], moves["sc"], moves["er"], moves["ec"] = mr, mc, er, ec

    move_counts = np.zeros((NY, NX))
    shot_counts = np.zeros((NY, NX))
    goal_counts = np.zeros((NY, NX))
    np.add.at(move_counts, (mr, mc), 1)
    np.add.at(shot_counts, (sr, sc), 1)
    np.add.at(goal_counts, (sr, sc), shots_np["is_goal"].to_numpy())

    tot = move_counts + shot_counts
    shoot_prob = np.divide(shot_counts, tot, out=np.zeros_like(shot_counts), where=tot > 0)
    move_prob = np.divide(move_counts, tot, out=np.zeros_like(move_counts), where=tot > 0)
    prior_goal = float(shots_np["is_goal"].mean())
    goal_prob = np.where(shot_counts > 0, (goal_counts + 10.0 * prior_goal) / (shot_counts + 10.0), 0.0)

    T = np.zeros((NY * NX, NY * NX))
    succ_moves = moves[moves["success"]].copy()
    s_idx = succ_moves["sr"].to_numpy() * NX + succ_moves["sc"].to_numpy()
    e_idx = succ_moves["er"].to_numpy() * NX + succ_moves["ec"].to_numpy()
    np.add.at(T, (s_idx, e_idx), 1)
    T = np.divide(T, move_counts.ravel()[:, None], out=np.zeros_like(T), where=move_counts.ravel()[:, None] > 0)

    V = np.zeros(NY * NX)
    for _ in range(15):
        V = (shoot_prob * goal_prob).ravel() + move_prob.ravel() * (T @ V)
    xT_grid = V.reshape(NY, NX)

    succ_moves["xt_delta"] = xT_grid[succ_moves["er"], succ_moves["ec"]] - xT_grid[succ_moves["sr"], succ_moves["sc"]]
    succ_moves["xt_pos"] = succ_moves["xt_delta"].clip(lower=0.0)
    xt_by_event_id = succ_moves.set_index("id")["xt_pos"].to_dict()
    events["xt_value"] = events["id"].map(xt_by_event_id).fillna(0.0)

    xt_rows = []
    for r in range(NY):
        for c in range(NX):
            xt_rows.append(
                {
                    "row_idx": r,
                    "col_idx": c,
                    "x_min": c * (120.0 / NX),
                    "x_max": (c + 1) * (120.0 / NX),
                    "y_min": r * (80.0 / NY),
                    "y_max": (r + 1) * (80.0 / NY),
                    "shoot_prob": float(shoot_prob[r, c]),
                    "move_prob": float(move_prob[r, c]),
                    "goal_prob": float(goal_prob[r, c]),
                    "xt_value": float(xT_grid[r, c]),
                    "move_count": int(move_counts[r, c]),
                    "shot_count": int(shot_counts[r, c]),
                    "goal_count": int(goal_counts[r, c]),
                }
            )
    xt_grid_df = pd.DataFrame(xt_rows)

    # 3. Calibrated Logistic xG Model (out-of-sample benchmark + 5-fold OOF predictions)
    X_np = make_xg_features(shots_np)
    y_np = shots_np["is_goal"].to_numpy()
    groups_np = shots_np["match_id"].to_numpy()

    gss = GroupShuffleSplit(n_splits=1, test_size=0.25, random_state=42)
    tr_idx, te_idx = next(gss.split(X_np, y_np, groups=groups_np))
    xg_pipe = Pipeline([("scaler", StandardScaler()), ("clf", LogisticRegression(max_iter=1000))])
    xg_pipe.fit(X_np.iloc[tr_idx], y_np[tr_idx])
    p_test = xg_pipe.predict_proba(X_np.iloc[te_idx])[:, 1]
    sb_test = shots_np.iloc[te_idx]["shot_statsbomb_xg"].to_numpy()

    benchmarks_df = pd.DataFrame(
        [
            {
                "model_name": "Our Logistic xG",
                "roc_auc": round(float(roc_auc_score(y_np[te_idx], p_test)), 4),
                "brier_score": round(float(brier_score_loss(y_np[te_idx], p_test)), 4),
                "log_loss": round(float(log_loss(y_np[te_idx], p_test)), 4),
                "test_shots": int(len(te_idx)),
                "test_goals": int(y_np[te_idx].sum()),
            },
            {
                "model_name": "StatsBomb xG Benchmark",
                "roc_auc": round(float(roc_auc_score(y_np[te_idx], sb_test)), 4),
                "brier_score": round(float(brier_score_loss(y_np[te_idx], sb_test)), 4),
                "log_loss": round(float(log_loss(y_np[te_idx], sb_test)), 4),
                "test_shots": int(len(te_idx)),
                "test_goals": int(y_np[te_idx].sum()),
            },
        ]
    )

    calib_rows = []
    for label, preds in [("Our Logistic xG", p_test), ("StatsBomb xG Benchmark", sb_test)]:
        prob_true, prob_pred = calibration_curve(y_np[te_idx], preds, n_bins=8, strategy="quantile")
        for idx_b, (pt, pp) in enumerate(zip(prob_true, prob_pred)):
            calib_rows.append(
                {"model_name": label, "bin_idx": idx_b, "predicted_xg": float(pp), "observed_goal_rate": float(pt)}
            )
    calib_df = pd.DataFrame(calib_rows)

    # 5-fold GroupKFold OOF logistic xG for every non-penalty shot
    oof_preds = np.zeros(len(shots_np))
    gkf = GroupKFold(n_splits=5)
    for fold_tr, fold_te in gkf.split(X_np, y_np, groups=groups_np):
        pipe = Pipeline([("scaler", StandardScaler()), ("clf", LogisticRegression(max_iter=1000))])
        pipe.fit(X_np.iloc[fold_tr], y_np[fold_tr])
        oof_preds[fold_te] = pipe.predict_proba(X_np.iloc[fold_te])[:, 1]
    oof_map = dict(zip(shots_np["id"], oof_preds))

    all_shots = events[events["type_name"] == "Shot"].copy()
    feat_all = make_xg_features(all_shots)

    def get_opp(row) -> str:
        info = match_lookup[int(row["match_id"])]
        return info["away_team"] if row["team_name"] == info["home_team"] else info["home_team"]

    shots_df = pd.DataFrame(
        {
            "shot_id": all_shots["id"].astype(str),
            "match_id": all_shots["match_id"].astype(int),
            "period": all_shots["period"].astype(int),
            "minute": all_shots["minute"].astype(int),
            "second": all_shots["second"].astype(int),
            "team_name": all_shots["team_name"].astype(str),
            "opponent_team": all_shots.apply(get_opp, axis=1),
            "player_id": all_shots["player_id"].astype(int),
            "player_name": all_shots["player_name"].astype(str),
            "x": all_shots["x"].astype(float),
            "y": all_shots["y"].astype(float),
            "distance_to_goal": feat_all["distance"].round(3).to_numpy(),
            "shooting_angle_rad": feat_all["angle"].round(4).to_numpy(),
            "body_part": all_shots["body_part_name"].fillna("Unknown").astype(str),
            "sub_type": all_shots["sub_type_name"].fillna("Unknown").astype(str),
            "technique": all_shots["technique_name"].fillna("Unknown").astype(str),
            "outcome": all_shots["outcome_name"].fillna("Unknown").astype(str),
            "is_goal": (all_shots["outcome_name"] == "Goal").astype(int),
            "under_pressure": all_shots["under_pressure"].eq(True).astype(int),
            "first_time": all_shots["shot_first_time"].eq(True).astype(int),
            "one_on_one": all_shots["shot_one_on_one"].eq(True).astype(int),
            "statsbomb_xg": all_shots["shot_statsbomb_xg"].astype(float).round(4),
            "logistic_xg": [
                round(float(oof_map.get(sid, row_xg)), 4)
                for sid, row_xg in zip(all_shots["id"], all_shots["shot_statsbomb_xg"])
            ],
        }
    )

    # 4. Player minutes & player_season_stats (grouped per player + team)
    match_end = events.groupby("match_id")["minute"].max().to_dict()
    start_events = events.loc[events["type_name"] == "Starting XI", ["id", "team_name"]].drop_duplicates()
    starters_tac = tactics_all.merge(start_events, on="id", how="inner")[
        ["match_id", "team_name", "player_id", "player_name"]
    ].copy()
    starters_tac["start_min"] = 0.0

    subs = events[events["type_name"] == "Substitution"][
        ["match_id", "team_name", "player_id", "substitution_replacement_id", "substitution_replacement_name", "minute"]
    ]
    sub_on = subs[
        ["match_id", "team_name", "substitution_replacement_id", "substitution_replacement_name", "minute"]
    ].rename(
        columns={
            "substitution_replacement_id": "player_id",
            "substitution_replacement_name": "player_name",
            "minute": "start_min",
        }
    )
    apps = pd.concat([starters_tac, sub_on], ignore_index=True)
    apps["player_id"] = apps["player_id"].astype(int)
    sub_off = subs.set_index(["match_id", "player_id"])["minute"].to_dict()
    apps["end_min"] = apps.apply(
        lambda r: sub_off.get((r["match_id"], r["player_id"]), match_end[r["match_id"]]), axis=1
    )
    apps["mins"] = (apps["end_min"] - apps["start_min"]).clip(lower=1.0)
    player_mins = (
        apps.groupby(["player_id", "player_name", "team_name"], as_index=False)
        .agg(minutes_played=("mins", "sum"), matches_played=("match_id", "nunique"))
    )

    # Aggregate player actions
    p_passes = events[events["type_name"] == "Pass"].copy()
    p_passes["pass_completed"] = p_passes["outcome_name"].isna().astype(int)
    p_passes["is_assist"] = p_passes["pass_goal_assist"].eq(True).astype(int)
    p_pass_agg = (
        p_passes.groupby(["player_id", "team_name"], as_index=False)
        .agg(
            passes_attempted=("id", "count"),
            passes_completed=("pass_completed", "sum"),
            assists=("is_assist", "sum"),
            pass_xt=("xt_value", "sum"),
        )
    )

    p_carries = events[events["type_name"] == "Carry"]
    p_carry_agg = (
        p_carries.groupby(["player_id", "team_name"], as_index=False)
        .agg(carries=("id", "count"), carry_xt=("xt_value", "sum"))
    )

    p_shots_agg = (
        shots_df.groupby(["player_id", "team_name"], as_index=False)
        .agg(shots=("shot_id", "count"), goals=("is_goal", "sum"), xg=("statsbomb_xg", "sum"), logistic_xg=("logistic_xg", "sum"))
    )

    p_tackles = (
        events[(events["type_name"] == "Duel") & (events["sub_type_name"] == "Tackle")]
        .groupby(["player_id", "team_name"], as_index=False)
        .size()
        .rename(columns={"size": "tackles"})
    )
    p_interceptions = (
        events[events["type_name"] == "Interception"]
        .groupby(["player_id", "team_name"], as_index=False)
        .size()
        .rename(columns={"size": "interceptions"})
    )
    p_recoveries = (
        events[events["type_name"] == "Ball Recovery"]
        .groupby(["player_id", "team_name"], as_index=False)
        .size()
        .rename(columns={"size": "recoveries"})
    )

    player_stats = player_mins.copy()
    for part in [p_pass_agg, p_carry_agg, p_shots_agg, p_tackles, p_interceptions, p_recoveries]:
        player_stats = player_stats.merge(part, on=["player_id", "team_name"], how="left")
    fill_cols = [
        "passes_attempted", "passes_completed", "assists", "pass_xt",
        "carries", "carry_xt", "shots", "goals", "xg", "logistic_xg",
        "tackles", "interceptions", "recoveries",
    ]
    player_stats[fill_cols] = player_stats[fill_cols].fillna(0)
    int_cols = ["player_id", "matches_played", "passes_attempted", "passes_completed", "assists", "carries", "shots", "goals", "tackles", "interceptions", "recoveries"]
    for c in int_cols:
        player_stats[c] = player_stats[c].astype(int)

    player_stats["total_xt"] = (player_stats["pass_xt"] + player_stats["carry_xt"]).round(3)
    player_stats["pass_xt"] = player_stats["pass_xt"].round(3)
    player_stats["carry_xt"] = player_stats["carry_xt"].round(3)
    player_stats["xg"] = player_stats["xg"].round(3)
    player_stats["logistic_xg"] = player_stats["logistic_xg"].round(3)
    nineties = player_stats["minutes_played"] / 90.0
    player_stats["xt_per_90"] = np.where(nineties > 0, player_stats["total_xt"] / nineties, 0.0).round(3)
    player_stats["pass_xt_per_90"] = np.where(nineties > 0, player_stats["pass_xt"] / nineties, 0.0).round(3)
    player_stats["carry_xt_per_90"] = np.where(nineties > 0, player_stats["carry_xt"] / nineties, 0.0).round(3)
    player_stats["xg_per_90"] = np.where(nineties > 0, player_stats["xg"] / nineties, 0.0).round(3)

    # 5. Match-Team Stats, Passing Networks, and Defensive Convex Hulls
    buildup_passes = passes[passes["x"] <= 72]
    def_acts = events[
        ((events["type_name"] == "Duel") & (events["sub_type_name"] == "Tackle"))
        | (events["type_name"] == "Interception")
        | (events["type_name"] == "Foul Committed")
    ]
    def_high = def_acts[def_acts["x"] >= 48]
    t_def_m = def_high.groupby(["match_id", "team_name"]).size().rename("def_acts").reset_index()
    t_bup_m = buildup_passes.groupby(["match_id", "team_name"]).size().rename("team_buildup").reset_index()
    m_bup_tot = t_bup_m.groupby("match_id")["team_buildup"].sum().rename("tot_buildup").reset_index()

    touch_types = {"Pass", "Carry", "Ball Receipt", "Shot", "Dribble"}
    f3 = events[events["type_name"].isin(touch_types) & (events["x"] >= 80)]
    f3_m = f3.groupby(["match_id", "team_name"]).size().rename("f3_touches").reset_index()
    f3_tot = f3_m.groupby("match_id")["f3_touches"].sum().rename("f3_tot").reset_index()

    match_teams = events[["match_id", "team_name"]].drop_duplicates()
    ppda_m = (
        match_teams.merge(t_def_m, on=["match_id", "team_name"], how="left")
        .merge(t_bup_m, on=["match_id", "team_name"], how="left")
        .merge(m_bup_tot, on="match_id", how="left")
        .fillna(0)
    )
    ppda_m["opp_buildup"] = ppda_m["tot_buildup"] - ppda_m["team_buildup"]
    ppda_m["match_ppda"] = np.where(ppda_m["def_acts"] > 0, ppda_m["opp_buildup"] / ppda_m["def_acts"], np.nan)

    ft_m = (
        match_teams.merge(f3_m, on=["match_id", "team_name"], how="left")
        .merge(f3_tot, on="match_id", how="left")
        .fillna(0)
    )
    ft_m["field_tilt_pct"] = np.where(ft_m["f3_tot"] > 0, ft_m["f3_touches"] / ft_m["f3_tot"] * 100.0, 50.0)

    mt_base = ppda_m.merge(ft_m[["match_id", "team_name", "field_tilt_pct"]], on=["match_id", "team_name"])

    node_rows = []
    edge_rows = []
    hull_rows = []
    match_team_rows = []

    starter_names_by_match = starters_tac.groupby("match_id")["player_name"].apply(set).to_dict()

    for mid, m_ev in events.groupby("match_id"):
        mid_int = int(mid)
        m_info = match_lookup[mid_int]
        m_starters = starter_names_by_match.get(mid_int, set())

        for team in sorted(m_ev["team_name"].dropna().unique()):
            t_ev = m_ev[m_ev["team_name"] == team]
            is_home = 1 if team == m_info["home_team"] else 0
            opp = m_info["away_team"] if is_home else m_info["home_team"]
            goals_scored = m_info["home_score"] if is_home else m_info["away_score"]
            goals_conc = m_info["away_score"] if is_home else m_info["home_score"]

            t_shots = shots_df[(shots_df["match_id"] == mid_int) & (shots_df["team_name"] == team)]
            t_pass_all = t_ev[t_ev["type_name"] == "Pass"]
            t_pass_comp = t_pass_all[t_pass_all["outcome_name"].isna()]

            # Passing network on starters
            net_pass = t_pass_comp[
                t_pass_comp["player_name"].isin(m_starters) & t_pass_comp["pass_recipient_name"].isin(m_starters)
            ].copy()
            cent = compute_network_centrality(net_pass)

            if not net_pass.empty:
                avg_locs = net_pass.groupby("player_name", as_index=False).agg(
                    avg_x=("x", "mean"), avg_y=("y", "mean"), pass_count=("id", "count")
                )
                for _, nr in avg_locs.iterrows():
                    node_rows.append(
                        {
                            "match_id": mid_int,
                            "team_name": team,
                            "player_name": str(nr["player_name"]),
                            "avg_x": round(float(nr["avg_x"]), 2),
                            "avg_y": round(float(nr["avg_y"]), 2),
                            "pass_count": int(nr["pass_count"]),
                        }
                    )

                net_pass["pair"] = net_pass.apply(
                    lambda r: tuple(sorted([str(r["player_name"]), str(r["pass_recipient_name"])])), axis=1
                )
                pairs = net_pass.groupby("pair").size().reset_index(name="pass_count")
                for _, pr in pairs[pairs["pass_count"] >= 2].iterrows():
                    p1, p2 = pr["pair"]
                    edge_rows.append(
                        {
                            "match_id": mid_int,
                            "team_name": team,
                            "player_1": p1,
                            "player_2": p2,
                            "pass_count": int(pr["pass_count"]),
                        }
                    )

            # Defensive convex hulls (top 4 defenders, 80% core)
            t_def_ev = t_ev[
                (t_ev["type_name"].isin(["Ball Recovery", "Interception"]))
                | ((t_ev["type_name"] == "Duel") & (t_ev["sub_type_name"] == "Tackle"))
            ]
            top_def_players = t_def_ev["player_name"].value_counts().head(4).index.tolist()
            for pname in top_def_players:
                pts = t_def_ev[t_def_ev["player_name"] == pname][["x", "y"]].dropna().to_numpy(dtype=float)
                if len(pts) < 3:
                    continue
                med = np.median(pts, axis=0)
                dists = np.linalg.norm(pts - med, axis=1)
                core = pts[dists <= np.quantile(dists, 0.80)]
                if len(core) < 3:
                    continue
                try:
                    hull = ConvexHull(core)
                    poly = core[hull.vertices].round(2).tolist()
                    hull_rows.append(
                        {
                            "match_id": mid_int,
                            "team_name": team,
                            "player_name": str(pname),
                            "action_count": int(len(pts)),
                            "polygon_json": json.dumps(poly),
                        }
                    )
                except (QhullError, ValueError):
                    continue

            mt_row = mt_base[(mt_base["match_id"] == mid_int) & (mt_base["team_name"] == team)].iloc[0]
            match_team_rows.append(
                {
                    "match_id": mid_int,
                    "team_name": team,
                    "opponent_team": opp,
                    "is_home": is_home,
                    "goals_for": int(goals_scored),
                    "goals_against": int(goals_conc),
                    "shots": int(len(t_shots)),
                    "xg": round(float(t_shots["statsbomb_xg"].sum()), 3),
                    "passes_attempted": int(len(t_pass_all)),
                    "passes_completed": int(len(t_pass_comp)),
                    "pass_accuracy_pct": round(float(len(t_pass_comp) / len(t_pass_all) * 100.0), 1) if len(t_pass_all) else 0.0,
                    "ppda": round(float(mt_row["match_ppda"]), 2) if pd.notna(mt_row["match_ppda"]) else 0.0,
                    "field_tilt_pct": round(float(mt_row["field_tilt_pct"]), 2),
                    "xt_created": round(float(t_ev["xt_value"].sum()), 3),
                    "network_centrality_pct": round(cent * 100.0, 1),
                }
            )

    match_team_df = pd.DataFrame(match_team_rows)
    nodes_df = pd.DataFrame(node_rows)
    edges_df = pd.DataFrame(edge_rows)
    hulls_df = pd.DataFrame(hull_rows)

    # 6. Team Season Style summary
    ppda_season = ppda_m.groupby("team_name")[["opp_buildup", "def_acts"]].sum()
    ppda_season["ppda"] = (ppda_season["opp_buildup"] / ppda_season["def_acts"]).round(2)
    ft_season = ft_m.groupby("team_name")["field_tilt_pct"].mean().round(2)

    opp_xg_season = (
        match_team_df.groupby("opponent_team")["xg"].sum().rename("xg_against").reset_index().rename(columns={"opponent_team": "team_name"})
    )
    team_xt_p = (
        player_stats.groupby("team_name")[["total_xt", "pass_xt", "carry_xt"]].sum().round(3).reset_index()
    )

    mt_copy = match_team_df.copy()
    mt_copy["win"] = (mt_copy["goals_for"] > mt_copy["goals_against"]).astype(int)
    mt_copy["draw"] = (mt_copy["goals_for"] == mt_copy["goals_against"]).astype(int)
    mt_copy["loss"] = (mt_copy["goals_for"] < mt_copy["goals_against"]).astype(int)
    mt_copy["pts"] = mt_copy["win"] * 3 + mt_copy["draw"]

    team_season_df = (
        mt_copy.groupby("team_name", as_index=False)
        .agg(
            matches_played=("match_id", "nunique"),
            wins=("win", "sum"),
            draws=("draw", "sum"),
            losses=("loss", "sum"),
            points=("pts", "sum"),
            goals_for=("goals_for", "sum"),
            goals_against=("goals_against", "sum"),
            xg_for=("xg", "sum"),
        )
        .merge(opp_xg_season, on="team_name")
        .merge(ppda_season[["ppda"]].reset_index(), on="team_name")
        .merge(ft_season.reset_index(), on="team_name")
        .merge(team_xt_p, on="team_name")
    )
    team_season_df["xg_for"] = team_season_df["xg_for"].round(2)
    team_season_df["xg_against"] = team_season_df["xg_against"].round(2)

    # 7. Slim indexed events table for arbitrary Text-to-SQL
    events_sql = pd.DataFrame(
        {
            "event_id": events["id"].astype(str),
            "match_id": events["match_id"].astype(int),
            "period": events["period"].astype(int),
            "minute": events["minute"].astype(int),
            "second": events["second"].astype(int),
            "type_name": events["type_name"].astype(str),
            "sub_type_name": events["sub_type_name"].fillna("").astype(str),
            "outcome_name": events["outcome_name"].fillna("").astype(str),
            "play_pattern_name": events["play_pattern_name"].fillna("").astype(str),
            "team_name": events["team_name"].astype(str),
            "possession_team_name": events["possession_team_name"].fillna("").astype(str),
            "player_id": events["player_id"].fillna(0).astype(int),
            "player_name": events["player_name"].fillna("").astype(str),
            "position_name": events["position_name"].fillna("").astype(str),
            "pass_recipient_name": events["pass_recipient_name"].fillna("").astype(str),
            "x": events["x"].round(2),
            "y": events["y"].round(2),
            "end_x": events["end_x"].round(2),
            "end_y": events["end_y"].round(2),
            "under_pressure": events["under_pressure"].eq(True).astype(int),
            "counterpress": events["counterpress"].eq(True).astype(int),
            "pass_shot_assist": events["pass_shot_assist"].eq(True).astype(int),
            "pass_goal_assist": events["pass_goal_assist"].eq(True).astype(int),
            "card_name": events["foul_committed_card_name"].fillna("").astype(str),
            "xt_value": events["xt_value"].round(4),
        }
    )

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if DB_PATH.exists():
        DB_PATH.unlink()

    print(f"Writing SQLite database to {DB_PATH}...")
    with sqlite3.connect(DB_PATH) as conn:
        matches_df.to_sql("matches", conn, index=False)
        team_season_df.to_sql("teams_season_style", conn, index=False)
        player_stats.to_sql("player_season_stats", conn, index=False)
        shots_df.to_sql("shots", conn, index=False)
        xt_grid_df.to_sql("xt_grid", conn, index=False)
        match_team_df.to_sql("match_team_stats", conn, index=False)
        nodes_df.to_sql("match_network_nodes", conn, index=False)
        edges_df.to_sql("match_network_edges", conn, index=False)
        hulls_df.to_sql("match_defensive_hulls", conn, index=False)
        benchmarks_df.to_sql("model_benchmarks", conn, index=False)
        calib_df.to_sql("calibration_bins", conn, index=False)
        events_sql.to_sql("events", conn, index=False)

        cur = conn.cursor()
        cur.execute("CREATE INDEX idx_events_match ON events(match_id);")
        cur.execute("CREATE INDEX idx_events_team ON events(team_name);")
        cur.execute("CREATE INDEX idx_events_player ON events(player_name);")
        cur.execute("CREATE INDEX idx_events_type ON events(type_name);")
        cur.execute("CREATE INDEX idx_shots_match ON shots(match_id);")
        cur.execute("CREATE INDEX idx_shots_player ON shots(player_name);")
        cur.execute("CREATE INDEX idx_nodes_match ON match_network_nodes(match_id, team_name);")
        cur.execute("CREATE INDEX idx_edges_match ON match_network_edges(match_id, team_name);")
        cur.execute("CREATE INDEX idx_hulls_match ON match_defensive_hulls(match_id, team_name);")
        conn.commit()
        cur.execute("VACUUM;")

    size_mb = DB_PATH.stat().st_size / (1024 * 1024)
    print(f"Done! isl.db size: {size_mb:.2f} MB")
    print(
        f"Summary -> matches={len(matches_df)}, teams={len(team_season_df)}, "
        f"players={len(player_stats)}, shots={len(shots_df)}, events={len(events_sql):,}"
    )


if __name__ == "__main__":
    main()
