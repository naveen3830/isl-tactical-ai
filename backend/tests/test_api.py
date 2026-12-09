from pathlib import Path

from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.api.routes import get_chat_agent
from app.core.config import Settings
from app.db.sqlite_repo import SQLiteAnalyticsRepository
from app.main import app
from app.services.chat_agent import AnswerSynthesis, SQLPlan, TacticalChatAgent

BACKEND_DIR = Path(__file__).resolve().parents[1]
DB_PATH = BACKEND_DIR / "data" / "isl.db"


class FakeGateway:
    def __init__(self, responses: list[BaseModel]) -> None:
        self.responses = list(responses)
        self.prompts: list[str] = []

    def generate_structured(self, prompt: str, schema: type[BaseModel]) -> BaseModel:
        self.prompts.append(prompt)
        return self.responses.pop(0)


client = TestClient(app)


def test_health_and_overview():
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["matches"] == 115

    r_ov = client.get("/api/overview")
    assert r_ov.status_code == 200
    data = r_ov.json()
    assert len(data["teams"]) == 11
    assert len(data["xt_grid"]) == 96
    assert data["top_players"][0]["player_name"] == "Greg Stewart"
    assert len(data["xg_benchmarks"]) == 2


def test_players_filter_and_match_tactics():
    r_players = client.get("/api/players/xt", params={"team": "Goa", "min_minutes": 600, "sort_by": "invalid_col"})
    assert r_players.status_code == 200
    players = r_players.json()
    assert len(players) > 0
    assert all(p["team_name"] == "Goa" for p in players)

    r_matches = client.get("/api/matches")
    assert r_matches.status_code == 200
    assert len(r_matches.json()) == 115

    # ISL 2021/22 Final
    r_fin = client.get("/api/matches/3827767/tactics")
    assert r_fin.status_code == 200
    fin = r_fin.json()
    assert len(fin["team_stats"]) == 2
    assert len(fin["network_nodes"]) > 0
    assert len(fin["defensive_hulls"]) > 0
    assert len(fin["shots"]) > 0

    r_missing = client.get("/api/matches/99999999/tactics")
    assert r_missing.status_code == 404


def test_chat_conceptual_mode():
    fake = FakeGateway(
        [
            SQLPlan(
                intent="conceptual",
                conceptual_headline="PPDA measures pressing intensity by counting opponent passes per defensive action.",
                conceptual_bullets=[
                    "**Formula**: Opponent passes in build-up zone divided by tackles, interceptions, and fouls high up.",
                    "**Scale**: Lower PPDA equals a more aggressive high press.",
                ],
                conceptual_takeaway="Pair PPDA with Field Tilt to separate high pressing from actual box dominance.",
                followups=["Which ISL team had the lowest PPDA?"],
            )
        ]
    )
    repo = SQLiteAnalyticsRepository(DB_PATH)
    agent = TacticalChatAgent(repo=repo, settings=Settings(), gateway=fake)
    app.dependency_overrides[get_chat_agent] = lambda: agent
    try:
        res = client.post("/api/chat", json={"question": "What is PPDA?"})
        assert res.status_code == 200
        body = res.json()
        assert body["mode"] == "conceptual"
        assert body["sql"] is None
        assert "PPDA" in body["answer"]
        assert body["headline"] and len(body["bullets"]) == 2
        assert body["takeaway"] is not None
    finally:
        app.dependency_overrides.clear()


def test_chat_text_to_sql_self_retry_and_real_db():
    fake = FakeGateway(
        [
            # First attempt intentionally fails with invalid column
            SQLPlan(intent="sql_data", sql="SELECT player_name, nonexistent_col FROM player_season_stats"),
            # Retry recovers with valid SQLite query
            SQLPlan(
                intent="sql_data",
                sql="SELECT player_name, team_name, goals FROM player_season_stats ORDER BY goals DESC LIMIT 3",
            ),
            AnswerSynthesis(
                headline="Bartholomew Ogbeche led ISL 2021/22 scorers with 18 goals.",
                bullets=["**Bartholomew Ogbeche (Hyderabad):** 18 goals"],
                takeaway="Strong conversion rate across 20 appearances.",
                followups=["Who had the highest xT per 90?"],
            ),
        ]
    )
    repo = SQLiteAnalyticsRepository(DB_PATH)
    agent = TacticalChatAgent(repo=repo, settings=Settings(), gateway=fake)
    app.dependency_overrides[get_chat_agent] = lambda: agent
    try:
        res = client.post("/api/chat", json={"question": "Who were the top 3 goal scorers?"})
        assert res.status_code == 200
        body = res.json()
        assert body["mode"] == "sql_data"
        assert body["row_count"] == 3
        assert len(body["rows"]) == 3
        assert "Ogbeche" in str(body["rows"])
        assert len(fake.prompts) == 3  # plan + retry + synthesis
    finally:
        app.dependency_overrides.clear()


def test_chat_blocks_malicious_sql():
    fake = FakeGateway(
        [
            SQLPlan(intent="sql_data", sql="DROP TABLE shots;"),
            SQLPlan(intent="sql_data", sql="DELETE FROM matches;"),
        ]
    )
    repo = SQLiteAnalyticsRepository(DB_PATH)
    agent = TacticalChatAgent(repo=repo, settings=Settings(), gateway=fake)
    app.dependency_overrides[get_chat_agent] = lambda: agent
    try:
        res = client.post("/api/chat", json={"question": "Delete everything"})
        assert res.status_code == 200
        body = res.json()
        assert body["mode"] == "error"
    finally:
        app.dependency_overrides.clear()


def test_player_and_club_profiles():
    # Greg Stewart profile
    r_p = client.get("/api/players/13322/profile")
    assert r_p.status_code == 200
    profile = r_p.json()
    assert profile["player"]["player_name"] == "Greg Stewart"
    assert profile["player"]["team_name"] == "Jamshedpur"
    assert profile["player"]["shot_assists"] == 62
    assert len(profile["shots"]) > 0
    assert len(profile["top_actions"]) > 0
    assert 0.0 <= profile["percentiles"]["xt_per_90"] <= 100.0

    # Transferred player (Chhangte) disambiguated by club
    r_p_club = client.get("/api/players/124743/profile", params={"team": "Mumbai City"})
    assert r_p_club.status_code == 200
    assert r_p_club.json()["player"]["team_name"] == "Mumbai City"

    r_p_missing = client.get("/api/players/99999999/profile")
    assert r_p_missing.status_code == 404

    # Club tactical profile (Goa)
    r_c = client.get("/api/teams/Goa/profile")
    assert r_c.status_code == 200
    club = r_c.json()
    assert club["team"]["team_name"] == "Goa"
    assert len(club["play_patterns"]) > 0
    assert len(club["counterpress_zones"]) > 0
    assert len(club["top_players"]) > 0

    r_c_missing = client.get("/api/teams/NonExistentClub/profile")
    assert r_c_missing.status_code == 404


def test_chat_passes_ui_context():
    fake = FakeGateway(
        [
            SQLPlan(
                intent="sql_data",
                sql="SELECT team_name, xg, ppda FROM match_team_stats WHERE match_id = 3827767",
            ),
            AnswerSynthesis(
                headline="Hyderabad matched Kerala Blasters closely in the Final.",
                bullets=["**Hyderabad (SC Delhi)**: 1.41 xG"],
                takeaway="Tight tactical margin.",
                followups=["Who scored in the Final?"],
            ),
        ]
    )
    repo = SQLiteAnalyticsRepository(DB_PATH)
    agent = TacticalChatAgent(repo=repo, settings=Settings(), gateway=fake)
    app.dependency_overrides[get_chat_agent] = lambda: agent
    try:
        res = client.post(
            "/api/chat",
            json={
                "question": "Compare the teams in this match",
                "context": {
                    "tab": "match",
                    "selected_match_id": 3827767,
                    "team_filter": "Hyderabad (SC Delhi)",
                    "selected_player_name": "Bartholomew Ogbeche",
                },
            },
        )
        assert res.status_code == 200
        assert "selected_match_id=3827767" in fake.prompts[0]
        assert "selected_club=Hyderabad (SC Delhi)" in fake.prompts[0]
        assert "selected_player=Bartholomew Ogbeche" in fake.prompts[0]
    finally:
        app.dependency_overrides.clear()
