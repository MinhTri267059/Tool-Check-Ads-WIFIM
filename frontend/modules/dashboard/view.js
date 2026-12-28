/**
 * Pure Seline HTML view builders and data model computation for /dashboard.
 * Tailwind v4 Bento layout: 4–5 calm KPI cards, 12-col asymmetric 8/4 + 7/5 charts,
 * priority project comparison table, and Top-5 collapsible operational insights.
 * Zero structural emojis; tabular-nums applied on all numerical readouts.
 */

import {
  escapeHtml,
  fmtCompactVN,
  fmtCurrency,
  fmtPercent,
  fmtVN,
  formatDateTimeRangeLabel,
  getLocalIsoDate
} from "../../core/format.js";
import { resolveProjectForWindow, store } from "../../core/store.js";
import {
  buildCacheCoverageBannerHtml,
  summarizeCoverageAcrossProjects
} from "../../shared/cache-banner.js";
import {
  classifyOperationalItems,
  isActiveCampaignRow,
  isBillingOrDeliveryIssueRow,
  rollupAdGroupsByAdSet
} from "../../shared/adgroups.js";
import {
  buildDashboardDailyTrendOption,
  buildDashboardHealthAndPacingData,
  buildDashboardProjectComboOption,
  buildDashboardSpendShareOption
} from "../../shared/charts/dashboard-charts.js";
import { icon } from "../../shared/icons.js";

export const DASHBOARD_FIELDS_STORAGE_KEY = "seline_dashboard_visible_fields_v1";

export const DASHBOARD_FIELD_DEFINITIONS = [
  { key: "scopeFilter", label: "Bộ lọc Đang chạy / Tất cả", group: "Thanh công cụ" },
  { key: "metaSummary", label: "Tóm tắt Dự án · TK Ads · Kỳ", group: "Thanh công cụ" },
  { key: "quickActions", label: "Nút Chọn dự án / Báo cáo hàng loạt", group: "Thanh công cụ" },
  { key: "cacheBanner", label: "Thanh trạng thái bộ nhớ máy", group: "Thanh công cụ" },
  { key: "kpiSpend", label: "KPI Chi phí hệ thống", group: "Thẻ chỉ số KPI" },
  { key: "kpiMessages", label: "KPI Tin nhắn", group: "Thẻ chỉ số KPI" },
  { key: "kpiCpr", label: "KPI CP/KQ trung bình", group: "Thẻ chỉ số KPI" },
  { key: "kpiReach", label: "KPI Tiếp cận & CTR", group: "Thẻ chỉ số KPI" },
  { key: "kpiGmv", label: "KPI GMV & ROAS", group: "Thẻ chỉ số KPI" }
];

export const DEFAULT_DASHBOARD_FIELDS = Object.freeze({
  scopeFilter: true,
  metaSummary: true,
  quickActions: true,
  cacheBanner: true,
  kpiSpend: true,
  kpiMessages: true,
  kpiCpr: true,
  kpiReach: true,
  kpiGmv: true
});

export function normalizeDashboardVisibleFields(raw) {
  const out = { ...DEFAULT_DASHBOARD_FIELDS };
  if (raw && typeof raw === "object") {
    for (const def of DASHBOARD_FIELD_DEFINITIONS) {
      if (typeof raw[def.key] === "boolean") {
        out[def.key] = raw[def.key];
      }
    }
  }
  return out;
}

export function loadDashboardVisibleFields() {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(DASHBOARD_FIELDS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          return {
            fields: normalizeDashboardVisibleFields(parsed),
            hasSavedPrefs: true
          };
        }
      }
    }
  } catch (_) {
    // Ignore storage access errors in SSR/private contexts
  }
  return {
    fields: { ...DEFAULT_DASHBOARD_FIELDS },
    hasSavedPrefs: false
  };
}

export function saveDashboardVisibleFields(fields) {
  const normalized = normalizeDashboardVisibleFields(fields);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(DASHBOARD_FIELDS_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch (_) {
    // Ignore storage access errors
  }
  return normalized;
}

function calcWindowDaysCount(startDate, endDate, projects = []) {
  const m1 = String(startDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const m2 = String(endDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m1 && m2) {
    const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
    const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
    return Math.max(1, Math.round(Math.abs(t2 - t1) / 86400000) + 1);
  }
  const dates = new Set();
  for (const p of projects || []) {
    for (const d of p?.dailyMetrics || []) {
      if (d?.isoDate) dates.add(d.isoDate);
    }
  }
  return Math.max(1, dates.size || 1);
}

function summarizeRows(rows) {
  let spend = 0;
  let messages = 0;
  let gmv = 0;
  let orders = 0;
  let engagement = 0;
  let reach = 0;
  let impressions = 0;
  let weightedClicks = 0;

  for (const g of rows || []) {
    if (!g) continue;
    const s = Number(g.spend) || 0;
    const cpcVal = Number(g.cpc) || 0;
    spend += s;
    messages += Number(g.messages) || 0;
    gmv += Number(g.gmv) || 0;
    orders += Number(g.orders) || 0;
    engagement += Number(g.engagement) || 0;
    reach += Number(g.reach) || 0;
    impressions += Number(g.impressions) || 0;
    if (cpcVal > 0 && s > 0) {
      weightedClicks += s / cpcVal;
    }
  }

  const cpr = messages > 0 ? Math.round(spend / messages) : 0;
  const roas = spend > 0 ? (gmv / spend).toFixed(2) : "0.00";
  const avgCpc =
    weightedClicks > 0
      ? Math.round(spend / weightedClicks)
      : engagement > 0
      ? Math.round(spend / engagement)
      : 0;
  const avgCpm = impressions > 0 ? Math.round((spend / impressions) * 1000) : 0;
  const avgCtr = impressions > 0 ? ((weightedClicks / impressions) * 100).toFixed(2) : "0.00";

  return {
    spend,
    messages,
    gmv,
    orders,
    roas,
    engagement,
    reach,
    impressions,
    cpr,
    avgCpc,
    avgCpm,
    avgCtr
  };
}

/**
 * Compute all dashboard aggregates, sliced projects, chart options (A1-A4),
 * project comparison rows, and operational highlights/alerts in one deterministic pass.
 */
export function computeDashboardModel(state = {}, filter = {}, uiState = {}) {
  const accounts = Array.isArray(state.accounts) ? state.accounts : [];
  const rawProjects = Array.isArray(state.projects) ? state.projects : [];
  const onlyActive = (filter.activityFilter || "active_only") !== "all";
  const slicer =
    typeof uiState.sliceFn === "function" && uiState.sliceFn !== store.sliceProjectForWindow
      ? uiState.sliceFn
      : resolveProjectForWindow;

  const slicedProjects = rawProjects.map((p) =>
    slicer(p, filter.startDate, filter.endDate)
  );
  const daysCount = calcWindowDaysCount(filter.startDate, filter.endDate, slicedProjects);

  const accById = new Map(accounts.map((a) => [a.id, a]));
  const allFilteredRows = [];
  const allRolledAdSets = [];
  const projectRows = [];

  let activeAdSetCount = 0;
  let totalAdSetCount = 0;
  let spendingProjectsCount = 0;

  for (const proj of slicedProjects) {
    const rawAdGroups = Array.isArray(proj.adGroups) ? proj.adGroups : [];
    const filteredRows = onlyActive
      ? rawAdGroups.filter((g) => isActiveCampaignRow(g))
      : rawAdGroups.filter(Boolean);

    allFilteredRows.push(...filteredRows);

    const acc = accById.get(proj.accountId) || null;
    const projMeta = {
      id: proj.id,
      name: proj.name,
      accountId: proj.accountId || "",
      accountName: acc?.name || proj.accountId || ""
    };

    const rolledAll = rollupAdGroupsByAdSet(rawAdGroups, projMeta);
    const rolledFiltered = onlyActive
      ? rollupAdGroupsByAdSet(filteredRows, projMeta)
      : rolledAll;

    allRolledAdSets.push(...rolledFiltered);

    const activeSets = rolledAll.filter((asRow) => isActiveCampaignRow(asRow)).length;
    const issueSets = rolledAll.filter((asRow) => isBillingOrDeliveryIssueRow(asRow)).length;
    activeAdSetCount += activeSets;
    totalAdSetCount += rolledAll.length;

    const metrics = summarizeRows(filteredRows);
    if (metrics.spend > 0) spendingProjectsCount += 1;

    projectRows.push({
      id: proj.id,
      name: proj.name,
      accountId: proj.accountId || "",
      accountName: acc?.name || proj.accountId || "Chưa nối TK",
      accountStatus: acc?.status || "unknown",
      dateRange: proj.dateRange || formatDateTimeRangeLabel(proj.startDate, proj.startTime, proj.endDate, proj.endTime),
      activeAdSets: activeSets,
      totalAdSets: rolledAll.length,
      issueAdSets: issueSets,
      ...metrics
    });
  }

  projectRows.sort((a, b) => b.spend - a.spend || b.messages - a.messages);

  const systemTotals = {
    ...summarizeRows(allFilteredRows),
    projectCount: slicedProjects.length,
    accountCount: accounts.length,
    spendingProjectsCount,
    activeAdSetCount,
    totalAdSetCount
  };

  const a2Metric = uiState.a2Metric === "cpr" ? "cpr" : "messages";
  const a2Limit = uiState.a2Limit === 0 ? 0 : 10;

  const spendShare = buildDashboardSpendShareOption(slicedProjects, { onlyActive });
  const projectCombo = buildDashboardProjectComboOption(slicedProjects, {
    metric: a2Metric,
    limit: a2Limit,
    onlyActive
  });
  const dailyTrend = buildDashboardDailyTrendOption(slicedProjects, {
    startDate: filter.startDate,
    endDate: filter.endDate,
    maxFillEndDate: getLocalIsoDate(),
    onlyActive
  });
  const healthAndPacing = buildDashboardHealthAndPacingData(slicedProjects, accounts, {
    daysCount,
    onlyActive
  });

  const operational = classifyOperationalItems(allRolledAdSets);

  return {
    accounts,
    slicedProjects,
    daysCount,
    onlyActive,
    systemTotals,
    projectRows,
    chartData: {
      spendShare,
      projectCombo,
      dailyTrend,
      healthAndPacing
    },
    operational
  };
}

export function renderDashboardEmptyView({ accountsCount = 0 } = {}) {
  const hasAccounts = accountsCount > 0;
  return `
    <div class="dashboard-module">
      <section class="dashboard-empty-card">
        <div class="dashboard-empty-hero">
          <div class="w-11 h-11 rounded-xl bg-stone-canvas border border-stone-border flex items-center justify-center mx-auto mb-4 text-warm-gray">
            ${icon("dashboard", 20)}
          </div>
          <h1 class="page-title">Chào mừng đến với Seline Ads Monitor</h1>
          <p class="muted-text mt-2.5 text-[14px] leading-relaxed">
            ${
              hasAccounts
                ? `Bạn đã kết nối ${fmtVN(accountsCount)} tài khoản Meta Ads. Hãy tạo dự án đầu tiên để bắt đầu theo dõi chi phí, tin nhắn và xuất báo cáo PDF A4.`
                : "Hệ thống chưa có dự án nào. Hãy thêm tài khoản Meta Ads (Cookie hoặc Token EAAG), tạo dự án và chọn kỳ phân tích để hiển thị bảng điều khiển."
            }
          </p>

          <div class="dashboard-empty-actions">
            <button type="button" class="btn-primary" data-dash-action="add-account">
              Thêm tài khoản Ads
            </button>
            <button type="button" class="btn-ghost" data-dash-action="add-project">
              Tạo dự án mới
            </button>
            <button type="button" class="btn-ghost" data-dash-action="open-guide">
              Hướng dẫn
            </button>
          </div>
        </div>

        <div class="dashboard-empty-steps">
          <div class="guide-step-card">
            <div class="flex items-center gap-2">
              <span class="step-number-badge">1</span>
              <strong class="text-[14px] text-ink-black">Thêm tài khoản Ads</strong>
            </div>
            <p class="muted-text">Nhập Cookie phiên trình duyệt hoặc Token EAAG để kết nối Read-Only tới Meta Ads Manager.</p>
          </div>
          <div class="guide-step-card">
            <div class="flex items-center gap-2">
              <span class="step-number-badge">2</span>
              <strong class="text-[14px] text-ink-black">Tạo dự án &amp; nối tài khoản</strong>
            </div>
            <p class="muted-text">Gắn mỗi khách hàng thành một dự án riêng để theo dõi chi phí, CP/KQ và biểu đồ tiến độ.</p>
          </div>
          <div class="guide-step-card">
            <div class="flex items-center gap-2">
              <span class="step-number-badge">3</span>
              <strong class="text-[14px] text-ink-black">Quét số liệu &amp; Xuất PDF</strong>
            </div>
            <p class="muted-text">Cập nhật số liệu 3 tầng tự động và xuất báo cáo A4 lẻ hoặc gói ZIP hàng loạt.</p>
          </div>
        </div>
      </section>
    </div>
  `;
}

function renderSystemKpiCardsHtml(
  totals,
  daysCount,
  fields = DEFAULT_DASHBOARD_FIELDS,
  hasExplicitFields = false
) {
  const hasGmv = Number(totals.gmv) > 0;
  const f = normalizeDashboardVisibleFields(fields);
  const cards = [];

  if (f.kpiSpend) {
    cards.push({
      label: "Chi phí hệ thống",
      value: fmtCurrency(totals.spend),
      subline: `${fmtVN(totals.spendingProjectsCount)}/${fmtVN(totals.projectCount)} dự án có chi phí · ${daysCount} ngày`
    });
  }
  if (f.kpiMessages) {
    cards.push({
      label: "Tin nhắn",
      value: fmtVN(totals.messages),
      subline: `${fmtVN(totals.activeAdSetCount)}/${fmtVN(totals.totalAdSetCount)} nhóm QC chạy${totals.orders > 0 ? ` · ${fmtVN(totals.orders)} đơn` : ""}`
    });
  }
  if (f.kpiCpr) {
    cards.push({
      label: "CP/KQ trung bình",
      value: totals.cpr > 0 ? fmtCurrency(totals.cpr) : "—",
      subline: totals.messages > 0 ? "Chi phí / Tin nhắn toàn hệ thống" : "Chưa phát sinh kết quả"
    });
  }
  if (f.kpiReach) {
    cards.push({
      label: "Tiếp cận & CTR",
      value: fmtVN(totals.reach),
      subline: `Hiển thị ${fmtCompactVN(totals.impressions)} · CTR ${totals.avgCtr}%`
    });
  }
  if (f.kpiGmv && (hasGmv || hasExplicitFields)) {
    cards.push({
      label: "GMV & ROAS",
      value: fmtCurrency(totals.gmv),
      subline: `ROAS ${totals.roas}x · ${fmtVN(totals.orders)} đơn hàng`
    });
  }

  if (cards.length === 0) {
    return "";
  }

  const gridColsMap = {
    1: "grid grid-cols-1 gap-4",
    2: "grid grid-cols-1 sm:grid-cols-2 gap-4",
    3: "grid grid-cols-1 sm:grid-cols-3 gap-4",
    4: "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4",
    5: "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4"
  };
  const gridColsCls = gridColsMap[cards.length] || gridColsMap[4];

  return `
    <section class="${gridColsCls}" aria-label="Chỉ số tổng hợp toàn hệ thống">
      ${cards
        .map(
          (c) => `
        <article class="kpi-card">
          <div class="kpi-label text-[13px] font-medium text-warm-gray">${escapeHtml(c.label)}</div>
          <div class="kpi-value text-[24px] font-semibold tabular-nums text-ink-black">${escapeHtml(c.value)}</div>
          <div class="kpi-subline text-[13px] text-warm-gray truncate" title="${escapeHtml(c.subline)}">${escapeHtml(c.subline)}</div>
        </article>
      `
        )
        .join("")}
    </section>
  `;
}

export function renderDashboardTopSectionHtml({
  computed,
  filter = {},
  uiState = {}
}) {
  const { onlyActive, systemTotals, daysCount } = computed;
  const loadedPrefs =
    uiState.visibleFields != null
      ? {
          fields: normalizeDashboardVisibleFields(uiState.visibleFields),
          hasSavedPrefs: uiState.hasExplicitFields === true
        }
      : loadDashboardVisibleFields();
  const fields = loadedPrefs.fields;
  const fieldMenuOpen = Boolean(uiState.fieldMenuOpen);

  const windowCacheState = uiState.windowCacheState || store.getWindowCacheState();
  const coverageSummary = summarizeCoverageAcrossProjects(
    computed.slicedProjects || [],
    windowCacheState
  );
  const cacheBannerHtml = fields.cacheBanner
    ? buildCacheCoverageBannerHtml(coverageSummary, windowCacheState?.syncProgress || null)
    : "";

  const windowLabel = formatDateTimeRangeLabel(
    filter.startDate || "",
    filter.startTime || "00:00",
    filter.endDate || "",
    filter.endTime || "23:59"
  );

  const enabledFieldCount = DASHBOARD_FIELD_DEFINITIONS.reduce(
    (cnt, d) => cnt + (fields[d.key] ? 1 : 0),
    0
  );

  let lastGroup = "";
  const fieldOptionsHtml = DASHBOARD_FIELD_DEFINITIONS.map((def) => {
    const groupHeader =
      def.group !== lastGroup
        ? `<div class="dash-field-group-label">${escapeHtml(def.group)}</div>`
        : "";
    lastGroup = def.group;
    return `
      ${groupHeader}
      <label class="dash-field-option">
        <input type="checkbox" data-dash-field="${def.key}" ${fields[def.key] ? "checked" : ""} />
        <span>${escapeHtml(def.label)}</span>
      </label>
    `;
  }).join("");

  const scopePillHtml = fields.scopeFilter
    ? `
      <div class="tab-pill-group" role="group" aria-label="Bộ lọc trạng thái nhóm quảng cáo">
        <button type="button" class="tab-pill sm ${onlyActive ? "active" : ""}" data-dash-action="set-activity" data-activity="active_only">
          Chỉ nhóm đang hoạt động
        </button>
        <button type="button" class="tab-pill sm ${!onlyActive ? "active" : ""}" data-dash-action="set-activity" data-activity="all">
          Tất cả nhóm QC
        </button>
      </div>
    `
    : "";

  const metaSummaryHtml = fields.metaSummary
    ? `<span class="muted-text num">${fmtVN(systemTotals.projectCount)} dự án · ${fmtVN(systemTotals.accountCount)} TK Ads · Kỳ: ${escapeHtml(windowLabel)}</span>`
    : "";

  const quickButtonsHtml = fields.quickActions
    ? `
      <button type="button" class="btn-ghost btn-sm" data-dash-action="open-report-picker">
        Chọn dự án báo cáo
      </button>
      <button type="button" class="btn-ghost btn-sm" data-dash-action="open-create-batch">
        Báo cáo hàng loạt
      </button>
    `
    : "";

  const kpiHtml = renderSystemKpiCardsHtml(
    systemTotals,
    daysCount,
    fields,
    loadedPrefs.hasSavedPrefs
  );

  return `
    <div id="dash-top-zone" class="dash-top-zone">
      <div class="dashboard-toolbar-row">
        <div class="flex items-center gap-3 flex-wrap">
          ${scopePillHtml}
          ${metaSummaryHtml}
        </div>

        <div class="dashboard-quick-actions">
          ${quickButtonsHtml}
          <div class="dash-field-menu-wrap">
            <button
              type="button"
              id="dash-field-menu-btn"
              class="btn-ghost btn-sm"
              data-dash-action="toggle-field-menu"
              aria-expanded="${fieldMenuOpen ? "true" : "false"}"
              aria-haspopup="true"
            >Trường hiển thị (${enabledFieldCount}/${DASHBOARD_FIELD_DEFINITIONS.length})</button>
            <div id="dash-field-menu" class="dash-field-menu" ${fieldMenuOpen ? "" : "hidden"}>
              <div class="dash-field-menu-head">
                <button type="button" class="dash-field-preset-btn" data-dash-action="fields-default">Hiện tất cả (9)</button>
                <button type="button" class="dash-field-preset-btn" data-dash-action="fields-kpi-only">Chỉ thẻ KPI</button>
              </div>
              <div class="dash-field-menu-list">${fieldOptionsHtml}</div>
            </div>
          </div>
        </div>
      </div>

      ${cacheBannerHtml}
      ${kpiHtml}
    </div>
  `;
}

function renderPacingRowsHtml(pacingRows) {
  if (!pacingRows || pacingRows.length === 0) {
    return `<div class="muted-text py-2">Chưa có dữ liệu dự án để tính tiến độ ngân sách.</div>`;
  }

  return pacingRows
    .map((row) => {
      const hasBudget = row.budgetSource !== "none" && row.dailyBudget > 0 && row.pacingPct !== null;
      const barWidth = hasBudget ? Math.min(100, Math.max(2, row.pacingPct)) : 0;
      const fillCls =
        row.statusTone === "ok" ? "ok" : row.statusTone === "warn" ? "warn" : "muted";
      const pillCls =
        row.statusTone === "ok" ? "ok" : row.statusTone === "warn" ? "warn" : "paused";

      return `
        <div class="pacing-row">
          <div class="pacing-row-top">
            <button type="button" class="pacing-proj-btn" data-dash-action="open-project" data-project-id="${escapeHtml(row.projectId)}" title="${escapeHtml(row.projectName)}">
              ${escapeHtml(row.projectName)}
            </button>
            <div class="pacing-numbers">
              <strong>${fmtCurrency(row.avgDailySpend)}/ngày</strong>
              ${hasBudget ? `<span> / ${fmtCurrency(row.dailyBudget)} (${fmtPercent(row.pacingPct, 0)})</span>` : ""}
            </div>
          </div>
          ${
            hasBudget
              ? `<div class="pacing-track"><div class="pacing-fill ${fillCls}" style="width: ${barWidth}%;"></div></div>`
              : ""
          }
          <div class="pacing-row-sub">
            <span class="status-tag ${pillCls} px-2 py-0.5 text-[12px]">
              <span class="status-dot ${fillCls}" aria-hidden="true"></span>
              <span>${escapeHtml(row.statusLabel)}</span>
            </span>
            <span>Tổng kỳ: ${fmtCurrency(row.spend)}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderChartsGridHtml(model, uiState = {}) {
  const { dailyTrend, healthAndPacing } = model.chartData;
  const a2Metric = uiState.a2Metric === "cpr" ? "cpr" : "messages";
  const a2Limit = uiState.a2Limit === 0 ? 0 : 10;
  const showLimitToggle = model.slicedProjects.length > 10;
  const hc = healthAndPacing.healthCounts;
  const isSingleDay = dailyTrend.mode === "single_day";

  return `
    <section class="grid grid-cols-1 xl:grid-cols-12 gap-4" aria-label="Biểu đồ phân tích hệ thống">
      <!-- Row 1 (8/4): Project Comparison Combo + Spend Share Donut -->
      <article class="flat-card shadowless xl:col-span-8 flex flex-col gap-3">
        <div class="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 class="subheading">Tương quan Chi phí &amp; ${a2Metric === "cpr" ? "CP/KQ" : "Tin nhắn"} theo Dự án</h2>
            <p class="muted-text mt-0.5">Cột Chi phí (trái) kết hợp đường ${a2Metric === "cpr" ? "CP/KQ" : "Tin nhắn"} (phải)</p>
          </div>
          <div class="chart-card-controls">
            <div class="tab-pill-group" role="group" aria-label="Chỉ số đường so sánh dự án">
              <button type="button" class="tab-pill sm ${a2Metric === "messages" ? "active" : ""}" data-dash-action="set-a2-metric" data-metric="messages">Tin nhắn</button>
              <button type="button" class="tab-pill sm ${a2Metric === "cpr" ? "active" : ""}" data-dash-action="set-a2-metric" data-metric="cpr">CP/KQ</button>
            </div>
            ${
              showLimitToggle
                ? `
              <div class="tab-pill-group" role="group" aria-label="Giới hạn số dự án">
                <button type="button" class="tab-pill sm ${a2Limit === 10 ? "active" : ""}" data-dash-action="set-a2-limit" data-limit="10">Top 10</button>
                <button type="button" class="tab-pill sm ${a2Limit === 0 ? "active" : ""}" data-dash-action="set-a2-limit" data-limit="0">Tất cả</button>
              </div>
            `
                : ""
            }
          </div>
        </div>
        <div id="dash-chart-a2" class="dashboard-chart-canvas"></div>
      </article>

      <article class="flat-card shadowless xl:col-span-4 flex flex-col gap-3">
        <div class="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 class="subheading">Tỷ trọng Chi phí theo Dự án</h2>
            <p class="muted-text mt-0.5">Top 6 dự án chi tiêu cao nhất; nhấp lát cắt để mở chi tiết</p>
          </div>
          <span class="status-tag num">${fmtVN(model.systemTotals.spendingProjectsCount)} dự án</span>
        </div>
        <div id="dash-chart-a1" class="dashboard-chart-canvas"></div>
      </article>

      <!-- Row 2 (7/5): System Daily Trend + AdSet Health & Daily Budget Pacing -->
      <article class="flat-card shadowless xl:col-span-7 flex flex-col gap-3">
        <div class="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 class="subheading">${isSingleDay ? "Xếp hạng Chi tiêu &amp; Tin nhắn trong Ngày" : "Xu hướng Chi tiêu &amp; Tin nhắn Toàn hệ thống"}</h2>
            <p class="muted-text mt-0.5">${isSingleDay ? "Kỳ lọc 1 ngày — đối chiếu nhanh các dự án theo chi phí và tin nhắn" : "Cộng gộp số liệu theo ngày trên toàn bộ dự án trong kỳ"}</p>
          </div>
          <span class="status-tag">${escapeHtml(dailyTrend.granularityLabel || (isSingleDay ? "Chế độ 1 ngày" : "Theo ngày"))}</span>
        </div>
        <div id="dash-chart-a3" class="dashboard-chart-canvas"></div>
      </article>

      <article class="flat-card shadowless xl:col-span-5 flex flex-col gap-3">
        <div class="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 class="subheading">Sức khỏe Nhóm QC &amp; Ngân sách Ngày</h2>
            <p class="muted-text mt-0.5">4 trạng thái nhóm quảng cáo &amp; nhịp chi tiêu TB/ngày (${model.daysCount} ngày)</p>
          </div>
          <span class="status-tag num">${fmtVN(hc.total)} nhóm QC</span>
        </div>
        <div id="dash-chart-a4-health" class="dashboard-health-canvas"></div>
        <div class="health-counts-strip">
          <div class="health-count-chip">
            <span class="inline-flex items-center gap-1.5"><span class="status-dot ok"></span>Hiệu quả</span>
            <strong>${fmtVN(hc.effective)}</strong>
          </div>
          <div class="health-count-chip">
            <span class="inline-flex items-center gap-1.5"><span class="status-dot cyan"></span>Chưa ra tin</span>
            <strong>${fmtVN(hc.noMessages)}</strong>
          </div>
          <div class="health-count-chip">
            <span class="inline-flex items-center gap-1.5"><span class="status-dot err"></span>Lỗi TT/PP</span>
            <strong>${fmtVN(hc.issue)}</strong>
          </div>
          <div class="health-count-chip">
            <span class="inline-flex items-center gap-1.5"><span class="status-dot"></span>Đang tắt</span>
            <strong>${fmtVN(hc.paused)}</strong>
          </div>
        </div>
        <div class="pacing-section">
          <div class="pacing-section-head">
            <span class="text-[13px] font-medium text-warm-gray">Tiến độ ngân sách ngày theo dự án</span>
            <span class="muted-text num">${fmtVN(healthAndPacing.pacingRows.length)} dự án</span>
          </div>
          <div class="pacing-list">
            ${renderPacingRowsHtml(healthAndPacing.pacingRows)}
          </div>
        </div>
      </article>
    </section>
  `;
}

function renderProjectsComparisonTableHtml(projectRows, systemTotals) {
  const rowsHtml = projectRows
    .map((r) => {
      const accDotCls =
        r.accountStatus === "active" ? "ok" : r.accountStatus === "expired" ? "err" : "warn";
      const issueBadge =
        r.issueAdSets > 0
          ? `<span class="status-tag err px-2 py-0.5 text-[12px]">${fmtVN(r.issueAdSets)} lỗi PP</span>`
          : "";

      return `
        <tr class="dashboard-project-row" data-dash-row-project="${escapeHtml(r.id)}">
          <td>
            <button type="button" class="dashboard-project-name-btn" data-dash-action="open-project" data-project-id="${escapeHtml(r.id)}">
              <span>${escapeHtml(r.name)}</span>
            </button>
            <div class="muted-text flex items-center gap-1.5 mt-0.5">
              <span class="status-dot ${accDotCls}" aria-hidden="true"></span>
              <span>${escapeHtml(r.accountName)}</span>
            </div>
          </td>
          <td class="num">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span>${fmtVN(r.activeAdSets)}/${fmtVN(r.totalAdSets)}</span>
              ${issueBadge}
            </div>
          </td>
          <td class="text-right num font-semibold">${fmtCurrency(r.spend)}</td>
          <td class="text-right num">${fmtVN(r.messages)}</td>
          <td class="text-right num">${r.cpr > 0 ? fmtCurrency(r.cpr) : "—"}</td>
          <td class="text-right num">
            <div>${fmtCurrency(r.gmv)}</div>
            <div class="muted-text">${r.roas}x</div>
          </td>
          <td class="text-right num">${fmtVN(r.engagement)}</td>
          <td class="text-right num">${fmtVN(r.reach)}</td>
          <td class="text-right">
            <div class="inline-flex items-center gap-1.5 flex-nowrap">
              <button type="button" class="btn-ghost btn-sm" data-dash-action="open-project" data-project-id="${escapeHtml(r.id)}">
                Chi tiết
              </button>
              <button type="button" class="btn-ghost btn-sm" data-dash-action="open-reports" data-project-id="${escapeHtml(r.id)}">
                Xuất PDF
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <section class="flat-card shadowless" aria-label="Bảng so sánh các dự án">
      <div class="dashboard-table-header">
        <div>
          <h2 class="subheading">Bảng So sánh Dự án (${fmtVN(projectRows.length)})</h2>
          <p class="muted-text mt-0.5">Nhấp vào một dự án để đi sâu vào biểu đồ &amp; từng nhóm quảng cáo</p>
        </div>
      </div>

      <div class="table-wrapper rounded-all">
        <table class="seline-table">
          <thead>
            <tr>
              <th>Dự án / Tài khoản Ads</th>
              <th>Nhóm QC chạy</th>
              <th class="text-right">Chi phí</th>
              <th class="text-right">Tin nhắn</th>
              <th class="text-right">CP/KQ</th>
              <th class="text-right">GMV / ROAS</th>
              <th class="text-right">Tương tác</th>
              <th class="text-right">Tiếp cận</th>
              <th class="text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr>
              <td>Tổng cộng (${fmtVN(projectRows.length)} dự án)</td>
              <td class="num">${fmtVN(systemTotals.activeAdSetCount)}/${fmtVN(systemTotals.totalAdSetCount)}</td>
              <td class="text-right num">${fmtCurrency(systemTotals.spend)}</td>
              <td class="text-right num">${fmtVN(systemTotals.messages)}</td>
              <td class="text-right num">${systemTotals.cpr > 0 ? fmtCurrency(systemTotals.cpr) : "—"}</td>
              <td class="text-right num">${fmtCurrency(systemTotals.gmv)} (${systemTotals.roas}x)</td>
              <td class="text-right num">${fmtVN(systemTotals.engagement)}</td>
              <td class="text-right num">${fmtVN(systemTotals.reach)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  `;
}

function renderOperationalInsightsHtml(operational, uiState = {}) {
  const allHighlights = operational?.highlights || [];
  const allAlerts = operational?.alerts || [];
  const showAllHighlights = Boolean(uiState.showAllHighlights);
  const showAllAlerts = Boolean(uiState.showAllAlerts);

  const visibleHighlights = showAllHighlights ? allHighlights : allHighlights.slice(0, 5);
  const visibleAlerts = showAllAlerts ? allAlerts : allAlerts.slice(0, 5);

  const highlightsHtml =
    visibleHighlights.length > 0
      ? visibleHighlights
          .map(
            (item) => `
          <div class="insight-row" data-dash-highlight-row="1">
            <div class="insight-row-main">
              <div class="insight-row-title">
                <span class="status-dot ok" aria-hidden="true"></span>
                <span class="truncate">${escapeHtml(item.adsetName || item.name)}</span>
              </div>
              <div class="insight-row-meta truncate">
                <button type="button" class="project-chip-btn" data-dash-action="open-project" data-project-id="${escapeHtml(item.projectId)}">
                  ${escapeHtml(item.projectName || "Dự án")}
                </button>
                ${item.campaignName ? ` · <span>${escapeHtml(item.campaignName)}</span>` : ""}
              </div>
            </div>
            <span class="status-tag ok num">${escapeHtml(item.summary)}</span>
          </div>
        `
          )
          .join("")
      : `<div class="insight-empty">Chưa ghi nhận nhóm quảng cáo nổi bật trong bộ lọc hiện tại.</div>`;

  const highlightsToggleHtml =
    allHighlights.length > 5
      ? `
        <div class="mt-2.5 flex justify-center">
          <button type="button" class="btn-ghost btn-sm" data-dash-action="toggle-highlights-limit">
            ${showAllHighlights ? "Thu gọn" : `Xem tất cả ${fmtVN(allHighlights.length)} điểm sáng`}
          </button>
        </div>
      `
      : "";

  const alertsHtml =
    visibleAlerts.length > 0
      ? visibleAlerts
          .map((item) => {
            const dotCls = item.severity === "high" ? "err" : item.severity === "medium" ? "warn" : "";
            const pillCls = item.severity === "high" ? "err" : item.severity === "medium" ? "warn" : "paused";
            return `
              <div class="insight-row" data-dash-alert-row="1">
                <div class="insight-row-main">
                  <div class="insight-row-title">
                    <span class="status-dot ${dotCls}" aria-hidden="true"></span>
                    <span class="truncate">${escapeHtml(item.adsetName || item.name)}</span>
                  </div>
                  <div class="insight-row-meta truncate">
                    <button type="button" class="project-chip-btn" data-dash-action="open-project" data-project-id="${escapeHtml(item.projectId)}">
                      ${escapeHtml(item.projectName || "Dự án")}
                    </button>
                    ${item.campaignName ? ` · <span>${escapeHtml(item.campaignName)}</span>` : ""}
                  </div>
                </div>
                <span class="status-tag ${pillCls} num">${escapeHtml(item.reason)}</span>
              </div>
            `;
          })
          .join("")
      : `<div class="insight-empty">Không phát hiện cảnh báo thanh toán, CP/KQ cao hoặc lỗi phân phối.</div>`;

  const alertsToggleHtml =
    allAlerts.length > 5
      ? `
        <div class="mt-2.5 flex justify-center">
          <button type="button" class="btn-ghost btn-sm" data-dash-action="toggle-alerts-limit">
            ${showAllAlerts ? "Thu gọn" : `Xem tất cả ${fmtVN(allAlerts.length)} cảnh báo`}
          </button>
        </div>
      `
      : "";

  return `
    <section class="grid grid-cols-1 lg:grid-cols-2 gap-4" aria-label="Điểm sáng và Cảnh báo vận hành">
      <article class="flat-card shadowless">
        <div class="insight-card-header">
          <div>
            <h2 class="subheading">Điểm sáng Vận hành</h2>
            <p class="muted-text mt-0.5">Nhóm quảng cáo mang lại tin nhắn, ROAS hoặc tương tác tốt</p>
          </div>
          <span class="status-tag ok num">${fmtVN(allHighlights.length)} nhóm</span>
        </div>
        <div class="insight-list">
          ${highlightsHtml}
        </div>
        ${highlightsToggleHtml}
      </article>

      <article class="flat-card shadowless">
        <div class="insight-card-header">
          <div>
            <h2 class="subheading">Cảnh báo Vận hành</h2>
            <p class="muted-text mt-0.5">Nhóm lỗi thanh toán, CP/KQ vượt ngưỡng hoặc tiêu tiền chưa ra kết quả</p>
          </div>
          <span class="status-tag ${allAlerts.length > 0 ? "err" : "ok"} num">${fmtVN(allAlerts.length)} cảnh báo</span>
        </div>
        <div class="insight-list">
          ${alertsHtml}
        </div>
        ${alertsToggleHtml}
      </article>
    </section>
  `;
}

/**
 * Pure dashboard HTML builder: renders calm Empty Onboarding State when projects.length === 0,
 * or full Seline Executive Dashboard (4-5 KPI cards, 12-col asymmetric Bento charts,
 * priority comparison table, and Top-5 collapsible operational insights).
 * Supports both ({ state, filter, uiState, model }) and (model, filter, uiState).
 */
export function renderDashboardView(arg1 = {}, arg2, arg3) {
  let state = {};
  let filter = {};
  let uiState = {};
  let model = null;

  if (arg1 && (arg1.systemTotals || arg1.slicedProjects || arg1.chartData)) {
    model = arg1;
    filter = arg2 || {};
    uiState = arg3 || {};
    state = { projects: model.slicedProjects || [], accounts: model.accounts || [] };
  } else {
    ({ state = {}, filter = {}, uiState = {}, model = null } = arg1 || {});
  }

  const projects = Array.isArray(state.projects) ? state.projects : [];
  const accounts = Array.isArray(state.accounts) ? state.accounts : [];

  if (!model && projects.length === 0) {
    return renderDashboardEmptyView({ accountsCount: accounts.length });
  }

  const computed = model || computeDashboardModel(state, filter, uiState);
  if (computed.slicedProjects && computed.slicedProjects.length === 0) {
    return renderDashboardEmptyView({ accountsCount: accounts.length });
  }

  const { projectRows, operational } = computed;

  return `
    <div class="dashboard-module">
      ${renderDashboardTopSectionHtml({ computed, filter, uiState })}
      ${renderChartsGridHtml(computed, uiState)}
      ${renderProjectsComparisonTableHtml(projectRows, computed.systemTotals)}
      ${renderOperationalInsightsHtml(operational, uiState)}
    </div>
  `;
}
