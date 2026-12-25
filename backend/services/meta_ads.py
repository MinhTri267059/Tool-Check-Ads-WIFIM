from __future__ import annotations

import hashlib
import json
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor

from backend.repositories import db


_BASE_GRAPH_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json",
}
_AD_META_FIELDS = (
    "id,name,effective_status,configured_status,adset_id,campaign_id,"
    "adset{id,name,effective_status,daily_budget,lifetime_budget},"
    "campaign{id,name,objective,effective_status,daily_budget,lifetime_budget}"
)
_ADSET_META_FIELDS = (
    "id,name,campaign_id,effective_status,configured_status,daily_budget,lifetime_budget,"
    "campaign{id,name,objective,effective_status,daily_budget,lifetime_budget}"
)
_RATE_LIMIT_CODES = {"4", "17", "32", "613", "80004"}


def normalize_act_id(raw_id: str) -> str:
    cleaned = re.sub(r"[^0-9]", "", str(raw_id or ""))
    return f"act_{cleaned}" if cleaned else str(raw_id or "").strip()


def sanitize_cookie_header(raw_cookie: str) -> str:
    """Normalize a raw Cookie header string by stripping newlines and optional 'Cookie:' prefix."""
    s = str(raw_cookie or "").replace("\r", " ").replace("\n", " ").strip()
    if s.lower().startswith("cookie:"):
        s = s[7:].strip()
    return s


class _GraphPayloadError(Exception):
    def __init__(self, code: str, message: str):
        self.code = str(code or "")
        self.message = str(message or "Unknown error")
        super().__init__(self.message)


def _parse_graph_error(exc: Exception) -> tuple[str, bool, bool]:
    """Convert a Graph API exception into (vietnamese_message, is_rate_limited, is_auth_error)."""
    if isinstance(exc, _GraphPayloadError):
        low = exc.message.lower()
        is_rl = exc.code in _RATE_LIMIT_CODES or "limit reached" in low
        is_auth = (
            exc.code == "190"
            or "error validating access token" in low
            or "session has expired" in low
            or "error loading application" in low
        )
        prefix = (
            "Meta Graph API tạm giới hạn tốc độ gọi"
            if is_rl
            else "Meta Graph API lỗi"
        )
        code_part = f" (code {exc.code})" if exc.code else ""
        return f"{prefix}{code_part}: {exc.message}", is_rl, is_auth

    if isinstance(exc, urllib.error.HTTPError):
        err_body = exc.read().decode("utf-8", errors="ignore")
        err_code = ""
        err_msg = err_body[:240]
        try:
            err_obj = json.loads(err_body).get("error") or {}
            err_msg = err_obj.get("message") or err_body[:240]
            err_code = str(err_obj.get("code", ""))
        except Exception:
            pass
        low = f"{err_msg}".lower()
        is_rl = err_code in _RATE_LIMIT_CODES or "limit reached" in low
        is_auth = (
            err_code == "190"
            or exc.code == 401
            or "error validating access token" in low
            or "session has expired" in low
            or "error loading application" in low
        )
        if is_rl:
            msg = f"Meta Graph API tạm giới hạn tốc độ gọi (HTTP {exc.code} · code {err_code or '?'}): {err_msg}"
        elif err_code:
            msg = f"Meta Graph API lỗi HTTP {exc.code} (code {err_code}): {err_msg}"
        else:
            msg = f"Meta Graph API trả về lỗi HTTP {exc.code}: {err_msg}"
        return msg, is_rl, is_auth

    if isinstance(exc, (urllib.error.URLError, TimeoutError)):
        return f"Không thể kết nối tới Meta Graph API: {str(exc)}", False, False

    if isinstance(exc, (json.JSONDecodeError, ValueError)):
        return f"Dữ liệu phản hồi từ Meta Graph API không hợp lệ: {str(exc)}", False, False

    return f"Lỗi gọi Meta Graph API: {str(exc)}", False, False


def graph_get_json(
    url: str,
    hdrs: dict,
    timeout_sec: int = 7,
    ctx: ssl.SSLContext | None = None,
) -> dict:
    """Perform a read-only GET request to Meta Graph API and decode JSON."""
    req = urllib.request.Request(url, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout_sec, context=ctx) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    if isinstance(payload, dict) and payload.get("error"):
        err_obj = payload.get("error") or {}
        raise _GraphPayloadError(err_obj.get("code", ""), err_obj.get("message", "Unknown error"))
    return payload


def graph_get_all_pages_ex(
    first_url: str,
    hdrs: dict,
    timeout_sec: int = 7,
    max_extra_pages: int = 2,
    first_payload: dict | None = None,
    strict: bool = False,
    ctx: ssl.SSLContext | None = None,
) -> tuple[list, bool]:
    """Fetch paginated Graph API results; re-raises page 2..N errors when strict=True."""
    all_items = []
    payload_cur = (
        first_payload
        if first_payload is not None
        else graph_get_json(first_url, hdrs, timeout_sec, ctx=ctx)
    )
    all_items.extend(payload_cur.get("data") or [])
    pages_left = max_extra_pages
    next_url = (payload_cur.get("paging") or {}).get("next")
    while next_url and pages_left > 0:
        try:
            payload_cur = graph_get_json(next_url, hdrs, timeout_sec, ctx=ctx)
            all_items.extend(payload_cur.get("data") or [])
            next_url = (payload_cur.get("paging") or {}).get("next")
            pages_left -= 1
        except Exception:
            if strict:
                raise
            break
    return all_items, bool(next_url)


def graph_get_all_pages(
    first_url: str,
    hdrs: dict,
    timeout_sec: int = 7,
    max_extra_pages: int = 2,
    first_payload: dict | None = None,
    strict: bool = False,
    ctx: ssl.SSLContext | None = None,
) -> list:
    items, _ = graph_get_all_pages_ex(
        first_url,
        hdrs,
        timeout_sec,
        max_extra_pages,
        first_payload,
        strict=strict,
        ctx=ctx,
    )
    return items


def _resolve_ads_metadata_session(
    act_id: str,
    cookie_clean: str,
    pasted_token: str,
    ctx: ssl.SSLContext,
) -> tuple[dict | None, str, str, dict, str, bool, set[str]]:
    """Resolve a working token + headers by probing /{act_id}/ads, falling back to cookie extraction."""
    def try_fetch_with_token(tok: str) -> tuple[dict | None, str | None, bool, bool]:
        graph_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/ads"
            f"?fields={urllib.parse.quote(_AD_META_FIELDS)}&limit=250&access_token={urllib.parse.quote(tok)}"
        )
        last_error = ""
        is_rate_limit = False
        for use_cookie in (False, True):
            if use_cookie and not cookie_clean:
                continue
            hdrs = dict(_BASE_GRAPH_HEADERS)
            if use_cookie:
                hdrs["Cookie"] = cookie_clean
            try:
                return graph_get_json(graph_url, hdrs, 7, ctx=ctx), None, use_cookie, False
            except Exception as e:
                last_error, is_rl, _ = _parse_graph_error(e)
                if is_rl:
                    is_rate_limit = True
                    break
                if "error loading application" in last_error.lower():
                    break
                if not isinstance(e, urllib.error.HTTPError):
                    break
        return None, last_error, False, is_rate_limit

    payload = None
    working_token = ""
    refreshed_token = ""
    working_used_cookie = False
    last_err = ""
    hit_rate_limit = False
    tried_tokens: set[str] = set()

    if pasted_token:
        tried_tokens.add(pasted_token)
        payload, last_err, working_used_cookie, hit_rate_limit = try_fetch_with_token(pasted_token)
        if payload is not None:
            working_token = pasted_token

    if payload is None and cookie_clean and not hit_rate_limit:
        cookie_tokens, cookie_err = extract_all_tokens_from_cookie(act_id, cookie_clean)
        if cookie_tokens:
            for cand_tok in cookie_tokens[:3]:
                if cand_tok in tried_tokens:
                    continue
                tried_tokens.add(cand_tok)
                cand_payload, cand_err, cand_used_cookie, cand_rl = try_fetch_with_token(cand_tok)
                if cand_payload is not None:
                    payload = cand_payload
                    working_token = cand_tok
                    refreshed_token = cand_tok
                    working_used_cookie = cand_used_cookie
                    last_err = ""
                    break
                if cand_err:
                    last_err = cand_err
                if cand_rl:
                    hit_rate_limit = True
                    break
        elif cookie_err and not last_err:
            last_err = cookie_err

    headers = dict(_BASE_GRAPH_HEADERS)
    if working_used_cookie and cookie_clean:
        headers["Cookie"] = cookie_clean

    return payload, working_token, refreshed_token, headers, last_err, hit_rate_limit, tried_tokens


def _collect_ads_metadata(
    act_id: str,
    token: str,
    headers: dict,
    first_payload: dict,
    ctx: ssl.SSLContext,
) -> tuple[list[dict], dict[str, dict], bool]:
    """Paginate /{act_id}/ads and supplement active/billing-issue ads when truncated."""
    ads_first_url = (
        f"https://graph.facebook.com/v21.0/{act_id}/ads"
        f"?fields={urllib.parse.quote(_AD_META_FIELDS)}&limit=250&access_token={urllib.parse.quote(token)}"
    )
    ads_data, ads_truncated = graph_get_all_pages_ex(
        ads_first_url, headers, 7, max_extra_pages=5, first_payload=first_payload, ctx=ctx
    )
    ads_by_id: dict[str, dict] = {}
    for item in ads_data:
        aid_val = str(item.get("id") or "")
        if aid_val and aid_val not in ads_by_id:
            ads_by_id[aid_val] = item

    if ads_truncated:
        active_filter = json.dumps([{
            "field": "effective_status",
            "operator": "IN",
            "value": [
                "ACTIVE",
                "WITH_ISSUES",
                "PENDING_BILLING_INFO",
                "PENDING_REVIEW",
                "IN_PROCESS",
                "PREAPPROVED",
            ],
        }])
        active_ads_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/ads"
            f"?fields={urllib.parse.quote(_AD_META_FIELDS)}"
            f"&filtering={urllib.parse.quote(active_filter)}"
            f"&limit=250&access_token={urllib.parse.quote(token)}"
        )
        try:
            for item in graph_get_all_pages(active_ads_url, headers, 7, max_extra_pages=3, ctx=ctx):
                aid_val = str(item.get("id") or "")
                if aid_val and aid_val not in ads_by_id:
                    ads_by_id[aid_val] = item
                    ads_data.append(item)
        except Exception:
            pass

    return ads_data, ads_by_id, ads_truncated


def _build_campaign_meta_entry(
    ad_id: str,
    ad_name: str,
    adset_id: str,
    adset_name: str,
    camp_id: str,
    camp_name: str,
    objective: str,
    status_key: str,
    delivery_label: str,
    budget_type: str,
    budget_val: int,
) -> dict:
    """Build a normalized 3-tier campaign/adset/ad metadata entry."""
    display_name = ad_name or adset_name or camp_name
    return {
        "id": f"ad_{ad_id}" if ad_id else f"adset_{adset_id}",
        "campaignId": camp_id,
        "campaignName": camp_name,
        "adsetId": adset_id,
        "adsetName": adset_name,
        "adId": ad_id,
        "adName": ad_name,
        "name": display_name,
        "objective": objective,
        "attributionSetting": "7 ngày click hoặc 1 ngày xem",
        "resultType": objective or "Kết quả quảng cáo",
        "budgetType": budget_type,
        "budget": budget_val,
        "status": status_key,
        "delivery": delivery_label,
        "includeInReport": True,
    }


def _supplement_adsets_metadata(
    act_id: str,
    token: str,
    headers: dict,
    existing_entries: list[dict],
    ads_truncated: bool,
    ctx: ssl.SSLContext,
) -> list[dict]:
    """Fetch /adsets fallback (when no ads exist) or active /adsets supplement (when ads truncated)."""
    extra: list[dict] = []
    if not existing_entries:
        adsets_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/adsets"
            f"?fields={urllib.parse.quote(_ADSET_META_FIELDS)}&limit=250&access_token={urllib.parse.quote(token)}"
        )
        try:
            for aset in graph_get_all_pages(adsets_url, headers, 7, max_extra_pages=1, ctx=ctx):
                as_id = str(aset.get("id") or "")
                camp_obj = aset.get("campaign") or {}
                camp_id = str(aset.get("campaign_id") or camp_obj.get("id") or "")
                status_key, delivery_label, budget_type, budget_val = resolve_three_tier_status_and_budget({
                    "effective_status": aset.get("effective_status", "PAUSED"),
                    "adset": aset,
                    "campaign": camp_obj,
                })
                extra.append(
                    _build_campaign_meta_entry(
                        "", "", as_id, aset.get("name", ""),
                        camp_id, camp_obj.get("name", ""), camp_obj.get("objective", ""),
                        status_key, delivery_label, budget_type, budget_val,
                    )
                )
        except Exception:
            pass
    elif ads_truncated:
        present_adset_ids = {str(r.get("adsetId") or "") for r in existing_entries if r.get("adsetId")}
        act_adset_filter = json.dumps([{
            "field": "effective_status",
            "operator": "IN",
            "value": ["ACTIVE", "WITH_ISSUES", "PENDING_BILLING_INFO"],
        }])
        act_adsets_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/adsets"
            f"?fields={urllib.parse.quote(_ADSET_META_FIELDS)}"
            f"&filtering={urllib.parse.quote(act_adset_filter)}"
            f"&limit=250&access_token={urllib.parse.quote(token)}"
        )
        try:
            for aset in graph_get_all_pages(act_adsets_url, headers, 7, max_extra_pages=1, ctx=ctx):
                as_id = str(aset.get("id") or "")
                if not as_id or as_id in present_adset_ids:
                    continue
                present_adset_ids.add(as_id)
                camp_obj = aset.get("campaign") or {}
                camp_id = str(aset.get("campaign_id") or camp_obj.get("id") or "")
                status_key, delivery_label, budget_type, budget_val = resolve_three_tier_status_and_budget({
                    "effective_status": aset.get("effective_status", "PAUSED"),
                    "adset": aset,
                    "campaign": camp_obj,
                })
                extra.append(
                    _build_campaign_meta_entry(
                        "", "", as_id, aset.get("name", ""),
                        camp_id, camp_obj.get("name", ""), camp_obj.get("objective", ""),
                        status_key, delivery_label, budget_type, budget_val,
                    )
                )
        except Exception:
            pass
    return extra


def _parse_daily_insight_row(ditem: dict, include_extended_rates: bool = False) -> dict:
    """Parse a Meta Graph daily insight row (time_increment=1) into a normalized dict."""
    p_act = parse_insight_actions(ditem)
    iso_d = ditem.get("date_start", "")
    parts = iso_d.split("-")
    vn_d = f"{parts[2]}/{parts[1]}" if len(parts) == 3 else iso_d
    d_ad_name = ditem.get("ad_name", "")
    d_adset_name = ditem.get("adset_name", "")
    d_camp_name = ditem.get("campaign_name", "")
    row = {
        "isoDate": iso_d,
        "date": vn_d,
        "campaignId": str(ditem.get("campaign_id") or ""),
        "campaignName": d_camp_name,
        "adsetId": str(ditem.get("adset_id") or ""),
        "adsetName": d_adset_name,
        "adId": str(ditem.get("ad_id") or ""),
        "adName": d_ad_name,
        "name": d_ad_name or d_adset_name or d_camp_name,
        "messages": p_act["messages"],
        "orders": p_act["orders"],
        "gmv": p_act["gmv"],
        "engagement": p_act["engagement"],
        "impressions": int(float(ditem.get("impressions", 0) or 0)),
        "reach": int(float(ditem.get("reach", 0) or 0)),
        "spend": int(float(ditem.get("spend", 0) or 0)),
        "cpc": int(float(ditem.get("cpc", 0) or 0)),
    }
    if include_extended_rates:
        row["clicks"] = int(float(ditem.get("clicks", 0) or 0))
        row["cpm"] = int(float(ditem.get("cpm", 0) or 0))
        row["ctr"] = round(float(ditem.get("ctr", 0) or 0), 2)
    return row


def fetch_meta_chunk_data(
    act_id: str,
    cookie_str: str,
    pasted_token: str,
    chunk_start: str,
    chunk_end: str,
    include_metadata: bool = True,
) -> dict:
    """
    Fail-closed 30-day chunk fetcher for Meta Graph API v21.0 daily insights (time_increment=1).
    100% Read-Only (GET requests only). Never swallows /insights or pagination errors.
    """
    act_id = normalize_act_id(act_id)
    pasted_token = sanitize_access_token(pasted_token)
    cookie_clean = sanitize_cookie_header(cookie_str)

    if not act_id:
        return {
            "ok": False,
            "error": "Thiếu ID tài khoản quảng cáo (act_id).",
            "rateLimited": False,
            "refreshedToken": "",
            "campaignsMeta": [],
            "dailyMetrics": [],
        }
    if not pasted_token and not cookie_clean:
        return {
            "ok": False,
            "error": "Chưa có Access Token (EAAG.../EAAB...) hoặc Cookie để đồng bộ dữ liệu.",
            "rateLimited": False,
            "refreshedToken": "",
            "campaignsMeta": [],
            "dailyMetrics": [],
        }

    ctx = ssl.create_default_context()
    chunk_range = json.dumps({"since": chunk_start, "until": chunk_end})
    insights_fields = (
        "ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,"
        "date_start,spend,impressions,reach,clicks,cpc,cpm,ctr,actions,action_values"
    )

    def fetch_insights_chunk(tok: str, hdrs: dict) -> list[dict]:
        insights_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/insights"
            f"?level=ad&time_increment=1&time_range={urllib.parse.quote(chunk_range)}"
            f"&fields={urllib.parse.quote(insights_fields)}"
            f"&limit=500&access_token={urllib.parse.quote(tok)}"
        )
        items, _ = graph_get_all_pages_ex(
            insights_url,
            hdrs,
            timeout_sec=20,
            max_extra_pages=30,
            strict=True,
            ctx=ctx,
        )
        return items

    refreshed_token = ""
    campaigns_meta: list[dict] = []
    ads_data: list[dict] = []
    ads_by_id: dict[str, dict] = {}
    ads_truncated = False
    working_token = ""
    working_headers: dict[str, str] = dict(_BASE_GRAPH_HEADERS)

    if include_metadata:
        payload, working_token, refreshed_token, working_headers, last_err, hit_rl, _ = (
            _resolve_ads_metadata_session(act_id, cookie_clean, pasted_token, ctx)
        )
        if payload is None:
            low_err = (last_err or "").lower()
            if hit_rl or "limit reached" in low_err:
                hit_rl = True
            return {
                "ok": False,
                "error": last_err or "Chưa có Access Token (EAAG.../EAAB...) hoặc Cookie không trích xuất được Token hợp lệ.",
                "rateLimited": hit_rl,
                "refreshedToken": refreshed_token,
                "campaignsMeta": [],
                "dailyMetrics": [],
            }
        ads_data, ads_by_id, ads_truncated = _collect_ads_metadata(
            act_id, working_token, working_headers, payload, ctx
        )
        try:
            raw_insights = fetch_insights_chunk(working_token, working_headers)
        except Exception as e:
            err_msg, is_rl, _ = _parse_graph_error(e)
            return {
                "ok": False,
                "error": err_msg,
                "rateLimited": is_rl,
                "refreshedToken": refreshed_token,
                "campaignsMeta": [],
                "dailyMetrics": [],
            }
    else:
        # include_metadata=False: DO NOT call /ads or /adsets; resolve token directly against /insights
        raw_insights = None
        last_err = ""
        last_rl = False
        need_cookie_fallback = False

        if pasted_token:
            for use_cookie in (False, True):
                if use_cookie and not cookie_clean:
                    continue
                hdrs = dict(_BASE_GRAPH_HEADERS)
                if use_cookie:
                    hdrs["Cookie"] = cookie_clean
                try:
                    raw_insights = fetch_insights_chunk(pasted_token, hdrs)
                    working_token = pasted_token
                    working_headers = hdrs
                    break
                except Exception as e:
                    last_err, last_rl, is_auth = _parse_graph_error(e)
                    if last_rl:
                        return {
                            "ok": False,
                            "error": last_err,
                            "rateLimited": True,
                            "refreshedToken": "",
                            "campaignsMeta": [],
                            "dailyMetrics": [],
                        }
                    if is_auth:
                        need_cookie_fallback = True
                        continue
                    # Non-auth failure (e.g. HTTP 500, timeout, page-2 error): fail closed immediately
                    return {
                        "ok": False,
                        "error": last_err,
                        "rateLimited": False,
                        "refreshedToken": "",
                        "campaignsMeta": [],
                        "dailyMetrics": [],
                    }
        else:
            need_cookie_fallback = True

        if raw_insights is None and need_cookie_fallback and cookie_clean:
            cookie_tokens, cookie_err = extract_all_tokens_from_cookie(act_id, cookie_clean)
            if not cookie_tokens:
                return {
                    "ok": False,
                    "error": cookie_err or last_err or "Cookie không trích xuất được Token hợp lệ.",
                    "rateLimited": False,
                    "refreshedToken": "",
                    "campaignsMeta": [],
                    "dailyMetrics": [],
                }
            for cand_tok in cookie_tokens[:3]:
                if cand_tok == pasted_token:
                    continue
                for use_cookie in (False, True):
                    hdrs = dict(_BASE_GRAPH_HEADERS)
                    if use_cookie:
                        hdrs["Cookie"] = cookie_clean
                    try:
                        raw_insights = fetch_insights_chunk(cand_tok, hdrs)
                        working_token = cand_tok
                        refreshed_token = cand_tok
                        working_headers = hdrs
                        last_err = ""
                        break
                    except Exception as e:
                        last_err, last_rl, is_auth = _parse_graph_error(e)
                        if last_rl:
                            return {
                                "ok": False,
                                "error": last_err,
                                "rateLimited": True,
                                "refreshedToken": refreshed_token,
                                "campaignsMeta": [],
                                "dailyMetrics": [],
                            }
                        if not is_auth:
                            return {
                                "ok": False,
                                "error": last_err,
                                "rateLimited": False,
                                "refreshedToken": refreshed_token,
                                "campaignsMeta": [],
                                "dailyMetrics": [],
                            }
                if raw_insights is not None:
                    break

        if raw_insights is None:
            return {
                "ok": False,
                "error": last_err or "Không thể tải dữ liệu Insights từ Meta Graph API.",
                "rateLimited": last_rl,
                "refreshedToken": refreshed_token,
                "campaignsMeta": [],
                "dailyMetrics": [],
            }

    daily_rows = [_parse_daily_insight_row(ditem, include_extended_rates=True) for ditem in raw_insights]

    if include_metadata:
        seen_ad_ids: set[str] = set()
        for item in ads_data:
            aid = str(item.get("id") or "")
            if not aid:
                continue
            seen_ad_ids.add(aid)
            adset_obj = item.get("adset") or {}
            camp_obj = item.get("campaign") or {}
            adset_id = str(item.get("adset_id") or adset_obj.get("id") or "")
            camp_id = str(item.get("campaign_id") or camp_obj.get("id") or "")
            status_key, delivery_label, budget_type, budget_val = resolve_three_tier_status_and_budget(item)
            campaigns_meta.append(
                _build_campaign_meta_entry(
                    aid,
                    item.get("name") or "",
                    adset_id,
                    adset_obj.get("name") or "",
                    camp_id,
                    camp_obj.get("name") or "",
                    camp_obj.get("objective") or "",
                    status_key,
                    delivery_label,
                    budget_type,
                    budget_val,
                )
            )

        for drow in daily_rows:
            aid = drow["adId"]
            if not aid or aid in seen_ad_ids:
                continue
            seen_ad_ids.add(aid)
            campaigns_meta.append(
                _build_campaign_meta_entry(
                    aid,
                    drow["adName"] or f"Quảng cáo #{aid}",
                    drow["adsetId"],
                    drow["adsetName"],
                    drow["campaignId"],
                    drow["campaignName"],
                    "",
                    "paused",
                    "Đang tắt / Lưu trữ",
                    "Ngân sách nhóm QC",
                    0,
                )
            )

        campaigns_meta.extend(
            _supplement_adsets_metadata(
                act_id, working_token, working_headers, campaigns_meta, ads_truncated, ctx
            )
        )

    return {
        "ok": True,
        "source": "live_meta_graph_chunk",
        "chunkStart": chunk_start,
        "chunkEnd": chunk_end,
        "refreshedToken": refreshed_token,
        "campaignsMeta": campaigns_meta,
        "dailyMetrics": daily_rows,
    }


def sanitize_access_token(raw_token: str) -> str:
    """Extract a clean EAA... token even if the user copied quotes, whitespace, or surrounding HTML/JSON."""
    s = str(raw_token or "").strip()
    if not s:
        return ""
    s = s.replace("\\/", "/").replace('\\"', '"')
    m = re.search(r"(EAA[A-Za-z0-9_-]{25,})", s)
    return m.group(1) if m else s


_COOKIE_TOKEN_CACHE: dict[str, tuple[float, list[str], str | None]] = {}
_COOKIE_CACHE_TTL_SEC = 600


def extract_all_tokens_from_cookie(act_id: str, cookie_str: str) -> tuple[list[str], str | None]:
    """
    Fast parallel extractor: fetches the 3 highest-yield Meta Business / Ads Manager pages
    concurrently (5s timeout each) and caches results per Cookie for 10 minutes so syncing
    multiple projects sharing a Cookie takes milliseconds instead of minutes.
    """
    if not cookie_str or not str(cookie_str).strip():
        return [], "Chưa có Cookie để trích xuất Token."

    cookie_clean = cookie_str.strip()
    cache_key = hashlib.sha256(cookie_clean.encode("utf-8", errors="ignore")).hexdigest()[:16]
    cached = _COOKIE_TOKEN_CACHE.get(cache_key)
    if cached and (time.time() - cached[0]) < _COOKIE_CACHE_TTL_SEC:
        return list(cached[1]), cached[2]

    ctx = ssl.create_default_context()
    numeric_id = re.sub(r"[^0-9]", "", act_id)
    urls_to_try = [
        "https://business.facebook.com/content_management",
        "https://business.facebook.com/billing_hub/accounts",
        f"https://adsmanager.facebook.com/adsmanager/manage/campaigns?act={numeric_id}",
    ]
    headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
        "Cookie": cookie_clean,
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
    }

    patterns = [
        r"(EAAG[A-Za-z0-9]{40,})",
        r'"access_token"\s*:\s*"(EAA[A-Za-z0-9]+)"',
        r'accessToken"\s*:\s*"(EAA[A-Za-z0-9]+)"',
        r'__accessToken\s*=\s*"(EAA[A-Za-z0-9]+)"',
        r"(EAAB[A-Za-z0-9]{40,})",
        r"(EAA[A-Za-z0-9]{50,})",
    ]

    def fetch_one(url: str) -> tuple[list[str], str, bool]:
        toks = []
        err = ""
        is_login = False
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=5, context=ctx) as resp:
                final_url = (resp.geturl() or "").lower()
                if "login" in final_url or "checkpoint" in final_url:
                    return [], f"Cookie bị chuyển hướng tới trang đăng nhập/checkpoint ({resp.geturl()})", True
                html = resp.read().decode("utf-8", errors="ignore")
                for pat in patterns:
                    for match in re.findall(pat, html):
                        clean = sanitize_access_token(match)
                        if clean and len(clean) >= 40:
                            toks.append(clean)
        except urllib.error.URLError as e:
            err = f"Lỗi kết nối mạng tới Facebook ({str(e)})"
        except Exception as e:
            err = str(e)
        return toks, err, is_login

    found_tokens = []
    seen = set()
    last_err = ""
    redirected_login = False

    with ThreadPoolExecutor(max_workers=3) as pool:
        for toks, err, is_login in pool.map(fetch_one, urls_to_try):
            if is_login:
                redirected_login = True
            if err:
                last_err = err
            for t in toks:
                if t not in seen:
                    seen.add(t)
                    found_tokens.append(t)

    def token_priority(t: str) -> int:
        if t.startswith("EAAG"):
            return 0
        if not t.startswith("EAABsbCS"):
            return 1
        return 2

    found_tokens.sort(key=token_priority)
    found_tokens = found_tokens[:5]

    if not found_tokens:
        final_err = (
            last_err
            if redirected_login
            else (
                last_err
                or "Đã kết nối tới Facebook nhưng không tìm thấy khóa EAAG/EAAB Token tự động trong HTML "
                   "(Hãy lấy Token EAAG... tại business.facebook.com/content_management -> Ctrl+U -> tìm EAAG)."
            )
        )
        _COOKIE_TOKEN_CACHE[cache_key] = (time.time(), [], final_err)
        return [], final_err

    _COOKIE_TOKEN_CACHE[cache_key] = (time.time(), found_tokens, None)
    return found_tokens, None


def extract_access_token_from_cookie(act_id: str, cookie_str: str) -> tuple[str | None, str | None]:
    tokens, err = extract_all_tokens_from_cookie(act_id, cookie_str)
    if tokens:
        return tokens[0], None
    return None, err


def probe_graph_account_token(act_id: str, token: str, cookie_str: str = "") -> tuple[bool, dict | None, str | None]:
    """Quickly checks whether a token can read the given act_... via Meta Graph API v21.0."""
    ctx = ssl.create_default_context()
    url = (
        f"https://graph.facebook.com/v21.0/{act_id}"
        f"?fields=id,name,account_status&access_token={urllib.parse.quote(token)}"
    )
    last_err = "Unknown error"
    for use_cookie in (False, True):
        if use_cookie and not cookie_str:
            continue
        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "application/json",
        }
        if use_cookie:
            headers["Cookie"] = cookie_str
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=8, context=ctx) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                if data.get("id"):
                    return True, data, None
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", errors="ignore")
            try:
                err_msg = json.loads(err_body).get("error", {}).get("message", err_body[:200])
            except Exception:
                err_msg = err_body[:200]
            last_err = f"HTTP {e.code}: {err_msg}"
        except Exception as e:
            last_err = str(e)
    return False, None, last_err


def parse_insight_actions(ins_obj: dict) -> dict:
    actions = ins_obj.get("actions") or []
    action_vals = ins_obj.get("action_values") or []

    msg_started = 0
    msg_conn_fallback = 0
    engagement = 0
    orders = 0
    leads = 0
    link_clicks = 0

    for a in actions:
        atype = a.get("action_type", "")
        val = int(float(a.get("value", 0) or 0))
        if atype == "onsite_conversion.messaging_conversation_started_7d":
            msg_started = max(msg_started, val)
        elif atype == "onsite_conversion.total_messaging_connection":
            msg_conn_fallback = max(msg_conn_fallback, val)
        elif atype in ("post_engagement", "page_engagement"):
            engagement = max(engagement, val)
        elif atype in ("omni_purchase", "offsite_conversion.fb_pixel_purchase", "onsite_conversion.purchase"):
            orders = max(orders, val)
        elif atype in ("lead", "onsite_conversion.lead_grouped"):
            leads = max(leads, val)
        elif atype == "link_click":
            link_clicks = max(link_clicks, val)

    messages = msg_started if msg_started > 0 else msg_conn_fallback

    gmv = 0
    for av in action_vals:
        atype = av.get("action_type", "")
        val = int(float(av.get("value", 0) or 0))
        if "purchase" in atype:
            gmv = max(gmv, val)

    results = messages if messages > 0 else (orders if orders > 0 else (leads if leads > 0 else engagement))
    return {
        "messages": messages,
        "engagement": engagement,
        "orders": orders,
        "gmv": gmv,
        "results": results,
        "linkClicks": link_clicks,
    }


def resolve_three_tier_status_and_budget(item: dict) -> tuple[str, str, str, int]:
    """
    Resolve effective delivery status across Ad -> Ad Set -> Campaign ancestors
    and budget inheritance (Ad Set ABO first, then Campaign CBO fallback).
    """
    adset_obj = item.get("adset") or {}
    camp_obj = item.get("campaign") or {}

    ad_eff = str(item.get("effective_status") or "PAUSED").upper()
    adset_eff = str(adset_obj.get("effective_status") or "ACTIVE").upper()
    camp_eff = str(camp_obj.get("effective_status") or "ACTIVE").upper()

    statuses = (ad_eff, adset_eff, camp_eff)
    is_paused_flag = any("PAUSED" in st for st in statuses)
    is_archived_or_done = any(
        st in ("ARCHIVED", "COMPLETED", "DELETED")
        for st in statuses
    )
    has_billing_info_issue = any(st == "PENDING_BILLING_INFO" for st in statuses)
    has_delivery_issue = any(st == "WITH_ISSUES" for st in statuses)
    is_disapproved = any(st == "DISAPPROVED" for st in statuses)
    is_review = any(
        ("REVIEW" in st or "PENDING" in st or "IN_PROCESS" in st or "PREAPPROVED" in st)
        for st in statuses
    )

    if is_paused_flag:
        status_key = "paused"
        delivery_label = "Đang tắt"
    elif is_archived_or_done:
        status_key = "completed"
        delivery_label = "Đã hoàn tất"
    elif ad_eff == "ACTIVE" and adset_eff in ("ACTIVE", "") and camp_eff in ("ACTIVE", ""):
        status_key = "active"
        delivery_label = "Đang hoạt động"
    elif has_billing_info_issue:
        status_key = "active"
        delivery_label = "Lỗi thanh toán"
    elif has_delivery_issue:
        status_key = "active"
        delivery_label = "Lỗi thanh toán / Phân phối"
    elif is_disapproved:
        status_key = "review"
        delivery_label = "Từ chối xét duyệt"
    elif is_review:
        status_key = "review"
        delivery_label = "Đang xét duyệt"
    else:
        status_key = "paused"
        delivery_label = "Đang tắt"

    adset_life = int(float(adset_obj.get("lifetime_budget", 0) or 0))
    adset_daily = int(float(adset_obj.get("daily_budget", 0) or 0))
    own_life = int(float(item.get("lifetime_budget", 0) or 0))
    own_daily = int(float(item.get("daily_budget", 0) or 0))
    camp_life = int(float(camp_obj.get("lifetime_budget", 0) or 0))
    camp_daily = int(float(camp_obj.get("daily_budget", 0) or 0))

    if adset_life > 0:
        budget_type, budget_val = "Trọn đời", adset_life
    elif adset_daily > 0:
        budget_type, budget_val = "Hàng ngày", adset_daily
    elif own_life > 0:
        budget_type, budget_val = "Trọn đời", own_life
    elif own_daily > 0:
        budget_type, budget_val = "Hàng ngày", own_daily
    elif camp_life > 0:
        budget_type, budget_val = "CBO Trọn đời", camp_life
    elif camp_daily > 0:
        budget_type, budget_val = "CBO Hàng ngày", camp_daily
    else:
        budget_type, budget_val = "Ngân sách nhóm QC", 0

    return status_key, delivery_label, budget_type, budget_val


def fetch_live_meta_ads_data(
    project_id: str,
    act_id: str,
    cookie_str: str,
    access_token: str,
    start_date: str,
    end_date: str,
    cmp_start: str,
    cmp_end: str,
) -> dict:
    """
    Fetches live Meta Graph API v21.0 3-tier (Campaign -> Ad Set -> Ad) & daily insight metrics.
    100% Read-Only (GET requests only).
    """
    ctx = ssl.create_default_context()
    pasted_token = sanitize_access_token(access_token)
    cookie_clean = sanitize_cookie_header(cookie_str)

    curr_range = json.dumps({"since": start_date, "until": end_date})
    cmp_range = json.dumps({"since": cmp_start, "until": cmp_end})
    span_days = 0
    try:
        dt_s = datetime.strptime(start_date, "%Y-%m-%d")
        dt_e = datetime.strptime(end_date, "%Y-%m-%d")
        span_days = (dt_e - dt_s).days + 1
    except Exception:
        span_days = 0

    payload, working_token, refreshed_token, headers, last_err, hit_rate_limit, tried_tokens = (
        _resolve_ads_metadata_session(act_id, cookie_clean, pasted_token, ctx)
    )

    if payload is None:
        low_err = (last_err or "").lower()
        if hit_rate_limit or "limit reached" in low_err:
            last_err = (
                "Meta Graph API tạm giới hạn tốc độ gọi (HTTP 403 · code 4: Application request limit reached) "
                "do quét nhiều dự án liên tiếp. Hãy đợi khoảng 2–5 phút rồi quét từng dự án lẻ (dữ liệu cũ trong SQLite vẫn được giữ nguyên)."
            )
        elif "error loading application" in low_err:
            last_err = (
                "Meta Graph API báo 'Error loading application' với Token EAAB hiện tại "
                "(App EAABsbCS bị Meta hạn chế gọi Graph API). "
                "Cách xử lý: (1) Xóa ô Token để hệ thống tự lấy EAAG từ Cookie mới, HOẶC "
                "(2) Mở https://business.facebook.com/content_management → nhấn Ctrl+U → Ctrl+F tìm 'EAAG' và dán Token EAAG... vào ô Token."
            )
        elif not tried_tokens and project_id:
            sql_camps, sql_daily = db.query_project_metrics_by_sql_window(
                project_id, start_date, end_date, cmp_start, cmp_end
            )
            if sql_camps is not None:
                return {
                    "ok": True,
                    "source": "sqlite_relational_query",
                    "campaigns": sql_camps,
                    "dailyMetrics": sql_daily,
                }

        return {
            "ok": False,
            "error": last_err or "Chưa có Access Token (EAAG.../EAAB...) hoặc Cookie không trích xuất được Token hợp lệ.",
            "campaigns": [],
            "dailyMetrics": [],
        }

    token = working_token
    ads_data, ads_by_id, ads_truncated = _collect_ads_metadata(
        act_id, token, headers, payload, ctx
    )

    curr_insights_map = {}
    curr_ins_url = (
        f"https://graph.facebook.com/v21.0/{act_id}/insights"
        f"?level=ad&time_range={urllib.parse.quote(curr_range)}"
        f"&fields=ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,reach,cpc,cpm,ctr,actions,action_values"
        f"&limit=300&access_token={urllib.parse.quote(token)}"
    )
    try:
        for ins_row in graph_get_all_pages(curr_ins_url, headers, 8, max_extra_pages=4, ctx=ctx):
            aid = str(ins_row.get("ad_id") or "")
            if aid:
                curr_insights_map[aid] = ins_row
    except Exception:
        pass

    if ads_truncated and curr_insights_map:
        missing_insight_aids = [aid for aid in curr_insights_map.keys() if aid not in ads_by_id]
        for start_idx in range(0, len(missing_insight_aids), 50):
            chunk = missing_insight_aids[start_idx:start_idx + 50]
            id_filter = json.dumps([{"field": "id", "operator": "IN", "value": chunk}])
            by_id_url = (
                f"https://graph.facebook.com/v21.0/{act_id}/ads"
                f"?fields={urllib.parse.quote(_AD_META_FIELDS)}"
                f"&filtering={urllib.parse.quote(id_filter)}"
                f"&limit=100&access_token={urllib.parse.quote(token)}"
            )
            try:
                for item in graph_get_all_pages(by_id_url, headers, 7, max_extra_pages=1, ctx=ctx):
                    aid_val = str(item.get("id") or "")
                    if aid_val and aid_val not in ads_by_id:
                        ads_by_id[aid_val] = item
                        ads_data.append(item)
            except Exception:
                pass

    cmp_insights_map = {}
    if curr_insights_map and span_days <= 90:
        cmp_ins_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/insights"
            f"?level=ad&time_range={urllib.parse.quote(cmp_range)}"
            f"&fields=ad_id,spend,impressions,reach,actions,action_values"
            f"&limit=300&access_token={urllib.parse.quote(token)}"
        )
        try:
            for cins_row in graph_get_all_pages(cmp_ins_url, headers, 7, max_extra_pages=2, ctx=ctx):
                aid = str(cins_row.get("ad_id") or "")
                if aid:
                    cmp_insights_map[aid] = cins_row
        except Exception:
            pass

    rows = []
    seen_ad_ids = set()

    def build_ad_row_entry(
        ad_id: str,
        ad_name: str,
        adset_id: str,
        adset_name: str,
        camp_id: str,
        camp_name: str,
        objective: str,
        status_key: str,
        delivery_label: str,
        budget_type: str,
        budget_val: int,
        ins: dict,
        cmp_ins: dict,
    ) -> dict:
        parsed_curr = parse_insight_actions(ins)
        parsed_cmp = parse_insight_actions(cmp_ins)
        meta_entry = _build_campaign_meta_entry(
            ad_id, ad_name, adset_id, adset_name, camp_id, camp_name, objective,
            status_key, delivery_label, budget_type, budget_val,
        )
        meta_entry.update({
            "messages": parsed_curr["messages"],
            "orders": parsed_curr["orders"],
            "gmv": parsed_curr["gmv"],
            "engagement": parsed_curr["engagement"],
            "impressions": int(float(ins.get("impressions", 0) or 0)),
            "reach": int(float(ins.get("reach", 0) or 0)),
            "spend": int(float(ins.get("spend", 0) or 0)),
            "prevSpend": int(float(cmp_ins.get("spend", 0) or 0)),
            "prevMessages": parsed_cmp["messages"],
            "prevGmv": parsed_cmp["gmv"],
            "prevEngagement": parsed_cmp["engagement"],
            "prevReach": int(float(cmp_ins.get("reach", 0) or 0)),
            "prevImpressions": int(float(cmp_ins.get("impressions", 0) or 0)),
            "cpm": int(float(ins.get("cpm", 0) or 0)),
            "ctr": round(float(ins.get("ctr", 0) or 0), 2),
            "cpc": int(float(ins.get("cpc", 0) or 0)),
        })
        return meta_entry

    for item in ads_data:
        aid = str(item.get("id") or "")
        if not aid:
            continue
        seen_ad_ids.add(aid)
        adset_obj = item.get("adset") or {}
        camp_obj = item.get("campaign") or {}
        adset_id = str(item.get("adset_id") or adset_obj.get("id") or "")
        camp_id = str(item.get("campaign_id") or camp_obj.get("id") or "")
        ins = curr_insights_map.get(aid) or {}
        cmp_ins = cmp_insights_map.get(aid) or {}

        ad_name = item.get("name") or ins.get("ad_name") or ""
        adset_name = adset_obj.get("name") or ins.get("adset_name") or ""
        camp_name = camp_obj.get("name") or ins.get("campaign_name") or ""
        objective = camp_obj.get("objective") or ""

        status_key, delivery_label, budget_type, budget_val = resolve_three_tier_status_and_budget(item)
        rows.append(
            build_ad_row_entry(
                aid, ad_name, adset_id, adset_name, camp_id, camp_name, objective,
                status_key, delivery_label, budget_type, budget_val, ins, cmp_ins,
            )
        )

    for aid, ins in curr_insights_map.items():
        if aid in seen_ad_ids:
            continue
        cmp_ins = cmp_insights_map.get(aid) or {}
        rows.append(
            build_ad_row_entry(
                aid,
                ins.get("ad_name", "") or f"Quảng cáo #{aid}",
                str(ins.get("adset_id") or ""),
                ins.get("adset_name", ""),
                str(ins.get("campaign_id") or ""),
                ins.get("campaign_name", ""),
                "",
                "paused",
                "Đang tắt / Lưu trữ",
                "Ngân sách nhóm QC",
                0,
                ins,
                cmp_ins,
            )
        )

    for extra_meta in _supplement_adsets_metadata(act_id, token, headers, rows, ads_truncated, ctx):
        extra_meta.update({
            "messages": 0,
            "orders": 0,
            "gmv": 0,
            "engagement": 0,
            "impressions": 0,
            "reach": 0,
            "spend": 0,
            "prevSpend": 0,
            "prevMessages": 0,
            "prevGmv": 0,
            "prevEngagement": 0,
            "prevReach": 0,
            "prevImpressions": 0,
            "cpm": 0,
            "ctr": 0.0,
            "cpc": 0,
        })
        rows.append(extra_meta)

    daily_rows = []
    if curr_insights_map:
        daily_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/insights"
            f"?level=ad&time_increment=1&time_range={urllib.parse.quote(curr_range)}"
            f"&fields=ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,date_start,spend,impressions,reach,cpc,actions,action_values"
            f"&limit=500&access_token={urllib.parse.quote(token)}"
        )
        try:
            for ditem in graph_get_all_pages(daily_url, headers, 7, max_extra_pages=2, ctx=ctx):
                daily_rows.append(_parse_daily_insight_row(ditem, include_extended_rates=False))
        except Exception:
            pass

    return {
        "ok": True,
        "source": "live_meta_graph_api",
        "refreshedToken": refreshed_token,
        "campaigns": rows,
        "dailyMetrics": daily_rows,
    }
