/**
 * Shared <dialog> modal controllers, toast notifications, and live Meta Ads sync helpers.
 * Zero structural emojis; full cookie/OAuth/EAAG/project/batch validation preserved.
 */

import { fetchCacheWindow, syncAccountChunk, syncAccountData } from "./api.js";
import {
  computePreviousWindow,
  escapeHtml,
  fmtVN,
  formatDateTimeRangeLabel,
  formatIsoToVNDate,
  getLocalIsoDate
} from "./format.js";
import { store } from "./store.js";
import { computeTotalsFromAdGroups, generateAutoEvaluation } from "../shared/adgroups.js";

let modalHooks = {
  onStateChanged: null,
  onNavigate: null
};

let currentAuthMode = "cookie";
let modalsInitialized = false;

function getLocalTimeHM(d = new Date()) {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function normalizeActId(rawId) {
  const trimmed = String(rawId || "").trim();
  const digits = trimmed.replace(/[^0-9]/g, "");
  if (digits.length >= 5) {
    return `act_${digits}`;
  }
  if (!trimmed) return "";
  return trimmed.startsWith("act_") ? trimmed : `act_${trimmed}`;
}

export function extractCUserFromCookie(cookieStr) {
  const m = String(cookieStr || "").match(/c_user=([0-9]+)/);
  return m ? m[1] : "";
}

export function sanitizeAccessToken(rawToken) {
  const s = String(rawToken || "").trim().replace(/\\\//g, "/").replace(/\\"/g, '"');
  if (!s) return "";
  const m = s.match(/EAA[A-Za-z0-9_-]{25,}/);
  return m ? m[0] : s;
}

export function showToast(message, tone = "info") {
  if (typeof document === "undefined") return;
  const container = document.getElementById("toast-container");
  if (!container) return;

  const dotCls =
    tone === "error" || tone === "err"
      ? "err"
      : tone === "warn" || tone === "warning"
      ? "warn"
      : tone === "ok" || tone === "success"
      ? "ok"
      : "cyan";

  const el = document.createElement("div");
  el.className = "seline-toast";
  el.innerHTML = `<span class="status-dot ${dotCls}" aria-hidden="true"></span><span>${escapeHtml(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}

export function openDialog(id) {
  if (typeof document === "undefined") return;
  const dlg = document.getElementById(id);
  if (dlg && typeof dlg.showModal === "function") {
    if (!dlg.open) dlg.showModal();
  }
}

export function closeDialog(id) {
  if (typeof document === "undefined") return;
  const dlg = document.getElementById(id);
  if (dlg && typeof dlg.close === "function" && dlg.open) {
    dlg.close();
  }
}

function getAccountFromState(state, accId) {
  return (state.accounts || []).find((a) => a.id === accId) || null;
}

async function fetchMetaGraphDirectlyFromBrowser(actId, token, startVal, endVal, cmpStartVal, cmpEndVal) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken || !cleanToken.startsWith("EAA")) return null;

  const currRange = JSON.stringify({ since: startVal, until: endVal });
  const cmpRange = JSON.stringify({ since: cmpStartVal, until: cmpEndVal });
  const fields =
    "id,name,effective_status,configured_status,adset_id,campaign_id," +
    "adset{id,name,effective_status,daily_budget,lifetime_budget}," +
    "campaign{id,name,objective,effective_status,daily_budget,lifetime_budget}," +
    `insights.time_range(${currRange}){spend,impressions,reach,cpc,cpm,ctr,actions,action_values},` +
    `cmp_insights:insights.time_range(${cmpRange}){spend,impressions,reach,cpc,cpm,ctr,actions,action_values}`;

  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(actId)}/ads?fields=${encodeURIComponent(fields)}&limit=200&access_token=${encodeURIComponent(cleanToken)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson?.error?.message || `Graph API HTTP ${res.status}`);
  }
  const payload = await res.json();

  const extractActs = (insObj) => {
    const acts = insObj?.actions || [];
    const vals = insObj?.action_values || [];
    let msgStarted = 0;
    let msgConnFallback = 0;
    let engagement = 0;
    let orders = 0;
    let gmv = 0;
    for (const a of acts) {
      const t = a.action_type || "";
      const v = Math.round(Number(a.value) || 0);
      if (t.includes("messaging_conversation_started")) msgStarted = Math.max(msgStarted, v);
      else if (t.includes("total_messaging_connection")) msgConnFallback = Math.max(msgConnFallback, v);
      else if (t === "post_engagement" || t === "page_engagement") engagement = Math.max(engagement, v);
      else if (t.includes("purchase")) orders = Math.max(orders, v);
    }
    const messages = msgStarted > 0 ? msgStarted : msgConnFallback;
    for (const av of vals) {
      if ((av.action_type || "").includes("purchase")) {
        gmv = Math.max(gmv, Math.round(Number(av.value) || 0));
      }
    }
    return { messages, engagement, orders, gmv };
  };

  const rows = (payload.data || []).map((item) => {
    const ins = item?.insights?.data?.[0] || {};
    const cmpIns = item?.cmp_insights?.data?.[0] || {};
    const pCurr = extractActs(ins);
    const pCmp = extractActs(cmpIns);
    const adsetObj = item.adset || {};
    const campObj = item.campaign || {};
    const adEff = String(item.effective_status || "PAUSED").toUpperCase();
    const adsetEff = String(adsetObj.effective_status || "ACTIVE").toUpperCase();
    const campEff = String(campObj.effective_status || "ACTIVE").toUpperCase();
    const statuses = [adEff, adsetEff, campEff];
    const isPausedAny = statuses.some((s) => s.includes("PAUSED"));
    const isDoneAny = statuses.some((s) => s === "COMPLETED" || s === "ARCHIVED" || s === "DELETED");
    const isActiveAll = adEff === "ACTIVE" && adsetEff === "ACTIVE" && campEff === "ACTIVE";
    const hasBillingIssue = statuses.some((s) => s === "PENDING_BILLING_INFO");
    const hasDeliveryIssue = statuses.some((s) => s === "WITH_ISSUES");

    let statusKey = "paused";
    let deliveryLabel = "Đang tắt";
    if (isPausedAny) {
      statusKey = "paused";
      deliveryLabel = "Đang tắt";
    } else if (isDoneAny) {
      statusKey = "completed";
      deliveryLabel = "Đã hoàn tất";
    } else if (isActiveAll) {
      statusKey = "active";
      deliveryLabel = "Đang hoạt động";
    } else if (hasBillingIssue) {
      statusKey = "active";
      deliveryLabel = "Lỗi thanh toán";
    } else if (hasDeliveryIssue) {
      statusKey = "active";
      deliveryLabel = "Lỗi thanh toán / Phân phối";
    }

    const lifeB = Math.round(Number(adsetObj.lifetime_budget) || Number(campObj.lifetime_budget) || 0);
    const dailyB = Math.round(Number(adsetObj.daily_budget) || Number(campObj.daily_budget) || 0);
    const adName = item.name || "";
    const adsetName = adsetObj.name || "";
    const campName = campObj.name || "";

    return {
      id: `ad_${item.id}`,
      campaignId: String(item.campaign_id || campObj.id || ""),
      campaignName: campName,
      adsetId: String(item.adset_id || adsetObj.id || ""),
      adsetName,
      adId: String(item.id || ""),
      adName,
      name: adName || adsetName || campName,
      objective: campObj.objective || "",
      attributionSetting: "7 ngày click hoặc 1 ngày xem",
      resultType: campObj.objective || "Kết quả quảng cáo",
      budgetType: lifeB > 0 ? "Trọn đời" : dailyB > 0 ? "Hàng ngày" : "Ngân sách nhóm QC",
      budget: lifeB > 0 ? lifeB : dailyB,
      status: statusKey,
      delivery: deliveryLabel,
      messages: pCurr.messages,
      orders: pCurr.orders,
      gmv: pCurr.gmv,
      engagement: pCurr.engagement,
      impressions: Math.round(Number(ins.impressions) || 0),
      reach: Math.round(Number(ins.reach) || 0),
      spend: Math.round(Number(ins.spend) || 0),
      prevSpend: Math.round(Number(cmpIns.spend) || 0),
      prevMessages: pCmp.messages,
      prevGmv: pCmp.gmv,
      prevEngagement: pCmp.engagement,
      prevReach: Math.round(Number(cmpIns.reach) || 0),
      prevImpressions: Math.round(Number(cmpIns.impressions) || 0),
      cpm: Math.round(Number(ins.cpm) || 0),
      ctr: Number(Number(ins.ctr || 0).toFixed(2)),
      cpc: Math.round(Number(ins.cpc) || 0),
      includeInReport: true
    };
  });

  return { campaigns: rows, dailyMetrics: [] };
}

/**
 * Sync one project via /api/sync-account (with browser Meta Graph fallback on backend network/DNS errors).
 * Updates store state cleanly without mutating caller's external object references silently.
 */
export async function syncSingleProject(projectId, opts = {}) {
  const curState = store.getState();
  const project = (curState.projects || []).find((p) => p.id === projectId);
  if (!project) {
    return { ok: false, error: "Không tìm thấy dự án cần đồng bộ." };
  }
  const linkedAcc = getAccountFromState(curState, project.accountId);
  if (!linkedAcc) {
    return { ok: false, error: `Dự án "${project.name}" chưa được nối với Tài khoản Ads hợp lệ.` };
  }

  const startVal = opts.startDate || project.startDate || getLocalIsoDate();
  const startTimeVal = opts.startTime || project.startTime || "00:00";
  const endVal = opts.endDate || project.endDate || getLocalIsoDate();
  const endTimeVal = opts.endTime || project.endTime || "23:59";
  const cmpStartVal = opts.compareStartDate || project.compareStartDate || computePreviousWindow(startVal, endVal).cmpStart;
  const cmpEndVal = opts.compareEndDate || project.compareEndDate || computePreviousWindow(startVal, endVal).cmpEnd;
  const dateRangeLabel = formatDateTimeRangeLabel(startVal, startTimeVal, endVal, endTimeVal);

  let syncedCampaigns = null;
  let syncedDaily = null;
  let refreshedToken = "";
  let syncErrorMsg = "";

  try {
    const data = await syncAccountData({
      projectId: project.id,
      accountId: linkedAcc.id,
      cookie: linkedAcc.rawCredential || "",
      accessToken: linkedAcc.accessToken || "",
      startDate: startVal,
      endDate: endVal,
      compareStartDate: cmpStartVal,
      compareEndDate: cmpEndVal
    });
    if (data && data.ok && Array.isArray(data.campaigns)) {
      syncedCampaigns = data.campaigns;
      syncedDaily = data.dailyMetrics || [];
      refreshedToken = data.refreshedToken || "";
    } else if (data && data.error) {
      syncErrorMsg = data.error;
    } else {
      syncErrorMsg = "Phản hồi từ /api/sync-account không hợp lệ.";
    }
  } catch (err) {
    syncErrorMsg =
      err && err.name === "AbortError"
        ? `Quá thời gian chờ (18s) khi kết nối Facebook cho tài khoản ${linkedAcc.id}.`
        : err?.message || "Không thể kết nối tới backend /api/sync-account.";
  }

  const isBackendNetworkFailure =
    syncErrorMsg.includes("Không thể kết nối tới backend") ||
    syncErrorMsg.includes("Failed to fetch") ||
    syncErrorMsg.includes("nodename") ||
    syncErrorMsg.includes("URLError") ||
    syncErrorMsg.includes("Không thể kết nối tới Meta Graph API");

  if (
    syncErrorMsg &&
    isBackendNetworkFailure &&
    (linkedAcc.accessToken || (linkedAcc.rawCredential || "").includes("EAA"))
  ) {
    const tok = sanitizeAccessToken(linkedAcc.accessToken || linkedAcc.rawCredential);
    try {
      const browserRes = await fetchMetaGraphDirectlyFromBrowser(
        linkedAcc.id,
        tok,
        startVal,
        endVal,
        cmpStartVal,
        cmpEndVal
      );
      if (browserRes && Array.isArray(browserRes.campaigns)) {
        syncedCampaigns = browserRes.campaigns;
        syncedDaily = browserRes.dailyMetrics || [];
        syncErrorMsg = "";
      }
    } catch (browserErr) {
      syncErrorMsg = `Lỗi Graph API: ${browserErr.message}`;
    }
  }

  const now = new Date();
  const timeStr = now.toTimeString().slice(0, 5);
  const fullTimeStr = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;

  if (syncErrorMsg) {
    const low = syncErrorMsg.toLowerCase();
    const isAuthExpired =
      low.includes("chuyển hướng tới trang đăng nhập") ||
      low.includes("checkpoint") ||
      low.includes("error 190") ||
      low.includes("http 401");

    store.setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === linkedAcc.id && isAuthExpired
          ? { ...a, status: "expired", health: "cookie_expired" }
          : a
      ),
      syncLogs: [
        {
          time: fullTimeStr,
          type: "error",
          message: `TK [${linkedAcc.id}] · Dự án [${project.name}]: ${syncErrorMsg}`
        },
        ...(prev.syncLogs || [])
      ]
    }));
    return { ok: false, error: syncErrorMsg };
  }

  const nextAdGroups = syncedCampaigns || project.adGroups || [];
  const nextDaily = syncedDaily || project.dailyMetrics || [];
  const prevSpendSum = nextAdGroups.reduce((s, g) => s + (Number(g.prevSpend) || 0), 0);
  const prevMsgSum = nextAdGroups.reduce((s, g) => s + (Number(g.prevMessages) || 0), 0);
  const prevGmvSum = nextAdGroups.reduce((s, g) => s + (Number(g.prevGmv) || 0), 0);
  const prevEngSum = nextAdGroups.reduce((s, g) => s + (Number(g.prevEngagement) || 0), 0);
  const prevReachSum = nextAdGroups.reduce((s, g) => s + (Number(g.prevReach) || 0), 0);
  const prevImpSum = nextAdGroups.reduce((s, g) => s + (Number(g.prevImpressions) || 0), 0);

  const updatedProject = {
    ...project,
    datePreset: opts.datePreset || project.datePreset || "custom",
    startDate: startVal,
    startTime: startTimeVal,
    endDate: endVal,
    endTime: endTimeVal,
    compareStartDate: cmpStartVal,
    compareEndDate: cmpEndVal,
    dateRange: dateRangeLabel,
    lastUpdated: fullTimeStr,
    adGroups: nextAdGroups,
    dailyMetrics: nextDaily,
    prevMetrics: {
      spend: prevSpendSum,
      messages: prevMsgSum,
      gmv: prevGmvSum,
      engagement: prevEngSum,
      reach: prevReachSum,
      impressions: prevImpSum,
      cpr: prevMsgSum > 0 ? Math.round(prevSpendSum / prevMsgSum) : 0
    }
  };

  const totals = computeTotalsFromAdGroups(nextAdGroups);
  const snapRecord = {
    id: `snap_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    scannedAt: fullTimeStr,
    projectId: project.id,
    projectName: project.name,
    accountId: linkedAcc.id,
    accountName: linkedAcc.name,
    dateRange: dateRangeLabel,
    startDate: startVal,
    endDate: endVal,
    datePreset: updatedProject.datePreset,
    totals: {
      spend: totals.spend,
      gmv: totals.gmv,
      messages: totals.messages,
      engagement: totals.engagement,
      reach: totals.reach,
      impressions: totals.impressions,
      avgCpc: totals.avgCpc,
      cpr: totals.cpr
    },
    adGroups: JSON.parse(JSON.stringify(nextAdGroups))
  };

  store.setState((prev) => {
    const nextSnaps = [snapRecord, ...(prev.scanSnapshots || [])];
    return {
      ...prev,
      lastSync: timeStr,
      accounts: prev.accounts.map((a) =>
        a.id === linkedAcc.id
          ? {
              ...a,
              accessToken: refreshedToken || a.accessToken,
              status: "active",
              health: "healthy",
              lastChecked: fullTimeStr,
              currentSpend24h: totals.spend
            }
          : a
      ),
      projects: prev.projects.map((p) => (p.id === project.id ? updatedProject : p)),
      scanSnapshots: nextSnaps,
      syncLogs: [
        {
          time: fullTimeStr,
          type: "manual",
          message: `[Bản quét #${nextSnaps.length}] TK [${linkedAcc.id}] · Dự án [${project.name}] kỳ (${dateRangeLabel}): Chi phí ${fmtVN(totals.spend)}đ · GMV ${fmtVN(totals.gmv)}đ · ${fmtVN(totals.messages)} tin nhắn.`
        },
        ...(prev.syncLogs || [])
      ]
    };
  });

  return { ok: true, totals, timeStr, project: updatedProject };
}

function parseIsoUtcMs(isoStr) {
  const m = String(isoStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function formatUtcMsToIso(ms) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Split [startDate, endDate] (clamped to todayIso if provided) into <= maxDays chunks.
 */
export function buildThirtyDayChunks(startDate, endDate, maxDays = 30, todayIso = "") {
  const stepDays = Math.max(1, Number(maxDays) || 30);
  const effEnd = todayIso && endDate && endDate > todayIso ? todayIso : endDate;
  const startMs = parseIsoUtcMs(startDate);
  const endMs = parseIsoUtcMs(effEnd);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > endMs) {
    return [];
  }

  const DAY_MS = 86400000;
  const chunks = [];
  let cursorMs = startMs;
  while (cursorMs <= endMs) {
    const chunkEndMs = Math.min(endMs, cursorMs + (stepDays - 1) * DAY_MS);
    const days = Math.round((chunkEndMs - cursorMs) / DAY_MS) + 1;
    chunks.push({
      startDate: formatUtcMsToIso(cursorMs),
      endDate: formatUtcMsToIso(chunkEndMs),
      days
    });
    cursorMs = chunkEndMs + DAY_MS;
  }
  return chunks;
}

/**
 * Progressively sync target projects in <=30-day chunks, skipping dates already cached in SQLite
 * unless forceRefresh is true. Supports live progress callbacks and cancellation after current chunk.
 */
export async function syncProjectsChunked(targetProjects = [], opts = {}) {
  const projects = Array.isArray(targetProjects) ? targetProjects.filter(Boolean) : [];
  if (projects.length === 0) {
    return { ok: false, error: "Chưa có dự án nào để đồng bộ.", syncedChunks: 0, totalChunks: 0 };
  }

  const {
    startDate = "",
    endDate = "",
    compareStartDate = "",
    compareEndDate = "",
    forceRefresh = false,
    onProgress = null,
    shouldAbort = null
  } = opts;

  const todayIso = opts.todayIso || getLocalIsoDate();
  const effectiveStart = startDate || todayIso;
  const rawEnd = endDate || effectiveStart;
  const effectiveEnd = rawEnd > todayIso ? todayIso : rawEnd;

  const startMs = parseIsoUtcMs(effectiveStart);
  const endMs = parseIsoUtcMs(effectiveEnd);
  const spanDays =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
      ? Math.round((endMs - startMs) / 86400000) + 1
      : 1;

  let cacheWindowRes = null;
  try {
    cacheWindowRes = await fetchCacheWindow({
      projectIds: projects.map((p) => p.id),
      startDate: effectiveStart,
      endDate: effectiveEnd,
      compareStartDate,
      compareEndDate,
      todayIso
    });
  } catch (_) {
    cacheWindowRes = null;
  }

  const state = store.getState();
  const accById = new Map((state.accounts || []).map((a) => [a.id, a]));
  const queue = [];
  const seenKeys = new Set();

  for (const proj of projects) {
    const acc = accById.get(proj.accountId);
    if (!acc) continue;

    const winProj =
      cacheWindowRes?.projectsById?.[proj.id] || cacheWindowRes?.projects?.[proj.id] || null;
    const cov = winProj?.coverage || null;
    const cmpCov = winProj?.compareCoverage || null;

    let primaryChunks = [];
    if (forceRefresh) {
      primaryChunks = buildThirtyDayChunks(effectiveStart, effectiveEnd, 30, todayIso);
    } else if (Array.isArray(cov?.syncChunks)) {
      primaryChunks = cov.syncChunks;
    } else if (Array.isArray(cov?.missingChunks)) {
      primaryChunks = cov.missingChunks;
    } else {
      primaryChunks = buildThirtyDayChunks(effectiveStart, effectiveEnd, 30, todayIso);
    }

    const candidateChunks = [...primaryChunks];
    if (spanDays <= 90 && !forceRefresh && Array.isArray(cmpCov?.missingChunks)) {
      candidateChunks.push(...cmpCov.missingChunks);
    }

    for (const ch of candidateChunks) {
      if (!ch?.startDate || !ch?.endDate) continue;
      const dedupKey = `${acc.id}::${ch.startDate}::${ch.endDate}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      queue.push({
        projectId: proj.id,
        projectName: proj.name,
        accountId: acc.id,
        startDate: ch.startDate,
        endDate: ch.endDate
      });
    }
  }

  if (queue.length === 0) {
    return { ok: true, syncedChunks: 0, totalChunks: 0, skippedFromCache: true };
  }

  const metadataFetchedAccs = new Set();
  const activeTokenByAcc = new Map();
  let done = 0;

  for (let i = 0; i < queue.length; i++) {
    if (i > 0 && shouldAbort?.()) {
      return { ok: true, cancelled: true, syncedChunks: done, totalChunks: queue.length };
    }

    const item = queue[i];
    const acc = accById.get(item.accountId);
    if (!acc) continue;

    onProgress?.({
      active: true,
      currentChunk: i + 1,
      totalChunks: queue.length,
      chunkStart: item.startDate,
      chunkEnd: item.endDate,
      accountId: item.accountId
    });

    let res = null;
    let errMsg = "";
    try {
      res = await syncAccountChunk({
        projectId: item.projectId,
        accountId: item.accountId,
        cookie: acc.rawCredential || "",
        accessToken: activeTokenByAcc.get(acc.id) || acc.accessToken || "",
        chunkStart: item.startDate,
        chunkEnd: item.endDate,
        includeMetadata: !metadataFetchedAccs.has(acc.id),
        todayIso
      });
      if (!res || !res.ok) {
        errMsg = res?.error || "Lỗi đồng bộ chặng từ /api/sync-chunk.";
      }
    } catch (err) {
      errMsg =
        err && err.name === "AbortError"
          ? `Quá thời gian chờ (35s) ở chặng ${item.startDate} – ${item.endDate} (${acc.id}).`
          : err?.message || "Không thể kết nối tới backend /api/sync-chunk.";
    }

    const now = new Date();
    const fullTimeStr = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;

    if (errMsg) {
      const low = errMsg.toLowerCase();
      const isAuthExpired =
        low.includes("chuyển hướng tới trang đăng nhập") ||
        low.includes("checkpoint") ||
        low.includes("error 190") ||
        low.includes("http 401");

      store.setState((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.id === acc.id && isAuthExpired
            ? { ...a, status: "expired", health: "cookie_expired" }
            : a
        ),
        syncLogs: [
          {
            time: fullTimeStr,
            type: "error",
            message: `TK [${acc.id}] · Chặng ${item.startDate}–${item.endDate}: ${errMsg} (${done}/${queue.length} chặng trước đó đã được lưu an toàn vào cache)`
          },
          ...(prev.syncLogs || [])
        ]
      }));
      return { ok: false, error: errMsg, syncedChunks: done, totalChunks: queue.length };
    }

    done += 1;
    metadataFetchedAccs.add(acc.id);
    if (res.refreshedToken) {
      activeTokenByAcc.set(acc.id, res.refreshedToken);
    }

    store.setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === acc.id
          ? {
              ...a,
              accessToken: res.refreshedToken || a.accessToken,
              status: "active",
              health: "healthy",
              lastChecked: fullTimeStr
            }
          : a
      )
    }));
  }

  const now = new Date();
  const timeStr = now.toTimeString().slice(0, 5);
  const fullTimeStr = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;
  store.setState((prev) => ({
    ...prev,
    lastSync: timeStr,
    syncLogs: [
      {
        time: fullTimeStr,
        type: "manual",
        message: `Đồng bộ theo chặng hoàn tất: ${done}/${queue.length} chặng (${formatIsoToVNDate(effectiveStart)} – ${formatIsoToVNDate(effectiveEnd)}) đã lưu vào cache.`
      },
      ...(prev.syncLogs || [])
    ]
  }));

  return { ok: true, syncedChunks: queue.length, totalChunks: queue.length };
}

/* ==========================================================================
   MODAL OPENERS
   ========================================================================== */

export function setAccountAuthMode(mode) {
  currentAuthMode = mode === "oauth" ? "oauth" : "cookie";
  document.getElementById("auth-tab-cookie")?.classList.toggle("active", currentAuthMode === "cookie");
  document.getElementById("auth-tab-oauth")?.classList.toggle("active", currentAuthMode === "oauth");
  const cookieSec = document.getElementById("auth-section-cookie");
  const oauthSec = document.getElementById("auth-section-oauth");
  if (cookieSec) cookieSec.style.display = currentAuthMode === "cookie" ? "block" : "none";
  if (oauthSec) oauthSec.style.display = currentAuthMode === "oauth" ? "block" : "none";
}

export function openAddAccountModal() {
  if (typeof document === "undefined") return;
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };
  setVal("acc-id-input", "");
  setVal("acc-name-input", "");
  setVal("acc-bm-input", "");
  setVal("acc-score-input", "100");
  setVal("acc-cookie-input", "");
  setVal("acc-token-input", "");
  setVal("acc-email-input", "");
  setVal("acc-limit-input", "5000000");
  const oauthStatus = document.getElementById("oauth-login-status");
  if (oauthStatus) oauthStatus.style.display = "none";
  setAccountAuthMode("cookie");
  openDialog("modal-add-account");
}

export function openRenewCookieModal(accId) {
  if (typeof document === "undefined") return;
  const state = store.getState();
  const acc = getAccountFromState(state, accId);
  if (!acc) {
    showToast("Không tìm thấy tài khoản Ads cần cập nhật.", "warn");
    return;
  }
  const hiddenEl = document.getElementById("renew-acc-id-hidden");
  if (hiddenEl) hiddenEl.value = acc.id;
  const titleEl = document.getElementById("renew-modal-account-title");
  if (titleEl) titleEl.textContent = `Gia hạn Cookie / Token: ${acc.name} (${acc.id})`;
  const cookieEl = document.getElementById("renew-cookie-input");
  if (cookieEl) cookieEl.value = acc.rawCredential || "";
  const tokenEl = document.getElementById("renew-token-input");
  if (tokenEl) tokenEl.value = acc.accessToken || "";
  openDialog("modal-renew-cookie");
}

export function openAddProjectModal(preselectedAccountId = "") {
  if (typeof document === "undefined") return;
  const state = store.getState();
  const accounts = state.accounts || [];
  const warningBox = document.getElementById("no-account-warning-box");
  const formEl = document.getElementById("form-add-project");
  const accSel = document.getElementById("new-proj-account");

  if (accounts.length === 0) {
    if (warningBox) warningBox.style.display = "block";
    if (formEl) formEl.style.display = "none";
  } else {
    if (warningBox) warningBox.style.display = "none";
    if (formEl) formEl.style.display = "block";
    if (accSel) {
      accSel.innerHTML = accounts
        .map(
          (a) =>
            `<option value="${escapeHtml(a.id)}" ${preselectedAccountId && a.id === preselectedAccountId ? "selected" : ""}>${escapeHtml(a.name)} — ${escapeHtml(a.id)} [${escapeHtml((a.authMethod || "cookie").toUpperCase())}]</option>`
        )
        .join("");
    }
    const nameEl = document.getElementById("new-proj-name");
    if (nameEl) nameEl.value = "";
    const filter = store.getDashboardFilter();
    const startEl = document.getElementById("new-proj-start");
    const endEl = document.getElementById("new-proj-end");
    if (startEl && !startEl.value) startEl.value = filter.startDate || getLocalIsoDate();
    if (endEl && !endEl.value) endEl.value = filter.endDate || getLocalIsoDate();
  }
  openDialog("modal-add-project");
}

export function openLinkProjectModal(preselectedProjectId = "") {
  if (typeof document === "undefined") return;
  const state = store.getState();
  const projects = state.projects || [];
  const accounts = state.accounts || [];
  if (projects.length === 0) {
    openAddProjectModal();
    return;
  }

  const targetProjId = preselectedProjectId || store.getCurrentProject()?.id || projects[0].id;
  const targetProj = projects.find((p) => p.id === targetProjId) || projects[0];

  const projSel = document.getElementById("link-proj-select");
  const accSel = document.getElementById("link-acc-select");

  if (projSel) {
    projSel.innerHTML = projects
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}" ${p.id === targetProj.id ? "selected" : ""}>${escapeHtml(p.name)} (${escapeHtml(p.dateRange || "")})</option>`
      )
      .join("");
  }
  if (accSel) {
    accSel.innerHTML = accounts
      .map(
        (a) =>
          `<option value="${escapeHtml(a.id)}" ${a.id === targetProj.accountId ? "selected" : ""}>${escapeHtml(a.name)} — ${escapeHtml(a.id)} [${escapeHtml((a.authMethod || "cookie").toUpperCase())}]</option>`
      )
      .join("");
  }
  openDialog("modal-link-project");
}

export function openLoginGuideModal() {
  openDialog("modal-login-guide");
}

function populateReportPickerDates(projectId) {
  const project = store.getProjectById(projectId);
  const todayIso = getLocalIsoDate();
  const nowHM = getLocalTimeHM();
  const filter = store.getDashboardFilter();

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  setVal("report-picker-start-date", project?.startDate || filter.startDate || todayIso);
  setVal("report-picker-start-time", project?.startTime || "00:00");
  setVal("report-picker-end-date", project?.endDate || filter.endDate || todayIso);
  setVal("report-picker-end-time", project?.endTime || "23:59");
  setVal("report-picker-gen-date", project?.reportDate || todayIso);
  setVal("report-picker-gen-time", project?.reportTime || nowHM);
}

export function openReportPickerModal(preselectProjectId = "") {
  if (typeof document === "undefined") return;
  const state = store.getState();
  const projects = state.projects || [];
  const warnBox = document.getElementById("report-picker-empty-warning");
  const formEl = document.getElementById("form-select-report");
  const projSel = document.getElementById("report-picker-project");

  if (projects.length === 0) {
    if (warnBox) warnBox.style.display = "block";
    if (formEl) formEl.style.display = "none";
    openDialog("modal-select-report");
    return;
  }

  if (warnBox) warnBox.style.display = "none";
  if (formEl) formEl.style.display = "block";

  const curProj = store.getCurrentProject();
  const targetId =
    preselectProjectId && projects.some((p) => p.id === preselectProjectId)
      ? preselectProjectId
      : curProj?.id || projects[0].id;

  if (projSel) {
    projSel.innerHTML = projects
      .map((p) => {
        const acc = getAccountFromState(state, p.accountId);
        const cnt = (p.adGroups || []).length;
        return `<option value="${escapeHtml(p.id)}" ${p.id === targetId ? "selected" : ""}>${escapeHtml(p.name)} — TK: ${escapeHtml(acc ? acc.name : p.accountId)} (${cnt} dòng)</option>`;
      })
      .join("");
  }

  populateReportPickerDates(targetId);
  openDialog("modal-select-report");
}

function updateBatchSelectedCount() {
  const checkedCnt = document.querySelectorAll(".batch-proj-checkbox:checked").length;
  const el = document.getElementById("batch-selected-proj-count");
  if (el) el.textContent = String(checkedCnt);
}

export function openCreateBatchModal() {
  if (typeof document === "undefined") return;
  const state = store.getState();
  const projects = state.projects || [];
  const warnBox = document.getElementById("batch-create-empty-warning");
  const formEl = document.getElementById("form-create-batch");
  const listEl = document.getElementById("batch-projects-checklist");

  if (projects.length === 0) {
    if (warnBox) warnBox.style.display = "block";
    if (formEl) formEl.style.display = "none";
    openDialog("modal-create-batch");
    return;
  }

  if (warnBox) warnBox.style.display = "none";
  if (formEl) formEl.style.display = "block";

  const todayIso = getLocalIsoDate();
  const nowHM = getLocalTimeHM();
  const filter = store.getDashboardFilter();
  const tbStart = document.getElementById("fb-start-date")?.value || filter.startDate || projects[0]?.startDate || todayIso;
  const tbStartTime = document.getElementById("fb-start-time")?.value || projects[0]?.startTime || "00:00";
  const tbEnd = document.getElementById("fb-end-date")?.value || filter.endDate || projects[0]?.endDate || todayIso;
  const tbEndTime = document.getElementById("fb-end-time")?.value || projects[0]?.endTime || "23:59";

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };
  setVal("batch-name-input", `Báo cáo hàng loạt ${formatIsoToVNDate(tbStart)} – ${formatIsoToVNDate(tbEnd)}`);
  setVal("batch-start-date", tbStart);
  setVal("batch-start-time", tbStartTime);
  setVal("batch-end-date", tbEnd);
  setVal("batch-end-time", tbEndTime);
  setVal("batch-gen-date", todayIso);
  setVal("batch-gen-time", nowHM);

  if (listEl) {
    listEl.innerHTML = projects
      .map((p) => {
        const acc = getAccountFromState(state, p.accountId);
        const pt = computeTotalsFromAdGroups(p.adGroups || []);
        const campCnt = (p.adGroups || []).length;
        return `
        <label class="batch-check-row">
          <div style="display: flex; align-items: center; gap: 10px;">
            <input type="checkbox" class="batch-proj-checkbox" value="${escapeHtml(p.id)}" checked />
            <div>
              <div style="font-size: 13px; font-weight: 600; color: var(--color-ink-black);">${escapeHtml(p.name)}</div>
              <div style="font-size: 11px; color: var(--color-warm-gray);">
                TK Ads: ${escapeHtml(acc ? `${acc.name} (${acc.id})` : p.accountId)} · ${campCnt} dòng QC
              </div>
            </div>
          </div>
          <div style="text-align: right; white-space: nowrap;" class="num">
            <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black);">${fmtVN(pt.spend)}đ</div>
            <div style="font-size: 11px; color: var(--color-signal-ok);">${fmtVN(pt.messages)} tin nhắn</div>
          </div>
        </label>
      `;
      })
      .join("");
  }

  updateBatchSelectedCount();
  openDialog("modal-create-batch");
}

export function openAddAdGroupModal(projectId = "") {
  if (typeof document === "undefined") return;
  const project = projectId ? store.getProjectById(projectId) : store.getCurrentProject();
  if (!project) {
    showToast("Hãy tạo dự án trước khi thêm Chiến dịch / Nhóm quảng cáo.", "warn");
    openAddProjectModal();
    return;
  }
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };
  setVal("ag-proj-id-hidden", project.id);
  setVal("ag-campaign-input", "");
  setVal("ag-name-input", "");
  setVal("ag-msg-input", "0");
  setVal("ag-gmv-input", "0");
  setVal("ag-spend-input", "0");
  setVal("ag-eng-input", "0");
  setVal("ag-reach-input", "0");
  setVal("ag-imp-input", "0");
  setVal("ag-cpc-input", "0");
  openDialog("modal-add-adgroup");
}

export function openAddDailyModal(projectId = "") {
  if (typeof document === "undefined") return;
  const project = projectId ? store.getProjectById(projectId) : store.getCurrentProject();
  if (!project) {
    showToast("Hãy tạo dự án trước khi thêm số liệu hàng ngày.", "warn");
    openAddProjectModal();
    return;
  }
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };
  setVal("daily-proj-id-hidden", project.id);
  setVal("daily-date-input", formatIsoToVNDate(project.endDate || getLocalIsoDate()).slice(0, 5));
  setVal("daily-campaign-input", "");
  setVal("daily-name-input", "");
  setVal("daily-msg-input", "0");
  setVal("daily-gmv-input", "0");
  setVal("daily-cpc-input", "0");
  setVal("daily-spend-input", "0");
  setVal("daily-eng-input", "0");
  setVal("daily-imp-input", "0");
  setVal("daily-reach-input", "0");
  openDialog("modal-add-daily");
}

export function openHtmlPreviewModal({
  title = "Bản xem trước",
  kicker = "XEM TRƯỚC TÀI LIỆU",
  html = "",
  actions = [],
  onMount = null
} = {}) {
  if (typeof document === "undefined") return;
  const kickerEl = document.getElementById("html-preview-kicker");
  const titleEl = document.getElementById("html-preview-title");
  const actionsEl = document.getElementById("html-preview-actions");
  const bodyEl = document.getElementById("html-preview-body");

  if (kickerEl) kickerEl.textContent = kicker;
  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.innerHTML = html;

  if (actionsEl) {
    actionsEl.innerHTML = "";
    for (const act of actions || []) {
      if (!act || !act.label) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = act.className || "btn-outline-cyan btn-sm";
      btn.textContent = act.label;
      btn.addEventListener("click", () => {
        if (typeof act.onClick === "function") {
          act.onClick({ close: () => closeDialog("modal-html-preview"), bodyEl });
        }
      });
      actionsEl.appendChild(btn);
    }
  }

  openDialog("modal-html-preview");
  if (typeof onMount === "function") {
    onMount(bodyEl);
  }
}

/* ==========================================================================
   FORM SUBMIT HANDLERS
   ========================================================================== */

function handleSaveAccount(e) {
  e.preventDefault();
  const rawId = document.getElementById("acc-id-input")?.value.trim() || "";
  const id = normalizeActId(rawId);
  const name = document.getElementById("acc-name-input")?.value.trim() || "";
  const bmName = document.getElementById("acc-bm-input")?.value.trim() || "BM Chính / TK Cá nhân";
  const role = document.getElementById("acc-role-input")?.value || "Quản trị viên (Admin)";
  const opportunityScore = Number(document.getElementById("acc-score-input")?.value ?? 100);
  const cookieStr = document.getElementById("acc-cookie-input")?.value.trim() || "";
  const rawToken = document.getElementById("acc-token-input")?.value.trim() || "";
  const tokenStr = sanitizeAccessToken(rawToken);
  const emailStr = document.getElementById("acc-email-input")?.value.trim() || "";
  const limit = Number(document.getElementById("acc-limit-input")?.value) || 5000000;

  if (!id || id === "act_") {
    showToast("Vui lòng nhập ID Tài khoản Ads (act_...) hợp lệ.", "warn");
    return;
  }
  if (!name) {
    showToast("Vui lòng nhập Tên gợi nhớ Tài khoản.", "warn");
    return;
  }
  if (currentAuthMode === "cookie" && !cookieStr) {
    showToast("Vui lòng dán chuỗi Cookie (c_user=...; xs=...) của tài khoản Ads.", "warn");
    return;
  }
  if (currentAuthMode === "oauth" && !tokenStr && !emailStr) {
    showToast("Vui lòng dán Access Token (EAAG/EAAB) hoặc nhập Email Facebook.", "warn");
    return;
  }

  const cUser = extractCUserFromCookie(cookieStr);
  if (currentAuthMode === "cookie" && (!cUser || !cookieStr.includes("xs="))) {
    showToast("Cookie thiếu c_user= hoặc xs=. Đã lưu nhưng bạn nên kiểm tra kết nối lại.", "warn");
  }

  const preview =
    currentAuthMode === "cookie"
      ? cUser
        ? `c_user=${cUser}; xs=***`
        : `${cookieStr.slice(0, 36)}...`
      : tokenStr
      ? `${tokenStr.slice(0, 24)}...`
      : `OAuth: ${emailStr || "Meta Ads"}`;

  const nowStr = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const newAcc = {
    id,
    name,
    bmName,
    role,
    opportunityScore,
    viaUid: cUser || "",
    platform: "Meta Ads",
    authMethod: currentAuthMode,
    cookiePreview: preview,
    rawCredential: currentAuthMode === "cookie" ? cookieStr : tokenStr,
    accessToken: tokenStr,
    currency: "VND",
    timezone: "Asia/Ho_Chi_Minh (GMT+7)",
    status: "active",
    health: "healthy",
    dailyLimit: limit,
    currentSpend24h: 0,
    prevSpend24h: 0,
    lastChecked: `Hôm nay ${nowStr}`
  };

  store.setState((prev) => {
    const existingIdx = prev.accounts.findIndex((a) => a.id === id);
    const nextAccounts = [...prev.accounts];
    if (existingIdx >= 0) {
      nextAccounts[existingIdx] = newAcc;
    } else {
      nextAccounts.unshift(newAcc);
    }
    return { ...prev, accounts: nextAccounts };
  });

  closeDialog("modal-add-account");
  store.persist();
  modalHooks.onStateChanged?.();
  showToast(`Đã lưu tài khoản Ads "${name}" (${id}) vào kho quản lý.`, "ok");
}

function handleSaveRenewedCookie(e) {
  e.preventDefault();
  const accId = document.getElementById("renew-acc-id-hidden")?.value || "";
  const state = store.getState();
  const acc = getAccountFromState(state, accId);
  if (!acc) return;

  const newCookie = document.getElementById("renew-cookie-input")?.value.trim() || "";
  const rawToken = document.getElementById("renew-token-input")?.value.trim() || "";
  const newToken = sanitizeAccessToken(rawToken);

  if (!newCookie && !newToken) {
    showToast("Vui lòng dán Chuỗi Cookie mới hoặc Access Token EAAG mới.", "warn");
    return;
  }

  const cUser = extractCUserFromCookie(newCookie);
  const now = new Date();
  const nowStr = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;

  const updatedAcc = { ...acc };
  if (newCookie) {
    updatedAcc.rawCredential = newCookie;
    updatedAcc.authMethod = "cookie";
    updatedAcc.cookiePreview = cUser ? `c_user=${cUser}; xs=***` : `${newCookie.slice(0, 36)}...`;
    if (cUser) updatedAcc.viaUid = cUser;
  }
  // Always sync accessToken so clearing it allows auto-extracting EAAG from cookie
  updatedAcc.accessToken = newToken;
  if (newToken && !newCookie) {
    updatedAcc.authMethod = "oauth";
    updatedAcc.cookiePreview = `${newToken.slice(0, 24)}...`;
  }
  updatedAcc.status = "active";
  updatedAcc.health = "healthy";
  updatedAcc.lastChecked = nowStr;

  store.setState((prev) => ({
    ...prev,
    accounts: prev.accounts.map((a) => (a.id === accId ? updatedAcc : a)),
    syncLogs: [
      {
        time: nowStr,
        type: "manual",
        message: `[Đã gia hạn Cookie/Token] Tài khoản [${acc.name} (${acc.id})] đã được cập nhật khóa xác thực mới trong SQLite Database.`
      },
      ...(prev.syncLogs || [])
    ]
  }));

  closeDialog("modal-renew-cookie");
  store.persist();
  modalHooks.onStateChanged?.();
  showToast(`Đã cập nhật Cookie / Token mới cho tài khoản "${acc.name}".`, "ok");
}

function handleAddProject(e) {
  e.preventDefault();
  const state = store.getState();
  if (!state.accounts || state.accounts.length === 0) {
    showToast("Bắt buộc phải có ít nhất 1 Tài khoản Ads để nối khi tạo dự án.", "warn");
    return;
  }

  const name = (document.getElementById("new-proj-name")?.value || "").trim().toUpperCase();
  const accId = document.getElementById("new-proj-account")?.value || "";
  const startVal = document.getElementById("new-proj-start")?.value || getLocalIsoDate();
  const endVal = document.getElementById("new-proj-end")?.value || getLocalIsoDate();
  const vatNote =
    document.getElementById("new-proj-vat")?.value.trim() || "Chi phí quảng cáo chưa gồm VAT 10%.";

  if (!name) {
    showToast("Vui lòng nhập Tên dự án.", "warn");
    return;
  }
  if (!accId) {
    showToast("Vui lòng chọn Tài khoản Ads bắt buộc nối với dự án.", "warn");
    return;
  }

  const formattedDates = formatDateTimeRangeLabel(startVal, "00:00", endVal, "23:59");
  const newProjId = `proj_${Date.now()}`;
  const cmpWin = computePreviousWindow(startVal, endVal, "prev_period");

  const newProj = {
    id: newProjId,
    name,
    reportTitle: `BÁO CÁO FACEBOOK ADS – ${name}`,
    datePreset: "custom",
    startDate: startVal,
    startTime: "00:00",
    endDate: endVal,
    endTime: "23:59",
    compareStartDate: cmpWin.cmpStart,
    compareEndDate: cmpWin.cmpEnd,
    reportDate: getLocalIsoDate(),
    reportTime: getLocalTimeHM(),
    dateRange: formattedDates,
    accountId: accId,
    vatNote,
    status: "running",
    DraftStatus: "Bản nháp mới",
    lastUpdated: "Vừa tạo",
    prevMetrics: {
      spend: 0,
      messages: 0,
      engagement: 0,
      reach: 0,
      impressions: 0,
      cpr: 0,
      gmv: 0,
      orders: 0
    },
    adGroups: [],
    dailyMetrics: [],
    evaluation: {
      ketQua: "",
      danhGia: "",
      toiUu: ""
    }
  };

  store.setState((prev) => ({
    ...prev,
    projects: [...prev.projects, newProj]
  }));
  store.setCurrentProjectId(newProjId);
  closeDialog("modal-add-project");
  store.persist();
  modalHooks.onStateChanged?.();

  const acc = getAccountFromState(store.getState(), accId);
  showToast(`Đã tạo dự án "${name}" và nối với tài khoản ${acc ? acc.name : accId}.`, "ok");
}

function handleLinkProject(e) {
  e.preventDefault();
  const projId = document.getElementById("link-proj-select")?.value || "";
  const accId = document.getElementById("link-acc-select")?.value || "";
  const proj = store.getProjectById(projId);
  if (!proj || !accId) return;

  store.setState((prev) => ({
    ...prev,
    projects: prev.projects.map((p) => (p.id === projId ? { ...p, accountId: accId } : p))
  }));
  closeDialog("modal-link-project");
  store.persist();
  modalHooks.onStateChanged?.();
  const acc = getAccountFromState(store.getState(), accId);
  showToast(`Đã nối dự án ${proj.name} với tài khoản ${acc ? acc.name : accId}.`, "ok");
}

async function handleApplyReportPicker(e, shouldSyncFirst = false) {
  if (e && typeof e.preventDefault === "function") e.preventDefault();
  const projId = document.getElementById("report-picker-project")?.value || "";
  const project = store.getProjectById(projId);
  if (!project) {
    showToast("Vui lòng chọn dự án cần báo cáo.", "warn");
    return;
  }

  const sDate = document.getElementById("report-picker-start-date")?.value || getLocalIsoDate();
  const sTime = document.getElementById("report-picker-start-time")?.value || "00:00";
  const eDate = document.getElementById("report-picker-end-date")?.value || getLocalIsoDate();
  const eTime = document.getElementById("report-picker-end-time")?.value || "23:59";
  const gDate = document.getElementById("report-picker-gen-date")?.value || getLocalIsoDate();
  const gTime = document.getElementById("report-picker-gen-time")?.value || getLocalTimeHM();

  const cmpMode = document.getElementById("fb-compare-preset")?.value || "prev_period";
  const prevWin = computePreviousWindow(sDate, eDate, cmpMode);
  const dateRangeLabel = formatDateTimeRangeLabel(sDate, sTime, eDate, eTime);

  store.setState((prev) => ({
    ...prev,
    projects: prev.projects.map((p) =>
      p.id === projId
        ? {
            ...p,
            datePreset: "custom",
            startDate: sDate,
            startTime: sTime,
            endDate: eDate,
            endTime: eTime,
            reportDate: gDate,
            reportTime: gTime,
            compareStartDate: prevWin.cmpStart,
            compareEndDate: prevWin.cmpEnd,
            dateRange: dateRangeLabel
          }
        : p
    )
  }));
  store.setCurrentProjectId(projId);
  closeDialog("modal-select-report");

  if (shouldSyncFirst) {
    showToast(`Đang quét dữ liệu mới cho dự án ${project.name} (${dateRangeLabel})...`);
    const res = await syncSingleProject(projId, {
      datePreset: "custom",
      startDate: sDate,
      startTime: sTime,
      endDate: eDate,
      endTime: eTime,
      compareStartDate: prevWin.cmpStart,
      compareEndDate: prevWin.cmpEnd
    });
    if (!res.ok && res.error) {
      showToast(res.error, "err");
    } else {
      showToast(`Đã cập nhật số liệu mới cho báo cáo ${project.name}.`, "ok");
    }
  } else {
    showToast(`Đã chọn báo cáo ${project.name} · Kỳ: ${dateRangeLabel}.`, "ok");
  }

  store.persist();
  modalHooks.onStateChanged?.();
  modalHooks.onNavigate?.(`/reports?projectId=${encodeURIComponent(projId)}`);
}

async function handleCreateBatchSubmit(e, initialStatus = "draft") {
  if (e && typeof e.preventDefault === "function") e.preventDefault();

  const selectedIds = Array.from(document.querySelectorAll(".batch-proj-checkbox:checked")).map(
    (cb) => cb.value
  );
  if (selectedIds.length === 0) {
    showToast("Vui lòng tích chọn ít nhất 1 dự án để tạo đợt báo cáo hàng loạt.", "warn");
    return;
  }

  const batchName =
    document.getElementById("batch-name-input")?.value.trim() ||
    `Báo cáo hàng loạt ${formatIsoToVNDate(getLocalIsoDate())}`;
  const sDate = document.getElementById("batch-start-date")?.value || getLocalIsoDate();
  const sTime = document.getElementById("batch-start-time")?.value || "00:00";
  const eDate = document.getElementById("batch-end-date")?.value || getLocalIsoDate();
  const eTime = document.getElementById("batch-end-time")?.value || "23:59";
  const gDate = document.getElementById("batch-gen-date")?.value || getLocalIsoDate();
  const gTime = document.getElementById("batch-gen-time")?.value || getLocalTimeHM();
  const autoSuggest = document.getElementById("batch-auto-suggest-eval")?.checked !== false;
  const syncLiveFirst = document.getElementById("batch-sync-live-first")?.checked === true;

  const dateRangeLabel = formatDateTimeRangeLabel(sDate, sTime, eDate, eTime);
  const cmpWin = computePreviousWindow(sDate, eDate, "prev_period");

  closeDialog("modal-create-batch");

  if (syncLiveFirst) {
    showToast(`Đang quét dữ liệu mới nhất cho ${selectedIds.length} dự án trước khi tạo danh sách...`);
    for (const pid of selectedIds) {
      await syncSingleProject(pid, {
        datePreset: "custom",
        startDate: sDate,
        startTime: sTime,
        endDate: eDate,
        endTime: eTime,
        compareStartDate: cmpWin.cmpStart,
        compareEndDate: cmpWin.cmpEnd
      });
    }
  }

  const latestState = store.getState();
  const selectedProjects = selectedIds
    .map((id) => (latestState.projects || []).find((p) => p.id === id))
    .filter(Boolean);

  const now = new Date();
  const createdAtStr = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;
  const batchId = `batch_${Date.now()}`;

  const items = selectedProjects.map((p, idx) => {
    const acc = getAccountFromState(latestState, p.accountId);
    const adGroupsCopy = JSON.parse(JSON.stringify(p.adGroups || []));
    const dailyCopy = JSON.parse(JSON.stringify(p.dailyMetrics || []));
    const totals = computeTotalsFromAdGroups(adGroupsCopy);

    let evalObj = {
      ketQua: p.evaluation?.ketQua || "",
      danhGia: p.evaluation?.danhGia || "",
      toiUu: p.evaluation?.toiUu || ""
    };
    if (autoSuggest && !evalObj.ketQua && !evalObj.danhGia && !evalObj.toiUu) {
      evalObj = generateAutoEvaluation(p.name, adGroupsCopy, totals);
    }

    return {
      itemId: `${batchId}_item_${idx + 1}`,
      projectId: p.id,
      projectName: p.name,
      accountId: p.accountId,
      accountName: acc ? acc.name : p.accountId,
      reportTitle: p.reportTitle || `BÁO CÁO FACEBOOK ADS – ${p.name}`,
      startDate: sDate,
      startTime: sTime,
      endDate: eDate,
      endTime: eTime,
      reportDate: gDate,
      reportTime: gTime,
      dateRange: dateRangeLabel,
      vatNote: p.vatNote || "Chi phí quảng cáo chưa gồm VAT 10%.",
      status: initialStatus,
      evaluation: evalObj,
      totals: {
        spend: totals.spend,
        gmv: totals.gmv,
        orders: totals.orders,
        roas: totals.roas,
        messages: totals.messages,
        cpr: totals.cpr,
        engagement: totals.engagement,
        reach: totals.reach,
        impressions: totals.impressions,
        avgCpc: totals.avgCpc,
        avgCpm: totals.avgCpm,
        avgCtr: totals.avgCtr
      },
      adGroups: adGroupsCopy,
      dailyMetrics: dailyCopy,
      approvedAt: ""
    };
  });

  const newBatch = {
    id: batchId,
    name: batchName,
    createdAt: createdAtStr,
    startDate: sDate,
    startTime: sTime,
    endDate: eDate,
    endTime: eTime,
    reportDate: gDate,
    reportTime: gTime,
    dateRange: dateRangeLabel,
    status: initialStatus,
    items,
    exportedAt: ""
  };

  store.setState((prev) => ({
    ...prev,
    batchReports: [newBatch, ...(prev.batchReports || [])],
    syncLogs: [
      {
        time: createdAtStr,
        type: "manual",
        message: `[Báo cáo hàng loạt] Tạo đợt "${batchName}" gồm ${items.length} dự án (${initialStatus === "pending_approval" ? "Chờ duyệt" : "Danh sách Nháp"}).`
      },
      ...(prev.syncLogs || [])
    ]
  }));

  store.persist();
  modalHooks.onStateChanged?.();
  showToast(
    initialStatus === "pending_approval"
      ? `Đã tạo đợt "${batchName}" (${items.length} dự án) ở trạng thái Chờ duyệt.`
      : `Đã tạo danh sách Nháp gồm ${items.length} dự án.`,
    "ok"
  );
  modalHooks.onNavigate?.(`/batch?batchId=${encodeURIComponent(batchId)}`);
}

function handleAddAdGroup(e) {
  e.preventDefault();
  const projId = document.getElementById("ag-proj-id-hidden")?.value || "";
  const project = projId ? store.getProjectById(projId) : store.getCurrentProject();
  if (!project) return;

  const campaignName = document.getElementById("ag-campaign-input")?.value.trim() || "";
  const name = document.getElementById("ag-name-input")?.value.trim() || "";
  const messages = Number(document.getElementById("ag-msg-input")?.value) || 0;
  const gmv = Number(document.getElementById("ag-gmv-input")?.value) || 0;
  const engagement = Number(document.getElementById("ag-eng-input")?.value) || 0;
  const spend = Number(document.getElementById("ag-spend-input")?.value) || 0;
  const impressions = Number(document.getElementById("ag-imp-input")?.value) || 0;
  const reach = Number(document.getElementById("ag-reach-input")?.value) || 0;
  const cpc =
    Number(document.getElementById("ag-cpc-input")?.value) ||
    (engagement > 0 ? Math.round(spend / engagement) : 0);

  const newRow = {
    id: `ag_${Date.now()}`,
    campaignId: `camp_${Date.now()}`,
    campaignName,
    adsetId: `as_${Date.now()}`,
    adsetName: name,
    adId: "",
    adName: "",
    name,
    status: "active",
    delivery: "Đang hoạt động",
    budgetType: "Ngân sách nhóm QC",
    budget: 0,
    messages,
    orders: messages > 0 ? Math.max(1, Math.round(messages / 2)) : 0,
    gmv,
    engagement,
    impressions,
    reach,
    spend,
    prevSpend: spend,
    prevMessages: messages,
    prevGmv: gmv,
    cpm: impressions > 0 ? Math.round((spend / impressions) * 1000) : 0,
    ctr: impressions > 0 && engagement > 0 ? Number(((engagement / impressions) * 100).toFixed(2)) : 0,
    cpc,
    includeInReport: true
  };

  store.setState((prev) => ({
    ...prev,
    projects: prev.projects.map((p) =>
      p.id === project.id ? { ...p, adGroups: [...(p.adGroups || []), newRow] } : p
    )
  }));

  closeDialog("modal-add-adgroup");
  store.persist();
  modalHooks.onStateChanged?.();
  showToast(`Đã thêm nhóm quảng cáo "${name}" vào dự án ${project.name}.`, "ok");
}

function handleAddDailyRow(e) {
  e.preventDefault();
  const projId = document.getElementById("daily-proj-id-hidden")?.value || "";
  const project = projId ? store.getProjectById(projId) : store.getCurrentProject();
  if (!project) return;

  const rawDate = document.getElementById("daily-date-input")?.value.trim() || "";
  let isoDate = "";
  let vnDate = rawDate;
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    isoDate = rawDate;
    vnDate = `${rawDate.slice(8, 10)}/${rawDate.slice(5, 7)}`;
  } else if (/^\d{1,2}\/\d{1,2}(\/\d{4})?$/.test(rawDate)) {
    const parts = rawDate.split("/");
    const dd = parts[0].padStart(2, "0");
    const mm = parts[1].padStart(2, "0");
    const yyyy = parts[2] || (project.endDate || getLocalIsoDate()).slice(0, 4);
    isoDate = `${yyyy}-${mm}-${dd}`;
    vnDate = `${dd}/${mm}`;
  }

  const campaignName = document.getElementById("daily-campaign-input")?.value.trim() || "";
  const name = document.getElementById("daily-name-input")?.value.trim() || "";

  const newRow = {
    isoDate,
    date: vnDate,
    campaignName,
    adsetName: name,
    name,
    messages: Number(document.getElementById("daily-msg-input")?.value) || 0,
    gmv: Number(document.getElementById("daily-gmv-input")?.value) || 0,
    cpc: Number(document.getElementById("daily-cpc-input")?.value) || 0,
    engagement: Number(document.getElementById("daily-eng-input")?.value) || 0,
    impressions: Number(document.getElementById("daily-imp-input")?.value) || 0,
    reach: Number(document.getElementById("daily-reach-input")?.value) || 0,
    spend: Number(document.getElementById("daily-spend-input")?.value) || 0
  };

  store.setState((prev) => ({
    ...prev,
    projects: prev.projects.map((p) =>
      p.id === project.id ? { ...p, dailyMetrics: [...(p.dailyMetrics || []), newRow] } : p
    )
  }));

  closeDialog("modal-add-daily");
  store.persist();
  modalHooks.onStateChanged?.();
  showToast("Đã thêm dòng số liệu hàng ngày vào dự án.", "ok");
}

/* ==========================================================================
   INIT & EVENT WIRING
   ========================================================================== */

export function initModals({ onStateChanged = null, onNavigate = null } = {}) {
  modalHooks = { onStateChanged, onNavigate };
  if (typeof document === "undefined" || modalsInitialized) return;
  modalsInitialized = true;

  document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
    btn.addEventListener("click", () => closeDialog(btn.getAttribute("data-close-dialog")));
  });

  document.getElementById("auth-tab-cookie")?.addEventListener("click", () => setAccountAuthMode("cookie"));
  document.getElementById("auth-tab-oauth")?.addEventListener("click", () => setAccountAuthMode("oauth"));

  document.getElementById("btn-oauth-simulate")?.addEventListener("click", () => {
    const statusEl = document.getElementById("oauth-login-status");
    if (statusEl) {
      statusEl.style.display = "block";
      statusEl.textContent = "Đã mở cổng xác thực Meta Business OAuth. Hãy nhập ID tài khoản act_... và Access Token để lưu.";
    }
  });

  document.getElementById("btn-clear-renew-token")?.addEventListener("click", () => {
    const el = document.getElementById("renew-token-input");
    if (el) el.value = "";
  });

  document.getElementById("btn-empty-acc-add")?.addEventListener("click", () => {
    closeDialog("modal-add-project");
    openAddAccountModal();
  });
  document.getElementById("btn-quick-add-acc-from-proj")?.addEventListener("click", () => {
    closeDialog("modal-add-project");
    openAddAccountModal();
  });
  document.getElementById("btn-guide-add-account")?.addEventListener("click", () => {
    closeDialog("modal-login-guide");
    openAddAccountModal();
  });
  document.getElementById("btn-report-empty-add-proj")?.addEventListener("click", () => {
    closeDialog("modal-select-report");
    openAddProjectModal();
  });
  document.getElementById("btn-batch-empty-add-proj")?.addEventListener("click", () => {
    closeDialog("modal-create-batch");
    openAddProjectModal();
  });

  document.getElementById("report-picker-project")?.addEventListener("change", (e) => {
    populateReportPickerDates(e.target.value);
  });
  document.getElementById("btn-picker-set-now")?.addEventListener("click", () => {
    const gDateEl = document.getElementById("report-picker-gen-date");
    const gTimeEl = document.getElementById("report-picker-gen-time");
    if (gDateEl) gDateEl.value = getLocalIsoDate();
    if (gTimeEl) gTimeEl.value = getLocalTimeHM();
  });
  document.getElementById("btn-picker-sync-open")?.addEventListener("click", (e) => {
    handleApplyReportPicker(e, true);
  });

  document.getElementById("btn-batch-select-all")?.addEventListener("click", () => {
    document.querySelectorAll(".batch-proj-checkbox").forEach((cb) => {
      cb.checked = true;
    });
    updateBatchSelectedCount();
  });
  document.getElementById("btn-batch-deselect-all")?.addEventListener("click", () => {
    document.querySelectorAll(".batch-proj-checkbox").forEach((cb) => {
      cb.checked = false;
    });
    updateBatchSelectedCount();
  });
  document.getElementById("batch-projects-checklist")?.addEventListener("change", (e) => {
    if (e.target.classList.contains("batch-proj-checkbox")) {
      updateBatchSelectedCount();
    }
  });
  document.getElementById("btn-batch-set-now")?.addEventListener("click", () => {
    const gDateEl = document.getElementById("batch-gen-date");
    const gTimeEl = document.getElementById("batch-gen-time");
    if (gDateEl) gDateEl.value = getLocalIsoDate();
    if (gTimeEl) gTimeEl.value = getLocalTimeHM();
  });
  document.getElementById("btn-batch-create-pending")?.addEventListener("click", (e) => {
    handleCreateBatchSubmit(e, "pending_approval");
  });

  document.getElementById("form-add-account")?.addEventListener("submit", handleSaveAccount);
  document.getElementById("form-renew-cookie")?.addEventListener("submit", handleSaveRenewedCookie);
  document.getElementById("form-add-project")?.addEventListener("submit", handleAddProject);
  document.getElementById("form-link-project")?.addEventListener("submit", handleLinkProject);
  document.getElementById("form-select-report")?.addEventListener("submit", (e) => handleApplyReportPicker(e, false));
  document.getElementById("form-create-batch")?.addEventListener("submit", (e) => handleCreateBatchSubmit(e, "draft"));
  document.getElementById("form-add-adgroup")?.addEventListener("submit", handleAddAdGroup);
  document.getElementById("form-add-daily")?.addEventListener("submit", handleAddDailyRow);
}
