import pytest


@pytest.mark.parametrize("payload", [{"display_name": None}, {"perms": None}, {"bio": "a" * 501}])
def test_edition_refuse_les_champs_invalides_sans_modifier_le_profil(client, make_user, payload):
    make_user(slug="test-edition", session_id="test-edition")
    client.cookies.set("session_id", "test-edition")
    path = "/edit-profile/test-edition"
    original = client.get(path).json()
    assert client.patch(path, json=payload).status_code == 422
    assert client.get(path).json() == original


def test_on_peut_effacer_son_slug_si_d_autres_comptes_n_en_ont_pas(client, make_user):
    make_user()
    user = make_user(slug="test-slug", session_id="test-slug")
    client.cookies.set("session_id", "test-slug")
    response = client.patch("/edit-profile/test-slug", json={"slug": None})
    assert response.status_code == 200 and response.json()["user"]["slug"] is None
    assert client.get(f"/edit-profile/{user.id}").status_code == 200


def test_ancien_profil_sans_reglages_reste_prive_et_modifiable(client, make_user):
    make_user(slug="test-prive", session_id="test-prive", perms=None)
    for path in ("/profile/test-prive", "/profile/simple/test-prive", "/profile/tops/test-prive", "/profile/dashboard/test-prive"):
        assert client.get(path).status_code == 403

    client.cookies.set("session_id", "test-prive")
    settings = client.get("/edit-profile/test-prive")
    assert settings.status_code == 200
    assert not any(settings.json()["perms"].values())

    update = client.patch("/edit-profile/test-prive", json={"perms": {"profile": True}})
    assert update.status_code == 200
    assert update.json()["user"]["perms"] == {
        "profile": True, "stats": False, "favorites": False, "history": False, "dashboard": False,
    }
