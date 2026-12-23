# Tailwind v4 Professional SaaS Dashboard UI Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform `Tool Check Ads WIFIM` into a refined, uncluttered B2B SaaS analytics dashboard on local Tailwind v4 + `Be Vietnam Pro` — replacing the multi-row top header & 8-input filter bar with a Fixed Left Sidebar (`232px`) + Slim `52px` Contextual Topbar + Date Popover, adopting asymmetric 12-column Bento charts with zero label overlap, progressive-disclosure column/row controls, strict 85-10-5 color hierarchy, a 6-step type scale, and pruning icon usage from 104 calls down to `<= 22` functional icons.

**Architecture:** `index.html`, `frontend/main.js`, and `frontend/styles/{shell,base}.css` establish the new Left Sidebar + Slim `52px` Topbar App Shell with an interactive Date-Range Popover while keeping all existing form/input IDs intact so state hydration, routing, and modals remain backward-compatible. Chart builders in `frontend/shared/charts/*` and domain helpers in `frontend/shared/adgroups.js` fix legend/axis overlaps and alert deduplication, while all 6 route modules (`dashboard`, `project-detail`, `accounts`, `report-studio`, `batch-reports`, `history`) are refactored onto clean Tailwind v4 layouts without touching `frontend/shared/report-a4/*` print templates or Python `backend/*`.

**Tech Stack:** Local Tailwind CSS v4 Browser Runtime (`frontend/vendor/tailwindcss-browser.js`), Local `Be Vietnam Pro` `.woff2` (`400`, `500`, `600`, `700`), Native ES6 Modules, Vendored Apache ECharts 5.5.1 SVG Renderer, Python 3.9+ stdlib (`server.py`).

**Spec:** `docs/superpowers/specs/2026-12-23-tailwind-dashboard-ui-redesign-spec.md`

## Global Constraints

- Zero external CDN links or npm/build steps; must run offline via `python server.py` using local `/frontend/vendor/tailwindcss-browser.js`, `/frontend/vendor/echarts.esm.min.js`, and `/frontend/assets/fonts/BeVietnamPro-*.woff2`.
- Strictly preserve `ads_monitor.db` (never modify or delete), 100% Read-Only Meta Ads (`GET` only), and keep printable A4 PDF templates (`frontend/shared/report-a4/*`) and all 10 Python backend tests unbroken.
- Strict 6-step typography scale on Web UI: `24px` (KPI value `font-semibold tabular-nums`), `18px` (Page title `font-semibold`), `14px` (Card/Modal title `font-semibold`), `13px` (Sidebar, buttons, inputs, table `<td>`), `12px` (Sentence-case table `<th>` & secondary labels — never `UPPERCASE` table headers), `11px` (micro badges, delta pills, chart axis ticks). Remove uppercase eyebrow captions stacked above page/card titles and remove `A1.`–`A4.` / `B1.`–`B4.` chart title prefixes.
- Strict 85-10-5 color rule: zero `.btn-outline-cyan` classes anywhere in `index.html` or `frontend/modules/*/view.js` (all secondary buttons use crisp white `border-stone-200` neutral styling); maximum 1 `#3ba6f1` `.btn-primary` CTA visible per viewport.
- Strict Icon Restraint: total `icon(` calls + `data-icon` attributes across `index.html` and all 6 `frontend/modules/*/view.js` files combined must be `<= 22` (keep icons ONLY on the 5 sidebar nav items, icon-only controls like search/chevron/close/date-trigger, primary sync/export CTA, and single empty-state anchor; zero icons on secondary text buttons, card headings, filter pills, status badges, delta pills, or table project names).

## Review Focus

- Print layout isolation with the new Fixed Left Sidebar: `@media print` in `frontend/styles/shell.css` must hide `#app-sidebar`, `#app-topbar`, and `#date-filter-popover` (`display: none !important`) and reset `.app-shell` / `.app-main` / `#app-outlet` to `display: block; width: 100%; margin: 0; padding: 0` so `window.print()` on `/reports` never leaves a `232px` blank left gutter on A4 PDFs. (Tested in Task 1)
- Date Popover state & keyboard/outside-click dismissal: Moving `#fb-date-preset` and custom date/time inputs inside `#date-filter-popover` must keep their exact DOM IDs so `main.js` sync & preset handlers continue updating `#date-popover-summary` (`active-date-range-label`) live, and clicking outside or pressing `Escape` closes the popover without losing input values. (Tested in Task 1)
- ECharts legend/axis collision & left-label clipping: `A2` and `B1` must left-align `legend` (`left: 0, top: 0`, `grid.top: 42`) so the legend never overlaps the right `yAxis.name`; `A3` in `single_day` dual-xAxis mode must set `grid.top: 54` so top `xAxis` (`0 tn .. 18 tn`) never collides with `legend`; `B2` and `A3` (`single_day`) must use `grid: { containLabel: true }` so Vietnamese Ad Set names are never cut off on the left. (Tested in Task 2)
- Progressive-disclosure Column Dropdown & stacked cells on `/projects/:id`: Default `DEFAULT_VISIBLE_COLS` enables the 7 core metric columns (`budget`, `spend`, `messages`, `cpr`, `reach`, `ctr`, `cpc`) while stacking `campaignName` beneath the Ad Set name in column 1; toggling any of the 14 columns inside the `Cột hiển thị` dropdown keeps `<thead>`, `<tbody>`, and `<tfoot>` column counts matched 100%. (Tested in Task 4)
- Batch accordion & Report Studio 2-pane workbench usability: In `/batch`, items with `status === "approved"` collapse into a single summary row by default until clicked (`Mở sửa`), preventing 30+ textareas from flooding the viewport, while clicking `Xem trước A4` or `Xuất file ZIP` still includes all approved items cleanly. (Tested in Task 5)

---

### Task 1: Tailwind App Shell Overhaul — Fixed Left Sidebar (`232px`), Slim `52px` Topbar, Date Popover & 6-Step Base Typography

**Files:**
- Modify: `index.html`
- Modify: `frontend/main.js`
- Modify: `frontend/styles/shell.css`
- Modify: `frontend/styles/base.css`
- Modify: `tests/test_charts_and_router.mjs`

**Interfaces:**
- Preserves DOM IDs consumed by `main.js` & `modals.js`: `#global-project-select`, `#top-accounts-count-label`, `#nav-batch-pending-pill`, `#btn-nav-add-account`, `#btn-nav-add-project`, `#btn-nav-help`, `#global-filter-bar`, `#btn-date-popover`, `#date-filter-popover`, `#topbar-breadcrumb`, `#fb-date-preset`, `#fb-start-date`, `#fb-start-time`, `#fb-end-date`, `#fb-end-time`, `#fb-compare-preset`, `#fb-cmp-start-date`, `#fb-cmp-end-date`, `#active-date-range-label`, `#last-sync-label`, `#btn-manual-sync`, `#app-outlet`, `#footer-db-meta`, `#sidebar-projects-list`, and all 10 `<dialog>` modals.

- [ ] **Step 1: Write failing App Shell structure, print-isolation & typography/color rules tests in `tests/test_charts_and_router.mjs`**

Add test `"Tailwind UI Overhaul Task 1: index.html implements Fixed Left Sidebar, Slim 52px Topbar, Date Popover, and print isolation"`:
- Asserts `index.html` contains `id="app-sidebar"`, `id="app-topbar"`, `id="btn-date-popover"`, `id="date-filter-popover"`, `id="sidebar-projects-list"`, and `id="topbar-breadcrumb"`.
- Asserts `index.html` has zero `.top-nav` horizontal header markup and zero `.btn-outline-cyan` occurrences.
- Asserts `frontend/styles/shell.css` hides `#app-sidebar` and `#app-topbar` inside `@media print`.
- Asserts `frontend/styles/base.css` sets `.seline-table th` to `font-size: 12px` without `text-transform: uppercase`.

- [ ] **Step 2: Run Node test runner to verify failure**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: FAIL (`id="app-sidebar"` not found in `index.html`)

- [ ] **Step 3: Refactor `index.html`, `frontend/main.js`, `frontend/styles/shell.css`, and `frontend/styles/base.css`**

Implement:
- `index.html`: Two-column Tailwind flex shell (`<div class="app-shell flex min-h-screen bg-stone-canvas text-[13px] text-ink-black">`):
  - `<aside id="app-sidebar" class="app-sidebar no-print w-[232px] shrink-0 border-r border-stone-border bg-stone-canvas flex flex-col justify-between">`: Brand header + `#global-project-select` workspace switcher + 2 grouped nav sections (`Giám sát`: `/dashboard`, `/accounts`; `Báo cáo`: `/reports`, `/batch`, `/history` — the ONLY 5 nav `data-icon` elements) + `#sidebar-projects-list` pinned projects + bottom utility footer (`#top-accounts-count-label`, `#footer-db-meta`, text buttons `#btn-nav-add-project`, `#btn-nav-add-account`, `#btn-nav-help` with zero icons).
  - `<div class="app-main flex-1 min-w-0 flex flex-col bg-stone-canvas">`:
    - `<header id="app-topbar" class="app-topbar no-print sticky top-0 z-30 h-[52px] bg-pure-white/95 backdrop-blur border-b border-stone-border px-6 flex items-center justify-between gap-4">`: left `#topbar-breadcrumb`; right `#global-filter-bar` (shown only on `/dashboard` & `/projects/:id`) containing `#last-sync-label` subtle meta, `#btn-date-popover` (`14px` `calendar` icon + `#active-date-range-label` + `12px` chevron) toggling floating `#date-filter-popover` panel (housing `#fb-date-preset`, date/time inputs, compare inputs, and a `"Đóng"` button), and `#btn-manual-sync` (`.btn-primary` with `14px` `refresh` icon).
    - `<main id="app-outlet" class="app-outlet flex-1 w-full max-w-[1440px] mx-auto px-6 py-5"></main>`.
  - Clean modal footers in `index.html` to replace `.btn-outline-cyan` with `.btn-primary` (for the modal's single submit CTA) or `.btn-ghost` (for secondary actions), using `✕` icon-only close buttons (`data-icon="x"` or plain `Đóng` text button without extra icons).
- `frontend/main.js`: Populate `#sidebar-projects-list` (active project highlighted), update `#topbar-breadcrumb` per route (`Tổng quan hệ thống`, `Dự án / <Tên dự án>`, `Tài khoản & Dự án`, `Xuất báo cáo PDF`, `Báo cáo hàng loạt`, `Lịch sử & Bản lưu`), and wire `#btn-date-popover` toggle + outside-click + `Escape` close + mobile sidebar drawer toggle `#btn-mobile-sidebar`.
- `frontend/styles/{shell,base}.css`: Enforce the 6-step type scale (`24px`, `18px`, `14px`, `13px`, `12px`, `11px`), sentence-case `12px` `.seline-table th`, neutral secondary buttons, and `@media print` full-width reset hiding `#app-sidebar` and `#app-topbar`.

- [ ] **Step 4: Run Node and Python tests to verify Task 1 passes**

Run: `node --test tests/test_charts_and_router.mjs tests/test_frontend_adsets.mjs; python -m unittest discover -s tests -v`
Expected: PASS

- [ ] **Step 5: Commit Task 1**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add index.html frontend/main.js frontend/styles/shell.css frontend/styles/base.css tests/test_charts_and_router.mjs
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(shell): replace multi-row header with Fixed Left Sidebar, 52px Topbar & Date Popover"
```

---

### Task 2: ECharts Overlap/Clipping Fixes, Alert Deduplication & Tree-Picker Icon Pruning

**Files:**
- Modify: `frontend/shared/charts/seline-theme.js`
- Modify: `frontend/shared/charts/dashboard-charts.js`
- Modify: `frontend/shared/charts/project-charts.js`
- Modify: `frontend/shared/adgroups.js`
- Modify: `tests/test_charts_and_router.mjs`

**Interfaces:**
- Preserves all exported function names and return shapes in `frontend/shared/charts/*` and `frontend/shared/adgroups.js`.

- [ ] **Step 1: Write failing tests for chart non-overlapping geometry, `containLabel: true`, deduplicated billing-issue alert text, and icon-lean tree picker in `tests/test_charts_and_router.mjs`**

Add test `"Tailwind UI Overhaul Task 2: charts avoid legend/yAxis overlap and left label clipping, and operational alerts deduplicate zero-spend billing labels"`:
- Asserts `buildDashboardProjectComboOption` (`A2`) and `buildProjectDailyComboOption` (`B1` multi-day) place `legend.left === 0` and `grid.top >= 42` so legend never collides with right `yAxis`.
- Asserts `buildDashboardDailyTrendOption` (`A3` in `single_day` mode) sets `grid.top >= 52` and `grid.containLabel === true`, and `buildProjectContributionOption` (`B2`) sets `grid.containLabel === true`.
- Asserts `classifyOperationalItems` on a `0đ` row with `delivery: "Lỗi thanh toán / Phân phối"` produces a single concise reason without repeating `"Lỗi thanh toán / Phân phối"` twice.
- Asserts `buildPickerChecklistHtml` renders zero decorative `folder` or `file-text` icons (only functional expand chevrons).

- [ ] **Step 2: Run Node tests to verify failure**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: FAIL

- [ ] **Step 3: Update `seline-theme.js`, `dashboard-charts.js`, `project-charts.js`, and `adgroups.js`**

- In `seline-theme.js`: standardize axis label font size to `11` (`11px` micro tier), legend text `12`, tooltip `12.5`.
- In `dashboard-charts.js` & `project-charts.js`:
  - `A2` & `B1` (daily): set `legend: { top: 0, left: 0 }`, `grid: { top: 44, right: 54, bottom: 28, left: 54 }`.
  - `A3` (`single_day`): set `legend: { top: 0, left: 0 }`, `grid: { top: 54, right: 24, bottom: 26, left: 12, containLabel: true }`, increase label truncation to `26` chars.
  - `B2` & `B4`: set `grid: { ..., left: 12, containLabel: true }` and increase `truncateLabel` to `26` chars so Vietnamese Ad Set names render legibly without left-edge clipping.
- In `adgroups.js`:
  - In `classifyOperationalItems`: when `hasIssue && spend === 0`, push single reason `${ag.delivery || "Lỗi thanh toán / Phân phối"} · 0đ chi tiêu` instead of two separate duplicating fragments.
  - In `buildPickerChecklistHtml`: remove decorative `folder` / `file-text` SVGs from tree headers and ad rows, keeping only `chevron-down` / `chevron-right` on expand buttons.

- [ ] **Step 4: Run Node test suites to verify Task 2 passes**

Run: `node --test tests/test_charts_and_router.mjs tests/test_frontend_adsets.mjs`
Expected: PASS

- [ ] **Step 5: Commit Task 2**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add frontend/shared/charts frontend/shared/adgroups.js tests/test_charts_and_router.mjs
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "fix(charts,adgroups): eliminate ECharts legend/label collisions, deduplicate alerts & prune tree icons"
```

---

### Task 3: `/dashboard` Tailwind Redesign — 4 Core KPIs, Asymmetric `8/4` + `7/5` Bento Charts, Priority Project Table & Top-5 Collapsible Alerts

**Files:**
- Modify: `frontend/modules/dashboard/view.js`
- Modify: `frontend/modules/dashboard/index.js`
- Modify: `frontend/modules/dashboard/style.css`
- Modify: `tests/test_charts_and_router.mjs`

**Interfaces:**
- Preserves module contract `{ id: "dashboard", cssUrl: "/frontend/modules/dashboard/style.css", mount, unmount }`, exports `computeDashboardModel`, `renderDashboardEmptyView`, `renderDashboardView`, and chart container IDs `#dash-chart-a1`, `#dash-chart-a2`, `#dash-chart-a3`, `#dash-chart-a4-health`.

- [ ] **Step 1: Write failing `/dashboard` layout, typography & icon-budget tests in `tests/test_charts_and_router.mjs`**

Add test `"Tailwind UI Overhaul Task 3: /dashboard renders 4 calm KPI cards, 12-col asymmetric Bento grid, priority table, Top-5 collapsible alerts, and <= 1 icon"`:
- Renders `renderDashboardView(model, filter, uiState)` on a fixture with 12 alerts:
  - Asserts `4` `.kpi-card` elements when `gmv === 0` (and `5` when `gmv > 0`), with zero `.kpi-footer` 2-column wrapping blocks.
  - Asserts 12-column Bento classes (`xl:col-span-8`, `xl:col-span-4`, `xl:col-span-7`, `xl:col-span-5`) and zero `"A1."` / `"A2."` / `"A3."` / `"A4."` prefixes or `.caption-text` uppercase eyebrow headings.
  - Asserts `Bảng So sánh Dự án` appears **before** `Cảnh báo Vận hành` in DOM order, and only 5 alert rows render initially with a `[data-dash-action="toggle-alerts-limit"]` button (`Xem tất cả 12 cảnh báo`), expanding to 12 when `uiState.showAllAlerts = true`.
  - Asserts zero `.btn-outline-cyan` and at most `1` `<svg` icon across the entire populated `/dashboard` HTML.

- [ ] **Step 2: Run Node tests to verify failure**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: FAIL

- [ ] **Step 3: Refactor `frontend/modules/dashboard/{view.js,index.js,style.css}` onto Tailwind v4 Bento layout**

- Top toolbar row: compact segmented scope pills (`Chỉ nhóm đang hoạt động` / `Tất cả nhóm QC`) on the left + subtle period meta & two crisp white neutral buttons (`Chọn dự án báo cáo`, `Báo cáo hàng loạt`, zero icons) on the right.
- 4 Core KPI cards (`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4`, or `xl:grid-cols-5` when `systemTotals.gmv > 0`): `Chi phí hệ thống`, `Tin nhắn`, `CP/KQ trung bình`, `Tiếp cận & CTR` — each card strictly 3 clean lines (`12px` label → `24px SemiBold tabular-nums` → single `12px` muted subline).
- 12-col Asymmetric Bento Charts (`grid grid-cols-1 xl:grid-cols-12 gap-4`):
  - `Tương quan Chi phí & Tin nhắn theo Dự án` (`xl:col-span-8`, `#dash-chart-a2`) + `Tỷ trọng Chi phí theo Dự án` (`xl:col-span-4`, `#dash-chart-a1`).
  - `Xu hướng Chi tiêu & Tin nhắn Toàn hệ thống` (`xl:col-span-7`, `#dash-chart-a3`) + `Sức khỏe Nhóm QC & Ngân sách Ngày` (`xl:col-span-5`, `#dash-chart-a4-health` + compact pacing list).
- `Bảng So sánh Dự án` card directly below charts (clean stacked project/account cell, `13px` `tabular-nums`, neutral text buttons `Chi tiết` and `Xuất PDF` with zero icons).
- `Điểm sáng Vận hành` & `Cảnh báo Vận hành` (`grid grid-cols-1 lg:grid-cols-2 gap-4`): show Top 5 rows by default + `data-dash-action="toggle-highlights-limit"` / `data-dash-action="toggle-alerts-limit"` toggle button in `index.js`.

- [ ] **Step 4: Run Node test suites to verify Task 3 passes**

Run: `node --test tests/test_charts_and_router.mjs tests/test_frontend_adsets.mjs`
Expected: PASS

- [ ] **Step 5: Commit Task 3**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add frontend/modules/dashboard tests/test_charts_and_router.mjs
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(dashboard): redesign with Tailwind 12-col Bento grid, 4 calm KPIs & Top-5 collapsible alerts"
```

---

### Task 4: `/projects/:id` Tailwind Redesign — 4–5 Calm KPIs, `8/4` + `7/5` Bento Charts, Column Dropdown (`7/14` Default) & Stacked Table Cells

**Files:**
- Modify: `frontend/modules/project-detail/view.js`
- Modify: `frontend/modules/project-detail/index.js`
- Modify: `frontend/modules/project-detail/style.css`
- Modify: `tests/test_charts_and_router.mjs`

**Interfaces:**
- Preserves module contract `{ id: "project-detail", cssUrl: "/frontend/modules/project-detail/style.css", mount, unmount }`, exports `DEFAULT_VISIBLE_COLS`, `COL_DEFINITIONS`, `computeProjectComparisonSummary`, `renderProjectDetailView`, and chart container IDs `#pd-chart-b1`, `#pd-chart-b2`, `#pd-chart-b3`, `#pd-chart-b4`.

- [ ] **Step 1: Write failing `/projects/:id` progressive-disclosure & Bento layout tests in `tests/test_charts_and_router.mjs`**

Add test `"Tailwind UI Overhaul Task 4: /projects/:id uses 4-5 calm KPIs, 8/4+7/5 Bento grid, Column Dropdown with 7 default cols, stacked Campaign subtitle, and <= 3 icons"`:
- Asserts `Object.values(DEFAULT_VISIBLE_COLS).filter(Boolean).length === 7` (`budget`, `spend`, `messages`, `cpr`, `reach`, `ctr`, `cpc` true; `campaign`, `attribution`, `gmv`, `roas`, `engagement`, `impressions`, `cpm` false by default).
- Renders `renderProjectDetailView(...)` and asserts:
  - Contains `data-pd-action="toggle-col-menu"` dropdown (`Cột hiển thị (7/14)`) and zero exposed `.column-toggle-bar` chip strips.
  - First table column stacks Ad Set name (`13px font-medium`) + Campaign name subtitle (`12px text-warm-gray`), and `<th>` count matches `<tfoot>` / `<tbody>` cell count across both default 7-col and all-14-col states.
  - Uses `xl:col-span-8` / `xl:col-span-4` / `xl:col-span-7` / `xl:col-span-5` Bento classes, zero `"B1."`–`"B4."` prefixes, zero `.btn-outline-cyan`, zero SVG arrows inside `.delta-pill`, and `<= 3` SVG icons total (search input icon + expand chevron only).

- [ ] **Step 2: Run Node tests to verify failure**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: FAIL

- [ ] **Step 3: Refactor `frontend/modules/project-detail/{view.js,index.js,style.css}`**

- Slim Project Header: Project Name (`18px SemiBold`) + linked Ads Account status dot tag on left; concise neutral text buttons (`Xuất báo cáo PDF`, `Nhập CSV`, `Thêm dòng QC`, `Đổi TK Ads` — zero icons, zero duplicate project `<select>` or `+ Tạo dự án`) on right.
- 4 Core KPI cards (`Chi phí đã chạy`, `Tin nhắn`, `CP/KQ`, `Tiếp cận & Tần suất`, + 5th `GMV & ROAS` card when `totals.gmv > 0 || prev.gmv > 0`): `12px` Sentence-case label + icon-free `%` delta pill (`+12,4%`), `24px SemiBold tabular-nums` value, single `12px` comparison subline.
- 12-col Asymmetric Bento Charts:
  - Row 1: `Diễn biến Chi phí & Hiệu quả` (`xl:col-span-8`, `#pd-chart-b1`) + `Phễu Chuyển đổi & Tần suất` (`xl:col-span-4`, `#pd-chart-b3`).
  - Row 2: `Tỷ trọng Đóng góp Chi phí & Tin nhắn` (`xl:col-span-7`, `#pd-chart-b2`) + `Biến động so với Kỳ đối chiếu` (`xl:col-span-5`, `#pd-chart-b4`).
- Data Table Card:
  - Single-row toolbar: Activity segmented control (`Đang hoạt động` / `Tất cả`) + Search input (with `search` icon inside) + Status `<select>` + **`Cột hiển thị (X/14)` Popover Dropdown** (`data-pd-action="toggle-col-menu"` with `"Mặc định (7)"` & `"Hiện tất cả (14)"` quick links + 14 checkboxes, closing on outside click).
  - Cell Stacking in Column 1 (`Nhóm quảng cáo / Chiến dịch`) and Budget column (`325.581đ` + `CBO Hàng ngày` subline).
- Bottom Card: Combine `Tổng hợp theo Chiến dịch` and `Nhật ký đồng bộ` into 1 clean tabbed card (`data-pd-action="set-bottom-tab"`, tabs `Chiến dịch` | `Nhật ký đồng bộ`).

- [ ] **Step 4: Run Node test suites to verify Task 4 passes**

Run: `node --test tests/test_charts_and_router.mjs tests/test_frontend_adsets.mjs`
Expected: PASS

- [ ] **Step 5: Commit Task 4**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add frontend/modules/project-detail tests/test_charts_and_router.mjs
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(project-detail): apply Bento charts, 7/14 column dropdown, stacked cells & icon restraint"
```

---

### Task 5: Polish `/accounts`, `/reports` (2-Pane Accordion Workbench), `/batch` (Collapsible Approved Rows) & `/history`, Plus Global Icon/Style Audit & Live Browser Verification

**Files:**
- Modify: `frontend/modules/accounts/view.js`
- Modify: `frontend/modules/accounts/style.css`
- Modify: `frontend/modules/report-studio/view.js`
- Modify: `frontend/modules/report-studio/index.js`
- Modify: `frontend/modules/report-studio/style.css`
- Modify: `frontend/modules/batch-reports/view.js`
- Modify: `frontend/modules/batch-reports/index.js`
- Modify: `frontend/modules/batch-reports/style.css`
- Modify: `frontend/modules/history/view.js`
- Modify: `frontend/modules/history/index.js`
- Modify: `frontend/modules/history/style.css`
- Modify: `tests/test_charts_and_router.mjs`

**Interfaces:**
- Preserves `{ id, cssUrl, mount, unmount }` and exported helpers across `accounts`, `report-studio`, `batch-reports`, and `history`.

- [ ] **Step 1: Write failing tests for `/accounts`, `/reports`, `/batch`, `/history` redesigns and the global `<= 22` icon & zero `.btn-outline-cyan` budget in `tests/test_charts_and_router.mjs`**

Add test `"Tailwind UI Overhaul Task 5: /accounts, /reports, /batch, /history enforce accordion progressive disclosure, zero .btn-outline-cyan, and <= 22 icons app-wide"`:
- Asserts `/reports` renders 4 `<details` accordion sections in `.studio-editor-sidebar` and `#pdf-printable-area` in a dedicated preview pane.
- Asserts `/batch` collapses `status: "approved"` items into compact summary rows by default (`!html.includes("<textarea")` when all items are approved and unexpanded), while expanding an approved item ID or rendering a `pending_approval` item exposes its 3 evaluation `<textarea>`s, and `buildBatchZipPayload` still packages all approved items.
- Asserts `/history` includes a project search filter input and unified tabbed card without uppercase `.caption-text` eyebrows.
- Scans `index.html` + all 6 `frontend/modules/*/view.js` files:
  - Total occurrences of `data-icon=` + `icon(` across all 7 files combined is `<= 22`.
  - Total occurrences of `btn-outline-cyan` across all 7 files is `0`.

- [ ] **Step 2: Run Node tests to verify failure**

Run: `node --test tests/test_charts_and_router.mjs`
Expected: FAIL (icon count currently > 80 and `btn-outline-cyan` > 0)

- [ ] **Step 3: Refactor `/accounts`, `/reports`, `/batch`, and `/history` onto clean Tailwind v4 patterns**

- `accounts`: Strip uppercase `.caption-text` eyebrows and all 14 secondary button/chip icons (keep 1 empty-state icon only when `accounts.length === 0`); convert `Tạo dự án mới` into the page's single `.btn-primary` and all other buttons (`Thêm Tài khoản Ads`, `Kiểm tra kết nối`, `Gia hạn Cookie`, `Chi tiết`, `Xuất PDF`) into crisp neutral `.btn-ghost`; wrap the 3-step Cookie/EAAG guide in a clean closed `<details>` accordion at the bottom.
- `report-studio`: Two-pane Workbench (`xl:grid xl:grid-cols-[380px_minmax(0,1fr)] xl:h-[calc(100vh-88px)] gap-5`): left scrollable sidebar with 4 `<details class="studio-accordion" open>` sections (`1. Thông tin & Kỳ báo cáo`, `2. Chọn Nhóm QC / Quảng cáo`, `3. Nhận xét Admin`, `4. Giao diện & Tùy chọn trang in`); right scrollable stone canvas (`bg-stone-100/80 rounded-xl border border-stone-border p-6 overflow-y-auto`) centering `#pdf-printable-area`. Keep icons ONLY on search input and Primary CTA `Duyệt & Xuất PDF`.
- `batch-reports`: Slim 4-step progress strip + 1-row print options bar; collapse `item.status === "approved"` cards into a single crisp summary row unless `expandedApprovedItems.has(item.itemId)` (`Mở sửa` / `Thu gọn` action in `batch-reports/index.js`), while `draft` and `pending_approval` cards stay open for immediate editing. Keep icons ONLY on Primary CTA `Xuất file ZIP` and empty-state anchor (dropping `batch-reports` icon calls from `32` down to `<= 3`).
- `history`: Single unified card with segmented/underline tabs (`Báo cáo PDF đã xuất`, `Bản chụp dữ liệu quét`, `Nhật ký đồng bộ`) + search input filtering by project/title (`history/index.js`) + icon-free table action buttons (`Xem A4`, `In lại`, `Mở Studio`, `Khôi phục`) + subtle bottom SQLite status bar.

- [ ] **Step 4: Run full Node + Python test suites and verify visually on live `http://localhost:8765`**

Run:
```powershell
node --test tests/test_frontend_adsets.mjs tests/test_charts_and_router.mjs
python -m unittest discover -s tests -v
```
Expected: 100% PASS across all Node and Python tests, `ads_monitor.db` untouched, and 0 console errors on live `http://localhost:8765` across `/dashboard`, `/projects/:id`, `/accounts`, `/reports`, `/batch`, `/history`.

- [ ] **Step 5: Commit Task 5**

```powershell
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" add frontend/modules/accounts frontend/modules/report-studio frontend/modules/batch-reports frontend/modules/history tests/test_charts_and_router.mjs
git -C "C:\Users\tuanl\.gemini\antigravity\scratch\Tool-Check-Ads-WIFIM" commit -m "feat(modules): polish accounts, report workbench, collapsible batch & history with strict icon restraint"
```
