"""Repository interface so SQLite can be swapped for BigQuery cleanly."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass(slots=True)
class QueryResult:
    sql: str
    columns: list[str]
    rows: list[dict[str, Any]]
    row_count: int
    truncated: bool = False


class AnalyticsRepository(Protocol):
    def healthcheck(self) -> dict[str, Any]: ...

    def query_readonly(self, sql: str, max_rows: int = 100) -> QueryResult: ...

    def fetch_all(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]: ...

    def fetch_one(self, sql: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None: ...

    def get_schema_context(self) -> str: ...
