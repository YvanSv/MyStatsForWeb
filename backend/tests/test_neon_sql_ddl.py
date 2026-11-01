"""Le DDL collé dans migrations/neon_multi_provider.sql doit rester identique à celui des modèles (sans base)."""
import re
from pathlib import Path

from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex, CreateTable
from sqlmodel import SQLModel

import app.models  # noqa: F401

SCRIPT = Path(__file__).resolve().parent.parent / "migrations" / "neon_multi_provider.sql"


def _norm(sql: str) -> str:
    return re.sub(r"\s+", " ", str(sql)).replace(" ,", ",").strip()


def test_script_contient_le_ddl_des_modeles():
    script = _norm(SCRIPT.read_text(encoding="utf-8"))
    dialect = postgresql.dialect()
    for table in SQLModel.metadata.sorted_tables:
        create = _norm(CreateTable(table).compile(dialect=dialect))
        if table.name == "trackhistory":  # FK et index ajoutés après la copie (même définitions)
            for col in table.columns:
                assert f"{col.name} " in create
            for fk in table.foreign_key_constraints:
                cols = ", ".join(c.name for c in fk.columns)
                assert f"ALTER TABLE trackhistory ADD FOREIGN KEY({cols})" in script
        else:
            assert create.rstrip(";") + ";" in script, f"DDL différent pour {table.name}"
        for index in table.indexes:
            assert _norm(CreateIndex(index).compile(dialect=dialect)) + ";" in script, index.name
