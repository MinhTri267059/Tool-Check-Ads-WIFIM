/**
 * Pure Seline HTML view builders for /projects/:id (Header, 4-5 Calm KPIs,
 * 12-col Asymmetric Bento Charts, AdSet/Ad Table with 7/14 Column Dropdown &
 * Stacked Cells, and Unified Tabbed Campaign Rollup / Sync Logs Card).
 * Zero structural emojis; tabular-nums applied on all numerical elements.
 */

import {
  calcDeltaPercent,
  escapeHtml,
  fmtPercent,
  fmtVN,
  formatDateTimeRangeLabel
} from "../../core/format.js";
import { store } from "../../core/store.js";
import {
  buildCacheCoverageBannerHtml,
  summarizeCoverageAcrossProjects
} from "../../shared/cache-banner.js";
import {
  computeTotalsFromAdGroups,
  getAdItemAdSetKey,
  getAdItemDisplayName,
  isActiveCampaignRow,
  isBillingOrDeliveryIssueRow,
  rollupAdGroupsByAdSet
} from "../../shared/adgroups.js";
import { icon } from "../../shared/icons.js";

export const DEFAULT_VISIBLE_COLS = {
  campaign: false,
  attribution: false,
  budget: true,
  messages: true,
  gmv: false,
  roas: false,
  engagement: false,
  reach: true,
  impressions: false,
  cpc: true,
  ctr: true,
  cpm: false,
  spend: true,
  cpr: true
};

export const COL_DEFINITIONS = [
  { key: "campaign", label: "Chiến dịch" },
  { key: "attribution", label: "Ghi nhận / Loại KQ" },
  { key: "budget", label: "Ngân sách" },
  { key: "messages", label: "Tin nhắn" },
  { key: "gmv", label: "GMV (VNĐ)" },
  { key: "roas", label: "ROAS" },
  { key: "engagement", label: "Tương tác" },
  { key: "reach", label: "Tiếp cận" },
  { key: "impressions", label: "Hiển thị" },
  { key: "cpc", label: "CPC" },
  { key: "ctr", label: "CTR" },
  { key: "cpm", label: "CPM" },
  { key: "spend", label: "Chi phí" },
  { key: "cpr", label: "CP/KQ" }
];

function renderDeltaPill(curr, prev, { inverted = false, neutral = false } = {}) {
  const delta = calcDeltaPercent(curr, prev);
  if (delta === null) {
    return `<span class="delta-pill neutral">—</span>`;
  }
  if (delta === 0) {
    return `<span class="delta-pill neutral">0,0%</span>`;
  }

  const sign = delta > 0 ? "+" : "";
  const formatted = `${sign}${delta.toFixed(1).replace(".", ",")}%`;

  let tone = "neutral";
  if (!neutral) {
    if (inverted) {
      tone = delta < 0 ? "positive" : "negative";
    } else {
      tone = delta > 0 ? "positive" : "negative";
    }
  }

  return `<span class="delta-pill ${tone}" title="So với kỳ đối chiếu (${fmtVN(prev)})">${formatted}</span>`;
}

function renderStatusTagHtml(row) {
  const isIssue = isBillingOrDeliveryIssueRow(row);
  const delivery = String(row?.delivery || "");
  if (isIssue) {
    return `
      <span class="status-tag err">
        <span class="status-dot err" aria-hidden="true"></span>
        <span>${escapeHtml(delivery || "Lỗi thanh toán")}</span>
      </span>
    `;
  }
  if (row?.status === "active") {
    return `
      <span class="status-tag active">
        <span class="status-dot ok" aria-hidden="true"></span>
        <span>${escapeHtml(delivery || "Đang hoạt động")}</span>
      </span>
    `;
  }
  if (row?.status === "review") {
    return `
      <span class="status-tag warn">
        <span class="status-dot warn" aria-hidden="true"></span>
        <span>${escapeHtml(delivery || "Đang xét duyệt")}</span>
      </span>
    `;
  }
  return `
    <span class="status-tag paused">
      <span class="status-dot" aria-hidden="true"></span>
      <span>${escapeHtml(delivery || (row?.status === "completed" ? "Đã hoàn tất" : "Đang tắt"))}</span>
    </span>
  `;
}

function classifyRowPerformance(row, avgCpr) {
  const spendNum = Number(row?.spend) || 0;
  const msgNum = Number(row?.messages) || 0;
  const gmvNum = Number(row?.gmv) || 0;
  const engNum = Number(row?.engagement) || 0;
  const reachNum = Number(row?.reach) || 0;
  const cpcNum = Number(row?.cpc) || 0;
  const ctrNum = Number(row?.ctr) || 0;
  const cpmNum = Number(row?.cpm) || 0;
  const cprNum = msgNum > 0 ? Math.round(spendNum / msgNum) : 0;

  const hasIssue = isBillingOrDeliveryIssueRow(row);
  if (hasIssue) {
    return { cls: "row-negative", pill: "" };
  }

  const isPositive =
    spendNum > 0 &&
    ((msgNum >= 1 && (avgCpr <= 0 || cprNum <= avgCpr * 1.35)) ||
      gmvNum > 0 ||
      (engNum >= 25 && (ctrNum >= 2.0 || (cpcNum > 0 && cpcNum <= 3000))) ||
      (reachNum >= 5000 && cpmNum > 0 && cpmNum <= 8000 && cpcNum <= 3500));

  if (isPositive) {
    return {
      cls: "row-positive",
      pill: `<span class="delta-pill positive">Hiệu quả tốt</span>`
    };
  }

  const isNegative =
    spendNum === 0 ||
    (msgNum > 0 && avgCpr > 0 && cprNum > avgCpr * 1.35) ||
    (spendNum > 15000 && msgNum === 0 && gmvNum === 0 && (cpcNum >= 5000 || ctrNum < 0.25));

  if (isNegative) {
    const label = spendNum === 0 ? "0đ chi tiêu" : "Cần tối ưu";
    return {
      cls: "row-negative",
      pill: `<span class="delta-pill negative">${label}</span>`
    };
  }

  return { cls: "", pill: "" };
}

export function computeProjectComparisonSummary(project, { onlyActive = true } = {}) {
  const rawRows = Array.isArray(project?.adGroups) ? project.adGroups : [];
  const scopedRaw = onlyActive ? rawRows.filter(isActiveCampaignRow) : rawRows;
  const rolled = rollupAdGroupsByAdSet(scopedRaw, {
    id: project?.id || "",
    name: project?.name || "",
    accountId: project?.accountId || ""
  });
  const totals = computeTotalsFromAdGroups(rolled);

  let prevSpend = 0;
  let prevMessages = 0;
  let prevGmv = 0;
  let prevEngagement = 0;
  let prevReach = 0;
  let prevImpressions = 0;

  for (const g of scopedRaw) {
    if (!g || g.includeInReport === false) continue;
    prevSpend += Number(g.prevSpend) || 0;
    prevMessages += Number(g.prevMessages) || 0;
    prevGmv += Number(g.prevGmv) || 0;
    prevEngagement += Number(g.prevEngagement) || 0;
    prevReach += Number(g.prevReach) || 0;
    prevImpressions += Number(g.prevImpressions) || 0;
  }

  const pm = project?.prevMetrics || {};
  const hasRowPrev =
    prevSpend > 0 ||
    prevMessages > 0 ||
    prevGmv > 0 ||
    prevEngagement > 0 ||
    prevReach > 0 ||
    prevImpressions > 0;

  if (!hasRowPrev && !project?._isWindowSlice) {
    prevSpend = Number(pm.spend) || 0;
    prevMessages = Number(pm.messages) || 0;
    prevGmv = Number(pm.gmv) || 0;
    prevEngagement = Number(pm.engagement) || 0;
    prevReach = Number(pm.reach) || 0;
    prevImpressions = Number(pm.impressions) || 0;
  }

  const prevCpr = prevMessages > 0 ? Math.round(prevSpend / prevMessages) : 0;

  return {
    totals,
    prev: {
      spend: prevSpend,
      messages: prevMessages,
      gmv: prevGmv,
      engagement: prevEngagement,
      reach: prevReach,
      impressions: prevImpressions,
      cpr: prevCpr
    }
  };
}

function renderHeaderHtml({ project, linkedAccount }) {
  const dateRangeLabel =
    project.dateRange ||
    formatDateTimeRangeLabel(
      project.startDate || "",
      project.startTime || "00:00",
      project.endDate || "",
      project.endTime || "23:59"
    );

  let linkedBadgeHtml = "";
  if (linkedAccount) {
    const isExpired = linkedAccount.status === "expired" || linkedAccount.status === "warning";
    const authLabel = linkedAccount.authMethod === "cookie" ? "Cookie" : "OAuth";
    linkedBadgeHtml = `
      <span class="status-tag ${isExpired ? "err" : "ok"}">
        <span class="status-dot ${isExpired ? "err" : "ok"}" aria-hidden="true"></span>
        <span>${escapeHtml(linkedAccount.name)} (${escapeHtml(linkedAccount.id)} · ${authLabel})</span>
      </span>
    `;
  } else {
    linkedBadgeHtml = `
      <span class="status-tag err">
        <span class="status-dot err" aria-hidden="true"></span>
        <span>Chưa nối TK Ads (${escapeHtml(project.accountId || "—")})</span>
      </span>
    `;
  }

  const sliceBadge = project._isWindowSlice
    ? `<span class="status-tag">Lọc cục bộ theo kỳ</span>`
    : "";

  return `
    <section class="pd-header-card">
      <div class="pd-header-main">
        <div class="pd-title-block">
          <div class="pd-title-row">
            <h1 class="page-title">${escapeHtml(project.name)}</h1>
            ${linkedBadgeHtml}
            ${sliceBadge}
          </div>
          <div class="pd-meta-row num">
            <span>Kỳ: <strong>${escapeHtml(dateRangeLabel)}</strong></span>
            <span>·</span>
            <span>Cập nhật: <strong>${escapeHtml(project.lastUpdated || "Chưa quét")}</strong></span>
            <span>·</span>
            <span>Trạng thái: <strong>${escapeHtml(project.DraftStatus || "Mới")}</strong></span>
          </div>
        </div>

        <div class="pd-header-actions">
          <button type="button" class="btn-ghost btn-sm" data-pd-action="export-pdf">Xuất báo cáo PDF</button>
          <button type="button" class="btn-ghost btn-sm" data-pd-action="import-csv">Nhập CSV</button>
          <input type="file" id="pd-csv-file-input" accept=".csv,.tsv,.txt,.json" hidden />
          <button type="button" class="btn-ghost btn-sm" data-pd-action="add-adgroup">Thêm dòng QC</button>
          <button type="button" class="btn-ghost btn-sm" data-pd-action="add-daily">Thêm dòng ngày</button>
          <button type="button" class="btn-ghost btn-sm" data-pd-action="link-account">Đổi TK Ads</button>
        </div>
      </div>
    </section>
  `;
}

function renderActivityStripHtml({ project, activityFilter }) {
  const rawRows = Array.isArray(project.adGroups) ? project.adGroups : [];
  const allRolled = rollupAdGroupsByAdSet(rawRows, { id: project.id, name: project.name });
  const activeRolledCount = allRolled.filter(isActiveCampaignRow).length;
  const campCount = new Set(rawRows.map((g) => g?.campaignId || g?.campaignName).filter(Boolean)).size;

  return `
    <div class="scope-switcher-bar compact">
      <div class="pd-scope-left">
        <span class="muted-text" style="font-weight: 500;">Phạm vi Nhóm QC:</span>
        <button type="button" class="scope-pill ${activityFilter === "active_only" ? "active" : ""}" data-pd-action="set-activity" data-activity="active_only">
          <span class="status-dot ok" aria-hidden="true"></span>
          <span>Đang hoạt động</span>
          <span class="scope-pill-meta num">(${activeRolledCount})</span>
        </button>
        <button type="button" class="scope-pill ${activityFilter === "all" ? "active" : ""}" data-pd-action="set-activity" data-activity="all">
          <span>Tất cả</span>
          <span class="scope-pill-meta num">(${allRolled.length})</span>
        </button>
      </div>
      <div class="pd-scope-right muted-text num">
        <span>${campCount} chiến dịch · ${allRolled.length} nhóm QC · ${rawRows.length} bài QC</span>
      </div>
    </div>
  `;
}

function renderKpiGridHtml(summary, frequency) {
  const { totals, prev } = summary;
  const freqStr = frequency > 0 ? frequency.toFixed(2).replace(".", ",") : "—";
  const hasGmv = totals.gmv > 0 || prev.gmv > 0;

  const cards = [
    {
      label: "Chi phí đã chạy",
      value: `${fmtVN(totals.spend)}đ`,
      badge: renderDeltaPill(totals.spend, prev.spend, { neutral: true }),
      subline: `Kỳ trước: ${fmtVN(prev.spend)}đ · CPM: ${totals.avgCpm > 0 ? `${fmtVN(totals.avgCpm)}đ` : "—"}`
    },
    {
      label: "Tin nhắn",
      value: fmtVN(totals.messages),
      badge: renderDeltaPill(totals.messages, prev.messages),
      subline: `Kỳ trước: ${fmtVN(prev.messages)} · Nhóm in PDF: ${totals.groups.length}`
    },
    {
      label: "CP/KQ",
      value: totals.cpr > 0 ? `${fmtVN(totals.cpr)}đ` : "—",
      badge:
        totals.messages > 0 && prev.cpr > 0
          ? renderDeltaPill(totals.cpr, prev.cpr, { inverted: true })
          : `<span class="delta-pill neutral">—</span>`,
      subline: `Kỳ trước: ${prev.cpr > 0 ? `${fmtVN(prev.cpr)}đ` : "—"} · CPC TB: ${totals.avgCpc > 0 ? `${fmtVN(totals.avgCpc)}đ` : "—"}`
    },
    {
      label: "Tiếp cận & Tần suất",
      value: fmtVN(totals.reach),
      badge: renderDeltaPill(totals.reach, prev.reach),
      subline: `Tần suất: ${freqStr} · CTR: ${String(totals.avgCtr).replace(".", ",")}%`
    }
  ];

  if (hasGmv) {
    cards.push({
      label: "GMV & ROAS",
      value: `${fmtVN(totals.gmv)}đ`,
      badge: renderDeltaPill(totals.gmv, prev.gmv),
      subline: `ROAS: ${totals.roas}x · Kỳ trước: ${fmtVN(prev.gmv)}đ`
    });
  }

  const gridColsClass = hasGmv ? "xl:grid-cols-5" : "xl:grid-cols-4";

  return `
    <section class="grid grid-cols-1 sm:grid-cols-2 ${gridColsClass} gap-4" aria-label="Chỉ số tổng hợp dự án">
      ${cards
        .map(
          (c) => `
        <article class="kpi-card">
          <div class="kpi-header">
            <span class="kpi-label">${escapeHtml(c.label)}</span>
            ${c.badge}
          </div>
          <div class="kpi-value num">${escapeHtml(c.value)}</div>
          <div class="kpi-subline num">${escapeHtml(c.subline)}</div>
        </article>
      `
        )
        .join("")}
    </section>
  `;
}

function getFatigueBadge(b3Result) {
  const freq = Number(b3Result?.frequency) || 0;
  const freqStr = freq > 0 ? freq.toFixed(2).replace(".", ",") : "0,00";
  const level = b3Result?.fatigueLevel || "empty";
  const label = b3Result?.fatigueLabel || "Chưa có dữ liệu tiếp cận";

  if (level === "fresh") {
    return `<span class="status-tag ok num"><span class="status-dot ok" aria-hidden="true"></span><span>Tần suất ${freqStr} · ${escapeHtml(label)}</span></span>`;
  }
  if (level === "watch") {
    return `<span class="status-tag warn num"><span class="status-dot warn" aria-hidden="true"></span><span>Tần suất ${freqStr} · ${escapeHtml(label)}</span></span>`;
  }
  if (level === "high") {
    return `<span class="status-tag err num"><span class="status-dot err" aria-hidden="true"></span><span>Tần suất ${freqStr} · ${escapeHtml(label)}</span></span>`;
  }
  return `<span class="status-tag paused"><span class="status-dot" aria-hidden="true"></span><span>${escapeHtml(label)}</span></span>`;
}

function renderChartsGridHtml({ b1Mode, b1Metric, b1GranularityLabel = "", b2Level, b3Result, b4Result }) {
  const b1Title =
    b1Mode === "single_day_compare"
      ? "So sánh 1 ngày: Kỳ này vs Kỳ đối chiếu"
      : "Diễn biến Chi phí & Hiệu quả";
  const b1Sub =
    b1Mode === "single_day_compare"
      ? "Kỳ chỉ có 1 mốc ngày — tự động đối chiếu 4 chỉ số cốt lõi"
      : "Cột chi phí theo ngày kết hợp đường chỉ số hiệu quả";

  const b1RightControl =
    b1Mode === "single_day_compare"
      ? `<span class="status-tag">${escapeHtml(b1GranularityLabel || "Chế độ 1 ngày")}</span>`
      : `
        <div class="flex items-center gap-2 flex-wrap">
          ${b1GranularityLabel ? `<span class="status-tag">${escapeHtml(b1GranularityLabel)}</span>` : ""}
          <div class="tab-pill-group" role="group" aria-label="Chỉ số đường trục phải">
            <button type="button" class="tab-pill sm ${b1Metric === "messages" ? "active" : ""}" data-pd-b1-metric="messages">Tin nhắn</button>
            <button type="button" class="tab-pill sm ${b1Metric === "cpr" ? "active" : ""}" data-pd-b1-metric="cpr">CP/KQ</button>
            <button type="button" class="tab-pill sm ${b1Metric === "cpc" ? "active" : ""}" data-pd-b1-metric="cpc">CPC</button>
          </div>
        </div>
      `;

  return `
    <section class="grid grid-cols-1 xl:grid-cols-12 gap-4" id="pd-charts-grid" aria-label="Biểu đồ chẩn đoán dự án">
      <article class="chart-card xl:col-span-8">
        <div class="chart-card-header">
          <div>
            <h2 class="chart-card-title" id="pd-b1-title">${escapeHtml(b1Title)}</h2>
            <div class="chart-card-sub" id="pd-b1-sub">${escapeHtml(b1Sub)}</div>
          </div>
          <div id="pd-b1-controls">${b1RightControl}</div>
        </div>
        <div id="pd-chart-b1" class="chart-canvas"></div>
      </article>

      <article class="chart-card xl:col-span-4">
        <div class="chart-card-header">
          <div>
            <h2 class="chart-card-title">Phễu Chuyển đổi &amp; Tần suất</h2>
            <div class="chart-card-sub">Hiển thị → Tiếp cận → Tương tác → Tin nhắn</div>
          </div>
          <div id="pd-b3-fatigue">${getFatigueBadge(b3Result)}</div>
        </div>
        <div id="pd-chart-b3" class="chart-canvas"></div>
      </article>

      <article class="chart-card xl:col-span-7">
        <div class="chart-card-header">
          <div>
            <h2 class="chart-card-title">Tỷ trọng Đóng góp Chi phí &amp; Tin nhắn</h2>
            <div class="chart-card-sub" id="pd-b2-sub">Top 8 ${b2Level === "ad" ? "Bài quảng cáo" : "Nhóm quảng cáo"} có chi tiêu cao nhất</div>
          </div>
          <div class="tab-pill-group" role="group" aria-label="Cấp độ đóng góp">
            <button type="button" class="tab-pill sm ${b2Level === "adset" ? "active" : ""}" data-pd-b2-level="adset">Theo Nhóm QC</button>
            <button type="button" class="tab-pill sm ${b2Level === "ad" ? "active" : ""}" data-pd-b2-level="ad">Theo Bài QC</button>
          </div>
        </div>
        <div id="pd-chart-b2" class="chart-canvas"></div>
      </article>

      <article class="chart-card xl:col-span-5">
        <div class="chart-card-header">
          <div>
            <h2 class="chart-card-title">Biến động so với Kỳ đối chiếu</h2>
            <div class="chart-card-sub">Ngưỡng màu CP/KQ đảo chiều (giảm là tốt, tăng là cảnh báo)</div>
          </div>
          <span class="status-tag ${b4Result?.hasComparison ? "ok" : "paused"}">
            <span class="status-dot ${b4Result?.hasComparison ? "ok" : ""}" aria-hidden="true"></span>
            <span>${b4Result?.hasComparison ? "Đã có kỳ đối chiếu" : "Chưa có kỳ đối chiếu"}</span>
          </span>
        </div>
        <div id="pd-chart-b4" class="chart-canvas"></div>
      </article>
    </section>
  `;
}

export function renderAdGroupsTableParts({
  project,
  activityFilter = "active_only",
  tableMode = "adset",
  searchQuery = "",
  statusFilter = "all",
  visibleCols = DEFAULT_VISIBLE_COLS,
  expandedAdSets = new Set()
}) {
  const rawGroups = Array.isArray(project?.adGroups) ? project.adGroups : [];
  const projMeta = {
    id: project?.id || "",
    name: project?.name || "",
    accountId: project?.accountId || ""
  };

  const rolledAll = rollupAdGroupsByAdSet(rawGroups, projMeta);
  const baseRows =
    tableMode === "ad"
      ? rawGroups.map((g) => ({ ...g }))
      : rolledAll;

  const activityFiltered =
    activityFilter === "active_only" ? baseRows.filter(isActiveCampaignRow) : baseRows;

  const q = String(searchQuery || "").trim().toLowerCase();
  const filteredRows = activityFiltered.filter((ag) => {
    if (statusFilter === "active") {
      if (!isActiveCampaignRow(ag)) return false;
    } else if (statusFilter === "issues") {
      if (!isBillingOrDeliveryIssueRow(ag)) return false;
    } else if (statusFilter !== "all" && ag.status !== statusFilter) {
      return false;
    }

    if (q) {
      const childHay = (ag._childAdNames || []).join(" ");
      const hay = `${ag.campaignName || ""} ${ag.adsetName || ""} ${ag.adName || ""} ${ag.name || ""} ${childHay}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const totals = computeTotalsFromAdGroups(filteredRows);
  const avgCpr = totals.cpr || 0;

  const colCount =
    3 + COL_DEFINITIONS.reduce((cnt, c) => cnt + (visibleCols[c.key] ? 1 : 0), 0);

  const theadHtml = `
    <tr>
      <th>Trạng thái</th>
      ${visibleCols.campaign ? `<th>Tên chiến dịch</th>` : ""}
      <th>${tableMode === "ad" ? "Quảng cáo / Nhóm QC" : "Nhóm quảng cáo / Chiến dịch"}</th>
      ${visibleCols.attribution ? `<th>Ghi nhận / Loại KQ</th>` : ""}
      ${visibleCols.budget ? `<th class="text-right">Ngân sách</th>` : ""}
      ${visibleCols.messages ? `<th class="text-right">Tin nhắn</th>` : ""}
      ${visibleCols.gmv ? `<th class="text-right">GMV (VNĐ)</th>` : ""}
      ${visibleCols.roas ? `<th class="text-right">ROAS</th>` : ""}
      ${visibleCols.engagement ? `<th class="text-right">Tương tác</th>` : ""}
      ${visibleCols.reach ? `<th class="text-right">Tiếp cận</th>` : ""}
      ${visibleCols.impressions ? `<th class="text-right">Hiển thị</th>` : ""}
      ${visibleCols.cpc ? `<th class="text-right">CPC</th>` : ""}
      ${visibleCols.ctr ? `<th class="text-right">CTR</th>` : ""}
      ${visibleCols.cpm ? `<th class="text-right">CPM</th>` : ""}
      ${visibleCols.spend ? `<th class="text-right">Chi phí</th>` : ""}
      ${visibleCols.cpr ? `<th class="text-right">CP/KQ</th>` : ""}
      <th class="text-center">Đưa vào PDF</th>
    </tr>
  `;

  let tbodyHtml = "";
  if (filteredRows.length === 0) {
    tbodyHtml = `
      <tr>
        <td colspan="${colCount}" class="text-center" style="padding: 28px; color: var(--color-warm-gray);">
          Chưa có dữ liệu nhóm quảng cáo cho bộ lọc hiện tại. Nhấn <strong>Cập nhật số liệu</strong> trên thanh kỳ hoặc dùng <strong>Nhập CSV</strong> / <strong>Thêm dòng QC</strong>.
        </td>
      </tr>
    `;
  } else {
    const childAdsByAdSetKey = new Map();
    if (tableMode === "adset") {
      for (const g of rawGroups) {
        if (!g) continue;
        const k = getAdItemAdSetKey(g);
        if (!childAdsByAdSetKey.has(k)) childAdsByAdSetKey.set(k, []);
        childAdsByAdSetKey.get(k).push(g);
      }
    }

    const renderDataCells = (row, isChild = false) => {
      const cprText = row.messages > 0 ? `${fmtVN(Math.round(row.spend / row.messages))}đ` : "—";
      const roasText = row.spend > 0 && row.gmv > 0 ? `${(row.gmv / row.spend).toFixed(2)}x` : "—";
      const budgetHtml =
        row.budget && row.budget > 0
          ? `<div class="num font-medium text-ink-black">${fmtVN(row.budget)}đ</div><div class="text-[12px] text-warm-gray">${escapeHtml(row.budgetType || "Hàng ngày")}</div>`
          : `<div class="text-[12px] text-warm-gray">${escapeHtml(row.budgetType || "Ngân sách nhóm QC")}</div>`;

      const spendDeltaPill =
        !project?._isWindowSlice && Number(row.prevSpend) > 0
          ? renderDeltaPill(row.spend, row.prevSpend, { neutral: true })
          : "";

      return `
        ${
          visibleCols.attribution
            ? `<td style="min-width: 150px;">
                <div class="text-[13px] font-medium text-ink-black">${escapeHtml(row.resultType || "Lượt bắt đầu trò chuyện")}</div>
                <div class="text-[12px] text-warm-gray">${escapeHtml(row.attributionSetting || "7 ngày click hoặc 1 ngày xem")}</div>
               </td>`
            : ""
        }
        ${visibleCols.budget ? `<td class="text-right" style="min-width: 115px;">${isChild ? "—" : budgetHtml}</td>` : ""}
        ${visibleCols.messages ? `<td class="text-right num font-medium">${row.messages > 0 ? fmtVN(row.messages) : "0"}</td>` : ""}
        ${visibleCols.gmv ? `<td class="text-right num">${row.gmv > 0 ? `${fmtVN(row.gmv)}đ` : "0đ"}</td>` : ""}
        ${visibleCols.roas ? `<td class="text-right num">${roasText}</td>` : ""}
        ${visibleCols.engagement ? `<td class="text-right num">${row.engagement > 0 ? fmtVN(row.engagement) : "0"}</td>` : ""}
        ${visibleCols.reach ? `<td class="text-right num">${row.reach > 0 ? fmtVN(row.reach) : "0"}</td>` : ""}
        ${visibleCols.impressions ? `<td class="text-right num">${row.impressions > 0 ? fmtVN(row.impressions) : "0"}</td>` : ""}
        ${visibleCols.cpc ? `<td class="text-right num">${row.cpc > 0 ? `${fmtVN(row.cpc)}đ` : "—"}</td>` : ""}
        ${visibleCols.ctr ? `<td class="text-right num" style="white-space: nowrap;">${row.ctr ? fmtPercent(row.ctr, 2) : "—"}</td>` : ""}
        ${visibleCols.cpm ? `<td class="text-right num" style="white-space: nowrap;">${row.cpm ? `${fmtVN(row.cpm)}đ` : "—"}</td>` : ""}
        ${
          visibleCols.spend
            ? `<td class="text-right num">
                <div class="flex flex-col items-end gap-0.5">
                  <strong class="font-semibold">${row.spend > 0 ? `${fmtVN(row.spend)}đ` : "0đ"}</strong>
                  ${spendDeltaPill}
                </div>
               </td>`
            : ""
        }
        ${visibleCols.cpr ? `<td class="text-right num font-medium" style="white-space: nowrap;">${cprText}</td>` : ""}
      `;
    };

    tbodyHtml = filteredRows
      .map((ag) => {
        const perf = classifyRowPerformance(ag, avgCpr);
        const isIncluded = ag.includeInReport !== false;
        const toggleKey = tableMode === "adset" ? (ag._adsetKey || ag.id) : ag.id;
        const toggleScope = tableMode === "adset" ? "adset" : "ad";

        const childAds =
          tableMode === "adset"
            ? childAdsByAdSetKey.get(ag._adsetKey || getAdItemAdSetKey(ag)) || []
            : [];
        const canExpand =
          tableMode === "adset" &&
          (childAds.length > 1 ||
            childAds.some((c) => Boolean(c.adId) || (c.adName && c.adName !== (ag.adsetName || ag.name))));
        const isExpanded = canExpand && expandedAdSets.has(ag._adsetKey);

        const titleHtml =
          tableMode === "ad"
            ? `
              <div class="text-[14px] font-medium text-ink-black">${escapeHtml(getAdItemDisplayName(ag))}</div>
              <div class="text-[13px] text-warm-gray mt-0.5">${escapeHtml(
                ag.adsetName ? `${ag.adsetName} · ${ag.campaignName || "—"}` : ag.campaignName || "—"
              )}</div>
            `
            : `
              <div class="text-[14px] font-medium text-ink-black">${escapeHtml(ag.adsetName || ag.name || "—")}</div>
              <div class="text-[13px] text-warm-gray mt-0.5">${escapeHtml(ag.campaignName || "—")}</div>
              ${
                canExpand
                  ? `
                <div class="pd-child-summary">
                  <button type="button" class="pd-expand-btn" data-pd-action="toggle-expand-adset" data-adset-key="${escapeHtml(ag._adsetKey)}">
                    ${icon(isExpanded ? "chevron-down" : "chevron-right", 12)}
                    <span>${isExpanded ? "Thu gọn" : "Xem"} ${childAds.length} bài QC</span>
                  </button>
                  ${
                    !isExpanded && Array.isArray(ag._childAdNames) && ag._childAdNames.length > 0
                      ? `<span class="truncate" style="max-width: 240px;">${escapeHtml(ag._childAdNames.slice(0, 2).join(", "))}${ag._childAdNames.length > 2 ? "..." : ""}</span>`
                      : ""
                  }
                </div>
              `
                  : ""
              }
            `;

        const mainRowHtml = `
          <tr class="${perf.cls}">
            <td>
              <div class="pd-status-stack">
                ${renderStatusTagHtml(ag)}
                ${perf.pill}
              </div>
            </td>
            ${
              visibleCols.campaign
                ? `<td style="min-width: 170px;" class="font-medium text-ink-black">${escapeHtml(ag.campaignName || "—")}</td>`
                : ""
            }
            <td class="pd-name-cell">${titleHtml}</td>
            ${renderDataCells(ag, false)}
            <td class="text-center">
              <input type="checkbox" ${isIncluded ? "checked" : ""} data-pd-include-key="${escapeHtml(toggleKey)}" data-pd-include-scope="${toggleScope}" aria-label="Đưa ${escapeHtml(ag.name || "nhóm quảng cáo")} vào báo cáo PDF" />
            </td>
          </tr>
        `;

        if (!isExpanded) return mainRowHtml;

        const childrenHtml = childAds
          .map((child) => {
            const childIncluded = child.includeInReport !== false;
            return `
              <tr class="pd-child-row">
                <td>${renderStatusTagHtml(child)}</td>
                ${visibleCols.campaign ? `<td class="muted-text">${escapeHtml(child.campaignName || "—")}</td>` : ""}
                <td class="pd-name-cell">
                  <div class="pd-child-indent">
                    <span class="text-[13px] text-ink-black">${escapeHtml(getAdItemDisplayName(child))}</span>
                  </div>
                </td>
                ${renderDataCells(child, true)}
                <td class="text-center">
                  <input type="checkbox" ${childIncluded ? "checked" : ""} data-pd-include-key="${escapeHtml(child.id)}" data-pd-include-scope="ad" aria-label="Đưa bài ${escapeHtml(getAdItemDisplayName(child))} vào báo cáo PDF" />
                </td>
              </tr>
            `;
          })
          .join("");

        return mainRowHtml + childrenHtml;
      })
      .join("");
  }

  const totalBudget = filteredRows.reduce((sum, g) => sum + (Number(g.budget) || 0), 0);
  const tfootHtml = `
    <tr>
      <td>Tổng (${filteredRows.length} mục · ${totals.groups.length} đưa vào PDF)</td>
      ${visibleCols.campaign ? `<td>—</td>` : ""}
      <td>Kỳ: ${escapeHtml(project?.dateRange || "—")}</td>
      ${visibleCols.attribution ? `<td>—</td>` : ""}
      ${visibleCols.budget ? `<td class="text-right num">${fmtVN(totalBudget)}đ</td>` : ""}
      ${visibleCols.messages ? `<td class="text-right num">${fmtVN(totals.messages)}</td>` : ""}
      ${visibleCols.gmv ? `<td class="text-right num">${fmtVN(totals.gmv)}đ</td>` : ""}
      ${visibleCols.roas ? `<td class="text-right num">${totals.roas}x</td>` : ""}
      ${visibleCols.engagement ? `<td class="text-right num">${fmtVN(totals.engagement)}</td>` : ""}
      ${visibleCols.reach ? `<td class="text-right num">${fmtVN(totals.reach)}</td>` : ""}
      ${visibleCols.impressions ? `<td class="text-right num">${fmtVN(totals.impressions)}</td>` : ""}
      ${visibleCols.cpc ? `<td class="text-right num">${totals.avgCpc > 0 ? `${fmtVN(totals.avgCpc)}đ` : "—"}</td>` : ""}
      ${visibleCols.ctr ? `<td class="text-right num">${String(totals.avgCtr).replace(".", ",")}%</td>` : ""}
      ${visibleCols.cpm ? `<td class="text-right num">${fmtVN(totals.avgCpm)}đ</td>` : ""}
      ${visibleCols.spend ? `<td class="text-right num">${fmtVN(totals.spend)}đ</td>` : ""}
      ${visibleCols.cpr ? `<td class="text-right num">${totals.cpr > 0 ? `${fmtVN(totals.cpr)}đ` : "—"}</td>` : ""}
      <td class="text-center num">${totals.groups.length}/${filteredRows.length}</td>
    </tr>
  `;

  return {
    theadHtml,
    tbodyHtml,
    tfootHtml,
    displayedCount: filteredRows.length,
    totalBaseCount: baseRows.length
  };
}

function renderTableCardHtml({
  project,
  activityFilter,
  tableMode,
  searchQuery,
  statusFilter,
  visibleCols,
  expandedAdSets,
  colMenuOpen = false
}) {
  const tableParts = renderAdGroupsTableParts({
    project,
    activityFilter,
    tableMode,
    searchQuery,
    statusFilter,
    visibleCols,
    expandedAdSets
  });

  const enabledColCount = COL_DEFINITIONS.reduce((cnt, c) => cnt + (visibleCols[c.key] ? 1 : 0), 0);

  const colOptionsHtml = COL_DEFINITIONS.map(
    (col) => `
      <label class="pd-col-option">
        <input type="checkbox" data-pd-col="${col.key}" ${visibleCols[col.key] ? "checked" : ""} />
        <span>${escapeHtml(col.label)}</span>
      </label>
    `
  ).join("");

  return `
    <section class="pd-table-card" aria-label="Bảng dữ liệu Nhóm quảng cáo và Quảng cáo">
      <div class="pd-table-header">
        <div>
          <h2 class="subheading">Bảng Nhóm quảng cáo &amp; Quảng cáo</h2>
          <div class="muted-text num" id="pd-table-count-label" style="margin-top: 2px;">
            Hiển thị ${tableParts.displayedCount}/${tableParts.totalBaseCount} mục (${tableMode === "adset" ? "gom theo Nhóm QC" : "danh sách Bài QC lẻ"})
          </div>
        </div>

        <div class="pd-table-controls">
          <div class="tab-pill-group" role="group" aria-label="Cấp độ bảng dữ liệu">
            <button type="button" class="tab-pill sm ${tableMode === "adset" ? "active" : ""}" data-pd-table-mode="adset">Theo Nhóm QC</button>
            <button type="button" class="tab-pill sm ${tableMode === "ad" ? "active" : ""}" data-pd-table-mode="ad">Tất cả Bài QC</button>
          </div>

          <div class="pd-search-wrap">
            <span class="pd-search-icon">${icon("search", 14)}</span>
            <input
              type="search"
              id="pd-table-search"
              class="seline-input pd-search-input"
              placeholder="Tìm chiến dịch, nhóm, bài QC..."
              value="${escapeHtml(searchQuery)}"
              aria-label="Tìm kiếm chiến dịch hoặc nhóm quảng cáo"
            />
          </div>

          <select id="pd-status-filter" class="seline-select pd-status-select" aria-label="Lọc trạng thái phân phối">
            <option value="all" ${statusFilter === "all" ? "selected" : ""}>Tất cả trạng thái</option>
            <option value="active" ${statusFilter === "active" ? "selected" : ""}>Đang hoạt động / Có chi tiêu</option>
            <option value="issues" ${statusFilter === "issues" ? "selected" : ""}>Lỗi thanh toán / Phân phối</option>
            <option value="review" ${statusFilter === "review" ? "selected" : ""}>Đang xét duyệt</option>
            <option value="paused" ${statusFilter === "paused" ? "selected" : ""}>Đang tắt</option>
            <option value="completed" ${statusFilter === "completed" ? "selected" : ""}>Đã hoàn tất</option>
          </select>

          <div class="pd-col-menu-wrap">
            <button
              type="button"
              id="pd-col-menu-btn"
              class="btn-ghost btn-sm"
              data-pd-action="toggle-col-menu"
              aria-expanded="${colMenuOpen ? "true" : "false"}"
              aria-haspopup="true"
            >Cột hiển thị (${enabledColCount}/${COL_DEFINITIONS.length})</button>
            <div id="pd-col-menu" class="pd-col-menu" ${colMenuOpen ? "" : "hidden"}>
              <div class="pd-col-menu-head">
                <button type="button" class="pd-col-preset-btn" data-pd-action="cols-default">Mặc định (7)</button>
                <button type="button" class="pd-col-preset-btn" data-pd-action="cols-all">Hiện tất cả (14)</button>
              </div>
              <div class="pd-col-menu-list">${colOptionsHtml}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="pd-table-shell">
        <div class="table-wrapper">
          <table class="seline-table">
            <thead id="pd-table-head">${tableParts.theadHtml}</thead>
            <tbody id="pd-table-body">${tableParts.tbodyHtml}</tbody>
            <tfoot id="pd-table-foot">${tableParts.tfootHtml}</tfoot>
          </table>
        </div>
      </div>
    </section>
  `;
}

export function renderBottomTabbedCardHtml({ project, syncLogs = [], activityFilter = "active_only", bottomTab = "campaigns" }) {
  const activeTab = bottomTab === "logs" ? "logs" : "campaigns";

  const rawRows = Array.isArray(project?.adGroups) ? project.adGroups : [];
  const rolled = rollupAdGroupsByAdSet(rawRows, { id: project.id, name: project.name });
  const scoped = activityFilter === "active_only" ? rolled.filter(isActiveCampaignRow) : rolled;

  const campaignMap = new Map();
  for (const ag of scoped) {
    const cName = ag.campaignName || "Chưa phân loại chiến dịch";
    if (!campaignMap.has(cName)) {
      campaignMap.set(cName, {
        name: cName,
        adsetCount: 0,
        messages: 0,
        reach: 0,
        gmv: 0,
        spend: 0,
        clicks: 0
      });
    }
    const entry = campaignMap.get(cName);
    entry.adsetCount += 1;
    entry.messages += Number(ag.messages) || 0;
    entry.reach += Number(ag.reach) || 0;
    entry.gmv += Number(ag.gmv) || 0;
    entry.spend += Number(ag.spend) || 0;
    if (Number(ag.cpc) > 0 && Number(ag.spend) > 0) {
      entry.clicks += Number(ag.spend) / Number(ag.cpc);
    }
  }

  const campaigns = Array.from(campaignMap.values()).sort((a, b) => b.spend - a.spend);
  const totalSpend = campaigns.reduce((s, c) => s + c.spend, 0);

  const allLogs = Array.isArray(syncLogs) ? syncLogs : [];
  const projName = String(project?.name || "").trim();
  const accId = String(project?.accountId || "").trim();
  const matchingLogs = allLogs.filter((l) => {
    const msg = String(l?.message || "");
    return (projName && msg.includes(projName)) || (accId && msg.includes(accId));
  });
  const logsToShow = (matchingLogs.length > 0 ? matchingLogs : allLogs).slice(0, 8);
  const scopeTag = matchingLogs.length > 0 ? "Lọc theo dự án" : "Nhật ký toàn hệ thống";

  let bodyHtml = "";
  if (activeTab === "campaigns") {
    const rowsHtml =
      campaigns.length === 0
        ? `<tr><td colspan="6" class="text-center" style="padding: 20px; color: var(--color-warm-gray);">Chưa có dữ liệu chiến dịch trong phạm vi lọc.</td></tr>`
        : campaigns
            .map((c) => {
              const cpcAvg = c.clicks > 0 ? Math.round(c.spend / c.clicks) : 0;
              return `
                <tr>
                  <td>
                    <div class="text-[14px] font-medium text-ink-black">${escapeHtml(c.name)}</div>
                    <div class="text-[13px] text-warm-gray num">${c.adsetCount} nhóm QC</div>
                  </td>
                  <td class="text-right num">${fmtVN(c.messages)}</td>
                  <td class="text-right num">${fmtVN(c.reach)}</td>
                  <td class="text-right num">${cpcAvg > 0 ? `${fmtVN(cpcAvg)}đ` : "—"}</td>
                  <td class="text-right num">${fmtVN(c.gmv)}đ</td>
                  <td class="text-right num font-semibold">${fmtVN(c.spend)}đ</td>
                </tr>
              `;
            })
            .join("");

    bodyHtml = `
      <div class="table-wrapper rounded-all">
        <table class="seline-table">
          <thead>
            <tr>
              <th>Tên chiến dịch</th>
              <th class="text-right">Tin nhắn</th>
              <th class="text-right">Tiếp cận</th>
              <th class="text-right">CPC TB</th>
              <th class="text-right">GMV</th>
              <th class="text-right">Chi phí</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  } else {
    bodyHtml =
      logsToShow.length === 0
        ? `<div class="muted-text">Chưa có lịch sử đồng bộ nào. Nhấn <strong>Cập nhật số liệu</strong> ở thanh trên để quét từ Meta Ads.</div>`
        : `<div class="pd-logs-list">${logsToShow
            .map((l) => {
              const dotCls = l.type === "error" ? "err" : l.type === "manual" ? "ok" : "cyan";
              const timeStr = String(l.time || "");
              const shortTime = timeStr.includes(" ") ? timeStr.split(" ")[1] : timeStr;
              return `
                <div class="pd-log-row">
                  <div class="pd-log-main">
                    <span class="status-dot ${dotCls}" aria-hidden="true"></span>
                    <span>${escapeHtml(l.message || "")}</span>
                  </div>
                  <span class="pd-log-time num">${escapeHtml(shortTime)}</span>
                </div>
              `;
            })
            .join("")}</div>`;
  }

  return `
    <section class="pd-bottom-card" id="pd-bottom-card" aria-label="Tổng hợp Chiến dịch và Nhật ký đồng bộ">
      <div class="pd-bottom-card-head">
        <div class="tab-pill-group" role="tablist" aria-label="Chế độ xem bổ sung">
          <button type="button" role="tab" aria-selected="${activeTab === "campaigns" ? "true" : "false"}" class="tab-pill sm ${activeTab === "campaigns" ? "active" : ""}" data-pd-action="set-bottom-tab" data-tab="campaigns">
            Chiến dịch (${campaigns.length})
          </button>
          <button type="button" role="tab" aria-selected="${activeTab === "logs" ? "true" : "false"}" class="tab-pill sm ${activeTab === "logs" ? "active" : ""}" data-pd-action="set-bottom-tab" data-tab="logs">
            Nhật ký đồng bộ (${logsToShow.length})
          </button>
        </div>
        <span class="status-tag num">${activeTab === "campaigns" ? `Tổng chi: ${fmtVN(totalSpend)}đ` : escapeHtml(scopeTag)}</span>
      </div>
      ${bodyHtml}
    </section>
  `;
}

export function renderProjectDetailView({
  project,
  projects = [],
  linkedAccount = null,
  syncLogs = [],
  activityFilter = "active_only",
  tableMode = "adset",
  searchQuery = "",
  statusFilter = "all",
  visibleCols = DEFAULT_VISIBLE_COLS,
  expandedAdSets = new Set(),
  colMenuOpen = false,
  bottomTab = "campaigns",
  b1Mode = "daily",
  b1Metric = "messages",
  b1GranularityLabel = "",
  b2Level = "adset",
  b3Result = { frequency: 0, fatigueLevel: "empty", fatigueLabel: "Chưa có dữ liệu tiếp cận" },
  b4Result = { hasComparison: false }
}) {
  if (!project) {
    return `
      <div class="empty-state-card">
        <h2 class="subheading">Không tìm thấy dự án yêu cầu</h2>
      </div>
    `;
  }

  const f = store.getDashboardFilter();
  const windowCacheState = store.getWindowCacheState();
  const effStart = f.startDate || project.startDate || "";
  const effEnd = f.endDate || project.endDate || "";
  const effectiveProject =
    !project.cacheCoverage &&
    windowCacheState?.projectsById?.[project.id] &&
    windowCacheState.startDate === effStart &&
    windowCacheState.endDate === effEnd
      ? store.resolveProjectForWindow(project, effStart, effEnd)
      : project;

  const onlyActive = activityFilter === "active_only";
  const summary = computeProjectComparisonSummary(effectiveProject, { onlyActive });
  const frequency =
    summary.totals.reach > 0
      ? Number((summary.totals.impressions / summary.totals.reach).toFixed(2))
      : 0;
  const coverageSummary = summarizeCoverageAcrossProjects([effectiveProject], windowCacheState);
  const cacheBannerHtml = buildCacheCoverageBannerHtml(
    coverageSummary,
    windowCacheState?.syncProgress || null
  );

  return `
    <div class="pd-module">
      ${renderHeaderHtml({ project: effectiveProject, projects, linkedAccount })}
      ${renderActivityStripHtml({ project: effectiveProject, activityFilter })}
      ${cacheBannerHtml}
      ${renderKpiGridHtml(summary, frequency)}
      ${renderChartsGridHtml({ b1Mode, b1Metric, b1GranularityLabel, b2Level, b3Result, b4Result })}
      ${renderTableCardHtml({
        project: effectiveProject,
        activityFilter,
        tableMode,
        searchQuery,
        statusFilter,
        visibleCols,
        expandedAdSets,
        colMenuOpen
      })}
      ${renderBottomTabbedCardHtml({ project: effectiveProject, syncLogs, activityFilter, bottomTab })}
    </div>
  `;
}
