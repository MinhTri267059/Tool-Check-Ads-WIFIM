/**
 * Application bootstrap: hydrates central store from /api/data, binds Fixed Left Sidebar,
 * Slim 52px Contextual Topbar & Date Popover, initializes shared modals, and starts clean-URL router.
 */

import { fetchAppState, fetchCacheWindow, fetchDbStats } from "./core/api.js";
import {
  buildFbDatePresets,
  computePreviousWindow,
  escapeHtml,
  fmtVN,
  formatDateTimeRangeLabel,
  formatIsoToVNDate,
  getLocalIsoDate
} from "./core/format.js";
import {
  initModals,
  openAddAccountModal,
  openAddProjectModal,
  openLoginGuideModal,
  showToast,
  syncProjectsChunked
} from "./core/modals.js";
import { createRouter } from "./core/router.js";
import { store } from "./core/store.js";
import { icon } from "./shared/icons.js";

const LOCAL_STORAGE_KEY = "seline_ads_state_v3_clean";
let router = null;
let isSyncing = false;
let cancelSyncRequested = false;
let cacheReqSeq = 0;
let filterCacheTimer = null;

async function refreshWindowCacheFromDb() {
  const f = store.getDashboardFilter();
  const projects = store.getState().projects || [];
  const startDate = f.startDate || "";
  const endDate = f.endDate || "";
  const compareStartDate = f.compareStartDate || "";
  const compareEndDate = f.compareEndDate || "";

  if (projects.length === 0 || !startDate || !endDate) {
    store.setWindowCacheState({
      startDate,
      endDate,
      compareStartDate,
      compareEndDate,
      loading: false,
      projectsById: {}
    });
    return;
  }

  const seq = ++cacheReqSeq;
  store.setWindowCacheState({
    loading: true,
    startDate,
    endDate,
    compareStartDate,
    compareEndDate
  });

  try {
    const res = await fetchCacheWindow({
      projectIds: projects.map((p) => p.id),
      startDate,
      endDate,
      compareStartDate,
      compareEndDate,
      todayIso: getLocalIsoDate()
    });
    if (seq !== cacheReqSeq) return;
    store.setWindowCacheState({
      startDate,
      endDate,
      compareStartDate,
      compareEndDate,
      loading: false,
      projectsById: res?.projectsById || res?.projects || {}
    });
  } catch (_) {
    if (seq === cacheReqSeq) {
      store.setWindowCacheState({ loading: false });
    }
  }
}

export function computeTopbarBreadcrumb(route, state = {}) {
  const pathname = route?.pathname || "/dashboard";
  if (pathname === "/dashboard") return "Tổng quan hệ thống";
  if (pathname.startsWith("/projects/")) {
    const rawId = route?.params?.id || pathname.slice("/projects/".length);
    const decodedId = rawId ? decodeURIComponent(rawId) : "";
    const proj = (state?.projects || []).find((p) => p.id === rawId || p.id === decodedId);
    return proj?.name ? `Dự án / ${proj.name}` : "Dự án / Chi tiết";
  }
  if (pathname === "/accounts") return "Tài khoản & Dự án";
  if (pathname === "/reports") return "Xuất báo cáo PDF";
  if (pathname === "/batch") return "Báo cáo hàng loạt";
  if (pathname === "/history") return "Lịch sử & Bản lưu";
  return "Tổng quan hệ thống";
}

export function renderSidebarProjectsHtml(projects = [], activeProjectId = "") {
  if (!Array.isArray(projects) || projects.length === 0) {
    return `<div class="sidebar-projects-empty">Chưa có dự án nào</div>`;
  }
  return projects
    .map((p) => {
      const isActive = Boolean(activeProjectId && p.id === activeProjectId);
      const href = `/projects/${encodeURIComponent(p.id)}`;
      return `<a href="${href}" class="sidebar-project-item${isActive ? " active" : ""}" data-route="${href}" title="${escapeHtml(p.name)}"><span class="sidebar-project-dot" aria-hidden="true"></span><span class="truncate">${escapeHtml(p.name)}</span></a>`;
    })
    .join("");
}

function hydrateStaticIcons() {
  document.querySelectorAll("[data-icon]").forEach((el) => {
    const name = el.getAttribute("data-icon");
    const size = Number(el.getAttribute("data-icon-size")) || 15;
    el.innerHTML = icon(name, size);
  });
}

function setDatePopoverOpen(open) {
  const popover = document.getElementById("date-filter-popover");
  const trigger = document.getElementById("btn-date-popover");
  if (!popover) return;
  const nextOpen = Boolean(open);
  popover.hidden = !nextOpen;
  if (trigger) {
    trigger.setAttribute("aria-expanded", String(nextOpen));
    trigger.classList.toggle("active", nextOpen);
  }
}

function setMobileSidebarOpen(open) {
  const sidebar = document.getElementById("app-sidebar");
  const backdrop = document.getElementById("mobile-sidebar-backdrop");
  const toggleBtn = document.getElementById("btn-mobile-sidebar");
  const nextOpen = Boolean(open);
  if (sidebar) {
    sidebar.classList.toggle("is-mobile-open", nextOpen);
  }
  if (backdrop) {
    backdrop.hidden = !nextOpen;
  }
  if (toggleBtn) {
    toggleBtn.setAttribute("aria-expanded", String(nextOpen));
  }
}

function createLazyRouteModule(id, modulePath) {
  let loadedMod = null;
  return {
    id,
    cssUrl: modulePath.replace(/\/index\.js$/, "/style.css"),
    async mount(outletEl, ctx) {
      try {
        const imported = await import(modulePath);
        loadedMod = imported.default || imported;
        if (loadedMod && typeof loadedMod.mount === "function") {
          await loadedMod.mount(outletEl, ctx);
        }
      } catch (err) {
        console.error(`Failed to mount route module "${id}":`, err);
        if (outletEl) {
          outletEl.innerHTML = `
            <div class="empty-state-card">
              <h2 class="subheading">Không thể nạp màn hình "${escapeHtml(id)}"</h2>
              <p class="muted-text" style="margin-top: 6px;">${escapeHtml(err?.message || "Module đang được hoàn thiện.")}</p>
              <div style="margin-top: 16px;">
                <a href="/accounts" class="btn-ghost btn-sm" data-route="/accounts">Mở Tài khoản &amp; Dự án</a>
              </div>
            </div>
          `;
        }
      }
    },
    unmount() {
      if (loadedMod && typeof loadedMod.unmount === "function") {
        loadedMod.unmount();
      }
    }
  };
}

function refreshDatePresetDropdownLabels() {
  const presetEl = document.getElementById("fb-date-preset");
  if (!presetEl) return;
  const presets = buildFbDatePresets();
  const labels = {
    today: `Hôm nay (${formatIsoToVNDate(presets.today.start)})`,
    yesterday: `Hôm qua (${formatIsoToVNDate(presets.yesterday.start)})`,
    last_3d: `3 ngày qua (${formatIsoToVNDate(presets.last_3d.start)} – ${formatIsoToVNDate(presets.last_3d.end)})`,
    last_7d: `7 ngày qua (${formatIsoToVNDate(presets.last_7d.start)} – ${formatIsoToVNDate(presets.last_7d.end)})`,
    last_14d: `14 ngày qua (${formatIsoToVNDate(presets.last_14d.start)} – ${formatIsoToVNDate(presets.last_14d.end)})`,
    last_30d: `30 ngày qua (${formatIsoToVNDate(presets.last_30d.start)} – ${formatIsoToVNDate(presets.last_30d.end)})`,
    this_month: `Tháng này (${formatIsoToVNDate(presets.this_month.start)} – ${formatIsoToVNDate(presets.this_month.end)})`,
    may_2026: "Tháng 5/2026 (01/05 – 31/05/2026)",
    lifetime: `Toàn thời gian (01/01/2023 – ${formatIsoToVNDate(presets.lifetime.end)})`,
    custom: "Tùy chỉnh ngày & giờ"
  };
  for (const opt of presetEl.options) {
    if (labels[opt.value]) {
      opt.textContent = labels[opt.value];
    }
  }
}

function updateShellChrome(state, route) {
  const accounts = state.accounts || [];
  const projects = state.projects || [];
  const batches = state.batchReports || [];

  const activeProjId =
    route?.pathname?.startsWith("/projects/") && route?.params?.id
      ? decodeURIComponent(route.params.id)
      : "";

  const breadcrumbEl = document.getElementById("topbar-breadcrumb");
  if (breadcrumbEl) {
    breadcrumbEl.textContent = computeTopbarBreadcrumb(route, state);
  }

  const countEl = document.getElementById("top-accounts-count-label");
  if (countEl) {
    countEl.textContent = `${accounts.length} TK Ads · ${projects.length} dự án`;
  }

  const pendingPill = document.getElementById("nav-batch-pending-pill");
  if (pendingPill) {
    const pendingTotal = batches.reduce(
      (sum, b) =>
        sum + (b.items || []).filter((i) => i.status === "draft" || i.status === "pending_approval").length,
      0
    );
    pendingPill.textContent = String(pendingTotal);
    pendingPill.hidden = pendingTotal === 0;
  }

  const globalSel = document.getElementById("global-project-select");
  if (globalSel) {
    if (projects.length === 0) {
      globalSel.innerHTML = `<option value="">-- Chưa có dự án --</option>`;
    } else {
      const placeholder = `<option value="__ALL__" ${!activeProjId ? "selected" : ""}>Tổng quan (${projects.length} dự án)</option>`;
      const opts = projects
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}" ${p.id === activeProjId ? "selected" : ""}>${escapeHtml(p.name)}</option>`
        )
        .join("");
      globalSel.innerHTML = placeholder + opts;
    }
  }

  const pinnedListEl = document.getElementById("sidebar-projects-list");
  if (pinnedListEl) {
    pinnedListEl.innerHTML = renderSidebarProjectsHtml(projects, activeProjId);
  }

  const lastSyncEl = document.getElementById("last-sync-label");
  if (lastSyncEl) {
    lastSyncEl.textContent = state.lastSync || "Chưa quét";
  }

  const footerMeta = document.getElementById("footer-db-meta");
  if (footerMeta) {
    const stats = state.dbStats;
    footerMeta.textContent = stats
      ? `· ${stats.dbFile || "ads_monitor.db"} (${stats.sizeKB ?? 0} KB)`
      : "";
  }
}

function syncFilterBarVisibilityAndValues(route) {
  const filterBar = document.getElementById("global-filter-bar");
  if (!filterBar) return;

  const pathname = route?.pathname || "/dashboard";
  const isDashboard = pathname === "/dashboard";
  const isProjectDetail = pathname.startsWith("/projects/");
  const shouldShow = isDashboard || isProjectDetail;
  filterBar.hidden = !shouldShow;
  if (!shouldShow) {
    setDatePopoverOpen(false);
    return;
  }

  const f = store.getDashboardFilter();
  const project = isProjectDetail && route?.params?.id ? store.getProjectById(route.params.id) : null;
  const presetVal = f.preset || (project?.datePreset || "last_7d");
  const startDate = f.startDate || project?.startDate || getLocalIsoDate();
  const endDate = f.endDate || project?.endDate || getLocalIsoDate();
  const startTime = f.startTime || project?.startTime || "00:00";
  const endTime = f.endTime || project?.endTime || "23:59";
  const cmpStart = f.compareStartDate || project?.compareStartDate || computePreviousWindow(startDate, endDate).cmpStart;
  const cmpEnd = f.compareEndDate || project?.compareEndDate || computePreviousWindow(startDate, endDate).cmpEnd;

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && el.value !== v) el.value = v;
  };
  setVal("fb-date-preset", presetVal);
  setVal("fb-start-date", startDate);
  setVal("fb-start-time", startTime);
  setVal("fb-end-date", endDate);
  setVal("fb-end-time", endTime);
  setVal("fb-cmp-start-date", cmpStart);
  setVal("fb-cmp-end-date", cmpEnd);

  const labelEl = document.getElementById("active-date-range-label");
  if (labelEl) {
    labelEl.textContent = formatDateTimeRangeLabel(startDate, startTime, endDate, endTime);
  }
}

function updateActiveNavLinks(route) {
  const pathname = route?.pathname || "/dashboard";
  document.querySelectorAll("#app-sidebar .sidebar-nav-link[data-route]").forEach((link) => {
    const linkRoute = link.getAttribute("data-route");
    link.classList.toggle("active", linkRoute === pathname);
  });
}

function seedInitialFilterFromProjects(state) {
  const projects = state.projects || [];
  if (projects.length === 0) return;

  const curFilter = store.getDashboardFilter();
  const hasDailyInDefaultWindow = projects.some((p) =>
    (p.dailyMetrics || []).some(
      (d) => d?.isoDate && d.isoDate >= curFilter.startDate && d.isoDate <= curFilter.endDate
    )
  );
  if (hasDailyInDefaultWindow) return;

  const datedProjects = projects.filter((p) => p.startDate && p.endDate);
  if (datedProjects.length === 0) return;

  const minStart = datedProjects.reduce(
    (min, p) => (p.startDate < min ? p.startDate : min),
    datedProjects[0].startDate
  );
  const maxEnd = datedProjects.reduce(
    (max, p) => (p.endDate > max ? p.endDate : max),
    datedProjects[0].endDate
  );
  const cmpWin = computePreviousWindow(minStart, maxEnd, "prev_period");

  store.setDashboardFilter({
    preset: "custom",
    startDate: minStart,
    endDate: maxEnd,
    startTime: "00:00",
    endTime: "23:59",
    compareStartDate: cmpWin.cmpStart,
    compareEndDate: cmpWin.cmpEnd
  });
}

function applyLocalFilterPatch(patch) {
  const next = store.setDashboardFilter(patch);
  const route = router?.getCurrentRoute();
  syncFilterBarVisibilityAndValues(route);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("seline:filter-change", { detail: next }));
  }
}

function wireFilterBarEvents() {
  const presetEl = document.getElementById("fb-date-preset");
  const startDateEl = document.getElementById("fb-start-date");
  const startTimeEl = document.getElementById("fb-start-time");
  const endDateEl = document.getElementById("fb-end-date");
  const endTimeEl = document.getElementById("fb-end-time");
  const cmpPresetEl = document.getElementById("fb-compare-preset");
  const cmpStartEl = document.getElementById("fb-cmp-start-date");
  const cmpEndEl = document.getElementById("fb-cmp-end-date");
  const popoverTrigger = document.getElementById("btn-date-popover");
  const popoverPanel = document.getElementById("date-filter-popover");

  popoverTrigger?.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = popoverPanel ? popoverPanel.hidden : true;
    setDatePopoverOpen(isHidden);
  });

  document.getElementById("btn-close-date-popover")?.addEventListener("click", () => {
    setDatePopoverOpen(false);
  });

  document.getElementById("btn-apply-date-popover")?.addEventListener("click", () => {
    setDatePopoverOpen(false);
  });

  document.addEventListener("mousedown", (e) => {
    if (!popoverPanel || popoverPanel.hidden) return;
    const target = e.target;
    if (popoverPanel.contains(target) || popoverTrigger?.contains(target)) return;
    setDatePopoverOpen(false);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (popoverPanel && !popoverPanel.hidden) {
        setDatePopoverOpen(false);
      }
      const sidebar = document.getElementById("app-sidebar");
      if (sidebar?.classList.contains("is-mobile-open")) {
        setMobileSidebarOpen(false);
      }
    }
  });

  presetEl?.addEventListener("change", () => {
    const presetKey = presetEl.value;
    const presets = buildFbDatePresets();
    const cfg = presets[presetKey];
    if (!cfg) {
      applyLocalFilterPatch({ preset: "custom" });
      return;
    }
    const cmpMode = cmpPresetEl?.value || "prev_period";
    const cmpWin =
      cmpMode === "prev_month"
        ? computePreviousWindow(cfg.start, cfg.end, "prev_month")
        : { cmpStart: cfg.cmpStart, cmpEnd: cfg.cmpEnd };

    applyLocalFilterPatch({
      preset: presetKey,
      startDate: cfg.start,
      endDate: cfg.end,
      startTime: startTimeEl?.value || "00:00",
      endTime: endTimeEl?.value || "23:59",
      compareStartDate: cmpWin.cmpStart,
      compareEndDate: cmpWin.cmpEnd
    });
  });

  const handleCustomDateChange = () => {
    const todayIso = getLocalIsoDate();
    const startDate = startDateEl?.value || todayIso;
    const endDate = endDateEl?.value || todayIso;
    const startTime = startTimeEl?.value || "00:00";
    const endTime = endTimeEl?.value || "23:59";
    const cmpMode = cmpPresetEl?.value || "prev_period";
    const patch = {
      preset: "custom",
      startDate,
      endDate,
      startTime,
      endTime
    };
    if (cmpMode !== "custom_compare") {
      const prevWin = computePreviousWindow(startDate, endDate, cmpMode);
      patch.compareStartDate = prevWin.cmpStart;
      patch.compareEndDate = prevWin.cmpEnd;
    }
    applyLocalFilterPatch(patch);
  };

  startDateEl?.addEventListener("change", handleCustomDateChange);
  startTimeEl?.addEventListener("change", handleCustomDateChange);
  endDateEl?.addEventListener("change", handleCustomDateChange);
  endTimeEl?.addEventListener("change", handleCustomDateChange);

  cmpPresetEl?.addEventListener("change", () => {
    const mode = cmpPresetEl.value;
    if (mode === "custom_compare") return;
    const f = store.getDashboardFilter();
    const prevWin = computePreviousWindow(f.startDate, f.endDate, mode);
    applyLocalFilterPatch({
      compareStartDate: prevWin.cmpStart,
      compareEndDate: prevWin.cmpEnd
    });
  });

  const handleCustomCompareChange = () => {
    if (cmpPresetEl) cmpPresetEl.value = "custom_compare";
    applyLocalFilterPatch({
      compareStartDate: cmpStartEl?.value || "",
      compareEndDate: cmpEndEl?.value || ""
    });
  };

  cmpStartEl?.addEventListener("change", handleCustomCompareChange);
  cmpEndEl?.addEventListener("change", handleCustomCompareChange);

  document.getElementById("btn-manual-sync")?.addEventListener("click", () => {
    triggerManualSync({ forceRefresh: false });
  });

  if (typeof window !== "undefined") {
    window.addEventListener("seline:filter-change", () => {
      if (filterCacheTimer) clearTimeout(filterCacheTimer);
      filterCacheTimer = setTimeout(() => {
        filterCacheTimer = null;
        refreshWindowCacheFromDb();
      }, 60);
    });
  }

  document.addEventListener("click", (e) => {
    const actionEl = e.target?.closest?.("[data-cache-action]");
    if (!actionEl) return;
    const action = actionEl.getAttribute("data-cache-action");
    if (action === "sync-missing") {
      triggerManualSync({ forceRefresh: false });
    } else if (action === "force-resync") {
      triggerManualSync({ forceRefresh: true });
    } else if (action === "cancel-sync") {
      cancelSyncRequested = true;
      showToast("Đang dừng sau khi hoàn tất chặng hiện tại...", "info");
    }
  });
}

async function triggerManualSync(syncOpts = {}) {
  if (isSyncing) return;
  setDatePopoverOpen(false);
  const state = store.getState();
  const route = router?.getCurrentRoute();
  const isProjectDetail = route?.pathname?.startsWith("/projects/") && route?.params?.id;

  const targets = isProjectDetail
    ? [store.getProjectById(route.params.id)].filter(Boolean)
    : state.projects || [];

  if (targets.length === 0) {
    showToast("Chưa có dự án nào. Hãy Thêm TK Ads rồi Tạo dự án trước khi quét số liệu.", "warn");
    openAddProjectModal();
    return;
  }

  const f = store.getDashboardFilter();
  const startDate = document.getElementById("fb-start-date")?.value || f.startDate || getLocalIsoDate();
  const endDate = document.getElementById("fb-end-date")?.value || f.endDate || getLocalIsoDate();
  const cmpStart = document.getElementById("fb-cmp-start-date")?.value || f.compareStartDate || "";
  const cmpEnd = document.getElementById("fb-cmp-end-date")?.value || f.compareEndDate || "";
  const forceRefresh = Boolean(syncOpts && typeof syncOpts === "object" && syncOpts.forceRefresh);

  const btn = document.getElementById("btn-manual-sync");
  const origHtml = btn ? btn.innerHTML : "";
  isSyncing = true;
  cancelSyncRequested = false;
  if (btn) {
    btn.disabled = true;
    btn.classList.add("spinning");
  }

  let syncRes = null;
  try {
    syncRes = await syncProjectsChunked(targets, {
      startDate,
      endDate,
      compareStartDate: cmpStart,
      compareEndDate: cmpEnd,
      forceRefresh,
      onProgress: (p) => {
        if (btn) {
          btn.innerHTML = `${icon("refresh", 14)}<span>Đang tải ${p.currentChunk}/${p.totalChunks}...</span>`;
        }
        store.setWindowCacheState({ syncProgress: p });
      },
      shouldAbort: () => cancelSyncRequested
    });
  } finally {
    isSyncing = false;
    cancelSyncRequested = false;
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("spinning");
      btn.innerHTML = origHtml;
    }
    store.setWindowCacheState({ syncProgress: null });
    await refreshWindowCacheFromDb();
    await store.persist(true);
    fetchDbStats()
      .then((stats) => {
        if (stats) {
          store.setState((prev) => ({ ...prev, dbStats: stats }));
        }
      })
      .catch(() => {});
    updateShellChrome(store.getState(), router?.getCurrentRoute());
  }

  if (!syncRes) return;
  if (syncRes.cancelled) {
    showToast(`Đã dừng sau khi lưu ${syncRes.syncedChunks}/${syncRes.totalChunks} chặng vào cache.`, "warn");
  } else if (syncRes.skippedFromCache) {
    showToast("Toàn bộ ngày trong kỳ đã có sẵn trong bộ nhớ máy.", "ok");
  } else if (syncRes.ok) {
    showToast(`Đã đồng bộ xong ${syncRes.syncedChunks} chặng 30 ngày vào bộ nhớ máy.`, "ok");
  } else {
    showToast(syncRes.error || "Lỗi đồng bộ dữ liệu.", "err");
  }
}

function wireNavigationEvents() {
  document.addEventListener("click", (e) => {
    const link = e.target.closest("[data-route]");
    if (!link) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const targetUrl = link.getAttribute("data-route") || link.getAttribute("href") || "/dashboard";
    setMobileSidebarOpen(false);
    router?.navigate(targetUrl);
  });

  document.getElementById("global-project-select")?.addEventListener("change", (e) => {
    const val = e.target.value;
    setMobileSidebarOpen(false);
    if (!val || val === "__ALL__") {
      router?.navigate("/dashboard");
      return;
    }
    store.setCurrentProjectId(val);
    router?.navigate(`/projects/${encodeURIComponent(val)}`);
  });

  document.getElementById("btn-mobile-sidebar")?.addEventListener("click", () => {
    const sidebar = document.getElementById("app-sidebar");
    const isOpen = Boolean(sidebar?.classList.contains("is-mobile-open"));
    setMobileSidebarOpen(!isOpen);
  });
  document.getElementById("btn-close-mobile-sidebar")?.addEventListener("click", () => setMobileSidebarOpen(false));
  document.getElementById("mobile-sidebar-backdrop")?.addEventListener("click", () => setMobileSidebarOpen(false));

  document.getElementById("btn-nav-add-account")?.addEventListener("click", () => openAddAccountModal());
  document.getElementById("btn-nav-add-project")?.addEventListener("click", () => openAddProjectModal());
  document.getElementById("btn-nav-help")?.addEventListener("click", () => openLoginGuideModal());
  document.getElementById("btn-footer-history")?.addEventListener("click", () => {
    setMobileSidebarOpen(false);
    router?.navigate("/history");
  });
}

async function bootstrap() {
  hydrateStaticIcons();
  refreshDatePresetDropdownLabels();

  if (typeof localStorage !== "undefined") {
    localStorage.removeItem("seline_ads_state_v1");
    localStorage.removeItem("seline_ads_state_v2");
  }

  let loadedState = null;
  try {
    const serverData = await fetchAppState();
    if (serverData && Array.isArray(serverData.accounts) && Array.isArray(serverData.projects)) {
      loadedState = serverData;
    }
  } catch (_) {
    if (typeof localStorage !== "undefined") {
      try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) loadedState = JSON.parse(cached);
      } catch (_) {
        // Ignore corrupt localStorage
      }
    }
  }

  if (loadedState) {
    store.setState(loadedState);
    seedInitialFilterFromProjects(loadedState);
  }

  if (!store.getState().dbStats) {
    fetchDbStats()
      .then((stats) => {
        if (stats) {
          store.setState((prev) => ({ ...prev, dbStats: stats }));
        }
      })
      .catch(() => {});
  }

  const outletEl = document.getElementById("app-outlet");
  router = createRouter({
    outletEl,
    routes: [
      { pattern: "/dashboard", module: createLazyRouteModule("dashboard", "/frontend/modules/dashboard/index.js") },
      { pattern: "/projects/:id", module: createLazyRouteModule("project-detail", "/frontend/modules/project-detail/index.js") },
      { pattern: "/accounts", module: createLazyRouteModule("accounts", "/frontend/modules/accounts/index.js") },
      { pattern: "/reports", module: createLazyRouteModule("report-studio", "/frontend/modules/report-studio/index.js") },
      { pattern: "/batch", module: createLazyRouteModule("batch-reports", "/frontend/modules/batch-reports/index.js") },
      { pattern: "/history", module: createLazyRouteModule("history", "/frontend/modules/history/index.js") }
    ],
    onRouteChange(route) {
      if (route?.pathname?.startsWith("/projects/") && route?.params?.id) {
        store.setCurrentProjectId(decodeURIComponent(route.params.id));
      }
      setDatePopoverOpen(false);
      setMobileSidebarOpen(false);
      updateActiveNavLinks(route);
      syncFilterBarVisibilityAndValues(route);
      updateShellChrome(store.getState(), route);
    }
  });

  initModals({
    onStateChanged: () => {
      updateShellChrome(store.getState(), router?.getCurrentRoute());
    },
    onNavigate: (url) => {
      router?.navigate(url);
    }
  });

  store.subscribe((nextState) => {
    updateShellChrome(nextState, router?.getCurrentRoute());
  });

  wireNavigationEvents();
  wireFilterBarEvents();

  updateShellChrome(store.getState(), null);
  await router.start();
  refreshWindowCacheFromDb();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
}
