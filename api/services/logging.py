"""
Logging Utilities

This module provides functions for logging questions, responses, comments, and likes in the Nutrifaq Agent backend.
"""
from pathlib import Path
from datetime import datetime
import hashlib
import json
import logging
import logging.handlers
import os
import queue
import threading

from api.services.blob_storage_service import get_container_client, has_blob_storage_config, upload_file_to_blob

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = PROJECT_ROOT.parent
DEFAULT_DEBUG_KB_ROOT = REPO_ROOT / "nutrifaq-dbase-main"
QUESTION_LOG_PATH = DEFAULT_DEBUG_KB_ROOT / "question_log.json"
question_log_lock = threading.Lock()
_azure_sync_dispatch_lock = threading.Lock()
_azure_sync_in_flight: set[str] = set()


def _azure_sync_is_enabled() -> bool:
    """Return True only when Azure sync is explicitly enabled for this environment."""
    for env_name in (
        "NUTRIFAQ_ENABLE_AZURE_SYNC",
        "ENABLE_LOCAL_DEBUG_AZURE_SYNC",
        "ENABLE_AZURE_SYNC",
    ):
        raw_value = (os.getenv(env_name) or "").strip().lower()
        if not raw_value:
            continue
        if raw_value in {"1", "true", "yes", "on"}:
            return True
        if raw_value in {"0", "false", "no", "off"}:
            return False
    return False


def _config_blob_container_name() -> str:
    return os.getenv("AZURE_CONFIG_BLOB_CONTAINER", "nutrifaq-config").strip()


def _config_blob_prefix() -> str:
    return os.getenv("AZURE_CONFIG_BLOB_PREFIX", "").strip("/")


def _build_blob_path(relative_path: str) -> str:
    prefix = _config_blob_prefix()
    return f"{prefix}/{relative_path}" if prefix and relative_path else relative_path


def _sync_local_file_to_azure(local_path: Path, blob_name: str) -> None:
    path_key = f"{str(local_path.resolve())}|{blob_name}"
    with _azure_sync_dispatch_lock:
        if path_key in _azure_sync_in_flight:
            return
        _azure_sync_in_flight.add(path_key)

    def _worker() -> None:
        try:
            if not _azure_sync_is_enabled() or not has_blob_storage_config():
                return
            if not local_path.exists():
                return
            try:
                upload_file_to_blob(
                    _build_blob_path(blob_name),
                    local_path,
                    overwrite=True,
                    container_name=_config_blob_container_name(),
                )
            except Exception as exc:
                logger.warning("[Azure Sync] Failed to sync %s to %s: %s", local_path, blob_name, exc)
        finally:
            with _azure_sync_dispatch_lock:
                _azure_sync_in_flight.discard(path_key)

    thread = threading.Thread(
        target=_worker,
        name=f"azure-file-sync-{local_path.name}",
        daemon=True,
    )
    thread.start()


class AzureSyncFileHandler(logging.FileHandler):
    """File handler that writes locally and syncs to Azure only when triggered explicitly."""

    def emit(self, record: logging.LogRecord) -> None:
        super().emit(record)

    def sync_to_azure(self) -> None:
        try:
            log_path = Path(self.baseFilename)
            rel_blob_name = "logs/" + log_path.name if log_path.name != "question_log.json" else "question_log.json"
            _sync_local_file_to_azure(log_path, rel_blob_name)
        except Exception as exc:  # pragma: no cover - defensive logging guard
            logger.warning("[Azure Sync] Log file sync hook failed for %s: %s", self.baseFilename, exc)


def sync_log_file_to_azure(log_path: str | Path | None = None) -> None:
    """Upload the current app log file to Azure asynchronously (non-blocking)."""
    if log_path is None:
        configured_path = os.getenv("LOG_FILE_PATH", "logs/nutrifaq.log").strip()
        if not configured_path:
            configured_path = "logs/nutrifaq.log"
        candidate = Path(configured_path)
        if not candidate.is_absolute():
            candidate = (REPO_ROOT / candidate).resolve()
        log_path = candidate

    resolved_path = Path(log_path)
    if not resolved_path.exists():
        return

    rel_blob_name = "logs/" + resolved_path.name if resolved_path.name != "question_log.json" else "question_log.json"
    _sync_local_file_to_azure(resolved_path, rel_blob_name)


def configure_logging() -> Path:
    """Configure a single file log sink for the application and scripts."""
    configured_path = os.getenv("LOG_FILE_PATH", "logs/nutrifaq.log").strip()
    if not configured_path:
        configured_path = "logs/nutrifaq.log"

    log_path = Path(configured_path)
    if not log_path.is_absolute():
        log_path = (REPO_ROOT / log_path).resolve()

    log_path.parent.mkdir(parents=True, exist_ok=True)
    root_logger = logging.getLogger()
    log_level_name = os.getenv("LOG_LEVEL", "INFO").strip().upper()
    try:
        effective_root_level = getattr(logging, log_level_name)
    except AttributeError:
        effective_root_level = logging.INFO
    root_logger.setLevel(effective_root_level)

    # Azure SDK and HTTP clients are very noisy at INFO; keep them quiet unless explicitly configured.
    for noisy_logger_name in (
        "azure",
        "azure.core",
        "azure.core.pipeline",
        "azure.core.pipeline.policies",
        "azure.core.pipeline.policies.http_logging_policy",
        "azure.storage",
        "urllib3",
        "requests",
    ):
        logging.getLogger(noisy_logger_name).setLevel(logging.WARNING)

    logging.getLogger("api").setLevel(logging.INFO)
    logging.getLogger("app").setLevel(logging.INFO)

    existing_listener = getattr(root_logger, "_nutrifaq_queue_listener", None)
    if existing_listener is not None:
        existing_listener.stop()
    for handler in list(root_logger.handlers):
        root_logger.removeHandler(handler)
        try:
            handler.close()
        except Exception:
            pass

    log_queue = queue.Queue(-1)
    queue_handler = logging.handlers.QueueHandler(log_queue)
    queue_handler.setLevel(logging.INFO)
    root_logger.addHandler(queue_handler)
    root_logger._nutrifaq_queue_handler = queue_handler

    file_handler = AzureSyncFileHandler(log_path, encoding="utf-8")
    file_handler.setLevel(logging.INFO)
    file_handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))

    stream_handler = logging.StreamHandler()
    stream_handler.setLevel(logging.INFO)
    stream_handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))

    listener = logging.handlers.QueueListener(log_queue, file_handler, stream_handler, respect_handler_level=True)
    listener.start()
    root_logger._nutrifaq_queue_listener = listener

    return log_path

GCS_LOG_BLOB_NAME = "question_log.json"


def contains_medical_disclaimer(response_text):
    """
    Detect if a response contains phrases suggesting to consult a professional.
    Returns True if a medical disclaimer is present (no links should be shown).

    Args:
        response_text (str): The response text to check.

    Returns:
        bool: True if a disclaimer is present, False otherwise.
    """
    if not response_text:
        return False
    
    response_lower = response_text.lower()
    
    # French patterns
    french_patterns = [
        'je ne peux pas répondre',
        'je ne peux pas répondre à cette question',
        'consulter un professionnel',
        'consulte un professionnel',
        'consultez un professionnel',
        'consulter votre médecin',
        'consultez votre médecin',
        'parler à un médecin',
        'parlez à un médecin',
        'voir un médecin',
        'voyez un médecin',
        'demander conseil à un professionnel',
        'demandez conseil à un professionnel',
        'avis médical',
        'consultation médicale',
        'professionnel de santé',
        'professionnel de la santé',
        'nutritionniste',
        'diététicien',
    ]
    
    # English patterns
    english_patterns = [
        'i cannot answer',
        'i cannot answer this question',
        'consult a professional',
        'consult your doctor',
        'see a doctor',
        'talk to a doctor',
        'speak to a doctor',
        'seek medical advice',
        'medical consultation',
        'health professional',
        'healthcare professional',
        'nutritionist',
        'dietitian',
    ]
    
    all_patterns = french_patterns + english_patterns
    
    # Check if at least one pattern is present
    for pattern in all_patterns:
        if pattern in response_lower:
            return True
    
    return False


def save_question_response(question_id, question, response, model_used=None, session_id=None, username=None):
    """
    Save the complete question record in its session history file.

    Args:
        question_id (str): The unique ID of the question.
        question (str): The question text.
        response (str): The agent's response.
        model_used (str | None): The LLM model used to generate the answer.
        session_id (str | None): The conversation session ID.
        username (str | None): The authenticated user's name.
    """
    entry = {
        "question_id": question_id,
        "question": question,
        "response": response,
        "model_used": model_used,
        "timestamp": datetime.now().isoformat(),
        "comments": []
    }
    if session_id:
        entry["session_id"] = session_id
    if username:
        entry["username"] = username
    with question_log_lock:
        _migrate_legacy_log()
        session_key = _comment_session_key(entry)
        entries = _read_session_comments(session_key)
        entries[question_id] = entry
        _write_session_comments(session_key, entries)


def reset_question_log():
    """Delete all session history files and the obsolete shared log."""
    with question_log_lock:
        names = set()
        for folder in ("logs/question_logs", "question_logs", "question_comments"):
            names.update(_session_file_names(folder))
            if not os.getenv("K_SERVICE"):
                names.update(
                    f"{folder}/{path.name}"
                    for path in _local_history_path(folder).glob("*.json")
                )
        for name in sorted(names):
            _delete_history_file(name)
        _delete_history_file(GCS_LOG_BLOB_NAME)
    return []


def _gcs_history_location():
    from google.cloud import storage

    gcs_path = os.getenv("GCS_BUCKET_NAME", "").strip()
    if not gcs_path:
        raise RuntimeError("GCS_BUCKET_NAME is required to store session history.")
    parts = gcs_path.split("/", 1)
    prefix = parts[1].strip("/") + "/" if len(parts) > 1 and parts[1].strip("/") else ""
    return storage.Client().bucket(parts[0]), prefix


def _history_blob(name):
    if os.getenv("K_SERVICE"):
        bucket, prefix = _gcs_history_location()
        return bucket.blob(prefix + name)
    if _azure_sync_is_enabled() and has_blob_storage_config():
        return get_container_client(_config_blob_container_name()).get_blob_client(_build_blob_path(name))
    return None


def _local_history_path(name):
    root = REPO_ROOT if name.startswith("logs/") else QUESTION_LOG_PATH.parent
    return root / name


def _read_history_file(name):
    blob = _history_blob(name)
    if blob is not None and blob.exists():
        payload = blob.download_as_text() if os.getenv("K_SERVICE") else blob.download_blob().readall()
    else:
        if blob is not None and (name != GCS_LOG_BLOB_NAME or os.getenv("K_SERVICE")):
            return None
        path = _local_history_path(name)
        if not path.exists():
            return None
        payload = path.read_text(encoding="utf-8")
    data = json.loads(payload)
    expected_type = list if name == GCS_LOG_BLOB_NAME else dict
    if not isinstance(data, expected_type):
        raise ValueError(f"Invalid history format in {name}: expected {expected_type.__name__}.")
    return data


def _delete_history_file(name):
    blob = _history_blob(name)
    if blob is not None and blob.exists():
        if os.getenv("K_SERVICE"):
            blob.delete()
        else:
            blob.delete_blob()
    if not os.getenv("K_SERVICE"):
        _local_history_path(name).unlink(missing_ok=True)


def _session_file_names(folder="logs/question_logs"):
    if os.getenv("K_SERVICE"):
        bucket, prefix = _gcs_history_location()
        prefix += f"{folder}/"
        names = (blob.name for blob in bucket.list_blobs(prefix=prefix))
    elif _azure_sync_is_enabled() and has_blob_storage_config():
        prefix = _build_blob_path(f"{folder}/")
        container = get_container_client(_config_blob_container_name())
        names = (blob.name for blob in container.list_blobs(name_starts_with=prefix))
    else:
        return [
            f"{folder}/{path.name}"
            for path in _local_history_path(folder).glob("*.json")
        ]
    return [
        f"{folder}/" + name[len(prefix):]
        for name in names
        if name.startswith(prefix) and "/" not in name[len(prefix):] and name.endswith(".json")
    ]


def _comment_session_key(entry):
    return str(entry.get("session_id") or f"legacy:{entry['question_id']}")


def _comment_file_name(session_key):
    digest = hashlib.sha256(session_key.encode("utf-8")).hexdigest()
    return f"logs/question_logs/{digest}.json"


def _read_session_comments(session_key):
    entries = _read_history_file(_comment_file_name(session_key))
    return entries if entries is not None else {}


def _write_session_comments(session_key, comments):
    _write_history_file(_comment_file_name(session_key), comments)


def _write_history_file(blob_name, records):
    payload = json.dumps(records, ensure_ascii=False, indent=2)
    blob = _history_blob(blob_name)
    if os.getenv("K_SERVICE"):
        blob.upload_from_string(payload, content_type="application/json")
        return
    path = _local_history_path(blob_name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(payload, encoding="utf-8")
    if blob is not None:
        blob.upload_blob(payload, overwrite=True)


def _migrate_history_folder():
    for folder in ("question_comments", "question_logs"):
        for old_name in _session_file_names(folder):
            new_name = "logs/question_logs/" + old_name.rsplit("/", 1)[1]
            records = _read_history_file(old_name)
            existing = _read_history_file(new_name)
            if existing is not None:
                records = {**records, **existing}
            _write_history_file(new_name, records)
            _delete_history_file(old_name)


def _migrate_legacy_log():
    _migrate_history_folder()
    legacy_entries = _read_history_file(GCS_LOG_BLOB_NAME)
    if legacy_entries is None:
        return
    if not os.getenv("K_SERVICE") and QUESTION_LOG_PATH.exists():
        local_entries = json.loads(QUESTION_LOG_PATH.read_text(encoding="utf-8"))
        if not isinstance(local_entries, list):
            raise ValueError("Invalid history format in local question_log.json: expected list.")
        legacy_entries = list({
            entry["question_id"]: entry for entry in [*legacy_entries, *local_entries]
        }.values())
    sessions = {}
    for entry in legacy_entries:
        session_key = _comment_session_key(entry)
        if session_key not in sessions:
            sessions[session_key] = _read_session_comments(session_key)
        existing = sessions[session_key].get(entry["question_id"])
        if isinstance(existing, dict):
            entry = {**entry, **existing}
        elif isinstance(existing, list):
            entry = {**entry, "comments": existing}
        sessions[session_key][entry["question_id"]] = entry
    for session_key, entries in sessions.items():
        _write_session_comments(session_key, entries)
    _delete_history_file(GCS_LOG_BLOB_NAME)


def _load_session_history():
    _migrate_legacy_log()
    return {name: _read_history_file(name) for name in _session_file_names()}


def get_question_log_with_comments():
    """Return complete conversation records from session history files."""
    with question_log_lock:
        entries = []
        for records in _load_session_history().values():
            for entry in records.values():
                if isinstance(entry, dict):
                    entries.append(entry)
                else:
                    logger.warning("Legacy comments have no associated question record; leaving them unchanged.")
        return sorted(entries, key=lambda entry: entry.get("timestamp", ""))


def add_comment_to_question(question_id, comment, username):
    """Save a comment in the question's session-specific file."""
    with question_log_lock:
        for records in _load_session_history().values():
            entry = records.get(question_id)
            if isinstance(entry, dict):
                entry["comments"] = [{
                    "comment": comment,
                    "username": username,
                    "timestamp": datetime.now().isoformat()
                }]
                _write_session_comments(_comment_session_key(entry), records)
                return True
        return False


def add_like_to_question(question_id: str, like: bool):
    """Add or update a like/dislike vote for a question. Replaces any previous vote."""
    with question_log_lock:
        sessions = _load_session_history()
        if not sessions:
            return {"status": "error", "message": "Log not found"}
        for records in sessions.values():
            entry = records.get(question_id)
            if isinstance(entry, dict):
                entry["likes"] = {
                    "like": like,
                    "timestamp": datetime.now().isoformat()
                }
                _write_session_comments(_comment_session_key(entry), records)
                return {"status": "success", "message": "Vote recorded"}
        return {"status": "error", "message": "Question ID not found"}
