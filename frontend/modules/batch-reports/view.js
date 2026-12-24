/**
 * Pure Seline HTML view builders & payload helpers for /batch (Batch Reports 4-stage workflow).
 * Collapses approved items into a single summary row by default; neutral buttons; <= 2 icons.
 */

import { escapeHtml, fmtVN, formatIsoToVNDate } from "../../core/format.js";
import {
  buildPickerChecklistHtml,
  getReportSelectedAdGroups
} from "../../shared/adgroups.js";
import { icon } from "../../shared/icons.js";
import {
  buildReportA4SheetHtml,
  prepareReportRowsAndDaily
} from "../../shared/report-a4/index.js";

export const DEFAULT_BATCH_EXPORT_OPTIONS = {
  pdfTheme: "modern",
  showCharts: true,
  reportRowLevel: "adset",
  onlyActiveAds: true,
  showExtendedCols: false,
  showPage2: true,
  showPage3: true
};

export function normalizeBatchExportOptions(raw = {}) {
  return {
    pdfTheme: raw.pdfTheme === "classic" ? "classic" : "modern",
    showCharts: raw.showCharts !== false,
    reportRowLevel: raw.reportRowLevel === "ad" ? "ad" : "adset",
    onlyActiveAds: raw.onlyActiveAds !== false,
    showExtendedCols: raw.showExtendedCols === true,
    showPage2: raw.showPage2 !== false,
    showPage3: raw.showPage3 !== false
  };
}

export function getBatchStatusMeta(status) {
  switch (status) {
    case "pending_approval":
      return {
        label: "Chờ duyệt",
        cls: "pending_approval",
        dotCls: "cyan"
      };
    case "approved":
      return {
        label: "Đã duyệt OK",
        cls: "approved",
        dotCls: "ok"
      };
    case "exported":
      return {
        label: "Đã xuất ZIP",
        cls: "exported",
        dotCls: "ok"
      };
    default:
      return {
        label: "Nháp",
        cls: "draft",
        dotCls: ""
      };
  }
}

export function computeBatchStatusFromItems(batch) {
  if (!batch || !Array.isArray(batch.items) || batch.items.length === 0) {
    return {
      status: batch?.status || "draft",
      exportedAt: batch?.exportedAt || ""
    };
  }
  const allApproved = batch.items.every((it) => it.status === "approved");
  const anyPendingOrApproved = batch.items.some(
    (it) => it.status === "pending_approval" || it.status === "approved"
  );
  if (allApproved) {
    return {
      status: batch.exportedAt ? "exported" : "approved",
      exportedAt: batch.exportedAt || ""
    };
  }
  if (anyPendingOrApproved) {
    return {
      status: "pending_approval",
      exportedAt: ""
    };
  }
  return {
    status: "draft",
    exportedAt: ""
  };
}

export function buildBatchZipPayload(batch, exportOptions = DEFAULT_BATCH_EXPORT_OPTIONS) {
  const opts = normalizeBatchExportOptions(exportOptions);
  const approvedItems = (batch?.items || []).filter((i) => i.status === "approved");
  const payloadItems = approvedItems.map((item) => {
    const prep = prepareReportRowsAndDaily(item, opts);
    const t = prep.totals;
    return {
      projectId: item.projectId,
      projectName: item.projectName,
      accountId: item.accountId,
      accountName: item.accountName,
      reportTitle: item.reportTitle,
      startDate: item.startDate,
      endDate: item.endDate,
      dateRange: item.dateRange,
      reportDate: item.reportDate,
      reportTime: item.reportTime,
      status: item.status,
      totals: {
        spend: t.spend,
        gmv: t.gmv,
        orders: t.orders,
        roas: t.roas,
        messages: t.messages,
        cpr: t.cpr,
        engagement: t.engagement,
        reach: t.reach,
        impressions: t.impressions,
        avgCpc: t.avgCpc,
        avgCpm: t.avgCpm,
        avgCtr: t.avgCtr
      },
      evaluation: item.evaluation,
      sheetHtml: buildReportA4SheetHtml(item, opts)
    };
  });

  return {
    batchName: batch?.name || "BAO_CAO_HANG_LOAT",
    items: payloadItems,
    opts
  };
}

function renderEmptyBatchStateHtml() {
  return `
    <div class="batch-module flex flex-col gap-4">
      <div>
        <h1 class="text-[18px] font-semibold text-stone-950">Xuất Báo cáo Hàng loạt (ZIP)</h1>
        <p class="text-[12px] text-stone-500 mt-1">
          Tạo đợt báo cáo cho nhiều dự án cùng lúc theo quy trình 4 bước: Nháp, Chờ duyệt, Admin nhận xét &amp; Duyệt OK, và Đóng gói ZIP (PDF + CSV).
        </p>
      </div>

      <div class="empty-state-card" id="batch-empty-state">
        <div class="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-900 mb-3">
          ${icon("package", 24)}
        </div>
        <h2 class="text-[14px] font-semibold text-stone-950">Chưa có đợt báo cáo hàng loạt nào</h2>
        <p class="text-[12px] text-stone-500 max-w-[540px] mx-auto mt-1.5 mb-4">
          Chọn danh sách dự án và kỳ thời gian chung, để Admin xem trước từng bản A4, chỉnh sửa nhận xét và xuất hàng loạt file PDF + bảng tổng hợp CSV trong 1 gói ZIP.
        </p>
        <button type="button" class="btn-primary" data-batch-action="open-create-batch">
          <span>Tạo đợt báo cáo hàng loạt mới</span>
        </button>
      </div>
    </div>
  `;
}

function renderBatchSelectorHtml(batches, activeBatchId) {
  const pillsHtml = batches
    .map((b) => {
      const items = b.items || [];
      const okCnt = items.filter((i) => i.status === "approved").length;
      const meta = getBatchStatusMeta(b.status);
      const isActive = b.id === activeBatchId;
      return `
        <button type="button" class="batch-job-pill ${isActive ? "active" : ""}" data-batch-action="select-batch" data-batch-id="${escapeHtml(b.id)}">
          <div class="batch-job-pill-top">
            <span class="batch-job-pill-name">${escapeHtml(b.name)}</span>
            <span class="batch-status-badge sm ${meta.cls} num">
              <span class="status-dot ${meta.dotCls}" aria-hidden="true"></span>
              <span>${okCnt}/${items.length} OK</span>
            </span>
          </div>
          <div class="batch-job-pill-meta num">
            Kỳ: ${escapeHtml(b.dateRange || "—")} · Tạo: ${escapeHtml(b.createdAt || "—")}
          </div>
        </button>
      `;
    })
    .join("");

  return `
    <div class="flat-card shadowless batch-selector-card">
      <div class="batch-selector-head">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-[13px] font-semibold text-stone-950">Danh sách đợt báo cáo</span>
          <span class="status-tag num" id="batch-total-count-badge">${batches.length} đợt</span>
        </div>
        <button type="button" class="btn-ghost btn-sm" data-batch-action="open-create-batch">
          <span>Tạo đợt mới</span>
        </button>
      </div>
      <div class="batch-selector-strip" id="batch-selector-list">
        ${pillsHtml}
      </div>
    </div>
  `;
}

function renderStepperHtml(activeBatch, items, draftCnt, pendingCnt, approvedCnt) {
  const s1Done = items.length > 0;
  const s2Done = draftCnt === 0 && items.length > 0;
  const s3Done = approvedCnt === items.length && items.length > 0;
  const s4Done = Boolean(activeBatch.exportedAt);

  return `
    <div class="batch-stepper-row" id="batch-stepper-row">
      <div class="batch-step-box ${s1Done ? "done" : "active"}">
        <div class="batch-step-title">1. Danh sách Nháp</div>
        <div class="batch-step-sub num">${items.length} dự án (${draftCnt} nháp)</div>
      </div>

      <div class="batch-step-box ${s2Done ? "done" : pendingCnt > 0 ? "active" : ""}">
        <div class="batch-step-title">2. Chờ duyệt</div>
        <div class="batch-step-sub num">${pendingCnt} dự án đang chờ</div>
      </div>

      <div class="batch-step-box ${s3Done ? "done" : pendingCnt > 0 || approvedCnt > 0 ? "active" : ""}">
        <div class="batch-step-title">3. Duyệt OK</div>
        <div class="batch-step-sub num">${approvedCnt}/${items.length} dự án OK</div>
      </div>

      <div class="batch-step-box ${s4Done ? "done" : s3Done ? "active" : ""}">
        <div class="batch-step-title">4. Xuất ZIP</div>
        <div class="batch-step-sub num">
          ${s4Done ? `Đã xuất ${escapeHtml(activeBatch.exportedAt)}` : s3Done ? "Sẵn sàng xuất" : "Chờ duyệt OK"}
        </div>
      </div>
    </div>
  `;
}

function renderBatchOptionsStripHtml(opts) {
  return `
    <div class="batch-options-strip">
      <div class="batch-options-controls">
        <div class="batch-opt-field">
          <label for="batch-opt-pdf-theme">Giao diện PDF:</label>
          <select id="batch-opt-pdf-theme" class="seline-select batch-opt-select" data-batch-opt="pdfTheme">
            <option value="modern" ${opts.pdfTheme === "modern" ? "selected" : ""}>Bản mới — Seline Hiện đại</option>
            <option value="classic" ${opts.pdfTheme === "classic" ? "selected" : ""}>Bản cũ — Xanh lá truyền thống</option>
          </select>
        </div>

        <div class="batch-opt-field">
          <label for="batch-opt-row-level">Cấp dòng:</label>
          <select id="batch-opt-row-level" class="seline-select batch-opt-select min-w-[170px]" data-batch-opt="reportRowLevel">
            <option value="adset" ${opts.reportRowLevel === "adset" ? "selected" : ""}>Nhóm quảng cáo (Ad Set)</option>
            <option value="ad" ${opts.reportRowLevel === "ad" ? "selected" : ""}>Quảng cáo lẻ (Ad)</option>
          </select>
        </div>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-show-charts" data-batch-opt="showCharts" ${opts.showCharts ? "checked" : ""} />
          <span>Kèm Biểu đồ</span>
        </label>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-active-only" data-batch-opt="onlyActiveAds" ${opts.onlyActiveAds ? "checked" : ""} />
          <span>Chỉ QC đang chạy</span>
        </label>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-extended-cols" data-batch-opt="showExtendedCols" ${opts.showExtendedCols ? "checked" : ""} />
          <span>Cột mở rộng</span>
        </label>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-page2" data-batch-opt="showPage2" ${opts.showPage2 ? "checked" : ""} />
          <span>Trang 2</span>
        </label>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-page3" data-batch-opt="showPage3" ${opts.showPage3 ? "checked" : ""} />
          <span>Trang 3</span>
        </label>
      </div>
    </div>
  `;
}

export function renderBatchPickerChecklistHtml(item, opts, uiState) {
  const allItemGroups = item.adGroups || [];
  const searchQ = (uiState?.campSearchMap?.get(item.itemId) || "").trim();
  const pickerMode = uiState?.pickerModeMap?.get(item.itemId) === "direct_ad" ? "direct_ad" : "tree";
  const expandedCampSet = uiState?.expandedCampGroupsMap?.get(item.itemId) || new Set();
  const expandedAdSetSet = uiState?.expandedAdSetGroupsMap?.get(item.itemId) || new Set();

  return buildPickerChecklistHtml(allItemGroups, {
    mode: pickerMode,
    onlyActive: opts.onlyActiveAds,
    searchQuery: searchQ,
    expandedCampSet,
    expandedAdSetSet
  });
}

function renderBatchItemCardHtml(item, idx, opts, uiState) {
  const stMeta = getBatchStatusMeta(item.status);
  const allItemGroups = item.adGroups || [];
  const selectedItemGroups = getReportSelectedAdGroups(allItemGroups, opts.onlyActiveAds);
  const itemPrep = prepareReportRowsAndDaily(item, opts);
  const tot = itemPrep.totals;
  const ev = item.evaluation || { ketQua: "", danhGia: "", toiUu: "" };

  const isApproved = item.status === "approved";
  const isExpandedApproved = Boolean(uiState?.expandedApprovedItems?.has(item.itemId));

  // Progressive disclosure: collapse approved items into a single summary row by default
  if (isApproved && !isExpandedApproved) {
    return `
      <article class="batch-item-collapsed bg-white border border-stone-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3" data-batch-item-id="${escapeHtml(item.itemId)}">
        <div class="flex items-center gap-3 min-w-0 flex-1">
          <span class="batch-item-index num">#${idx + 1}</span>
          <span class="text-[13px] font-semibold text-stone-950 truncate">${escapeHtml(item.projectName)}</span>
          <span class="batch-status-badge sm ${stMeta.cls}">
            <span class="status-dot ${stMeta.dotCls}" aria-hidden="true"></span>
            <span>${stMeta.label}</span>
          </span>
          <span class="text-[12px] text-stone-500 num truncate">
            ${fmtVN(tot.spend)}đ · ${fmtVN(tot.messages)} tin nhắn · CP/KQ ${tot.cpr > 0 ? `${fmtVN(tot.cpr)}đ` : "—"}
          </span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button type="button" class="btn-ghost btn-sm" data-batch-action="preview-item" data-item-id="${escapeHtml(item.itemId)}">Xem trước A4</button>
          <button type="button" class="btn-ghost btn-sm" data-batch-action="toggle-expand-item" data-item-id="${escapeHtml(item.itemId)}">Mở sửa</button>
        </div>
      </article>
    `;
  }

  const isCampPanelOpen = Boolean(uiState?.expandedCampPanels?.has(item.itemId));
  const searchQ = (uiState?.campSearchMap?.get(item.itemId) || "").trim();
  const pickerMode = uiState?.pickerModeMap?.get(item.itemId) === "direct_ad" ? "direct_ad" : "tree";
  const rowLevelLabel = opts.reportRowLevel === "ad" ? "QC lẻ" : "Nhóm QC";

  const campPanelHtml = isCampPanelOpen
    ? `
      <div class="batch-camp-selector-panel" data-picker-panel-for="${escapeHtml(item.itemId)}">
        <div class="batch-picker-head">
          <span class="batch-picker-title num" data-picker-summary-for="${escapeHtml(item.itemId)}">
            Chọn Nhóm QC / Quảng cáo cho ${escapeHtml(item.projectName)} (${selectedItemGroups.length}/${allItemGroups.length} mục · Xuất ${itemPrep.rows.length} dòng ${rowLevelLabel})
          </span>
          <div class="batch-picker-presets">
            <button type="button" class="btn-ghost btn-sm" data-batch-action="preset-campaigns" data-item-id="${escapeHtml(item.itemId)}" data-preset="active">Chỉ đang chạy</button>
            <button type="button" class="btn-ghost btn-sm" data-batch-action="preset-campaigns" data-item-id="${escapeHtml(item.itemId)}" data-preset="spend">Có chi tiêu</button>
            <button type="button" class="btn-ghost btn-sm" data-batch-action="preset-campaigns" data-item-id="${escapeHtml(item.itemId)}" data-preset="all_visible">Chọn hết</button>
            <button type="button" class="btn-ghost btn-sm" data-batch-action="preset-campaigns" data-item-id="${escapeHtml(item.itemId)}" data-preset="none_visible">Bỏ chọn</button>
          </div>
        </div>

        <div class="picker-mode-tabs">
          <button type="button" class="picker-mode-btn ${pickerMode === "tree" ? "active" : ""}" data-batch-action="set-picker-mode" data-item-id="${escapeHtml(item.itemId)}" data-mode="tree">
            Theo cây Nhóm QC
          </button>
          <button type="button" class="picker-mode-btn ${pickerMode === "direct_ad" ? "active" : ""}" data-batch-action="set-picker-mode" data-item-id="${escapeHtml(item.itemId)}" data-mode="direct_ad">
            Chọn trực tiếp Quảng cáo
          </button>
        </div>

        <div class="batch-picker-search-wrap">
          <input type="search" id="batch-camp-search-${escapeHtml(item.itemId)}" class="seline-input" data-batch-input="camp-search" data-item-id="${escapeHtml(item.itemId)}" value="${escapeHtml(searchQ)}" placeholder="Tìm theo tên chiến dịch / nhóm QC / quảng cáo..." />
        </div>

        <div class="report-camp-checklist" data-picker-item-id="${escapeHtml(item.itemId)}">
          ${renderBatchPickerChecklistHtml(item, opts, uiState)}
        </div>
      </div>
    `
    : "";

  let statusActionBtnsHtml = "";
  if (item.status === "draft") {
    statusActionBtnsHtml = `
      <button type="button" class="btn-ghost btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="pending_approval">Chuyển Chờ duyệt</button>
      <button type="button" class="btn-ghost btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="approved">Duyệt OK luôn</button>
    `;
  } else if (item.status === "pending_approval") {
    statusActionBtnsHtml = `
      <button type="button" class="btn-ghost btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="draft">Về Nháp</button>
      <button type="button" class="btn-ghost btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="approved">Duyệt OK</button>
    `;
  } else {
    statusActionBtnsHtml = `
      <button type="button" class="btn-ghost btn-sm" data-batch-action="toggle-expand-item" data-item-id="${escapeHtml(item.itemId)}">Thu gọn</button>
      <button type="button" class="btn-ghost btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="pending_approval">Chuyển Chờ duyệt</button>
    `;
  }

  return `
    <article class="batch-item-card status-${escapeHtml(item.status)}" data-batch-item-id="${escapeHtml(item.itemId)}">
      <div class="batch-item-header">
        <div>
          <div class="batch-item-title-row">
            <span class="batch-item-index num">#${idx + 1}</span>
            <span class="batch-item-name">${escapeHtml(item.projectName)}</span>
            <span class="batch-status-badge sm ${stMeta.cls}">
              <span class="status-dot ${stMeta.dotCls}" aria-hidden="true"></span>
              <span>${stMeta.label}</span>
            </span>
            ${
              item.approvedAt
                ? `<span class="text-[12px] num text-emerald-700">Duyệt lúc ${escapeHtml(item.approvedAt)}</span>`
                : ""
            }
          </div>
          <div class="batch-item-sub num" data-item-meta-for="${escapeHtml(item.itemId)}">
            TK Ads: <strong>${escapeHtml(item.accountName || item.accountId)}</strong> (${escapeHtml(item.accountId)}) · Kỳ: <strong>${escapeHtml(item.dateRange)}</strong> · Xuất PDF: <strong>${itemPrep.rows.length} dòng ${rowLevelLabel}</strong> (${selectedItemGroups.length}/${allItemGroups.length} mục)
          </div>
        </div>

        <div class="batch-item-actions">
          <button type="button" class="btn-ghost btn-sm" data-batch-action="toggle-camp-panel" data-item-id="${escapeHtml(item.itemId)}">
            <span class="num">Chọn Nhóm / QC (${selectedItemGroups.length}/${allItemGroups.length})</span>
          </button>
          <button type="button" class="btn-ghost btn-sm" data-batch-action="preview-item" data-item-id="${escapeHtml(item.itemId)}">Xem trước A4</button>
          <button type="button" class="btn-ghost btn-sm" data-batch-action="auto-eval-item" data-item-id="${escapeHtml(item.itemId)}">Gợi ý nhận xét</button>
          ${statusActionBtnsHtml}
        </div>
      </div>

      ${campPanelHtml}

      <div class="batch-metrics-strip num" data-item-metrics-for="${escapeHtml(item.itemId)}">
        <div>
          <div class="batch-metric-label">Chi phí</div>
          <div class="batch-metric-val">${fmtVN(tot.spend)}đ</div>
        </div>
        <div>
          <div class="batch-metric-label">Tin nhắn</div>
          <div class="batch-metric-val ok">${fmtVN(tot.messages)}</div>
        </div>
        <div>
          <div class="batch-metric-label">CP/KQ</div>
          <div class="batch-metric-val">${tot.cpr > 0 ? `${fmtVN(tot.cpr)}đ` : "—"}</div>
        </div>
        <div>
          <div class="batch-metric-label">GMV (ROAS)</div>
          <div class="batch-metric-val">${fmtVN(tot.gmv)}đ (${tot.roas || "0.00"}x)</div>
        </div>
        <div>
          <div class="batch-metric-label">Tương tác</div>
          <div class="batch-metric-val">${fmtVN(tot.engagement)}</div>
        </div>
        <div>
          <div class="batch-metric-label">Tiếp cận</div>
          <div class="batch-metric-val">${fmtVN(tot.reach)}</div>
        </div>
        <div>
          <div class="batch-metric-label">CPC TB</div>
          <div class="batch-metric-val">${tot.avgCpc > 0 ? `${fmtVN(tot.avgCpc)}đ` : "—"}</div>
        </div>
      </div>

      <div class="batch-title-vat-grid">
        <div>
          <label class="batch-inline-label">Tiêu đề trang 1 PDF</label>
          <input type="text" class="seline-input py-1.5 px-2.5 text-[12.5px]" data-batch-input="item-field" data-item-id="${escapeHtml(item.itemId)}" data-field="reportTitle" value="${escapeHtml(item.reportTitle || "")}" />
        </div>
        <div>
          <label class="batch-inline-label">Ghi chú VAT</label>
          <input type="text" class="seline-input py-1.5 px-2.5 text-[12.5px]" data-batch-input="item-field" data-item-id="${escapeHtml(item.itemId)}" data-field="vatNote" value="${escapeHtml(item.vatNote || "")}" />
        </div>
      </div>

      <div class="batch-eval-grid">
        <div>
          <label class="batch-eval-label">1. Kết quả</label>
          <textarea class="seline-textarea batch-eval-textarea" data-batch-input="item-eval" data-item-id="${escapeHtml(item.itemId)}" data-eval-key="ketQua" placeholder="Nhập tổng kết quả đạt được...">${escapeHtml(ev.ketQua || "")}</textarea>
        </div>
        <div>
          <label class="batch-eval-label">2. Đánh giá</label>
          <textarea class="seline-textarea batch-eval-textarea" data-batch-input="item-eval" data-item-id="${escapeHtml(item.itemId)}" data-eval-key="danhGia" placeholder="Nhập đánh giá hiệu quả từng nhóm quảng cáo...">${escapeHtml(ev.danhGia || "")}</textarea>
        </div>
        <div>
          <label class="batch-eval-label">3. Thực hiện tối ưu</label>
          <textarea class="seline-textarea batch-eval-textarea" data-batch-input="item-eval" data-item-id="${escapeHtml(item.itemId)}" data-eval-key="toiUu" placeholder="Nhập hướng tối ưu tiếp theo...">${escapeHtml(ev.toiUu || "")}</textarea>
        </div>
      </div>
    </article>
  `;
}

export function renderBatchReportsView({
  batches = [],
  activeBatchId = "",
  itemFilter = "all",
  exportOptions = DEFAULT_BATCH_EXPORT_OPTIONS,
  uiState = {},
  isExporting = false
} = {}) {
  const list = Array.isArray(batches) ? batches : [];
  if (list.length === 0) {
    return renderEmptyBatchStateHtml();
  }

  const activeBatch = list.find((b) => b.id === activeBatchId) || list[0];
  const opts = normalizeBatchExportOptions(exportOptions);
  const items = activeBatch.items || [];
  const draftCnt = items.filter((i) => i.status === "draft").length;
  const pendingCnt = items.filter((i) => i.status === "pending_approval").length;
  const approvedCnt = items.filter((i) => i.status === "approved").length;
  const statusMeta = getBatchStatusMeta(activeBatch.status);

  let exportBtnLabel = "Xuất file ZIP (Cần duyệt OK trước)";
  if (isExporting) {
    exportBtnLabel = `Đang đóng gói ZIP (${approvedCnt} dự án)...`;
  } else if (approvedCnt === items.length && items.length > 0) {
    exportBtnLabel = `Xuất file ZIP (${approvedCnt} dự án)`;
  } else if (approvedCnt > 0) {
    exportBtnLabel = `Xuất file ZIP (${approvedCnt}/${items.length} OK)`;
  }

  const filters = [
    { key: "all", label: `Tất cả (${items.length})`, dotCls: "" },
    { key: "draft", label: `Nháp (${draftCnt})`, dotCls: "" },
    { key: "pending_approval", label: `Chờ duyệt (${pendingCnt})`, dotCls: "cyan" },
    { key: "approved", label: `Đã duyệt OK (${approvedCnt})`, dotCls: "ok" }
  ];

  const filterPillsHtml = filters
    .map(
      (f) => `
      <button type="button" class="scope-pill num ${itemFilter === f.key ? "active" : ""}" data-batch-action="set-filter" data-filter="${f.key}">
        ${f.dotCls ? `<span class="status-dot ${f.dotCls}" aria-hidden="true"></span>` : ""}
        <span>${f.label}</span>
      </button>
    `
    )
    .join("");

  const visibleItems = items.filter((it) =>
    itemFilter === "all" ? true : it.status === itemFilter
  );

  const itemsListHtml =
    visibleItems.length === 0
      ? `
        <div class="empty-state-card py-7 px-5">
          <div class="text-[12px] text-stone-500">Không có dự án nào trong bộ lọc trạng thái này.</div>
        </div>
      `
      : visibleItems
          .map((item, idx) => renderBatchItemCardHtml(item, idx, opts, uiState))
          .join("");

  const reportTimeDate = [
    activeBatch.reportTime || "",
    activeBatch.reportDate ? formatIsoToVNDate(activeBatch.reportDate) : ""
  ]
    .filter(Boolean)
    .join(" ");

  return `
    <div class="batch-module flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-[18px] font-semibold text-stone-950 leading-tight">Quản lý Đợt Báo cáo &amp; Xuất ZIP</h1>
          <p class="text-[12px] text-stone-500 mt-1">
            Theo dõi trạng thái Nháp, Chờ duyệt, Admin nhận xét &amp; Duyệt OK, tùy chọn giao diện PDF và đóng gói file ZIP kèm CSV tổng hợp.
          </p>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <button type="button" class="btn-ghost" data-batch-action="open-create-batch">Tạo đợt báo cáo mới</button>
        </div>
      </div>

      ${renderBatchSelectorHtml(list, activeBatch.id)}

      <div class="flat-card shadowless batch-active-card" id="batch-active-container">
        <div class="batch-active-top">
          <div class="min-w-0 flex-1">
            <div class="batch-active-title-row">
              <h2 class="text-[14px] font-semibold text-stone-950" id="active-batch-title">${escapeHtml(activeBatch.name)}</h2>
              <span class="batch-status-badge ${statusMeta.cls}" id="active-batch-status-badge">
                <span class="status-dot ${statusMeta.dotCls}" aria-hidden="true"></span>
                <span>${statusMeta.label}</span>
              </span>
            </div>
            <div class="batch-active-meta num" id="active-batch-meta">
              Kỳ dữ liệu: <strong>${escapeHtml(activeBatch.dateRange || "—")}</strong>
              ${reportTimeDate ? ` · Làm báo cáo: <strong>${escapeHtml(reportTimeDate)}</strong>` : ""}
              · Tiến độ: <strong class="text-emerald-700">${approvedCnt}/${items.length} dự án OK</strong>
              ${activeBatch.exportedAt ? ` · Xuất ZIP: <strong>${escapeHtml(activeBatch.exportedAt)}</strong>` : ""}
            </div>
          </div>

          <div class="batch-bulk-actions">
            <button type="button" class="btn-ghost btn-sm" data-batch-action="move-all-pending">Chuyển tất cả Chờ duyệt</button>
            <button type="button" class="btn-ghost btn-sm" data-batch-action="auto-eval-all">Gợi ý nhận xét tất cả</button>
            <button type="button" class="btn-ghost btn-sm" data-batch-action="approve-all">Duyệt OK tất cả</button>
            <button type="button" class="btn-danger-ghost btn-sm" data-batch-action="delete-batch">Xóa đợt</button>
            <button type="button" class="btn-primary ${isExporting ? "spinning" : ""}" id="btn-export-batch-zip" data-batch-action="export-zip" ${isExporting ? "disabled" : ""}>
              ${icon(isExporting ? "refresh" : "package", 15)}
              <span>${exportBtnLabel}</span>
            </button>
          </div>
        </div>

        ${renderStepperHtml(activeBatch, items, draftCnt, pendingCnt, approvedCnt)}
        ${renderBatchOptionsStripHtml(opts)}
      </div>

      <div class="scope-switcher-bar compact batch-filter-bar">
        <div class="batch-filter-pills" id="batch-item-filter-pills">
          ${filterPillsHtml}
        </div>
        <div class="text-[12px] text-stone-500 num">
          Đang hiển thị ${visibleItems.length}/${items.length} dự án
        </div>
      </div>

      <div class="batch-items-list" id="batch-items-list">
        ${itemsListHtml}
      </div>
    </div>
  `;
}
