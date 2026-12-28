# Daily SQLite Cache, 30-Day Chunked Meta Sync & Executive Trend Bucketing — Design Spec

**Date:** 2026-12-25  
**Project:** Tool Check Ads WIFIM  
**Status:** Proposed for User Approval

---

## 1. Problem Statement

When users select a long analysis window such as a full year (`01/01/2026 – 26/12/2026`, ~360 days) and click **Cập nhật số liệu**:
1. **Timeout & Payload Failure ("lỗi graph"):** Frontend aborts `/api/sync-account` at `18s` (`frontend/core/api.js`), while `backend/services/meta_ads.py` queries the entire 360-day range (plus a 360-day comparison range = 720 days) in single Graph API requests with `7–8s` socket timeouts and a `max_extra_pages=2` (`1,500` row) pagination cap on `time_increment=1`.
2. **Cache Bypass on Date Switch:** `load_full_state_from_db()` (`backend/repositories/db.py`) only loads `campaign_daily_insights` for `[p.start_date, p.end_date]`, and changing the Topbar Date Popover only slices in-memory `project.dailyMetrics` instead of querying SQLite.
3. **Silent Partial Data & Unreadable 365-Bar Charts:** Viewing 1 year when only 1–7 days exist in SQLite would silently show partial sums without warning, and plotting 365 daily bars turns trend charts (`A3`, `B1`) into unreadable visual noise.

---

## 2. Business & Architectural Rules

1. **Date Change = Instant SQLite Cache Read + Explicit Coverage Banner (Zero Automatic Graph Spam):**
   - Changing the Topbar Date Popover queries SQLite (`POST /api/cache-window`) immediately (`< 50ms`) without firing automatic Meta Graph API calls, protecting real Via Cookies/Tokens from accidental rate limits (`code 17 / 80004`).
   - A clean 1-line **Cache Coverage Banner** on `/dashboard` and `/projects/:id` explicitly shows whether all past days in `[startDate, min(endDate, today)]` are cached (`Đã đồng bộ đủ X/X ngày từ bộ nhớ máy`) or partial (`Mới có X/Y ngày trong bộ nhớ máy — Còn thiếu Z ngày chưa tải từ Meta` + **[Tải bù ngày thiếu]**).
2. **Manual Sync = Smart 30-Day Chunked Delta Sync + 72h Attribution Refresh:**
   - **Immutable Past (`< today - 2 days`):** Dates already recorded in `account_daily_cache` are never re-fetched unless the user explicitly clicks **Quét lại toàn bộ** (`forceRefresh: true`). Including zero-spend days (`0đ`) in `account_daily_cache` prevents re-scanning paused months.
   - **Future Guard (`> today`):** Future dates (e.g. `26/12` when today is `25/12`) are never marked in `account_daily_cache`.
   - **72h Attribution Refresh (`[today - 2 days, today]`):** Clicking **Cập nhật số liệu** always refreshes the last 3 days (up to `min(endDate, today)`) alongside any missing historical chunks.
   - **Progressive 30-Day Chunks (`MAX_CHUNK_DAYS = 30`):** Missing/stale ranges are split into `<= 30`-day chunks, deduplicated per `account_id`, fetched with `100% Read-Only GET`, and persisted to SQLite chunk-by-chunk with live progress (`Đang tải & lưu cache chặng k/N...`). If interrupted at chunk 8/12, chunks 1–7 remain safely cached.
   - **Fail-Closed Error Handling:** If a chunk's `/insights` Graph request fails or times out, the chunk returns `ok: False` and is **never** marked in `account_daily_cache`.
3. **Long-Window Comparison Guard (`> 90 days`):**
   - For windows `<= 90 days`, missing comparison period chunks are synced normally.
   - For windows `> 90 days` (e.g. 6–12 months), comparison metrics are read from SQLite if already cached, and **not** auto-fetched from Meta Graph API unless explicitly requested.
4. **Executive Chart Auto-Bucketing (`A3` & `B1`):**
   - `<= 45 days`: daily bars (`DD/MM`, badge `Theo ngày`).
   - `46 – 180 days`: weekly buckets starting Monday (`Tuần DD/MM`, badge `Gom theo tuần`).
   - `> 180 days`: monthly buckets (`Thg MM/YY`, badge `Gom theo tháng`, filling zero-spend months across `[startDate, min(endDate, today)]` for a clean 12-bar annual view).
   - Ratio metrics (`CP/KQ`, `CPC`) in weekly/monthly buckets are computed from summed totals (`SUM(spend) / SUM(messages)`), never averaged from daily ratios.

---

## 3. Non-Goals & Constraints

- **100% Offline Local Assets & Python 3.9+ Stdlib Backend:** No npm runtime, no Redis/Celery, no external CDNs.
- **100% Read-Only Meta Graph API (`GET` only):** Never mutate Ads Manager state.
- **Preserve Existing `ads_monitor.db` Data & UI Discipline:** Additive non-destructive SQLite schema migration; zero emojis; keep app-wide SVG icon count `<= 22`; prevent `localStorage` 5MB overflow on 365-day windows.
