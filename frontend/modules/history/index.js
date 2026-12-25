/**
 * Route Module: /history — Printed PDF Reports, Scan Snapshots Restore, Sync Audit Logs & Compact Storage Bar.
 */

import { exportSinglePdf, fetchDbStats, resetAppState, triggerBlobDownload } from "../../core/api.js";
import { escapeHtml, getLocalIsoDate } from "../../core/format.js";
import { openHtmlPreviewModal, showToast } from "../../core/modals.js";
import { EMPTY_CLEAN_STATE, store } from "../../core/store.js";
import { buildReportA4SheetHtml } from "../../shared/report-a4/index.js";
import { HISTORY_TABS, renderHistoryTabContent, renderHistoryView } from "./view.js";

const LEGACY_STORAGE_KEYS = [
  "seline_ads_state_v1",
  "seline_ads_state_v2",
  "seline_ads_state_v3_clean"
];

let mountedEl = null;
let routeCtx = null;
let unsubscribe = null;
let clickHandler = null;
let inputHandler = null;
let activeTab = "reports";
let searchQuery = "";
let isRefreshingStats = false;
let isResetting = false;

function buildPrintedReportSheetHtml(rep) {
  return buildReportA4SheetHtml(rep, {
    pdfTheme: rep?.pdfTheme || "modern",
    showCharts: rep?.showCharts !== false,
    reportRowLevel: rep?.reportRowLevel === "ad" ? "ad" : "adset",
    onlyActiveAds: rep?.onlyActiveAds !== false,
    showExtendedCols: rep?.showExtendedCols === true,
    showPage2: rep?.showPage2 !== false,
    showPage3: rep?.showPage3 !== false
  });
}

function render() {
  if (!mountedEl) return;
  const state = store.getState();
  mountedEl.innerHTML = renderHistoryView({
    activeTab,
    printedReports: state.printedReports || [],
    scanSnapshots: state.scanSnapshots || [],
    syncLogs: state.syncLogs || [],
    searchQuery,
    dbStats: state.dbStats || null,
    isRefreshingStats,
    isResetting
  });
}

function printReportSheet(rep, prebuiltSheetHtml = "") {
  const sheetHtml = prebuiltSheetHtml || buildPrintedReportSheetHtml(rep);
  const titleText = escapeHtml(rep?.reportTitle || rep?.projectName || "Báo cáo Facebook Ads");

  if (typeof window !== "undefined" && typeof window.open === "function") {
    const printWin = window.open("", "_blank", "width=960,height=980");
    if (printWin && printWin.document) {
      printWin.document.open();
      printWin.document.write(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>${titleText}</title>
  <link rel="stylesheet" href="/frontend/styles/tokens.css" />
  <link rel="stylesheet" href="/frontend/shared/report-a4/report-a4.css" />
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    html, body { background: #ffffff !important; margin: 0; padding: 0; }
    .pdf-a4-sheet { border: none !important; box-shadow: none !important; margin: 0 auto; }
    @media print { .no-print { display: none !important; } }
  </style>
</head>
<body>
  <div class="pdf-a4-sheet">${sheetHtml}</div>
  <script>
    window.addEventListener("load", function () {
      var triggerPrint = function () {
        setTimeout(function () {
          window.focus();
          window.print();
        }, 180);
      };
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(triggerPrint, triggerPrint);
      } else {
        triggerPrint();
      }
    });
  </script>
</body>
</html>`);
      printWin.document.close();
      return true;
    }
  }

  return false;
}

function triggerFallbackModalPrint() {
  if (typeof document === "undefined" || typeof window === "undefined" || typeof window.print !== "function") {
    return;
  }
  document.body.classList.add("history-printing-modal");
  const cleanup = () => {
    document.body.classList.remove("history-printing-modal");
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  setTimeout(() => {
    window.print();
  }, 140);
}

async function handleDownloadPrintedReport(repId) {
  const state = store.getState();
  const rep = (state.printedReports || []).find((r) => r.id === repId);
  if (!rep) {
    showToast("Không tìm thấy hồ sơ báo cáo PDF đã lưu.", "warn");
    return;
  }
  const sheetHtml = buildPrintedReportSheetHtml(rep);
  showToast(`Đang tạo file PDF cho "${rep.projectName || rep.reportTitle || "báo cáo"}"...`, "info");
  try {
    const { blob, filename } = await exportSinglePdf({
      projectName: rep.projectName || "DU_AN",
      reportTitle: rep.reportTitle || rep.projectName || "Báo cáo Facebook Ads",
      startDate: rep.startDate || "",
      endDate: rep.endDate || "",
      sheetHtml
    });
    triggerBlobDownload(blob, filename);
    showToast(`Đã tải xuống ${filename}`, "ok");
  } catch (err) {
    showToast(err?.message || "Không tải được PDF trực tiếp; đang mở hộp thoại In.", "warn");
    if (err?.fallbackPrint) {
      const opened = printReportSheet(rep, sheetHtml);
      if (!opened) triggerFallbackModalPrint();
    }
  }
}

function handlePreviewPrintedReport(repId, autoPrint = false) {
  const state = store.getState();
  const rep = (state.printedReports || []).find((r) => r.id === repId);
  if (!rep) {
    showToast("Không tìm thấy hồ sơ báo cáo PDF đã lưu.", "warn");
    return;
  }

  const sheetHtml = buildPrintedReportSheetHtml(rep);

  if (autoPrint) {
    const openedPopup = printReportSheet(rep, sheetHtml);
    if (openedPopup) return;
  }

  const themeBadge = rep.pdfTheme === "classic" ? "Bản cũ" : "Seline mới";
  openHtmlPreviewModal({
    title: rep.reportTitle || rep.projectName || "Báo cáo PDF đã xuất",
    kicker: `XEM & IN LẠI PDF · ${rep.exportedAt || ""} · ${themeBadge}`,
    html: `<div class="pdf-a4-sheet">${sheetHtml}</div>`,
    actions: [
      {
        label: "Tải file PDF",
        className: "btn-primary btn-sm",
        onClick: async () => {
          await handleDownloadPrintedReport(rep.id);
        }
      },
      {
        label: "In lại PDF",
        className: "btn-ghost btn-sm",
        onClick: () => {
          const opened = printReportSheet(rep, sheetHtml);
          if (!opened) {
            triggerFallbackModalPrint();
          }
        }
      },
      {
        label: "Mở trong Xuất PDF",
        className: "btn-ghost btn-sm",
        onClick: ({ close }) => {
          close?.();
          handleOpenReportInStudio(rep.id);
        }
      }
    ]
  });

  if (autoPrint) {
    triggerFallbackModalPrint();
  }
}

function handleOpenReportInStudio(repId) {
  const state = store.getState();
  const rep = (state.printedReports || []).find((r) => r.id === repId);
  const projects = state.projects || [];

  if (rep?.projectId && projects.some((p) => p.id === rep.projectId)) {
    store.setCurrentProjectId(rep.projectId);
    routeCtx?.navigate?.(`/reports?projectId=${encodeURIComponent(rep.projectId)}`);
    return;
  }

  if (projects.length > 0) {
    const fallbackId = store.getCurrentProject()?.id || projects[0].id;
    store.setCurrentProjectId(fallbackId);
    if (rep?.projectName) {
      showToast(`Dự án gốc "${rep.projectName}" không còn tồn tại; đã mở Studio với dự án hiện tại.`, "warn");
    }
    routeCtx?.navigate?.(`/reports?projectId=${encodeURIComponent(fallbackId)}`);
    return;
  }

  routeCtx?.navigate?.("/reports");
}

async function handleRestoreSnapshot(snapId) {
  const state = store.getState();
  const snap = (state.scanSnapshots || []).find((s) => s.id === snapId);
  if (!snap) {
    showToast("Không tìm thấy bản chụp dữ liệu cần khôi phục.", "warn");
    return;
  }

  const targetProj = (state.projects || []).find((p) => p.id === snap.projectId);
  if (!targetProj) {
    showToast(
      `Không tìm thấy dự án "${snap.projectName || snap.projectId || ""}" để khôi phục bản chụp.`,
      "warn"
    );
    return;
  }

  const clonedAdGroups = JSON.parse(JSON.stringify(Array.isArray(snap.adGroups) ? snap.adGroups : []));
  const now = new Date();
  const timeStr = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;

  store.setState((prev) => ({
    ...prev,
    projects: prev.projects.map((p) =>
      p.id === targetProj.id
        ? {
            ...p,
            dateRange: snap.dateRange || p.dateRange,
            startDate: snap.startDate || p.startDate,
            endDate: snap.endDate || p.endDate,
            datePreset: snap.datePreset || p.datePreset,
            lastUpdated: `Khôi phục từ bản chụp ${snap.scannedAt || ""}`.trim(),
            adGroups: clonedAdGroups
          }
        : p
    ),
    syncLogs: [
      {
        time: timeStr,
        type: "manual",
        message: `[Khôi phục bản chụp] Dự án [${targetProj.name}] đã nạp lại ${clonedAdGroups.length} dòng QC từ bản chụp lúc ${snap.scannedAt || "—"} (${snap.dateRange || ""}).`
      },
      ...(prev.syncLogs || [])
    ]
  }));

  store.setCurrentProjectId(targetProj.id);
  const saved = await store.persist(true);
  if (!saved) {
    showToast(
      `Đã khôi phục dữ liệu cho "${targetProj.name}" trên giao diện nhưng chưa đồng bộ được xuống SQLite.`,
      "warn"
    );
    return;
  }

  showToast(
    `Đã khôi phục ${clonedAdGroups.length} dòng dữ liệu từ bản chụp lúc ${snap.scannedAt || "—"} cho "${targetProj.name}".`,
    "ok"
  );
}

async function handleRefreshDbStats(silent = false) {
  if (isRefreshingStats) return;
  isRefreshingStats = true;
  if (!silent) render();

  try {
    const stats = await fetchDbStats();
    if (!mountedEl) return;
    if (stats) {
      store.setState((prev) => ({ ...prev, dbStats: stats }));
      if (!silent) {
        showToast(`Đã làm mới thông tin lưu trữ SQLite (${stats.sizeKB ?? 0} KB).`, "ok");
      }
    }
  } catch (err) {
    if (!silent && mountedEl) {
      showToast(`Không thể kết nối tới SQLite Engine: ${err?.message || "Lỗi mạng"}.`, "err");
    }
  } finally {
    isRefreshingStats = false;
    if (mountedEl) render();
  }
}

async function handleResetAllData() {
  if (isResetting) return;
  const confirmed =
    typeof window !== "undefined" && typeof window.confirm === "function"
      ? window.confirm(
          "Bạn có chắc chắn muốn đặt lại toàn bộ dữ liệu (tài khoản Ads, dự án, bản chụp và báo cáo PDF đã lưu)? Hành động này không thể hoàn tác."
        )
      : false;

  if (!confirmed) return;

  isResetting = true;
  render();

  try {
    if (typeof localStorage !== "undefined") {
      for (const key of LEGACY_STORAGE_KEYS) {
        localStorage.removeItem(key);
      }
    }

    const cleanState = await resetAppState();
    const freshStats = await fetchDbStats().catch(() => null);
    if (!mountedEl) return;

    store.setState({
      ...EMPTY_CLEAN_STATE,
      ...(cleanState || {}),
      dbStats: freshStats || undefined
    });
    activeTab = "reports";
    showToast("Đã đặt lại toàn bộ dữ liệu về trạng thái trống.", "ok");
  } catch (err) {
    if (mountedEl) {
      showToast(`Không thể đặt lại dữ liệu SQLite: ${err?.message || "Lỗi hệ thống"}.`, "err");
    }
  } finally {
    isResetting = false;
    if (mountedEl) render();
  }
}

function navigateToReports() {
  const curProj = store.getCurrentProject();
  if (curProj?.id) {
    routeCtx?.navigate?.(`/reports?projectId=${encodeURIComponent(curProj.id)}`);
  } else {
    routeCtx?.navigate?.("/reports");
  }
}

export default {
  id: "history",
  cssUrl: "/frontend/modules/history/style.css",

  mount(outletEl, ctx) {
    mountedEl = outletEl;
    routeCtx = ctx;

    const reqTab = ctx?.query?.tab;
    if (reqTab && HISTORY_TABS.some((t) => t.id === reqTab)) {
      activeTab = reqTab;
    }

    render();
    unsubscribe = store.subscribe(() => render());

    if (!store.getState().dbStats) {
      handleRefreshDbStats(true);
    }

    clickHandler = (e) => {
      const tabBtn = e.target.closest("[data-history-tab]");
      if (tabBtn) {
        const nextTab = tabBtn.getAttribute("data-history-tab");
        if (nextTab && HISTORY_TABS.some((t) => t.id === nextTab) && nextTab !== activeTab) {
          activeTab = nextTab;
          render();
        }
        return;
      }

      const actionBtn = e.target.closest("[data-history-action]");
      if (!actionBtn) return;

      const action = actionBtn.getAttribute("data-history-action");
      const repId = actionBtn.getAttribute("data-report-id") || "";
      const snapId = actionBtn.getAttribute("data-snapshot-id") || "";

      switch (action) {
        case "preview-report":
          handlePreviewPrintedReport(repId, false);
          break;
        case "download-report":
          handleDownloadPrintedReport(repId);
          break;
        case "print-report":
          handlePreviewPrintedReport(repId, true);
          break;
        case "open-in-reports":
          handleOpenReportInStudio(repId);
          break;
        case "restore-snapshot":
          handleRestoreSnapshot(snapId);
          break;
        case "refresh-stats":
          handleRefreshDbStats(false);
          break;
        case "reset-data":
          handleResetAllData();
          break;
        case "go-reports":
          navigateToReports();
          break;
        case "go-dashboard":
          routeCtx?.navigate?.("/dashboard");
          break;
        default:
          break;
      }
    };

    inputHandler = (e) => {
      const searchInput = e.target.closest("#history-search-input");
      if (!searchInput || !mountedEl) return;
      searchQuery = searchInput.value || "";
      const panelEl = mountedEl.querySelector("#history-tab-panel");
      if (panelEl) {
        const state = store.getState();
        panelEl.innerHTML = renderHistoryTabContent({
          activeTab,
          printedReports: state.printedReports || [],
          scanSnapshots: state.scanSnapshots || [],
          syncLogs: state.syncLogs || [],
          searchQuery
        });
      }
    };

    outletEl.addEventListener("click", clickHandler);
    outletEl.addEventListener("input", inputHandler);
  },

  unmount() {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (mountedEl && clickHandler) {
      mountedEl.removeEventListener("click", clickHandler);
    }
    if (mountedEl && inputHandler) {
      mountedEl.removeEventListener("input", inputHandler);
    }
    mountedEl = null;
    routeCtx = null;
    clickHandler = null;
    inputHandler = null;
    searchQuery = "";
    isRefreshingStats = false;
    isResetting = false;
  }
};
