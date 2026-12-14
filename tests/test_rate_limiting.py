import json
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import app
from api.routes import query, tts
from api.services import sessions
from api.services.entra_auth_service import require_client_or_query_key, require_collaborator


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(sessions, "conversation_sessions", {})
    monkeypatch.setattr(query, "_resolve_runtime_provider_and_model", lambda *args, **kwargs: (None, None))
    monkeypatch.setattr(query, "_resolve_runtime_chroma_path", lambda **kwargs: None)
    monkeypatch.setattr(query, "ask_question_stream", lambda *args, **kwargs: iter(["__REFUSAL__"]))
    monkeypatch.setattr(query, "save_question_response", lambda *args, **kwargs: None)
    app.dependency_overrides[require_client_or_query_key] = lambda: None
    app.dependency_overrides[require_collaborator] = lambda: SimpleNamespace(role="admin", username="test")
    try:
        yield TestClient(app, client=("192.0.2.1", 50000))
    finally:
        app.dependency_overrides.pop(require_client_or_query_key, None)
        app.dependency_overrides.pop(require_collaborator, None)


def test_chat_limit_is_shared_across_endpoints_per_conversation(client):
    headers = {"Origin": "https://third-party.example"}
    other_client = TestClient(app, client=("192.0.2.2", 50000))
    response = client.post("/query", headers=headers, json={"question": "first"})
    assert response.status_code == 200
    session_id = json.loads(response.text.split("\n\n", 1)[0].removeprefix("data: "))["session_id"]
    payload = {"question": "test", "session_id": session_id}

    for index in range(29):
        endpoint = "/query" if index % 2 == 0 else "/query_debug"
        caller = client if index % 2 == 0 else other_client
        assert caller.post(endpoint, json=payload).status_code == 200

    response = client.post("/query", headers=headers, json=payload)
    assert response.status_code == 429
    assert 1 <= int(response.headers["retry-after"]) <= 3600
    assert response.headers["access-control-allow-origin"] == headers["Origin"]
    assert client.post("/query", json={"question": "new conversation"}).status_code == 200


def test_limit_is_rolling_and_has_no_daily_cap(monkeypatch):
    clock = [1_000.0]
    monkeypatch.setattr(sessions, "monotonic", lambda: clock[0])
    session = {}
    for _ in range(3):
        assert [sessions.record_session_request(session) for _ in range(30)] == [0] * 30
        assert sessions.record_session_request(session) == 3600
        clock[0] += 3600
    assert sessions.record_session_request(session) == 0


def test_concurrent_requests_cannot_exceed_conversation_limit():
    session = {}
    with ThreadPoolExecutor(max_workers=20) as executor:
        results = list(executor.map(lambda _: sessions.record_session_request(session), range(100)))
    assert results.count(0) == 30
    assert sum(value > 0 for value in results) == 70


def test_non_chat_endpoints_have_no_ip_limit(client, monkeypatch):
    monkeypatch.setattr(tts, "get_openai_client", lambda: None)
    assert [client.get("/").status_code for _ in range(51)] == [200] * 51
    assert [client.post("/api/tts", json={"text": "test"}).status_code for _ in range(11)] == [500] * 11
