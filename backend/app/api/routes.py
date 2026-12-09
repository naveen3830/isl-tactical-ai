"""FastAPI route handlers."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.config import Settings, get_settings
from app.db.sqlite_repo import SQLiteAnalyticsRepository
from app.schemas.api import (
    ChatRequest,
    ChatResponse,
    ClubProfileResponse,
    MatchSummary,
    MatchTacticsResponse,
    OverviewResponse,
    PlayerProfileResponse,
    PlayerXTItem,
)
from app.services.analytics_service import AnalyticsService
from app.services.chat_agent import TacticalChatAgent

router = APIRouter(prefix="/api", tags=["tactical-analytics"])


def get_repo(settings: Settings = Depends(get_settings)) -> SQLiteAnalyticsRepository:
    return SQLiteAnalyticsRepository(
        db_path=settings.resolved_db_path,
        timeout_seconds=settings.sql_timeout_seconds,
    )


def get_analytics_service(
    repo: SQLiteAnalyticsRepository = Depends(get_repo),
) -> AnalyticsService:
    return AnalyticsService(repo)


def get_chat_agent(
    repo: SQLiteAnalyticsRepository = Depends(get_repo),
    settings: Settings = Depends(get_settings),
) -> TacticalChatAgent:
    return TacticalChatAgent(repo=repo, settings=settings)


@router.get("/health")
def health(repo: SQLiteAnalyticsRepository = Depends(get_repo)) -> dict:
    return repo.healthcheck()


@router.get("/overview", response_model=OverviewResponse)
def overview(service: AnalyticsService = Depends(get_analytics_service)) -> OverviewResponse:
    return service.get_overview()


@router.get("/players/xt", response_model=list[PlayerXTItem])
def players_xt(
    min_minutes: float = Query(default=300.0, ge=0.0, le=3000.0),
    team: str | None = Query(default=None),
    sort_by: str = Query(default="xt_per_90"),
    limit: int = Query(default=30, ge=1, le=300),
    service: AnalyticsService = Depends(get_analytics_service),
) -> list[PlayerXTItem]:
    return service.get_players_xt(min_minutes=min_minutes, team=team, sort_by=sort_by, limit=limit)


@router.get("/players/{player_id}/profile", response_model=PlayerProfileResponse)
def player_profile(
    player_id: int,
    team: str | None = Query(default=None),
    service: AnalyticsService = Depends(get_analytics_service),
) -> PlayerProfileResponse:
    result = service.get_player_profile(player_id=player_id, team_name=team)
    if result is None:
        raise HTTPException(status_code=404, detail=f"Player {player_id} not found")
    return result


@router.get("/teams/{team_name}/profile", response_model=ClubProfileResponse)
def club_profile(
    team_name: str,
    service: AnalyticsService = Depends(get_analytics_service),
) -> ClubProfileResponse:
    result = service.get_club_profile(team_name=team_name)
    if result is None:
        raise HTTPException(status_code=404, detail=f"Club '{team_name}' not found")
    return result


@router.get("/matches", response_model=list[MatchSummary])
def matches(
    team: str | None = Query(default=None),
    service: AnalyticsService = Depends(get_analytics_service),
) -> list[MatchSummary]:
    return service.list_matches(team=team)


@router.get("/matches/{match_id}/tactics", response_model=MatchTacticsResponse)
def match_tactics(
    match_id: int,
    service: AnalyticsService = Depends(get_analytics_service),
) -> MatchTacticsResponse:
    result = service.get_match_tactics(match_id)
    if result is None:
        raise HTTPException(status_code=404, detail=f"Match {match_id} not found")
    return result


@router.post("/chat", response_model=ChatResponse)
def chat(
    payload: ChatRequest,
    agent: TacticalChatAgent = Depends(get_chat_agent),
) -> ChatResponse:
    return agent.ask(question=payload.question, history=payload.history, context=payload.context)
