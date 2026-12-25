/**
 * Central reactive state store with non-mutating date-window slicing and backend persistence.
 */

import { saveAppState } from "./api.js";
import { buildFbDatePresets, formatDateTimeRangeLabel } from "./format.js";

export const EMPTY_CLEAN_STATE = {
  lastSync: "Chưa quét",
  datePreset: "lifetime",
  startDate: "2023-01-23",
  endDate: "2026-11-26",
  accounts: [],
  projects: [],
  scanSnapshots: [],
  printedReports: [],
  batchReports: [],
  syncLogs: []
};

const LOCAL_STORAGE_KEY = "seline_ads_state_v3_clean";

function cloneJson(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function normalizeAppState(raw) {
  const base = cloneJson(EMPTY_CLEAN_STATE);
  if (!raw || typeof raw !== "object") return base;
  return {
    ...base,
    ...raw,
    accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
    projects: Array.isArray(raw.projects) ? raw.projects : [],
    scanSnapshots: Array.isArray(raw.scanSnapshots) ? raw.scanSnapshots : [],
    printedReports: Array.isArray(raw.printedReports) ? raw.printedReports : [],
    batchReports: Array.isArray(raw.batchReports) ? raw.batchReports : [],
    syncLogs: Array.isArray(raw.syncLogs) ? raw.syncLogs : []
  };
}

function buildDailyRowKey(d) {
  if (d.adId) {
    return `ad:${d.campaignId || d.campaignName || ""}::${d.adsetId || d.adsetName || ""}::${d.adId}`;
  }
  return `name:${d.campaignId || d.campaignName || ""}::${d.adsetId || d.adsetName || ""}::${d.adName || d.name || ""}`;
}

function buildAdGroupLookup(adGroups) {
  const byAdId = new Map();
  const byComposite = new Map();
  for (const g of adGroups || []) {
    if (!g) continue;
    if (g.adId) byAdId.set(String(g.adId), g);
    const compKey = buildDailyRowKey(g);
    if (!byComposite.has(compKey)) {
      byComposite.set(compKey, g);
    }
  }
  return { byAdId, byComposite };
}

/**
 * Derive a non-mutating sliced view of a project for [startDate, endDate] using project.dailyMetrics.
 * Never mutates project.startDate, project.endDate, or project.adGroups.
 */
export function sliceProjectForWindow(project, startDate, endDate) {
  if (!project) return null;

  const baseAdGroups = Array.isArray(project.adGroups) ? project.adGroups : [];
  const baseDaily = Array.isArray(project.dailyMetrics) ? project.dailyMetrics : [];
  const effStart = startDate || project.startDate || "";
  const effEnd = endDate || project.endDate || "";
  const sameWindow =
    (!effStart || effStart === (project.startDate || "")) &&
    (!effEnd || effEnd === (project.endDate || ""));

  if (baseDaily.length === 0 || sameWindow) {
    return {
      ...project,
      adGroups: baseAdGroups.map((g) => ({ ...g })),
      dailyMetrics: baseDaily.map((d) => ({ ...d }))
    };
  }

  const filteredDaily = baseDaily
    .filter((d) => {
      const iso = String(d?.isoDate || "");
      if (!iso) return false;
      if (effStart && iso < effStart) return false;
      if (effEnd && iso > effEnd) return false;
      return true;
    })
    .map((d) => ({ ...d }));

  const { byAdId, byComposite } = buildAdGroupLookup(baseAdGroups);
  const aggMap = new Map();

  for (const d of filteredDaily) {
    const key = buildDailyRowKey(d);
    const meta =
      (d.adId && byAdId.get(String(d.adId))) ||
      byComposite.get(key) ||
      null;

    if (!aggMap.has(key)) {
      aggMap.set(key, {
        id: meta?.id || (d.adId ? `ad_${d.adId}` : `slice_${aggMap.size + 1}`),
        campaignId: d.campaignId || meta?.campaignId || "",
        campaignName: d.campaignName || meta?.campaignName || "",
        adsetId: d.adsetId || meta?.adsetId || "",
        adsetName: d.adsetName || meta?.adsetName || d.name || "",
        adId: d.adId || meta?.adId || "",
        adName: d.adName || meta?.adName || "",
        name: d.adName || d.name || meta?.name || d.adsetName || d.campaignName || "—",
        objective: meta?.objective || "",
        attributionSetting: meta?.attributionSetting || "7 ngày click hoặc 1 ngày xem",
        resultType: meta?.resultType || "Kết quả quảng cáo",
        budgetType: meta?.budgetType || "Ngân sách nhóm QC",
        budget: Number(meta?.budget) || 0,
        status: meta?.status || "active",
        delivery: meta?.delivery || "Đang hoạt động",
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
        includeInReport: meta ? meta.includeInReport !== false : true,
        _clicksSum: 0,
        _ctrImprClicks: 0
      });
    }

    const entry = aggMap.get(key);
    const s = Number(d.spend) || 0;
    const imp = Number(d.impressions) || 0;
    const cpcVal = Number(d.cpc) || 0;
    const ctrVal = Number(d.ctr) || 0;
    const clicksVal = Number(d.clicks) || (cpcVal > 0 && s > 0 ? s / cpcVal : 0);

    entry.spend += s;
    entry.messages += Number(d.messages) || 0;
    entry.orders += Number(d.orders) || 0;
    entry.gmv += Number(d.gmv) || 0;
    entry.engagement += Number(d.engagement) || 0;
    entry.impressions += imp;
    entry.reach += Number(d.reach) || 0;
    entry._clicksSum += clicksVal;
    if (ctrVal > 0 && imp > 0) {
      entry._ctrImprClicks += (imp * ctrVal) / 100;
    }
  }

  const slicedAdGroups = Array.from(aggMap.values()).map((entry) => {
    const cpm = entry.impressions > 0 ? Math.round((entry.spend / entry.impressions) * 1000) : 0;
    const cpc =
      entry._clicksSum > 0
        ? Math.round(entry.spend / entry._clicksSum)
        : entry.engagement > 0
        ? Math.round(entry.spend / entry.engagement)
        : 0;
    const ctrSource = entry._ctrImprClicks > 0 ? entry._ctrImprClicks : entry._clicksSum;
    const ctr =
      entry.impressions > 0 && ctrSource > 0
        ? Number(((ctrSource / entry.impressions) * 100).toFixed(2))
        : 0;
    const out = { ...entry, cpm, cpc, ctr };
    delete out._clicksSum;
    delete out._ctrImprClicks;
    return out;
  });

  return {
    ...project,
    startDate: effStart,
    endDate: effEnd,
    dateRange: formatDateTimeRangeLabel(
      effStart,
      project.startTime || "00:00",
      effEnd,
      project.endTime || "23:59"
    ),
    adGroups: slicedAdGroups,
    dailyMetrics: filteredDaily,
    _isWindowSlice: true
  };
}

export function createStore(initialState = EMPTY_CLEAN_STATE) {
  let state = normalizeAppState(initialState);
  let currentProjectId = state.projects[0]?.id || "";
  const presets = buildFbDatePresets();
  let dashboardFilter = {
    preset: "last_7d",
    startDate: presets.last_7d.start,
    endDate: presets.last_7d.end,
    compareStartDate: presets.last_7d.cmpStart,
    compareEndDate: presets.last_7d.cmpEnd,
    activityFilter: "active_only"
  };

  let windowCache = {
    startDate: "",
    endDate: "",
    compareStartDate: "",
    compareEndDate: "",
    loading: false,
    syncProgress: null,
    projectsById: {}
  };

  const listeners = new Set();
  let persistTimer = null;

  function notify() {
    for (const fn of listeners) {
      try {
        fn(state);
      } catch (err) {
        console.error("Store subscriber error:", err);
      }
    }
  }

  function writeLocalCache() {
    try {
      if (typeof localStorage !== "undefined") {
        const hasOversizedDaily = (state.projects || []).some(
          (p) => Array.isArray(p?.dailyMetrics) && p.dailyMetrics.length > 400
        );
        const payloadToCache = hasOversizedDaily
          ? {
              ...state,
              projects: (state.projects || []).map((p) =>
                Array.isArray(p?.dailyMetrics) && p.dailyMetrics.length > 400
                  ? { ...p, dailyMetrics: [] }
                  : p
              )
            }
          : state;
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payloadToCache));
      }
    } catch (_) {
      // Ignore storage quota or SSR errors
    }
  }

  function getState() {
    return state;
  }

  function setState(updater) {
    const nextRaw = typeof updater === "function" ? updater(state) : { ...state, ...updater };
    state = normalizeAppState(nextRaw);
    if (state.projects.length === 0) {
      currentProjectId = "";
    } else if (!state.projects.some((p) => p.id === currentProjectId)) {
      currentProjectId = state.projects[0].id;
    }
    writeLocalCache();
    notify();
    return state;
  }

  function subscribe(fn) {
    if (typeof fn !== "function") return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function getProjectById(id) {
    return state.projects.find((p) => p.id === id) || null;
  }

  function getCurrentProject() {
    if (state.projects.length === 0) return null;
    return state.projects.find((p) => p.id === currentProjectId) || state.projects[0];
  }

  function setCurrentProjectId(id) {
    currentProjectId = id ? String(id) : "";
    notify();
  }

  function getDashboardFilter() {
    return { ...dashboardFilter };
  }

  function setDashboardFilter(patch) {
    dashboardFilter = { ...dashboardFilter, ...(patch || {}) };
    notify();
    return getDashboardFilter();
  }

  async function persist(immediate = false) {
    writeLocalCache();
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    const doSave = async () => {
      try {
        const payload = await saveAppState(state);
        if (payload && payload.dbStats) {
          state = { ...state, dbStats: payload.dbStats };
        }
        return payload;
      } catch (_) {
        return null;
      }
    };
    if (immediate) {
      return doSave();
    }
    return new Promise((resolve) => {
      persistTimer = setTimeout(async () => {
        persistTimer = null;
        resolve(await doSave());
      }, 200);
    });
  }

  function getWindowCacheState() {
    return windowCache;
  }

  function setWindowCacheState(patch) {
    windowCache = { ...windowCache, ...(patch || {}) };
    notify();
    return windowCache;
  }

  function resolveProjectForWindow(project, startDate, endDate) {
    if (!project) return null;
    const effStart = startDate || project.startDate || "";
    const effEnd = endDate || project.endDate || "";
    const hit = windowCache.projectsById?.[project.id];
    const hitRows = Array.isArray(hit?.campaigns)
      ? hit.campaigns
      : Array.isArray(hit?.adGroups)
      ? hit.adGroups
      : null;
    if (
      hit &&
      windowCache.startDate === effStart &&
      windowCache.endDate === effEnd &&
      hitRows
    ) {
      return {
        ...project,
        startDate: effStart,
        endDate: effEnd,
        dateRange: formatDateTimeRangeLabel(
          effStart,
          project.startTime || "00:00",
          effEnd,
          project.endTime || "23:59"
        ),
        adGroups: hitRows.map((g) => ({ ...g })),
        dailyMetrics: (hit.dailyMetrics || []).map((d) => ({ ...d })),
        cacheCoverage: hit.coverage || null,
        compareCoverage: hit.compareCoverage || null,
        _isWindowSlice: true
      };
    }
    return sliceProjectForWindow(project, startDate, endDate);
  }

  return {
    getState,
    setState,
    subscribe,
    getProjectById,
    getCurrentProject,
    setCurrentProjectId,
    getDashboardFilter,
    setDashboardFilter,
    getWindowCacheState,
    setWindowCacheState,
    resolveProjectForWindow,
    sliceProjectForWindow,
    persist
  };
}

export const store = createStore();

export function resolveProjectForWindow(project, startDate, endDate, customStore = store) {
  return customStore.resolveProjectForWindow(project, startDate, endDate);
}
