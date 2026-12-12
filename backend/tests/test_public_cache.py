def test_classement_cache_par_filtres_et_non_par_session_sql(client, public_cache):
    path = "/data/all/tracks"
    first = client.get(path, params={"artist": "Alpha", "limit": 4})
    repeat = client.get(path, params={"limit": 4, "artist": "Alpha"})
    other_filter = client.get(path, params={"artist": "Beta", "limit": 4})
    other_route = client.get("/data/all/albums", params={"artist": "Alpha", "limit": 4})

    responses = [first, repeat, other_filter, other_route]
    assert [response.status_code for response in responses] == [200] * 4
    assert [response.headers["X-FastAPI-Cache"] for response in responses] == ["MISS", "HIT", "MISS", "MISS"]
    assert first.json() == repeat.json()
