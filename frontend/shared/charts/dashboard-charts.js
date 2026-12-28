/**
 * Dashboard system-level ECharts option builders (A1-A4) and deduplicated daily budget computation.
 */

import {
  escapeHtml,
  fmtCompactVN,
  fmtCurrency,
  fmtPercent,
  fmtVN,
  formatIsoToVNDate
} from "../../core/format.js";
import {
  isActiveCampaignRow,
  isBillingOrDeliveryIssueRow,
  rollupAdGroupsByAdSet
} from "../adgroups.js";
import { CHART_FONT_FAMILY, SELINE_COLORS, SELINE_PALETTE } from "./seline-theme.js";
import { bucketDailyRows, getGranularityBadgeLabel } from "./date-bucketing.js";

function truncateLabel(text, maxLen = 26) {
  const s = String(text || "").trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen))}…`;
}

function getFilteredProjectAdGroups(project, onlyActive = true) {
  const rows = Array.isArray(project?.adGroups) ? project.adGroups : [];
  if (!onlyActive) return rows.filter(Boolean);
  return rows.filter((g) => isActiveCampaignRow(g));
}

function summarizeProjectMetrics(project, onlyActive = true) {
  const rows = getFilteredProjectAdGroups(project, onlyActive);
  let spend = 0;
  let messages = 0;
  let reach = 0;
  let impressions = 0;
  let engagement = 0;

  for (const g of rows) {
    spend += Number(g.spend) || 0;
    messages += Number(g.messages) || 0;
    reach += Number(g.reach) || 0;
    impressions += Number(g.impressions) || 0;
    engagement += Number(g.engagement) || 0;
  }

  return {
    id: String(project?.id || ""),
    name: String(project?.name || "Dự án"),
    accountId: String(project?.accountId || ""),
    spend,
    messages,
    cpr: messages > 0 ? Math.round(spend / messages) : 0,
    reach,
    impressions,
    engagement
  };
}

/**
 * Compute configured daily budget for a project:
 * - Rolls up child ads to Ad Set level so multi-ad Ad Sets aren't double-counted.
 * - Sums active ABO "Hàng ngày" Ad Set budgets + active "CBO Hàng ngày" budgets DEDUPLICATED by campaignId.
 * - Falls back to account.dailyLimit ONLY if configured budget is 0 AND no other project shares project.accountId.
 */
export function computeProjectDailyBudget(project, accounts = [], allProjects = []) {
  if (!project) {
    return { budget: 0, source: "none" };
  }

  const rolledAdSets = rollupAdGroupsByAdSet(project.adGroups || []);
  let aboSum = 0;
  const cboCampaignBudgets = new Map();

  for (const asRow of rolledAdSets) {
    if (!asRow) continue;
    const isRunning =
      asRow.status === "active" ||
      (!asRow.status && isActiveCampaignRow(asRow));
    if (!isRunning) continue;

    const budgetVal = Number(asRow.budget) || 0;
    if (budgetVal <= 0) continue;

    const bType = String(asRow.budgetType || "").toLowerCase();
    if (bType.includes("trọn đời") || bType.includes("lifetime")) {
      continue;
    }

    if (bType.includes("cbo")) {
      const campKey = String(
        asRow.campaignId || asRow.campaignName || asRow.id || "__NO_CAMP__"
      );
      const prev = cboCampaignBudgets.get(campKey) || 0;
      if (budgetVal > prev) {
        cboCampaignBudgets.set(campKey, budgetVal);
      }
    } else if (
      bType.includes("hàng ngày") ||
      bType.includes("daily") ||
      bType === "" ||
      bType.includes("ngân sách")
    ) {
      aboSum += budgetVal;
    }
  }

  let cboSum = 0;
  for (const val of cboCampaignBudgets.values()) {
    cboSum += val;
  }

  const configuredTotal = Math.round(aboSum + cboSum);
  if (configuredTotal > 0) {
    return { budget: configuredTotal, source: "configured" };
  }

  const accId = String(project.accountId || "");
  if (accId) {
    const sharedCount = (allProjects || []).filter(
      (p) => p && String(p.accountId || "") === accId
    ).length;
    if (sharedCount <= 1) {
      const account = (accounts || []).find(
        (a) => a && String(a.id || "") === accId
      );
      const dailyLimit = Number(account?.dailyLimit) || 0;
      if (dailyLimit > 0) {
        return { budget: dailyLimit, source: "account_limit" };
      }
    }
  }

  return { budget: 0, source: "none" };
}

/**
 * A1: Spend Share Donut Chart (Top 6 projects + "Dự án khác", center total, 0đ graceful state).
 */
export function buildDashboardSpendShareOption(projects, { onlyActive = true } = {}) {
  const summaries = (projects || []).map((p) => summarizeProjectMetrics(p, onlyActive));
  const totalSpend = summaries.reduce((acc, s) => acc + s.spend, 0);
  const spending = summaries
    .filter((s) => s.spend > 0)
    .sort((a, b) => b.spend - a.spend);

  if (totalSpend <= 0 || spending.length === 0) {
    return {
      meta: {
        totalSpend: 0,
        activeProjectCount: 0,
        isEmpty: true,
        items: []
      },
      option: {
        title: {
          text: "0đ",
          subtext: "Chưa phát sinh chi tiêu trong kỳ",
          left: "center",
          top: "40%",
          itemGap: 6,
          textStyle: {
            fontSize: 20,
            fontWeight: 600,
            color: SELINE_COLORS.warmGray,
            fontFamily: CHART_FONT_FAMILY
          },
          subtextStyle: {
            fontSize: 11.5,
            color: SELINE_COLORS.ashGray,
            fontFamily: CHART_FONT_FAMILY
          }
        },
        tooltip: {
          trigger: "item",
          formatter: () => "Chưa phát sinh chi tiêu trong kỳ"
        },
        series: [
          {
            name: "Tỷ trọng chi tiêu",
            type: "pie",
            radius: ["56%", "78%"],
            center: ["50%", "48%"],
            silent: true,
            label: { show: false },
            itemStyle: { color: SELINE_COLORS.stoneBorder },
            data: [{ value: 1, name: "Chưa phát sinh chi tiêu", _empty: true }]
          }
        ]
      }
    };
  }

  const topSix = spending.slice(0, 6);
  const rest = spending.slice(6);
  const donutPalette = [
    SELINE_COLORS.soot,
    SELINE_COLORS.ok,
    SELINE_COLORS.indigo,
    SELINE_COLORS.cyan,
    SELINE_COLORS.warn,
    "#ec4899",
    SELINE_COLORS.stoneMuted
  ];

  const seriesData = topSix.map((s, idx) => ({
    value: s.spend,
    name: s.name,
    projectId: s.id,
    messages: s.messages,
    sharePct: Number(((s.spend / totalSpend) * 100).toFixed(1)),
    itemStyle: { color: donutPalette[idx % donutPalette.length] }
  }));

  if (rest.length > 0) {
    const otherSpend = rest.reduce((acc, r) => acc + r.spend, 0);
    const otherMsgs = rest.reduce((acc, r) => acc + r.messages, 0);
    seriesData.push({
      value: otherSpend,
      name: "Dự án khác",
      projectId: null,
      isOther: true,
      otherCount: rest.length,
      messages: otherMsgs,
      sharePct: Number(((otherSpend / totalSpend) * 100).toFixed(1)),
      itemStyle: { color: SELINE_COLORS.stoneMuted }
    });
  }

  return {
    meta: {
      totalSpend,
      activeProjectCount: spending.length,
      isEmpty: false,
      items: seriesData
    },
    option: {
      title: {
        text: fmtCurrency(totalSpend),
        subtext: `${spending.length} dự án có chi phí`,
        left: "center",
        top: "37%",
        itemGap: 4,
        textStyle: {
          fontSize: 17,
          fontWeight: 600,
          color: SELINE_COLORS.ink,
          fontFamily: CHART_FONT_FAMILY
        },
        subtextStyle: {
          fontSize: 11,
          color: SELINE_COLORS.warmGray,
          fontFamily: CHART_FONT_FAMILY
        }
      },
      tooltip: {
        trigger: "item",
        formatter: (params) => {
          const d = params?.data || {};
          const title = escapeHtml(d.name || params?.name || "");
          const extra = d.isOther ? ` (${d.otherCount} dự án)` : "";
          return [
            `<div style="font-weight:600;margin-bottom:4px;">${title}${extra}</div>`,
            `<div>Chi tiêu: <b>${fmtCurrency(d.value || 0)}</b> (${fmtPercent(d.sharePct || 0, 1)})</div>`,
            `<div>Tin nhắn: <b>${fmtVN(d.messages || 0)}</b></div>`
          ].join("");
        }
      },
      legend: {
        bottom: 0,
        left: "center",
        type: "scroll",
        formatter: (name) => truncateLabel(name, 16)
      },
      series: [
        {
          name: "Phân bổ chi tiêu",
          type: "pie",
          radius: ["54%", "76%"],
          center: ["50%", "44%"],
          avoidLabelOverlap: true,
          itemStyle: {
            borderColor: SELINE_COLORS.white,
            borderWidth: 2
          },
          label: { show: false },
          emphasis: {
            scale: true,
            scaleSize: 4
          },
          data: seriesData
        }
      ]
    }
  };
}

/**
 * A2: Project Comparison Combo Chart (Spend bars #1c1917 + Messages or CP/KQ line #3ba6f1).
 */
export function buildDashboardProjectComboOption(
  projects,
  { metric = "messages", limit = 10, onlyActive = true } = {}
) {
  const effectiveMetric = metric === "cpr" ? "cpr" : "messages";
  const summaries = (projects || [])
    .map((p) => summarizeProjectMetrics(p, onlyActive))
    .sort((a, b) => b.spend - a.spend || b.messages - a.messages);

  const selected = limit > 0 ? summaries.slice(0, limit) : summaries;

  if (selected.length === 0) {
    return {
      meta: { metric: effectiveMetric, totalProjects: 0, shownProjects: 0 },
      option: {
        title: {
          text: "Chưa có dữ liệu dự án",
          left: "center",
          top: "center",
          textStyle: { fontSize: 13, color: SELINE_COLORS.warmGray, fontWeight: 400 }
        },
        xAxis: { type: "category", data: [] },
        yAxis: [{ type: "value" }],
        series: []
      }
    };
  }

  const categories = selected.map((p) => truncateLabel(p.name, 15));
  const lineLabel = effectiveMetric === "cpr" ? "CP/KQ" : "Tin nhắn";

  return {
    meta: {
      metric: effectiveMetric,
      totalProjects: summaries.length,
      shownProjects: selected.length
    },
    option: {
      grid: {
        top: 62,
        right: 54,
        bottom: selected.length > 6 ? 36 : 28,
        left: 54,
        containLabel: false
      },
      legend: {
        top: 0,
        left: 0,
        data: ["Chi phí", lineLabel]
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params) => {
          const first = Array.isArray(params) ? params[0] : params;
          const d = first?.data || {};
          return [
            `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(d.fullName || first?.name || "")}</div>`,
            `<div>Chi phí: <b>${fmtCurrency(d.spend || 0)}</b></div>`,
            `<div>Tin nhắn: <b>${fmtVN(d.messages || 0)}</b></div>`,
            `<div>CP/KQ: <b>${d.cpr > 0 ? fmtCurrency(d.cpr) : "—"}</b></div>`
          ].join("");
        }
      },
      xAxis: {
        type: "category",
        data: categories,
        axisLabel: {
          interval: 0,
          rotate: selected.length > 6 ? 18 : 0
        }
      },
      yAxis: [
        {
          type: "value",
          name: "Chi phí",
          nameGap: 14,
          axisLabel: { formatter: (v) => fmtCompactVN(v) }
        },
        {
          type: "value",
          name: lineLabel,
          nameGap: 14,
          splitLine: { show: false },
          axisLabel: {
            formatter:
              effectiveMetric === "cpr" ? (v) => fmtCompactVN(v) : (v) => fmtVN(v)
          }
        }
      ],
      series: [
        {
          name: "Chi phí",
          type: "bar",
          yAxisIndex: 0,
          barMaxWidth: 26,
          itemStyle: {
            color: SELINE_COLORS.soot,
            borderRadius: [4, 4, 0, 0]
          },
          data: selected.map((p) => ({
            value: p.spend,
            projectId: p.id,
            fullName: p.name,
            spend: p.spend,
            messages: p.messages,
            cpr: p.cpr
          }))
        },
        {
          name: lineLabel,
          type: "line",
          yAxisIndex: 1,
          smooth: 0.2,
          symbol: "circle",
          symbolSize: 7,
          itemStyle: { color: SELINE_COLORS.cyan },
          lineStyle: { color: SELINE_COLORS.cyan, width: 2.5 },
          data: selected.map((p) => ({
            value: effectiveMetric === "cpr" ? p.cpr : p.messages,
            projectId: p.id,
            fullName: p.name,
            spend: p.spend,
            messages: p.messages,
            cpr: p.cpr
          }))
        }
      ]
    }
  };
}

/**
 * A3: System-wide Daily Spend & Messages Trend (switches to horizontal project comparison when <= 1 date).
 */
export function buildDashboardDailyTrendOption(
  projects,
  { startDate, endDate, onlyActive = true, maxFillEndDate = "" } = {}
) {
  const allDailyRows = [];
  const perProjectWindow = [];

  for (const proj of projects || []) {
    if (!proj) continue;
    const daily = Array.isArray(proj.dailyMetrics) ? proj.dailyMetrics : [];
    let pSpend = 0;
    let pMsgs = 0;
    let hasDailyInWindow = false;

    for (const d of daily) {
      if (!d) continue;
      allDailyRows.push(d);
      const iso = String(d.isoDate || "");
      if (iso) {
        if (startDate && iso < startDate) continue;
        if (endDate && iso > endDate) continue;
      }
      const key = iso || String(d.date || "");
      if (!key) continue;

      hasDailyInWindow = true;
      pSpend += Number(d.spend) || 0;
      pMsgs += Number(d.messages) || 0;
    }

    if (!hasDailyInWindow) {
      const summary = summarizeProjectMetrics(proj, onlyActive);
      pSpend = summary.spend;
      pMsgs = summary.messages;
    }

    perProjectWindow.push({
      projectId: String(proj.id || ""),
      name: String(proj.name || "Dự án"),
      spend: pSpend,
      messages: pMsgs
    });
  }

  const { granularity, granularityLabel, buckets } = bucketDailyRows(
    allDailyRows,
    { startDate, endDate, maxFillEndDate }
  );

  if (buckets.length > 1) {
    return {
      mode: "daily",
      granularity,
      granularityLabel,
      option: {
        grid: { top: 62, right: 48, bottom: 28, left: 54, containLabel: false },
        legend: {
          top: 0,
          left: 0,
          data: ["Chi phí", "Tin nhắn"]
        },
        tooltip: {
          trigger: "axis",
          formatter: (params) => {
            const list = Array.isArray(params) ? params : [params];
            const first = list[0];
            const d = first?.data || {};
            const header =
              d.tooltipTitle ||
              (d.isoDate ? `Ngày ${formatIsoToVNDate(d.isoDate)}` : first?.name || "");
            return [
              `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(header)}</div>`,
              `<div>Tổng chi phí: <b>${fmtCurrency(d.spend || 0)}</b></div>`,
              `<div>Tổng tin nhắn: <b>${fmtVN(d.messages || 0)}</b></div>`
            ].join("");
          }
        },
        xAxis: {
          type: "category",
          data: buckets.map((b) => b.label)
        },
        yAxis: [
          {
            type: "value",
            name: "Chi phí",
            nameGap: 14,
            axisLabel: { formatter: (v) => fmtCompactVN(v) }
          },
          {
            type: "value",
            name: "Tin nhắn",
            nameGap: 14,
            splitLine: { show: false },
            axisLabel: { formatter: (v) => fmtVN(v) }
          }
        ],
        series: [
          {
            name: "Chi phí",
            type: "bar",
            yAxisIndex: 0,
            barMaxWidth: 22,
            itemStyle: {
              color: SELINE_COLORS.soot,
              opacity: 0.88,
              borderRadius: [3, 3, 0, 0]
            },
            data: buckets.map((b) => ({
              value: b.spend,
              isoDate: b.isoDate,
              tooltipTitle: b.tooltipTitle,
              spend: b.spend,
              messages: b.messages
            }))
          },
          {
            name: "Tin nhắn",
            type: "line",
            yAxisIndex: 1,
            smooth: 0.25,
            symbol: "circle",
            symbolSize: 6,
            itemStyle: { color: SELINE_COLORS.cyan },
            lineStyle: { color: SELINE_COLORS.cyan, width: 2.5 },
            areaStyle: { color: "rgba(59, 166, 241, 0.08)" },
            data: buckets.map((b) => ({
              value: b.messages,
              isoDate: b.isoDate,
              tooltipTitle: b.tooltipTitle,
              spend: b.spend,
              messages: b.messages
            }))
          }
        ]
      }
    };
  }

  // Single-day (<= 1 distinct date) fallback: horizontal per-project comparison
  const topProjects = perProjectWindow
    .sort((a, b) => b.spend - a.spend || b.messages - a.messages)
    .slice(0, 8)
    .reverse();

  return {
    mode: "single_day",
    granularity: "single_day",
    granularityLabel: getGranularityBadgeLabel("single_day"),
    option: {
      grid: { top: 58, right: 24, bottom: 26, left: 12, containLabel: true },
      legend: {
        top: 0,
        left: 0,
        data: ["Chi phí", "Tin nhắn"]
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params) => {
          const list = Array.isArray(params) ? params : [params];
          const d = list[0]?.data || {};
          return [
            `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(d.fullName || list[0]?.name || "")}</div>`,
            `<div>Chi phí: <b>${fmtCurrency(d.spend || 0)}</b></div>`,
            `<div>Tin nhắn: <b>${fmtVN(d.messages || 0)}</b></div>`
          ].join("");
        }
      },
      xAxis: [
        {
          type: "value",
          position: "bottom",
          axisLabel: { formatter: (v) => fmtCompactVN(v) }
        },
        {
          type: "value",
          position: "top",
          splitLine: { show: false },
          axisLabel: {
            color: SELINE_COLORS.cyan,
            formatter: (v) => `${fmtVN(v)} tn`
          }
        }
      ],
      yAxis: {
        type: "category",
        data: topProjects.map((p) => truncateLabel(p.name, 26))
      },
      series: [
        {
          name: "Chi phí",
          type: "bar",
          xAxisIndex: 0,
          barMaxWidth: 12,
          itemStyle: { color: SELINE_COLORS.soot, borderRadius: [0, 3, 3, 0] },
          data: topProjects.map((p) => ({
            value: p.spend,
            projectId: p.projectId,
            fullName: p.name,
            spend: p.spend,
            messages: p.messages
          }))
        },
        {
          name: "Tin nhắn",
          type: "bar",
          xAxisIndex: 1,
          barMaxWidth: 12,
          itemStyle: { color: SELINE_COLORS.cyan, borderRadius: [0, 3, 3, 0] },
          data: topProjects.map((p) => ({
            value: p.messages,
            projectId: p.projectId,
            fullName: p.name,
            spend: p.spend,
            messages: p.messages
          }))
        }
      ]
    }
  };
}

/**
 * A4: 4-state Ad Set Health Bar (via rollupAdGroupsByAdSet) + Deduplicated Budget Pacing Rows.
 */
export function buildDashboardHealthAndPacingData(
  projects,
  accounts = [],
  { daysCount = 1, onlyActive = true } = {}
) {
  const healthCounts = {
    effective: 0,
    noMessages: 0,
    issue: 0,
    paused: 0,
    total: 0
  };

  const safeDays = Math.max(1, Number(daysCount) || 1);
  const pacingRows = [];

  for (const proj of projects || []) {
    if (!proj) continue;
    const rolledAdSets = rollupAdGroupsByAdSet(proj.adGroups || [], {
      id: proj.id,
      name: proj.name,
      accountId: proj.accountId || "",
      accountName: ""
    });

    for (const asRow of rolledAdSets) {
      healthCounts.total += 1;
      const hasIssue = isBillingOrDeliveryIssueRow(asRow);
      const isRunning =
        asRow.status === "active" ||
        String(asRow.delivery || "").toLowerCase().includes("đang hoạt động");

      if (hasIssue) {
        healthCounts.issue += 1;
      } else if (isRunning && ((Number(asRow.messages) || 0) > 0 || (Number(asRow.gmv) || 0) > 0)) {
        healthCounts.effective += 1;
      } else if (isRunning) {
        healthCounts.noMessages += 1;
      } else {
        healthCounts.paused += 1;
      }
    }

    const summary = summarizeProjectMetrics(proj, onlyActive);
    const avgDailySpend = Math.round(summary.spend / safeDays);
    const { budget, source } = computeProjectDailyBudget(
      proj,
      accounts,
      projects
    );
    const pacingPct =
      budget > 0 ? Number(((avgDailySpend / budget) * 100).toFixed(1)) : null;

    let statusTone = "muted";
    let statusLabel = "Chưa có thông tin ngân sách ngày";
    if (source !== "none" && pacingPct !== null) {
      if (pacingPct > 115) {
        statusTone = "warn";
        statusLabel = "Vượt nhịp ngân sách";
      } else if (pacingPct < 50) {
        statusTone = "muted";
        statusLabel = "Chậm nhịp chi tiêu";
      } else {
        statusTone = "ok";
        statusLabel = "Đúng nhịp";
      }
    }

    pacingRows.push({
      projectId: summary.id,
      projectName: summary.name,
      spend: summary.spend,
      avgDailySpend,
      dailyBudget: budget,
      budgetSource: source,
      pacingPct,
      statusTone,
      statusLabel
    });
  }

  pacingRows.sort((a, b) => b.avgDailySpend - a.avgDailySpend);

  const totalBar = Math.max(1, healthCounts.total);
  const healthOption = {
    grid: { top: 52, right: 8, bottom: 6, left: 8, containLabel: false },
    legend: {
      top: 0,
      left: 0,
      itemGap: 10,
      itemWidth: 12,
      itemHeight: 8,
      textStyle: { fontSize: 12, color: SELINE_COLORS.warmGray },
      data: [
        "Hiệu quả (có KQ)",
        "Chạy chưa ra tin",
        "Lỗi thanh toán / PP",
        "Đang tắt"
      ]
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "none" },
      formatter: () =>
        [
          `<div style="font-weight:600;margin-bottom:4px;">Tổng ${fmtVN(healthCounts.total)} nhóm quảng cáo</div>`,
          `<div>Hiệu quả (có KQ): <b>${fmtVN(healthCounts.effective)}</b></div>`,
          `<div>Đang chạy chưa ra tin: <b>${fmtVN(healthCounts.noMessages)}</b></div>`,
          `<div>Lỗi thanh toán / Phân phối: <b>${fmtVN(healthCounts.issue)}</b></div>`,
          `<div>Đang tắt: <b>${fmtVN(healthCounts.paused)}</b></div>`
        ].join("")
    },
    xAxis: {
      type: "value",
      max: totalBar,
      show: false
    },
    yAxis: {
      type: "category",
      data: ["Sức khỏe Nhóm QC"],
      show: false
    },
    series: [
      {
        name: "Hiệu quả (có KQ)",
        type: "bar",
        stack: "health",
        barWidth: 20,
        itemStyle: { color: SELINE_COLORS.ok },
        data: [healthCounts.effective]
      },
      {
        name: "Chạy chưa ra tin",
        type: "bar",
        stack: "health",
        barWidth: 20,
        itemStyle: { color: SELINE_COLORS.cyan },
        data: [healthCounts.noMessages]
      },
      {
        name: "Lỗi thanh toán / PP",
        type: "bar",
        stack: "health",
        barWidth: 20,
        itemStyle: { color: SELINE_COLORS.err },
        data: [healthCounts.issue]
      },
      {
        name: "Đang tắt",
        type: "bar",
        stack: "health",
        barWidth: 20,
        itemStyle: { color: SELINE_COLORS.stoneMuted },
        data: [healthCounts.paused]
      }
    ]
  };

  return {
    healthCounts,
    healthOption,
    pacingRows
  };
}

export { SELINE_PALETTE };
