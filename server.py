import http.server
import socketserver
import json
import os
import re
import ssl
import io
import csv
import zipfile
import tempfile
import subprocess
import shutil
import unicodedata
from pathlib import Path
import hashlib
import time
import urllib.request
import urllib.parse
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import database

PORT = 8765


def find_chrome_binary():
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        # macOS
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        # Windows
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.join(local_app_data, r"Google\Chrome\Application\chrome.exe") if local_app_data else "",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        # Linux
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    for cmd_name in ("google-chrome", "chromium", "chromium-browser", "chrome", "msedge"):
        found = shutil.which(cmd_name)
        if found:
            return found
    return None


def safe_filename_slug(text, fallback="DU_AN"):
    s = unicodedata.normalize("NFKD", str(text or fallback))
    s = s.replace("Đ", "D").replace("đ", "d")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"[^A-Za-z0-9_-]+", "_", s).strip("_")
    return s[:64] or fallback


def build_standalone_report_html(sheet_inner_html, css_text, title_text="Báo cáo Facebook Ads"):
    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>{title_text}</title>
  <style>
{css_text}
    @page {{
      size: A4 portrait;
      margin: 12mm;
    }}
    html, body {{
      background: #ffffff !important;
      margin: 0 !important;
      padding: 0 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }}
    .no-print, .pdf-page-divider {{
      display: none !important;
    }}
    .pdf-a4-sheet {{
      width: 100% !important;
      max-width: none !important;
      margin: 0 !important;
      padding: 0 !important;
      border: none !important;
      box-shadow: none !important;
    }}
    .pdf-page-break {{
      page-break-before: always;
      break-before: page;
    }}
  </style>
</head>
<body>
  <div class="pdf-a4-sheet">
    {sheet_inner_html}
  </div>
</body>
</html>
"""


def render_single_report_file(idx, item, css_text, chrome_bin, tmp_dir):
    proj_slug = safe_filename_slug(item.get("projectName") or f"Du_an_{idx}", f"Du_an_{idx}")
    start_slug = safe_filename_slug((item.get("startDate") or "")[5:], "")
    end_slug = safe_filename_slug((item.get("endDate") or "")[5:], "")
    date_part = f"_{start_slug}_den_{end_slug}" if (start_slug and end_slug) else ""
    base_name = f"{idx:02d}_BAO_CAO_{proj_slug}{date_part}"

    html_doc = build_standalone_report_html(
        item.get("sheetHtml") or "",
        css_text,
        item.get("reportTitle") or proj_slug
    )
    html_path = os.path.join(tmp_dir, f"{base_name}.html")
    pdf_path = os.path.join(tmp_dir, f"{base_name}.pdf")

    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html_doc)

    if chrome_bin:
        try:
            cmd = [
                chrome_bin,
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
                "--disable-extensions",
                "--no-pdf-header-footer",
                f"--print-to-pdf={pdf_path}",
                Path(html_path).resolve().as_uri()
            ]
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30, check=False)
            if os.path.isfile(pdf_path) and os.path.getsize(pdf_path) > 500:
                with open(pdf_path, "rb") as pf:
                    return f"{base_name}.pdf", pf.read(), "pdf"
        except Exception:
            pass

    return f"{base_name}.html", html_doc.encode("utf-8"), "html"


def build_batch_zip_bytes(batch_name, items):
    css_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "styles.css")
    css_text = ""
    if os.path.isfile(css_path):
        with open(css_path, "r", encoding="utf-8") as cf:
            css_text = cf.read()

    chrome_bin = find_chrome_binary()
    zip_buf = io.BytesIO()

    with tempfile.TemporaryDirectory() as tmp_dir:
        results = []
        with ThreadPoolExecutor(max_workers=3) as pool:
            futures = [
                pool.submit(render_single_report_file, idx + 1, item, css_text, chrome_bin, tmp_dir)
                for idx, item in enumerate(items)
            ]
            for fut in futures:
                results.append(fut.result())

        with zipfile.ZipFile(zip_buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            # 1. Add each project's PDF (or HTML fallback) report
            for fname, fbytes, _kind in results:
                zf.writestr(fname, fbytes)

            # 2. Add Excel-compatible UTF-8 BOM summary CSV across all projects in the batch
            csv_io = io.StringIO()
            writer = csv.writer(csv_io)
            writer.writerow([
                "STT", "Dự án", "Tài khoản Ads", "Tiêu đề báo cáo", "Kỳ báo cáo",
                "Ngày lập", "Giờ lập", "Trạng thái duyệt",
                "Chi phí (VNĐ)", "Doanh thu GMV (VNĐ)", "ROAS", "Tin nhắn", "CP/KQ (VNĐ)",
                "Tương tác", "Tiếp cận", "Hiển thị", "CPC TB (VNĐ)",
                "KẾT QUẢ", "ĐÁNH GIÁ", "THỰC HIỆN TỐI ƯU"
            ])
            for idx, item in enumerate(items, start=1):
                tot = item.get("totals") or {}
                ev = item.get("evaluation") or {}
                writer.writerow([
                    idx,
                    item.get("projectName", ""),
                    f"{item.get('accountName', '')} ({item.get('accountId', '')})",
                    item.get("reportTitle", ""),
                    item.get("dateRange", ""),
                    item.get("reportDate", ""),
                    item.get("reportTime", ""),
                    item.get("status", "approved"),
                    tot.get("spend", 0),
                    tot.get("gmv", 0),
                    tot.get("roas", "0.00"),
                    tot.get("messages", 0),
                    tot.get("cpr", 0),
                    tot.get("engagement", 0),
                    tot.get("reach", 0),
                    tot.get("impressions", 0),
                    tot.get("avgCpc", 0),
                    ev.get("ketQua", ""),
                    ev.get("danhGia", ""),
                    ev.get("toiUu", "")
                ])
            zf.writestr("00_TONG_HOP_BAO_CAO_HANG_LOAT.csv", ("\ufeff" + csv_io.getvalue()).encode("utf-8"))

    return zip_buf.getvalue()


def normalize_act_id(raw_id):
    cleaned = re.sub(r"[^0-9]", "", str(raw_id or ""))
    return f"act_{cleaned}" if cleaned else str(raw_id or "").strip()


def sanitize_access_token(raw_token):
    """Extract a clean EAA... token even if the user copied quotes, whitespace, or surrounding HTML/JSON."""
    s = str(raw_token or "").strip()
    if not s:
        return ""
    s = s.replace("\\/", "/").replace('\\"', '"')
    m = re.search(r"(EAA[A-Za-z0-9_-]{25,})", s)
    return m.group(1) if m else s


_COOKIE_TOKEN_CACHE = {}  # cookie_hash -> (timestamp, tokens_list, err_msg)
_COOKIE_CACHE_TTL_SEC = 600


def extract_all_tokens_from_cookie(act_id, cookie_str):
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
        "Sec-Fetch-Site": "none"
    }

    patterns = [
        r'(EAAG[A-Za-z0-9]{40,})',
        r'"access_token"\s*:\s*"(EAA[A-Za-z0-9]+)"',
        r'accessToken"\s*:\s*"(EAA[A-Za-z0-9]+)"',
        r'__accessToken\s*=\s*"(EAA[A-Za-z0-9]+)"',
        r'(EAAB[A-Za-z0-9]{40,})',
        r'(EAA[A-Za-z0-9]{50,})',
    ]

    def fetch_one(url):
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

    def token_priority(t):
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


def extract_access_token_from_cookie(act_id, cookie_str):
    tokens, err = extract_all_tokens_from_cookie(act_id, cookie_str)
    if tokens:
        return tokens[0], None
    return None, err


def probe_graph_account_token(act_id, token, cookie_str=""):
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
            "Accept": "application/json"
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


def parse_insight_actions(ins_obj):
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
        "linkClicks": link_clicks
    }


def resolve_three_tier_status_and_budget(item):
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


def fetch_live_meta_ads_data(project_id, act_id, cookie_str, access_token, start_date, end_date, cmp_start, cmp_end):
    """
    Fetches live Meta Graph API v21.0 3-tier (Campaign -> Ad Set -> Ad) & daily insight metrics.
    - Sanitizes pasted access_token.
    - If pasted token fails (e.g. 'Error loading application' on EAABsbCS1iHg... or expired token),
      automatically extracts ALL candidate tokens (prioritizing EAAG... from business.facebook.com)
      using cookie_str and tries each until one succeeds!
    - Tries both token-only and token+cookie requests to avoid c_user mismatch rejections.
    """
    ctx = ssl.create_default_context()
    base_headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json"
    }

    pasted_token = sanitize_access_token(access_token)
    cookie_clean = str(cookie_str or "").strip()

    curr_range = json.dumps({"since": start_date, "until": end_date})
    cmp_range = json.dumps({"since": cmp_start, "until": cmp_end})
    # Lightweight 3-tier metadata-only fields (avoids expensive nested insights on paused ads that trigger code 4 rate limits!)
    ad_meta_fields = (
        "id,name,effective_status,configured_status,adset_id,campaign_id,"
        "adset{id,name,effective_status,daily_budget,lifetime_budget},"
        "campaign{id,name,objective,effective_status,daily_budget,lifetime_budget}"
    )

    def graph_get_json(url, hdrs, timeout_sec=7):
        req = urllib.request.Request(url, headers=hdrs)
        with urllib.request.urlopen(req, timeout=timeout_sec, context=ctx) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def graph_get_all_pages_ex(first_url, hdrs, timeout_sec=7, max_extra_pages=2, first_payload=None):
        all_items = []
        payload_cur = first_payload if first_payload is not None else graph_get_json(first_url, hdrs, timeout_sec)
        all_items.extend(payload_cur.get("data") or [])
        pages_left = max_extra_pages
        next_url = (payload_cur.get("paging") or {}).get("next")
        while next_url and pages_left > 0:
            try:
                payload_cur = graph_get_json(next_url, hdrs, timeout_sec)
                all_items.extend(payload_cur.get("data") or [])
                next_url = (payload_cur.get("paging") or {}).get("next")
                pages_left -= 1
            except Exception:
                break
        return all_items, bool(next_url)

    def graph_get_all_pages(first_url, hdrs, timeout_sec=7, max_extra_pages=2, first_payload=None):
        items, _ = graph_get_all_pages_ex(first_url, hdrs, timeout_sec, max_extra_pages, first_payload)
        return items

    def try_fetch_with_token(tok):
        graph_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/ads"
            f"?fields={urllib.parse.quote(ad_meta_fields)}&limit=250&access_token={urllib.parse.quote(tok)}"
        )
        last_error = ""
        is_rate_limit = False
        for use_cookie in (False, True):
            if use_cookie and not cookie_clean:
                continue
            hdrs = dict(base_headers)
            if use_cookie:
                hdrs["Cookie"] = cookie_clean
            try:
                return graph_get_json(graph_url, hdrs, 7), None, use_cookie, False
            except urllib.error.HTTPError as e:
                err_body = e.read().decode("utf-8", errors="ignore")
                err_code = ""
                try:
                    err_obj = json.loads(err_body).get("error") or {}
                    err_msg = err_obj.get("message") or err_body[:240]
                    err_code = str(err_obj.get("code", ""))
                    last_error = f"Meta Graph API lỗi HTTP {e.code} (code {err_code}): {err_msg}"
                except Exception:
                    last_error = f"Meta Graph API trả về lỗi HTTP {e.code}: {err_body[:240]}"
                low = last_error.lower()
                if err_code in ("4", "17", "32", "613", "80004") or "limit reached" in low:
                    is_rate_limit = True
                    break
                if "error loading application" in low:
                    break
            except Exception as e:
                last_error = f"Không thể kết nối tới Meta Graph API: {str(e)}"
                break
        return None, last_error, False, is_rate_limit

    payload = None
    working_token = ""
    refreshed_token = ""
    working_used_cookie = False
    last_err = ""
    hit_rate_limit = False
    tried_tokens = set()

    # Step 1: Try pasted token first
    if pasted_token:
        tried_tokens.add(pasted_token)
        payload, last_err, working_used_cookie, hit_rate_limit = try_fetch_with_token(pasted_token)
        if payload is not None:
            working_token = pasted_token

    # Step 2: If no token OR pasted token failed (except rate limit), extract live tokens from Cookie!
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
            sql_camps, sql_daily = database.query_project_metrics_by_sql_window(
                project_id, start_date, end_date, cmp_start, cmp_end
            )
            if sql_camps is not None:
                return {
                    "ok": True,
                    "source": "sqlite_relational_query",
                    "campaigns": sql_camps,
                    "dailyMetrics": sql_daily
                }

        return {
            "ok": False,
            "error": last_err or "Chưa có Access Token (EAAG.../EAAB...) hoặc Cookie không trích xuất được Token hợp lệ.",
            "campaigns": [],
            "dailyMetrics": []
        }

    token = working_token
    headers = dict(base_headers)
    if working_used_cookie and cookie_clean:
        headers["Cookie"] = cookie_clean

    ads_first_url = (
        f"https://graph.facebook.com/v21.0/{act_id}/ads"
        f"?fields={urllib.parse.quote(ad_meta_fields)}&limit=250&access_token={urllib.parse.quote(token)}"
    )
    ads_data, ads_truncated = graph_get_all_pages_ex(
        ads_first_url, headers, 7, max_extra_pages=5, first_payload=payload
    )
    ads_by_id = {}
    for item in ads_data:
        aid_val = str(item.get("id") or "")
        if aid_val and aid_val not in ads_by_id:
            ads_by_id[aid_val] = item

    # On large accounts (150+ campaigns / thousands of historical paused ads) where /ads pagination was capped,
    # explicitly fetch all currently enabled / billing-issue ads so active Ad Sets are never missed!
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
                "PREAPPROVED"
            ]
        }])
        active_ads_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/ads"
            f"?fields={urllib.parse.quote(ad_meta_fields)}"
            f"&filtering={urllib.parse.quote(active_filter)}"
            f"&limit=250&access_token={urllib.parse.quote(token)}"
        )
        try:
            for item in graph_get_all_pages(active_ads_url, headers, 7, max_extra_pages=3):
                aid_val = str(item.get("id") or "")
                if aid_val and aid_val not in ads_by_id:
                    ads_by_id[aid_val] = item
                    ads_data.append(item)
        except Exception:
            pass

    # Lightweight Account-Level Insights at Ad granularity (only ads with activity in [start_date, end_date])
    curr_insights_map = {}
    curr_ins_url = (
        f"https://graph.facebook.com/v21.0/{act_id}/insights"
        f"?level=ad&time_range={urllib.parse.quote(curr_range)}"
        f"&fields=ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,reach,cpc,cpm,ctr,actions,action_values"
        f"&limit=300&access_token={urllib.parse.quote(token)}"
    )
    try:
        for ins_row in graph_get_all_pages(curr_ins_url, headers, 8, max_extra_pages=4):
            aid = str(ins_row.get("ad_id") or "")
            if aid:
                curr_insights_map[aid] = ins_row
    except Exception:
        pass

    # If any spending/active-in-period ads were beyond the initial /ads pages, fetch their exact metadata & AdSet budgets
    if ads_truncated and curr_insights_map:
        missing_insight_aids = [aid for aid in curr_insights_map.keys() if aid not in ads_by_id]
        for start_idx in range(0, len(missing_insight_aids), 50):
            chunk = missing_insight_aids[start_idx:start_idx + 50]
            id_filter = json.dumps([{"field": "id", "operator": "IN", "value": chunk}])
            by_id_url = (
                f"https://graph.facebook.com/v21.0/{act_id}/ads"
                f"?fields={urllib.parse.quote(ad_meta_fields)}"
                f"&filtering={urllib.parse.quote(id_filter)}"
                f"&limit=100&access_token={urllib.parse.quote(token)}"
            )
            try:
                for item in graph_get_all_pages(by_id_url, headers, 7, max_extra_pages=1):
                    aid_val = str(item.get("id") or "")
                    if aid_val and aid_val not in ads_by_id:
                        ads_by_id[aid_val] = item
                        ads_data.append(item)
            except Exception:
                pass

    cmp_insights_map = {}
    if curr_insights_map:
        cmp_ins_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/insights"
            f"?level=ad&time_range={urllib.parse.quote(cmp_range)}"
            f"&fields=ad_id,spend,impressions,reach,actions,action_values"
            f"&limit=300&access_token={urllib.parse.quote(token)}"
        )
        try:
            for cins_row in graph_get_all_pages(cmp_ins_url, headers, 7, max_extra_pages=2):
                aid = str(cins_row.get("ad_id") or "")
                if aid:
                    cmp_insights_map[aid] = cins_row
        except Exception:
            pass

    rows = []
    seen_ad_ids = set()

    def build_ad_row_entry(ad_id, ad_name, adset_id, adset_name, camp_id, camp_name, objective,
                           status_key, delivery_label, budget_type, budget_val, ins, cmp_ins):
        parsed_curr = parse_insight_actions(ins)
        parsed_cmp = parse_insight_actions(cmp_ins)
        spend = int(float(ins.get("spend", 0) or 0))
        impressions = int(float(ins.get("impressions", 0) or 0))
        reach = int(float(ins.get("reach", 0) or 0))
        cpm = int(float(ins.get("cpm", 0) or 0))
        ctr = round(float(ins.get("ctr", 0) or 0), 2)
        cpc = int(float(ins.get("cpc", 0) or 0))
        prev_spend = int(float(cmp_ins.get("spend", 0) or 0))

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
            "messages": parsed_curr["messages"],
            "orders": parsed_curr["orders"],
            "gmv": parsed_curr["gmv"],
            "engagement": parsed_curr["engagement"],
            "impressions": impressions,
            "reach": reach,
            "spend": spend,
            "prevSpend": prev_spend,
            "prevMessages": parsed_cmp["messages"],
            "prevGmv": parsed_cmp["gmv"],
            "prevEngagement": parsed_cmp["engagement"],
            "prevReach": int(float(cmp_ins.get("reach", 0) or 0)),
            "prevImpressions": int(float(cmp_ins.get("impressions", 0) or 0)),
            "cpm": cpm,
            "ctr": ctr,
            "cpc": cpc,
            "includeInReport": True
        }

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
                status_key, delivery_label, budget_type, budget_val, ins, cmp_ins
            )
        )

    # Preserve spend/metrics for archived/deleted or beyond-page ads that appear in insights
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
                cmp_ins
            )
        )

    # Fallback to /adsets if account has Ad Sets created without any Ads yet
    if not rows:
        adset_meta_fields = (
            "id,name,campaign_id,effective_status,configured_status,daily_budget,lifetime_budget,"
            "campaign{id,name,objective,effective_status,daily_budget,lifetime_budget}"
        )
        adsets_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/adsets"
            f"?fields={urllib.parse.quote(adset_meta_fields)}&limit=250&access_token={urllib.parse.quote(token)}"
        )
        try:
            for aset in graph_get_all_pages(adsets_url, headers, 7, max_extra_pages=1):
                as_id = str(aset.get("id") or "")
                camp_obj = aset.get("campaign") or {}
                camp_id = str(aset.get("campaign_id") or camp_obj.get("id") or "")
                status_key, delivery_label, budget_type, budget_val = resolve_three_tier_status_and_budget({
                    "effective_status": aset.get("effective_status", "PAUSED"),
                    "adset": aset,
                    "campaign": camp_obj
                })
                rows.append(
                    build_ad_row_entry(
                        "",
                        "",
                        as_id,
                        aset.get("name", ""),
                        camp_id,
                        camp_obj.get("name", ""),
                        camp_obj.get("objective", ""),
                        status_key,
                        delivery_label,
                        budget_type,
                        budget_val,
                        {},
                        {}
                    )
                )
        except Exception:
            pass
    elif ads_truncated:
        # Supplement any enabled / billing-issue Ad Sets that currently have 0 child ads in ads_data
        present_adset_ids = {str(r.get("adsetId") or "") for r in rows if r.get("adsetId")}
        adset_meta_fields = (
            "id,name,campaign_id,effective_status,configured_status,daily_budget,lifetime_budget,"
            "campaign{id,name,objective,effective_status,daily_budget,lifetime_budget}"
        )
        act_adset_filter = json.dumps([{
            "field": "effective_status",
            "operator": "IN",
            "value": ["ACTIVE", "WITH_ISSUES", "PENDING_BILLING_INFO"]
        }])
        act_adsets_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/adsets"
            f"?fields={urllib.parse.quote(adset_meta_fields)}"
            f"&filtering={urllib.parse.quote(act_adset_filter)}"
            f"&limit=250&access_token={urllib.parse.quote(token)}"
        )
        try:
            for aset in graph_get_all_pages(act_adsets_url, headers, 7, max_extra_pages=1):
                as_id = str(aset.get("id") or "")
                if not as_id or as_id in present_adset_ids:
                    continue
                present_adset_ids.add(as_id)
                camp_obj = aset.get("campaign") or {}
                camp_id = str(aset.get("campaign_id") or camp_obj.get("id") or "")
                status_key, delivery_label, budget_type, budget_val = resolve_three_tier_status_and_budget({
                    "effective_status": aset.get("effective_status", "PAUSED"),
                    "adset": aset,
                    "campaign": camp_obj
                })
                rows.append(
                    build_ad_row_entry(
                        "",
                        "",
                        as_id,
                        aset.get("name", ""),
                        camp_id,
                        camp_obj.get("name", ""),
                        camp_obj.get("objective", ""),
                        status_key,
                        delivery_label,
                        budget_type,
                        budget_val,
                        {},
                        {}
                    )
                )
        except Exception:
            pass

    daily_rows = []
    if curr_insights_map:
        daily_url = (
            f"https://graph.facebook.com/v21.0/{act_id}/insights"
            f"?level=ad&time_increment=1&time_range={urllib.parse.quote(curr_range)}"
            f"&fields=ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,date_start,spend,impressions,reach,cpc,actions,action_values"
            f"&limit=500&access_token={urllib.parse.quote(token)}"
        )
        try:
            for ditem in graph_get_all_pages(daily_url, headers, 7, max_extra_pages=2):
                p_act = parse_insight_actions(ditem)
                iso_d = ditem.get("date_start", "")
                parts = iso_d.split("-")
                vn_d = f"{parts[2]}/{parts[1]}" if len(parts) == 3 else iso_d
                d_ad_name = ditem.get("ad_name", "")
                d_adset_name = ditem.get("adset_name", "")
                d_camp_name = ditem.get("campaign_name", "")
                daily_rows.append({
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
                    "cpc": int(float(ditem.get("cpc", 0) or 0))
                })
        except Exception:
            pass

    return {
        "ok": True,
        "source": "live_meta_graph_api",
        "refreshedToken": refreshed_token,
        "campaigns": rows,
        "dailyMetrics": daily_rows
    }


class RequestHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def do_GET(self):
        if self.path == "/api/data":
            data = database.load_full_state_from_db()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))
            return

        if self.path == "/api/db-stats":
            stats = database.get_db_stats()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(json.dumps(stats, ensure_ascii=False).encode("utf-8"))
            return

        return super().do_GET()

    def do_POST(self):
        content_length = int(self.headers.get("Content-Length", 0))
        raw_body = self.rfile.read(content_length).decode("utf-8") if content_length > 0 else "{}"
        try:
            body = json.loads(raw_body)
        except Exception:
            body = {}

        if self.path == "/api/save":
            database.sync_full_state_to_db(body)
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": True, "dbStats": database.get_db_stats()}, ensure_ascii=False).encode("utf-8"))
            return

        if self.path == "/api/reset":
            clean_state = database.reset_all_db()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps(clean_state, ensure_ascii=False).encode("utf-8"))
            return

        if self.path == "/api/sync-account":
            project_id = body.get("projectId", "")
            act_id = normalize_act_id(body.get("accountId", ""))
            cookie_str = body.get("cookie", "")
            token_str = body.get("accessToken", "")
            start_date = body.get("startDate", "2026-10-29")
            end_date = body.get("endDate", "2026-11-27")
            cmp_start = body.get("compareStartDate", "2026-09-29")
            cmp_end = body.get("compareEndDate", "2026-10-28")

            fetch_res = fetch_live_meta_ads_data(
                project_id, act_id, cookie_str, token_str, start_date, end_date, cmp_start, cmp_end
            )
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps(fetch_res, ensure_ascii=False).encode("utf-8"))
            return

        if self.path == "/api/test-connection":
            account_id = normalize_act_id(body.get("accountId", ""))
            credential = str(body.get("credential", "") or "")
            token_str = sanitize_access_token(body.get("accessToken", ""))

            has_valid_cookie_keys = ("c_user=" in credential and "xs=" in credential)
            has_valid_token_format = ("EAA" in token_str or "EAA" in credential)

            live_note = ""
            is_explicitly_expired = False
            working_token = ""

            if token_str:
                ok_probe, acc_info, probe_err = probe_graph_account_token(account_id, token_str, credential)
                if ok_probe:
                    working_token = token_str
                    live_note = f"✓ Token hoạt động tốt trên Meta Graph API! Tài khoản: {acc_info.get('name', account_id)} ({account_id})."
                elif has_valid_cookie_keys:
                    cand_tokens, ext_err = extract_all_tokens_from_cookie(account_id, credential)
                    for ct in cand_tokens:
                        ok_c, acc_c, _ = probe_graph_account_token(account_id, ct, credential)
                        if ok_c:
                            working_token = ct
                            live_note = f"✓ Token cũ bị lỗi ({probe_err}), đã tự động trích xuất Token {ct[:6]}... mới từ Cookie và kết nối thành công tới {acc_c.get('name', account_id)}!"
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
                cand_tokens, err = extract_all_tokens_from_cookie(account_id, credential)
                for ct in cand_tokens:
                    ok_c, acc_c, _ = probe_graph_account_token(account_id, ct, credential)
                    if ok_c:
                        working_token = ct
                        live_note = f"✓ Đã xác thực Cookie (c_user={c_uid}) & tự động lấy Token {ct[:6]}... kết nối thành công tới {acc_c.get('name', account_id)}!"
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
                "message": live_note
            }
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps(result, ensure_ascii=False).encode("utf-8"))
            return

        if self.path == "/api/export-batch-zip":
            batch_name = body.get("batchName") or "BAO_CAO_HANG_LOAT"
            items = body.get("items") or []
            if not items:
                self.send_response(400)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"ok": False, "error": "Không có dự án nào để xuất ZIP."}, ensure_ascii=False).encode("utf-8"))
                return

            zip_bytes = build_batch_zip_bytes(batch_name, items)
            ts = datetime.now().strftime("%Y%m%d_%H%M")
            zip_fname = f"{safe_filename_slug(batch_name, 'BAO_CAO_HANG_LOAT')}_{ts}.zip"
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Disposition", f'attachment; filename="{zip_fname}"')
            self.send_header("X-Export-Filename", zip_fname)
            self.send_header("Content-Length", str(len(zip_bytes)))
            self.end_headers()
            self.wfile.write(zip_bytes)
            return

        if self.path == "/api/shutdown":
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": True}).encode("utf-8"))
            os._exit(0)

        self.send_response(404)
        self.end_headers()


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    database.init_db()
    # Check if an old server instance is running on PORT and stop it cleanly (bypassing any HTTP proxy)
    try:
        no_proxy_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        req = urllib.request.Request(f"http://127.0.0.1:{PORT}/api/shutdown", method="POST")
        no_proxy_opener.open(req, timeout=1)
    except Exception:
        pass
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    socketserver.ThreadingTCPServer.daemon_threads = True
    with socketserver.ThreadingTCPServer(("", PORT), RequestHandler) as httpd:
        print(f"Serving Seline Ads Monitor & Report Studio (SQLite DB · Threaded) on http://localhost:{PORT}")
        httpd.serve_forever()
