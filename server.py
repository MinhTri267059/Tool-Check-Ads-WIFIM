"""Backward-compatible server entrypoint delegating to backend packages."""
from __future__ import annotations

import database
from backend.app import PORT, RequestHandler, resolve_http_get_target, run_server
from backend.routes.api import handle_api_get, handle_api_post
from backend.services.meta_ads import (
    extract_access_token_from_cookie,
    extract_all_tokens_from_cookie,
    fetch_live_meta_ads_data,
    normalize_act_id,
    parse_insight_actions,
    probe_graph_account_token,
    resolve_three_tier_status_and_budget,
    sanitize_access_token,
)
from backend.services.pdf_zip import (
    build_batch_zip_bytes,
    build_standalone_report_html,
    find_chrome_binary,
    load_bundled_print_css,
    render_single_report_file,
    safe_filename_slug,
)

__all__ = [
    "PORT",
    "database",
    "RequestHandler",
    "resolve_http_get_target",
    "run_server",
    "handle_api_get",
    "handle_api_post",
    "find_chrome_binary",
    "safe_filename_slug",
    "load_bundled_print_css",
    "build_standalone_report_html",
    "render_single_report_file",
    "build_batch_zip_bytes",
    "normalize_act_id",
    "sanitize_access_token",
    "extract_all_tokens_from_cookie",
    "extract_access_token_from_cookie",
    "probe_graph_account_token",
    "parse_insight_actions",
    "resolve_three_tier_status_and_budget",
    "fetch_live_meta_ads_data",
]

if __name__ == "__main__":
    run_server()
