/**
 * Single-project diagnostic chart builders (B1-B4) and dual-theme PDF A4 synchronous SVG charts.
 */

import {
  calcDeltaPercent,
  escapeHtml,
  fmtCompactVN,
  fmtCurrency,
  fmtPercent,
  fmtVN,
  formatIsoToVNDate
} from "../../core/format.js";
import { isActiveCampaignRow, rollupAdGroupsByAdSet } from "../adgroups.js";
import { renderChartSvg } from "./index.js";
import {
  CHART_FONT_FAMILY,
  CLASSIC_PDF_COLORS,
  SELINE_COLORS
} from "./seline-theme.js";
import { bucketDailyRows, getGranularityBadgeLabel } from "./date-bucketing.js";

function truncateLabel(text, maxLen = 26) {
  const s = String(text || "").trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen))}…`;
}

function formatSignedDelta(delta) {
  if (delta === null || !Number.isFinite(delta)) return "—";
  const sign = delta > 0 ? "+" : "";
  return `${sign}${delta.toFixed(1).replace(".", ",")}%`;
}

function groupDailyRowsByDate(dailyMetrics = []) {
  const dayMap = new Map();
  for (const d of dailyMetrics || []) {
    if (!d) continue;
    const iso = String(d.isoDate || "");
    const key = iso || String(d.date || "");
    if (!key) continue;
    if (!dayMap.has(key)) {
      dayMap.set(key, {
        isoDate: iso || key,
        dateLabel: d.date || (iso ? formatIsoToVNDate(iso).slice(0, 5) : key),
        spend: 0,
        messages: 0,
        engagement: 0,
        impressions: 0,
        reach: 0,
        clicks: 0
      });
    }
    const bucket = dayMap.get(key);
    const s = Number(d.spend) || 0;
    const cpc = Number(d.cpc) || 0;
    bucket.spend += s;
    bucket.messages += Number(d.messages) || 0;
    bucket.engagement += Number(d.engagement) || 0;
    bucket.impressions += Number(d.impressions) || 0;
    bucket.reach += Number(d.reach) || 0;
    if (cpc > 0 && s > 0) {
      bucket.clicks += s / cpc;
    }
  }
  return Array.from(dayMap.values()).sort((a, b) =>
    a.isoDate.localeCompare(b.isoDate)
  );
}

/**
 * B1: Project Daily Combo (Spend bars + Messages / CP-KQ / CPC line).
 * Automatically falls back to Current-vs-Compare grouped bar when <= 1 distinct date exists.
 */
export function buildProjectDailyComboOption(
  project,
  {
    metric = "messages",
    onlyActive = true,
    palette = "seline",
    startDate = "",
    endDate = "",
    maxFillEndDate = ""
  } = {}
) {
  const accentColor =
    palette === "classic" ? CLASSIC_PDF_COLORS.primary : SELINE_COLORS.cyan;
  const effectiveMetric =
    metric === "cpr" || metric === "cpc" ? metric : "messages";
  const { granularity, granularityLabel, buckets } = bucketDailyRows(
    project?.dailyMetrics || [],
    { startDate, endDate, maxFillEndDate }
  );

  if (buckets.length > 1) {
    const rightName =
      effectiveMetric === "cpr"
        ? "CP/KQ"
        : effectiveMetric === "cpc"
        ? "CPC"
        : "Tin nhắn";

    const lineValues = buckets.map((b) => {
      if (effectiveMetric === "cpr") {
        return b.messages > 0 ? Math.round(b.spend / b.messages) : 0;
      }
      if (effectiveMetric === "cpc") {
        return b.clicks > 0
          ? Math.round(b.spend / b.clicks)
          : b.engagement > 0
          ? Math.round(b.spend / b.engagement)
          : 0;
      }
      return b.messages;
    });

    return {
      mode: "daily",
      granularity,
      granularityLabel,
      option: {
        grid: { top: 62, right: 54, bottom: 28, left: 54, containLabel: false },
        legend: {
          top: 0,
          left: 0,
          data: ["Chi phí", rightName]
        },
        tooltip: {
          trigger: "axis",
          formatter: (params) => {
            const list = Array.isArray(params) ? params : [params];
            const d = list[0]?.data || {};
            const cpr = d.messages > 0 ? Math.round(d.spend / d.messages) : 0;
            const header =
              d.tooltipTitle ||
              (d.isoDate ? `Ngày ${formatIsoToVNDate(d.isoDate)}` : list[0]?.name || "");
            return [
              `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(header)}</div>`,
              `<div>Chi phí: <b>${fmtCurrency(d.spend || 0)}</b></div>`,
              `<div>Tin nhắn: <b>${fmtVN(d.messages || 0)}</b></div>`,
              `<div>CP/KQ: <b>${cpr > 0 ? fmtCurrency(cpr) : "—"}</b></div>`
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
            name: rightName,
            nameGap: 14,
            splitLine: { show: false },
            axisLabel: {
              formatter:
                effectiveMetric === "messages"
                  ? (v) => fmtVN(v)
                  : (v) => fmtCompactVN(v)
            }
          }
        ],
        series: [
          {
            name: "Chi phí",
            type: "bar",
            yAxisIndex: 0,
            barMaxWidth: 24,
            itemStyle: {
              color: SELINE_COLORS.soot,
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
            name: rightName,
            type: "line",
            yAxisIndex: 1,
            smooth: 0.25,
            symbol: "circle",
            symbolSize: 6,
            itemStyle: { color: accentColor },
            lineStyle: { color: accentColor, width: 2.5 },
            data: buckets.map((b, idx) => ({
              value: lineValues[idx],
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

  // Single-day (<= 1 date) fallback: Current vs Comparison Period across 4 core metrics
  const rows = (project?.adGroups || []).filter(
    (g) => g && (!onlyActive || isActiveCampaignRow(g))
  );
  let currSpend = 0;
  let currMsgs = 0;
  let currReach = 0;
  let prevSpend = 0;
  let prevMsgs = 0;
  let prevReach = 0;

  for (const g of rows) {
    currSpend += Number(g.spend) || 0;
    currMsgs += Number(g.messages) || 0;
    currReach += Number(g.reach) || 0;
    prevSpend += Number(g.prevSpend) || 0;
    prevMsgs += Number(g.prevMessages) || 0;
    prevReach += Number(g.prevReach) || 0;
  }

  const pm = project?.prevMetrics || {};
  if (prevSpend === 0 && (Number(pm.spend) || 0) > 0) prevSpend = Number(pm.spend) || 0;
  if (prevMsgs === 0 && (Number(pm.messages) || 0) > 0) prevMsgs = Number(pm.messages) || 0;
  if (prevReach === 0 && (Number(pm.reach) || 0) > 0) prevReach = Number(pm.reach) || 0;

  const currCpr = currMsgs > 0 ? Math.round(currSpend / currMsgs) : 0;
  const prevCpr = prevMsgs > 0 ? Math.round(prevSpend / prevMsgs) : 0;

  const pairs = [
    { label: "Chi phí", curr: currSpend, prev: prevSpend, isMoney: true },
    { label: "Tin nhắn", curr: currMsgs, prev: prevMsgs, isMoney: false },
    { label: "CP/KQ", curr: currCpr, prev: prevCpr, isMoney: true },
    { label: "Tiếp cận", curr: currReach, prev: prevReach, isMoney: false }
  ];

  const currSeriesData = [];
  const prevSeriesData = [];

  for (const p of pairs) {
    const maxVal = Math.max(p.curr, p.prev);
    const currScaled = maxVal > 0 ? Number(((p.curr / maxVal) * 100).toFixed(1)) : 0;
    const prevScaled = maxVal > 0 ? Number(((p.prev / maxVal) * 100).toFixed(1)) : 0;
    const fmtVal = (v) => (p.isMoney ? fmtCompactVN(v) : fmtVN(v));
    const fmtLong = (v) => (p.isMoney ? fmtCurrency(v) : fmtVN(v));

    currSeriesData.push({
      value: currScaled,
      rawValue: p.curr,
      prevValue: p.prev,
      metricLabel: p.label,
      formattedCurr: fmtLong(p.curr),
      formattedPrev: fmtLong(p.prev),
      shortLabel: fmtVal(p.curr)
    });
    prevSeriesData.push({
      value: prevScaled,
      rawValue: p.prev,
      currValue: p.curr,
      metricLabel: p.label,
      formattedCurr: fmtLong(p.curr),
      formattedPrev: fmtLong(p.prev),
      shortLabel: fmtVal(p.prev)
    });
  }

  return {
    mode: "single_day_compare",
    granularity: "single_day",
    granularityLabel: getGranularityBadgeLabel("single_day"),
    option: {
      grid: { top: 44, right: 16, bottom: 28, left: 42, containLabel: false },
      legend: {
        top: 0,
        left: 0,
        data: ["Kỳ này", "Kỳ đối chiếu"]
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params) => {
          const list = Array.isArray(params) ? params : [params];
          const d = list[0]?.data || {};
          const delta = calcDeltaPercent(d.rawValue ?? 0, d.prevValue ?? 0);
          return [
            `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(d.metricLabel || list[0]?.name || "")}</div>`,
            `<div>Kỳ này: <b>${escapeHtml(d.formattedCurr || "0")}</b></div>`,
            `<div>Kỳ đối chiếu: <b>${escapeHtml(d.formattedPrev || "0")}</b></div>`,
            delta !== null ? `<div>Biến động: <b>${formatSignedDelta(delta)}</b></div>` : ""
          ].join("");
        }
      },
      xAxis: {
        type: "category",
        data: pairs.map((p) => p.label)
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 115,
        axisLabel: { formatter: (v) => (v <= 100 ? `${v}%` : "") }
      },
      series: [
        {
          name: "Kỳ này",
          type: "bar",
          barMaxWidth: 24,
          barGap: "36%",
          itemStyle: {
            color: accentColor,
            borderRadius: [4, 4, 0, 0]
          },
          label: {
            show: true,
            position: "top",
            fontSize: 10.5,
            color: SELINE_COLORS.ink,
            formatter: (params) => params?.data?.shortLabel || ""
          },
          data: currSeriesData
        },
        {
          name: "Kỳ đối chiếu",
          type: "bar",
          barMaxWidth: 26,
          itemStyle: {
            color: SELINE_COLORS.stoneMuted,
            borderRadius: [4, 4, 0, 0]
          },
          label: {
            show: true,
            position: "top",
            fontSize: 10.5,
            color: SELINE_COLORS.warmGray,
            formatter: (params) => params?.data?.shortLabel || ""
          },
          data: prevSeriesData
        }
      ]
    }
  };
}

/**
 * B2: Grouped horizontal bar comparing % Spend vs % Messages per Ad Set or individual Ad.
 */
export function buildProjectContributionOption(
  adGroups,
  { level = "adset", onlyActive = true, limit = 8, palette = "seline" } = {}
) {
  const accentColor =
    palette === "classic" ? CLASSIC_PDF_COLORS.primary : SELINE_COLORS.cyan;
  const filtered = (adGroups || []).filter(
    (g) => g && (!onlyActive || isActiveCampaignRow(g))
  );

  let sourceRows;
  if (level === "adset") {
    sourceRows = rollupAdGroupsByAdSet(filtered);
  } else {
    sourceRows = filtered.map((g) => ({
      ...g,
      name: g.adName || g.name || g.adsetName || g.campaignName || "—"
    }));
  }

  const totalSpend = sourceRows.reduce((acc, r) => acc + (Number(r.spend) || 0), 0);
  const totalMessages = sourceRows.reduce(
    (acc, r) => acc + (Number(r.messages) || 0),
    0
  );

  const ranked = sourceRows
    .map((r) => {
      const spend = Number(r.spend) || 0;
      const messages = Number(r.messages) || 0;
      return {
        id: r.id || "",
        name: String(r.name || r.adsetName || "—"),
        spend,
        messages,
        cpr: messages > 0 ? Math.round(spend / messages) : 0,
        spendPct:
          totalSpend > 0 ? Number(((spend / totalSpend) * 100).toFixed(1)) : 0,
        msgPct:
          totalMessages > 0
            ? Number(((messages / totalMessages) * 100).toFixed(1))
            : 0
      };
    })
    .sort((a, b) => b.spend - a.spend || b.messages - a.messages)
    .slice(0, Math.max(1, Number(limit) || 8));

  if (ranked.length === 0) {
    return {
      rows: [],
      option: {
        title: {
          text: "Chưa có dữ liệu nhóm/quảng cáo",
          left: "center",
          top: "center",
          textStyle: { fontSize: 13, color: SELINE_COLORS.warmGray, fontWeight: 400 }
        },
        xAxis: { type: "value" },
        yAxis: { type: "category", data: [] },
        series: []
      }
    };
  }

  const reversed = [...ranked].reverse();

  return {
    rows: ranked,
    option: {
      grid: { top: 38, right: 24, bottom: 20, left: 12, containLabel: true },
      legend: {
        top: 0,
        left: 0,
        data: ["% Chi phí", "% Tin nhắn"]
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params) => {
          const list = Array.isArray(params) ? params : [params];
          const d = list[0]?.data || {};
          return [
            `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(d.fullName || list[0]?.name || "")}</div>`,
            `<div>Chi phí: <b>${fmtCurrency(d.spend || 0)}</b> (${fmtPercent(d.spendPct || 0, 1)})</div>`,
            `<div>Tin nhắn: <b>${fmtVN(d.messages || 0)}</b> (${fmtPercent(d.msgPct || 0, 1)})</div>`,
            `<div>CP/KQ: <b>${d.cpr > 0 ? fmtCurrency(d.cpr) : "—"}</b></div>`
          ].join("");
        }
      },
      xAxis: {
        type: "value",
        max: (val) => Math.max(20, Math.min(100, Math.ceil((val.max || 0) / 10) * 10)),
        axisLabel: { formatter: (v) => `${v}%` }
      },
      yAxis: {
        type: "category",
        data: reversed.map((r) => truncateLabel(r.name, 26))
      },
      series: [
        {
          name: "% Chi phí",
          type: "bar",
          barMaxWidth: 11,
          itemStyle: {
            color: SELINE_COLORS.soot,
            borderRadius: [0, 3, 3, 0]
          },
          data: reversed.map((r) => ({
            value: r.spendPct,
            fullName: r.name,
            spend: r.spend,
            messages: r.messages,
            cpr: r.cpr,
            spendPct: r.spendPct,
            msgPct: r.msgPct
          }))
        },
        {
          name: "% Tin nhắn",
          type: "bar",
          barMaxWidth: 11,
          itemStyle: {
            color: accentColor,
            borderRadius: [0, 3, 3, 0]
          },
          data: reversed.map((r) => ({
            value: r.msgPct,
            fullName: r.name,
            spend: r.spend,
            messages: r.messages,
            cpr: r.cpr,
            spendPct: r.spendPct,
            msgPct: r.msgPct
          }))
        }
      ]
    }
  };
}

/**
 * B3: 4-Stage Ad Conversion Funnel + Audience Frequency Fatigue Indicator.
 */
export function buildProjectFunnelAndFrequency(totals = {}, { palette = "seline" } = {}) {
  const impressions = Math.max(0, Number(totals?.impressions) || 0);
  const reach = Math.max(0, Number(totals?.reach) || 0);
  const engagement = Math.max(0, Number(totals?.engagement) || 0);
  const messages = Math.max(0, Number(totals?.messages) || 0);

  let frequency = 0;
  let fatigueLevel = "empty";
  let fatigueLabel = "Chưa có dữ liệu tiếp cận";

  if (reach > 0) {
    frequency = Number((impressions / reach).toFixed(2));
    if (frequency <= 2.2) {
      fatigueLevel = "fresh";
      fatigueLabel = "Phân phối tươi mới";
    } else if (frequency <= 3.2) {
      fatigueLevel = "watch";
      fatigueLabel = "Tần suất tăng — theo dõi lặp tệp";
    } else {
      fatigueLevel = "high";
      fatigueLabel = "Tần suất cao — nguy cơ bão hòa tệp khách hàng";
    }
  }

  const stagePalette =
    palette === "classic"
      ? [
          SELINE_COLORS.soot,
          CLASSIC_PDF_COLORS.dark,
          CLASSIC_PDF_COLORS.primary,
          CLASSIC_PDF_COLORS.sage
        ]
      : [
          SELINE_COLORS.soot,
          SELINE_COLORS.indigo,
          SELINE_COLORS.ok,
          SELINE_COLORS.cyan
        ];

  const isAllZero =
    impressions === 0 && reach === 0 && engagement === 0 && messages === 0;

  const engRate =
    impressions > 0 ? Number(((engagement / impressions) * 100).toFixed(2)) : 0;
  const msgPerReach =
    reach > 0 ? Number(((messages / reach) * 100).toFixed(2)) : 0;

  const funnelData = [
    {
      name: "Hiển thị",
      value: impressions,
      rateText: "100%",
      itemStyle: { color: stagePalette[0] }
    },
    {
      name: "Tiếp cận",
      value: reach,
      rateText:
        impressions > 0
          ? fmtPercent((reach / impressions) * 100, 1)
          : "0%",
      itemStyle: { color: stagePalette[1] }
    },
    {
      name: "Tương tác",
      value: engagement,
      rateText: `${fmtPercent(engRate, 2)} / HT`,
      itemStyle: { color: stagePalette[2] }
    },
    {
      name: "Tin nhắn",
      value: messages,
      rateText: `${fmtPercent(msgPerReach, 2)} / TC`,
      itemStyle: { color: stagePalette[3] }
    }
  ];

  return {
    frequency,
    fatigueLevel,
    fatigueLabel,
    option: isAllZero
      ? {
          title: {
            text: "Chưa có dữ liệu phễu trong kỳ",
            left: "center",
            top: "center",
            textStyle: {
              fontSize: 13,
              color: SELINE_COLORS.warmGray,
              fontWeight: 400
            }
          },
          series: []
        }
      : {
          tooltip: {
            trigger: "item",
            formatter: (params) => {
              const d = params?.data || {};
              return [
                `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(d.name || params?.name || "")}</div>`,
                `<div>Số lượng: <b>${fmtVN(d.value || 0)}</b></div>`,
                `<div>Tỷ lệ chuyển tiếp: <b>${escapeHtml(d.rateText || "—")}</b></div>`
              ].join("");
            }
          },
          series: [
            {
              name: "Phễu chuyển đổi",
              type: "funnel",
              left: "2%",
              top: 14,
              bottom: 14,
              width: "36%",
              min: 0,
              max: Math.max(impressions, reach, engagement, messages, 1),
              minSize: "24%",
              maxSize: "96%",
              sort: "none",
              gap: 4,
              itemStyle: {
                borderColor: SELINE_COLORS.white,
                borderWidth: 1.5
              },
              label: {
                show: true,
                position: "right",
                fontFamily: CHART_FONT_FAMILY,
                color: SELINE_COLORS.ink,
                fontSize: 11,
                overflow: "truncate",
                formatter: (params) => {
                  const d = params?.data || {};
                  return `${d.name}: ${fmtVN(d.value || 0)} (${d.rateText || ""})`;
                }
              },
              labelLine: {
                length: 6,
                lineStyle: { color: SELINE_COLORS.stoneMuted, width: 1 }
              },
              data: funnelData
            }
          ]
        }
  };
}

/**
 * B4: Period-over-Period Delta Chart with Inverted Cost Polarity on CP/KQ and zero-denominator protection.
 */
export function buildProjectPeriodDeltaOption(adGroups, { onlyActive = true } = {}) {
  const rows = (adGroups || []).filter(
    (g) => g && (!onlyActive || isActiveCampaignRow(g))
  );

  let spend = 0;
  let prevSpend = 0;
  let messages = 0;
  let prevMessages = 0;
  let reach = 0;
  let prevReach = 0;
  let engagement = 0;
  let prevEngagement = 0;
  let impressions = 0;
  let prevImpressions = 0;

  for (const g of rows) {
    spend += Number(g.spend) || 0;
    prevSpend += Number(g.prevSpend) || 0;
    messages += Number(g.messages) || 0;
    prevMessages += Number(g.prevMessages) || 0;
    reach += Number(g.reach) || 0;
    prevReach += Number(g.prevReach) || 0;
    engagement += Number(g.engagement) || 0;
    prevEngagement += Number(g.prevEngagement) || 0;
    impressions += Number(g.impressions) || 0;
    prevImpressions += Number(g.prevImpressions) || 0;
  }

  const hasComparison =
    prevSpend > 0 ||
    prevMessages > 0 ||
    prevReach > 0 ||
    prevEngagement > 0 ||
    prevImpressions > 0;

  const currCpr = messages > 0 ? Math.round(spend / messages) : null;
  const prevCpr = prevMessages > 0 ? Math.round(prevSpend / prevMessages) : null;

  const specs = [
    { key: "messages", label: "Tin nhắn", curr: messages, prev: prevMessages, polarity: "volume" },
    { key: "cpr", label: "CP/KQ", curr: currCpr, prev: prevCpr, polarity: "cost_inverted", isMoney: true },
    { key: "reach", label: "Tiếp cận", curr: reach, prev: prevReach, polarity: "volume" },
    { key: "engagement", label: "Tương tác", curr: engagement, prev: prevEngagement, polarity: "volume" },
    { key: "impressions", label: "Hiển thị", curr: impressions, prev: prevImpressions, polarity: "volume" },
    { key: "spend", label: "Chi phí", curr: spend, prev: prevSpend, polarity: "neutral", isMoney: true }
  ];

  const items = specs.map((sp) => {
    let deltaPct = null;
    if (sp.key === "cpr") {
      if (sp.curr !== null && sp.prev !== null && sp.prev > 0) {
        deltaPct = calcDeltaPercent(sp.curr, sp.prev);
      }
    } else if (sp.prev > 0) {
      deltaPct = calcDeltaPercent(sp.curr, sp.prev);
    }

    let sentiment = "neutral";
    let color = SELINE_COLORS.warmGray;

    if (deltaPct !== null && Number.isFinite(deltaPct)) {
      if (sp.polarity === "cost_inverted") {
        if (deltaPct < 0) {
          sentiment = "positive";
          color = SELINE_COLORS.ok;
        } else if (deltaPct > 0) {
          sentiment = "negative";
          color = SELINE_COLORS.err;
        }
      } else if (sp.polarity === "volume") {
        if (deltaPct > 0) {
          sentiment = "positive";
          color = SELINE_COLORS.ok;
        } else if (deltaPct < 0) {
          sentiment = "negative";
          color = SELINE_COLORS.err;
        }
      }
    }

    return {
      key: sp.key,
      label: sp.label,
      current: sp.curr ?? 0,
      previous: sp.prev ?? 0,
      isMoney: Boolean(sp.isMoney),
      deltaPct,
      sentiment,
      color
    };
  });

  if (!hasComparison) {
    return {
      hasComparison: false,
      items,
      option: {
        title: {
          text: "Kỳ đối chiếu chưa có dữ liệu phát sinh",
          left: "center",
          top: "center",
          textStyle: {
            fontSize: 13,
            color: SELINE_COLORS.warmGray,
            fontWeight: 400
          }
        },
        xAxis: { type: "value", show: false },
        yAxis: { type: "category", show: false, data: [] },
        series: []
      }
    };
  }

  const reversed = [...items].reverse();

  return {
    hasComparison: true,
    items,
    option: {
      grid: { top: 20, right: 56, bottom: 20, left: 12, containLabel: true },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params) => {
          const first = Array.isArray(params) ? params[0] : params;
          const d = first?.data || {};
          const fmtVal = (v) => (d.isMoney ? fmtCurrency(v) : fmtVN(v));
          return [
            `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(d.label || first?.name || "")}</div>`,
            `<div>Kỳ này: <b>${fmtVal(d.current || 0)}</b></div>`,
            `<div>Kỳ trước: <b>${fmtVal(d.previous || 0)}</b></div>`,
            `<div>Biến động: <b>${formatSignedDelta(d.deltaPct)}</b></div>`
          ].join("");
        }
      },
      xAxis: {
        type: "value",
        axisLabel: { formatter: (v) => `${v > 0 ? "+" : ""}${v}%` }
      },
      yAxis: {
        type: "category",
        data: reversed.map((it) => truncateLabel(it.label, 26))
      },
      series: [
        {
          name: "% Biến động",
          type: "bar",
          barMaxWidth: 16,
          label: {
            show: true,
            position: "right",
            fontFamily: CHART_FONT_FAMILY,
            fontSize: 11,
            color: SELINE_COLORS.ink,
            formatter: (params) => formatSignedDelta(params?.data?.deltaPct ?? null)
          },
          data: reversed.map((it) => ({
            value: it.deltaPct !== null && Number.isFinite(it.deltaPct) ? it.deltaPct : 0,
            label: it.label,
            current: it.current,
            previous: it.previous,
            isMoney: it.isMoney,
            deltaPct: it.deltaPct,
            sentiment: it.sentiment,
            itemStyle: {
              color: it.color,
              borderRadius:
                (it.deltaPct || 0) >= 0 ? [0, 3, 3, 0] : [3, 0, 0, 3]
            }
          }))
        }
      ]
    }
  };
}

/**
 * Synchronous dual inline <svg> charts section for Printable A4 PDF & Batch ZIP reports.
 * Supports both buildPdfProjectChartsHtml({ selectedGroups, dailyRows, totals, pdfTheme })
 * and buildPdfProjectChartsHtml(prep, { pdfTheme }).
 */
export function buildPdfProjectChartsHtml(prepOrOpts = {}, extraOpts = {}) {
  const merged = { ...(prepOrOpts || {}), ...(extraOpts || {}) };
  const selectedGroups = Array.isArray(merged.selectedGroups)
    ? merged.selectedGroups
    : Array.isArray(merged.rows)
    ? merged.rows
    : [];
  const dailyRows = Array.isArray(merged.dailyRows) ? merged.dailyRows : [];
  const totals = merged.totals || {};
  const pdfTheme = merged.pdfTheme === "classic" ? "classic" : "modern";
  const accentColor =
    pdfTheme === "classic" ? CLASSIC_PDF_COLORS.primary : SELINE_COLORS.cyan;

  const groupedDays = groupDailyRowsByDate(dailyRows);
  let leftTitle = "";
  let leftOption = null;

  if (groupedDays.length > 1) {
    leftTitle = "Diễn biến Chi phí & Tin nhắn theo ngày";
    const built = buildProjectDailyComboOption(
      { dailyMetrics: dailyRows, adGroups: selectedGroups },
      { metric: "messages", onlyActive: false, palette: pdfTheme }
    );
    leftOption = {
      ...built.option,
      grid: { top: 42, right: 44, bottom: 26, left: 48, containLabel: false }
    };
  } else {
    leftTitle = "Phễu chuyển đổi hiệu quả quảng cáo";
    const computedTotals =
      totals &&
      (totals.impressions !== undefined ||
        totals.reach !== undefined ||
        totals.engagement !== undefined ||
        totals.messages !== undefined)
        ? totals
        : selectedGroups.reduce(
            (acc, g) => ({
              impressions: acc.impressions + (Number(g.impressions) || 0),
              reach: acc.reach + (Number(g.reach) || 0),
              engagement: acc.engagement + (Number(g.engagement) || 0),
              messages: acc.messages + (Number(g.messages) || 0)
            }),
            { impressions: 0, reach: 0, engagement: 0, messages: 0 }
          );
    const builtFunnel = buildProjectFunnelAndFrequency(computedTotals, {
      palette: pdfTheme
    });
    leftOption = builtFunnel.option;
  }

  // Right chart: % Chi phí vs % Tin nhắn of selectedGroups (preserving selected row granularity)
  const rightTitle = "Tỷ trọng % Chi phí vs % Tin nhắn";
  const preparedRows = selectedGroups.map((g) => ({
    ...g,
    name: g.adName || g.name || g.adsetName || g.campaignName || "—"
  }));
  const rightBuilt = buildProjectContributionOption(preparedRows, {
    level: "selected",
    onlyActive: false,
    limit: 6,
    palette: pdfTheme
  });
  const rightOption = {
    ...rightBuilt.option,
    grid: { top: 34, right: 20, bottom: 16, left: 12, containLabel: true }
  };

  // Ensure accentColor is explicitly present even when rightBuilt is empty
  if (!rightOption.color) {
    rightOption.color = [SELINE_COLORS.soot, accentColor];
  }

  const leftSvg = renderChartSvg(leftOption, {
    width: 440,
    height: 196,
    palette: pdfTheme
  });
  const rightSvg = renderChartSvg(rightOption, {
    width: 440,
    height: 196,
    palette: pdfTheme
  });

  return `
<section class="pdf-charts-section" style="break-inside: avoid; page-break-inside: avoid;">
  <div class="pdf-charts-grid">
    <div class="pdf-chart-box">
      <div class="pdf-chart-title">${escapeHtml(leftTitle)}</div>
      <div class="pdf-chart-svg">${leftSvg}</div>
    </div>
    <div class="pdf-chart-box">
      <div class="pdf-chart-title">${escapeHtml(rightTitle)}</div>
      <div class="pdf-chart-svg">${rightSvg}</div>
    </div>
  </div>
</section>`.trim();
}
