import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.routes import blob, query, report
from api.services.entra_auth_service import EntraUser, get_current_user
from api.services import logging as question_logging


@pytest.fixture
def client(monkeypatch):
    app = FastAPI()
    app.include_router(blob.router)
    app.include_router(query.router)
    app.include_router(report.router)
    monkeypatch.setattr(
        query,
        "_query_agent_response",
        lambda request, query_request, **kwargs: {"debug": kwargs["debug_mode"], "path": kwargs["chroma_db_path"]},
    )
    monkeypatch.setattr(blob, "_list_local_debug_files", lambda *args, **kwargs: [])
    monkeypatch.setattr(report, "reset_question_log", lambda: 0)
    with TestClient(app) as test_client:
        yield test_client


def set_role(client, role):
    async def current_user():
        return EntraUser(
            object_id="test",
            username="test",
            display_name="test",
            role=role,
            token_roles=[],
            claims={},
        )

    client.app.dependency_overrides[get_current_user] = current_user


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("GET", "/api/blob/files", None),
        ("GET", "/api/blob/files/example.txt/download", None),
        ("POST", "/api/blob/files/download-all", ["example.txt"]),
        ("POST", "/api/reset_question_log", None),
        ("GET", "/api/download_log", None),
    ],
)
def test_collaborator_cannot_access_administrative_operations(client, method, path, payload):
    set_role(client, "collaborator")
    response = client.request(method, path, json=payload)
    assert response.status_code == 403


def test_administrator_retains_file_list_and_log_reset(client):
    set_role(client, "admin")
    assert client.get("/api/blob/files").status_code == 200
    assert client.post("/api/reset_question_log").status_code == 200


def test_collaborator_can_query_debug_database_but_not_select_path(client):
    set_role(client, "collaborator")
    payload = {"question": "What is nutrition?"}
    response = client.post("/query_debug", json=payload)
    assert response.status_code == 200
    assert response.json() == {"debug": True, "path": None}
    assert client.post("/query_debug?chroma_db_path=other", json=payload).status_code == 403


def test_debug_query_keeps_admin_override_and_rejects_client(client):
    payload = {"question": "What is nutrition?"}
    set_role(client, "admin")
    response = client.post("/query_debug?chroma_db_path=other", json=payload)
    assert response.status_code == 200
    assert response.json()["path"] == "other"
    set_role(client, "client")
    assert client.post("/query_debug", json=payload).status_code == 403


@pytest.mark.parametrize("role", ["collaborator", "admin"])
def test_validation_feedback_is_saved(role, monkeypatch, tmp_path):
    app = FastAPI()
    app.include_router(query.router)
    app.include_router(report.router)
    log_path = tmp_path / "question_log.json"
    session = {"messages": [], "links": {}}
    monkeypatch.delenv("K_SERVICE", raising=False)
    monkeypatch.setattr(query, "get_or_create_session", lambda session_id: ("session", session))
    monkeypatch.setattr(query, "_resolve_runtime_provider_and_model", lambda *args, **kwargs: (None, None))
    monkeypatch.setattr(query, "_resolve_runtime_chroma_path", lambda **kwargs: None)
    monkeypatch.setattr(query, "get_debug_local_kb_root_folder", lambda: "debug")
    monkeypatch.setattr(query, "ask_question_stream", lambda *args, **kwargs: iter(["Answer"]))
    monkeypatch.setattr(question_logging, "QUESTION_LOG_PATH", log_path)
    monkeypatch.setattr(question_logging, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(question_logging, "_sync_local_file_to_azure", lambda *args: None)
    monkeypatch.setattr(question_logging, "_azure_sync_is_enabled", lambda: False)

    with TestClient(app) as client:
        set_role(client, role)
        response = client.post("/query_debug", json={"question": "What is nutrition?"})
        assert response.status_code == 200
        first_event = response.text.split("\n\n", 1)[0]
        question_id = json.loads(first_event.removeprefix("data: "))["question_id"]
        assert not log_path.exists()
        entry = question_logging.get_question_log_with_comments()[0]
        assert entry["question_id"] == question_id
        assert entry["username"] == "test"
        assert entry["session_id"] == "session"

        response = client.post("/api/add_comment", json={
            "question_id": question_id, "comment": "A factual error", "username": "forged"
        })
        assert response.json()["status"] == "success"
        assert not log_path.exists()
        assert question_logging.get_question_log_with_comments()[0]["comments"][0]["comment"] == "A factual error"
        assert question_logging.get_question_log_with_comments()[0]["comments"][0]["username"] == "test"
        for vote in (True, False):
            response = client.post("/api/like_answer", json={"question_id": question_id, "like": vote})
            assert response.json()["status"] == "success"
            assert question_logging.get_question_log_with_comments()[0]["likes"]["like"] is vote
        set_role(client, "admin")
        report_response = client.get("/api/download_log")
        assert report_response.status_code == 200
        assert report_response.json()[0]["username"] == "test"
        assert report_response.json()[0]["session_id"] == "session"
        assert report_response.json()[0]["comments"][0]["comment"] == "A factual error"
        assert report_response.json()[0]["comments"][0]["username"] == "test"


def test_comment_requires_authenticated_collaborator():
    app = FastAPI()
    app.include_router(report.router)
    with TestClient(app) as client:
        payload = {"question_id": "q1", "comment": "Comment"}
        assert client.post("/api/add_comment", json=payload).status_code == 401
        set_role(client, "client")
        assert client.post("/api/add_comment", json=payload).status_code == 403


@pytest.mark.parametrize("with_records", [False, True])
def test_json_export_consolidates_session_files(tmp_path, monkeypatch, with_records):
    monkeypatch.delenv("K_SERVICE", raising=False)
    monkeypatch.setattr(question_logging, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(question_logging, "QUESTION_LOG_PATH", tmp_path / "question_log.json")
    monkeypatch.setattr(question_logging, "_azure_sync_is_enabled", lambda: False)
    if with_records:
        for index in range(2):
            question_logging.save_question_response(
                f"q{index}", f"Question {index}", f"Answer {index}",
                session_id=f"session-{index}", username="test",
            )
        question_logging.add_comment_to_question("q0", "Note", "reviewer")
        question_logging.add_like_to_question("q1", True)
    expected = question_logging.get_question_log_with_comments()
    files = list((tmp_path / "logs" / "question_logs").glob("*.json"))
    assert len(files) == (2 if with_records else 0)
    before = {path: path.read_bytes() for path in files}
    app = FastAPI()
    app.include_router(report.router)
    with TestClient(app) as client:
        assert client.get("/api/download_log").status_code == 401
        set_role(client, "admin")
        response = client.get("/api/download_log")
        assert response.status_code == 200
        assert response.json() == expected
        assert response.headers["content-type"] == "application/json"
        assert response.headers["content-disposition"] == "attachment; filename=question_logs.json"
    assert {path: path.read_bytes() for path in files} == before
