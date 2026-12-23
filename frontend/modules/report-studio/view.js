/**
 * Pure Seline HTML view builders for /reports (Report Studio).
 * Zero structural emojis; supports dual A4 PDF themes (modern & classic) and optional SVG charts.
 */

import {
  escapeHtml,
  fmtVN,
  formatIsoToVNDate,
  getLocalIsoDate
} from "../../core/format.js";
import {
  buildPickerChecklistHtml,
  buildThreeTierPickerTree,
  getReportSelectedAdGroups
} from "../../shared/adgroups.js";
import { icon } from "../../shared/icons.js";
import {
  buildReportA4SheetHtml,
  prepareReportRowsAndDaily
} from "../../shared/report-a4/index.js";

const PDF_THEME_STORAGE_KEY = "seline_report_pdf_theme_v1";

export function getSavedPdfTheme() {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(PDF_THEME_STORAGE_KEY);
      if (saved === "classic" || saved === "modern") return saved;
    }
  } catch (_) {
    // Ignore storage access errors in non-browser/private contexts
  }
  return "modern";
}

export function savePdfThemePreference(theme) {
  const normalized = theme === "classic" ? "classic" : "modern";
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PDF_THEME_STORAGE_KEY, normalized);
    }
  } catch (_) {
    // Ignore storage access errors
  }
  return normalized;
}

export function applyIndeterminateCheckboxes(containerEl) {
  if (!containerEl || typeof containerEl.querySelectorAll !== "function") return;
  containerEl.querySelectorAll('input[type="checkbox"][data-indeterminate="1"]').forEach((cb) => {
    cb.indeterminate = true;
  });
}

export function getLocalTimeHM(d = new Date()) {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function renderReportStudioEmptyView() {
  return `
    <div class="report-studio-module">
      <div class="section-header-row no-print">
        <div>
          <div class="caption-text">XUẤT BÁO CÁO PDF LẺ (REPORT STUDIO)</div>
          <h1 class="page-title" style="margin-top: 4px;">Report Studio — Chỉnh sửa &amp; Xuất PDF A4</h1>
          <p class="muted-text" style="margin-top: 6px;">
            Tùy chỉnh kỳ báo cáo, chọn lọc 3 tầng Nhóm QC / Quảng cáo, nhận xét Admin và xuất file PDF A4 gửi khách hàng.
          </p>
        </div>
      </div>

      <div class="empty-state-card">
        <div class="caption-text">CHƯA CÓ DỰ ÁN BÁO CÁO</div>
        <h2 class="subheading" style="margin-top: 6px;">Chưa có dự án nào để hiển thị bản xem trước PDF</h2>
        <p class="muted-text" style="max-width: 520px; margin: 8px auto 18px;">
          Hãy thêm Tài khoản Meta Ads vào kho quản lý và tạo dự án khách hàng đầu tiên để bắt đầu lập báo cáo PDF A4.
        </p>
        <div style="display: inline-flex; gap: 10px; flex-wrap: wrap; justify-content: center;">
          <button type="button" class="btn-primary" data-rs-action="open-add-project">
            ${icon("plus", 15)}
            <span>Tạo dự án mới</span>
          </button>
          <a href="/accounts" class="btn-ghost" data-route="/accounts">
            ${icon("users", 15)}
            <span>Mở Tài khoản &amp; Dự án</span>
          </a>
        </div>
      </div>
    </div>
  `;
}

export function renderPickerChecklistSection(project, uiState = {}) {
  const allGroups = project?.adGroups || [];
  const onlyActive = uiState.onlyActiveAds !== false;
  const searchQuery = String(uiState.searchQuery || "");
  const pickerMode = uiState.pickerMode === "direct_ad" ? "direct_ad" : "tree";

  const selectedForPdf = getReportSelectedAdGroups(allGroups, onlyActive);
  const tree = buildThreeTierPickerTree(allGroups, "");
  const adsetCount = tree.reduce((sum, c) => sum + (c.adsets?.length || 0), 0);

  const checklistHtml =
    allGroups.length === 0
      ? `<div class="picker-empty">Chưa có chiến dịch / nhóm quảng cáo nào trong dự án này.</div>`
      : buildPickerChecklistHtml(allGroups, {
          mode: pickerMode,
          onlyActive,
          searchQuery,
          expandedCampSet: uiState.expandedCampSet || new Set(),
          expandedAdSetSet: uiState.expandedAdSetSet || new Set()
        });

  return {
    checklistHtml,
    selectedCount: selectedForPdf.length,
    totalCount: allGroups.length,
    campCount: tree.length,
    adsetCount
  };
}

export function buildPdfOptionsFromUiState(uiState = {}) {
  return {
    pdfTheme: uiState.pdfTheme === "classic" ? "classic" : "modern",
    showCharts: uiState.showCharts !== false,
    reportRowLevel: uiState.reportRowLevel === "ad" ? "ad" : "adset",
    onlyActiveAds: uiState.onlyActiveAds !== false,
    showExtendedCols: uiState.showExtendedCols === true,
    showPage2: uiState.showPage2 !== false,
    showPage3: uiState.showPage3 !== false
  };
}

export function renderPdfPreviewHtml(project, accounts = [], uiState = {}) {
  if (!project) return "";
  const linkedAcc = (accounts || []).find((a) => a.id === project.accountId) || null;
  const opts = buildPdfOptionsFromUiState(uiState);
  return buildReportA4SheetHtml(
    {
      ...project,
      accountName: linkedAcc ? linkedAcc.name : project.accountId
    },
    opts
  );
}

export function renderApprovalSummaryHtml(project, accounts = [], uiState = {}) {
  if (!project) return "";
  const linkedAcc = (accounts || []).find((a) => a.id === project.accountId) || null;
  const opts = buildPdfOptionsFromUiState(uiState);
  const prep = prepareReportRowsAndDaily(project, opts);
  const selectedForPdf = prep.rows;
  const totals = prep.totals;
  const rowLevelLabel = prep.rowLevel === "ad" ? "quảng cáo lẻ" : "nhóm quảng cáo";
  const themeLabel =
    opts.pdfTheme === "classic"
      ? "Bản cũ — Xanh lá truyền thống"
      : "Bản mới — Seline Hiện đại";
  const chartsLabel = opts.showCharts ? "Có kèm 2 biểu đồ SVG" : "Ẩn biểu đồ";
  const genInfo =
    project.reportDate || project.reportTime
      ? `${project.reportTime || ""} · ${formatIsoToVNDate(project.reportDate || "")}`
      : `${getLocalTimeHM()} · ${formatIsoToVNDate(getLocalIsoDate())}`;

  const a4Html = renderPdfPreviewHtml(project, accounts, uiState);

  return `
    <div class="studio-approval-summary">
      <div><strong>Dự án báo cáo:</strong> ${escapeHtml(project.name)} (<span class="num">${selectedForPdf.length}</span> ${rowLevelLabel} được chọn in PDF)</div>
      <div><strong>Tiêu đề PDF:</strong> ${escapeHtml(project.reportTitle || "")} (<span class="num">${escapeHtml(project.dateRange || "")}</span>)</div>
      <div><strong>Thời điểm lập báo cáo:</strong> <span class="num">${escapeHtml(genInfo)}</span></div>
      <div><strong>Tài khoản Ads kết nối:</strong> ${escapeHtml(linkedAcc ? `${linkedAcc.name} (${linkedAcc.id})` : project.accountId || "—")}</div>
      <div><strong>Mẫu giao diện &amp; Biểu đồ:</strong> ${escapeHtml(themeLabel)} · ${escapeHtml(chartsLabel)}</div>
      <div class="num">
        <strong>Chỉ số tổng hợp:</strong> Chi phí <strong>${fmtVN(totals.spend)}đ</strong> · GMV <strong>${fmtVN(totals.gmv)}đ</strong> (ROAS ${totals.roas}x) · <strong>${fmtVN(totals.messages)}</strong> tin nhắn · CP/KQ TB <strong>${fmtVN(totals.cpr)}đ</strong> · CPC TB <strong>${fmtVN(totals.avgCpc)}đ</strong> · <strong>${fmtVN(totals.engagement)}</strong> tương tác · <strong>${fmtVN(totals.reach)}</strong> tiếp cận · <strong>${fmtVN(totals.impressions)}</strong> hiển thị
      </div>
      <div class="studio-approval-eval">
        <div><strong>1. KẾT QUẢ:</strong> ${escapeHtml(project.evaluation?.ketQua || "Chưa nhập")}</div>
        <div><strong>2. ĐÁNH GIÁ:</strong> ${escapeHtml(project.evaluation?.danhGia || "Chưa nhập")}</div>
        <div><strong>3. THỰC HIỆN TỐI ƯU:</strong> ${escapeHtml(project.evaluation?.toiUu || "Chưa nhập")}</div>
      </div>
    </div>
    <div class="pdf-a4-sheet" style="margin-top: 16px;">
      ${a4Html}
    </div>
  `;
}

export function renderReportStudioView({
  project,
  projects = [],
  accounts = [],
  uiState = {}
} = {}) {
  if (!project) {
    return renderReportStudioEmptyView();
  }

  const opts = buildPdfOptionsFromUiState(uiState);
  const linkedAcc = (accounts || []).find((a) => a.id === project.accountId) || null;
  const picker = renderPickerChecklistSection(project, uiState);
  const previewHtml = renderPdfPreviewHtml(project, accounts, uiState);

  const projectOptionsHtml = (projects || [])
    .map(
      (p) =>
        `<option value="${escapeHtml(p.id)}" ${p.id === project.id ? "selected" : ""}>${escapeHtml(p.name)} (${escapeHtml(p.dateRange || "—")})</option>`
    )
    .join("");

  const accountOptionsHtml =
    (accounts || []).length === 0
      ? `<option value="">-- Chưa có tài khoản Ads --</option>`
      : accounts
          .map(
            (a) =>
              `<option value="${escapeHtml(a.id)}" ${a.id === project.accountId ? "selected" : ""}>${escapeHtml(a.name)} — ${escapeHtml(a.id)}</option>`
          )
          .join("");

  const draftStatus = project.DraftStatus || "Bản nháp";
  const themeLabel =
    opts.pdfTheme === "classic"
      ? "Bản cũ — Xanh lá truyền thống"
      : "Bản mới — Seline Hiện đại";

  return `
    <div class="report-studio-module">
      <div class="section-header-row no-print">
        <div>
          <div class="caption-text">XUẤT BÁO CÁO PDF LẺ (REPORT STUDIO)</div>
          <h1 class="page-title" style="margin-top: 4px;">Report Studio — Chỉnh sửa &amp; Xuất PDF A4</h1>
          <p class="muted-text" style="margin-top: 6px;">
            Chỉnh thông tin kỳ báo cáo, chọn lọc 3 tầng Chiến dịch ▸ Nhóm QC ▸ Quảng cáo, nhận xét Admin và duyệt xuất PDF.
          </p>
        </div>
        <div class="studio-header-actions">
          <button type="button" class="btn-ghost" data-rs-action="open-report-picker">
            ${icon("calendar", 15)}
            <span>Chọn nhanh dự án &amp; giờ</span>
          </button>
          <button type="button" class="btn-ghost" data-rs-action="save-draft">
            ${icon("check", 15)}
            <span>Lưu bản nháp</span>
          </button>
          <button type="button" class="btn-primary" data-rs-action="approve-export">
            ${icon("printer", 15)}
            <span>Duyệt &amp; Xuất PDF</span>
          </button>
        </div>
      </div>

      <div class="studio-layout">
        <!-- LEFT SIDEBAR EDITOR -->
        <aside class="studio-editor-sidebar no-print">
          <!-- 1. Thông tin chung & Kỳ báo cáo -->
          <section class="studio-card">
            <div class="studio-card-header">
              <div class="studio-card-title">
                ${icon("file-text", 15)}
                <span>1. Thông tin báo cáo &amp; Kỳ thống kê</span>
              </div>
              <span id="draft-status-pill" class="status-tag cyan">${escapeHtml(draftStatus)}</span>
            </div>

            <div class="form-group">
              <label class="form-label" for="edit-report-project-select">
                <span>Dự án đang chỉnh sửa</span>
                <button type="button" class="btn-ghost btn-sm" style="height: 22px; padding: 0 8px; font-size: 11px;" data-rs-action="open-report-picker">Bộ chọn nhanh</button>
              </label>
              <div class="studio-project-row">
                <select id="edit-report-project-select" class="seline-select">
                  ${projectOptionsHtml}
                </select>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="edit-report-title">Tiêu đề trên đầu trang PDF</label>
              <input type="text" id="edit-report-title" class="seline-input" value="${escapeHtml(project.reportTitle || "")}" placeholder="VD: BÁO CÁO FACEBOOK ADS – TÊN DỰ ÁN" />
            </div>

            <div class="studio-section-box">
              <div class="studio-section-box-head">
                <span class="studio-section-box-title">Khoảng ngày &amp; giờ kỳ báo cáo</span>
              </div>
              <div class="studio-form-grid-2">
                <div>
                  <label class="studio-sub-label" for="edit-start-date">Từ ngày &amp; giờ</label>
                  <div class="studio-inline-datetime">
                    <input type="date" id="edit-start-date" class="seline-input num" value="${escapeHtml(project.startDate || getLocalIsoDate())}" />
                    <input type="time" id="edit-start-time" class="seline-input num" value="${escapeHtml(project.startTime || "00:00")}" />
                  </div>
                </div>
                <div>
                  <label class="studio-sub-label" for="edit-end-date">Đến ngày &amp; giờ</label>
                  <div class="studio-inline-datetime">
                    <input type="date" id="edit-end-date" class="seline-input num" value="${escapeHtml(project.endDate || getLocalIsoDate())}" />
                    <input type="time" id="edit-end-time" class="seline-input num" value="${escapeHtml(project.endTime || "23:59")}" />
                  </div>
                </div>
              </div>
              <div class="form-group" style="margin-bottom: 0;">
                <label class="studio-sub-label" for="edit-report-dates">Nhãn hiển thị kỳ báo cáo (trên PDF)</label>
                <input type="text" id="edit-report-dates" class="seline-input num" value="${escapeHtml(project.dateRange || "")}" placeholder="VD: 09/12/2026 00:00 – 15/12/2026 23:59" />
              </div>
            </div>

            <div class="studio-section-box">
              <div class="studio-section-box-head">
                <span class="studio-section-box-title">Thời điểm lập báo cáo</span>
                <button type="button" class="btn-ghost btn-sm" style="height: 24px; padding: 0 9px; font-size: 11px;" data-rs-action="set-now">
                  ${icon("clock", 12)}
                  <span>Hiện tại</span>
                </button>
              </div>
              <div class="studio-form-grid-2" style="margin-bottom: 0;">
                <div>
                  <label class="studio-sub-label" for="edit-report-gen-date">Ngày lập</label>
                  <input type="date" id="edit-report-gen-date" class="seline-input num" value="${escapeHtml(project.reportDate || getLocalIsoDate())}" />
                </div>
                <div>
                  <label class="studio-sub-label" for="edit-report-gen-time">Giờ lập</label>
                  <input type="time" id="edit-report-gen-time" class="seline-input num" value="${escapeHtml(project.reportTime || getLocalTimeHM())}" />
                </div>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="edit-linked-account">Tài khoản Meta Ads liên kết</label>
              <select id="edit-linked-account" class="seline-select">
                ${accountOptionsHtml}
              </select>
            </div>

            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="edit-vat-note">Ghi chú thuế VAT trên PDF</label>
              <input type="text" id="edit-vat-note" class="seline-input" value="${escapeHtml(project.vatNote || "Chi phí quảng cáo chưa gồm VAT 10%.")}" />
            </div>
          </section>

          <!-- 2. 3-Tier Picker -->
          <section class="studio-card">
            <div class="studio-card-header" style="margin-bottom: 8px;">
              <div class="studio-card-title">
                ${icon("layers", 15)}
                <span>2. Chọn Nhóm QC / Quảng cáo in PDF</span>
              </div>
              <span id="report-camp-selected-badge" class="status-tag num">${picker.selectedCount} in PDF / ${picker.totalCount} tổng</span>
            </div>

            <div class="studio-picker-meta-row num">
              <span>${picker.campCount} chiến dịch · ${picker.adsetCount} nhóm QC</span>
              <span>Chế độ bảng: ${opts.reportRowLevel === "ad" ? "Quảng cáo lẻ" : "Nhóm QC"}</span>
            </div>

            <div class="picker-mode-tabs">
              <button type="button" id="report-mode-btn-tree" class="picker-mode-btn ${uiState.pickerMode !== "direct_ad" ? "active" : ""}" data-rs-action="set-picker-mode" data-picker-mode="tree">
                Theo cây Nhóm QC ▸ QC con
              </button>
              <button type="button" id="report-mode-btn-direct_ad" class="picker-mode-btn ${uiState.pickerMode === "direct_ad" ? "active" : ""}" data-rs-action="set-picker-mode" data-picker-mode="direct_ad">
                Chọn trực tiếp Quảng cáo
              </button>
            </div>

            <div class="studio-search-wrap">
              <span class="studio-search-icon">${icon("search", 14)}</span>
              <input type="text" id="report-camp-search" class="seline-input studio-search-input" value="${escapeHtml(uiState.searchQuery || "")}" placeholder="Tìm chiến dịch, nhóm QC hoặc bài quảng cáo..." />
            </div>

            <div class="studio-picker-presets">
              <button type="button" class="studio-preset-btn" data-rs-action="picker-preset" data-preset="active">Chỉ đang hoạt động</button>
              <button type="button" class="studio-preset-btn" data-rs-action="picker-preset" data-preset="spend">Có chi tiêu</button>
              <button type="button" class="studio-preset-btn" data-rs-action="picker-preset" data-preset="all_visible">Chọn hết</button>
              <button type="button" class="studio-preset-btn" data-rs-action="picker-preset" data-preset="none_visible">Bỏ chọn</button>
            </div>

            <div id="report-campaigns-checklist" class="report-camp-checklist studio-checklist-scroll">
              ${picker.checklistHtml}
            </div>
          </section>

          <!-- 3. Admin Evaluation -->
          <section class="studio-card">
            <div class="studio-card-header">
              <div class="studio-card-title">
                ${icon("sparkles", 15)}
                <span>3. Nhận xét &amp; Tối ưu (Admin)</span>
              </div>
              <button type="button" class="btn-outline-cyan btn-sm" data-rs-action="auto-eval">
                ${icon("sparkles", 13)}
                <span>Tự động gợi ý</span>
              </button>
            </div>

            <div class="form-group">
              <label class="form-label" for="edit-eval-ketqua">1. KẾT QUẢ</label>
              <textarea id="edit-eval-ketqua" class="seline-textarea" placeholder="Nhập tóm tắt kết quả chiến dịch trong kỳ...">${escapeHtml(project.evaluation?.ketQua || "")}</textarea>
            </div>

            <div class="form-group">
              <label class="form-label" for="edit-eval-danhgia">2. ĐÁNH GIÁ</label>
              <textarea id="edit-eval-danhgia" class="seline-textarea" placeholder="Đánh giá nhóm/bài hiệu quả nhất, CP/KQ...">${escapeHtml(project.evaluation?.danhGia || "")}</textarea>
            </div>

            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="edit-eval-toiuu">3. THỰC HIỆN TỐI ƯU</label>
              <textarea id="edit-eval-toiuu" class="seline-textarea" placeholder="Đề xuất tắt nhóm kém, tăng ngân sách nhóm tốt...">${escapeHtml(project.evaluation?.toiUu || "")}</textarea>
            </div>
          </section>

          <!-- 4. PDF Theme & Configuration Controls -->
          <section class="studio-card">
            <div class="studio-card-header">
              <div class="studio-card-title">
                ${icon("sliders", 15)}
                <span>4. Cấu hình Giao diện &amp; Trang in PDF</span>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="select-pdf-theme">Giao diện PDF A4</label>
              <select id="select-pdf-theme" class="seline-select">
                <option value="modern" ${opts.pdfTheme === "modern" ? "selected" : ""}>Bản mới — Seline Hiện đại</option>
                <option value="classic" ${opts.pdfTheme === "classic" ? "selected" : ""}>Bản cũ — Xanh lá truyền thống</option>
              </select>
              <div class="studio-theme-pills">
                <button type="button" class="picker-mode-btn ${opts.pdfTheme === "modern" ? "active" : ""}" data-rs-action="set-pdf-theme" data-pdf-theme="modern">
                  Bản mới (Seline)
                </button>
                <button type="button" class="picker-mode-btn ${opts.pdfTheme === "classic" ? "active" : ""}" data-rs-action="set-pdf-theme" data-pdf-theme="classic">
                  Bản cũ (Xanh lá)
                </button>
              </div>
            </div>

            <div class="form-group" style="margin-bottom: 8px;">
              <label class="form-label" for="toggle-pdf-row-level">Cấp dòng bảng kết quả</label>
              <select id="toggle-pdf-row-level" class="seline-select">
                <option value="adset" ${opts.reportRowLevel === "adset" ? "selected" : ""}>Gom theo Nhóm quảng cáo (Ad Set)</option>
                <option value="ad" ${opts.reportRowLevel === "ad" ? "selected" : ""}>Chi tiết từng Quảng cáo lẻ (Ad)</option>
              </select>
            </div>

            <div class="studio-checkbox-list">
              <label class="studio-check-row">
                <input type="checkbox" id="toggle-pdf-show-charts" ${opts.showCharts ? "checked" : ""} />
                <span>Bao gồm khối Biểu đồ phân tích hiệu quả (2 biểu đồ vector SVG)</span>
              </label>
              <label class="studio-check-row">
                <input type="checkbox" id="toggle-pdf-active-only" ${opts.onlyActiveAds ? "checked" : ""} />
                <span>Chỉ hiện quảng cáo đang hoạt động / có chi tiêu</span>
              </label>
              <label class="studio-check-row">
                <input type="checkbox" id="toggle-pdf-extended-cols" ${opts.showExtendedCols ? "checked" : ""} />
                <span>Hiển thị cột mở rộng (Tên chiến dịch, CPC, GMV)</span>
              </label>
              <label class="studio-check-row">
                <input type="checkbox" id="toggle-page2-meta" ${opts.showPage2 ? "checked" : ""} />
                <span>Bao gồm Trang 2 (Bảng kiểu Meta Ads Manager)</span>
              </label>
              <label class="studio-check-row">
                <input type="checkbox" id="toggle-page3-daily" ${opts.showPage3 ? "checked" : ""} />
                <span>Bao gồm Trang 3 (Số liệu hàng ngày)</span>
              </label>
            </div>
          </section>

          <!-- Sidebar Footer Actions -->
          <div class="studio-card studio-action-footer">
            <button type="button" class="btn-ghost" data-rs-action="save-draft">
              ${icon("check", 15)}
              <span>Lưu bản nháp</span>
            </button>
            <button type="button" class="btn-outline-cyan" data-rs-action="approve-export">
              ${icon("eye", 15)}
              <span>Xem &amp; Duyệt xuất PDF</span>
            </button>
          </div>
        </aside>

        <!-- RIGHT LIVE A4 PREVIEW -->
        <section class="studio-preview-column">
          <div class="pdf-toolbar-controls no-print">
            <div class="pdf-toolbar-meta">
              <span class="status-tag">
                ${icon("eye", 13)}
                <span>Xem trước A4 trực tiếp</span>
              </span>
              <span id="preview-account-indicator" class="muted-text">
                ${linkedAcc ? `Tài khoản Ads: ${escapeHtml(linkedAcc.name)} (${escapeHtml(linkedAcc.id)})` : "Chưa nối tài khoản"}
              </span>
              <span id="preview-theme-badge" class="status-tag">${escapeHtml(themeLabel)}</span>
              <span id="preview-charts-badge" class="status-tag ${opts.showCharts ? "ok" : ""}">
                ${opts.showCharts ? "Kèm biểu đồ phân tích" : "Không kèm biểu đồ"}
              </span>
            </div>
            <button type="button" class="btn-ghost btn-sm" data-rs-action="quick-print">
              ${icon("printer", 13)}
              <span>In nhanh (Ctrl+P)</span>
            </button>
          </div>

          <div class="pdf-preview-shell">
            <div id="pdf-printable-area" class="pdf-a4-sheet">
              ${previewHtml}
            </div>
          </div>
        </section>
      </div>
    </div>
  `;
}
