/**
 * Route Module: /batch — Batch Reports 4-stage workflow (Draft -> Pending Approval -> Approved -> ZIP).
 */

import { exportBatchZip } from "../../core/api.js";
import {
  formatIsoToVNDate,
  getLocalIsoDate
} from "../../core/format.js";
import {
  openCreateBatchModal,
  openHtmlPreviewModal,
  showToast
} from "../../core/modals.js";
import { store } from "../../core/store.js";
import {
  generateAutoEvaluation,
  getAdItemCampaignKey,
  getAdItemAdSetKey,
  getReportSelectedAdGroups,
  isActiveCampaignRow
} from "../../shared/adgroups.js";
import {
  buildReportA4SheetHtml,
  prepareReportRowsAndDaily
} from "../../shared/report-a4/index.js";
import {
  buildBatchZipPayload,
  computeBatchStatusFromItems,
  DEFAULT_BATCH_EXPORT_OPTIONS,
  normalizeBatchExportOptions,
  renderBatchPickerChecklistHtml,
  renderBatchReportsView
} from "./view.js";

let mountedEl = null;
let routeCtx = null;
let unsubscribe = null;
let clickHandler = null;
let changeHandler = null;
let inputHandler = null;
let persistDebounceTimer = null;
let skipNextStoreRender = false;
let isExporting = false;

const uiState = {
  activeBatchId: "",
  itemFilter: "all",
  exportOptions: { ...DEFAULT_BATCH_EXPORT_OPTIONS },
  expandedCampPanels: new Set(),
  expandedApprovedItems: new Set(),
  pickerModeMap: new Map(),
  campSearchMap: new Map(),
  expandedCampGroupsMap: new Map(),
  expandedAdSetGroupsMap: new Map()
};

function applyIndeterminateCheckboxes(containerEl) {
  if (!containerEl || typeof containerEl.querySelectorAll !== "function") return;
  containerEl
    .querySelectorAll('input[type="checkbox"][data-indeterminate="1"]')
    .forEach((cb) => {
      cb.indeterminate = true;
    });
}

function getActiveBatch(state = store.getState()) {
  const batches = state.batchReports || [];
  if (batches.length === 0) return null;
  return batches.find((b) => b.id === uiState.activeBatchId) || batches[0];
}

function scheduleDebouncedPersist() {
  if (persistDebounceTimer) {
    clearTimeout(persistDebounceTimer);
  }
  persistDebounceTimer = setTimeout(() => {
    persistDebounceTimer = null;
    store.persist();
  }, 300);
}

function flushPendingPersist() {
  if (persistDebounceTimer) {
    clearTimeout(persistDebounceTimer);
    persistDebounceTimer = null;
    store.persist(true);
  }
}

function setStateSilently(updater) {
  skipNextStoreRender = true;
  try {
    store.setState(updater);
  } finally {
    skipNextStoreRender = false;
  }
}

function updateActiveBatchInStore(batchId, transformBatchFn, { silent = false } = {}) {
  const apply = (prev) => {
    const batches = prev.batchReports || [];
    const nextBatches = batches.map((b) => (b.id === batchId ? transformBatchFn(b) : b));
    return { ...prev, batchReports: nextBatches };
  };
  if (silent) {
    setStateSilently(apply);
  } else {
    store.setState(apply);
  }
}

function updateBatchItemInStore(batchId, itemId, transformItemFn, { recomputeStatus = false, silent = false } = {}) {
  updateActiveBatchInStore(
    batchId,
    (batch) => {
      const nextItems = (batch.items || []).map((it) =>
        it.itemId === itemId ? transformItemFn(it) : it
      );
      const updated = { ...batch, items: nextItems };
      if (recomputeStatus) {
        const st = computeBatchStatusFromItems(updated);
        updated.status = st.status;
        updated.exportedAt = st.exportedAt;
      }
      return updated;
    },
    { silent }
  );
}

function render() {
  if (!mountedEl) return;
  const state = store.getState();
  const batches = state.batchReports || [];
  const activeBatch = getActiveBatch(state);
  if (activeBatch) {
    uiState.activeBatchId = activeBatch.id;
  } else {
    uiState.activeBatchId = "";
  }

  mountedEl.innerHTML = renderBatchReportsView({
    batches,
    activeBatchId: uiState.activeBatchId,
    itemFilter: uiState.itemFilter,
    exportOptions: uiState.exportOptions,
    uiState,
    isExporting
  });
  applyIndeterminateCheckboxes(mountedEl);
}

function selectBatchJob(batchId) {
  uiState.activeBatchId = batchId;
  uiState.itemFilter = "all";
  uiState.expandedApprovedItems.clear();
  if (typeof window !== "undefined" && window.history && window.location.pathname === "/batch") {
    const url = batchId ? `/batch?batchId=${encodeURIComponent(batchId)}` : "/batch";
    window.history.replaceState({}, "", url);
  }
  render();
}

function setBatchItemStatus(itemId, newStatus) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;

  const now = new Date();
  const approvedAt =
    newStatus === "approved"
      ? `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 5)}`
      : "";

  updateBatchItemInStore(
    batch.id,
    itemId,
    (it) => ({ ...it, status: newStatus, approvedAt }),
    { recomputeStatus: true }
  );
  store.persist();

  const labelMap = {
    draft: "Nháp",
    pending_approval: "Chờ duyệt (Admin nhận xét)",
    approved: "Đã duyệt OK"
  };
  showToast(`Dự án [${item.projectName}] đã chuyển sang ${labelMap[newStatus] || newStatus}.`, "ok");
}

function moveAllBatchItemsToPending() {
  const batch = getActiveBatch();
  if (!batch) return;
  let changed = 0;

  updateActiveBatchInStore(batch.id, (b) => {
    const nextItems = (b.items || []).map((it) => {
      if (it.status === "draft") {
        changed += 1;
        return { ...it, status: "pending_approval" };
      }
      return it;
    });
    const updated = { ...b, items: nextItems };
    const st = computeBatchStatusFromItems(updated);
    return { ...updated, status: st.status, exportedAt: st.exportedAt };
  });

  store.persist();
  showToast(
    changed > 0
      ? `Đã chuyển ${changed} dự án từ Nháp sang trạng thái Chờ duyệt để Admin nhập nhận xét.`
      : "Tất cả dự án đã ở trạng thái Chờ duyệt hoặc Đã duyệt OK.",
    changed > 0 ? "ok" : "info"
  );
}

function autoGenerateSingleBatchItemEval(itemId) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;

  const opts = normalizeBatchExportOptions(uiState.exportOptions);
  const prep = prepareReportRowsAndDaily(item, opts);
  const nextEval = generateAutoEvaluation(item.projectName, prep.rows, prep.totals);

  updateBatchItemInStore(batch.id, itemId, (it) => ({
    ...it,
    totals: { ...prep.totals },
    evaluation: nextEval
  }));
  store.persist();
  showToast(
    `Đã tự động gợi ý nhận xét cho dự án ${item.projectName} (${prep.rows.length} dòng đã chọn).`,
    "ok"
  );
}

function autoGenerateAllBatchEvaluations() {
  const batch = getActiveBatch();
  if (!batch) return;
  const opts = normalizeBatchExportOptions(uiState.exportOptions);

  updateActiveBatchInStore(batch.id, (b) => ({
    ...b,
    items: (b.items || []).map((it) => {
      const prep = prepareReportRowsAndDaily(it, opts);
      return {
        ...it,
        totals: { ...prep.totals },
        evaluation: generateAutoEvaluation(it.projectName, prep.rows, prep.totals)
      };
    })
  }));
  store.persist();
  showToast(`Đã tự động gợi ý nhận xét cho tất cả ${(batch.items || []).length} dự án.`, "ok");
}

function approveAllBatchItems() {
  const batch = getActiveBatch();
  if (!batch) return;
  const now = new Date();
  const approvedAt = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 5)}`;

  updateActiveBatchInStore(batch.id, (b) => {
    const nextItems = (b.items || []).map((it) => ({
      ...it,
      status: "approved",
      approvedAt
    }));
    const updated = { ...b, items: nextItems };
    const st = computeBatchStatusFromItems(updated);
    return { ...updated, status: st.status, exportedAt: st.exportedAt };
  });
  store.persist();
  showToast(
    `Đã duyệt OK toàn bộ ${(batch.items || []).length} dự án. Sẵn sàng bấm Xuất file ZIP.`,
    "ok"
  );
}

function deleteActiveBatch() {
  const batch = getActiveBatch();
  if (!batch) return;
  const remaining = (store.getState().batchReports || []).filter((b) => b.id !== batch.id);
  uiState.activeBatchId = remaining[0]?.id || "";
  uiState.itemFilter = "all";

  store.setState((prev) => ({
    ...prev,
    batchReports: (prev.batchReports || []).filter((b) => b.id !== batch.id)
  }));
  store.persist();
  showToast(`Đã xóa đợt báo cáo "${batch.name}".`, "ok");
}

function openBatchItemPreviewModal(itemId) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;

  const opts = normalizeBatchExportOptions(uiState.exportOptions);
  const sheetHtml = buildReportA4SheetHtml(item, opts);
  const themeLabel = opts.pdfTheme === "classic" ? "Bản cũ — Xanh lá" : "Bản mới — Seline";

  const actions =
    item.status === "approved"
      ? [
          {
            label: "Đã duyệt OK",
            className: "btn-ghost btn-sm",
            onClick: ({ close }) => close()
          }
        ]
      : [
          {
            label: "Duyệt OK dự án này",
            className: "btn-outline-cyan btn-sm",
            onClick: ({ close }) => {
              setBatchItemStatus(item.itemId, "approved");
              close();
            }
          }
        ];

  openHtmlPreviewModal({
    kicker: `XEM TRƯỚC A4 (${themeLabel.toUpperCase()})`,
    title: `${item.projectName} (${item.dateRange || ""})`,
    html: `<div class="pdf-preview-shell"><div class="pdf-a4-sheet">${sheetHtml}</div></div>`,
    actions
  });
}

function applyItemAdGroupsUpdate(itemId, updateGroupsFn) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;

  let turnedOnInactive = false;
  const nextAdGroups = (item.adGroups || []).map((g) => {
    const res = updateGroupsFn(g);
    if (res && res.includeInReport !== false && !isActiveCampaignRow(res)) {
      if (g.includeInReport === false) turnedOnInactive = true;
    }
    return res;
  });

  if (turnedOnInactive && uiState.exportOptions.onlyActiveAds) {
    uiState.exportOptions.onlyActiveAds = false;
    showToast('Đã bỏ lọc "Chỉ QC đang hoạt động" để hiển thị mục bạn vừa chọn trên PDF.', "info");
  }

  const nextOpts = normalizeBatchExportOptions(uiState.exportOptions);
  const prep = prepareReportRowsAndDaily({ ...item, adGroups: nextAdGroups }, nextOpts);

  updateBatchItemInStore(batch.id, itemId, (it) => ({
    ...it,
    adGroups: nextAdGroups,
    totals: { ...prep.totals }
  }));
  store.persist();
}

function selectBatchItemCampaignsPreset(itemId, preset) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;
  const query = (uiState.campSearchMap.get(itemId) || "").trim().toLowerCase();

  const nextAdGroups = (item.adGroups || []).map((g) => {
    const hay = `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase();
    const matches = !query || hay.includes(query);
    let includeInReport = g.includeInReport;
    if (preset === "active") {
      includeInReport = isActiveCampaignRow(g);
    } else if (preset === "spend") {
      includeInReport = (Number(g.spend) || 0) > 0;
    } else if (preset === "all_visible") {
      if (matches) includeInReport = true;
    } else if (preset === "none_visible") {
      if (matches) includeInReport = false;
    }
    return { ...g, includeInReport };
  });

  if (preset === "active") {
    uiState.exportOptions.onlyActiveAds = true;
  } else if (preset === "spend") {
    const hasPausedSpend = nextAdGroups.some(
      (g) => (Number(g.spend) || 0) > 0 && !isActiveCampaignRow(g)
    );
    if (hasPausedSpend) uiState.exportOptions.onlyActiveAds = false;
  } else if (preset === "all_visible" && query) {
    const hasPausedMatch = nextAdGroups.some((g) => {
      const hay = `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase();
      return hay.includes(query) && !isActiveCampaignRow(g);
    });
    if (hasPausedMatch) uiState.exportOptions.onlyActiveAds = false;
  }

  const nextOpts = normalizeBatchExportOptions(uiState.exportOptions);
  const prep = prepareReportRowsAndDaily({ ...item, adGroups: nextAdGroups }, nextOpts);

  updateBatchItemInStore(batch.id, itemId, (it) => ({
    ...it,
    adGroups: nextAdGroups,
    totals: { ...prep.totals }
  }));
  store.persist();
}

function handlePickerAction(action, key, itemId, checked) {
  if (!itemId) return;
  const query = (uiState.campSearchMap.get(itemId) || "").trim().toLowerCase();

  if (action === "expand-camp") {
    if (!uiState.expandedCampGroupsMap.has(itemId)) {
      uiState.expandedCampGroupsMap.set(itemId, new Set());
    }
    const set = uiState.expandedCampGroupsMap.get(itemId);
    if (set.has(key)) set.delete(key);
    else set.add(key);
    render();
    return;
  }

  if (action === "expand-adset") {
    if (!uiState.expandedAdSetGroupsMap.has(itemId)) {
      uiState.expandedAdSetGroupsMap.set(itemId, new Set());
    }
    const set = uiState.expandedAdSetGroupsMap.get(itemId);
    if (set.has(key)) set.delete(key);
    else set.add(key);
    render();
    return;
  }

  if (action === "toggle-item") {
    applyItemAdGroupsUpdate(itemId, (g) =>
      g.id === key ? { ...g, includeInReport: checked } : g
    );
    return;
  }

  if (action === "toggle-camp") {
    applyItemAdGroupsUpdate(itemId, (g) => {
      if (getAdItemCampaignKey(g) !== key) return g;
      if (query) {
        const hay = `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase();
        if (!hay.includes(query)) return g;
      }
      return { ...g, includeInReport: checked };
    });
    return;
  }

  if (action === "toggle-adset") {
    applyItemAdGroupsUpdate(itemId, (g) => {
      if (getAdItemAdSetKey(g) !== key) return g;
      if (query) {
        const hay = `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase();
        if (!hay.includes(query)) return g;
      }
      return { ...g, includeInReport: checked };
    });
  }
}

function handleCampSearchInput(itemId, query) {
  uiState.campSearchMap.set(itemId, query);
  if (!mountedEl) return;
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;

  const opts = normalizeBatchExportOptions(uiState.exportOptions);
  const checklistEl = Array.from(mountedEl.querySelectorAll(".report-camp-checklist")).find(
    (el) => el.getAttribute("data-picker-item-id") === itemId
  );
  if (checklistEl) {
    checklistEl.innerHTML = renderBatchPickerChecklistHtml(item, opts, uiState);
    applyIndeterminateCheckboxes(checklistEl);
  }
}

function handleInlineItemFieldInput(itemId, field, value) {
  const batch = getActiveBatch();
  if (!batch) return;
  updateBatchItemInStore(
    batch.id,
    itemId,
    (it) => ({ ...it, [field]: value }),
    { silent: true }
  );
  scheduleDebouncedPersist();
}

function handleInlineItemEvalInput(itemId, evalKey, value) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;

  setStateSilently((prev) => {
    const nextBatches = (prev.batchReports || []).map((b) => {
      if (b.id !== batch.id) return b;
      return {
        ...b,
        items: (b.items || []).map((it) =>
          it.itemId === itemId
            ? {
                ...it,
                evaluation: {
                  ketQua: "",
                  danhGia: "",
                  toiUu: "",
                  ...(it.evaluation || {}),
                  [evalKey]: value
                }
              }
            : it
        )
      };
    });

    const nextProjects = (prev.projects || []).map((p) =>
      p.id === item.projectId
        ? {
            ...p,
            evaluation: {
              ketQua: "",
              danhGia: "",
              toiUu: "",
              ...(p.evaluation || {}),
              [evalKey]: value
            }
          }
        : p
    );

    return {
      ...prev,
      batchReports: nextBatches,
      projects: nextProjects
    };
  });

  scheduleDebouncedPersist();
}

async function exportActiveBatchZip() {
  if (isExporting) return;
  const batch = getActiveBatch();
  if (!batch || !batch.items || batch.items.length === 0) {
    showToast("Chưa có dự án nào trong đợt báo cáo để xuất ZIP.", "warn");
    return;
  }

  const approvedItems = batch.items.filter((i) => i.status === "approved");
  if (approvedItems.length === 0) {
    showToast(
      "Chưa có dự án nào ở trạng thái Đã duyệt OK. Hãy chuyển Chờ duyệt, nhập nhận xét và nhấn Duyệt OK trước khi xuất ZIP.",
      "warn"
    );
    return;
  }

  flushPendingPersist();
  isExporting = true;
  render();

  const { batchName, items: payloadItems, opts } = buildBatchZipPayload(
    batch,
    uiState.exportOptions
  );

  try {
    const { blob, filename } = await exportBatchZip({
      batchName,
      items: payloadItems
    });

    const fallbackFname = `BAO_CAO_HANG_LOAT_${getLocalIsoDate().replace(/-/g, "")}.zip`;
    const downloadName = filename || fallbackFname;

    if (typeof document !== "undefined" && typeof URL !== "undefined" && blob) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    const now = new Date();
    const exportedAt = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;

    const archivedEntries = approvedItems.map((item, idx) => ({
      id: `rep_zip_${Date.now()}_${idx}_${Math.floor(Math.random() * 10000)}`,
      exportedAt,
      projectId: item.projectId,
      projectName: item.projectName,
      reportTitle: item.reportTitle,
      dateRange: item.dateRange,
      vatNote: item.vatNote,
      accountId: item.accountId,
      accountName: item.accountName,
      pdfTheme: opts.pdfTheme,
      showCharts: opts.showCharts,
      evaluation: JSON.parse(JSON.stringify(item.evaluation || {})),
      totals: JSON.parse(JSON.stringify(item.totals || {})),
      adGroups: JSON.parse(JSON.stringify(item.adGroups || [])),
      dailyMetrics: JSON.parse(JSON.stringify(item.dailyMetrics || []))
    }));

    store.setState((prev) => ({
      ...prev,
      batchReports: (prev.batchReports || []).map((b) => {
        if (b.id !== batch.id) return b;
        const allApproved = approvedItems.length === (b.items || []).length;
        return {
          ...b,
          exportedAt,
          status: allApproved ? "exported" : b.status
        };
      }),
      printedReports: [...archivedEntries, ...(prev.printedReports || [])],
      syncLogs: [
        {
          time: exportedAt,
          type: "manual",
          message: `[Xuất ZIP thành công] Đợt "${batch.name}" — Đã đóng gói ${approvedItems.length} file PDF (${opts.pdfTheme === "classic" ? "Bản cũ" : "Bản mới"}${opts.showCharts ? " + Biểu đồ" : ""}) và bảng tổng hợp CSV vào file ${downloadName}.`
        },
        ...(prev.syncLogs || [])
      ]
    }));

    await store.persist(true);
    showToast(
      `Đã xuất thành công file ZIP "${downloadName}" gồm ${approvedItems.length} báo cáo PDF + 1 file CSV tổng hợp.`,
      "ok"
    );
  } catch (err) {
    showToast(`Lỗi khi xuất file ZIP: ${err?.message || "Không xác định"}`, "err");
  } finally {
    isExporting = false;
    render();
  }
}

export default {
  id: "batch-reports",
  cssUrl: "/frontend/modules/batch-reports/style.css",

  mount(outletEl, ctx) {
    mountedEl = outletEl;
    routeCtx = ctx;

    const batches = store.getState().batchReports || [];
    const reqBatchId = ctx?.query?.batchId || "";
    if (reqBatchId && batches.some((b) => b.id === reqBatchId)) {
      uiState.activeBatchId = reqBatchId;
    } else if (!uiState.activeBatchId || !batches.some((b) => b.id === uiState.activeBatchId)) {
      uiState.activeBatchId = batches[0]?.id || "";
    }
    uiState.itemFilter = "all";

    render();

    unsubscribe = store.subscribe(() => {
      if (skipNextStoreRender) return;
      render();
    });

    clickHandler = (e) => {
      const pickerBtn = e.target.closest("[data-picker-action]");
      if (pickerBtn && pickerBtn.tagName !== "INPUT") {
        const checklistEl = pickerBtn.closest("[data-picker-item-id]");
        const itemId = checklistEl?.getAttribute("data-picker-item-id") || "";
        const action = pickerBtn.getAttribute("data-picker-action") || "";
        const key = pickerBtn.getAttribute("data-picker-key") || "";
        handlePickerAction(action, key, itemId, false);
        return;
      }

      const btn = e.target.closest("[data-batch-action]");
      if (!btn || btn.tagName === "SELECT") return;
      const action = btn.getAttribute("data-batch-action");
      const itemId = btn.getAttribute("data-item-id") || "";

      switch (action) {
        case "open-create-batch":
          openCreateBatchModal();
          break;
        case "select-batch":
          selectBatchJob(btn.getAttribute("data-batch-id") || "");
          break;
        case "set-filter":
          uiState.itemFilter = btn.getAttribute("data-filter") || "all";
          render();
          break;
        case "move-all-pending":
          moveAllBatchItemsToPending();
          break;
        case "auto-eval-all":
          autoGenerateAllBatchEvaluations();
          break;
        case "approve-all":
          approveAllBatchItems();
          break;
        case "delete-batch":
          deleteActiveBatch();
          break;
        case "export-zip":
          exportActiveBatchZip();
          break;
        case "toggle-camp-panel":
          if (uiState.expandedCampPanels.has(itemId)) {
            uiState.expandedCampPanels.delete(itemId);
          } else {
            uiState.expandedCampPanels.add(itemId);
          }
          render();
          break;
        case "toggle-expand-item":
          if (uiState.expandedApprovedItems.has(itemId)) {
            uiState.expandedApprovedItems.delete(itemId);
          } else {
            uiState.expandedApprovedItems.add(itemId);
          }
          render();
          break;
        case "set-picker-mode":
          uiState.pickerModeMap.set(
            itemId,
            btn.getAttribute("data-mode") === "direct_ad" ? "direct_ad" : "tree"
          );
          render();
          break;
        case "preset-campaigns":
          selectBatchItemCampaignsPreset(itemId, btn.getAttribute("data-preset") || "");
          break;
        case "preview-item":
          openBatchItemPreviewModal(itemId);
          break;
        case "auto-eval-item":
          autoGenerateSingleBatchItemEval(itemId);
          break;
        case "set-item-status":
          setBatchItemStatus(itemId, btn.getAttribute("data-status") || "draft");
          break;
        default:
          break;
      }
    };

    changeHandler = (e) => {
      const optEl = e.target.closest("[data-batch-opt]");
      if (optEl) {
        const optKey = optEl.getAttribute("data-batch-opt");
        if (optKey === "pdfTheme") {
          uiState.exportOptions.pdfTheme = optEl.value === "classic" ? "classic" : "modern";
        } else if (optKey === "reportRowLevel") {
          uiState.exportOptions.reportRowLevel = optEl.value === "ad" ? "ad" : "adset";
        } else if (optKey && optEl.type === "checkbox") {
          uiState.exportOptions[optKey] = Boolean(optEl.checked);
        }
        render();
        return;
      }

      const pickerInput = e.target.closest('input[type="checkbox"][data-picker-action]');
      if (pickerInput) {
        const checklistEl = pickerInput.closest("[data-picker-item-id]");
        const itemId = checklistEl?.getAttribute("data-picker-item-id") || "";
        const action = pickerInput.getAttribute("data-picker-action") || "";
        const key = pickerInput.getAttribute("data-picker-key") || "";
        handlePickerAction(action, key, itemId, Boolean(pickerInput.checked));
      }
    };

    inputHandler = (e) => {
      const el = e.target.closest("[data-batch-input]");
      if (!el) return;
      const inputType = el.getAttribute("data-batch-input");
      const itemId = el.getAttribute("data-item-id") || "";

      if (inputType === "camp-search") {
        handleCampSearchInput(itemId, el.value);
      } else if (inputType === "item-field") {
        const field = el.getAttribute("data-field") || "";
        if (field) handleInlineItemFieldInput(itemId, field, el.value);
      } else if (inputType === "item-eval") {
        const evalKey = el.getAttribute("data-eval-key") || "";
        if (evalKey) handleInlineItemEvalInput(itemId, evalKey, el.value);
      }
    };

    outletEl.addEventListener("click", clickHandler);
    outletEl.addEventListener("change", changeHandler);
    outletEl.addEventListener("input", inputHandler);
  },

  unmount() {
    flushPendingPersist();
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (mountedEl && clickHandler) {
      mountedEl.removeEventListener("click", clickHandler);
    }
    if (mountedEl && changeHandler) {
      mountedEl.removeEventListener("change", changeHandler);
    }
    if (mountedEl && inputHandler) {
      mountedEl.removeEventListener("input", inputHandler);
    }
    mountedEl = null;
    routeCtx = null;
    clickHandler = null;
    changeHandler = null;
    inputHandler = null;
  }
};
