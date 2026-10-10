import pytest

from migrations.multi_provider import OLD_COLUMNS, MigrationError, build_database_url, check_preconditions


def old():
    return {t: set(c) for t, c in OLD_COLUMNS.items()}


def test_old_schema_ok():
    assert check_preconditions(old(), list(OLD_COLUMNS), False) == []


def test_already_migrated_refused():
    cols = old()
    cols["artist"] = {"id", "name", "image_url"}
    errs = check_preconditions(cols, list(OLD_COLUMNS), False)
    assert any("déjà migrée" in e for e in errs)


def test_legacy_schema_refused():
    assert any("legacy" in e for e in check_preconditions(old(), list(OLD_COLUMNS), True))


def test_missing_and_extra_columns_reported():
    cols = old()
    cols["track"] = (cols["track"] - {"title"}) | {"foo"}
    errs = check_preconditions(cols, list(OLD_COLUMNS), False)
    assert len(errs) == 1 and "title" in errs[0] and "foo" in errs[0]


def test_missing_table_and_unexpected_table():
    cols = old()
    del cols["album"]
    errs = check_preconditions(cols, list(cols) + ["useraccount"], False)
    assert any("public.album absente" in e for e in errs) and any("useraccount" in e for e in errs)


def test_incomplete_existing_enum_refused():
    errs = check_preconditions(old(), list(OLD_COLUMNS), False, {"musicprovider": {"SPOTIFY"}})
    assert any("musicprovider" in e for e in errs)


def test_database_url():
    assert build_database_url("postgres://u:p@h/db") == "postgresql://u:p@h/db"
    with pytest.raises(MigrationError):
        build_database_url(None)
