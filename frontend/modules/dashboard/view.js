/**
 * Pure Seline HTML view builders and data model computation for /dashboard.
 * Zero structural emojis; tabular-nums applied on all numerical readouts.
 */

import {
  escapeHtml,
  fmtCompactVN,
  fmtCurrency,
  fmtPercent,
  fmtVN,
  formatDateTimeRangeLabel
} from "../../core/format.js";
import { sliceProjectForWindow } from "../../core/store.js";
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
  const slicer = typeof uiState.sliceFn === "function" ? uiState.sliceFn : sliceProjectForWindow;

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
          <div class="caption-text">KHỞI TẠO KHÔNG GIAN LÀM VIỆC</div>
          <h1 class="page-title" style="margin-top: 8px;">Chào mừng đến với Seline Ads Monitor</h1>
          <p class="muted-text" style="margin-top: 10px; font-size: 13.5px; line-height: 1.6;">
            ${
              hasAccounts
                ? `Bạn đã kết nối ${fmtVN(accountsCount)} tài khoản Meta Ads. Hãy tạo dự án đầu tiên để bắt đầu theo dõi chi phí, tin nhắn và xuất báo cáo PDF A4.`
                : "Hệ thống chưa có dự án nào. Hãy thêm tài khoản Meta Ads (Cookie hoặc Token EAAG), tạo dự án và chọn kỳ phân tích để hiển thị bảng điều khiển."
            }
          </p>

          <div class="dashboard-empty-actions">
            <button type="button" class="btn-outline-cyan" data-dash-action="add-account">
              ${icon("plus", 15)}
              <span>+ Thêm tài khoản Ads</span>
            </button>
            <button type="button" class="btn-ghost" data-dash-action="add-project">
              ${icon("folder", 15)}
              <span>+ Tạo dự án mới</span>
            </button>
            <button type="button" class="btn-ghost" data-dash-action="open-guide">
              ${icon("help", 15)}
              <span>? Hướng dẫn</span>
            </button>
          </div>
        </div>

        <div class="dashboard-empty-steps">
          <div class="guide-step-card">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="step-number-badge">1</span>
              <strong style="font-size: 13px; color: var(--color-ink-black);">Thêm tài khoản Ads</strong>
            </div>
            <p class="muted-text">Nhập Cookie phiên trình duyệt hoặc Token EAAG để kết nối Read-Only tới Meta Ads Manager.</p>
          </div>
          <div class="guide-step-card">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="step-number-badge">2</span>
              <strong style="font-size: 13px; color: var(--color-ink-black);">Tạo dự án &amp; nối tài khoản</strong>
            </div>
            <p class="muted-text">Gắn mỗi khách hàng thành một dự án riêng để theo dõi chi phí, CP/KQ và biểu đồ tiến độ.</p>
          </div>
          <div class="guide-step-card">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="step-number-badge">3</span>
              <strong style="font-size: 13px; color: var(--color-ink-black);">Quét số liệu &amp; Xuất PDF</strong>
            </div>
            <p class="muted-text">Cập nhật số liệu 3 tầng tự động và xuất báo cáo A4 lẻ hoặc gói ZIP hàng loạt.</p>
          </div>
        </div>
      </section>
    </div>
  `;
}

function renderSystemKpiCardsHtml(totals, daysCount) {
  const cards = [
    {
      label: "Chi phí hệ thống",
      value: fmtCurrency(totals.spend),
      footerLeft: `${fmtVN(totals.spendingProjectsCount)}/${fmtVN(totals.projectCount)} dự án có chi phí`,
      footerRight: `${daysCount} ngày`
    },
    {
      label: "Tin nhắn",
      value: fmtVN(totals.messages),
      footerLeft: `${fmtVN(totals.activeAdSetCount)}/${fmtVN(totals.totalAdSetCount)} nhóm QC chạy`,
      footerRight: totals.orders > 0 ? `${fmtVN(totals.orders)} đơn` : "Kết quả"
    },
    {
      label: "CP/KQ TB",
      value: totals.cpr > 0 ? fmtCurrency(totals.cpr) : "—",
      footerLeft: "Chi phí / Tin nhắn",
      footerRight: totals.messages > 0 ? "Toàn hệ thống" : "Chưa có KQ"
    },
    {
      label: "GMV / ROAS",
      value: fmtCurrency(totals.gmv),
      footerLeft: `ROAS ${totals.roas}x`,
      footerRight: `${fmtVN(totals.orders)} đơn hàng`
    },
    {
      label: "Tương tác",
      value: fmtVN(totals.engagement),
      footerLeft: `CPC TB ${totals.avgCpc > 0 ? fmtCurrency(totals.avgCpc) : "—"}`,
      footerRight: `CTR ${totals.avgCtr}%`
    },
    {
      label: "Tiếp cận",
      value: fmtVN(totals.reach),
      footerLeft: `Hiển thị ${fmtCompactVN(totals.impressions)}`,
      footerRight: `CPM ${totals.avgCpm > 0 ? fmtCurrency(totals.avgCpm) : "—"}`
    }
  ];

  return `
    <section class="kpi-grid" aria-label="Chỉ số tổng hợp toàn hệ thống">
      ${cards
        .map(
          (c) => `
        <article class="kpi-card">
          <div class="kpi-header">
            <span class="kpi-label">${escapeHtml(c.label)}</span>
          </div>
          <div class="kpi-value num">${escapeHtml(c.value)}</div>
          <div class="kpi-footer">
            <span>${escapeHtml(c.footerLeft)}</span>
            <span class="num">${escapeHtml(c.footerRight)}</span>
          </div>
        </article>
      `
        )
        .join("")}
    </section>
  `;
}

function renderPacingRowsHtml(pacingRows) {
  if (!pacingRows || pacingRows.length === 0) {
    return `<div class="muted-text" style="padding: 8px 0;">Chưa có dữ liệu dự án để tính tiến độ ngân sách.</div>`;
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
            <span class="status-tag ${pillCls}" style="padding: 1px 7px; font-size: 10.5px;">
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
  const { projectCombo, dailyTrend, healthAndPacing } = model.chartData;
  const a2Metric = uiState.a2Metric === "cpr" ? "cpr" : "messages";
  const a2Limit = uiState.a2Limit === 0 ? 0 : 10;
  const showLimitToggle = model.slicedProjects.length > 10;
  const hc = healthAndPacing.healthCounts;
  const isSingleDay = dailyTrend.mode === "single_day";

  return `
    <section class="charts-grid-2x2" aria-label="Biểu đồ phân tích hệ thống">
      <!-- A1: Spend Share Donut -->
      <article class="chart-card">
        <div class="chart-card-header">
          <div>
            <h2 class="chart-card-title">A1. Phân bổ Tỷ trọng Chi phí theo Dự án</h2>
            <p class="chart-card-sub">Top 6 dự án chi tiêu cao nhất; nhấp lát cắt để mở chi tiết dự án</p>
          </div>
          <span class="status-tag num">${fmtVN(model.systemTotals.spendingProjectsCount)} dự án chi tiêu</span>
        </div>
        <div id="dash-chart-a1" class="dashboard-chart-canvas"></div>
      </article>

      <!-- A2: Project Comparison Combo -->
      <article class="chart-card">
        <div class="chart-card-header">
          <div>
            <h2 class="chart-card-title">A2. Tương quan Chi phí &amp; ${a2Metric === "cpr" ? "CP/KQ" : "Tin nhắn"} giữa các Dự án</h2>
            <p class="chart-card-sub">Cột Chi phí (trái) kết hợp đường ${a2Metric === "cpr" ? "CP/KQ" : "Tin nhắn"} (phải)</p>
          </div>
          <div class="chart-card-controls">
            <div class="tab-pill-group" role="group" aria-label="Chỉ số đường A2">
              <button type="button" class="tab-pill sm ${a2Metric === "messages" ? "active" : ""}" data-dash-action="set-a2-metric" data-metric="messages">Tin nhắn</button>
              <button type="button" class="tab-pill sm ${a2Metric === "cpr" ? "active" : ""}" data-dash-action="set-a2-metric" data-metric="cpr">CP/KQ</button>
            </div>
            ${
              showLimitToggle
                ? `
              <div class="tab-pill-group" role="group" aria-label="Giới hạn số dự án A2">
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

      <!-- A3: System Daily Trend or Single-day Fallback -->
      <article class="chart-card">
        <div class="chart-card-header">
          <div>
            <h2 class="chart-card-title">A3. ${isSingleDay ? "Xếp hạng Chi tiêu &amp; Tin nhắn trong Ngày" : "Xu hướng Chi tiêu &amp; Tin nhắn Toàn hệ thống"}</h2>
            <p class="chart-card-sub">${isSingleDay ? "Kỳ lọc 1 ngày — đối chiếu nhanh các dự án theo chi phí và tin nhắn" : "Cộng gộp số liệu theo ngày trên toàn bộ dự án trong kỳ"}</p>
          </div>
          <span class="status-tag ${isSingleDay ? "cyan" : ""}">${isSingleDay ? "Chế độ 1 ngày" : "Theo ngày"}</span>
        </div>
        <div id="dash-chart-a3" class="dashboard-chart-canvas"></div>
      </article>

      <!-- A4: AdSet Health Stacked Bar + Daily Budget Pacing -->
      <article class="chart-card">
        <div class="chart-card-header">
          <div>
            <h2 class="chart-card-title">A4. Sức khỏe Nhóm QC &amp; Tiến độ Ngân sách Ngày</h2>
            <p class="chart-card-sub">Phân loại 4 trạng thái nhóm quảng cáo &amp; nhịp chi tiêu TB/ngày (${model.daysCount} ngày)</p>
          </div>
          <span class="status-tag num">${fmtVN(hc.total)} nhóm QC</span>
        </div>
        <div id="dash-chart-a4-health" class="dashboard-health-canvas"></div>
        <div class="health-counts-strip">
          <div class="health-count-chip">
            <span style="display:inline-flex;align-items:center;gap:5px;"><span class="status-dot ok"></span>Hiệu quả</span>
            <strong>${fmtVN(hc.effective)}</strong>
          </div>
          <div class="health-count-chip">
            <span style="display:inline-flex;align-items:center;gap:5px;"><span class="status-dot cyan"></span>Chưa ra tin</span>
            <strong>${fmtVN(hc.noMessages)}</strong>
          </div>
          <div class="health-count-chip">
            <span style="display:inline-flex;align-items:center;gap:5px;"><span class="status-dot err"></span>Lỗi TT/PP</span>
            <strong>${fmtVN(hc.issue)}</strong>
          </div>
          <div class="health-count-chip">
            <span style="display:inline-flex;align-items:center;gap:5px;"><span class="status-dot"></span>Đang tắt</span>
            <strong>${fmtVN(hc.paused)}</strong>
          </div>
        </div>
        <div class="pacing-section">
          <div class="pacing-section-head">
            <span class="caption-text">TIẾN ĐỘ NGÂN SÁCH NGÀY THEO DỰ ÁN</span>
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
          ? `<span class="status-tag err" style="padding: 1px 7px; font-size: 10.5px;">${fmtVN(r.issueAdSets)} lỗi PP</span>`
          : "";

      return `
        <tr class="dashboard-project-row" data-dash-row-project="${escapeHtml(r.id)}">
          <td>
            <button type="button" class="dashboard-project-name-btn" data-dash-action="open-project" data-project-id="${escapeHtml(r.id)}">
              <span>${escapeHtml(r.name)}</span>
            </button>
            <div class="muted-text" style="display: flex; align-items: center; gap: 6px; margin-top: 2px;">
              <span class="status-dot ${accDotCls}" aria-hidden="true"></span>
              <span>${escapeHtml(r.accountName)}</span>
            </div>
          </td>
          <td class="num">
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
              <span>${fmtVN(r.activeAdSets)}/${fmtVN(r.totalAdSets)}</span>
              ${issueBadge}
            </div>
          </td>
          <td class="text-right num" style="font-weight: 600;">${fmtCurrency(r.spend)}</td>
          <td class="text-right num">${fmtVN(r.messages)}</td>
          <td class="text-right num">${r.cpr > 0 ? fmtCurrency(r.cpr) : "—"}</td>
          <td class="text-right num">
            <div>${fmtCurrency(r.gmv)}</div>
            <div class="muted-text">${r.roas}x</div>
          </td>
          <td class="text-right num">${fmtVN(r.engagement)}</td>
          <td class="text-right num">${fmtVN(r.reach)}</td>
          <td class="text-right">
            <div style="display: inline-flex; gap: 6px; flex-wrap: nowrap;">
              <button type="button" class="btn-ghost btn-sm" data-dash-action="open-project" data-project-id="${escapeHtml(r.id)}">
                ${icon("eye", 13)}
                <span>Chi tiết</span>
              </button>
              <button type="button" class="btn-outline-cyan btn-sm" data-dash-action="open-reports" data-project-id="${escapeHtml(r.id)}">
                ${icon("file-text", 13)}
                <span>PDF</span>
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
          <div class="caption-text">XẾP HẠNG &amp; ĐỐI CHIẾU HIỆU QUẢ</div>
          <h2 class="subheading" style="margin-top: 3px;">Bảng So sánh Dự án (${fmtVN(projectRows.length)})</h2>
        </div>
        <span class="muted-text">Nhấp vào một dự án để đi sâu vào biểu đồ &amp; từng nhóm quảng cáo</span>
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

function renderOperationalInsightsHtml(operational) {
  const highlights = (operational?.highlights || []).slice(0, 8);
  const alerts = (operational?.alerts || []).slice(0, 8);

  const highlightsHtml =
    highlights.length > 0
      ? highlights
          .map(
            (item) => `
          <div class="insight-row">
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

  const alertsHtml =
    alerts.length > 0
      ? alerts
          .map((item) => {
            const dotCls = item.severity === "high" ? "err" : item.severity === "medium" ? "warn" : "";
            const pillCls = item.severity === "high" ? "err" : item.severity === "medium" ? "warn" : "paused";
            return `
              <div class="insight-row">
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

  return `
    <section class="two-col-grid" aria-label="Điểm sáng và Cảnh báo vận hành">
      <article class="flat-card shadowless">
        <div class="insight-card-header">
          <div class="insight-title-group">
            ${icon("trending-up", 16)}
            <div>
              <h2 class="subheading">Điểm sáng Vận hành</h2>
              <p class="muted-text">Nhóm quảng cáo mang lại tin nhắn, ROAS hoặc tương tác tốt</p>
            </div>
          </div>
          <span class="status-tag ok num">${fmtVN(operational?.highlights?.length || 0)} nhóm</span>
        </div>
        <div class="insight-list">
          ${highlightsHtml}
        </div>
      </article>

      <article class="flat-card shadowless">
        <div class="insight-card-header">
          <div class="insight-title-group">
            ${icon("alert", 16)}
            <div>
              <h2 class="subheading">Cảnh báo Vận hành</h2>
              <p class="muted-text">Nhóm lỗi thanh toán, CP/KQ vượt ngưỡng hoặc tiêu tiền chưa ra kết quả</p>
            </div>
          </div>
          <span class="status-tag ${(operational?.alerts?.length || 0) > 0 ? "err" : "ok"} num">${fmtVN(operational?.alerts?.length || 0)} cảnh báo</span>
        </div>
        <div class="insight-list">
          ${alertsHtml}
        </div>
      </article>
    </section>
  `;
}

/**
 * Pure dashboard HTML builder: renders calm Empty Onboarding State when projects.length === 0,
 * or full Seline Executive Dashboard (KPI strip, A1-A4 charts grid, comparison table, operational insights).
 */
export function renderDashboardView({ state = {}, filter = {}, uiState = {}, model = null } = {}) {
  const projects = Array.isArray(state.projects) ? state.projects : [];
  const accounts = Array.isArray(state.accounts) ? state.accounts : [];

  if (projects.length === 0) {
    return renderDashboardEmptyView({ accountsCount: accounts.length });
  }

  const computed = model || computeDashboardModel(state, filter, uiState);
  const { onlyActive, systemTotals, projectRows, operational, daysCount } = computed;
  const windowLabel = formatDateTimeRangeLabel(
    filter.startDate || "",
    filter.startTime || "00:00",
    filter.endDate || "",
    filter.endTime || "23:59"
  );

  return `
    <div class="dashboard-module">
      <div class="dashboard-header-row">
        <div>
          <div class="caption-text">TỔNG QUAN ĐIỀU HÀNH ĐA DỰ ÁN</div>
          <h1 class="page-title" style="margin-top: 4px;">Bảng điều khiển Hệ thống</h1>
        </div>
        <div class="dashboard-quick-actions">
          <button type="button" class="btn-outline-cyan btn-sm" data-dash-action="open-report-picker">
            ${icon("file-text", 14)}
            <span>Chọn dự án báo cáo</span>
          </button>
          <button type="button" class="btn-ghost btn-sm" data-dash-action="open-create-batch">
            ${icon("package", 14)}
            <span>Báo cáo hàng loạt</span>
          </button>
        </div>
      </div>

      <div class="dashboard-scope-bar">
        <div class="dashboard-scope-left">
          <span class="caption-text">PHẠM VI LỌC:</span>
          <div class="tab-pill-group" role="group" aria-label="Bộ lọc trạng thái nhóm quảng cáo">
            <button type="button" class="tab-pill sm ${onlyActive ? "active" : ""}" data-dash-action="set-activity" data-activity="active_only">
              Chỉ nhóm đang hoạt động
            </button>
            <button type="button" class="tab-pill sm ${!onlyActive ? "active" : ""}" data-dash-action="set-activity" data-activity="all">
              Tất cả nhóm QC
            </button>
          </div>
        </div>
        <div class="dashboard-scope-meta">
          <span>${fmtVN(systemTotals.projectCount)} dự án · ${fmtVN(systemTotals.accountCount)} TK Ads</span>
          <span>·</span>
          <span>Kỳ: ${escapeHtml(windowLabel)}</span>
        </div>
      </div>

      ${renderSystemKpiCardsHtml(systemTotals, daysCount)}
      ${renderChartsGridHtml(computed, uiState)}
      ${renderProjectsComparisonTableHtml(projectRows, systemTotals)}
      ${renderOperationalInsightsHtml(operational)}
    </div>
  `;
}
