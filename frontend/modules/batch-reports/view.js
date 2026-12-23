/**
 * Pure Seline HTML view builders & payload helpers for /batch (Batch Reports 4-stage workflow).
 * Zero structural emojis; uses monochrome 1.5px SVG icon() and tabular-nums throughout.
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
        label: "Chờ duyệt (Admin nhận xét)",
        cls: "pending_approval",
        dotCls: "cyan"
      };
    case "approved":
      return {
        label: "Đã duyệt OK (Sẵn sàng xuất ZIP)",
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
    <div class="batch-module">
      <div class="section-header-row">
        <div>
          <div class="caption-text">BÁO CÁO HÀNG LOẠT ĐA DỰ ÁN</div>
          <h1 class="page-title" style="margin-top: 4px;">Xuất Báo cáo Hàng loạt (ZIP)</h1>
          <p class="muted-text" style="margin-top: 6px;">
            Tạo đợt báo cáo cho nhiều dự án cùng lúc theo quy trình 4 bước: Nháp, Chờ duyệt, Admin nhận xét &amp; Duyệt OK, và Đóng gói ZIP (PDF + CSV).
          </p>
        </div>
      </div>

      <div class="empty-state-card" id="batch-empty-state">
        <div style="display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 12px; background: var(--color-stone-canvas); border: 1px solid var(--color-stone-border); color: var(--color-ink-black); margin-bottom: 12px;">
          ${icon("package", 24)}
        </div>
        <div class="caption-text">QUY TRÌNH BÁO CÁO HÀNG LOẠT</div>
        <h2 class="subheading" style="margin-top: 6px;">Chưa có đợt báo cáo hàng loạt nào</h2>
        <p class="muted-text" style="max-width: 540px; margin: 8px auto 18px;">
          Chọn danh sách dự án và kỳ thời gian chung, để Admin xem trước từng bản A4, chỉnh sửa nhận xét và xuất hàng loạt file PDF + bảng tổng hợp CSV trong 1 gói ZIP.
        </p>
        <button type="button" class="btn-primary" data-batch-action="open-create-batch">
          ${icon("plus", 15)}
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
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <span class="caption-text">DANH SÁCH ĐỢT BÁO CÁO</span>
          <span class="status-tag num" id="batch-total-count-badge">${batches.length} đợt báo cáo</span>
        </div>
        <button type="button" class="btn-outline-cyan btn-sm" data-batch-action="open-create-batch">
          ${icon("plus", 13)}
          <span>Tạo đợt báo cáo mới</span>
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
        <div class="batch-step-title">
          ${icon(s1Done ? "check" : "file-text", 13)}
          <span>1. Danh sách Nháp</span>
        </div>
        <div class="batch-step-sub num">${items.length} dự án (${draftCnt} đang ở Nháp)</div>
      </div>

      <div class="batch-step-box ${s2Done ? "done" : pendingCnt > 0 ? "active" : ""}">
        <div class="batch-step-title">
          ${icon(s2Done ? "check" : "clock", 13)}
          <span>2. Chuyển Chờ duyệt</span>
        </div>
        <div class="batch-step-sub num">${pendingCnt} dự án đang chờ Admin nhận xét</div>
      </div>

      <div class="batch-step-box ${s3Done ? "done" : pendingCnt > 0 || approvedCnt > 0 ? "active" : ""}">
        <div class="batch-step-title">
          ${icon(s3Done ? "check" : "sparkles", 13)}
          <span>3. Admin Nhận xét &amp; Duyệt OK</span>
        </div>
        <div class="batch-step-sub num">Đã duyệt OK: <strong>${approvedCnt}/${items.length}</strong> dự án</div>
      </div>

      <div class="batch-step-box ${s4Done ? "done" : s3Done ? "active" : ""}">
        <div class="batch-step-title">
          ${icon(s4Done ? "check" : "package", 13)}
          <span>4. Xuất file ZIP</span>
        </div>
        <div class="batch-step-sub num">
          ${s4Done ? `Đã xuất lúc ${escapeHtml(activeBatch.exportedAt)}` : s3Done ? "Sẵn sàng đóng gói PDF + CSV" : "Duyệt OK để xuất ZIP"}
        </div>
      </div>
    </div>
  `;
}

function renderBatchOptionsStripHtml(opts) {
  return `
    <div class="batch-options-strip">
      <div class="batch-options-title">
        ${icon("sliders", 13)}
        <span>Tùy chọn xuất PDF hàng loạt (áp dụng cho Xem trước A4 &amp; gói ZIP)</span>
      </div>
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
          <select id="batch-opt-row-level" class="seline-select batch-opt-select" style="min-width: 175px;" data-batch-opt="reportRowLevel">
            <option value="adset" ${opts.reportRowLevel === "adset" ? "selected" : ""}>Nhóm quảng cáo (Ad Set)</option>
            <option value="ad" ${opts.reportRowLevel === "ad" ? "selected" : ""}>Quảng cáo lẻ (Ad)</option>
          </select>
        </div>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-show-charts" data-batch-opt="showCharts" ${opts.showCharts ? "checked" : ""} />
          <span>Kèm Biểu đồ dự án</span>
        </label>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-active-only" data-batch-opt="onlyActiveAds" ${opts.onlyActiveAds ? "checked" : ""} />
          <span>Chỉ QC đang hoạt động</span>
        </label>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-extended-cols" data-batch-opt="showExtendedCols" ${opts.showExtendedCols ? "checked" : ""} />
          <span>Cột mở rộng (Chiến dịch, CPC, GMV)</span>
        </label>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-page2" data-batch-opt="showPage2" ${opts.showPage2 ? "checked" : ""} />
          <span>Trang 2 (Meta Ads)</span>
        </label>

        <label class="batch-opt-check">
          <input type="checkbox" id="batch-opt-page3" data-batch-opt="showPage3" ${opts.showPage3 ? "checked" : ""} />
          <span>Trang 3 (Số liệu ngày)</span>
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

  const isCampPanelOpen = Boolean(uiState?.expandedCampPanels?.has(item.itemId));
  const searchQ = (uiState?.campSearchMap?.get(item.itemId) || "").trim();
  const pickerMode = uiState?.pickerModeMap?.get(item.itemId) === "direct_ad" ? "direct_ad" : "tree";
  const rowLevelLabel = opts.reportRowLevel === "ad" ? "QC lẻ" : "Nhóm QC";

  const campPanelHtml = isCampPanelOpen
    ? `
      <div class="batch-camp-selector-panel" data-picker-panel-for="${escapeHtml(item.itemId)}">
        <div class="batch-picker-head">
          <span class="batch-picker-title num" data-picker-summary-for="${escapeHtml(item.itemId)}">
            ${icon("layers", 13)}
            <span>Chọn Nhóm QC / Quảng cáo cho ${escapeHtml(item.projectName)} (${selectedItemGroups.length}/${allItemGroups.length} mục · Xuất ${itemPrep.rows.length} dòng ${rowLevelLabel})</span>
          </span>
          <div class="batch-picker-presets">
            <button type="button" class="btn-ghost btn-sm" data-batch-action="preset-campaigns" data-item-id="${escapeHtml(item.itemId)}" data-preset="active">
              ${icon("check", 12)}
              <span>Chỉ đang chạy</span>
            </button>
            <button type="button" class="btn-ghost btn-sm" data-batch-action="preset-campaigns" data-item-id="${escapeHtml(item.itemId)}" data-preset="spend">
              ${icon("trending-up", 12)}
              <span>Có chi tiêu</span>
            </button>
            <button type="button" class="btn-ghost btn-sm" data-batch-action="preset-campaigns" data-item-id="${escapeHtml(item.itemId)}" data-preset="all_visible">
              ${icon("check", 12)}
              <span>Chọn hết</span>
            </button>
            <button type="button" class="btn-ghost btn-sm" data-batch-action="preset-campaigns" data-item-id="${escapeHtml(item.itemId)}" data-preset="none_visible">
              ${icon("x", 12)}
              <span>Bỏ chọn</span>
            </button>
          </div>
        </div>

        <div class="picker-mode-tabs">
          <button type="button" class="picker-mode-btn ${pickerMode === "tree" ? "active" : ""}" data-batch-action="set-picker-mode" data-item-id="${escapeHtml(item.itemId)}" data-mode="tree">
            ${icon("layers", 12)}
            <span>Theo cây Nhóm QC ▸ QC con</span>
          </button>
          <button type="button" class="picker-mode-btn ${pickerMode === "direct_ad" ? "active" : ""}" data-batch-action="set-picker-mode" data-item-id="${escapeHtml(item.itemId)}" data-mode="direct_ad">
            ${icon("file-text", 12)}
            <span>Chọn trực tiếp Quảng cáo</span>
          </button>
        </div>

        <div class="batch-picker-search-wrap">
          <span class="batch-picker-search-icon">${icon("search", 13)}</span>
          <input type="search" id="batch-camp-search-${escapeHtml(item.itemId)}" class="seline-input batch-picker-search-input" data-batch-input="camp-search" data-item-id="${escapeHtml(item.itemId)}" value="${escapeHtml(searchQ)}" placeholder="Tìm theo tên chiến dịch / nhóm QC / quảng cáo..." />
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
      <button type="button" class="btn-outline-cyan btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="pending_approval">
        ${icon("clock", 13)}
        <span>Chuyển Chờ duyệt</span>
      </button>
      <button type="button" class="btn-ghost btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="approved">
        ${icon("check", 13)}
        <span>Duyệt OK luôn</span>
      </button>
    `;
  } else if (item.status === "pending_approval") {
    statusActionBtnsHtml = `
      <button type="button" class="btn-ghost btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="draft">
        ${icon("arrow-left", 13)}
        <span>Về Nháp</span>
      </button>
      <button type="button" class="btn-outline-cyan btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="approved">
        ${icon("check", 13)}
        <span>Duyệt OK dự án này</span>
      </button>
    `;
  } else {
    statusActionBtnsHtml = `
      <button type="button" class="btn-ghost btn-sm" data-batch-action="set-item-status" data-item-id="${escapeHtml(item.itemId)}" data-status="pending_approval">
        ${icon("sliders", 13)}
        <span>Mở sửa lại</span>
      </button>
    `;
  }

  return `
    <article class="batch-item-card status-${escapeHtml(item.status)}" data-batch-item-id="${escapeHtml(item.itemId)}">
      <div class="batch-item-header">
        <div>
          <div class="batch-item-title-row">
            <span class="batch-item-index num">#${idx + 1}</span>
            <span class="batch-item-name">
              ${icon("folder", 15)}
              <span>${escapeHtml(item.projectName)}</span>
            </span>
            <span class="batch-status-badge sm ${stMeta.cls}">
              <span class="status-dot ${stMeta.dotCls}" aria-hidden="true"></span>
              <span>${stMeta.label}</span>
            </span>
            ${
              item.approvedAt
                ? `<span class="muted-text num" style="color: var(--color-signal-ok);">Duyệt lúc ${escapeHtml(item.approvedAt)}</span>`
                : ""
            }
          </div>
          <div class="batch-item-sub num" data-item-meta-for="${escapeHtml(item.itemId)}">
            TK Ads: <strong>${escapeHtml(item.accountName || item.accountId)}</strong> (${escapeHtml(item.accountId)}) · Kỳ: <strong>${escapeHtml(item.dateRange)}</strong> · Đang chọn in PDF: <strong>${itemPrep.rows.length} dòng ${rowLevelLabel}</strong> (${selectedItemGroups.length}/${allItemGroups.length} mục)
          </div>
        </div>

        <div class="batch-item-actions">
          <button type="button" class="btn-ghost btn-sm" data-batch-action="toggle-camp-panel" data-item-id="${escapeHtml(item.itemId)}">
            ${icon("layers", 13)}
            <span class="num">Chọn Nhóm / QC (${selectedItemGroups.length}/${allItemGroups.length})</span>
          </button>
          <button type="button" class="btn-ghost btn-sm" data-batch-action="preview-item" data-item-id="${escapeHtml(item.itemId)}">
            ${icon("eye", 13)}
            <span>Xem trước A4</span>
          </button>
          <button type="button" class="btn-ghost btn-sm" data-batch-action="auto-eval-item" data-item-id="${escapeHtml(item.itemId)}">
            ${icon("sparkles", 13)}
            <span>Gợi ý nhận xét</span>
          </button>
          ${statusActionBtnsHtml}
        </div>
      </div>

      ${campPanelHtml}

      <div class="batch-metrics-strip num" data-item-metrics-for="${escapeHtml(item.itemId)}">
        <div>
          <div class="batch-metric-label">CHI PHÍ</div>
          <div class="batch-metric-val">${fmtVN(tot.spend)}đ</div>
        </div>
        <div>
          <div class="batch-metric-label">TIN NHẮN</div>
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
          <div class="batch-metric-label">TƯƠNG TÁC</div>
          <div class="batch-metric-val">${fmtVN(tot.engagement)}</div>
        </div>
        <div>
          <div class="batch-metric-label">TIẾP CẬN</div>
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
          <input type="text" class="seline-input" style="padding: 6px 10px; font-size: 12.5px;" data-batch-input="item-field" data-item-id="${escapeHtml(item.itemId)}" data-field="reportTitle" value="${escapeHtml(item.reportTitle || "")}" />
        </div>
        <div>
          <label class="batch-inline-label">Ghi chú VAT</label>
          <input type="text" class="seline-input" style="padding: 6px 10px; font-size: 12.5px;" data-batch-input="item-field" data-item-id="${escapeHtml(item.itemId)}" data-field="vatNote" value="${escapeHtml(item.vatNote || "")}" />
        </div>
      </div>

      <div class="batch-eval-grid">
        <div>
          <label class="batch-eval-label">1. KẾT QUẢ (Admin nhập nhận xét)</label>
          <textarea class="seline-textarea batch-eval-textarea" data-batch-input="item-eval" data-item-id="${escapeHtml(item.itemId)}" data-eval-key="ketQua" placeholder="Nhập tổng kết quả đạt được...">${escapeHtml(ev.ketQua || "")}</textarea>
        </div>
        <div>
          <label class="batch-eval-label">2. ĐÁNH GIÁ (Admin nhập nhận xét)</label>
          <textarea class="seline-textarea batch-eval-textarea" data-batch-input="item-eval" data-item-id="${escapeHtml(item.itemId)}" data-eval-key="danhGia" placeholder="Nhập đánh giá hiệu quả từng nhóm quảng cáo...">${escapeHtml(ev.danhGia || "")}</textarea>
        </div>
        <div>
          <label class="batch-eval-label">3. THỰC HIỆN TỐI ƯU (Admin nhập kế hoạch)</label>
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
    exportBtnLabel = `Đang tạo PDF & đóng gói ZIP (${approvedCnt} dự án)...`;
  } else if (approvedCnt === items.length && items.length > 0) {
    exportBtnLabel = `Xuất file ZIP tất cả ${approvedCnt} dự án (PDF)`;
  } else if (approvedCnt > 0) {
    exportBtnLabel = `Xuất file ZIP (${approvedCnt}/${items.length} dự án đã OK)`;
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
        <div class="empty-state-card" style="padding: 28px 20px;">
          <div class="muted-text">Không có dự án nào trong bộ lọc trạng thái này.</div>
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
    <div class="batch-module">
      <div class="section-header-row" style="margin-bottom: 4px;">
        <div>
          <div class="caption-text">BÁO CÁO HÀNG LOẠT · QUY TRÌNH 4 BƯỚC</div>
          <h1 class="page-title" style="margin-top: 4px;">Quản lý Đợt Báo cáo &amp; Xuất ZIP</h1>
          <p class="muted-text" style="margin-top: 6px;">
            Theo dõi trạng thái Nháp, Chờ duyệt, Admin nhận xét &amp; Duyệt OK, tùy chọn giao diện PDF và đóng gói file ZIP kèm CSV tổng hợp.
          </p>
        </div>
        <div class="batch-header-actions">
          <button type="button" class="btn-ghost" data-batch-action="open-create-batch">
            ${icon("plus", 15)}
            <span>Tạo đợt báo cáo mới</span>
          </button>
        </div>
      </div>

      ${renderBatchSelectorHtml(list, activeBatch.id)}

      <div class="flat-card shadowless batch-active-card" id="batch-active-container">
        <div class="batch-active-top">
          <div style="min-width: 0; flex: 1;">
            <div class="batch-active-title-row">
              <h2 class="subheading" id="active-batch-title">${escapeHtml(activeBatch.name)}</h2>
              <span class="batch-status-badge ${statusMeta.cls}" id="active-batch-status-badge">
                <span class="status-dot ${statusMeta.dotCls}" aria-hidden="true"></span>
                <span>${statusMeta.label}</span>
              </span>
            </div>
            <div class="batch-active-meta num" id="active-batch-meta">
              Kỳ dữ liệu: <strong>${escapeHtml(activeBatch.dateRange || "—")}</strong>
              ${reportTimeDate ? ` · Thời điểm làm báo cáo: <strong>${escapeHtml(reportTimeDate)}</strong>` : ""}
              · Tiến độ duyệt: <strong style="color: var(--color-signal-ok);">${approvedCnt}/${items.length} dự án OK</strong>
              ${activeBatch.exportedAt ? ` · Xuất ZIP lúc: <strong>${escapeHtml(activeBatch.exportedAt)}</strong>` : ""}
            </div>
          </div>

          <div class="batch-bulk-actions">
            <button type="button" class="btn-outline-cyan btn-sm" data-batch-action="move-all-pending">
              ${icon("clock", 13)}
              <span>Chuyển tất cả sang Chờ duyệt</span>
            </button>
            <button type="button" class="btn-ghost btn-sm" data-batch-action="auto-eval-all">
              ${icon("sparkles", 13)}
              <span>Gợi ý nhận xét tất cả</span>
            </button>
            <button type="button" class="btn-outline-cyan btn-sm" data-batch-action="approve-all">
              ${icon("check", 13)}
              <span>Duyệt OK tất cả</span>
            </button>
            <button type="button" class="btn-danger-ghost btn-sm" data-batch-action="delete-batch">
              ${icon("trash", 13)}
              <span>Xóa đợt</span>
            </button>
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
        <div class="muted-text num">
          Đang hiển thị ${visibleItems.length}/${items.length} dự án
        </div>
      </div>

      <div class="batch-items-list" id="batch-items-list">
        ${itemsListHtml}
      </div>
    </div>
  `;
}
