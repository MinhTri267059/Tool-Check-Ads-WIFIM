/**
 * Route Module: /projects/:id — Single Project Deep Diagnostic View, 4-5 Calm KPIs,
 * 12-col Bento Charts, 3-Tier AdSet/Ad Table (CSV Import, Manual Add, 7/14 Column Dropdown),
 * and Unified Tabbed Campaign Rollup / Sync Logs Card.
 */

import { getLocalIsoDate } from "../../core/format.js";
import {
  openAddAdGroupModal,
  openAddDailyModal,
  openLinkProjectModal,
  showToast
} from "../../core/modals.js";
import { store } from "../../core/store.js";
import {
  computeTotalsFromAdGroups,
  getAdItemAdSetKey,
  parseMetaAdsExportText
} from "../../shared/adgroups.js";
import { mountChart } from "../../shared/charts/index.js";
import {
  buildProjectContributionOption,
  buildProjectDailyComboOption,
  buildProjectFunnelAndFrequency,
  buildProjectPeriodDeltaOption
} from "../../shared/charts/project-charts.js";
import {
  COL_DEFINITIONS,
  computeProjectComparisonSummary,
  DEFAULT_VISIBLE_COLS,
  renderAdGroupsTableParts,
  renderBottomTabbedCardHtml,
  renderProjectDetailView
} from "./view.js";

let mountedEl = null;
let routeCtx = null;
let unsubscribe = null;
let filterChangeHandler = null;
let clickHandler = null;
let changeHandler = null;
let inputHandler = null;
let documentClickHandler = null;
let keydownHandler = null;
let searchDebounceTimer = null;

let chartInstances = {
  b1: null,
  b2: null,
  b3: null,
  b4: null
};

let lastStateRef = null;
let lastWindowCacheRef = null;
let lastFilterKey = "";

const viewState = {
  activityFilter: "active_only",
  tableMode: "adset",
  searchQuery: "",
  statusFilter: "all",
  visibleCols: { ...DEFAULT_VISIBLE_COLS },
  expandedAdSets: new Set(),
  colMenuOpen: false,
  bottomTab: "campaigns",
  b1Metric: "messages",
  b2Level: "adset"
};

function getFilterKey() {
  const f = store.getDashboardFilter();
  return `${f.startDate || ""}|${f.endDate || ""}|${f.compareStartDate || ""}|${f.compareEndDate || ""}|${f.preset || ""}`;
}

function disposeAllCharts() {
  for (const key of Object.keys(chartInstances)) {
    if (chartInstances[key]) {
      try {
        chartInstances[key].dispose();
      } catch (_) {
        // Ignore teardown errors
      }
      chartInstances[key] = null;
    }
  }
}

function getActiveProjectAndContext() {
  const projId = routeCtx?.params?.id || "";
  if (!projId) return null;

  const state = store.getState();
  const rawProject = (state.projects || []).find((p) => p.id === projId) || null;
  if (!rawProject) return null;

  const f = store.getDashboardFilter();
  const project = store.resolveProjectForWindow(rawProject, f.startDate, f.endDate);
  const linkedAccount = (state.accounts || []).find((a) => a.id === rawProject.accountId) || null;

  return {
    state,
    rawProject,
    project,
    linkedAccount
  };
}

function handleMissingProjectRedirect() {
  showToast("Không tìm thấy dự án yêu cầu.", "warn");
  routeCtx?.navigate?.("/dashboard", { replace: true });
}

function buildDiagnosticChartConfigs(project) {
  const onlyActive = viewState.activityFilter === "active_only";
  const summary = computeProjectComparisonSummary(project, { onlyActive });

  const f = store.getDashboardFilter();
  const b1 = buildProjectDailyComboOption(project, {
    metric: viewState.b1Metric,
    onlyActive,
    palette: "seline",
    startDate: f.startDate || project.startDate || "",
    endDate: f.endDate || project.endDate || "",
    maxFillEndDate: getLocalIsoDate()
  });
  const b2 = buildProjectContributionOption(project.adGroups || [], {
    level: viewState.b2Level,
    onlyActive,
    limit: 8,
    palette: "seline"
  });
  const b3 = buildProjectFunnelAndFrequency(summary.totals, { palette: "seline" });
  const b4 = buildProjectPeriodDeltaOption(project.adGroups || [], { onlyActive });

  return { b1, b2, b3, b4 };
}

function mountAllCharts(chartConfigs) {
  disposeAllCharts();
  if (typeof document === "undefined" || !mountedEl) return;

  const safeMount = (selector, option) => {
    const el = mountedEl.querySelector(selector);
    if (!el || typeof el.getBoundingClientRect !== "function") return null;
    try {
      return mountChart(el, option, { palette: "seline" });
    } catch (err) {
      console.error(`Failed to mount chart ${selector}:`, err);
      return null;
    }
  };

  chartInstances.b1 = safeMount("#pd-chart-b1", chartConfigs.b1.option);
  chartInstances.b2 = safeMount("#pd-chart-b2", chartConfigs.b2.option);
  chartInstances.b3 = safeMount("#pd-chart-b3", chartConfigs.b3.option);
  chartInstances.b4 = safeMount("#pd-chart-b4", chartConfigs.b4.option);
}

function renderFull() {
  if (!mountedEl) return false;
  const ctxData = getActiveProjectAndContext();
  if (!ctxData) {
    disposeAllCharts();
    handleMissingProjectRedirect();
    return false;
  }

  const { state, project, linkedAccount } = ctxData;
  lastStateRef = state;
  lastWindowCacheRef = store.getWindowCacheState();
  lastFilterKey = getFilterKey();

  const chartConfigs = buildDiagnosticChartConfigs(project);

  disposeAllCharts();
  mountedEl.innerHTML = renderProjectDetailView({
    project,
    projects: state.projects || [],
    linkedAccount,
    syncLogs: state.syncLogs || [],
    activityFilter: viewState.activityFilter,
    tableMode: viewState.tableMode,
    searchQuery: viewState.searchQuery,
    statusFilter: viewState.statusFilter,
    visibleCols: viewState.visibleCols,
    expandedAdSets: viewState.expandedAdSets,
    colMenuOpen: viewState.colMenuOpen,
    bottomTab: viewState.bottomTab,
    b1Mode: chartConfigs.b1.mode,
    b1Metric: viewState.b1Metric,
    b1GranularityLabel: chartConfigs.b1.granularityLabel,
    b2Level: viewState.b2Level,
    b3Result: chartConfigs.b3,
    b4Result: chartConfigs.b4
  });

  mountAllCharts(chartConfigs);
  return true;
}

function syncColMenuUi() {
  if (!mountedEl) return;
  const menuEl = mountedEl.querySelector("#pd-col-menu");
  const btnEl = mountedEl.querySelector("#pd-col-menu-btn");
  const enabledCount = COL_DEFINITIONS.reduce(
    (cnt, c) => cnt + (viewState.visibleCols[c.key] ? 1 : 0),
    0
  );

  if (menuEl) {
    menuEl.hidden = !viewState.colMenuOpen;
  }
  if (btnEl) {
    btnEl.setAttribute("aria-expanded", viewState.colMenuOpen ? "true" : "false");
    btnEl.textContent = `Cột hiển thị (${enabledCount}/${COL_DEFINITIONS.length})`;
  }
  mountedEl.querySelectorAll("[data-pd-col]").forEach((cb) => {
    const key = cb.getAttribute("data-pd-col");
    if (key && key in viewState.visibleCols) {
      cb.checked = Boolean(viewState.visibleCols[key]);
    }
  });
}

function updateTableOnly() {
  if (!mountedEl) return;
  const ctxData = getActiveProjectAndContext();
  if (!ctxData) return;

  const parts = renderAdGroupsTableParts({
    project: ctxData.project,
    activityFilter: viewState.activityFilter,
    tableMode: viewState.tableMode,
    searchQuery: viewState.searchQuery,
    statusFilter: viewState.statusFilter,
    visibleCols: viewState.visibleCols,
    expandedAdSets: viewState.expandedAdSets
  });

  const theadEl = mountedEl.querySelector("#pd-table-head");
  const tbodyEl = mountedEl.querySelector("#pd-table-body");
  const tfootEl = mountedEl.querySelector("#pd-table-foot");
  const countEl = mountedEl.querySelector("#pd-table-count-label");

  if (theadEl) theadEl.innerHTML = parts.theadHtml;
  if (tbodyEl) tbodyEl.innerHTML = parts.tbodyHtml;
  if (tfootEl) tfootEl.innerHTML = parts.tfootHtml;
  if (countEl) {
    countEl.textContent = `Hiển thị ${parts.displayedCount}/${parts.totalBaseCount} mục (${
      viewState.tableMode === "adset" ? "gom theo Nhóm QC" : "danh sách Bài QC lẻ"
    })`;
  }
}

function updateBottomCardOnly() {
  if (!mountedEl) return;
  const ctxData = getActiveProjectAndContext();
  if (!ctxData) return;

  const cardEl = mountedEl.querySelector("#pd-bottom-card");
  if (!cardEl) return;
  cardEl.outerHTML = renderBottomTabbedCardHtml({
    project: ctxData.project,
    syncLogs: ctxData.state.syncLogs || [],
    activityFilter: viewState.activityFilter,
    bottomTab: viewState.bottomTab
  });
}

function updateB1ChartOnly() {
  if (!mountedEl) return;
  const ctxData = getActiveProjectAndContext();
  if (!ctxData) return;

  const f = store.getDashboardFilter();
  const b1 = buildProjectDailyComboOption(ctxData.project, {
    metric: viewState.b1Metric,
    onlyActive: viewState.activityFilter === "active_only",
    palette: "seline",
    startDate: f.startDate || ctxData.project.startDate || "",
    endDate: f.endDate || ctxData.project.endDate || "",
    maxFillEndDate: getLocalIsoDate()
  });

  const titleEl = mountedEl.querySelector("#pd-b1-title");
  if (titleEl && b1.mode !== "single_day_compare") {
    titleEl.textContent = "Diễn biến Chi phí & Hiệu quả";
  }

  mountedEl.querySelectorAll("[data-pd-b1-metric]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-pd-b1-metric") === viewState.b1Metric);
  });

  if (chartInstances.b1) {
    chartInstances.b1.update(b1.option);
  }
}

function updateB2ChartOnly() {
  if (!mountedEl) return;
  const ctxData = getActiveProjectAndContext();
  if (!ctxData) return;

  const b2 = buildProjectContributionOption(ctxData.project.adGroups || [], {
    level: viewState.b2Level,
    onlyActive: viewState.activityFilter === "active_only",
    limit: 8,
    palette: "seline"
  });

  const subEl = mountedEl.querySelector("#pd-b2-sub");
  if (subEl) {
    subEl.textContent = `Top 8 ${viewState.b2Level === "ad" ? "Bài quảng cáo" : "Nhóm quảng cáo"} có chi tiêu cao nhất`;
  }

  mountedEl.querySelectorAll("[data-pd-b2-level]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-pd-b2-level") === viewState.b2Level);
  });

  if (chartInstances.b2) {
    chartInstances.b2.update(b2.option);
  }
}

function handleToggleIncludeInReport(key, checked, scope) {
  const projId = routeCtx?.params?.id || "";
  if (!projId || !key) return;

  let matched = false;
  store.setState((prev) => ({
    ...prev,
    projects: (prev.projects || []).map((p) => {
      if (p.id !== projId) return p;
      const nextGroups = (p.adGroups || []).map((g) => {
        if (!g) return g;
        const isMatch =
          scope === "ad"
            ? g.id === key
            : g.id === key ||
              getAdItemAdSetKey(g) === key ||
              (g.adsetId && `adset_${g.adsetId}` === key);
        if (isMatch) {
          matched = true;
          return { ...g, includeInReport: checked };
        }
        return g;
      });
      return matched ? { ...p, adGroups: nextGroups } : p;
    })
  }));

  if (matched) {
    store.persist();
  }
}

function handleImportCsvFile(file) {
  if (!file) return;
  const ctxData = getActiveProjectAndContext();
  if (!ctxData) return;

  const { rawProject } = ctxData;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const content = ev.target?.result || "";
    const parsedRows = parseMetaAdsExportText(content);
    if (parsedRows.length === 0) {
      showToast(
        "Không đọc được dòng chiến dịch nào từ file. Hãy kiểm tra định dạng CSV/TSV xuất từ Meta Ads Manager.",
        "warn"
      );
      return;
    }

    const totals = computeTotalsFromAdGroups(parsedRows);
    const nowStr = new Date().toISOString().slice(0, 19).replace("T", " ");

    store.setState((prev) => ({
      ...prev,
      projects: (prev.projects || []).map((p) =>
        p.id === rawProject.id
          ? {
              ...p,
              adGroups: parsedRows,
              lastUpdated: nowStr
            }
          : p
      ),
      scanSnapshots: [
        {
          id: `snap_csv_${Date.now()}`,
          scannedAt: nowStr,
          projectId: rawProject.id,
          projectName: rawProject.name,
          accountId: rawProject.accountId,
          accountName: `Import CSV (${file.name})`,
          dateRange: rawProject.dateRange,
          startDate: rawProject.startDate,
          endDate: rawProject.endDate,
          datePreset: rawProject.datePreset,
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
          adGroups: JSON.parse(JSON.stringify(parsedRows))
        },
        ...(prev.scanSnapshots || [])
      ],
      syncLogs: [
        {
          time: nowStr,
          type: "manual",
          message: `[Nhập CSV/TSV] Dự án [${rawProject.name}] đã nạp ${parsedRows.length} dòng từ "${file.name}".`
        },
        ...(prev.syncLogs || [])
      ]
    }));

    store.persist();
    showToast(`Đã nạp thành công ${parsedRows.length} dòng quảng cáo từ "${file.name}".`, "ok");
  };
  reader.readAsText(file, "utf-8");
}

function wireEvents(outletEl) {
  clickHandler = (e) => {
    const b1Btn = e.target.closest("[data-pd-b1-metric]");
    if (b1Btn) {
      const nextMetric = b1Btn.getAttribute("data-pd-b1-metric") || "messages";
      if (nextMetric !== viewState.b1Metric) {
        viewState.b1Metric = nextMetric;
        updateB1ChartOnly();
      }
      return;
    }

    const b2Btn = e.target.closest("[data-pd-b2-level]");
    if (b2Btn) {
      const nextLevel = b2Btn.getAttribute("data-pd-b2-level") || "adset";
      if (nextLevel !== viewState.b2Level) {
        viewState.b2Level = nextLevel;
        updateB2ChartOnly();
      }
      return;
    }

    const modeBtn = e.target.closest("[data-pd-table-mode]");
    if (modeBtn) {
      const nextMode = modeBtn.getAttribute("data-pd-table-mode") || "adset";
      if (nextMode !== viewState.tableMode) {
        viewState.tableMode = nextMode;
        mountedEl.querySelectorAll("[data-pd-table-mode]").forEach((btn) => {
          btn.classList.toggle("active", btn.getAttribute("data-pd-table-mode") === nextMode);
        });
        updateTableOnly();
      }
      return;
    }

    const actionEl = e.target.closest("[data-pd-action]");
    if (!actionEl) return;

    const action = actionEl.getAttribute("data-pd-action");
    const projId = routeCtx?.params?.id || "";

    switch (action) {
      case "export-pdf":
        if (projId) {
          store.setCurrentProjectId(projId);
          routeCtx?.navigate?.(`/reports?projectId=${encodeURIComponent(projId)}`);
        }
        break;
      case "link-account":
        openLinkProjectModal(projId);
        break;
      case "import-csv":
        mountedEl?.querySelector("#pd-csv-file-input")?.click();
        break;
      case "add-adgroup":
        openAddAdGroupModal(projId);
        break;
      case "add-daily":
        openAddDailyModal(projId);
        break;
      case "set-activity": {
        const nextAct = actionEl.getAttribute("data-activity") === "all" ? "all" : "active_only";
        if (nextAct !== viewState.activityFilter) {
          viewState.activityFilter = nextAct;
          viewState.statusFilter = nextAct === "active_only" ? "active" : "all";
          store.setDashboardFilter({ activityFilter: nextAct });
          renderFull();
          showToast(
            nextAct === "active_only"
              ? "Đang lọc: Chỉ hiển thị nhóm QC đang hoạt động / có chi tiêu."
              : "Đang hiển thị: Full list toàn bộ nhóm quảng cáo."
          );
        }
        break;
      }
      case "toggle-col-menu":
        viewState.colMenuOpen = !viewState.colMenuOpen;
        syncColMenuUi();
        break;
      case "cols-default":
        viewState.visibleCols = { ...DEFAULT_VISIBLE_COLS };
        syncColMenuUi();
        updateTableOnly();
        break;
      case "cols-all":
        viewState.visibleCols = Object.fromEntries(COL_DEFINITIONS.map((c) => [c.key, true]));
        syncColMenuUi();
        updateTableOnly();
        break;
      case "set-bottom-tab": {
        const nextTab = actionEl.getAttribute("data-tab") === "logs" ? "logs" : "campaigns";
        if (nextTab !== viewState.bottomTab) {
          viewState.bottomTab = nextTab;
          updateBottomCardOnly();
        }
        break;
      }
      case "toggle-expand-adset": {
        const asKey = actionEl.getAttribute("data-adset-key") || "";
        if (asKey) {
          if (viewState.expandedAdSets.has(asKey)) {
            viewState.expandedAdSets.delete(asKey);
          } else {
            viewState.expandedAdSets.add(asKey);
          }
          updateTableOnly();
        }
        break;
      }
      default:
        break;
    }
  };

  changeHandler = (e) => {
    const target = e.target;
    if (!target) return;

    if (target.id === "pd-csv-file-input") {
      const file = target.files?.[0];
      if (file) handleImportCsvFile(file);
      target.value = "";
      return;
    }

    if (target.id === "pd-status-filter") {
      viewState.statusFilter = target.value || "all";
      updateTableOnly();
      return;
    }

    const colKey = target.getAttribute("data-pd-col");
    if (colKey && colKey in viewState.visibleCols) {
      viewState.visibleCols[colKey] = Boolean(target.checked);
      syncColMenuUi();
      updateTableOnly();
      return;
    }

    const includeKey = target.getAttribute("data-pd-include-key");
    if (includeKey) {
      const scope = target.getAttribute("data-pd-include-scope") || "adset";
      handleToggleIncludeInReport(includeKey, Boolean(target.checked), scope);
    }
  };

  inputHandler = (e) => {
    const target = e.target;
    if (!target || target.id !== "pd-table-search") return;
    viewState.searchQuery = target.value || "";
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
    }
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      updateTableOnly();
    }, 150);
  };

  outletEl.addEventListener("click", clickHandler);
  outletEl.addEventListener("change", changeHandler);
  outletEl.addEventListener("input", inputHandler);

  if (typeof document !== "undefined") {
    documentClickHandler = (e) => {
      if (!viewState.colMenuOpen) return;
      if (!e.target.closest?.(".pd-col-menu-wrap")) {
        viewState.colMenuOpen = false;
        syncColMenuUi();
      }
    };
    keydownHandler = (e) => {
      if (e.key === "Escape" && viewState.colMenuOpen) {
        viewState.colMenuOpen = false;
        syncColMenuUi();
      }
    };
    document.addEventListener("click", documentClickHandler);
    document.addEventListener("keydown", keydownHandler);
  }
}

export default {
  id: "project-detail",
  cssUrl: "/frontend/modules/project-detail/style.css",

  mount(outletEl, ctx) {
    // Clean up any stale handlers/charts before mounting anew
    this.unmount();

    mountedEl = outletEl;
    routeCtx = ctx;

    const projId = ctx?.params?.id || "";
    const state = store.getState();
    const exists = projId && (state.projects || []).some((p) => p.id === projId);

    if (!exists) {
      mountedEl = null;
      routeCtx = null;
      showToast("Không tìm thấy dự án yêu cầu.", "warn");
      ctx?.navigate?.("/dashboard", { replace: true });
      return;
    }

    const f = store.getDashboardFilter();
    viewState.activityFilter = f.activityFilter === "all" ? "all" : "active_only";
    viewState.statusFilter = "all";
    viewState.searchQuery = "";
    viewState.expandedAdSets = new Set();
    viewState.colMenuOpen = false;

    const rendered = renderFull();
    if (!rendered) return;

    wireEvents(outletEl);

    unsubscribe = store.subscribe((nextState) => {
      const nextFilterKey = getFilterKey();
      const nextWindowCache = store.getWindowCacheState();
      if (
        nextState === lastStateRef &&
        nextWindowCache === lastWindowCacheRef &&
        nextFilterKey === lastFilterKey
      ) {
        return;
      }
      renderFull();
    });

    if (typeof window !== "undefined") {
      filterChangeHandler = () => {
        if (getFilterKey() === lastFilterKey) return;
        renderFull();
      };
      window.addEventListener("seline:filter-change", filterChangeHandler);
    }
  },

  unmount() {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }

    disposeAllCharts();

    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }

    if (typeof window !== "undefined" && filterChangeHandler) {
      window.removeEventListener("seline:filter-change", filterChangeHandler);
      filterChangeHandler = null;
    }

    if (typeof document !== "undefined") {
      if (documentClickHandler) {
        document.removeEventListener("click", documentClickHandler);
        documentClickHandler = null;
      }
      if (keydownHandler) {
        document.removeEventListener("keydown", keydownHandler);
        keydownHandler = null;
      }
    }

    if (mountedEl) {
      if (clickHandler) mountedEl.removeEventListener("click", clickHandler);
      if (changeHandler) mountedEl.removeEventListener("change", changeHandler);
      if (inputHandler) mountedEl.removeEventListener("input", inputHandler);
    }

    mountedEl = null;
    routeCtx = null;
    clickHandler = null;
    changeHandler = null;
    inputHandler = null;
    lastStateRef = null;
    lastWindowCacheRef = null;
    lastFilterKey = "";
    viewState.colMenuOpen = false;
  }
};
