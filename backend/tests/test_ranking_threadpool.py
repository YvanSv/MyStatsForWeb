import asyncio

import pytest

from app.data.everyone import tracks as global_tracks
from app.data.my import tracks as personal_tracks


@pytest.mark.parametrize(("scope", "module"), [("all", global_tracks), ("my", personal_tracks)])
def test_les_requetes_de_classement_ne_bloquent_pas_la_boucle(
    client, make_user, public_cache, monkeypatch, scope, module,
):
    make_user(session_id="test-classements")
    client.cookies.set("session_id", "test-classements")
    get_stats = module.get_entity_stats
    ran_in_worker = []

    def check_worker(*args, **kwargs):
        with pytest.raises(RuntimeError, match="no running event loop"):
            asyncio.get_running_loop()
        ran_in_worker.append(True)
        return get_stats(*args, **kwargs)

    monkeypatch.setattr(module, "get_entity_stats", check_worker)
    assert client.get(f"/data/{scope}/tracks").status_code == 200
    assert ran_in_worker == [True]
