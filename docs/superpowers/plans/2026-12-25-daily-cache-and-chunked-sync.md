# Daily SQLite Cache & 30-Day Chunked Meta Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate Meta Graph API 1-year sync timeouts/truncation by adding account-level SQLite daily cache tracking, progressive 30-day chunked delta syncing, instant cache-first date filtering with transparent coverage status, and automatic Day/Week/Month chart bucketing.

**Architecture:** SQLite (`campaign_daily_insights` + a new `account_daily_cache` coverage table) becomes the queryable source of truth for any `[startDate, endDate]` window via `POST /api/cache-window`. Changing dates reads SQLite immediately and displays coverage (`X/Y ngày`); clicking sync (`POST /api/sync-chunk`) fetches only missing historical dates plus the 3-day attribution window in `<= 30`-day `GET` chunks, persisting each chunk immediately and auto-bucketing long-range trend charts (`A3`, `B1`) by Week (`46–180d`) or Month (`> 180d`).

**Tech Stack:** Python 3.9+ stdlib (`sqlite3`, `urllib.request`, `http.server`), Vanilla ES6 Modules, local Apache ECharts 5 SVG, local Tailwind CSS v4 (`@tailwindcss/browser`), `unittest` (Python) & `node --test` (Node.js).

**Spec:** `docs/superpowers/specs/2026-12-25-daily-cache-and-chunked-sync-design.md`

## Global Constraints

- **100% Read-Only Meta Graph API:** Only `GET` requests to `graph.facebook.com`; never mutate campaigns, adsets, or ads.
- **Zero External Dependencies / 100% Local Stack:** Python stdlib only on backend; zero CDN imports; preserve `ads_monitor.db` without destructive resets.
- **UI Restraint & Visual Rules:** Zero emojis anywhere in HTML/JS/CSS; keep total app-wide `icon(` / `data-icon` calls `<= 22`; zero `.btn-outline-cyan`; match Slate + Royal Blue (`#2563eb`) SaaS design tokens and 6-step type scale (`28/20/15/14/13/12px`).
- **Storage Safety:** Never dump `> 400` daily rows per project into `localStorage` (`5MB` limit), and never overwrite cached historical days in `campaign_daily_insights` outside the synced chunk window.

## Review Focus

1. **Failed/timed-out Graph API `/insights` call mid-sync (e.g. chunk 5 of 12 hits HTTP 500 or rate limit):** `fetch_meta_chunk_data` must return `ok: False` instead of swallowing `/insights` exceptions into `daily_rows = []`, ensuring failed chunks are never marked as cached `0đ` in `account_daily_cache`.
2. **Future end date in selected range (e.g. `01/01/2026 – 26/12/2026` when today is `25/12/2026`):** `compute_account_cache_coverage` and `save_synced_chunk_to_db` must clamp cacheable dates to `<= today_iso` so future dates are never locked into `account_daily_cache` as permanent `0đ`.
3. **Paused / zero-spend month (Graph API returns `ok: True` with `0` insight rows for `01/02 – 28/02`):** Every date `<= today_iso` in `[chunk_start, chunk_end]` must still be recorded in `account_daily_cache` so the paused month is recognized as cached (`0đ`) and not re-fetched on future syncs.
4. **72-hour attribution revision (`[today - 2 days, today]`):** Re-syncing a chunk must delete existing `campaign_daily_insights` rows for that `account_id` within `[chunk_start, chunk_end]` before inserting fresh rows so corrected or zeroed ad spend leaves no stale ghost rows.
5. **1-year weekly/monthly chart ratio math & `localStorage` quota:** `B1` bucketed `CP/KQ` and `CPC` must compute `Math.round(bucket.spend / bucket.messages)` from summed bucket totals (not average of daily ratios), and `store` must strip bulky `dailyMetrics` (`> 400` rows) when writing to `localStorage`.

---

### Task 1: SQLite `account_daily_cache` Table, Coverage Planner & `/api/cache-window`

**Files:**
- Modify: `backend/repositories/db.py`
- Modify: `backend/routes/api.py`
- Create: `tests/test_daily_cache_sync.py`

**Interfaces:**
- Produces in `backend/repositories/db.py`:
  - Table `account_daily_cache (account_id TEXT NOT NULL, iso_date TEXT NOT NULL, synced_at TEXT NOT NULL, PRIMARY KEY (account_id, iso_date))` (auto-backfilled from `campaign_daily_insights` on `init_db()`).
  - `compute_account_cache_coverage(account_id: str, start_date: str, end_date: str, today_iso: str = "", force_refresh: bool = False, include_recent_refresh: bool = True, max_chunk_days: int = 30, attribution_days: int = 3) -> dict`
  - `save_synced_chunk_to_db(project_id: str, account_id: str, chunk_start: str, chunk_end: str, campaigns_meta: list[dict] | None, daily_rows: list[dict], today_iso: str = "") -> dict`
  - `query_projects_cache_window(project_ids: list[str] | None, start_date: str, end_date: str, cmp_start: str = "", cmp_end: str = "", today_iso: str = "") -> dict`
- Produces in `backend/routes/api.py`:
  - `POST /api/cache-window` accepting `{ projectIds?, startDate, endDate, compareStartDate?, compareEndDate?, todayIso? }` -> `{ ok: True, projects: { [projectId]: { campaigns, dailyMetrics, coverage, compareCoverage } } }`

- [ ] **Step 1: Write failing backend unit tests in `tests/test_daily_cache_sync.py` for schema backfill, future-date clamping, zero-spend caching, 72h attribution replacement, and `/api/cache-window` aggregation**

```python
import os
import tempfile
import unittest
from backend.repositories import db
from backend.routes import api


class DailyCacheDatabaseTests(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.orig_db_path = db.DB_PATH
        db.DB_PATH = os.path.join(self.tmp_dir.name, "test_cache.db")
        db.init_db()
        with db.get_connection() as conn:
            conn.execute(
                "INSERT INTO ads_accounts (account_id, name, created_at) VALUES (?, ?, ?)",
                ("act_100", "TK Test", "2026-01-01 00:00:00"),
            )
            conn.execute(
                "INSERT INTO projects (project_id, name, report_title, account_id, start_date, end_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                ("proj_1", "Dự án 1", "BC Dự án 1", "act_100", "2026-12-14", "2026-12-14", "2026-01-01 00:00:00"),
            )

    def tearDown(self):
        db.DB_PATH = self.orig_db_path
        self.tmp_dir.cleanup()

    def test_coverage_clamps_future_dates_chunks_by_30d_and_refreshes_72h_window(self):
        # Today is 2026-12-25; user selects 2026-01-01 .. 2026-12-26 (1 day in future)
        cov = db.compute_account_cache_coverage("act_100", "2026-01-01", "2026-12-26", today_iso="2026-12-25")
        self.assertEqual(cov["effectiveEnd"], "2026-12-25")
        self.assertEqual(cov["totalDays"], 359)
        self.assertEqual(cov["cachedDays"], 0)
        self.assertEqual(cov["missingDays"], 359)
        self.assertTrue(all(c["days"] <= 30 for c in cov["syncChunks"]))
        self.assertEqual(cov["syncChunks"][-1]["endDate"], "2026-12-25")

    def test_zero_spend_chunk_marks_past_dates_cached_excludes_future_and_replaces_ghost_rows(self):
        # Save Feb 2026 with 0 rows (paused account) + Dec 24..26 with 1 row on Dec 24 while today=2026-12-25
        db.save_synced_chunk_to_db("proj_1", "act_100", "2026-02-01", "2026-02-28", None, [], today_iso="2026-12-25")
        cov_feb = db.compute_account_cache_coverage("act_100", "2026-02-01", "2026-02-28", today_iso="2026-12-25")
        self.assertEqual(cov_feb["cachedDays"], 28)
        self.assertEqual(cov_feb["missingDays"], 0)
        self.assertEqual(cov_feb["syncChunks"], [])

        db.save_synced_chunk_to_db(
            "proj_1", "act_100", "2026-12-24", "2026-12-26",
            [{"campaignId": "c1", "campaignName": "Camp 1", "adsetId": "as1", "adsetName": "Nhóm 1", "adId": "ad1", "adName": "Bài 1", "status": "active", "delivery": "Đang hoạt động", "budgetType": "Hàng ngày", "budget": 200000}],
            [{"isoDate": "2026-12-24", "date": "24/12", "campaignId": "c1", "campaignName": "Camp 1", "adsetId": "as1", "adsetName": "Nhóm 1", "adId": "ad1", "adName": "Bài 1", "spend": 500000, "messages": 10, "impressions": 4000, "reach": 3000, "clicks": 80}],
            today_iso="2026-12-25",
        )
        # Future date 2026-12-26 must NOT be cached
        cov_future = db.compute_account_cache_coverage("act_100", "2026-12-24", "2026-12-26", today_iso="2026-12-26", include_recent_refresh=False)
        self.assertEqual(cov_future["cachedDays"], 2)  # 24 & 25 only, not 26

        # Re-syncing 2026-12-24 with revised spend 300000 replaces old 500000 without ghost rows
        db.save_synced_chunk_to_db(
            "proj_1", "act_100", "2026-12-24", "2026-12-25", None,
            [{"isoDate": "2026-12-24", "date": "24/12", "campaignId": "c1", "campaignName": "Camp 1", "adsetId": "as1", "adsetName": "Nhóm 1", "adId": "ad1", "adName": "Bài 1", "spend": 300000, "messages": 6, "impressions": 2500, "reach": 2000, "clicks": 50}],
            today_iso="2026-12-25",
        )
        status, _, body = api.handle_api_post("/api/cache-window", {
            "projectIds": ["proj_1"],
            "startDate": "2026-01-01",
            "endDate": "2026-12-25",
            "todayIso": "2026-12-25",
        })
        self.assertEqual(status, 200)
        import json
        payload = json.loads(body.decode("utf-8"))
        p1 = payload["projects"]["proj_1"]
        self.assertEqual(sum(c["spend"] for c in p1["campaigns"]), 300000)
        self.assertEqual(len(p1["dailyMetrics"]), 1)  # compact 1 row per active date when window > 45d
```

- [ ] **Step 2: Run test to verify it fails**

Run: `python -m unittest tests/test_daily_cache_sync.py -v`  
Expected: FAIL with `AttributeError: module 'backend.repositories.db' has no attribute 'compute_account_cache_coverage'`

- [ ] **Step 3: Implement `account_daily_cache`, `compute_account_cache_coverage`, `save_synced_chunk_to_db`, `query_projects_cache_window`, and `POST /api/cache-window`**

In `backend/repositories/db.py`:
- Add `account_daily_cache` DDL + backfill `INSERT OR IGNORE` from `campaign_daily_insights` in `init_db()`, include count in `get_db_stats()`, and delete in `reset_all_db()`.
- Implement `compute_account_cache_coverage(...)`: enumerate dates in `[start_date, min(end_date, today_iso)]`; dates missing from `account_daily_cache` count toward `missingDays`; `syncChunks` merges missing dates plus (when `include_recent_refresh=True`) `[today_iso - (attribution_days - 1)d, effective_end]`, splitting contiguous runs into `<= max_chunk_days` (`30`) slices.
- Implement `save_synced_chunk_to_db(...)`: in one transaction, upsert `campaigns_meta` into `campaigns` (preserving `include_in_report` when row exists), delete `campaign_daily_insights` where `account_id = ? AND iso_date BETWEEN ? AND ?` (or `project_id = ?` if `account_id` empty), insert `daily_rows` for all projects linked to `account_id` (or query by `account_id` in `query_projects_cache_window`), and `INSERT OR REPLACE INTO account_daily_cache` for every date in `[chunk_start, min(chunk_end, today_iso)]`.
- Implement `query_projects_cache_window(...)`: aggregate `campaign_daily_insights` by `account_id` (falling back to `project_id`) for `[start_date, end_date]` and `[cmp_start, cmp_end]`, synthesize rows for historical ads not in `campaigns` metadata, return per-Ad `dailyMetrics` when window `<= 45` days and date-grouped `dailyMetrics` (`1` row per `isoDate`) when window `> 45` days, plus `coverage` and `compareCoverage`.
- Wire `POST /api/cache-window` in `backend/routes/api.py`.

- [ ] **Step 4: Run tests to verify Task 1 passes**

Run: `python -m unittest discover -s tests -v`  
Expected: PASS (all existing 10 tests + new `DailyCacheDatabaseTests`).

- [ ] **Step 5: Commit Task 1**

```powershell
git add backend/repositories/db.py backend/routes/api.py tests/test_daily_cache_sync.py
git commit -m "feat(cache): add account_daily_cache table, 30d chunk planner, and /api/cache-window"
```

---

### Task 2: Fail-Closed Meta Graph 30-Day Chunk Fetcher & `/api/sync-chunk`

**Files:**
- Modify: `backend/services/meta_ads.py`
- Modify: `backend/routes/api.py`
- Modify: `tests/test_daily_cache_sync.py`

**Interfaces:**
- Consumes: `db.save_synced_chunk_to_db`, `db.get_db_stats` from Task 1.
- Produces:
  - `meta_ads.fetch_meta_chunk_data(act_id: str, cookie_str: str, pasted_token: str, chunk_start: str, chunk_end: str, include_metadata: bool = True) -> dict` returning `{ ok: bool, error?: str, rateLimited?: bool, refreshedToken: str, campaignsMeta: list[dict], dailyMetrics: list[dict] }`.
  - `POST /api/sync-chunk` in `backend/routes/api.py` accepting `{ projectId, accountId, cookie, accessToken, chunkStart, chunkEnd, includeMetadata?, todayIso? }` -> `{ ok: bool, error?: str, rateLimited?: bool, savedDays?: int, dailyRowCount?: int, refreshedToken?: str, dbStats?: dict }`.

- [ ] **Step 1: Add failing tests in `tests/test_daily_cache_sync.py` for `fetch_meta_chunk_data` & `/api/sync-chunk` (fail-closed on `/insights` error, `include_metadata=False` skipping `/ads`, and `>3` pages pagination)**

```python
class MetaChunkSyncTests(unittest.TestCase):
    def test_sync_chunk_fails_closed_without_poisoning_cache_when_insights_errors(self):
        # Mock urllib.request.urlopen so /ads succeeds (if called) or /insights raises HTTPError 500
        ...
        # Assert status 200 with payload["ok"] is False and account_daily_cache still has 0 cached days

    def test_sync_chunk_paginates_beyond_3_pages_and_skips_ads_metadata_on_subsequent_chunks(self):
        # Mock 4 pages of /insights?time_increment=1 with includeMetadata=False
        ...
        # Assert /ads endpoint was NOT requested, all 4 pages of daily rows persisted, and 30 days marked in account_daily_cache
```

- [ ] **Step 2: Run test to verify it fails**

Run: `python -m unittest tests/test_daily_cache_sync.py -v`  
Expected: FAIL (`fetch_meta_chunk_data` / `/api/sync-chunk` missing).

- [ ] **Step 3: Implement `fetch_meta_chunk_data` in `backend/services/meta_ads.py` and `POST /api/sync-chunk` in `backend/routes/api.py`**

- Extract token/cookie resolution helper in `backend/services/meta_ads.py` so `include_metadata=False` with a valid `pasted_token` goes straight to `/{act_id}/insights?level=ad&time_increment=1&time_range=...&limit=500` (`timeout_sec=20`, `max_extra_pages=30`), falling back to cookie token extraction only if `pasted_token` is empty or returns auth error `190`.
- Propagate HTTP/network errors on the `insights` request (`return {"ok": False, "error": ..., "rateLimited": ...}`) instead of `except Exception: pass`; inside `graph_get_all_pages_ex`, also raise on page `2..N` failure when `strict=True` so partial mid-month truncation is never cached as complete!
- In `fetch_live_meta_ads_data`, skip `cmp_ins_url` automatically when `(end - start).days > 90` to prevent 720-day double scans on legacy `/api/sync-account`.
- Wire `POST /api/sync-chunk` in `backend/routes/api.py` to call `meta_ads.fetch_meta_chunk_data` and, only when `res["ok"]` is `True`, persist via `db.save_synced_chunk_to_db`.

- [ ] **Step 4: Run Python test suite to verify Task 2 passes**

Run: `python -m unittest discover -s tests -v`  
Expected: PASS (all tests green).

- [ ] **Step 5: Commit Task 2**

```powershell
git add backend/services/meta_ads.py backend/routes/api.py tests/test_daily_cache_sync.py
git commit -m "feat(sync): add fail-closed 30d Meta chunk fetcher and /api/sync-chunk endpoint"
```

---

### Task 3: Executive Auto-Bucketing (Day / Week / Month) for `A3` & `B1` Charts

**Files:**
- Create: `frontend/shared/charts/date-bucketing.js`
- Modify: `frontend/shared/charts/dashboard-charts.js`
- Modify: `frontend/shared/charts/project-charts.js`
- Create: `tests/test_chart_bucketing_and_cache_ui.mjs`

**Interfaces:**
- Produces in `frontend/shared/charts/date-bucketing.js`:
  - `chooseChartGranularity(daySpan)` -> `"day"` (`<= 45`), `"week"` (`46..180`), `"month"` (`> 180`).
  - `bucketDailyRows(dailyRows, { startDate, endDate, maxFillEndDate } = {})` -> `{ granularity, granularityLabel, daySpan, buckets: Array<{ key, label, tooltipTitle, spend, messages, orders, gmv, engagement, impressions, reach, clicks }> }`.
- Updates `buildDashboardDailyTrendOption` (`A3`) and `buildProjectDailyComboOption` (`B1`) to accept `{ startDate, endDate }` and auto-bucket multi-day series, returning `granularity` & `granularityLabel` on the result object.

- [ ] **Step 1: Write failing Node tests in `tests/test_chart_bucketing_and_cache_ui.mjs` for Day/Week/Month bucketing and exact bucketed `CP/KQ` math**

```js
import test from "node:test";
import assert from "node:assert/strict";
import { chooseChartGranularity, bucketDailyRows } from "../frontend/shared/charts/date-bucketing.js";
import { buildDashboardDailyTrendOption } from "../frontend/shared/charts/dashboard-charts.js";
import { buildProjectDailyComboOption } from "../frontend/shared/charts/project-charts.js";

test("chooseChartGranularity & bucketDailyRows switch cleanly across day (<=45), week (46..180), and month (>180)", () => {
  assert.equal(chooseChartGranularity(30), "day");
  assert.equal(chooseChartGranularity(90), "week");
  assert.equal(chooseChartGranularity(360), "month");

  const resYear = bucketDailyRows(
    [
      { isoDate: "2026-01-10", spend: 1000000, messages: 10, clicks: 200 },
      { isoDate: "2026-01-20", spend: 2000000, messages: 30, clicks: 400 },
      { isoDate: "2026-12-14", spend: 1088522, messages: 18, clicks: 430 }
    ],
    { startDate: "2026-01-01", endDate: "2026-12-25", maxFillEndDate: "2026-12-25" }
  );
  assert.equal(resYear.granularity, "month");
  assert.equal(resYear.buckets.length, 12);
  assert.equal(resYear.buckets[0].label, "Thg 01/26");
  assert.equal(resYear.buckets[0].spend, 3000000);
  assert.equal(resYear.buckets[0].messages, 40);
});

test("B1 monthly cpr bucket computes SUM(spend)/SUM(messages) instead of averaging daily ratios", () => {
  const proj = {
    dailyMetrics: [
      { isoDate: "2026-01-10", spend: 1000000, messages: 10 }, // daily cpr = 100k
      { isoDate: "2026-01-20", spend: 2000000, messages: 30 }, // daily cpr = 66.6k -> true monthly cpr = 3M / 40 = 75,000
      { isoDate: "2026-06-15", spend: 500000, messages: 5 }
    ]
  };
  const b1 = buildProjectDailyComboOption(proj, {
    metric: "cpr",
    startDate: "2026-01-01",
    endDate: "2026-12-25"
  });
  assert.equal(b1.granularity, "month");
  assert.equal(b1.option.series[1].data[0].value, 75000);
});
```

- [ ] **Step 2: Run Node test to verify it fails**

Run: `node --test tests/test_chart_bucketing_and_cache_ui.mjs`  
Expected: FAIL (`Cannot find module '../frontend/shared/charts/date-bucketing.js'`).

- [ ] **Step 3: Implement `frontend/shared/charts/date-bucketing.js` and wire into `dashboard-charts.js` (`A3`) & `project-charts.js` (`B1`)**

- Implement `chooseChartGranularity` and `bucketDailyRows` (filling continuous `YYYY-MM` months across `[startDate, min(endDate, maxFillEndDate)]` in `"month"` mode when `buckets.length > 0`).
- Update `buildDashboardDailyTrendOption` (`A3`) and `buildProjectDailyComboOption` (`B1`) to bucket multi-day lists via `bucketDailyRows` and expose `granularity` + `granularityLabel` (`"Theo ngày"` / `"Gom theo tuần"` / `"Gom theo tháng"`).

- [ ] **Step 4: Run Node tests to verify Task 3 passes without regressions**

Run: `node --test tests/test_chart_bucketing_and_cache_ui.mjs tests/test_charts_and_router.mjs tests/test_tailwind_task2_charts.mjs`  
Expected: PASS.

- [ ] **Step 5: Commit Task 3**

```powershell
git add frontend/shared/charts/date-bucketing.js frontend/shared/charts/dashboard-charts.js frontend/shared/charts/project-charts.js tests/test_chart_bucketing_and_cache_ui.mjs
git commit -m "feat(charts): auto-bucket A3 and B1 trend charts by day, week, or month"
```

---

### Task 4: Cache-First Date Switching, Coverage Status Banner & Progressive Chunked Sync UI

**Files:**
- Create: `frontend/shared/cache-banner.js`
- Modify: `frontend/core/api.js`
- Modify: `frontend/core/store.js`
- Modify: `frontend/core/modals.js`
- Modify: `frontend/main.js`
- Modify: `frontend/modules/dashboard/view.js`
- Modify: `frontend/modules/dashboard/index.js`
- Modify: `frontend/modules/project-detail/view.js`
- Modify: `frontend/modules/project-detail/index.js`
- Modify: `frontend/styles/base.css`
- Modify: `tests/test_chart_bucketing_and_cache_ui.mjs`

**Interfaces:**
- Consumes: `POST /api/cache-window` (Task 1), `POST /api/sync-chunk` (Task 2), `granularityLabel` on `A3`/`B1` (Task 3).
- Produces:
  - `api.fetchCacheWindow(payload)` & `api.syncAccountChunk(payload)` in `frontend/core/api.js`.
  - `store.getWindowCacheState()`, `store.setWindowCacheState(patch)`, `store.resolveProjectForWindow(project, startDate, endDate)` + `localStorage` >400-row guard in `frontend/core/store.js`.
  - `syncProjectsChunked(projects, { startDate, endDate, compareStartDate, compareEndDate, forceRefresh, onProgress, shouldAbort })` in `frontend/core/modals.js`.
  - `buildCacheCoverageBannerHtml(coverageSummary, syncProgress)` in `frontend/shared/cache-banner.js` (zero emojis, zero SVG icons — uses CSS `.status-dot` & progress bar so icon count stays unchanged at `16 <= 22`).

- [ ] **Step 1: Add failing tests in `tests/test_chart_bucketing_and_cache_ui.mjs` for `buildCacheCoverageBannerHtml`, `store.resolveProjectForWindow`, and `localStorage` large-array stripping**

```js
test("buildCacheCoverageBannerHtml renders complete, partial-missing, and live chunk progress states with zero emojis and zero SVGs", async () => {
  const { buildCacheCoverageBannerHtml } = await import("../frontend/shared/cache-banner.js");

  const partialHtml = buildCacheCoverageBannerHtml({
    totalDays: 359,
    cachedDays: 1,
    missingDays: 358,
    chunkCount: 12
  });
  assert.ok(partialHtml.includes("1/359 ngày"));
  assert.ok(partialHtml.includes("358 ngày"));
  assert.ok(partialHtml.includes('data-cache-action="sync-missing"'));
  assert.equal(/<svg\b/i.test(partialHtml), false);

  const progressHtml = buildCacheCoverageBannerHtml(
    { totalDays: 359, cachedDays: 60, missingDays: 299, chunkCount: 12 },
    { active: true, currentChunk: 3, totalChunks: 12, chunkStart: "2026-03-02", chunkEnd: "2026-03-31" }
  );
  assert.ok(progressHtml.includes("3/12"));
  assert.ok(progressHtml.includes('data-cache-action="cancel-sync"'));
});
```

- [ ] **Step 2: Run Node test to verify it fails**

Run: `node --test tests/test_chart_bucketing_and_cache_ui.mjs`  
Expected: FAIL (`Cannot find module '../frontend/shared/cache-banner.js'`).

- [ ] **Step 3: Implement API client, store window cache + `localStorage` guard, `cache-banner.js`, progressive chunked sync in `modals.js`/`main.js`, and wire into `/dashboard` & `/projects/:id`**

- `frontend/core/api.js`: add `fetchCacheWindow` (`timeoutMs: 15000`) and `syncAccountChunk` (`timeoutMs: 35000`).
- `frontend/core/store.js`:
  - In `writeLocalCache()`, strip `dailyMetrics` arrays longer than `400` items on the cloned localStorage copy so 1-year state never hits browser `QuotaExceededError`.
  - Add transient `windowCacheState` (`{ startDate, endDate, loading, syncProgress, projectsById }`) and `resolveProjectForWindow(project, startDate, endDate)` which returns SQLite-hydrated `{ adGroups, dailyMetrics, cacheCoverage }` whenever `windowCacheState` matches `[startDate, endDate]`, falling back cleanly to `sliceProjectForWindow(project, startDate, endDate)` for offline/unit-test environments.
- `frontend/shared/cache-banner.js` & `frontend/styles/base.css`: render the 1-line coverage banner (`complete`, `missing`, `syncing`) using `.status-dot` + CSS `.cache-progress-track` (0 SVGs, 0 emojis) and buttons `data-cache-action="sync-missing"`, `data-cache-action="force-resync"`, `data-cache-action="cancel-sync"`.
- `frontend/core/modals.js` & `frontend/main.js`:
  - On bootstrap and every `seline:filter-change` (debounced 80ms), call `refreshWindowCacheFromDb()` -> `fetchCacheWindow({ startDate, endDate, compareStartDate, compareEndDate, todayIso: getLocalIsoDate() })` and update `store.setWindowCacheState(...)` (no Meta Graph calls on date switch!).
  - Implement `syncProjectsChunked(...)` and wire `triggerManualSync({ forceRefresh = false })` + global delegated click handler for `[data-cache-action]`: deduplicate chunks across projects sharing an `accountId`, iterate sequentially with `includeMetadata: idx === 0`, reuse `refreshedToken`, allow clean user cancellation after current chunk, and re-run `refreshWindowCacheFromDb()` at completion so charts/KPIs reflect all cached chunks immediately.
- `frontend/modules/dashboard/view.js` & `frontend/modules/project-detail/view.js`:
  - Use `store.resolveProjectForWindow(...)`, render `buildCacheCoverageBannerHtml(...)` at top of view, pass `{ startDate, endDate }` into `A3` / `B1` chart builders, and display `granularityLabel` (`Theo ngày` / `Gom theo tuần` / `Gom theo tháng`) in the `A3` / `B1` card header pill.

- [ ] **Step 4: Run full Node & Python test suites**

Run:
```powershell
node --test tests/test_chart_bucketing_and_cache_ui.mjs tests/test_tailwind_task1_shell.mjs tests/test_tailwind_task2_charts.mjs tests/test_tailwind_task3_dashboard.mjs tests/test_tailwind_task4_project.mjs tests/test_tailwind_task5_modules.mjs tests/test_charts_and_router.mjs tests/test_frontend_adsets.mjs
python -m unittest discover -s tests -v
```
Expected: 100% PASS across all Node and Python tests (`0` failures, `ads_monitor.db` untouched).

- [ ] **Step 5: Commit Task 4**

```powershell
git add frontend/ tests/test_chart_bucketing_and_cache_ui.mjs docs/superpowers/
git commit -m "feat(ui,cache): add cache-first date switching, coverage banner, and progressive 30d sync"
```
