/**
 * Route Module: /dashboard — System-wide Multi-Project Executive Overview
 * (4-5 KPI cards, 12-col asymmetric Bento ECharts, Priority Comparison Table, Top-5 Collapsible Insights).
 */

import {
  openAddAccountModal,
  openAddProjectModal,
  openCreateBatchModal,
  openLoginGuideModal,
  openReportPickerModal
} from "../../core/modals.js";
import { store } from "../../core/store.js";
import { mountChart } from "../../shared/charts/index.js";
import { computeDashboardModel, renderDashboardView } from "./view.js";

let mountedEl = null;
let routeCtx = null;
let unsubscribe = null;
let filterChangeHandler = null;
let clickHandler = null;

const chartHandles = {
  a1: null,
  a2: null,
  a3: null,
  a4Health: null
};

const uiState = {
  a2Metric: "messages",
  a2Limit: 10,
  showAllAlerts: false,
  showAllHighlights: false
};

let lastRenderKey = "";

function disposeAllCharts() {
  for (const key of Object.keys(chartHandles)) {
    if (chartHandles[key]) {
      try {
        chartHandles[key].dispose();
      } catch (_) {
        // Ignore teardown errors
      }
      chartHandles[key] = null;
    }
  }
}

function navigateToProject(projectId) {
  if (!projectId) return;
  store.setCurrentProjectId(projectId);
  routeCtx?.navigate?.(`/projects/${encodeURIComponent(projectId)}`);
}

function navigateToReports(projectId) {
  if (!projectId) return;
  store.setCurrentProjectId(projectId);
  routeCtx?.navigate?.(`/reports?projectId=${encodeURIComponent(projectId)}`);
}

function mountChartsFromModel(model) {
  if (!mountedEl || !model || model.slicedProjects.length === 0) return;

  const a1El = mountedEl.querySelector("#dash-chart-a1");
  const a2El = mountedEl.querySelector("#dash-chart-a2");
  const a3El = mountedEl.querySelector("#dash-chart-a3");
  const a4El = mountedEl.querySelector("#dash-chart-a4-health");

  if (a1El) {
    chartHandles.a1 = mountChart(a1El, model.chartData.spendShare.option, {
      onClick: (params) => {
        const pid = params?.data?.projectId;
        if (pid) navigateToProject(pid);
      }
    });
  }

  if (a2El) {
    chartHandles.a2 = mountChart(a2El, model.chartData.projectCombo.option, {
      onClick: (params) => {
        const pid = params?.data?.projectId;
        if (pid) navigateToProject(pid);
      }
    });
  }

  if (a3El) {
    chartHandles.a3 = mountChart(a3El, model.chartData.dailyTrend.option, {
      onClick: (params) => {
        const pid = params?.data?.projectId;
        if (pid) navigateToProject(pid);
      }
    });
  }

  if (a4El) {
    chartHandles.a4Health = mountChart(a4El, model.chartData.healthAndPacing.healthOption);
  }
}

function buildRenderKey(state, filter) {
  const projCount = (state?.projects || []).length;
  const accCount = (state?.accounts || []).length;
  return JSON.stringify({
    lastSync: state?.lastSync || "",
    projCount,
    accCount,
    filter,
    a2Metric: uiState.a2Metric,
    a2Limit: uiState.a2Limit,
    showAllAlerts: uiState.showAllAlerts,
    showAllHighlights: uiState.showAllHighlights
  });
}

function render(force = false) {
  if (!mountedEl) return;
  const state = store.getState();
  const filter = store.getDashboardFilter();
  const nextKey = buildRenderKey(state, filter);

  if (!force && nextKey === lastRenderKey) {
    return;
  }
  lastRenderKey = nextKey;

  disposeAllCharts();

  const projects = Array.isArray(state.projects) ? state.projects : [];
  if (projects.length === 0) {
    mountedEl.innerHTML = renderDashboardView({ state, filter, uiState });
    return;
  }

  const model = computeDashboardModel(state, filter, {
    ...uiState,
    sliceFn: store.resolveProjectForWindow
  });
  mountedEl.innerHTML = renderDashboardView({ state, filter, uiState, model });
  mountChartsFromModel(model);
}

export default {
  id: "dashboard",
  cssUrl: "/frontend/modules/dashboard/style.css",

  mount(outletEl, ctx) {
    mountedEl = outletEl;
    routeCtx = ctx;
    lastRenderKey = "";

    render(true);

    unsubscribe = store.subscribe(() => {
      render(true);
    });

    filterChangeHandler = (e) => {
      const incoming = e?.detail;
      const cur = store.getDashboardFilter();
      if (incoming && JSON.stringify(incoming) === JSON.stringify(cur)) {
        render(false);
      } else {
        render(true);
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("seline:filter-change", filterChangeHandler);
    }

    clickHandler = (e) => {
      const actionBtn = e.target.closest("[data-dash-action]");
      if (actionBtn) {
        const action = actionBtn.getAttribute("data-dash-action");
        const projId = actionBtn.getAttribute("data-project-id") || "";

        switch (action) {
          case "add-account":
            openAddAccountModal();
            return;
          case "add-project":
            openAddProjectModal();
            return;
          case "open-guide":
            openLoginGuideModal();
            return;
          case "open-report-picker":
            openReportPickerModal();
            return;
          case "open-create-batch":
            openCreateBatchModal();
            return;
          case "open-project":
            navigateToProject(projId);
            return;
          case "open-reports":
            navigateToReports(projId);
            return;
          case "set-activity": {
            const nextActivity = actionBtn.getAttribute("data-activity") === "all" ? "all" : "active_only";
            store.setDashboardFilter({ activityFilter: nextActivity });
            return;
          }
          case "set-a2-metric": {
            const nextMetric = actionBtn.getAttribute("data-metric") === "cpr" ? "cpr" : "messages";
            if (uiState.a2Metric !== nextMetric) {
              uiState.a2Metric = nextMetric;
              render(true);
            }
            return;
          }
          case "set-a2-limit": {
            const nextLimit = actionBtn.getAttribute("data-limit") === "0" ? 0 : 10;
            if (uiState.a2Limit !== nextLimit) {
              uiState.a2Limit = nextLimit;
              render(true);
            }
            return;
          }
          case "toggle-alerts-limit": {
            uiState.showAllAlerts = !uiState.showAllAlerts;
            render(true);
            return;
          }
          case "toggle-highlights-limit": {
            uiState.showAllHighlights = !uiState.showAllHighlights;
            render(true);
            return;
          }
          default:
            return;
        }
      }

      const row = e.target.closest("tr[data-dash-row-project]");
      if (row) {
        const pid = row.getAttribute("data-dash-row-project");
        if (pid) navigateToProject(pid);
      }
    };

    outletEl.addEventListener("click", clickHandler);
  },

  unmount() {
    disposeAllCharts();
    lastRenderKey = "";

    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (filterChangeHandler && typeof window !== "undefined") {
      window.removeEventListener("seline:filter-change", filterChangeHandler);
      filterChangeHandler = null;
    }
    if (mountedEl && clickHandler) {
      mountedEl.removeEventListener("click", clickHandler);
      clickHandler = null;
    }
    mountedEl = null;
    routeCtx = null;
  }
};
