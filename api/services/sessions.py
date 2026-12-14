"""
Session Management Utilities

This module provides functions for managing conversation sessions in the Nutrifaq Agent backend.
"""
from datetime import datetime, timedelta
from collections import deque
from math import ceil
from threading import RLock
from time import monotonic
from typing import Dict
import uuid

# Session storage
conversation_sessions: Dict[str, Dict] = {}
SESSION_TIMEOUT = timedelta(hours=2)
_session_lock = RLock()


def clean_old_sessions():
    """
    Delete expired conversation sessions from the in-memory session store.
    """
    with _session_lock:
        now = datetime.now()
        expired_sessions = [
            sid for sid, session in conversation_sessions.items()
            if now - session['last_activity'] > SESSION_TIMEOUT
        ]
        for sid in expired_sessions:
            del conversation_sessions[sid]


def get_or_create_session(session_id: str = None) -> tuple[str, dict]:
    """
    Retrieve an existing session or create a new one if not found.

    Args:
        session_id (str, optional): The session ID to retrieve or create. If None, a new session is created.

    Returns:
        tuple: (session_id, session_dict)
    """
    if not session_id:
        session_id = str(uuid.uuid4())
    
    with _session_lock:
        clean_old_sessions()
        if session_id not in conversation_sessions:
            conversation_sessions[session_id] = {
                'messages': [],
                'created_at': datetime.now(),
                'last_activity': datetime.now(),
                'links': {},
                'refusals': set(),
            }

        session = conversation_sessions[session_id]
        session.setdefault('links', {})
        session.setdefault('refusals', set())
        session['last_activity'] = datetime.now()
        return session_id, session


def reset_session(session_id: str = None):
    """
    Reset a conversation session by session ID.

    Args:
        session_id (str, optional): The session ID to reset.

    Returns:
        dict: Status and message about the reset operation.
    """
    with _session_lock:
        if session_id and session_id in conversation_sessions:
            del conversation_sessions[session_id]
            return {"status": "success", "message": "Session reset"}
    return {"status": "info", "message": "No active session to reset"}


def get_session_info(session_id: str):
    """
    Get information about a conversation session.

    Args:
        session_id (str): The session ID to retrieve info for.

    Returns:
        dict: Session information (exists, message count, timestamps, etc.).
    """
    if session_id in conversation_sessions:
        session = conversation_sessions[session_id]
        return {
            "exists": True,
            "message_count": len(session['messages']),
            "created_at": session['created_at'].isoformat(),
            "last_activity": session['last_activity'].isoformat()
        }
    return {"exists": False}


def record_session_request(session: dict) -> int:
    """Record an allowed request, or return the seconds until one is allowed."""
    with _session_lock:
        now = monotonic()
        requests = session.setdefault("_request_times", deque())
        while requests and requests[0] <= now - 3600:
            requests.popleft()
        if len(requests) >= 30:
            return max(1, ceil(requests[0] + 3600 - now))
        requests.append(now)
        return 0
