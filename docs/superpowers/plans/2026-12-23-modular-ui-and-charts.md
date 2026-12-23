# Modular Route-Module UI, Local Be Vietnam Pro & SVG Charts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor `Tool Check Ads WIFIM` from a 6,130-line monolith into 6 clean History API route-modules (`frontend/modules/*`) + a modular Python stdlib `backend/`, replace all UI "AI Slop" and external font dependencies with Seline Editorial styling on 100% local `Be Vietnam Pro` `.woff2` fonts, and add local Apache ECharts SVG analytics across `/dashboard` (`A1`–`A4`), `/projects/:id` (`B1`–`B4`), and dual-theme (`classic` / `modern`) A4 PDF & Batch ZIP reports.

**Architecture:** `server.py` and `database.py` become thin backward-compatible root entrypoints delegating to `backend/{app,routes,services,repositories}`. `index.html` serves as a minimal Seline App Shell booted by `frontend/main.js` and `frontend/core/router.js` (`History API`), mounting self-contained ES6 route-modules (`frontend/modules/<route>/{index,view}.js` + `style.css`). Charts render via a vendored local `frontend/vendor/echarts.esm.min.js` using `{ renderer: 'svg' }` in the browser and `{ renderer: 'svg', ssr: true }` (`renderToSVGString()`) synchronously inside `frontend/shared/report-a4/index.js` for browser `window.print()`, headless Chrome Batch ZIPs, and Node CLI/tests.

**Tech Stack:** Python 3.9+ stdlib (`http.server`, `socketserver`, `sqlite3`, `urllib`, `zipfile`, `subprocess`), HTML5, CSS3 Custom Properties, Native Browser ES2022 Modules, Vendored Apache ECharts 5.5+ ESM (`renderer: 'svg'` + SSR), Local `Be Vietnam Pro` `.woff2` fonts (`400`, `500`, `600`, `700`).

**Spec:** `docs/superpowers/specs/2026-12-23-modular-ui-and-charts-design.md`

## Global Constraints

- Zero `npm install`, frontend bundlers (Vite/Webpack), or `pip install` required on non-tech user machines; `python server.py` must run out of the box.
- 100% local offline typography (`frontend/assets/fonts/BeVietnamPro-*.woff2`, weights `400`, `500`, `600`, `700`, Vietnamese + Latin) and local chart library (`frontend/vendor/echarts.esm.min.js`); zero Google Fonts or JS CDN requests.
- Strictly 100% Read-Only Meta Ads integration (`GET` requests only to `graph.facebook.com` / `adsmanager.facebook.com`). Never commit or delete existing `ads_monitor.db`.
- Root `database.DB_PATH` and `database.LEGACY_JSON_PATH` mutations in `tests/test_adset_reporting.py` must propagate live to `backend/repositories/db.py`.
- `font-variant-numeric: tabular-nums` on all KPI numbers, table cells, and chart labels; zero structural emojis anywhere in navigation, buttons, badges, or headings (use 1.5px monochrome outline SVGs from `frontend/shared/icons.js`); maximum 1 filled `#3ba6f1` Primary CTA per viewport.
- Printable A4 PDF & Batch ZIP must support both `pdfTheme: 'classic'` (WIFIM `#1a9e52` green layout on `Be Vietnam Pro`) and `pdfTheme: 'modern'` (Seline `#1c1917`/`#3ba6f1` editorial layout on `Be Vietnam Pro`), plus optional `showCharts: boolean` (`default: true`) wrapped in `break-inside: avoid; page-break-inside: avoid`.

## Review Focus

- Deep-link SPA refresh vs static security: `GET /projects/proj_1` and `GET /reports?projectId=p1` must return `200 text/html` (`index.html`), while `GET /ads_monitor.db`, `GET /server.py`, `GET /.env` must return `403`/`404`, and `GET /api/nonexistent` must return `404 application/json` (never HTML). (Tested in Task 1)
- Offline Headless Chrome font loading in temporary directories: `build_standalone_report_html` writes HTML into `tempfile.TemporaryDirectory()`, so relative `@font-face` paths in `tokens.css` must be rewritten to absolute `file:///.../frontend/assets/fonts/...` URIs and bundled with `report-a4.css`. (Tested in Task 2)
- Single-day & zero-denominator chart inputs: Filtering a 1-day period (`14/12/2026`, `dailyMetrics` has 1 `isoDate`) or projects with `0` messages / `0` reach / `0` spend must switch `A3`, `B1`, and PDF Chart 1 to single-day fallback charts and never emit `NaN`, `Infinity`, or false `-100%` `CP/KQ` improvement. (Tested in Task 4)
- CBO Campaign daily budget deduplication & shared-account isolation in Chart `A4`: Multiple Ad Sets under one CBO campaign (`budgetType: "CBO Hàng ngày"`) repeat the campaign budget on every row and must be counted once per `campaignId`; `account.dailyLimit` must not be claimed when multiple projects share one `accountId`. (Tested in Task 4)
- Dual PDF theme (`classic` vs `modern`) + `showCharts` toggle parity between Web Preview, Batch ZIP, and `render_sheets.mjs`: Changing `pdfTheme` must switch both container theme class (`pdf-theme-classic` / `pdf-theme-modern`) and embedded `<svg>` series stroke/fill colors (`#1a9e52` vs `#3ba6f1`). (Tested in Task 5)

---

### Task 1: Modular Python Backend (`backend/`) & Root Compatibility Facades (`database.py`, `server.py`)

**Files:**
- Create: `backend/__init__.py`
- Create: `backend/repositories/__init__.py`
- Create: `backend/repositories/db.py`
- Create: `backend/services/__init__.py`
- Create: `backend/services/meta_ads.py`
- Create: `backend/services/pdf_zip.py`
- Create: `backend/routes/__init__.py`
- Create: `backend/routes/api.py`
- Create: `backend/app.py`
- Modify: `database.py`
- Modify: `server.py`
- Modify: `tests/test_adset_reporting.py`

**Interfaces:**
- Produces:
  - `backend/repositories/db.py`: `init_db()`, `get_connection()`, `load_full_state_from_db() -> dict`, `sync_full_state_to_db(state: dict) -> None`, `reset_all_db() -> dict`, `get_db_stats() -> dict`, `query_project_metrics_by_sql_window(project_id: str, start_date: str, end_date: str) -> tuple[list, list]` (resolving paths dynamically via `database.DB_PATH` and `database.LEGACY_JSON_PATH`).
  - `backend/services/meta_ads.py`: `normalize_act_id(raw_id: str) -> str`, `sanitize_access_token(raw_tok: str) -> str`, `extract_all_tokens_from_cookie(account_id: str, cookie_str: str) -> tuple[list[str], str]`, `probe_graph_account_token(act_id: str, token: str, cookie_str: str) -> tuple[bool, dict, str]`, `resolve_three_tier_status_and_budget(item: dict) -> tuple[str, str, str, int]`, `fetch_live_meta_ads_data(project_id, act_id, cookie_str, token_str, start_date, end_date, cmp_start, cmp_end) -> dict`.
  - `backend/services/pdf_zip.py`: `safe_filename_slug(text: str, fallback: str = "DU_AN") -> str`, `load_bundled_print_css(repo_root: str) -> str`, `build_standalone_report_html(sheet_inner_html: str, css_text: str, title_text: str = "Báo cáo Facebook Ads") -> str`, `build_batch_zip_bytes(batch_name: str, items: list[dict]) -> bytes`.
  - `backend/routes/api.py`: `handle_api_get(path_and_query: str) -> tuple[int, dict, bytes] | None`, `handle_api_post(path: str, body: dict) -> tuple[int, dict, bytes] | None` (adds `POST /api/query-window` accepting `{"projectId": str, "startDate": str, "endDate": str}` -> `{"ok": True, "campaigns": [...], "dailyMetrics": [...]}`).
  - `backend/app.py`: `SPA_ROUTE_PREFIXES = ("/dashboard", "/projects/", "/accounts", "/reports", "/batch", "/history")`, `resolve_http_get_target(repo_root: str, raw_path: str) -> tuple[int, str, str | None]` returning `(status, content_type, file_path_or_none)` with `.db`/`.py`/`.env` access blocked (`403`), unknown `/api/*` returning `404` JSON, and SPA clean URLs resolving to `index.html`.

- [ ] **Step 1: Write failing backend routing, security & `/api/query-window` tests in `tests/test_adset_reporting.py`**

Append `BackendModularRoutingAndSecurityTests(unittest.TestCase)` to `tests/test_adset_reporting.py`:

```python
class BackendModularRoutingAndSecurityTests(unittest.TestCase):
    def test_spa_clean_urls_resolve_to_index_html_while_sensitive_files_and_unknown_api_are_blocked(self):
        from backend.app import resolve_http_get_target
        from backend.routes.api import handle_api_get

        for route in ("/", "/dashboard", "/projects/proj_laixe", "/accounts", "/reports?projectId=p1", "/batch", "/history"):
            status, ctype, target = resolve_http_get_target(WORKTREE_ROOT, route)
            self.assertEqual(status, 200, route)
            self.assertIn("text/html", ctype)
            self.assertTrue(target.endswith("index.html"))

        for blocked in ("/ads_monitor.db", "/ads_monitor.db-wal", "/server.py", "/database.py", "/.env", "/../server.py"):
            status, _, target = resolve_http_get_target(WORKTREE_ROOT, blocked)
            self.assertIn(status, (403, 404), blocked)
            self.assertIsNone(target)

        api_missing = handle_api_get("/api/does-not-exist")
        self.assertIsNotNone(api_missing)
        self.assertEqual(api_missing[0], 404)

    def test_api_query_window_returns_filtered_project_daily_slice_with_mutated_database_db_path(self):
        from backend.routes.api import handle_api_post
        tmp = tempfile.TemporaryDirectory()
        orig = database.DB_PATH
        try:
            database.DB_PATH = os.path.join(tmp.name, "window_api.db")
            database.init_db()
            database.sync_full_state_to_db({
                "accounts": [{"id": "act_1", "name": "TK 1"}],
                "projects": [{
                    "id": "p1", "name": "P1", "reportTitle": "BC P1", "accountId": "act_1",
                    "adGroups": [{"id": "ad_1", "adId": "ad_1", "adName": "Ad 1", "adsetId": "as_1", "adsetName": "Set 1", "campaignId": "c1", "campaignName": "Camp 1", "name": "Ad 1", "spend": 300000, "messages": 6}],
                    "dailyMetrics": [
                        {"isoDate": "2026-12-10", "date": "10/12", "adId": "ad_1", "adName": "Ad 1", "adsetId": "as_1", "adsetName": "Set 1", "campaignId": "c1", "campaignName": "Camp 1", "spend": 100000, "messages": 2},
                        {"isoDate": "2026-12-14", "date": "14/12", "adId": "ad_1", "adName": "Ad 1", "adsetId": "as_1", "adsetName": "Set 1", "campaignId": "c1", "campaignName": "Camp 1", "spend": 200000, "messages": 4},
                    ],
                }],
            })
            status, _, payload_bytes = handle_api_post("/api/query-window", {
                "projectId": "p1", "startDate": "2026-12-14", "endDate": "2026-12-14"
            })
            self.assertEqual(status, 200)
            payload = json.loads(payload_bytes.decode("utf-8"))
            self.assertTrue(payload["ok"])
            self.assertEqual(len(payload["dailyMetrics"]), 1)
            self.assertEqual(payload["dailyMetrics"][0]["spend"], 200000)
        finally:
            database.DB_PATH = orig
            tmp.cleanup()
```

- [ ] **Step 2: Run Python tests to verify the new tests fail**

Run: `python -m unittest discover -s tests -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'backend'`

- [ ] **Step 3: Extract `backend/` packages and convert root `database.py` & `server.py` into thin compatibility facades**

Move DB persistence logic from `database.py` into `backend/repositories/db.py`, reading `DB_PATH` and `LEGACY_JSON_PATH` via `sys.modules["database"]` so test mutations of `database.DB_PATH` always take effect. Move Meta Graph API logic into `backend/services/meta_ads.py`, PDF/ZIP packaging into `backend/services/pdf_zip.py`, HTTP JSON routing (including `POST /api/query-window` and `404` JSON fallback for unknown `/api/*`) into `backend/routes/api.py`, and `RequestHandler` + `resolve_http_get_target` + `run_server(port=8765)` into `backend/app.py`. Re-export public functions in `database.py` and `server.py` so existing callers (`seed_test_data.py`, `tests/test_adset_reporting.py`, `python server.py`) remain 100% compatible.

- [ ] **Step 4: Run Python test suite to verify all 9 tests pass**

Run: `python -m unittest discover -s tests -v`
Expected: PASS (9/9 tests OK)

- [ ] **Step 5: Commit Task 1**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add backend database.py server.py tests/test_adset_reporting.py
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "refactor(backend): split server and database into modular backend packages with SPA route fallback"
```

---

### Task 2: Local Offline Fonts (`Be Vietnam Pro` `.woff2`), Vendored `echarts.esm.min.js`, Base Seline Styles & Print Font Bundler

**Files:**
- Create: `frontend/assets/fonts/BeVietnamPro-Regular.woff2`
- Create: `frontend/assets/fonts/BeVietnamPro-Medium.woff2`
- Create: `frontend/assets/fonts/BeVietnamPro-SemiBold.woff2`
- Create: `frontend/assets/fonts/BeVietnamPro-Bold.woff2`
- Create: `frontend/vendor/echarts.esm.min.js`
- Create: `frontend/styles/tokens.css`
- Create: `frontend/styles/base.css`
- Create: `frontend/styles/shell.css`
- Modify: `backend/services/pdf_zip.py`
- Modify: `tests/test_adset_reporting.py`

**Interfaces:**
- Produces:
  - `frontend/styles/tokens.css`: `@font-face` declarations for `"Be Vietnam Pro"` (`400`, `500`, `600`, `700`, `font-display: swap`, relative `url("../assets/fonts/BeVietnamPro-*.woff2") format("woff2")`) + Seline CSS Custom Properties (`--font-sans: "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`, `--color-stone-canvas: #fafaf9`, `--color-pure-white: #ffffff`, `--color-stone-border: #e8e6e5`, `--color-stone-muted: #d6d3d1`, `--color-ash-gray: #a8a29e`, `--color-warm-gray: #78716c`, `--color-ink-black: #0c0a09`, `--color-soot: #1c1917`, `--color-sky-wash: #c1e1f7`, `--color-cyan-signal: #3ba6f1`, `--color-cyan-edge: #3398e1`, `--color-signal-ok: #0f766e`, `--color-signal-warn: #b45309`, `--color-signal-err: #be123c`, `--pdf-green-primary: #1a9e52`, `--pdf-green-dark: #147a3e`, `--pdf-green-stripe: #e8f5ee`).
  - `backend/services/pdf_zip.py`: `load_bundled_print_css(repo_root: str) -> str` reads `frontend/styles/tokens.css` (rewriting `../assets/fonts/` to `Path(repo_root, "frontend/assets/fonts").resolve().as_uri() + "/"`) + `frontend/shared/report-a4/report-a4.css` (falling back to legacy `styles.css` only if `report-a4.css` does not exist yet).
  - `frontend/vendor/echarts.esm.min.js`: Standalone ES Module exporting `init`, `registerTheme`, `graphic`.

- [ ] **Step 1: Write failing asset & PDF font-URI bundling test in `tests/test_adset_reporting.py`**

Add `test_local_be_vietnam_pro_fonts_echarts_vendor_and_pdf_css_font_uri_rewriting` to `BackendModularRoutingAndSecurityTests`:

```python
    def test_local_be_vietnam_pro_fonts_echarts_vendor_and_pdf_css_font_uri_rewriting(self):
        from backend.services.pdf_zip import load_bundled_print_css
        font_dir = os.path.join(WORKTREE_ROOT, "frontend", "assets", "fonts")
        for fname in (
            "BeVietnamPro-Regular.woff2",
            "BeVietnamPro-Medium.woff2",
            "BeVietnamPro-SemiBold.woff2",
            "BeVietnamPro-Bold.woff2",
        ):
            fpath = os.path.join(font_dir, fname)
            self.assertTrue(os.path.isfile(fpath), fname)
            self.assertGreater(os.path.getsize(fpath), 8000, fname)
            with open(fpath, "rb") as fh:
                self.assertEqual(fh.read(4), b"wOF2", fname)

        echarts_path = os.path.join(WORKTREE_ROOT, "frontend", "vendor", "echarts.esm.min.js")
        self.assertTrue(os.path.isfile(echarts_path))
        self.assertGreater(os.path.getsize(echarts_path), 300_000)

        css_bundle = load_bundled_print_css(WORKTREE_ROOT)
        self.assertIn("Be Vietnam Pro", css_bundle)
        self.assertIn("file:///", css_bundle)
        self.assertNotIn("../assets/fonts/", css_bundle)
```

- [ ] **Step 2: Run Python tests to verify it fails**

Run: `python -m unittest discover -s tests -v`
Expected: FAIL because `BeVietnamPro-Regular.woff2` and `echarts.esm.min.js` do not exist yet.

- [ ] **Step 3: Download local `Be Vietnam Pro` `.woff2` weights + `echarts.esm.min.js`, write `tokens.css` / `base.css` / `shell.css`, and implement `load_bundled_print_css`**

Fetch full Vietnamese+Latin `.woff2` builds of `Be Vietnam Pro` (`400`, `500`, `600`, `700` from Google Fonts / fontsource static release) into `frontend/assets/fonts/` (verifying `wOF2` magic header) and Apache ECharts 5.5+ ESM (`echarts.esm.min.js` from jsDelivr/unpkg npm `echarts@5.5.1/dist/echarts.esm.min.js`) into `frontend/vendor/echarts.esm.min.js`. Write `frontend/styles/{tokens,base,shell}.css` using `"Be Vietnam Pro"` globally with `font-variant-numeric: tabular-nums` on `.num, td.text-right, .kpi-value, .batch-metrics-strip` and calm Seline styling. Update `backend/services/pdf_zip.py` to rewrite relative font URLs to absolute `file:///` URIs inside `load_bundled_print_css`.

- [ ] **Step 4: Run Python tests + quick Node ESM import check on `echarts.esm.min.js`**

Run: `python -m unittest discover -s tests -v; node -e "import('./frontend/vendor/echarts.esm.min.js').then(m => { const c = m.init(null, null, {renderer:'svg', ssr:true, width:200, height:100}); c.setOption({xAxis:{type:'category',data:['A']},yAxis:{type:'value'},series:[{type:'bar',data:[10]}]}); const svg = c.renderToSVGString(); c.dispose(); if (!svg.includes('<svg')) process.exit(1); console.log('ECharts SSR OK', svg.length); })"`
Expected: PASS (10/10 Python tests + `ECharts SSR OK`).

- [ ] **Step 5: Commit Task 2**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add frontend/assets/fonts frontend/vendor frontend/styles backend/services/pdf_zip.py tests/test_adset_reporting.py
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(assets,styles): bundle local Be Vietnam Pro woff2, local ECharts ESM and Seline design tokens"
```

---

### Task 3: Frontend Core (`router.js`, `store.js`, `api.js`, `format.js`) & Shared Domain (`icons.js`, `adgroups.js`)

**Files:**
- Create: `frontend/core/format.js`
- Create: `frontend/core/api.js`
- Create: `frontend/core/store.js`
- Create: `frontend/core/router.js`
- Create: `frontend/shared/icons.js`
- Create: `frontend/shared/adgroups.js`
- Create: `tests/test_charts_and_router.mjs`

**Interfaces:**
- Produces:
  - `frontend/core/format.js`: `escapeHtml(val) -> string`, `encodeJsAttrArg(val) -> string`, `fmtVN(num) -> string`, `fmtCurrency(num) -> string`, `fmtCompactVN(num) -> string`, `fmtPercent(num, digits = 1) -> string`, `calcDeltaPercent(curr, prev) -> number | null`, `getLocalIsoDate(d = new Date()) -> string`, `formatIsoToVNDate(iso) -> string`, `formatDateTimeRangeLabel(sDate, sTime, eDate, eTime) -> string`, `computePreviousWindow(startIso, endIso, mode = "prev_period") -> { cmpStart: string, cmpEnd: string, days: number }`, `buildFbDatePresets(todayIso?) -> Record<string, object>`.
  - `frontend/core/api.js`: `fetchAppState()`, `saveAppState(state)`, `resetAppState()`, `fetchDbStats()`, `syncAccountData(payload)`, `testAccountConnection(payload)`, `queryProjectWindow(payload)`, `exportBatchZip(payload)`.
  - `frontend/core/store.js`: `createStore(initialState?)` + singleton `store` with `{ getState(), setState(updater), subscribe(fn), getProjectById(id), getCurrentProject(), setCurrentProjectId(id), getDashboardFilter(), setDashboardFilter(patch), sliceProjectForWindow(project, startDate, endDate), persist(immediate = false) }`.
  - `frontend/core/router.js`: `matchRoutePattern(pattern: string, pathname: string) -> Record<string, string> | null`, `parseUrl(rawUrl: string) -> { pathname: string, query: Record<string, string> }`, `createRouter({ routes, outletEl, onRouteChange })` supporting `{ navigate(url, { replace = false } = {}), start(), getCurrentRoute() }`, loading each module's `cssUrl` once and invoking `prevModule.unmount?.()` before `nextModule.mount(outletEl, ctx)`.
  - `frontend/shared/icons.js`: `icon(name: string, size = 16, extraClass = "") -> string` returning `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" ...>` for all required icons (`dashboard`, `folder`, `users`, `file-text`, `package`, `clock`, `refresh`, `plus`, `search`, `check`, `alert`, `chevron-right`, `chevron-down`, `upload`, `download`, `help`, `printer`, `layers`, `sliders`, `trash`, `link`, `key`, `eye`, `sparkles`).
  - `frontend/shared/adgroups.js`: `isActiveCampaignRow(g) -> boolean`, `isBillingOrDeliveryIssueRow(g) -> boolean`, `getReportSelectedAdGroups(adGroups, onlyActive = true) -> Array`, `rollupAdGroupsByAdSet(adGroups) -> Array`, `computeTotalsFromAdGroups(adGroups) -> object`, `classifyOperationalItems(rolledAdSets) -> { highlights: Array, alerts: Array }`, `buildThreeTierPickerTree(adGroups, searchQuery = "") -> Array`, `buildPickerChecklistHtml(adGroups, opts) -> string`, `parseMetaAdsExportText(rawText) -> Array`, `generateAutoEvaluation(projectName, rows, totals) -> { ketQua, danhGia, toiUu }`.

- [ ] **Step 1: Write failing unit tests for router matching, window slicing, 3-tier rollup & operational highlights/alerts in `tests/test_charts_and_router.mjs`**

Create `tests/test_charts_and_router.mjs` testing:
1. `matchRoutePattern("/projects/:id", "/projects/proj_cat_tuong")` -> `{ id: "proj_cat_tuong" }`, `"/"` normalization to `"/dashboard"`, and query parsing `"/reports?projectId=p1"` -> `query.projectId === "p1"`.
2. `store.sliceProjectForWindow(project, "2026-12-14", "2026-12-14")` aggregates matching `dailyMetrics` without mutating `project.startDate` or `project.adGroups`.
3. `rollupAdGroupsByAdSet` + `classifyOperationalItems` on the 6-ad `LÁI XE CÁT TƯỜNG MINH` fixture yields `5` total Ad Sets, `3` active/spending Ad Sets totaling `1088350` spend and `18` messages, and surfaces billing-issue (`Lỗi thanh toán`) & high `CP/KQ` items in `alerts` without emojis.
4. `icon("dashboard")` returns clean `<svg` markup with `stroke-width="1.5"` and zero emoji codepoints.

- [ ] **Step 2: Run Node test runner to verify failure**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`

- [ ] **Step 3: Implement `frontend/core/{format,api,store,router}.js` and `frontend/shared/{icons,adgroups}.js`**

Port and clean up the domain logic from legacy `app.js` into pure ES Modules without global DOM coupling, replacing all emoji prefixes inside `buildPickerChecklistHtml` and status helpers with clean `icon(...)` SVGs and CSS indicator dots.

- [ ] **Step 4: Run Node tests to verify Task 3 passes**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: PASS

- [ ] **Step 5: Commit Task 3**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add frontend/core frontend/shared/icons.js frontend/shared/adgroups.js tests/test_charts_and_router.mjs
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(core,shared): add History API router, reactive store, SVG icons and 3-tier adgroup domain logic"
```

---

### Task 4: Unified ECharts SVG Engine (`frontend/shared/charts/`) — Dashboard (`A1`–`A4`), Project (`B1`–`B4`) & PDF SSR Charts

**Files:**
- Create: `frontend/shared/charts/seline-theme.js`
- Create: `frontend/shared/charts/index.js`
- Create: `frontend/shared/charts/dashboard-charts.js`
- Create: `frontend/shared/charts/project-charts.js`
- Modify: `tests/test_charts_and_router.mjs`

**Interfaces:**
- Consumes: `frontend/vendor/echarts.esm.min.js`, `frontend/core/format.js`, `frontend/shared/adgroups.js`.
- Produces:
  - `frontend/shared/charts/seline-theme.js`: `CHART_FONT_FAMILY = '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'`, `SELINE_PALETTE` (web & `modern` PDF: `#1c1917`, `#3ba6f1`, `#78716c`, `#0f766e`, `#b45309`, `#be123c`, `#d6d3d1`), `CLASSIC_PDF_PALETTE` (`#1c1917`, `#1a9e52`, `#147a3e`, `#52796f`, `#b45309`, `#d6d3d1`), `applyBaseChartTheme(option, paletteKey = "seline") -> object`.
  - `frontend/shared/charts/index.js`: `mountChart(containerEl, option, { onClick } = {}) -> { instance, update(newOpt), dispose() }`, `renderChartSvg(option, { width = 520, height = 220, palette = "modern" } = {}) -> string`.
  - `frontend/shared/charts/dashboard-charts.js`:
    - `computeProjectDailyBudget(project, accounts, allProjects) -> { budget: number, source: "configured" | "account_limit" | "none" }` (ABO active daily + deduplicated CBO active daily by `campaignId`; falls back to `account.dailyLimit` only when `budget === 0` and no other project shares `project.accountId`).
    - `buildDashboardSpendShareOption(projects, { onlyActive = true } = {}) -> { option, meta }` (`A1`: Top 6 + `"Dự án khác"`, zero-spend safe).
    - `buildDashboardProjectComboOption(projects, { metric = "messages", limit = 10, onlyActive = true } = {}) -> { option, meta }` (`A2`: Spend bars + Messages or `CP/KQ` line).
    - `buildDashboardDailyTrendOption(projects, { startDate, endDate } = {}) -> { option, mode: "daily" | "single_day" }` (`A3`: multi-day dual-axis trend, automatic horizontal project comparison when `<= 1` active date).
    - `buildDashboardHealthAndPacingData(projects, accounts) -> { healthCounts, healthOption, pacingRows }` (`A4`: 4-state Ad Set health bar + deduplicated budget pacing rows).
  - `frontend/shared/charts/project-charts.js`:
    - `buildProjectDailyComboOption(project, { metric = "messages", onlyActive = true } = {}) -> { option, mode: "daily" | "single_day_compare" }` (`B1`: multi-day Spend + Messages/`CP-KQ`/`CPC`, automatic Current-vs-Compare grouped bar fallback when `<= 1` date).
    - `buildProjectContributionOption(adGroups, { level = "adset", onlyActive = true, limit = 8 } = {}) -> { option, rows }` (`B2`: `% Spend` vs `% Messages` horizontal grouped bars).
    - `buildProjectFunnelAndFrequency(totals) -> { option, frequency: number, fatigueLevel: "fresh" | "watch" | "high" | "empty", fatigueLabel: string }` (`B3`: 4-stage funnel `Impressions -> Reach -> Engagement -> Messages`, thresholds `<= 2.2` fresh, `<= 3.2` watch, `> 3.2` high).
    - `buildProjectPeriodDeltaOption(adGroups, { onlyActive = true } = {}) -> { option, hasComparison: boolean, items: Array }` (`B4`: `%` delta across `Tin nhắn`, `CP/KQ`, `Tiếp cận`, `Tương tác`, `Hiển thị`, `Chi phí` with inverted polarity on `CP/KQ` where negative `%` = positive improvement `#0f766e` and positive `%` = cost warning `#be123c`).
    - `buildPdfProjectChartsHtml(prep, { pdfTheme = "modern" } = {}) -> string` (renders 2 synchronous inline `<svg>` charts via `renderChartSvg`: left = Daily Trend or 4-stage Funnel when `<= 1` date; right = Selected items `% Spend vs % Messages` contribution).

- [ ] **Step 1: Write failing tests for `A1`–`A4`, `B1`–`B4`, edge cases & SSR SVG output in `tests/test_charts_and_router.mjs`**

Add tests covering:
1. `A1` Top 6 + `"Dự án khác"` grouping and `0đ` total spend graceful state.
2. `A4` `computeProjectDailyBudget`: 3 Ad Sets sharing CBO campaign `c_1` (`budget: 325581`) count `325581` once (not `976743`), plus shared `accountId` across 2 projects does not claim `account.dailyLimit`.
3. `B1` & `A3` single-day fallback (`14/12/2026` with 1 `isoDate`) returns `mode === "single_day_compare"` / `"single_day"` with finite series data (no `NaN`/`Infinity`).
4. `B3` Frequency thresholds (`1.8` -> `"fresh"`, `2.7` -> `"watch"`, `3.6` -> `"high"`, `reach = 0` -> `"empty"` with `frequency === 0`).
5. `B4` Inverted cost polarity on `CP/KQ`: `CP/KQ` dropping from `80,000đ` to `50,000đ` (`-37.5%`) has `sentiment: "positive"`, while `messages = 0` & `prevMessages = 0` never produces `NaN` or false `-100%`.
6. `buildPdfProjectChartsHtml` produces 2 `<svg` blocks using `"Be Vietnam Pro"`, `#1a9e52` when `pdfTheme: "classic"`, and `#3ba6f1` when `pdfTheme: "modern"`.

- [ ] **Step 2: Run Node test suite to verify failure**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `frontend/shared/charts/...`

- [ ] **Step 3: Implement `seline-theme.js`, `index.js`, `dashboard-charts.js`, and `project-charts.js`**

Implement all option builders and SSR SVG rendering cleanly with `Be Vietnam Pro` typography, Vietnamese currency tooltips, and explicit zero-denominator guards.

- [ ] **Step 4: Run Node test suite to verify all chart tests pass**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: PASS

- [ ] **Step 5: Commit Task 4**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add frontend/shared/charts tests/test_charts_and_router.mjs
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(charts): implement local ECharts SVG engine for dashboard A1-A4, project B1-B4 and PDF SSR"
```

---

### Task 5: Dual-Theme Printable A4 Report Module (`frontend/shared/report-a4/`), `render_sheets.mjs` & `tests/test_frontend_adsets.mjs` Migration

**Files:**
- Create: `frontend/shared/report-a4/index.js`
- Create: `frontend/shared/report-a4/report-a4.css`
- Modify: `render_sheets.mjs`
- Modify: `tests/test_frontend_adsets.mjs`

**Interfaces:**
- Consumes: `frontend/core/format.js`, `frontend/shared/adgroups.js`, `frontend/shared/charts/project-charts.js`.
- Produces:
  - `frontend/shared/report-a4/index.js`: `prepareReportRowsAndDaily(reportData, opts = {}) -> { rows, dailyRows, totals, selectedRaw }`, `buildReportA4SheetHtml(reportData, opts = {}) -> string` accepting `{ reportRowLevel = "adset", onlyActiveAds = true, showExtendedCols = false, showCharts = true, pdfTheme = "classic", showPage2 = true, showPage3 = true }`. Wraps sheet content in `<div class="pdf-theme-${pdfTheme}">...</div>` and inserts `<section class="pdf-charts-section">...</section>` (when `showCharts !== false`) with `break-inside: avoid; page-break-inside: avoid`.
  - `render_sheets.mjs`: Direct ES Module `import { prepareReportRowsAndDaily, buildReportA4SheetHtml } from "./frontend/shared/report-a4/index.js"`, maintaining identical `stdin -> stdout` JSON contract.

- [ ] **Step 1: Upgrade `tests/test_frontend_adsets.mjs` to import ES Modules directly and add dual-theme + `showCharts` assertions**

Replace `vm.runInNewContext` in `tests/test_frontend_adsets.mjs` with direct ES Module imports from `../frontend/shared/adgroups.js` and `../frontend/shared/report-a4/index.js`, keeping all 5 existing 3-tier business tests intact and adding a 6th test verifying:
- `pdfTheme: "classic"` renders `pdf-theme-classic` + `#1a9e52` chart strokes;
- `pdfTheme: "modern"` renders `pdf-theme-modern` + `#3ba6f1` chart strokes;
- `showCharts: false` omits `.pdf-charts-section` and `<svg` chart blocks cleanly.

- [ ] **Step 2: Run `node --test tests/test_frontend_adsets.mjs` to verify failure**

Run: `node --test tests/test_frontend_adsets.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `frontend/shared/report-a4/index.js`

- [ ] **Step 3: Implement `frontend/shared/report-a4/{index.js,report-a4.css}` and update `render_sheets.mjs`**

Port `prepareReportRowsAndDaily` and `buildReportA4SheetHtml` cleanly into `frontend/shared/report-a4/index.js`, style both `.pdf-theme-classic` (green `#1a9e52` boxes & table headers, `#e8f5ee` zebra rows, `Be Vietnam Pro`) and `.pdf-theme-modern` (Seline hairline `#e8e6e5` white KPI cards, stone `#fafaf9` table header, `#1c1917`/`#3ba6f1` accents, `Be Vietnam Pro`, `tabular-nums`) in `report-a4.css`, and simplify `render_sheets.mjs` to native ESM imports.

- [ ] **Step 4: Run both Node test suites and Python tests (including `seed_test_data` integration test)**

Run: `node --test tests/test_frontend_adsets.mjs tests/test_charts_and_router.mjs; python -m unittest discover -s tests -v`
Expected: PASS across all Node and Python tests!

- [ ] **Step 5: Commit Task 5**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add frontend/shared/report-a4 render_sheets.mjs tests/test_frontend_adsets.mjs
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(report-a4): extract pure ESM A4 builder with classic/modern themes and inline SVG charts"
```

---

### Task 6: Seline App Shell (`index.html`, `main.js`, `modals.js`) & Route Modules `/dashboard`, `/projects/:id`, `/accounts`

**Files:**
- Modify: `index.html`
- Create: `frontend/main.js`
- Create: `frontend/core/modals.js`
- Create: `frontend/modules/dashboard/index.js`
- Create: `frontend/modules/dashboard/view.js`
- Create: `frontend/modules/dashboard/style.css`
- Create: `frontend/modules/project-detail/index.js`
- Create: `frontend/modules/project-detail/view.js`
- Create: `frontend/modules/project-detail/style.css`
- Create: `frontend/modules/accounts/index.js`
- Create: `frontend/modules/accounts/view.js`
- Create: `frontend/modules/accounts/style.css`

**Interfaces:**
- Consumes: `frontend/core/{router,store,api,format}.js`, `frontend/shared/{icons,adgroups}.js`, `frontend/shared/charts/{index,dashboard-charts,project-charts}.js`.
- Produces:
  - Every route module exports `default { id: string, cssUrl: string, mount(outletEl, ctx), unmount() }` and disposes all mounted ECharts instances inside `unmount()`.
  - `index.html`: Minimal Seline shell loading `/frontend/styles/tokens.css`, `/frontend/styles/base.css`, `/frontend/styles/shell.css`, `/frontend/shared/report-a4/report-a4.css` and `<script type="module" src="/frontend/main.js"></script>`. Zero Google Fonts `<link>`, zero marketing hero, zero mascot, zero fake `MT/AD` avatars, zero emojis. Top Nav contains 5 route links (`/dashboard`, `/accounts`, `/reports`, `/batch`, `/history`), quick project jump `<select>` (`-> /projects/:id`), `+ Tạo mới` menu/buttons, and `? Hướng dẫn`. Contextual Period Filter & Sync Bar displays **only** on `/dashboard` and `/projects/:id`, with a single `#3ba6f1` Primary CTA (`Cập nhật số liệu`).

- [ ] **Step 1: Add DOM/HTML contract tests for anti-slop App Shell & module exports in `tests/test_charts_and_router.mjs`**

Add tests verifying:
1. `index.html` contains `<script type="module" src="/frontend/main.js">`, has zero `fonts.googleapis.com` links, zero `.hero-section` / `.mascot-sticker` / `.stock-ticker-strip`, and zero emoji characters (`/\p{Extended_Pictographic}/u`).
2. `dashboard`, `project-detail`, and `accounts` module `view.js` builders render clean Seline markup with zero emojis and `tabular-nums` classes.

- [ ] **Step 2: Run Node tests to verify failure**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: FAIL because `index.html` still has legacy markup and modules do not exist yet.

- [ ] **Step 3: Implement `index.html`, `frontend/main.js`, `frontend/core/modals.js`, and `frontend/modules/{dashboard,project-detail,accounts}/`**

Build:
- `modals.js`: Shared `<dialog>` workflows (Add Account with Cookie/Token tabs, Renew Cookie/EAAG Token, Add Project with mandatory linked account, Re-link Account, Quick Report Date/Time Picker navigating to `/reports?projectId=...`, Create Batch Modal navigating to `/batch?batchId=...`, Add Manual AdGroup/Daily row, Login Guide).
- `modules/dashboard/`: Empty onboarding state when `projects.length === 0`; otherwise 6 system KPI cards, 2x2 interactive SVG charts (`A1`–`A4`, clicking project slices/bars navigates to `/projects/:id`), All-Projects Comparison Table, and calm Seline `Điểm sáng & Cảnh báo Vận hành` 2-column cards.
- `modules/project-detail/`: Breadcrumb `Tổng quan / [Tên dự án]`, project quick-switcher, `Xuất báo cáo PDF` button (`/reports?projectId=:id`), 6 project KPI cards with comparison period deltas, 2x2 interactive SVG charts (`B1`–`B4` with metric/level pill toggles), customizable Ad Set/Ad metrics table, CSV/TSV/JSON import, manual row entry, and Campaign Rollup card. Redirects gracefully to `/dashboard` with toast if `:id` is unknown.
- `modules/accounts/`: Account pool cards (live connection probe, Cookie/EAAG renewal, safe delete if unlinked), Project <-> Account mapping table (quick jump to `/projects/:id` or `/reports?projectId=:id`), and collapsible 3-step Cookie/EAAG guide.

- [ ] **Step 4: Run Node tests to verify shell & first 3 modules pass**

Run: `node --test tests/test_charts_and_router.mjs tests/test_frontend_adsets.mjs`
Expected: PASS

- [ ] **Step 5: Commit Task 6**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add index.html frontend/main.js frontend/core/modals.js frontend/modules/dashboard frontend/modules/project-detail frontend/modules/accounts tests/test_charts_and_router.mjs
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(ui,modules): build Seline App Shell and /dashboard, /projects/:id, /accounts route modules"
```

---

### Task 7: Route Modules `/reports`, `/batch`, `/history`, Legacy Monolith Cleanup, Multi-Day Seed Data & End-to-End Verification

**Files:**
- Create: `frontend/modules/report-studio/index.js`
- Create: `frontend/modules/report-studio/view.js`
- Create: `frontend/modules/report-studio/style.css`
- Create: `frontend/modules/batch-reports/index.js`
- Create: `frontend/modules/batch-reports/view.js`
- Create: `frontend/modules/batch-reports/style.css`
- Create: `frontend/modules/history/index.js`
- Create: `frontend/modules/history/view.js`
- Create: `frontend/modules/history/style.css`
- Delete: `app.js`
- Delete: `styles.css`
- Modify: `seed_test_data.py`
- Modify: `README.md`
- Modify: `tests/test_charts_and_router.mjs`

**Interfaces:**
- Consumes: `frontend/core/{router,store,api,format,modals}.js`, `frontend/shared/{icons,adgroups}.js`, `frontend/shared/report-a4/index.js`.
- Produces:
  - `modules/report-studio/` (`/reports?projectId=...`): Left Admin editor sidebar with project selector, report title/VAT/date-time controls, **Giao diện PDF (`Bản mới — Seline Hiện đại` | `Bản cũ — Xanh lá truyền thống`)**, **Bao gồm khối Biểu đồ phân tích** toggle, row-level (`Theo Nhóm quảng cáo` | `Theo từng Quảng cáo lẻ`), `Chỉ hiện quảng cáo đang hoạt động`, extended cols, Page 2/3 toggles, 3-tier collapsible picker (`Theo cây Nhóm QC ▸ QC con` | `Chọn trực tiếp Quảng cáo`), auto-evaluation generator, and Right live A4 preview + Approve & `window.print()` dialog saving immutable record to `printedReports`.
  - `modules/batch-reports/` (`/batch?batchId=...`): Batch job selector pills, 4-stage workflow stepper (`Nháp -> Chờ duyệt -> Duyệt OK -> Xuất file ZIP`), batch-level `pdfTheme` (`modern` | `classic`), `showCharts`, `reportRowLevel`, `onlyActiveAds`, `showExtendedCols`, `showPage2`, `showPage3` controls, per-project collapsible 3-tier picker, inline Admin commentary, A4 preview modal, and `POST /api/export-batch-zip` download.
  - `modules/history/` (`/history`): 3 clean operational tabs (`1. Báo cáo PDF đã xuất` with preview/re-print, `2. Bản chụp dữ liệu quét` with restore, `3. Nhật ký đồng bộ`) + compact bottom status bar (`Lưu trữ cục bộ SQLite · Dung lượng X MB` + `Làm mới` / `Xóa dữ liệu`), zero raw SQL PK/FK table dump.

- [ ] **Step 1: Add failing tests for `/reports`, `/batch`, `/history` module views, zero-emoji scan across `frontend/`, and deletion of root `app.js` / `styles.css` in `tests/test_charts_and_router.mjs`**

Add tests asserting:
1. All 6 route modules export `{ id, cssUrl, mount, unmount }`.
2. Zero files under `frontend/` (excluding `vendor/`) or `index.html` contain structural emoji characters (`/\p{Extended_Pictographic}/u`) or raw `sqlite-schema-inspector` PK/FK markup.
3. Root monolithic `app.js` and `styles.css` no longer exist.

- [ ] **Step 2: Run Node tests to verify failure**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: FAIL because `report-studio`, `batch-reports`, `history` modules do not exist yet and `app.js` / `styles.css` still exist.

- [ ] **Step 3: Implement `report-studio`, `batch-reports`, `history` modules, remove root `app.js` & `styles.css`, and enrich `seed_test_data.py` + `README.md`**

Implement the 3 remaining modules cleanly, delete root `app.js` and `styles.css` (`git rm app.js styles.css`), enrich `seed_test_data.py` with multi-day & comparison-period metrics across multiple demo projects (keeping `--db-path` safety so user's real `ads_monitor.db` is never overwritten unless explicitly run against a target DB), and update `README.md` with the new modular directory architecture & features.

- [ ] **Step 4: Run complete automated verification (Node ESM tests + Python unit/integration tests + live HTTP route smoke check preserving user's `ads_monitor.db`)**

Run:
```powershell
node --test tests/test_frontend_adsets.mjs tests/test_charts_and_router.mjs
python -m unittest discover -s tests -v
```
Expected: 100% PASS across all Node and Python tests, including headless ZIP PDF generation and SPA route resolution, with `ads_monitor.db` untouched.

- [ ] **Step 5: Commit Task 7**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add -A
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" status -sb
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(modules): complete /reports, /batch, /history modules and remove legacy monolith"
```
