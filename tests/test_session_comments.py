import json
from types import SimpleNamespace

import pytest

import api.services.logging as logging_service


@pytest.fixture(autouse=True)
def local_history(tmp_path, monkeypatch):
    monkeypatch.delenv("K_SERVICE", raising=False)
    monkeypatch.setattr(logging_service, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(logging_service, "QUESTION_LOG_PATH", tmp_path / "question_log.json")
    monkeypatch.setattr(logging_service, "_azure_sync_is_enabled", lambda: False)
    return tmp_path


def test_complete_records_are_separated_by_session(local_history):
    logging_service.save_question_response(
        "q1", "Question 1", "Answer 1", model_used="model",
        session_id="session-a", username="question-user",
    )
    logging_service.save_question_response("q2", "Question 2", "Answer 2", session_id="session-a")
    logging_service.save_question_response("q3", "Question 3", "Answer 3", session_id="../../session-b")
    for question_id, comment in [("q1", "First"), ("q2", "Second"), ("q3", "Third")]:
        assert logging_service.add_comment_to_question(question_id, comment, "reviewer")
    assert not logging_service.add_comment_to_question("missing", "No question", "reviewer")
    for vote in (True, False):
        assert logging_service.add_like_to_question("q1", vote)["status"] == "success"
    assert logging_service.add_like_to_question("missing", True)["status"] == "error"

    files = list((local_history / "logs" / "question_logs").glob("*.json"))
    assert len(files) == 2
    contents = [json.loads(path.read_text(encoding="utf-8")) for path in files]
    assert sorted(sorted(item) for item in contents) == [["q1", "q2"], ["q3"]]
    first = next(item["q1"] for item in contents if "q1" in item)
    assert first["question"] == "Question 1"
    assert first["response"] == "Answer 1"
    assert first["model_used"] == "model"
    assert first["username"] == "question-user"
    assert first["session_id"] == "session-a"
    assert first["timestamp"]
    assert first["likes"]["like"] is False
    assert first["comments"][0]["comment"] == "First"
    assert first["comments"][0]["username"] == "reviewer"
    assert first["comments"][0]["timestamp"]
    assert not logging_service.QUESTION_LOG_PATH.exists()

    entries = logging_service.get_question_log_with_comments()
    assert [entry["comments"][0]["comment"] for entry in entries] == ["First", "Second", "Third"]
    assert logging_service.add_comment_to_question("q1", "Updated", "other reviewer")
    first = logging_service.get_question_log_with_comments()[0]
    assert first["comments"][0]["comment"] == "Updated"
    assert first["comments"][0]["username"] == "other reviewer"
    assert first["question"] == "Question 1"
    assert first["likes"]["like"] is False


@pytest.mark.parametrize("separate_comments", [False, True])
def test_legacy_questions_and_separate_comments_are_migrated(local_history, separate_comments):
    old = {"question_id": "old", "question": "Question", "response": "Answer",
           "comments": [{"comment": "Earlier"}], "likes": {"like": True}}
    logging_service.QUESTION_LOG_PATH.write_text(json.dumps([old]), encoding="utf-8")
    if separate_comments:
        logging_service._write_session_comments("legacy:old", {"old": [
            {"comment": "Revised", "username": "reviewer"}
        ]})
    entries = logging_service.get_question_log_with_comments()
    assert entries[0]["question"] == "Question"
    assert entries[0]["response"] == "Answer"
    assert entries[0]["likes"]["like"] is True
    assert entries[0]["comments"][0]["comment"] == ("Revised" if separate_comments else "Earlier")
    assert not logging_service.QUESTION_LOG_PATH.exists()
    assert logging_service.get_question_log_with_comments() == entries
    assert logging_service.add_comment_to_question("old", "New", "reviewer")
    assert logging_service.get_question_log_with_comments()[0]["comments"][0]["comment"] == "New"


def test_entries_without_session_id_have_separate_files(local_history):
    logging_service.save_question_response("q1", "One", "Answer")
    logging_service.save_question_response("q2", "Two", "Answer")
    assert len(list((local_history / "logs" / "question_logs").glob("*.json"))) == 2
    assert len(logging_service.get_question_log_with_comments()) == 2


def test_invalid_legacy_log_is_not_deleted(local_history):
    logging_service.QUESTION_LOG_PATH.write_text("{}", encoding="utf-8")
    with pytest.raises(ValueError, match="Invalid history format"):
        logging_service.get_question_log_with_comments()
    assert logging_service.QUESTION_LOG_PATH.exists()


def test_reset_deletes_history_files_and_legacy_log(local_history):
    logging_service.save_question_response("q1", "Question", "Answer", session_id="session")
    logging_service._write_history_file("question_comments/old.json", {})
    logging_service.QUESTION_LOG_PATH.write_text("[]", encoding="utf-8")
    unrelated = local_history / "other.json"
    unrelated.write_text("{}", encoding="utf-8")
    app_log = local_history / "logs" / "nutrifaq.log"
    app_log.write_text("Application log", encoding="utf-8")
    assert logging_service.reset_question_log() == []
    assert not list((local_history / "logs" / "question_logs").iterdir())
    assert not list((local_history / "question_comments").iterdir())
    assert not logging_service.QUESTION_LOG_PATH.exists()
    assert unrelated.exists()
    assert app_log.read_text(encoding="utf-8") == "Application log"
    assert logging_service.get_question_log_with_comments() == []
    assert logging_service.reset_question_log() == []
    logging_service.save_question_response("q2", "New question", "New answer", session_id="session")
    assert [entry["question_id"] for entry in logging_service.get_question_log_with_comments()] == ["q2"]
    assert not logging_service.QUESTION_LOG_PATH.exists()


@pytest.mark.parametrize("old_folder", ["question_comments", "question_logs"])
def test_old_folder_is_migrated_without_losing_records(local_history, old_folder, monkeypatch):
    monkeypatch.setattr(
        logging_service, "QUESTION_LOG_PATH", local_history / "nutrifaq-dbase-main" / "question_log.json"
    )
    entry = {"question_id": "q1", "question": "Question", "response": "Answer", "session_id": "session"}
    name = logging_service._comment_file_name("session")
    old_name = name.replace("logs/question_logs/", old_folder + "/")
    logging_service._write_history_file(old_name, {"q1": entry})
    assert logging_service.get_question_log_with_comments() == [entry]
    assert not (logging_service.QUESTION_LOG_PATH.parent / old_name).exists()
    assert json.loads((local_history / name).read_text(encoding="utf-8")) == {"q1": entry}


@pytest.fixture(params=["azure", "gcs"])
def cloud_history(request, monkeypatch):
    stored = {}
    failures = set()

    class Blob:
        def __init__(self, name):
            self.name = name

        def exists(self):
            return self.name in stored

        def upload_blob(self, payload, overwrite):
            assert overwrite
            if "upload" in failures:
                raise OSError("upload failed")
            stored[self.name] = payload

        def upload_from_string(self, payload, content_type):
            assert content_type == "application/json"
            self.upload_blob(payload, overwrite=True)

        def download_blob(self):
            return self

        def readall(self):
            return stored[self.name].encode("utf-8")

        def download_as_text(self):
            return stored[self.name]

        def delete_blob(self):
            if "delete" in failures:
                raise OSError("delete failed")
            del stored[self.name]

        def delete(self):
            self.delete_blob()

    class Container:
        def get_blob_client(self, name):
            return Blob(name)

        def blob(self, name):
            return Blob(name)

        def list_blobs(self, prefix=None, name_starts_with=None):
            return [Blob(name) for name in stored if name.startswith(prefix or name_starts_with)]

    if request.param == "gcs":
        monkeypatch.setenv("K_SERVICE", "test")
        monkeypatch.setattr(logging_service, "_gcs_history_location", lambda: (Container(), "config/"))
    else:
        monkeypatch.setattr(logging_service, "_azure_sync_is_enabled", lambda: True)
        monkeypatch.setattr(logging_service, "has_blob_storage_config", lambda: True)
        monkeypatch.setenv("AZURE_CONFIG_BLOB_PREFIX", "config")
        monkeypatch.setattr(logging_service, "get_container_client", lambda name: Container())
    return SimpleNamespace(stored=stored, failures=failures, backend=request.param)


def test_cloud_history_is_complete_and_reset_deletes_only_history(cloud_history, local_history):
    logging_service.save_question_response(
        "q1", "Question 1", "Answer 1", session_id="session-a", username="user"
    )
    logging_service.save_question_response("q2", "Question 2", "Answer 2", session_id="session-b")
    assert logging_service.add_comment_to_question("q1", "Note", "reviewer")
    assert logging_service.add_like_to_question("q1", True)["status"] == "success"
    assert len(cloud_history.stored) == 2
    assert all(name.startswith("config/logs/question_logs/") for name in cloud_history.stored)

    for path in (local_history / "logs" / "question_logs").glob("*.json"):
        path.unlink()
    entries = logging_service.get_question_log_with_comments()
    assert entries[0]["username"] == "user"
    assert entries[0]["response"] == "Answer 1"
    assert entries[0]["comments"][0]["comment"] == "Note"
    assert entries[0]["likes"]["like"] is True
    cloud_history.stored["config/other.json"] = "{}"
    cloud_history.stored["elsewhere/question_logs/keep.json"] = "{}"
    cloud_history.stored["config/question_comments/old.json"] = "{}"
    assert logging_service.reset_question_log() == []
    assert set(cloud_history.stored) == {"config/other.json", "elsewhere/question_logs/keep.json"}
    assert logging_service.get_question_log_with_comments() == []


@pytest.mark.parametrize("old_folder", ["question_comments", "question_logs"])
def test_cloud_folder_migration_preserves_existing_records_and_retries(cloud_history, old_folder):
    name = logging_service._comment_file_name("session")
    old_name = name.replace("logs/question_logs/", old_folder + "/")
    first = {"question_id": "q1", "question": "First", "response": "Answer", "session_id": "session"}
    second = {"question_id": "q2", "question": "Second", "response": "Answer", "session_id": "session"}
    cloud_history.stored["config/" + old_name] = json.dumps({"q1": first})
    cloud_history.stored["config/" + name] = json.dumps({"q2": second})
    cloud_history.failures.add("upload")
    with pytest.raises(OSError, match="upload failed"):
        logging_service.get_question_log_with_comments()
    assert "config/" + old_name in cloud_history.stored
    cloud_history.failures.clear()
    assert logging_service.get_question_log_with_comments() == [first, second]
    assert "config/" + old_name not in cloud_history.stored
    assert json.loads(cloud_history.stored["config/" + name]) == {"q1": first, "q2": second}


def test_cloud_migration_preserves_legacy_data_on_failure(cloud_history):
    legacy = {"question_id": "q1", "question": "Question", "response": "Answer", "session_id": "session"}
    cloud_history.stored["config/question_log.json"] = json.dumps([legacy])
    name = "config/" + logging_service._comment_file_name("session")
    cloud_history.stored[name] = json.dumps({"q1": [{"comment": "Saved", "username": "reviewer"}]})
    cloud_history.failures.add("upload")
    with pytest.raises(OSError, match="upload failed"):
        logging_service.get_question_log_with_comments()
    assert "config/question_log.json" in cloud_history.stored
    cloud_history.failures.clear()
    entry = logging_service.get_question_log_with_comments()[0]
    assert entry["question"] == "Question"
    assert entry["response"] == "Answer"
    assert entry["comments"][0]["comment"] == "Saved"
    assert "config/question_log.json" not in cloud_history.stored


def test_cloud_migration_includes_local_legacy_cache_only_for_azure(local_history, cloud_history):
    stored = {"question_id": "remote", "question": "Remote question", "response": "Answer"}
    local = {"question_id": "local", "question": "Local question", "response": "Answer"}
    logging_service.QUESTION_LOG_PATH.write_text(json.dumps([local]), encoding="utf-8")
    cloud_history.stored["config/question_log.json"] = json.dumps([stored])
    entries = logging_service.get_question_log_with_comments()
    expected_ids = {"local", "remote"} if cloud_history.backend == "azure" else {"remote"}
    assert {entry["question_id"] for entry in entries} == expected_ids


def test_cloud_feedback_and_reset_failures_are_reported(cloud_history):
    logging_service.save_question_response("q1", "Question", "Answer", session_id="session")
    cloud_history.failures.add("upload")
    with pytest.raises(OSError, match="upload failed"):
        logging_service.add_comment_to_question("q1", "Note", "reviewer")
    with pytest.raises(OSError, match="upload failed"):
        logging_service.add_like_to_question("q1", True)
    cloud_history.failures.clear()
    cloud_history.failures.add("delete")
    with pytest.raises(OSError, match="delete failed"):
        logging_service.reset_question_log()
