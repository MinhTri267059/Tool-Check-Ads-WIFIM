/**
 * Route Module: /reports — Report Studio (Single A4 PDF Editor, 3-Tier Picker, Admin Eval, Dual PDF Themes & Charts).
 */

import { exportSinglePdf, triggerBlobDownload } from "../../core/api.js";
import {
  formatDateTimeRangeLabel,
  getLocalIsoDate
} from "../../core/format.js";
import {
  openAddProjectModal,
  openHtmlPreviewModal,
  openReportPickerModal,
  showToast
} from "../../core/modals.js";
import { store } from "../../core/store.js";
import {
  generateAutoEvaluation,
  getAdItemCampaignKey,
  getAdItemAdSetKey,
  isActiveCampaignRow
} from "../../shared/adgroups.js";
import { prepareReportRowsAndDaily } from "../../shared/report-a4/index.js";
import {
  applyIndeterminateCheckboxes,
  buildPdfOptionsFromUiState,
  getLocalTimeHM,
  getSavedPdfTheme,
  renderApprovalSummaryHtml,
  renderPdfPreviewHtml,
  renderPickerChecklistSection,
  renderReportStudioView,
  savePdfThemePreference
} from "./view.js";

let mountedEl = null;
let routeCtx = null;
let unsubscribe = null;
let clickHandler = null;
let changeHandler = null;
let inputHandler = null;
let debounceTimer = null;
let searchTimer = null;
let isInternalUpdate = false;

const uiState = {
  pickerMode: "tree",
  searchQuery: "",
  expandedCampSet: new Set(),
  expandedAdSetSet: new Set(),
  pdfTheme: getSavedPdfTheme(),
  showCharts: true,
  reportRowLevel: "adset",
  onlyActiveAds: true,
  showExtendedCols: false,
  showPage2: true,
  showPage3: true
};

function normKeyPart(val) {
  return String(val || "").trim().toLowerCase();
}

function getActiveProject() {
  return store.getCurrentProject();
}

function mutateStoreInternally(updater) {
  isInternalUpdate = true;
  try {
    return store.setState(updater);
  } finally {
    isInternalUpdate = false;
  }
}

function updateActiveProject(updaterFn) {
  const active = getActiveProject();
  if (!active) return null;
  let updated = null;
  mutateStoreInternally((prev) => ({
    ...prev,
    projects: (prev.projects || []).map((p) => {
      if (p.id !== active.id) return p;
      updated = typeof updaterFn === "function" ? updaterFn(p) : { ...p, ...updaterFn };
      return updated;
    })
  }));
  return updated;
}

function refreshPickerDomOnly() {
  if (!mountedEl) return;
  const project = getActiveProject();
  if (!project) return;
  const listEl = mountedEl.querySelector("#report-campaigns-checklist");
  const badgeEl = mountedEl.querySelector("#report-camp-selected-badge");
  const picker = renderPickerChecklistSection(project, uiState);

  if (badgeEl) {
    badgeEl.textContent = `${picker.selectedCount} in PDF / ${picker.totalCount} tổng`;
  }
  if (listEl) {
    listEl.innerHTML = picker.checklistHtml;
    applyIndeterminateCheckboxes(listEl);
  }
}

function refreshPreviewDomOnly() {
  if (!mountedEl) return;
  const project = getActiveProject();
  if (!project) return;
  const state = store.getState();
  const accounts = state.accounts || [];
  const linkedAcc = accounts.find((a) => a.id === project.accountId) || null;

  const sheetEl = mountedEl.querySelector("#pdf-printable-area");
  if (sheetEl) {
    sheetEl.innerHTML = renderPdfPreviewHtml(project, accounts, uiState);
  }

  const accIndicator = mountedEl.querySelector("#preview-account-indicator");
  if (accIndicator) {
    accIndicator.textContent = linkedAcc
      ? `Tài khoản Ads: ${linkedAcc.name} (${linkedAcc.id})`
      : "Chưa nối tài khoản";
  }

  const themeBadge = mountedEl.querySelector("#preview-theme-badge");
  if (themeBadge) {
    themeBadge.textContent =
      uiState.pdfTheme === "classic"
        ? "Bản cũ — Xanh lá truyền thống"
        : "Bản mới — Seline Hiện đại";
  }

  const chartsBadge = mountedEl.querySelector("#preview-charts-badge");
  if (chartsBadge) {
    chartsBadge.textContent = uiState.showCharts ? "Kèm biểu đồ phân tích" : "Không kèm biểu đồ";
    chartsBadge.classList.toggle("ok", uiState.showCharts);
  }
}

function syncPdfThemeControlsDom() {
  if (!mountedEl) return;
  const sel = mountedEl.querySelector("#select-pdf-theme");
  if (sel && sel.value !== uiState.pdfTheme) {
    sel.value = uiState.pdfTheme;
  }
  mountedEl.querySelectorAll('[data-rs-action="set-pdf-theme"]').forEach((btn) => {
    const t = btn.getAttribute("data-pdf-theme");
    btn.classList.toggle("active", t === uiState.pdfTheme);
  });
}

function fullRender() {
  if (!mountedEl) return;
  const state = store.getState();
  const project = getActiveProject();
  if (project && (project.pdfTheme === "classic" || project.pdfTheme === "modern")) {
    uiState.pdfTheme = project.pdfTheme;
  }
  mountedEl.innerHTML = renderReportStudioView({
    project,
    projects: state.projects || [],
    accounts: state.accounts || [],
    uiState
  });
  const listEl = mountedEl.querySelector("#report-campaigns-checklist");
  if (listEl) applyIndeterminateCheckboxes(listEl);
}

function readEditorValuesFromDom(project) {
  if (!mountedEl || !project) return {};
  const val = (sel, fallback) => {
    const el = mountedEl.querySelector(sel);
    return el ? el.value : fallback;
  };
  return {
    reportTitle: val("#edit-report-title", project.reportTitle || ""),
    startDate: val("#edit-start-date", project.startDate || getLocalIsoDate()),
    startTime: val("#edit-start-time", project.startTime || "00:00"),
    endDate: val("#edit-end-date", project.endDate || getLocalIsoDate()),
    endTime: val("#edit-end-time", project.endTime || "23:59"),
    reportDate: val("#edit-report-gen-date", project.reportDate || getLocalIsoDate()),
    reportTime: val("#edit-report-gen-time", project.reportTime || getLocalTimeHM()),
    dateRange: val("#edit-report-dates", project.dateRange || ""),
    accountId: val("#edit-linked-account", project.accountId || ""),
    vatNote: val("#edit-vat-note", project.vatNote || "Chi phí quảng cáo chưa gồm VAT 10%."),
    evaluation: {
      ketQua: val("#edit-eval-ketqua", project.evaluation?.ketQua || ""),
      danhGia: val("#edit-eval-danhgia", project.evaluation?.danhGia || ""),
      toiUu: val("#edit-eval-toiuu", project.evaluation?.toiUu || "")
    }
  };
}

function flushEditorInputsToStore({ draftStatus = "Đang sửa nháp", lastUpdated } = {}) {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  const project = getActiveProject();
  if (!project) return null;

  const patch = readEditorValuesFromDom(project);
  const updated = updateActiveProject((p) => ({
    ...p,
    ...patch,
    pdfTheme: uiState.pdfTheme,
    DraftStatus: draftStatus,
    ...(lastUpdated ? { lastUpdated } : {})
  }));

  const pill = mountedEl?.querySelector("#draft-status-pill");
  if (pill) pill.textContent = draftStatus;

  refreshPreviewDomOnly();
  return updated;
}

function scheduleEditorSyncAndPersist() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    flushEditorInputsToStore({ draftStatus: "Đang sửa nháp" });
    store.persist();
  }, 260);
}

function handlePeriodDateTimeChange() {
  const project = getActiveProject();
  if (!project || !mountedEl) return;

  const sDate = mountedEl.querySelector("#edit-start-date")?.value || project.startDate || getLocalIsoDate();
  const sTime = mountedEl.querySelector("#edit-start-time")?.value || "00:00";
  const eDate = mountedEl.querySelector("#edit-end-date")?.value || project.endDate || getLocalIsoDate();
  const eTime = mountedEl.querySelector("#edit-end-time")?.value || "23:59";
  const formatted = formatDateTimeRangeLabel(sDate, sTime, eDate, eTime);

  const datesInput = mountedEl.querySelector("#edit-report-dates");
  if (datesInput) datesInput.value = formatted;

  updateActiveProject((p) => ({
    ...p,
    datePreset: "custom",
    startDate: sDate,
    startTime: sTime,
    endDate: eDate,
    endTime: eTime,
    dateRange: formatted,
    DraftStatus: "Đang sửa nháp"
  }));

  const pill = mountedEl.querySelector("#draft-status-pill");
  if (pill) pill.textContent = "Đang sửa nháp";

  refreshPreviewDomOnly();
  store.persist();
}

function handleSetNowReportTime() {
  if (!mountedEl) return;
  const gDate = getLocalIsoDate();
  const gTime = getLocalTimeHM();
  const genDateInput = mountedEl.querySelector("#edit-report-gen-date");
  const genTimeInput = mountedEl.querySelector("#edit-report-gen-time");
  if (genDateInput) genDateInput.value = gDate;
  if (genTimeInput) genTimeInput.value = gTime;
  flushEditorInputsToStore({ draftStatus: "Đang sửa nháp" });
  store.persist();
}

function applyToggleToMatchingItems(predicateFn, checked) {
  const project = getActiveProject();
  if (!project) return;
  let turnedOnPaused = false;

  updateActiveProject((p) => ({
    ...p,
    adGroups: (p.adGroups || []).map((g) => {
      if (!predicateFn(g)) return g;
      if (checked && !isActiveCampaignRow(g)) turnedOnPaused = true;
      return { ...g, includeInReport: checked };
    })
  }));

  if (turnedOnPaused && uiState.onlyActiveAds) {
    uiState.onlyActiveAds = false;
    const activeCb = mountedEl?.querySelector("#toggle-pdf-active-only");
    if (activeCb) activeCb.checked = false;
    showToast('Đã bỏ lọc "Chỉ QC đang hoạt động" để hiển thị các mục bạn vừa chọn trên PDF.', "info");
  }

  store.persist();
  refreshPickerDomOnly();
  refreshPreviewDomOnly();
}

function handlePickerPreset(preset) {
  const project = getActiveProject();
  if (!project) return;
  const q = normKeyPart(uiState.searchQuery);
  const matchesSearch = (g) => {
    if (!q) return true;
    const hay = `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase();
    return hay.includes(q);
  };

  updateActiveProject((p) => ({
    ...p,
    adGroups: (p.adGroups || []).map((g) => {
      if (preset === "active") {
        return { ...g, includeInReport: isActiveCampaignRow(g) };
      }
      if (preset === "spend") {
        return { ...g, includeInReport: (Number(g.spend) || 0) > 0 };
      }
      if (preset === "all_visible") {
        return matchesSearch(g) ? { ...g, includeInReport: true } : g;
      }
      if (preset === "none_visible") {
        return matchesSearch(g) ? { ...g, includeInReport: false } : g;
      }
      return g;
    })
  }));

  const updatedProj = getActiveProject();
  const activeCb = mountedEl?.querySelector("#toggle-pdf-active-only");
  if (preset === "active") {
    uiState.onlyActiveAds = true;
    if (activeCb) activeCb.checked = true;
  } else if (preset === "spend") {
    const hasPausedSpend = (updatedProj?.adGroups || []).some(
      (g) => (Number(g.spend) || 0) > 0 && !isActiveCampaignRow(g)
    );
    if (hasPausedSpend) {
      uiState.onlyActiveAds = false;
      if (activeCb) activeCb.checked = false;
    }
  } else if (preset === "all_visible" && q) {
    const hasPausedMatch = (updatedProj?.adGroups || []).some(
      (g) => matchesSearch(g) && !isActiveCampaignRow(g)
    );
    if (hasPausedMatch) {
      uiState.onlyActiveAds = false;
      if (activeCb) activeCb.checked = false;
    }
  }

  store.persist();
  refreshPickerDomOnly();
  refreshPreviewDomOnly();
}

function handleAutoGenerateEvaluation() {
  const project = flushEditorInputsToStore({ draftStatus: "Đang sửa nháp" });
  if (!project) {
    showToast("Chưa có dự án để tổng hợp nhận xét.", "warn");
    return;
  }

  const opts = buildPdfOptionsFromUiState(uiState);
  const prep = prepareReportRowsAndDaily(project, opts);
  const evalObj = generateAutoEvaluation(project.name, prep.rows, prep.totals);

  updateActiveProject((p) => ({
    ...p,
    evaluation: evalObj,
    DraftStatus: "Đang sửa nháp"
  }));

  if (mountedEl) {
    const kq = mountedEl.querySelector("#edit-eval-ketqua");
    const dg = mountedEl.querySelector("#edit-eval-danhgia");
    const tu = mountedEl.querySelector("#edit-eval-toiuu");
    if (kq) kq.value = evalObj.ketQua;
    if (dg) dg.value = evalObj.danhGia;
    if (tu) tu.value = evalObj.toiUu;
  }

  refreshPreviewDomOnly();
  store.persist();
  showToast("Đã tự động tổng hợp nhận xét từ các nhóm / quảng cáo đang chọn.", "ok");
}

async function handleSaveDraft() {
  const project = getActiveProject();
  if (!project) {
    showToast("Vui lòng tạo dự án trước khi lưu bản nháp.", "warn");
    return;
  }
  const timeStr = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  flushEditorInputsToStore({
    draftStatus: "Đã lưu bản nháp",
    lastUpdated: timeStr
  });
  await store.persist(true);
  showToast("Đã lưu & cập nhật lại bản nháp báo cáo.", "ok");
}

async function downloadDirectPdfForProject(project, sheetHtml) {
  if (!project || !sheetHtml) return { ok: false };
  try {
    const { blob, filename } = await exportSinglePdf({
      projectName: project.name || "DU_AN",
      reportTitle: project.reportTitle || project.name || "Báo cáo Facebook Ads",
      startDate: project.startDate || "",
      endDate: project.endDate || "",
      sheetHtml
    });
    triggerBlobDownload(blob, filename);
    return { ok: true, filename };
  } catch (err) {
    return { ok: false, error: err?.message || "Lỗi tải PDF", fallbackPrint: Boolean(err?.fallbackPrint) };
  }
}

function handleOpenApproveExportModal() {
  const project = flushEditorInputsToStore({ draftStatus: "Đang sửa nháp" });
  if (!project) {
    showToast("Vui lòng tạo dự án trước khi duyệt xuất PDF.", "warn");
    openAddProjectModal();
    return;
  }

  const state = store.getState();
  const accounts = state.accounts || [];
  const summaryAndSheetHtml = renderApprovalSummaryHtml(project, accounts, uiState);

  openHtmlPreviewModal({
    kicker: "XÁC NHẬN DUYỆT & XUẤT PDF A4",
    title: `Duyệt báo cáo: ${project.name}`,
    html: summaryAndSheetHtml,
    actions: [
      {
        label: "In hộp thoại (Ctrl+P)",
        className: "btn-ghost btn-sm",
        onClick: async ({ close }) => {
          await confirmAndExportPdf(close, { mode: "print" });
        }
      },
      {
        label: "Xác nhận Duyệt & Tải PDF",
        className: "btn-primary btn-sm",
        onClick: async ({ close }) => {
          await confirmAndExportPdf(close, { mode: "download" });
        }
      }
    ]
  });
}

async function confirmAndExportPdf(closeModalFn, { mode = "download" } = {}) {
  const latestProj = getActiveProject();
  if (!latestProj) return;

  const opts = buildPdfOptionsFromUiState(uiState);
  const prep = prepareReportRowsAndDaily(latestProj, opts);
  const totals = prep.totals;
  const state = store.getState();
  const acc = (state.accounts || []).find((a) => a.id === latestProj.accountId) || null;
  const now = new Date();
  const exportedAt = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;

  const immutableRecord = {
    id: `rep_${Date.now()}`,
    exportedAt,
    projectId: latestProj.id,
    projectName: latestProj.name,
    reportTitle: latestProj.reportTitle,
    dateRange: latestProj.dateRange,
    startDate: latestProj.startDate || "",
    endDate: latestProj.endDate || "",
    reportDate: latestProj.reportDate || getLocalIsoDate(now),
    reportTime: latestProj.reportTime || getLocalTimeHM(now),
    vatNote: latestProj.vatNote,
    accountId: latestProj.accountId,
    accountName: acc ? acc.name : latestProj.accountId,
    pdfTheme: opts.pdfTheme,
    showCharts: opts.showCharts,
    reportRowLevel: opts.reportRowLevel,
    onlyActiveAds: opts.onlyActiveAds,
    showExtendedCols: opts.showExtendedCols,
    showPage2: opts.showPage2,
    showPage3: opts.showPage3,
    evaluation: JSON.parse(JSON.stringify(latestProj.evaluation || {})),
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
    adGroups: JSON.parse(JSON.stringify(latestProj.adGroups || [])),
    dailyMetrics: JSON.parse(JSON.stringify(latestProj.dailyMetrics || []))
  };

  mutateStoreInternally((prev) => ({
    ...prev,
    projects: (prev.projects || []).map((p) =>
      p.id === latestProj.id
        ? { ...p, DraftStatus: "Đã duyệt & Xuất PDF", pdfTheme: opts.pdfTheme }
        : p
    ),
    printedReports: [immutableRecord, ...(prev.printedReports || [])],
    syncLogs: [
      {
        time: exportedAt,
        type: "manual",
        message: `[Xuất PDF] Dự án [${latestProj.name}] (${latestProj.dateRange}) · Giao diện ${opts.pdfTheme === "classic" ? "Bản cũ" : "Bản mới"}.`
      },
      ...(prev.syncLogs || [])
    ]
  }));

  const pill = mountedEl?.querySelector("#draft-status-pill");
  if (pill) pill.textContent = "Đã duyệt OK";

  const sheetHtml = renderPdfPreviewHtml(latestProj, state.accounts || [], uiState);
  if (typeof closeModalFn === "function") closeModalFn();
  await store.persist(true);

  if (mode === "download") {
    showToast(`Đang tạo file PDF cho "${latestProj.name}"...`, "info");
    const dlRes = await downloadDirectPdfForProject(latestProj, sheetHtml);
    if (dlRes.ok) {
      showToast(`Đã duyệt lưu Lịch sử & tải thẳng file ${dlRes.filename}`, "ok");
      return;
    }
    showToast(dlRes.error || "Chuyển sang hộp thoại In để lưu PDF.", "warn");
  } else {
    showToast(`Đã duyệt lưu hồ sơ báo cáo "${latestProj.name}" vào Lịch sử.`, "ok");
  }

  setTimeout(() => {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
  }, 180);
}

async function handleDownloadPdfOnly() {
  const project = flushEditorInputsToStore({ draftStatus: getActiveProject()?.DraftStatus || "Đang sửa nháp" });
  if (!project) return;
  const accounts = store.getState().accounts || [];
  const sheetHtml = renderPdfPreviewHtml(project, accounts, uiState);
  showToast(`Đang tạo file PDF cho "${project.name}"...`, "info");
  const dlRes = await downloadDirectPdfForProject(project, sheetHtml);
  if (dlRes.ok) {
    showToast(`Đã tải xuống ${dlRes.filename}`, "ok");
    return;
  }
  showToast(dlRes.error || "Không tạo được PDF trực tiếp; mở hộp thoại In (Ctrl+P).", "warn");
  if (dlRes.fallbackPrint && typeof window !== "undefined" && typeof window.print === "function") {
    window.print();
  }
}

function setPdfTheme(nextTheme) {
  const normalized = savePdfThemePreference(nextTheme);
  uiState.pdfTheme = normalized;
  updateActiveProject((p) => ({ ...p, pdfTheme: normalized }));
  syncPdfThemeControlsDom();
  refreshPreviewDomOnly();
  store.persist();
}

function wireEvents(outletEl) {
  clickHandler = (e) => {
    const pickerExpandBtn = e.target.closest("[data-picker-action]");
    if (pickerExpandBtn) {
      const action = pickerExpandBtn.getAttribute("data-picker-action");
      const key = pickerExpandBtn.getAttribute("data-picker-key") || "";
      if (action === "expand-camp") {
        if (uiState.expandedCampSet.has(key)) uiState.expandedCampSet.delete(key);
        else uiState.expandedCampSet.add(key);
        refreshPickerDomOnly();
        return;
      }
      if (action === "expand-adset") {
        if (uiState.expandedAdSetSet.has(key)) uiState.expandedAdSetSet.delete(key);
        else uiState.expandedAdSetSet.add(key);
        refreshPickerDomOnly();
        return;
      }
    }

    const actionEl = e.target.closest("[data-rs-action]");
    if (!actionEl) return;
    const action = actionEl.getAttribute("data-rs-action");

    switch (action) {
      case "open-add-project":
        openAddProjectModal();
        break;
      case "open-report-picker":
        openReportPickerModal(getActiveProject()?.id || "");
        break;
      case "save-draft":
        handleSaveDraft();
        break;
      case "approve-export":
        handleOpenApproveExportModal();
        break;
      case "download-pdf":
        handleDownloadPdfOnly();
        break;
      case "quick-print":
        if (typeof window !== "undefined" && typeof window.print === "function") {
          window.print();
        }
        break;
      case "set-now":
        handleSetNowReportTime();
        break;
      case "set-picker-mode": {
        const mode = actionEl.getAttribute("data-picker-mode") === "direct_ad" ? "direct_ad" : "tree";
        uiState.pickerMode = mode;
        mountedEl?.querySelector("#report-mode-btn-tree")?.classList.toggle("active", mode === "tree");
        mountedEl?.querySelector("#report-mode-btn-direct_ad")?.classList.toggle("active", mode === "direct_ad");
        refreshPickerDomOnly();
        break;
      }
      case "picker-preset":
        handlePickerPreset(actionEl.getAttribute("data-preset") || "");
        break;
      case "auto-eval":
        handleAutoGenerateEvaluation();
        break;
      case "set-pdf-theme":
        setPdfTheme(actionEl.getAttribute("data-pdf-theme"));
        break;
      default:
        break;
    }
  };

  changeHandler = (e) => {
    const target = e.target;
    if (!target) return;

    const pickerAction = target.getAttribute("data-picker-action");
    if (pickerAction) {
      const key = target.getAttribute("data-picker-key") || "";
      const checked = Boolean(target.checked);
      const q = normKeyPart(uiState.searchQuery);
      const matchesSearch = (g) => {
        if (!q) return true;
        return `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase().includes(q);
      };

      if (pickerAction === "toggle-item") {
        applyToggleToMatchingItems((g) => String(g.id) === key, checked);
        return;
      }
      if (pickerAction === "toggle-camp") {
        applyToggleToMatchingItems(
          (g) => getAdItemCampaignKey(g) === key && matchesSearch(g),
          checked
        );
        return;
      }
      if (pickerAction === "toggle-adset") {
        applyToggleToMatchingItems(
          (g) => getAdItemAdSetKey(g) === key && matchesSearch(g),
          checked
        );
        return;
      }
    }

    switch (target.id) {
      case "edit-report-project-select": {
        const nextId = target.value;
        if (nextId) {
          uiState.expandedCampSet.clear();
          uiState.expandedAdSetSet.clear();
          mutateStoreInternally(() => store.getState());
          isInternalUpdate = true;
          try {
            store.setCurrentProjectId(nextId);
          } finally {
            isInternalUpdate = false;
          }
          fullRender();
        }
        break;
      }
      case "edit-start-date":
      case "edit-start-time":
      case "edit-end-date":
      case "edit-end-time":
        handlePeriodDateTimeChange();
        break;
      case "edit-report-gen-date":
      case "edit-report-gen-time":
      case "edit-linked-account":
        flushEditorInputsToStore({ draftStatus: "Đang sửa nháp" });
        store.persist();
        break;
      case "select-pdf-theme":
        setPdfTheme(target.value);
        break;
      case "toggle-pdf-show-charts":
        uiState.showCharts = Boolean(target.checked);
        refreshPreviewDomOnly();
        break;
      case "toggle-pdf-row-level":
        uiState.reportRowLevel = target.value === "ad" ? "ad" : "adset";
        fullRender();
        break;
      case "toggle-pdf-active-only":
        uiState.onlyActiveAds = Boolean(target.checked);
        refreshPickerDomOnly();
        refreshPreviewDomOnly();
        break;
      case "toggle-pdf-extended-cols":
        uiState.showExtendedCols = Boolean(target.checked);
        refreshPreviewDomOnly();
        break;
      case "toggle-page2-meta":
        uiState.showPage2 = Boolean(target.checked);
        refreshPreviewDomOnly();
        break;
      case "toggle-page3-daily":
        uiState.showPage3 = Boolean(target.checked);
        refreshPreviewDomOnly();
        break;
      default:
        break;
    }
  };

  inputHandler = (e) => {
    const target = e.target;
    if (!target) return;

    if (target.id === "report-camp-search") {
      if (searchTimer) clearTimeout(searchTimer);
      const nextQuery = target.value;
      searchTimer = setTimeout(() => {
        searchTimer = null;
        uiState.searchQuery = nextQuery;
        refreshPickerDomOnly();
      }, 120);
      return;
    }

    if (
      target.id === "edit-report-title" ||
      target.id === "edit-report-dates" ||
      target.id === "edit-vat-note" ||
      target.id === "edit-eval-ketqua" ||
      target.id === "edit-eval-danhgia" ||
      target.id === "edit-eval-toiuu"
    ) {
      scheduleEditorSyncAndPersist();
    }
  };

  outletEl.addEventListener("click", clickHandler);
  outletEl.addEventListener("change", changeHandler);
  outletEl.addEventListener("input", inputHandler);
}

export default {
  id: "report-studio",
  cssUrl: "/frontend/modules/report-studio/style.css",

  mount(outletEl, ctx = {}) {
    mountedEl = outletEl;
    routeCtx = ctx;

    const queryProjId = ctx?.query?.projectId;
    if (queryProjId && store.getProjectById(queryProjId)) {
      isInternalUpdate = true;
      try {
        store.setCurrentProjectId(queryProjId);
      } finally {
        isInternalUpdate = false;
      }
    }

    fullRender();
    wireEvents(outletEl);

    unsubscribe = store.subscribe(() => {
      if (isInternalUpdate) return;
      fullRender();
    });
  },

  unmount() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (searchTimer) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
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
  }
};
