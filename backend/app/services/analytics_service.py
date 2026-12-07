"""Domain queries for dashboard endpoints."""

from __future__ import annotations

import json
from typing import Any

from app.db.base import AnalyticsRepository
from app.schemas.api import (
    CalibrationBinItem,
    DefensiveHull,
    MatchSummary,
    MatchTacticsResponse,
    MatchTeamStatsItem,
    ModelBenchmarkItem,
    NetworkEdge,
    NetworkNode,
    OverviewResponse,
    PlayerXTItem,
    ShotItem,
    TeamStyleItem,
    XTGridCell,
)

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
