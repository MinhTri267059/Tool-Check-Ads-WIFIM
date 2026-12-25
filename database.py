"""Backward-compatible database facade delegating to backend.repositories.db."""
from __future__ import annotations

import os

from backend.repositories.db import (
    get_connection,
    get_db_stats,
    init_db,
    load_full_state_from_db,
    migrate_legacy_json_if_needed,
    query_project_metrics_by_sql_window,
    reset_all_db,
    sync_full_state_to_db,
)

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ads_monitor.db")
LEGACY_JSON_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ads_data.json")

__all__ = [
    "DB_PATH",
    "LEGACY_JSON_PATH",
    "get_connection",
    "init_db",
    "migrate_legacy_json_if_needed",
    "get_db_stats",
    "load_full_state_from_db",
    "sync_full_state_to_db",
    "query_project_metrics_by_sql_window",
    "reset_all_db",
]
