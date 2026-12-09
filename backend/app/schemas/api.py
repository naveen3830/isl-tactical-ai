"""Pydantic schemas for FastAPI endpoints."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class TeamStyleItem(BaseModel):
    team_name: str
    matches_played: int
    wins: int
    draws: int
    losses: int
    points: int
    goals_for: int
    goals_against: int
    xg_for: float
    xg_against: float
    ppda: float
    field_tilt_pct: float
    total_xt: float
    pass_xt: float
    carry_xt: float


class XTGridCell(BaseModel):
    row_idx: int
    col_idx: int
    x_min: float
    x_max: float
    y_min: float
    y_max: float
    xt_value: float
    shoot_prob: float
    move_prob: float
    goal_prob: float
    move_count: int
    shot_count: int
    goal_count: int


class PlayerXTItem(BaseModel):
    player_id: int
    player_name: str
    team_name: str
    minutes_played: float
    matches_played: int
    goals: int
    assists: int
    shots: int
    xg: float
    total_xt: float
    pass_xt: float
    carry_xt: float
    xt_per_90: float
    pass_xt_per_90: float
    carry_xt_per_90: float


class ModelBenchmarkItem(BaseModel):
    model_name: str
    roc_auc: float
    brier_score: float
    log_loss: float
    test_shots: int
    test_goals: int


class CalibrationBinItem(BaseModel):
    model_name: str
    bin_idx: int
    predicted_xg: float
    observed_goal_rate: float


class OverviewResponse(BaseModel):
    teams: list[TeamStyleItem]
    xt_grid: list[XTGridCell]
    top_players: list[PlayerXTItem]
    xg_benchmarks: list[ModelBenchmarkItem]
    calibration_bins: list[CalibrationBinItem]


class MatchSummary(BaseModel):
    match_id: int
    match_date: str
    kick_off: str
    competition_stage: str
    match_week: int
    home_team: str
    away_team: str
    home_score: int
    away_score: int
    stadium: str
    home_manager: str
    away_manager: str


class MatchTeamStatsItem(BaseModel):
    team_name: str
    opponent_team: str
    is_home: int
    goals_for: int
    goals_against: int
    shots: int
    xg: float
    passes_attempted: int
    passes_completed: int
    pass_accuracy_pct: float
    ppda: float
    field_tilt_pct: float
    xt_created: float
    network_centrality_pct: float


class NetworkNode(BaseModel):
    team_name: str
    player_name: str
    avg_x: float
    avg_y: float
    pass_count: int


class NetworkEdge(BaseModel):
    team_name: str
    player_1: str
    player_2: str
    pass_count: int


class DefensiveHull(BaseModel):
    team_name: str
    player_name: str
    action_count: int
    polygon: list[list[float]]


class ShotItem(BaseModel):
    shot_id: str
    minute: int
    second: int
    period: int
    team_name: str
    player_name: str
    x: float
    y: float
    sub_type: str
    body_part: str
    outcome: str
    is_goal: int
    statsbomb_xg: float
    logistic_xg: float


class PlayerDetailStats(PlayerXTItem):
    logistic_xg: float = 0.0
    xg_per_90: float = 0.0
    passes_attempted: int = 0
    passes_completed: int = 0
    pass_accuracy_pct: float = 0.0
    carries: int = 0
    tackles: int = 0
    interceptions: int = 0
    recoveries: int = 0
    shot_assists: int = 0
    goal_assists: int = 0
    primary_position: str = "Unknown"


class PitchActionItem(BaseModel):
    event_id: str
    match_id: int
    minute: int
    type_name: str
    play_pattern_name: str
    x: float
    y: float
    end_x: float
    end_y: float
    xt_value: float
    pass_shot_assist: int
    pass_goal_assist: int


class PlayerProfileResponse(BaseModel):
    player: PlayerDetailStats
    percentiles: dict[str, float]
    shots: list[ShotItem]
    top_actions: list[PitchActionItem]


class PlayPatternBreakdown(BaseModel):
    play_pattern_name: str
    events_count: int
    shots: int
    goals: int
    xt_created: float


class ZoneHeatCell(BaseModel):
    col_idx: int
    row_idx: int
    x_min: float
    x_max: float
    y_min: float
    y_max: float
    action_count: int


class ClubProfileResponse(BaseModel):
    team: TeamStyleItem
    play_patterns: list[PlayPatternBreakdown]
    counterpress_zones: list[ZoneHeatCell]
    top_players: list[PlayerXTItem]


class MatchTacticsResponse(BaseModel):
    match: MatchSummary
    team_stats: list[MatchTeamStatsItem]
    network_nodes: list[NetworkNode]
    network_edges: list[NetworkEdge]
    defensive_hulls: list[DefensiveHull]
    shots: list[ShotItem]


class ChatContext(BaseModel):
    tab: str | None = None
    selected_match_id: int | None = None
    team_filter: str | None = None
    selected_player_name: str | None = None


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)
    history: list[ChatMessage] = Field(default_factory=list, max_length=10)
    context: ChatContext | None = None


class ChatResponse(BaseModel):
    mode: Literal["sql_data", "conceptual", "error"]
    answer: str
    headline: str | None = None
    bullets: list[str] = Field(default_factory=list)
    takeaway: str | None = None
    sql: str | None = None
    columns: list[str] = Field(default_factory=list)
    rows: list[dict[str, Any]] = Field(default_factory=list)
    row_count: int = 0
    truncated: bool = False
    followups: list[str] = Field(default_factory=list)
