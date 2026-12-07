"""Strict read-only SQL validator for LLM-generated queries."""

from __future__ import annotations

import re

FORBIDDEN_KEYWORDS = {
    "INSERT",
    "UPDATE",
    "DELETE",
    "DROP",
    "ALTER",
    "CREATE",
    "REPLACE",
    "TRUNCATE",
    "ATTACH",
    "DETACH",
    "PRAGMA",
    "VACUUM",
    "REINDEX",
    "EXPLAIN",
    "GRANT",
    "REVOKE",
    "EXEC",
    "EXECUTE",
    "MERGE",
    "CALL",
}

# Matches SQL string literals so keywords/semicolons inside quotes aren't misread
_STRING_OR_COMMENT_RE = re.compile(
    r"'(?:''|[^'])*'|\"(?:\"\"|[^\"])*\"|--[^\n]*|/\*.*?\*/",
    flags=re.DOTALL,
)


class UnsafeSQLError(ValueError):
    """Raised when an LLM-generated SQL query violates read-only guardrails."""


def _mask_literals_and_strip_comments(sql: str) -> tuple[str, str]:
    """Return (comment_free_sql, sql_with_literals_masked)."""

    def _strip_comment(match: re.Match[str]) -> str:
        text = match.group(0)
        if text.startswith("--") or text.startswith("/*"):
            return " "
        return text

    clean_sql = _STRING_OR_COMMENT_RE.sub(_strip_comment, sql).strip()

    def _mask_literal(match: re.Match[str]) -> str:
        text = match.group(0)
        if text.startswith("'") or text.startswith('"'):
            return "''"
        return " "

    masked = _STRING_OR_COMMENT_RE.sub(_mask_literal, clean_sql)
    return clean_sql, masked


def validate_and_limit_sql(sql: str, max_rows: int = 100) -> str:
    """Validate that SQL is a single read-only SELECT/WITH query and enforce row limit."""
    if not sql or not sql.strip():
        raise UnsafeSQLError("SQL query cannot be empty.")

    clean_sql, masked = _mask_literals_and_strip_comments(sql)

    # Allow at most one trailing semicolon, never multiple statements
    clean_sql = clean_sql.rstrip(";").strip()
    masked_no_trailing = masked.rstrip(";").strip()
    if ";" in masked_no_trailing:
        raise UnsafeSQLError("Multiple SQL statements are not allowed.")

    if not clean_sql:
        raise UnsafeSQLError("SQL query contains no executable statement.")

    tokens = re.findall(r"\b[A-Za-z_][A-Za-z0-9_]*\b", masked_no_trailing)
    if not tokens:
        raise UnsafeSQLError("No valid SQL tokens found.")

    first_kw = tokens[0].upper()
    if first_kw not in {"SELECT", "WITH"}:
        raise UnsafeSQLError(f"Only SELECT or WITH queries are permitted (got {first_kw}).")

    for tok in tokens:
        if tok.upper() in FORBIDDEN_KEYWORDS:
            raise UnsafeSQLError(f"Forbidden SQL keyword detected: {tok.upper()}")

    # Also block sqlite_master / sqlite_schema system introspection abuse? Keep allowed only via schema prompt,
    # or allow standard queries while blocking sqlite_temp_master/load_extension functions
    if re.search(r"\b(load_extension|randomblob|zeroblob)\s*\(", masked_no_trailing, flags=re.IGNORECASE):
        raise UnsafeSQLError("Disallowed SQLite built-in function.")

    # Enforce bounded LIMIT if missing or excessive
    limit_match = re.search(r"\bLIMIT\s+(\d+)\b(?:\s+OFFSET\s+\d+\s*)?$", masked_no_trailing, flags=re.IGNORECASE)
    if limit_match:
        requested = int(limit_match.group(1))
        if requested > max_rows:
            # Replace excessive limit cleanly via final bounded slice
            return f"SELECT * FROM ({clean_sql}) AS _bounded LIMIT {max_rows}"
        return clean_sql

    return f"{clean_sql} LIMIT {max_rows}"
