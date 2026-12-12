import pytest


@pytest.mark.parametrize(("field", "value"), [
    ("slug", "admin"), ("avatar_url", "image-invalide"),
])
def test_erreur_de_validateur_personnalise_renvoie_du_json(client, make_user, field, value):
    make_user(slug="test-validation", session_id="test-validation")
    client.cookies.set("session_id", "test-validation")
    response = client.patch("/edit-profile/test-validation", json={field: value})
    assert response.status_code == 422
    error, = response.json()["detail"]
    assert error["loc"] == ["body", field]
    assert error["msg"]
