"""Le DDL collé dans migrations/neon_multi_provider.sql doit rester identique à celui des modèles (sans base)."""
import re
from pathlib import Path

from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import AddConstraint, CreateIndex, CreateTable
from sqlmodel import SQLModel

import app.models  # noqa: F401

SCRIPT = Path(__file__).resolve().parent.parent / "migrations" / "neon_multi_provider.sql"


def _norm(sql: str) -> str:
    return re.sub(r"\s+", " ", str(sql)).replace(" ,", ",").strip()


def test_script_contient_le_ddl_des_modeles():
    script = _norm(SCRIPT.read_text(encoding="utf-8"))
    dialect = postgresql.dialect()
    for table in SQLModel.metadata.sorted_tables:
        deferred = table.name == "trackhistory"
        create = CreateTable(table, include_foreign_key_constraints=[] if deferred else None)
        assert _norm(create.compile(dialect=dialect)) + ";" in script, f"DDL différent pour {table.name}"
        if deferred:
            for fk in table.foreign_key_constraints:
                assert _norm(AddConstraint(fk, isolate_from_table=False).compile(dialect=dialect)) + ";" in script
        for index in table.indexes:
            assert _norm(CreateIndex(index).compile(dialect=dialect)) + ";" in script, index.name
