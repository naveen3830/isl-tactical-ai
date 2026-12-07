"""Read-only SQLite implementation of AnalyticsRepository."""

from __future__ import annotations

import sqlite3
import time
from pathlib import Path
from typing import Any

from app.core.sql_guard import validate_and_limit_sql
from app.db.base import QueryResult


SCHEMA_DOCUMENTATION = """Database: Indian Super League (ISL) 2021/22 (StatsBomb Open Data, 115 matches, penalty shootouts excluded).
Pitch coordinates use StatsBomb 120x80 yard system (attacking left -> right, goal center at x=120, y=40, posts at y=36 and y=44).

Tables & Columns:
1. matches (115 rows):
   - match_id (INTEGER PK), match_date (TEXT YYYY-MM-DD), kick_off (TEXT), competition_stage (TEXT: 'Regular Season', 'Semi-finals', 'Final'),
     match_week (INTEGER), home_team (TEXT), away_team (TEXT), home_score (INTEGER), away_score (INTEGER), stadium (TEXT), home_manager (TEXT), away_manager (TEXT)

2. teams_season_style (11 rows - normalized club names):
   - team_name (TEXT PK), matches_played (INTEGER), wins (INTEGER), draws (INTEGER), losses (INTEGER), points (INTEGER),
     goals_for (INTEGER), goals_against (INTEGER), xg_for (REAL), xg_against (REAL),
     ppda (REAL - lower means stronger high press), field_tilt_pct (REAL - % share of final-third touches),
     total_xt (REAL), pass_xt (REAL), carry_xt (REAL)
   - Valid team_name values: 'Bengaluru', 'Chennaiyin', 'East Bengal', 'Goa', 'Hyderabad (SC Delhi)', 'Jamshedpur', 'Kerala Blasters', 'Mohun Bagan SG', 'Mumbai City', 'NorthEast United', 'Odisha'

3. player_season_stats (one row per player per club):
   - player_id (INTEGER), player_name (TEXT), team_name (TEXT), minutes_played (REAL), matches_played (INTEGER),
     goals (INTEGER), shots (INTEGER), xg (REAL), logistic_xg (REAL), assists (INTEGER),
     passes_attempted (INTEGER), passes_completed (INTEGER), carries (INTEGER), tackles (INTEGER), interceptions (INTEGER), recoveries (INTEGER),
     total_xt (REAL), pass_xt (REAL), carry_xt (REAL), xt_per_90 (REAL), pass_xt_per_90 (REAL), carry_xt_per_90 (REAL), xg_per_90 (REAL)

4. shots (all shots in regulation/extra time):
   - shot_id (TEXT PK), match_id (INTEGER), period (INTEGER), minute (INTEGER), second (INTEGER),
     team_name (TEXT), opponent_team (TEXT), player_id (INTEGER), player_name (TEXT),
     x (REAL), y (REAL), distance_to_goal (REAL), shooting_angle_rad (REAL),
     body_part (TEXT: 'Right Foot', 'Left Foot', 'Head', 'Other'), sub_type (TEXT: 'Open Play', 'Free Kick', 'Penalty', 'Corner'),
     technique (TEXT), outcome (TEXT: 'Goal', 'Saved', 'Off T', 'Blocked', 'Wayward', 'Post', etc.),
     is_goal (INTEGER 0/1), under_pressure (INTEGER 0/1), first_time (INTEGER 0/1), one_on_one (INTEGER 0/1),
     statsbomb_xg (REAL), logistic_xg (REAL)

5. match_team_stats (230 rows = 2 per match):
   - match_id (INTEGER), team_name (TEXT), opponent_team (TEXT), is_home (INTEGER 0/1),
     goals_for (INTEGER), goals_against (INTEGER), shots (INTEGER), xg (REAL),
     passes_attempted (INTEGER), passes_completed (INTEGER), pass_accuracy_pct (REAL),
     ppda (REAL), field_tilt_pct (REAL), xt_created (REAL), network_centrality_pct (REAL)

6. xt_grid (96 rows = 12x8 Expected Threat pitch grid):
   - row_idx (INTEGER 0..7), col_idx (INTEGER 0..11), x_min (REAL), x_max (REAL), y_min (REAL), y_max (REAL),
     shoot_prob (REAL), move_prob (REAL), goal_prob (REAL), xt_value (REAL), move_count (INTEGER), shot_count (INTEGER), goal_count (INTEGER)

7. events (~344,647 event rows for granular tactical queries):
   - event_id (TEXT PK), match_id (INTEGER), period (INTEGER), minute (INTEGER), second (INTEGER),
     type_name (TEXT: 'Pass', 'Carry', 'Shot', 'Ball Recovery', 'Duel', 'Interception', 'Foul Committed', 'Dribble', 'Ball Receipt*', etc.),
     sub_type_name (TEXT), outcome_name (TEXT - NULL/empty on Pass means completed pass!), play_pattern_name (TEXT),
     team_name (TEXT), possession_team_name (TEXT), player_id (INTEGER), player_name (TEXT), position_name (TEXT),
     pass_recipient_name (TEXT), x (REAL), y (REAL), end_x (REAL), end_y (REAL),
     under_pressure (INTEGER 0/1), counterpress (INTEGER 0/1), pass_shot_assist (INTEGER 0/1), pass_goal_assist (INTEGER 0/1),
     card_name (TEXT), xt_value (REAL)
"""


class SQLiteAnalyticsRepository:
    """Thread-safe read-only SQLite wrapper with runaway-query protection."""

    def __init__(self, db_path: Path, timeout_seconds: float = 5.0) -> None:
        self.db_path = Path(db_path).resolve()
        self.timeout_seconds = timeout_seconds

    def _connect(self) -> sqlite3.Connection:
        if not self.db_path.exists():
            raise FileNotFoundError(f"SQLite database not found at {self.db_path}")
        uri = f"file:{self.db_path.as_posix()}?mode=ro"
        conn = sqlite3.connect(uri, uri=True, timeout=self.timeout_seconds, check_same_thread=False)
        conn.row_factory = sqlite3.Row

        deadline = time.monotonic() + self.timeout_seconds

        def _check_deadline() -> int:
            return 1 if time.monotonic() > deadline else 0

        conn.set_progress_handler(_check_deadline, 10000)
        return conn

    def healthcheck(self) -> dict[str, Any]:
        row = self.fetch_one("SELECT COUNT(*) AS match_count FROM matches")
        return {"status": "ok", "db_exists": self.db_path.exists(), "matches": row["match_count"] if row else 0}

    def fetch_all(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        with self._connect() as conn:
            cur = conn.execute(sql, params)
            return [dict(r) for r in cur.fetchall()]

    def fetch_one(self, sql: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        with self._connect() as conn:
            cur = conn.execute(sql, params)
            row = cur.fetchone()
            return dict(row) if row is not None else None

    def query_readonly(self, sql: str, max_rows: int = 100) -> QueryResult:
        safe_sql = validate_and_limit_sql(sql, max_rows=max_rows)
        with self._connect() as conn:
            cur = conn.execute(safe_sql)
            columns = [desc[0] for desc in (cur.description or [])]
            fetched = cur.fetchmany(max_rows + 1)
            truncated = len(fetched) > max_rows
            rows = [dict(r) for r in fetched[:max_rows]]
        return QueryResult(
            sql=safe_sql,
            columns=columns,
            rows=rows,
            row_count=len(rows),
            truncated=truncated,
        )

    def get_schema_context(self) -> str:
        return SCHEMA_DOCUMENTATION
