from __future__ import annotations

import csv
import html
import io
import os
import re
import shutil
import subprocess
import tempfile
import unicodedata
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def find_chrome_binary() -> str | None:
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.join(local_app_data, r"Google\Chrome\Application\chrome.exe") if local_app_data else "",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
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


def safe_filename_slug(text: str, fallback: str = "DU_AN") -> str:
    s = unicodedata.normalize("NFKD", str(text or fallback))
    s = s.replace("Đ", "D").replace("đ", "d")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"[^A-Za-z0-9_-]+", "_", s).strip("_")
    return s[:64] or fallback


def load_bundled_print_css(repo_root: str = REPO_ROOT) -> str:
    """
    Bundle design tokens CSS (with relative ../assets/fonts/ rewritten to absolute file:/// URIs
    so headless Chrome inside TemporaryDirectory loads local Be Vietnam Pro .woff2 fonts offline)
    together with frontend/shared/report-a4/report-a4.css (falling back to legacy styles.css).
    """
    parts: list[str] = []
    tokens_path = os.path.join(repo_root, "frontend", "styles", "tokens.css")
    if os.path.isfile(tokens_path):
        with open(tokens_path, "r", encoding="utf-8") as tf:
            tokens_css = tf.read()
        fonts_uri = Path(repo_root, "frontend", "assets", "fonts").resolve().as_uri().rstrip("/") + "/"
        tokens_css = tokens_css.replace("../assets/fonts/", fonts_uri)
        parts.append(tokens_css)

    report_css_path = os.path.join(repo_root, "frontend", "shared", "report-a4", "report-a4.css")
    legacy_css_path = os.path.join(repo_root, "styles.css")
    chosen_sheet_css = report_css_path if os.path.isfile(report_css_path) else legacy_css_path
    if os.path.isfile(chosen_sheet_css):
        with open(chosen_sheet_css, "r", encoding="utf-8") as cf:
            parts.append(cf.read())

    return "\n\n".join(part for part in parts if part)


def build_standalone_report_html(
    sheet_inner_html: str,
    css_text: str,
    title_text: str = "Báo cáo Facebook Ads",
) -> str:
    escaped_title = html.escape(str(title_text or "Báo cáo Facebook Ads"))
    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>{escaped_title}</title>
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
    .pdf-charts-section {{
      break-inside: avoid;
      page-break-inside: avoid;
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


def render_single_report_file(
    idx: int,
    item: dict,
    css_text: str,
    chrome_bin: str | None,
    tmp_dir: str,
) -> tuple[str, bytes, str]:
    proj_slug = safe_filename_slug(item.get("projectName") or f"Du_an_{idx}", f"Du_an_{idx}")
    start_slug = safe_filename_slug((item.get("startDate") or "")[5:], "")
    end_slug = safe_filename_slug((item.get("endDate") or "")[5:], "")
    date_part = f"_{start_slug}_den_{end_slug}" if (start_slug and end_slug) else ""
    base_name = f"{idx:02d}_BAO_CAO_{proj_slug}{date_part}"

    html_doc = build_standalone_report_html(
        item.get("sheetHtml") or "",
        css_text,
        item.get("reportTitle") or proj_slug,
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
                Path(html_path).resolve().as_uri(),
            ]
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30, check=False)
            if os.path.isfile(pdf_path) and os.path.getsize(pdf_path) > 500:
                with open(pdf_path, "rb") as pf:
                    return f"{base_name}.pdf", pf.read(), "pdf"
        except Exception:
            pass

    return f"{base_name}.html", html_doc.encode("utf-8"), "html"


def build_single_pdf_bytes(item: dict, repo_root: str = REPO_ROOT) -> tuple[str | None, bytes | None]:
    """Render a single A4 report sheet directly to PDF bytes via local headless Chrome/Edge."""
    chrome_bin = find_chrome_binary()
    if not chrome_bin:
        return None, None

    css_text = load_bundled_print_css(repo_root)
    with tempfile.TemporaryDirectory() as tmp_dir:
        fname, fbytes, kind = render_single_report_file(1, item or {}, css_text, chrome_bin, tmp_dir)
        if kind == "pdf" and fbytes:
            clean_name = fname[3:] if fname.startswith("01_") else fname
            return clean_name, fbytes
    return None, None


def build_batch_zip_bytes(batch_name: str, items: list[dict]) -> bytes:
    css_text = load_bundled_print_css(REPO_ROOT)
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
            for fname, fbytes, _kind in results:
                zf.writestr(fname, fbytes)

            csv_io = io.StringIO()
            writer = csv.writer(csv_io)
            writer.writerow([
                "STT", "Dự án", "Tài khoản Ads", "Tiêu đề báo cáo", "Kỳ báo cáo",
                "Ngày lập", "Giờ lập", "Trạng thái duyệt",
                "Chi phí (VNĐ)", "Doanh thu GMV (VNĐ)", "ROAS", "Tin nhắn", "CP/KQ (VNĐ)",
                "Tương tác", "Tiếp cận", "Hiển thị", "CPC TB (VNĐ)",
                "KẾT QUẢ", "ĐÁNH GIÁ", "THỰC HIỆN TỐI ƯU",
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
                    ev.get("toiUu", ""),
                ])
            zf.writestr("00_TONG_HOP_BAO_CAO_HANG_LOAT.csv", ("\ufeff" + csv_io.getvalue()).encode("utf-8"))

    return zip_buf.getvalue()
