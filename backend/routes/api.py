from __future__ import annotations

import json
import re
import urllib.parse
from datetime import datetime

from backend.repositories import db
from backend.services import meta_ads, pdf_zip


def _json_response(status: int, payload: object, extra_headers: dict[str, str] | None = None) -> tuple[int, dict[str, str], bytes]:
    headers = {"Content-Type": "application/json; charset=utf-8"}
    if extra_headers:
        headers.update(extra_headers)
    return status, headers, json.dumps(payload, ensure_ascii=False).encode("utf-8")


def handle_api_get(path_and_query: str) -> tuple[int, dict[str, str], bytes] | None:
    path = urllib.parse.urlsplit(path_and_query or "/").path
    if path != "/api" and not path.startswith("/api/"):
        return None

    if path == "/api/data":
        return _json_response(200, db.load_full_state_from_db())

    if path == "/api/db-stats":
        return _json_response(200, db.get_db_stats())

    return _json_response(404, {"ok": False, "error": f"Unknown API endpoint: {path}"})


def handle_api_post(path_and_query: str, body: dict) -> tuple[int, dict[str, str], bytes] | None:
    path = urllib.parse.urlsplit(path_and_query or "/").path
    if path != "/api" and not path.startswith("/api/"):
        return None

    body = body if isinstance(body, dict) else {}

    if path == "/api/save":
        db.sync_full_state_to_db(body)
        return _json_response(200, {"ok": True, "dbStats": db.get_db_stats()})

    if path == "/api/reset":
        clean_state = db.reset_all_db()
        return _json_response(200, clean_state)

    if path == "/api/query-window":
        project_id = str(body.get("projectId") or "").strip()
        start_date = str(body.get("startDate") or "").strip()
        end_date = str(body.get("endDate") or "").strip()
        cmp_start = str(body.get("compareStartDate") or "").strip()
        cmp_end = str(body.get("compareEndDate") or "").strip()
        if not project_id or not start_date or not end_date:
            return _json_response(
                400,
                {"ok": False, "error": "Thiếu projectId, startDate hoặc endDate."},
            )
        sql_camps, sql_daily = db.query_project_metrics_by_sql_window(
            project_id, start_date, end_date, cmp_start, cmp_end
        )
        return _json_response(
            200,
            {
                "ok": True,
                "campaigns": sql_camps if sql_camps is not None else [],
                "dailyMetrics": sql_daily if sql_daily is not None else [],
            },
        )

    if path == "/api/cache-window":
        raw_pids = body.get("projectIds")
        project_ids = (
            [str(x).strip() for x in raw_pids if str(x).strip()]
            if isinstance(raw_pids, list)
            else None
        )
        start_date = str(body.get("startDate") or "").strip()
        end_date = str(body.get("endDate") or "").strip()
        cmp_start = str(body.get("compareStartDate") or "").strip()
        cmp_end = str(body.get("compareEndDate") or "").strip()
        today_iso = str(body.get("todayIso") or "").strip()
        if not start_date or not end_date:
            return _json_response(
                400,
                {"ok": False, "error": "Thiếu startDate hoặc endDate."},
            )
        win_res = db.query_projects_cache_window(
            project_ids,
            start_date,
            end_date,
            cmp_start=cmp_start,
            cmp_end=cmp_end,
            today_iso=today_iso,
        )
        projects_map = win_res.get("projects") or {}
        return _json_response(
            200,
            {
                "ok": True,
                "projects": projects_map,
                "projectsById": projects_map,
                "compareStartDate": win_res.get("compareStartDate", cmp_start),
                "compareEndDate": win_res.get("compareEndDate", cmp_end),
            },
        )

    if path == "/api/sync-chunk":
        project_id = str(body.get("projectId") or "").strip()
        raw_acc_id = str(body.get("accountId") or "").strip()
        act_id = meta_ads.normalize_act_id(raw_acc_id)
        cookie_str = str(body.get("cookie") or "")
        token_str = str(body.get("accessToken") or "")
        chunk_start = str(body.get("chunkStart") or "").strip()
        chunk_end = str(body.get("chunkEnd") or "").strip()
        include_meta = bool(body.get("includeMetadata", True))
        today_iso = str(body.get("todayIso") or "").strip()
        if not act_id or not chunk_start or not chunk_end:
            return _json_response(
                400,
                {"ok": False, "error": "Thiếu accountId, chunkStart hoặc chunkEnd."},
            )
        chunk_res = meta_ads.fetch_meta_chunk_data(
            act_id,
            cookie_str,
            token_str,
            chunk_start,
            chunk_end,
            include_metadata=include_meta,
        )
        if not chunk_res.get("ok"):
            return _json_response(200, chunk_res)

        db_acc_id = raw_acc_id or act_id
        if project_id:
            with db.get_connection() as conn:
                p_row = conn.execute(
                    "SELECT account_id FROM projects WHERE project_id = ?",
                    (project_id,),
                ).fetchone()
                if p_row and p_row["account_id"]:
                    db_acc_id = str(p_row["account_id"])

        save_res = db.save_synced_chunk_to_db(
            project_id,
            db_acc_id,
            chunk_start,
            chunk_end,
            chunk_res.get("campaignsMeta"),
            chunk_res.get("dailyMetrics"),
            today_iso=today_iso,
        )
        return _json_response(
            200,
            {
                "ok": True,
                "chunkStart": chunk_start,
                "chunkEnd": chunk_end,
                "savedDays": save_res["savedDays"],
                "dailyRowCount": save_res["dailyRowCount"],
                "refreshedToken": chunk_res.get("refreshedToken", ""),
                "dbStats": db.get_db_stats(),
            },
        )

    if path == "/api/sync-account":
        project_id = body.get("projectId", "")
        act_id = meta_ads.normalize_act_id(body.get("accountId", ""))
        cookie_str = body.get("cookie", "")
        token_str = body.get("accessToken", "")
        start_date = body.get("startDate", "2026-10-29")
        end_date = body.get("endDate", "2026-11-27")
        cmp_start = body.get("compareStartDate", "2026-09-29")
        cmp_end = body.get("compareEndDate", "2026-10-28")

        fetch_res = meta_ads.fetch_live_meta_ads_data(
            project_id, act_id, cookie_str, token_str, start_date, end_date, cmp_start, cmp_end
        )
        return _json_response(200, fetch_res)

    if path == "/api/test-connection":
        account_id = meta_ads.normalize_act_id(body.get("accountId", ""))
        credential = str(body.get("credential", "") or "")
        token_str = meta_ads.sanitize_access_token(body.get("accessToken", ""))

        has_valid_cookie_keys = ("c_user=" in credential and "xs=" in credential)
        has_valid_token_format = ("EAA" in token_str or "EAA" in credential)

        live_note = ""
        is_explicitly_expired = False
        working_token = ""

        if token_str:
            ok_probe, acc_info, probe_err = meta_ads.probe_graph_account_token(account_id, token_str, credential)
            if ok_probe:
                working_token = token_str
                live_note = f"✓ Token hoạt động tốt trên Meta Graph API! Tài khoản: {(acc_info or {}).get('name', account_id)} ({account_id})."
            elif has_valid_cookie_keys:
                cand_tokens, ext_err = meta_ads.extract_all_tokens_from_cookie(account_id, credential)
                for ct in cand_tokens:
                    ok_c, acc_c, _ = meta_ads.probe_graph_account_token(account_id, ct, credential)
                    if ok_c:
                        working_token = ct
                        live_note = f"✓ Token cũ bị lỗi ({probe_err}), đã tự động trích xuất Token {ct[:6]}... mới từ Cookie và kết nối thành công tới {(acc_c or {}).get('name', account_id)}!"
                        break
                if not working_token:
                    is_explicitly_expired = True
                    if ext_err and ("checkpoint" in ext_err.lower() or "chuyển hướng tới trang đăng nhập" in ext_err.lower()):
                        live_note = ext_err
                    else:
                        live_note = f"Token lỗi ({probe_err}). Hãy xóa ô Token EAAB cũ và dán Token EAAG từ business.facebook.com/content_management hoặc cập nhật Cookie mới."
            else:
                is_explicitly_expired = True
                live_note = f"Token không gọi được Graph API ({probe_err}). Khuyên dùng Token EAAG từ business.facebook.com/content_management."
            ok_flag = not is_explicitly_expired
        elif has_valid_cookie_keys:
            c_user_match = re.search(r"c_user=([0-9]+)", credential)
            c_uid = c_user_match.group(1) if c_user_match else ""
            cand_tokens, err = meta_ads.extract_all_tokens_from_cookie(account_id, credential)
            for ct in cand_tokens:
                ok_c, acc_c, _ = meta_ads.probe_graph_account_token(account_id, ct, credential)
                if ok_c:
                    working_token = ct
                    live_note = f"✓ Đã xác thực Cookie (c_user={c_uid}) & tự động lấy Token {ct[:6]}... kết nối thành công tới {(acc_c or {}).get('name', account_id)}!"
                    break
            if not working_token:
                if err and ("checkpoint" in err.lower() or "chuyển hướng tới trang đăng nhập" in err.lower()):
                    is_explicitly_expired = True
                    live_note = err
                elif cand_tokens:
                    live_note = f"Cookie (c_user={c_uid}) đã trích xuất được {len(cand_tokens)} token nhưng chưa đọc được {account_id} — kiểm tra lại quyền truy cập của Via trên tài khoản này."
                else:
                    live_note = f"Phiên Cookie hợp lệ (c_user={c_uid}; xs=OK) — Đã lưu trong SQLite. Nếu quét bị chặn, hãy dán thêm Token EAAG từ business.facebook.com/content_management."
            ok_flag = not is_explicitly_expired
        elif has_valid_token_format:
            ok_flag = True
            live_note = "Khóa Access Token (EAA...) đã lưu vào SQLite Database."
        else:
            ok_flag = False
            live_note = "Chuỗi Cookie thiếu khóa c_user= hoặc xs= (Hoặc chưa nhập Access Token EAAG.../EAAB...)."

        result = {
            "ok": ok_flag,
            "accountId": account_id,
            "status": "active" if ok_flag else "expired",
            "refreshedToken": working_token,
            "verifiedAt": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "message": live_note,
        }
        return _json_response(200, result)

    if path == "/api/export-pdf":
        sheet_html = str(body.get("sheetHtml") or "").strip()
        if not sheet_html:
            return _json_response(400, {"ok": False, "error": "Thiếu nội dung HTML báo cáo A4."})
        pdf_name, pdf_bytes = pdf_zip.build_single_pdf_bytes({
            "projectName": body.get("projectName") or "DU_AN",
            "reportTitle": body.get("reportTitle") or "Báo cáo Facebook Ads",
            "startDate": body.get("startDate") or "",
            "endDate": body.get("endDate") or "",
            "sheetHtml": sheet_html,
        })
        if not pdf_bytes or not pdf_name:
            return _json_response(
                422,
                {
                    "ok": False,
                    "fallbackPrint": True,
                    "error": "Máy chưa có trình duyệt Edge/Chrome để xuất file PDF trực tiếp; dùng hộp thoại In để lưu PDF.",
                },
            )
        headers = {
            "Content-Type": "application/pdf",
            "Content-Disposition": f'attachment; filename="{pdf_name}"',
            "X-Export-Filename": pdf_name,
            "Content-Length": str(len(pdf_bytes)),
        }
        return 200, headers, pdf_bytes

    if path == "/api/export-batch-zip":
        batch_name = body.get("batchName") or "BAO_CAO_HANG_LOAT"
        items = body.get("items") or []
        if not items:
            return _json_response(400, {"ok": False, "error": "Không có dự án nào để xuất ZIP."})

        zip_bytes = pdf_zip.build_batch_zip_bytes(batch_name, items)
        ts = datetime.now().strftime("%Y%m%d_%H%M")
        zip_fname = f"{pdf_zip.safe_filename_slug(batch_name, 'BAO_CAO_HANG_LOAT')}_{ts}.zip"
        headers = {
            "Content-Type": "application/zip",
            "Content-Disposition": f'attachment; filename="{zip_fname}"',
            "X-Export-Filename": zip_fname,
            "Content-Length": str(len(zip_bytes)),
        }
        return 200, headers, zip_bytes

    if path == "/api/shutdown":
        return _json_response(200, {"ok": True}, extra_headers={"X-Trigger-Shutdown": "1"})

    return _json_response(404, {"ok": False, "error": f"Unknown API endpoint: {path}"})
