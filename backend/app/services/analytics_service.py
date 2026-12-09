"""Domain queries for dashboard endpoints."""

from __future__ import annotations

import json
from typing import Any

from app.db.base import AnalyticsRepository
from app.schemas.api import (
    CalibrationBinItem,
    ClubProfileResponse,
    DefensiveHull,
    MatchSummary,
    MatchTacticsResponse,
    MatchTeamStatsItem,
    ModelBenchmarkItem,
    NetworkEdge,
    NetworkNode,
    OverviewResponse,
    PitchActionItem,
    PlayPatternBreakdown,
    PlayerDetailStats,
    PlayerProfileResponse,
    PlayerXTItem,
    ShotItem,
    TeamStyleItem,
    XTGridCell,
    ZoneHeatCell,
)


def _percentile_rank(values: list[float], target: float) -> float:
    """Compute 0-100 league percentile rank for target within values."""
    if not values:
        return 0.0
    below_or_equal = sum(1 for v in values if v <= target)
    return round((below_or_equal / len(values)) * 100.0, 1)

ALLOWED_PLAYER_SORTS = {
    "xt_per_90": "xt_per_90 DESC, total_xt DESC",
    "pass_xt_per_90": "pass_xt_per_90 DESC, total_xt DESC",
    "carry_xt_per_90": "carry_xt_per_90 DESC, total_xt DESC",
    "total_xt": "total_xt DESC",
    "goals": "goals DESC, xg DESC",
    "xg": "xg DESC, goals DESC",
    "assists": "assists DESC, xt_per_90 DESC",
}


class AnalyticsService:
    def __init__(self, repo: AnalyticsRepository) -> None:
        self.repo = repo

    def get_overview(self) -> OverviewResponse:
        teams = self.repo.fetch_all(
            "SELECT * FROM teams_season_style ORDER BY ppda ASC"
        )
        xt_grid = self.repo.fetch_all(
            "SELECT * FROM xt_grid ORDER BY row_idx ASC, col_idx ASC"
        )
        top_players = self.repo.fetch_all(
            """
            SELECT player_id, player_name, team_name, minutes_played, matches_played,
                   goals, assists, shots, xg, total_xt, pass_xt, carry_xt,
                   xt_per_90, pass_xt_per_90, carry_xt_per_90
            FROM player_season_stats
            WHERE minutes_played >= 600
            ORDER BY xt_per_90 DESC
            LIMIT 25
            """
        )
        xg_benchmarks = self.repo.fetch_all("SELECT * FROM model_benchmarks")
        calibration_bins = self.repo.fetch_all(
            "SELECT * FROM calibration_bins ORDER BY model_name, bin_idx ASC"
        )

        return OverviewResponse(
            teams=[TeamStyleItem(**r) for r in teams],
            xt_grid=[XTGridCell(**r) for r in xt_grid],
            top_players=[PlayerXTItem(**r) for r in top_players],
            xg_benchmarks=[ModelBenchmarkItem(**r) for r in xg_benchmarks],
            calibration_bins=[CalibrationBinItem(**r) for r in calibration_bins],
        )

    def get_players_xt(
        self,
        min_minutes: float = 300.0,
        team: str | None = None,
        sort_by: str = "xt_per_90",
        limit: int = 30,
    ) -> list[PlayerXTItem]:
        order_clause = ALLOWED_PLAYER_SORTS.get(sort_by, ALLOWED_PLAYER_SORTS["xt_per_90"])
        params: list[Any] = [min_minutes]
        where = "WHERE minutes_played >= ?"
        if team:
            where += " AND team_name = ?"
            params.append(team)
        params.append(max(1, min(limit, 100)))

        sql = f"""
            SELECT player_id, player_name, team_name, minutes_played, matches_played,
                   goals, assists, shots, xg, total_xt, pass_xt, carry_xt,
                   xt_per_90, pass_xt_per_90, carry_xt_per_90
            FROM player_season_stats
            {where}
            ORDER BY {order_clause}
            LIMIT ?
        """
        rows = self.repo.fetch_all(sql, tuple(params))
        return [PlayerXTItem(**r) for r in rows]

    def list_matches(self, team: str | None = None) -> list[MatchSummary]:
        if team:
            rows = self.repo.fetch_all(
                """
                SELECT * FROM matches
                WHERE home_team = ? OR away_team = ?
                ORDER BY match_date DESC, match_id DESC
                """,
                (team, team),
            )
        else:
            rows = self.repo.fetch_all(
                "SELECT * FROM matches ORDER BY match_date DESC, match_id DESC"
            )
        return [MatchSummary(**r) for r in rows]

    def get_match_tactics(self, match_id: int) -> MatchTacticsResponse | None:
        match_row = self.repo.fetch_one(
            "SELECT * FROM matches WHERE match_id = ?", (match_id,)
        )
        if match_row is None:
            return None

        team_stats = self.repo.fetch_all(
            "SELECT * FROM match_team_stats WHERE match_id = ? ORDER BY is_home DESC",
            (match_id,),
        )
        nodes = self.repo.fetch_all(
            "SELECT team_name, player_name, avg_x, avg_y, pass_count FROM match_network_nodes WHERE match_id = ?",
            (match_id,),
        )
        edges = self.repo.fetch_all(
            "SELECT team_name, player_1, player_2, pass_count FROM match_network_edges WHERE match_id = ?",
            (match_id,),
        )
        hulls_raw = self.repo.fetch_all(
            "SELECT team_name, player_name, action_count, polygon_json FROM match_defensive_hulls WHERE match_id = ?",
            (match_id,),
        )
        hulls = [
            DefensiveHull(
                team_name=r["team_name"],
                player_name=r["player_name"],
                action_count=r["action_count"],
                polygon=json.loads(r["polygon_json"]),
            )
            for r in hulls_raw
        ]
        shots = self.repo.fetch_all(
            """
            SELECT shot_id, minute, second, period, team_name, player_name,
                   x, y, sub_type, body_part, outcome, is_goal, statsbomb_xg, logistic_xg
            FROM shots
            WHERE match_id = ?
            ORDER BY period ASC, minute ASC, second ASC
            """,
            (match_id,),
        )

        return MatchTacticsResponse(
            match=MatchSummary(**match_row),
            team_stats=[MatchTeamStatsItem(**r) for r in team_stats],
            network_nodes=[NetworkNode(**r) for r in nodes],
            network_edges=[NetworkEdge(**r) for r in edges],
            defensive_hulls=hulls,
            shots=[ShotItem(**r) for r in shots],
        )

    def get_player_profile(
        self, player_id: int, team_name: str | None = None
    ) -> PlayerProfileResponse | None:
        if team_name:
            row = self.repo.fetch_one(
                """
                SELECT * FROM player_season_stats
                WHERE player_id = ? AND team_name = ?
                LIMIT 1
                """,
                (player_id, team_name),
            )
        else:
            row = self.repo.fetch_one(
                """
                SELECT * FROM player_season_stats
                WHERE player_id = ?
                ORDER BY minutes_played DESC
                LIMIT 1
                """,
                (player_id,),
            )
        if row is None:
            return None

        p_name = str(row["player_name"])
        p_team = str(row["team_name"])

        event_summary = self.repo.fetch_one(
            """
            SELECT
                COALESCE(SUM(pass_shot_assist), 0) AS shot_assists,
                COALESCE(SUM(pass_goal_assist), 0) AS goal_assists,
                (
                    SELECT position_name FROM events
                    WHERE player_name = ? AND team_name = ? AND player_id = ?
                      AND position_name != ''
                    GROUP BY position_name
                    ORDER BY COUNT(*) DESC
                    LIMIT 1
                ) AS primary_position
            FROM events
            WHERE player_name = ? AND team_name = ? AND player_id = ?
            """,
            (p_name, p_team, player_id, p_name, p_team, player_id),
        ) or {}

        actions_rows = self.repo.fetch_all(
            """
            SELECT event_id, match_id, minute, type_name, play_pattern_name,
                   x, y, end_x, end_y, xt_value, pass_shot_assist, pass_goal_assist
            FROM events
            WHERE player_name = ? AND team_name = ? AND player_id = ?
              AND type_name IN ('Pass', 'Carry')
              AND end_x IS NOT NULL AND end_y IS NOT NULL
              AND (xt_value > 0 OR pass_shot_assist = 1 OR pass_goal_assist = 1)
            ORDER BY pass_goal_assist DESC, pass_shot_assist DESC, xt_value DESC
            LIMIT 80
            """,
            (p_name, p_team, player_id),
        )

        shots_rows = self.repo.fetch_all(
            """
            SELECT shot_id, minute, second, period, team_name, player_name,
                   x, y, sub_type, body_part, outcome, is_goal, statsbomb_xg, logistic_xg
            FROM shots
            WHERE player_name = ? AND team_name = ? AND player_id = ?
            ORDER BY period ASC, minute ASC, second ASC
            """,
            (p_name, p_team, player_id),
        )

        cohort = self.repo.fetch_all(
            """
            SELECT xt_per_90, pass_xt_per_90, carry_xt_per_90, xg_per_90,
                   minutes_played, passes_attempted, passes_completed,
                   tackles, interceptions, recoveries
            FROM player_season_stats
            WHERE minutes_played >= 300
            """
        )

        def _def_per_90(r: dict[str, Any]) -> float:
            mins = float(r.get("minutes_played") or 0.0)
            if mins <= 0:
                return 0.0
            total_def = float(r.get("tackles", 0) + r.get("interceptions", 0) + r.get("recoveries", 0))
            return total_def / (mins / 90.0)

        def _pass_acc(r: dict[str, Any]) -> float:
            att = float(r.get("passes_attempted") or 0)
            return (float(r.get("passes_completed") or 0) / att * 100.0) if att > 0 else 0.0

        percentiles = {
            "xt_per_90": _percentile_rank([float(c["xt_per_90"]) for c in cohort], float(row["xt_per_90"])),
            "pass_xt_per_90": _percentile_rank([float(c["pass_xt_per_90"]) for c in cohort], float(row["pass_xt_per_90"])),
            "carry_xt_per_90": _percentile_rank([float(c["carry_xt_per_90"]) for c in cohort], float(row["carry_xt_per_90"])),
            "xg_per_90": _percentile_rank([float(c["xg_per_90"]) for c in cohort], float(row["xg_per_90"])),
            "defensive_per_90": _percentile_rank([_def_per_90(c) for c in cohort], _def_per_90(row)),
            "pass_accuracy": _percentile_rank([_pass_acc(c) for c in cohort], _pass_acc(row)),
        }

        detail = PlayerDetailStats(
            **row,
            pass_accuracy_pct=round(_pass_acc(row), 1),
            shot_assists=int(event_summary.get("shot_assists") or 0),
            goal_assists=int(event_summary.get("goal_assists") or 0),
            primary_position=str(event_summary.get("primary_position") or "Unknown"),
        )

        return PlayerProfileResponse(
            player=detail,
            percentiles=percentiles,
            shots=[ShotItem(**s) for s in shots_rows],
            top_actions=[PitchActionItem(**a) for a in actions_rows],
        )

    def get_club_profile(self, team_name: str) -> ClubProfileResponse | None:
        team_row = self.repo.fetch_one(
            "SELECT * FROM teams_season_style WHERE team_name = ?",
            (team_name,),
        )
        if team_row is None:
            return None

        pattern_rows = self.repo.fetch_all(
            """
            SELECT
                play_pattern_name,
                COUNT(*) AS events_count,
                SUM(CASE WHEN type_name = 'Shot' THEN 1 ELSE 0 END) AS shots,
                SUM(CASE WHEN type_name = 'Shot' AND outcome_name = 'Goal' THEN 1 ELSE 0 END) AS goals,
                ROUND(SUM(CASE WHEN xt_value > 0 THEN xt_value ELSE 0 END), 2) AS xt_created
            FROM events
            WHERE team_name = ?
            GROUP BY play_pattern_name
            ORDER BY xt_created DESC
            """,
            (team_name,),
        )

        cp_rows = self.repo.fetch_all(
            """
            SELECT
                MIN(11, MAX(0, CAST(x / 10.0 AS INT))) AS col_idx,
                MIN(7, MAX(0, CAST(y / 10.0 AS INT))) AS row_idx,
                COUNT(*) AS action_count
            FROM events
            WHERE team_name = ? AND counterpress = 1
              AND x IS NOT NULL AND y IS NOT NULL
            GROUP BY col_idx, row_idx
            """,
            (team_name,),
        )

        zones = [
            ZoneHeatCell(
                col_idx=int(r["col_idx"]),
                row_idx=int(r["row_idx"]),
                x_min=float(int(r["col_idx"]) * 10),
                x_max=float((int(r["col_idx"]) + 1) * 10),
                y_min=float(int(r["row_idx"]) * 10),
                y_max=float((int(r["row_idx"]) + 1) * 10),
                action_count=int(r["action_count"]),
            )
            for r in cp_rows
        ]

        top_players = self.get_players_xt(min_minutes=300.0, team=team_name, limit=12)

        return ClubProfileResponse(
            team=TeamStyleItem(**team_row),
            play_patterns=[PlayPatternBreakdown(**p) for p in pattern_rows],
            counterpress_zones=zones,
            top_players=top_players,
        )
