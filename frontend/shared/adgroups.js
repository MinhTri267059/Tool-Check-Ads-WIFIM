/**
 * 3-tier Campaign -> AdSet -> Ad domain logic, operational classification, CSV/TSV/JSON import, and picker rendering.
 */

import { encodeJsAttrArg, escapeHtml, fmtPercent, fmtVN } from "../core/format.js";
import { icon } from "./icons.js";

function normKeyPart(val) {
  return String(val || "").trim().toLowerCase();
}

export function getAdItemCampaignKey(g) {
  return String(g?.campaignId || g?.campaignName || "__NO_CAMP__");
}

export function getAdItemAdSetKey(g) {
  return `${getAdItemCampaignKey(g)}::${String(g?.adsetId || g?.adsetName || g?.name || "__NO_ADSET__")}`;
}

export function getAdItemAdSetName(g) {
  return String(g?.adsetName || g?.name || g?.campaignName || "—");
}

export function getAdItemDisplayName(g) {
  return String(g?.adName || g?.name || g?.adsetName || g?.campaignName || "—");
}

export function isActiveCampaignRow(g) {
  if (!g) return false;
  if ((Number(g.spend) || 0) > 0) return true;
  if (g.status === "active") return true;
  const deliv = String(g.delivery || "").toLowerCase();
  return (
    deliv.includes("đang hoạt động") ||
    deliv.includes("lỗi thanh toán") ||
    deliv.includes("lỗi phân phối") ||
    deliv === "active"
  );
}

export function isBillingOrDeliveryIssueRow(g) {
  if (!g) return false;
  const deliv = String(g.delivery || "").toLowerCase();
  const statusUpper = String(g.status || "").toUpperCase();
  return (
    deliv.includes("lỗi thanh toán") ||
    deliv.includes("lỗi phân phối") ||
    deliv.includes("lỗi") ||
    statusUpper === "PENDING_BILLING_INFO" ||
    statusUpper === "WITH_ISSUES"
  );
}

export function getReportSelectedAdGroups(adGroups, onlyActive = true) {
  return (adGroups || []).filter((g) => {
    if (!g || g.includeInReport === false) return false;
    if (onlyActive && !isActiveCampaignRow(g)) return false;
    return true;
  });
}

export function rollupAdGroupsByAdSet(adGroups, projMeta = null) {
  const adsetMap = new Map();
  for (const g of adGroups || []) {
    if (!g) continue;
    const projId = projMeta ? projMeta.id : (g._projectId || "");
    const projName = projMeta ? projMeta.name : (g._projectName || "");
    const accId = projMeta ? projMeta.accountId : (g._accountId || "");
    const accName = projMeta ? projMeta.accountName : (g._accountName || "");
    const asName = getAdItemAdSetName(g);
    const cKey = normKeyPart(g.campaignId || g.campaignName);
    const asKey = `${projId}||${cKey}||${String(g.adsetId || "")}||${normKeyPart(asName)}`;
    const uiAdsetKey = getAdItemAdSetKey(g);

    if (!adsetMap.has(asKey)) {
      adsetMap.set(asKey, {
        id: g.adsetId ? `adset_${g.adsetId}` : (g.id || uiAdsetKey),
        _adsetKey: uiAdsetKey,
        _projectId: projId,
        _projectName: projName,
        _accountId: accId,
        _accountName: accName,
        campaignId: g.campaignId || "",
        campaignName: g.campaignName || "",
        adsetId: g.adsetId || "",
        adsetName: asName,
        adId: "",
        adName: "",
        name: asName,
        objective: g.objective || "",
        attributionSetting: g.attributionSetting || "7 ngày click hoặc 1 ngày xem",
        resultType: g.resultType || "Lượt bắt đầu trò chuyện",
        budgetType: g.budgetType || "Ngân sách nhóm QC",
        budget: Number(g.budget) || 0,
        status: g.status || "paused",
        delivery: g.delivery || "Đang tắt",
        messages: 0,
        orders: 0,
        gmv: 0,
        engagement: 0,
        impressions: 0,
        reach: 0,
        spend: 0,
        prevSpend: 0,
        prevMessages: 0,
        prevGmv: 0,
        prevEngagement: 0,
        prevReach: 0,
        prevImpressions: 0,
        cpm: 0,
        ctr: 0,
        cpc: 0,
        includeInReport: false,
        _cpcClicks: 0,
        _ctrClicks: 0,
        _childAdIds: [],
        _childAdNames: []
      });
    }

    const entry = adsetMap.get(asKey);
    const bVal = Number(g.budget) || 0;
    if (bVal > entry.budget) {
      entry.budget = bVal;
      entry.budgetType = g.budgetType || entry.budgetType;
    }

    const gDelivLow = String(g.delivery || "").toLowerCase();
    const eDelivLow = String(entry.delivery || "").toLowerCase();
    if (g.status === "active") {
      entry.status = "active";
      if (
        gDelivLow.includes("lỗi") ||
        gDelivLow.includes("đang hoạt động") ||
        eDelivLow.includes("đang tắt") ||
        eDelivLow.includes("hoàn tất")
      ) {
        if (!eDelivLow.includes("lỗi") || gDelivLow.includes("lỗi")) {
          entry.delivery = g.delivery || "Đang hoạt động";
        }
      }
    } else if (entry.status !== "active" && g.status === "review") {
      entry.status = "review";
      entry.delivery = g.delivery || "Đang xét duyệt";
    } else if (gDelivLow.includes("lỗi") && !eDelivLow.includes("lỗi")) {
      entry.delivery = g.delivery;
    }

    const s = Number(g.spend) || 0;
    const impVal = Number(g.impressions) || 0;
    const cpcVal = Number(g.cpc) || 0;
    const ctrVal = Number(g.ctr) || 0;

    entry.messages += Number(g.messages) || 0;
    entry.orders += Number(g.orders) || 0;
    entry.gmv += Number(g.gmv) || 0;
    entry.engagement += Number(g.engagement) || 0;
    entry.impressions += impVal;
    entry.reach += Number(g.reach) || 0;
    entry.spend += s;

    entry.prevSpend += Number(g.prevSpend) || 0;
    entry.prevMessages += Number(g.prevMessages) || 0;
    entry.prevGmv += Number(g.prevGmv) || 0;
    entry.prevEngagement += Number(g.prevEngagement) || 0;
    entry.prevReach += Number(g.prevReach) || 0;
    entry.prevImpressions += Number(g.prevImpressions) || 0;

    if (cpcVal > 0 && s > 0) {
      entry._cpcClicks += s / cpcVal;
    }
    if (ctrVal > 0 && impVal > 0) {
      entry._ctrClicks += (impVal * ctrVal) / 100;
    }
    if (g.includeInReport !== false) {
      entry.includeInReport = true;
    }
    if (g.id) {
      entry._childAdIds.push(g.id);
    }
    const childAdLabel = String(g.adName || "").trim();
    if (childAdLabel && childAdLabel !== asName && !entry._childAdNames.includes(childAdLabel)) {
      entry._childAdNames.push(childAdLabel);
    }
  }

  return Array.from(adsetMap.values()).map((entry) => {
    const spend = entry.spend;
    const imp = entry.impressions;
    const eng = entry.engagement;
    entry.cpm = imp > 0 ? Math.round((spend / imp) * 1000) : 0;
    entry.cpc = entry._cpcClicks > 0 ? Math.round(spend / entry._cpcClicks) : (eng > 0 ? Math.round(spend / eng) : 0);
    entry.ctr =
      imp > 0 && entry._ctrClicks > 0
        ? Number(((entry._ctrClicks / imp) * 100).toFixed(2))
        : (imp > 0 && entry._cpcClicks > 0 ? Number(((entry._cpcClicks / imp) * 100).toFixed(2)) : 0);
    delete entry._cpcClicks;
    delete entry._ctrClicks;
    return entry;
  });
}

export function computeTotalsFromAdGroups(adGroups) {
  const groups = (adGroups || []).filter((g) => g && g.includeInReport !== false);
  let spend = 0;
  let messages = 0;
  let gmv = 0;
  let orders = 0;
  let engagement = 0;
  let reach = 0;
  let impressions = 0;
  let weightedClicks = 0;

  for (const g of groups) {
    const s = Number(g.spend) || 0;
    const m = Number(g.messages) || 0;
    const rev = Number(g.gmv) || 0;
    const ord = Number(g.orders) || 0;
    const eng = Number(g.engagement) || 0;
    const r = Number(g.reach) || 0;
    const imp = Number(g.impressions) || 0;
    const cpcVal = Number(g.cpc) || 0;

    spend += s;
    messages += m;
    gmv += rev;
    orders += ord;
    engagement += eng;
    reach += r;
    impressions += imp;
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
    avgCtr,
    groups
  };
}

/**
 * Calm Seline replacement for the legacy stock-ticker radar:
 * classifies rolled Ad Sets into operational highlights and actionable alerts (zero emojis).
 */
export function classifyOperationalItems(rolledAdSets) {
  const list = Array.isArray(rolledAdSets) ? rolledAdSets : [];
  const highlights = [];
  const alerts = [];

  // Compute baseline CP/KQ per project (or globally if ungrouped)
  const projBuckets = new Map();
  for (const ag of list) {
    const pid = ag._projectId || "__GLOBAL__";
    if (!projBuckets.has(pid)) projBuckets.set(pid, []);
    projBuckets.get(pid).push(ag);
  }
  const projAvgCpr = new Map();
  for (const [pid, items] of projBuckets.entries()) {
    const t = computeTotalsFromAdGroups(items);
    projAvgCpr.set(pid, t.cpr || 50000);
  }

  for (let idx = 0; idx < list.length; idx++) {
    const ag = list[idx];
    if (!ag) continue;
    const pid = ag._projectId || "__GLOBAL__";
    const avgCpr = projAvgCpr.get(pid) || 50000;

    const spend = Number(ag.spend) || 0;
    const messages = Number(ag.messages) || 0;
    const gmv = Number(ag.gmv) || 0;
    const engagement = Number(ag.engagement) || 0;
    const reach = Number(ag.reach) || 0;
    const cpc = Number(ag.cpc) || 0;
    const ctr = Number(ag.ctr) || 0;
    const cpm = Number(ag.cpm) || 0;
    const cpr = messages > 0 ? Math.round(spend / messages) : 0;
    const roas = spend > 0 && gmv > 0 ? Number((gmv / spend).toFixed(1)) : 0;
    const displayAdSetName = getAdItemAdSetName(ag);
    const hasIssue = isBillingOrDeliveryIssueRow(ag);

    // 1. Operational Highlights
    let posSummary = "";
    if (spend > 0) {
      if (messages >= 1 || gmv > 0) {
        if (cpr === 0 || cpr <= avgCpr * 1.35 || roas >= 3) {
          posSummary =
            gmv > 0
              ? `+${fmtVN(messages)} tin nhắn · GMV ${fmtVN(gmv)}đ (ROAS ${roas}x)`
              : `+${fmtVN(messages)} tin nhắn · CP/KQ ${fmtVN(cpr)}đ`;
        }
      } else if (engagement >= 20 && (ctr >= 2.0 || (cpc > 0 && cpc <= 3000))) {
        posSummary = `+${fmtVN(engagement)} tương tác · CTR ${fmtPercent(ctr, 2)}`;
      } else if (reach >= 5000 && cpm > 0 && cpm <= 8000 && cpc <= 3500) {
        posSummary = `+${fmtVN(reach)} tiếp cận · CPM ${fmtVN(cpm)}đ`;
      }
    }

    if (posSummary) {
      highlights.push({
        projectId: ag._projectId || "",
        projectName: ag._projectName || "",
        accountId: ag._accountId || "",
        accountName: ag._accountName || "",
        campaignName: ag.campaignName || "",
        adsetId: ag.adsetId || "",
        adsetName: displayAdSetName,
        name: displayAdSetName,
        delivery: ag.delivery || "Đang hoạt động",
        hasIssue,
        spend,
        messages,
        gmv,
        engagement,
        reach,
        cpr,
        cpc,
        ctr,
        cpm,
        summary: posSummary,
        score: messages * 10000 + gmv / 100 + engagement * 50 + reach
      });
    }

    // 2. Operational Alerts (billing/delivery issues, high CP/KQ, high CPC / low CTR, spend with 0 results, 0đ stuck)
    const alertReasons = [];
    const tags = [];
    let severity = "medium";

    if (hasIssue) {
      alertReasons.push(ag.delivery || "Lỗi thanh toán / Phân phối");
      tags.push("billing_issue");
      severity = "high";
    }

    if (spend === 0) {
      alertReasons.push(`0đ chi tiêu (${ag.delivery || "Đang tắt"})`);
      tags.push("zero_spend");
      if (!hasIssue) severity = "low";
    } else if (messages > 0 && cpr > avgCpr * 1.35) {
      alertReasons.push(`CP/KQ cao (${fmtVN(cpr)}đ/mess · ${fmtVN(messages)} tin nhắn)`);
      tags.push("high_cpr");
      severity = "high";
    } else if (cpc >= 5000 || (ctr > 0 && ctr < 0.25)) {
      alertReasons.push(`CPC cao (${fmtVN(cpc)}đ) · CTR thấp ${fmtPercent(ctr, 2)}`);
      tags.push("high_cpc");
      severity = "high";
    } else if (messages === 0 && gmv === 0) {
      alertReasons.push(`Đã chi ${fmtVN(spend)}đ chưa ra tin nhắn (${fmtVN(engagement)} TT)`);
      tags.push("no_results");
      if (spend > 50000) severity = "high";
    }

    if (alertReasons.length > 0) {
      alerts.push({
        projectId: ag._projectId || "",
        projectName: ag._projectName || "",
        accountId: ag._accountId || "",
        accountName: ag._accountName || "",
        campaignName: ag.campaignName || "",
        adsetId: ag.adsetId || "",
        adsetName: displayAdSetName,
        name: displayAdSetName,
        delivery: ag.delivery || "Đang tắt",
        spend,
        messages,
        cpr,
        cpc,
        ctr,
        tags,
        severity,
        reason: alertReasons.join(" · ")
      });
    }
  }

  highlights.sort((a, b) => b.score - a.score);
  const sevWeight = { high: 3, medium: 2, low: 1 };
  alerts.sort((a, b) => {
    const sw = (sevWeight[b.severity] || 0) - (sevWeight[a.severity] || 0);
    if (sw !== 0) return sw;
    return b.spend - a.spend;
  });

  return { highlights, alerts };
}

export function buildThreeTierPickerTree(adGroups, searchQuery = "") {
  const q = normKeyPart(searchQuery);
  const campMap = new Map();

  for (const g of adGroups || []) {
    if (!g) continue;
    const cName = String(g.campaignName || "Chưa phân loại chiến dịch");
    const cKey = getAdItemCampaignKey(g);
    const asName = getAdItemAdSetName(g);
    const asKey = getAdItemAdSetKey(g);
    const adName = getAdItemDisplayName(g);

    const campMatches = !q || normKeyPart(cName).includes(q);
    const adsetMatches = !q || normKeyPart(asName).includes(q);
    const adMatches = !q || normKeyPart(adName).includes(q);
    if (!campMatches && !adsetMatches && !adMatches) continue;

    if (!campMap.has(cKey)) {
      campMap.set(cKey, {
        campaignKey: cKey,
        campaignName: cName,
        adsetsMap: new Map(),
        totalSpend: 0,
        totalMessages: 0,
        totalCount: 0,
        checkedCount: 0,
        hasActive: false,
        autoExpand: false
      });
    }
    const cNode = campMap.get(cKey);
    if (!cNode.adsetsMap.has(asKey)) {
      cNode.adsetsMap.set(asKey, {
        adsetKey: asKey,
        adsetName: asName,
        ads: [],
        totalSpend: 0,
        totalMessages: 0,
        totalCount: 0,
        checkedCount: 0,
        hasActive: false,
        autoExpand: false
      });
    }
    const asNode = cNode.adsetsMap.get(asKey);

    const spendVal = Number(g.spend) || 0;
    const msgVal = Number(g.messages) || 0;
    const isChecked = g.includeInReport !== false;
    const isAct = isActiveCampaignRow(g);

    asNode.ads.push(g);
    asNode.totalSpend += spendVal;
    asNode.totalMessages += msgVal;
    asNode.totalCount += 1;
    if (isChecked) asNode.checkedCount += 1;
    if (isAct) asNode.hasActive = true;
    if (q && adMatches && !adsetMatches) asNode.autoExpand = true;

    cNode.totalSpend += spendVal;
    cNode.totalMessages += msgVal;
    cNode.totalCount += 1;
    if (isChecked) cNode.checkedCount += 1;
    if (isAct) cNode.hasActive = true;
    if (q && (adsetMatches || adMatches) && !campMatches) cNode.autoExpand = true;
  }

  const result = [];
  for (const cNode of campMap.values()) {
    const adsets = Array.from(cNode.adsetsMap.values()).map((asNode) => {
      asNode.ads.sort((a, b) => {
        const aAct = isActiveCampaignRow(a) ? 1 : 0;
        const bAct = isActiveCampaignRow(b) ? 1 : 0;
        if (aAct !== bAct) return bAct - aAct;
        return (Number(b.spend) || 0) - (Number(a.spend) || 0);
      });
      const hasDistinctChildAds =
        asNode.ads.length > 1 ||
        asNode.ads.some((x) => Boolean(x.adId) || (x.adName && x.adName !== asNode.adsetName));
      return {
        ...asNode,
        hasDistinctChildAds,
        allChecked: asNode.totalCount > 0 && asNode.checkedCount === asNode.totalCount,
        partiallyChecked: asNode.checkedCount > 0 && asNode.checkedCount < asNode.totalCount
      };
    });

    adsets.sort((a, b) => {
      if (a.hasActive !== b.hasActive) return a.hasActive ? -1 : 1;
      return b.totalSpend - a.totalSpend;
    });

    result.push({
      campaignKey: cNode.campaignKey,
      campaignName: cNode.campaignName,
      adsets,
      totalSpend: cNode.totalSpend,
      totalMessages: cNode.totalMessages,
      totalCount: cNode.totalCount,
      checkedCount: cNode.checkedCount,
      hasActive: cNode.hasActive,
      autoExpand: cNode.autoExpand,
      allChecked: cNode.totalCount > 0 && cNode.checkedCount === cNode.totalCount,
      partiallyChecked: cNode.checkedCount > 0 && cNode.checkedCount < cNode.totalCount
    });
  }

  result.sort((a, b) => {
    if (a.hasActive !== b.hasActive) return a.hasActive ? -1 : 1;
    return b.totalSpend - a.totalSpend;
  });

  return result;
}

function buildActionAttr(handlerName, encodedArg, includeCheckedArg = false) {
  if (typeof handlerName !== "string" || !handlerName.trim()) return "";
  const fn = handlerName.trim();
  const call = includeCheckedArg
    ? `${fn}(decodeURIComponent('${encodedArg}'), this.checked)`
    : `${fn}(decodeURIComponent('${encodedArg}'))`;
  return includeCheckedArg ? ` onchange="${call}"` : ` onclick="${call}"`;
}

export function buildPickerChecklistHtml(adGroups, opts = {}) {
  const {
    mode = "tree",
    onlyActive = true,
    searchQuery = "",
    expandedCampSet = new Set(),
    expandedAdSetSet = new Set(),
    onToggleItem,
    onToggleCampGroup,
    onToggleAdSetGroup,
    onToggleExpandCamp,
    onToggleExpandAdSet
  } = opts;

  if (!adGroups || adGroups.length === 0) {
    return `<div class="picker-empty">Chưa có dữ liệu chiến dịch / nhóm quảng cáo nào.</div>`;
  }

  const q = normKeyPart(searchQuery);

  if (mode === "direct_ad") {
    const sorted = [...adGroups].sort((a, b) => {
      const aAct = isActiveCampaignRow(a) ? 1 : 0;
      const bAct = isActiveCampaignRow(b) ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      return (Number(b.spend) || 0) - (Number(a.spend) || 0);
    });
    const filtered = sorted.filter((g) => {
      if (!q) return true;
      const hay = `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase();
      return hay.includes(q);
    });
    if (filtered.length === 0) {
      return `<div class="picker-empty">Không tìm thấy quảng cáo khớp "${escapeHtml(searchQuery)}".</div>`;
    }
    return filtered
      .map((g) => {
        const isAct = isActiveCampaignRow(g);
        const hasIssue = isBillingOrDeliveryIssueRow(g);
        const isChecked = g.includeInReport !== false;
        const hiddenByAct = onlyActive && !isAct;
        const label = getAdItemDisplayName(g);
        const asName = getAdItemAdSetName(g);
        const subMeta = `${g.campaignName ? `Chiến dịch: ${g.campaignName}` : ""}${asName && asName !== label ? ` · Nhóm: ${asName}` : ""}`;
        const dotCls = hasIssue ? "warn" : isAct ? "ok" : "muted";
        const arg = encodeJsAttrArg(g.id);
        return `
        <label class="report-camp-item ${isChecked && !hiddenByAct ? "selected" : ""}" style="${hiddenByAct ? "opacity: 0.58;" : ""}">
          <div class="picker-item-left">
            <input type="checkbox" data-picker-action="toggle-item" data-picker-key="${escapeHtml(g.id)}" ${isChecked ? "checked" : ""}${buildActionAttr(onToggleItem, arg, true)} />
            <div class="picker-item-meta">
              <div class="picker-item-title">${icon("file-text", 13)} <span>${escapeHtml(label)}</span></div>
              ${subMeta ? `<div class="picker-item-sub">${escapeHtml(subMeta)}</div>` : ""}
              <div class="picker-item-status status-${dotCls}">
                <span class="status-dot status-dot-${dotCls}"></span>
                <span>${escapeHtml(g.delivery || (isAct ? "Đang hoạt động" : "Đang tắt"))}${hiddenByAct ? " (đang ẩn vì bật lọc QC hoạt động)" : ""}</span>
              </div>
            </div>
          </div>
          <div class="picker-item-metrics num">
            <div class="picker-item-spend">${fmtVN(g.spend)}đ</div>
            <div class="picker-item-msgs">${fmtVN(g.messages)} mess</div>
          </div>
        </label>
      `;
      })
      .join("");
  }

  const tree = buildThreeTierPickerTree(adGroups, searchQuery);
  if (tree.length === 0) {
    return `<div class="picker-empty">Không tìm thấy chiến dịch / nhóm quảng cáo khớp "${escapeHtml(searchQuery)}".</div>`;
  }

  return tree
    .map((cNode) => {
      const isCampExpanded = expandedCampSet.has(cNode.campaignKey) || cNode.autoExpand;
      const campBtnLabel = isCampExpanded
        ? `${icon("chevron-down", 12)} <span>Ẩn nhóm (${cNode.adsets.length})</span>`
        : `${icon("chevron-right", 12)} <span>Xem ${cNode.adsets.length} nhóm</span>`;
      const campArg = encodeJsAttrArg(cNode.campaignKey);

      const adsetsHtml = isCampExpanded
        ? `<div class="tree-children">
            ${cNode.adsets
              .map((asNode) => {
                const isAsExpanded = expandedAdSetSet.has(asNode.adsetKey) || asNode.autoExpand;
                const asWillShow = asNode.checkedCount > 0 && (!onlyActive || asNode.hasActive);

                if (!asNode.hasDistinctChildAds && asNode.ads.length === 1) {
                  const g = asNode.ads[0];
                  const isAct = isActiveCampaignRow(g);
                  const hasIssue = isBillingOrDeliveryIssueRow(g);
                  const isChecked = g.includeInReport !== false;
                  const hiddenByAct = onlyActive && !isAct;
                  const dotCls = hasIssue ? "warn" : isAct ? "ok" : "muted";
                  const arg = encodeJsAttrArg(g.id);
                  return `
                  <label class="report-camp-item ${isChecked && !hiddenByAct ? "selected" : ""}" style="${hiddenByAct ? "opacity: 0.58;" : ""}">
                    <div class="picker-item-left">
                      <input type="checkbox" data-picker-action="toggle-item" data-picker-key="${escapeHtml(g.id)}" ${isChecked ? "checked" : ""}${buildActionAttr(onToggleItem, arg, true)} />
                      <div class="picker-item-meta">
                        <div class="picker-item-title">${icon("folder", 13)} <span>${escapeHtml(asNode.adsetName)}</span></div>
                        <div class="picker-item-status status-${dotCls}">
                          <span class="status-dot status-dot-${dotCls}"></span>
                          <span>${escapeHtml(g.delivery || (isAct ? "Đang hoạt động" : "Đang tắt"))}${hiddenByAct ? " (đang ẩn vì bật lọc QC hoạt động)" : ""}</span>
                        </div>
                      </div>
                    </div>
                    <div class="picker-item-metrics num">
                      <div class="picker-item-spend">${fmtVN(g.spend)}đ</div>
                      <div class="picker-item-msgs">${fmtVN(g.messages)} mess</div>
                    </div>
                  </label>
                  `;
                }

                const adBtnLabel = isAsExpanded
                  ? `${icon("chevron-down", 12)} <span>Ẩn QC (${asNode.checkedCount}/${asNode.totalCount})</span>`
                  : `${icon("chevron-right", 12)} <span>Xem ${asNode.totalCount} QC (${asNode.checkedCount}/${asNode.totalCount})</span>`;
                const asArg = encodeJsAttrArg(asNode.adsetKey);

                const childAdsHtml = isAsExpanded
                  ? `<div class="tree-ad-children">
                      ${asNode.ads
                        .map((g) => {
                          const isAct = isActiveCampaignRow(g);
                          const hasIssue = isBillingOrDeliveryIssueRow(g);
                          const isChecked = g.includeInReport !== false;
                          const hiddenByAct = onlyActive && !isAct;
                          const dotCls = hasIssue ? "warn" : isAct ? "ok" : "muted";
                          const arg = encodeJsAttrArg(g.id);
                          return `
                          <label class="report-camp-item ${isChecked && !hiddenByAct ? "selected" : ""}" style="padding: 5px 7px; ${hiddenByAct ? "opacity: 0.58;" : ""}">
                            <div class="picker-item-left">
                              <input type="checkbox" data-picker-action="toggle-item" data-picker-key="${escapeHtml(g.id)}" ${isChecked ? "checked" : ""}${buildActionAttr(onToggleItem, arg, true)} />
                              <div class="picker-item-meta">
                                <div class="picker-item-title">${icon("file-text", 12)} <span>${escapeHtml(getAdItemDisplayName(g))}</span></div>
                                <div class="picker-item-status status-${dotCls}">
                                  <span class="status-dot status-dot-${dotCls}"></span>
                                  <span>${escapeHtml(g.delivery || (isAct ? "Đang hoạt động" : "Đang tắt"))}${hiddenByAct ? " (đang ẩn)" : ""}</span>
                                </div>
                              </div>
                            </div>
                            <div class="picker-item-metrics num">
                              <div class="picker-item-spend">${fmtVN(g.spend)}đ</div>
                              <div class="picker-item-msgs">${fmtVN(g.messages)} mess</div>
                            </div>
                          </label>
                          `;
                        })
                        .join("")}
                    </div>`
                  : "";

                return `
                <div class="tree-adset-group ${asWillShow ? "selected" : ""}">
                  <div class="tree-adset-header">
                    <label class="tree-camp-left">
                      <input type="checkbox" data-picker-action="toggle-adset" data-picker-key="${escapeHtml(asNode.adsetKey)}" ${asNode.allChecked ? "checked" : ""} ${asNode.partiallyChecked ? 'data-indeterminate="1"' : ""}${buildActionAttr(onToggleAdSetGroup, asArg, true)} />
                      <div class="picker-item-meta">
                        <div class="picker-item-title picker-item-title-strong">${icon("folder", 13)} <span>${escapeHtml(asNode.adsetName)}</span></div>
                        <div class="picker-item-sub num">
                          ${asNode.checkedCount}/${asNode.totalCount} quảng cáo · ${fmtVN(asNode.totalSpend)}đ · ${fmtVN(asNode.totalMessages)} mess
                        </div>
                      </div>
                    </label>
                    <button type="button" class="tree-expand-btn" data-picker-action="expand-adset" data-picker-key="${escapeHtml(asNode.adsetKey)}"${buildActionAttr(onToggleExpandAdSet, asArg, false)}>
                      ${adBtnLabel}
                    </button>
                  </div>
                  ${childAdsHtml}
                </div>
                `;
              })
              .join("")}
           </div>`
        : "";

      return `
      <div class="tree-camp-group">
        <div class="tree-camp-header">
          <label class="tree-camp-left">
            <input type="checkbox" data-picker-action="toggle-camp" data-picker-key="${escapeHtml(cNode.campaignKey)}" ${cNode.allChecked ? "checked" : ""} ${cNode.partiallyChecked ? 'data-indeterminate="1"' : ""}${buildActionAttr(onToggleCampGroup, campArg, true)} />
            <div class="picker-item-meta">
              <div class="picker-item-title picker-item-title-strong">${icon("layers", 13)} <span>${escapeHtml(cNode.campaignName)}</span></div>
              <div class="picker-item-sub num">
                Chọn ${cNode.checkedCount}/${cNode.totalCount} mục · ${fmtVN(cNode.totalSpend)}đ · ${fmtVN(cNode.totalMessages)} mess
              </div>
            </div>
          </label>
          <button type="button" class="tree-expand-btn" data-picker-action="expand-camp" data-picker-key="${escapeHtml(cNode.campaignKey)}"${buildActionAttr(onToggleExpandCamp, campArg, false)}>
            ${campBtnLabel}
          </button>
        </div>
        ${adsetsHtml}
      </div>
      `;
    })
    .join("");
}

export function parseMetaAdsExportText(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return [];

  if (text.startsWith("[") || text.startsWith("{")) {
    try {
      const obj = JSON.parse(text);
      const arr = Array.isArray(obj) ? obj : (obj.data || obj.campaigns || []);
      return arr.map((item, idx) => {
        const campName = item.campaignName || item.campaign_name || item.name || `Chiến dịch #${idx + 1}`;
        const adsetName = item.adsetName || item.adset_name || item.name || campName;
        const adName = item.adName || item.ad_name || (item.adId || item.ad_id ? item.name : "");
        return {
          id: item.id || `csv_${Date.now()}_${idx}`,
          campaignId: item.campaignId || item.campaign_id || item.id || "",
          campaignName: campName,
          adsetId: item.adsetId || item.adset_id || "",
          adsetName,
          adId: item.adId || item.ad_id || "",
          adName,
          name: adName || adsetName || campName,
          attributionSetting: item.attributionSetting || "7 ngày click hoặc 1 ngày xem",
          resultType: item.resultType || "Kết quả chiến dịch",
          budgetType: item.budgetType || "Hàng ngày",
          budget: Number(item.budget) || 0,
          status: item.status || "active",
          delivery: item.delivery || "Đang hoạt động",
          messages: Number(item.messages || item.results) || 0,
          orders: Number(item.orders) || 0,
          gmv: Number(item.gmv) || 0,
          engagement: Number(item.engagement) || 0,
          impressions: Number(item.impressions) || 0,
          reach: Number(item.reach) || 0,
          spend: Number(item.spend) || 0,
          prevSpend: Number(item.prevSpend) || 0,
          cpm: Number(item.cpm) || 0,
          ctr: Number(item.ctr) || 0,
          cpc: Number(item.cpc) || 0,
          includeInReport: item.includeInReport !== false
        };
      });
    } catch (_) {
      // Fall through to CSV/TSV
    }
  }

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const sep = lines[0].includes("\t") ? "\t" : ",";

  const splitRow = (line) => {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const findCol = (keywords) => headers.findIndex((h) => keywords.some((k) => h.includes(k)));

  const idxCamp = findCol(["tên chiến dịch", "campaign name", "chiến dịch"]);
  const idxAdSet = findCol(["tên nhóm quảng cáo", "ad set name", "nhóm quảng cáo"]);
  const idxAd = findCol(["tên quảng cáo", "ad name", "quảng cáo"]);
  const idxDelivery = findCol(["phân phối", "delivery", "trạng thái"]);
  const idxResults = findCol(["kết quả", "results", "tin nhắn", "messaging"]);
  const idxReach = findCol(["người tiếp cận", "tiếp cận", "reach"]);
  const idxImp = findCol(["lượt hiển thị", "hiển thị", "impressions"]);
  const idxSpend = findCol(["số tiền đã chi tiêu", "chi phí", "amount spent", "spend"]);
  const idxGmv = findCol(["giá trị chuyển đổi", "doanh thu", "gmv", "purchase conversion value"]);
  const idxCpc = findCol(["cpc"]);
  const idxCpm = findCol(["cpm"]);
  const idxCtr = findCol(["ctr"]);
  const idxEng = findCol(["tương tác", "engagement"]);
  const idxBudget = findCol(["ngân sách", "budget"]);

  const cleanNum = (val) => {
    if (!val) return 0;
    const s = String(val).replace(/[^0-9.,-]/g, "").replace(/\./g, "").replace(",", ".");
    return Math.round(Number(s) || 0);
  };

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    if (cols.length < 2) continue;
    const campName = (idxCamp >= 0 ? cols[idxCamp] : cols[0]) || "";
    const adsetName = (idxAdSet >= 0 ? cols[idxAdSet] : campName) || campName;
    const adName = idxAd >= 0 && idxAd !== idxAdSet && idxAd !== idxCamp ? (cols[idxAd] || "") : "";
    if (!campName && !adsetName && !adName) continue;

    const deliv = (idxDelivery >= 0 ? cols[idxDelivery] : "Đã đồng bộ") || "Đã đồng bộ";
    const spend = idxSpend >= 0 ? cleanNum(cols[idxSpend]) : 0;
    const messages = idxResults >= 0 ? cleanNum(cols[idxResults]) : 0;
    const reach = idxReach >= 0 ? cleanNum(cols[idxReach]) : 0;
    const imp = idxImp >= 0 ? cleanNum(cols[idxImp]) : 0;
    const gmv = idxGmv >= 0 ? cleanNum(cols[idxGmv]) : 0;
    const cpc = idxCpc >= 0 ? cleanNum(cols[idxCpc]) : 0;
    const cpm = idxCpm >= 0 ? cleanNum(cols[idxCpm]) : (imp > 0 ? Math.round((spend / imp) * 1000) : 0);
    const ctr = idxCtr >= 0 ? Number(String(cols[idxCtr] || "0").replace(",", ".").replace(/[^0-9.]/g, "")) || 0 : 0;
    const eng = idxEng >= 0 ? cleanNum(cols[idxEng]) : messages;
    const budget = idxBudget >= 0 ? cleanNum(cols[idxBudget]) : 0;

    const dLow = deliv.toLowerCase();
    const status = dLow.includes("active") || dLow.includes("hoạt động")
      ? "active"
      : dLow.includes("completed") || dLow.includes("hoàn tất")
      ? "completed"
      : "paused";

    rows.push({
      id: `csv_${Date.now()}_${i}`,
      campaignId: `${i}`,
      campaignName: campName,
      adsetId: "",
      adsetName,
      adId: "",
      adName,
      name: adName || adsetName,
      attributionSetting: "7 ngày click hoặc 1 ngày xem",
      resultType: "Kết quả từ file CSV Ads Manager",
      budgetType: "Ngân sách",
      budget,
      status,
      delivery: deliv,
      messages,
      orders: 0,
      gmv,
      engagement: eng,
      impressions: imp,
      reach,
      spend,
      prevSpend: 0,
      cpm,
      ctr,
      cpc,
      includeInReport: true
    });
  }
  return rows;
}

export function generateAutoEvaluation(projectName, rows, totals) {
  let effectiveRows = Array.isArray(rows) ? rows : [];
  let effectiveTotals = totals;
  let projLabel = typeof projectName === "string" ? projectName.trim() : "";

  if (Array.isArray(projectName)) {
    effectiveRows = projectName;
    effectiveTotals = rows;
    projLabel = "";
  }

  const computedTotals = effectiveTotals || computeTotalsFromAdGroups(effectiveRows);
  const included = computedTotals.groups || effectiveRows || [];
  const sortedByMessages = [...included].sort((a, b) => (b.messages || 0) - (a.messages || 0));
  const sortedByEngagement = [...included].sort((a, b) => (b.engagement || 0) - (a.engagement || 0));
  const bestMsgGroup = sortedByMessages[0];
  const bestEngGroup = sortedByEngagement[0];

  const prefix = projLabel ? `Dự án ${projLabel}: ` : "";
  const ketQua =
    computedTotals.messages > 0
      ? `${prefix}Đạt ${fmtVN(computedTotals.messages)} tin nhắn với tổng chi phí ${fmtVN(computedTotals.spend)}đ (CP/KQ TB ${fmtVN(computedTotals.cpr)}đ/tin nhắn${computedTotals.gmv > 0 ? `, GMV ${fmtVN(computedTotals.gmv)}đ, ROAS ${computedTotals.roas}x` : ""}, tiếp cận ${fmtVN(computedTotals.reach)}).`
      : `${prefix}Chi tiêu ${fmtVN(computedTotals.spend)}đ, đạt ${fmtVN(computedTotals.reach)} tiếp cận, ${fmtVN(computedTotals.impressions)} hiển thị và ${fmtVN(computedTotals.engagement)} tương tác (CPC TB ${fmtVN(computedTotals.avgCpc)}đ, CTR ${computedTotals.avgCtr}%).`;

  let danhGia = "Chưa có dữ liệu nhóm quảng cáo trong kỳ.";
  if (bestMsgGroup && (bestMsgGroup.messages || 0) > 0) {
    const bestCpr = Math.round((bestMsgGroup.spend || 0) / bestMsgGroup.messages);
    danhGia = `Nhóm “${bestMsgGroup.name}” hiệu quả nhất với ${fmtVN(bestMsgGroup.messages)} tin nhắn (CP/KQ ${fmtVN(bestCpr)}đ).`;
  } else if (bestEngGroup && (bestEngGroup.spend || 0) > 0) {
    danhGia = `Nhóm “${bestEngGroup.name}” dẫn đầu với ${fmtVN(bestEngGroup.engagement)} tương tác và ${fmtVN(bestEngGroup.reach)} tiếp cận (CTR ${bestEngGroup.ctr || 0}%).`;
  }

  const toiUu =
    computedTotals.messages > 0
      ? "Tắt các nhóm quảng cáo CPC/CP-KQ cao không ra tin nhắn; tập trung và tăng ngân sách vào các nhóm ra tin nhắn rẻ nhất."
      : "Tối ưu lại nội dung/hình ảnh bài chạy, kiểm tra mục tiêu chiến dịch và tắt các nhóm CPC cao / CTR thấp.";

  return { ketQua, danhGia, toiUu };
}
