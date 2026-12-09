"""Vertex AI Gemini Text-to-SQL + Concept Router for ISL Tactical Copilot."""

from __future__ import annotations

import json
import sqlite3
from typing import Any, Literal, Protocol

from pydantic import BaseModel, Field

from app.core.config import Settings
from app.core.sql_guard import UnsafeSQLError
from app.db.base import AnalyticsRepository
from app.schemas.api import ChatContext, ChatMessage, ChatResponse


class SQLPlan(BaseModel):
    intent: Literal["sql_data", "conceptual"]
    sql: str = Field(default="", description="Single read-only SQLite SELECT/WITH query if intent is sql_data.")
    conceptual_headline: str = Field(
        default="",
        description="One crisp 1-sentence core answer if intent is conceptual (max 25 words).",
    )
    conceptual_bullets: list[str] = Field(
        default_factory=list,
        description="2-4 short conceptual bullet points with **bold** lead-ins (no invented ISL stats).",
    )
    conceptual_takeaway: str = Field(
        default="",
        description="One short practical football coaching/interview takeaway (max 25 words).",
    )
    followups: list[str] = Field(default_factory=list)


class AnswerSynthesis(BaseModel):
    headline: str = Field(description="One crisp direct sentence answering the question (max 25 words).")
    bullets: list[str] = Field(
        default_factory=list,
        description="2-4 distinct scannable bullets formatted as '**Entity**: key exact stats'. Never merge bullets into one paragraph.",
    )
    takeaway: str = Field(
        default="",
        description="One concise tactical coaching or statistical interpretation grounded strictly in the returned rows.",
    )
    followups: list[str] = Field(default_factory=list)


def _compose_answer(headline: str, bullets: list[str], takeaway: str) -> str:
    parts: list[str] = []
    if headline.strip():
        parts.append(headline.strip())
    clean_bullets = [b.strip().lstrip("•- ").strip() for b in bullets if b.strip()]
    if clean_bullets:
        parts.append("\n".join(f"- {b}" for b in clean_bullets))
    if takeaway.strip():
        parts.append(f"**Takeaway:** {takeaway.strip()}")
    return "\n\n".join(parts)


class TextGenerationGateway(Protocol):
    def generate_structured(self, prompt: str, schema: type[BaseModel]) -> BaseModel: ...


class VertexAIGeminiGateway:
    """Thin wrapper around the official google-genai SDK configured for Vertex AI."""

    def __init__(self, project_id: str, location: str, model_name: str) -> None:
        from google import genai
        from google.genai import types

        self._types = types
        self._model = model_name
        self._client = genai.Client(
            vertexai=True,
            project=project_id,
            location=location,
        )

    def generate_structured(self, prompt: str, schema: type[BaseModel]) -> BaseModel:
        response = self._client.models.generate_content(
            model=self._model,
            contents=prompt,
            config=self._types.GenerateContentConfig(
                temperature=0.1,
                response_mime_type="application/json",
                response_schema=schema,
            ),
        )
        raw_text = response.text or "{}"
        return schema.model_validate_json(raw_text)


class TacticalChatAgent:
    """Routes between football analytics concepts and grounded SQLite Text-to-SQL execution."""

    def __init__(
        self,
        repo: AnalyticsRepository,
        settings: Settings,
        gateway: TextGenerationGateway | None = None,
    ) -> None:
        self.repo = repo
        self.settings = settings
        self._gateway = gateway

    def _get_gateway(self) -> TextGenerationGateway:
        if self._gateway is not None:
            return self._gateway
        if not self.settings.gcp_project_id:
            raise RuntimeError(
                "GCP_PROJECT_ID is not configured. Set GCP_PROJECT_ID in backend/.env "
                "(locally with `gcloud auth application-default login`) or Cloud Run env vars."
            )
        self._gateway = VertexAIGeminiGateway(
            project_id=self.settings.gcp_project_id,
            location=self.settings.gcp_location,
            model_name=self.settings.gemini_model,
        )
        return self._gateway

    @staticmethod
    def _format_history(history: list[ChatMessage]) -> str:
        if not history:
            return "None"
        return "\n".join(f"{m.role.upper()}: {m.content}" for m in history[-6:])

    @staticmethod
    def _format_context(context: ChatContext | None) -> str:
        if context is None:
            return "None"
        parts: list[str] = []
        if context.tab:
            parts.append(f"active_tab={context.tab}")
        if context.selected_match_id is not None:
            parts.append(f"selected_match_id={context.selected_match_id}")
        if context.team_filter:
            parts.append(f"selected_club={context.team_filter}")
        if context.selected_player_name:
            parts.append(f"selected_player={context.selected_player_name}")
        return ", ".join(parts) if parts else "None"

    def _build_planner_prompt(
        self,
        question: str,
        history: list[ChatMessage],
        context: ChatContext | None = None,
        retry_error: str | None = None,
        bad_sql: str | None = None,
    ) -> str:
        schema_ctx = self.repo.get_schema_context()
        retry_block = ""
        if retry_error:
            retry_block = (
                f"\nPREVIOUS SQL FAILED.\nBad SQL: {bad_sql}\nError: {retry_error}\n"
                "Fix the SQLite query carefully using ONLY valid tables/columns from the schema.\n"
            )

        return f"""You are PitchIQ AI Copilot — a Football Data Scientist & Tactical Assistant.
Decide whether the user's question needs a SQL query against the ISL 2021/22 SQLite database (`sql_data`) OR is a conceptual/glossary/general analytics question (`conceptual`).

Rules for `sql_data`:
- Write ONE valid SQLite `SELECT` (or `WITH ... SELECT`) query.
- NEVER modify data or run DDL/PRAGMA.
- Use `player_season_stats` for player totals/per-90 rates, `teams_season_style` for club PPDA/Field Tilt/points, `matches` + `match_team_stats` for single games, `shots` for shot/xG queries, `xt_grid` for pitch zones, and `events` ONLY when fine-grained minute/action/zone/coordinate filters are needed.
- If Active UI Context is provided and the user asks about "this match", "this game", "this team", or "this player", filter SQL by the corresponding `match_id`, `team_name`, or `player_name`.
- If the user asks for spatial pitch locations ("shot map", "where did X shoot", "passes/carries on pitch"), include `x, y` (plus `end_x, end_y` for passes/carries, or `is_goal, statsbomb_xg, outcome` for shots, `player_name, minute`) so the UI auto-plots a pitch map.
- Team names MUST match the exact normalized values in `teams_season_style` (use `LIKE '%...'` for partial team/player names so accents or full names like `Adrián` or `Greg Stewart` match cleanly!).
- Keep results concise with meaningful `ORDER BY` and `LIMIT`.
- In `conceptual`, fill `conceptual_headline` (1 short direct definition), `conceptual_bullets` (2-4 concise points with **bold** labels), `conceptual_takeaway` (1 practical football use case), and 2-3 `followups` strictly about **ISL 2021/22** or football analytics concepts (never ask about other seasons like 2022/23).

{schema_ctx}

Active UI Context: {self._format_context(context)}

Conversation History:
{self._format_history(history)}
{retry_block}
Current User Question: {question}
"""

    def _build_synthesis_prompt(self, question: str, sql: str, rows: list[dict[str, Any]], truncated: bool) -> str:
        preview_rows = rows[:40]
        return f"""You are StepOut ISL Tactical Copilot.
Answer the user's question concisely using ONLY the exact numbers in the SQL result rows below.

Strict Grounding & Formatting Rules:
1. Never invent or guess any number, player, team, or match not present in the rows.
2. `headline`: Write ONE short, direct answer sentence (max 22 words). Do NOT cram every row into the headline.
3. `bullets`: Provide 2 to 4 crisp bullets (`**Player or Team**: exact metrics`), adding detail without repeating the headline verbatim.
4. `takeaway`: Add ONE short analytical/tactical insight (max 25 words) — e.g. xG overperformance, pass vs carry balance, or pressing impact.
5. If zero rows came back, say honestly in `headline` that no matching records exist in ISL 2021/22 and suggest checking player/team spelling.
6. `followups`: Suggest 2-3 short next questions strictly about **ISL 2021/22** (never other seasons).

User Question: {question}
Executed SQL: {sql}
Returned Row Count: {len(rows)} (truncated={truncated})
Result Rows (JSON):
{json.dumps(preview_rows, ensure_ascii=False)}
"""

    def ask(
        self,
        question: str,
        history: list[ChatMessage] | None = None,
        context: ChatContext | None = None,
    ) -> ChatResponse:
        hist = history or []
        try:
            gateway = self._get_gateway()
        except Exception as exc:
            return ChatResponse(
                mode="error",
                answer=f"Vertex AI setup incomplete: {exc}",
            )

        try:
            plan = gateway.generate_structured(
                self._build_planner_prompt(question, hist, context=context), SQLPlan
            )
        except Exception as exc:
            return ChatResponse(
                mode="error",
                answer=f"Vertex AI Gemini call failed: {exc}",
            )

        if not isinstance(plan, SQLPlan):
            plan = SQLPlan.model_validate(plan.model_dump())

        if plan.intent == "conceptual":
            c_headline = plan.conceptual_headline.strip() or "Ask me about xT, xG, PPDA, Field Tilt, or any ISL 2021/22 stat."
            c_bullets = [b.strip() for b in plan.conceptual_bullets[:4] if b.strip()]
            c_takeaway = plan.conceptual_takeaway.strip()
            return ChatResponse(
                mode="conceptual",
                answer=_compose_answer(c_headline, c_bullets, c_takeaway),
                headline=c_headline,
                bullets=c_bullets,
                takeaway=c_takeaway or None,
                followups=plan.followups[:3],
            )

        # Execute generated SQL with up to 1 self-correction retry
        candidate_sql = plan.sql
        last_error: str | None = None
        query_res = None

        for attempt in range(2):
            try:
                query_res = self.repo.query_readonly(candidate_sql, max_rows=self.settings.sql_max_rows)
                break
            except (UnsafeSQLError, sqlite3.Error) as exc:
                last_error = str(exc)
                if attempt == 0:
                    try:
                        retry_plan = gateway.generate_structured(
                            self._build_planner_prompt(
                                question, hist, context=context, retry_error=last_error, bad_sql=candidate_sql
                            ),
                            SQLPlan,
                        )
                        if isinstance(retry_plan, SQLPlan) and retry_plan.sql.strip():
                            candidate_sql = retry_plan.sql
                            continue
                    except Exception:
                        break
                return ChatResponse(
                    mode="error",
                    answer=f"Could not execute a safe read-only SQL query for this question ({last_error}). Try rephrasing with a specific team, player, or metric.",
                    sql=candidate_sql,
                )

        assert query_res is not None
        headline: str | None = None
        bullets: list[str] = []
        takeaway: str | None = None
        try:
            synth = gateway.generate_structured(
                self._build_synthesis_prompt(question, query_res.sql, query_res.rows, query_res.truncated),
                AnswerSynthesis,
            )
            if not isinstance(synth, AnswerSynthesis):
                synth = AnswerSynthesis.model_validate(synth.model_dump())
            headline = synth.headline.strip() or f"Found {query_res.row_count} matching record(s)."
            bullets = [b.strip() for b in synth.bullets[:4] if b.strip()]
            takeaway = synth.takeaway.strip() or None
            answer_text = _compose_answer(headline, bullets, takeaway or "")
            followups = synth.followups[:3]
        except Exception:
            answer_text = f"Executed SQL and returned {query_res.row_count} row(s)."
            followups = []

        return ChatResponse(
            mode="sql_data",
            answer=answer_text,
            headline=headline,
            bullets=bullets,
            takeaway=takeaway,
            sql=query_res.sql,
            columns=query_res.columns,
            rows=query_res.rows,
            row_count=query_res.row_count,
            truncated=query_res.truncated,
            followups=followups,
        )
