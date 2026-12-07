import pytest

from app.core.sql_guard import UnsafeSQLError, validate_and_limit_sql


def test_allows_select_and_adds_limit():
    q = validate_and_limit_sql("SELECT player_name, xt_per_90 FROM player_season_stats ORDER BY xt_per_90 DESC;", max_rows=50)
    assert q.endswith("LIMIT 50")
    assert not q.startswith("DELETE")


def test_allows_cte_with_query():
    sql = """
    WITH top_teams AS (
        SELECT team_name, ppda FROM teams_season_style
    )
    SELECT * FROM top_teams ORDER BY ppda ASC
    """
    q = validate_and_limit_sql(sql, max_rows=20)
    assert "WITH top_teams" in q
    assert q.endswith("LIMIT 20")


def test_clamps_excessive_limit():
    q = validate_and_limit_sql("SELECT * FROM matches LIMIT 9999", max_rows=100)
    assert "LIMIT 100" in q
    assert "SELECT * FROM (" in q


def test_ignores_keywords_inside_string_literals():
    q = validate_and_limit_sql("SELECT * FROM matches WHERE stadium LIKE '%DROP; DELETE%'", max_rows=25)
    assert q.endswith("LIMIT 25")


@pytest.mark.parametrize(
    "bad_sql",
    [
        "",
        "   ",
        "DROP TABLE matches",
        "DELETE FROM shots WHERE 1=1",
        "UPDATE matches SET home_score = 99",
        "INSERT INTO teams_season_style VALUES ('Fake')",
        "PRAGMA table_info(matches)",
        "ATTACH DATABASE '/tmp/x.db' AS hack",
        "SELECT * FROM matches; DROP TABLE events",
        "SELECT load_extension('evil.so')",
    ],
)
def test_blocks_unsafe_sql(bad_sql: str):
    with pytest.raises(UnsafeSQLError):
        validate_and_limit_sql(bad_sql, max_rows=100)
