from app.database import build_engine, sql_echo_enabled


def test_echo_desactive_par_defaut(monkeypatch):
    monkeypatch.delenv("SQL_ECHO", raising=False)
    monkeypatch.delenv("RENDER", raising=False)
    assert sql_echo_enabled() is False
    assert build_engine("sqlite://", echo=sql_echo_enabled()).echo is False


def test_echo_active_par_variable(monkeypatch):
    monkeypatch.delenv("RENDER", raising=False)
    monkeypatch.setenv("SQL_ECHO", "1")
    assert sql_echo_enabled() is True
    assert build_engine("sqlite://", echo=True).echo is True
    monkeypatch.setenv("SQL_ECHO", "0")
    assert sql_echo_enabled() is False


def test_echo_jamais_en_production(monkeypatch):
    monkeypatch.setenv("SQL_ECHO", "1")
    monkeypatch.setenv("RENDER", "true")
    assert sql_echo_enabled() is False


def test_pool_pre_ping_conserve():
    eng = build_engine("sqlite://")
    assert eng.pool._pre_ping is True and eng.pool._recycle == 300
