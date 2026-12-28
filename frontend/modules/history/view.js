/**
 * Pure Seline Editorial HTML view builders for /history:
 * - Unified single card with 3 tabs + #history-search-input filter
 * - Subtle bottom SQLite storage bar
 * - Zero .caption-text, zero raw schema dumps, <= 1 icon (empty state only).
 */

import { escapeHtml, fmtVN } from "../../core/format.js";
import { computeTotalsFromAdGroups } from "../../shared/adgroups.js";
import { icon } from "../../shared/icons.js";

export const HISTORY_TABS = [
  { id: "reports", label: "Báo cáo PDF đã xuất" },
  { id: "snapshots", label: "Bản chụp dữ liệu quét (Snapshots)" },
  { id: "logs", label: "Nhật ký đồng bộ" }
];

function truncateSnippet(text, maxLen = 78) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).trimEnd()}…`;
}

function resolveReportTotals(rep) {
  const t = rep?.totals;
  if (t && (t.spend !== undefined || t.messages !== undefined)) {
    return {
      spend: Number(t.spend) || 0,
      messages: Number(t.messages) || 0
    };
  }
  const fallback = computeTotalsFromAdGroups(rep?.adGroups || []);
  return {
    spend: fallback.spend,
    messages: fallback.messages
  };
}

function getSyncLogMeta(logType) {
  const type = String(logType || "").toLowerCase();
  if (type === "error") {
    return { dotClass: "error", tagClass: "err", label: "Lỗi" };
  }
  if (type === "auto") {
    return { dotClass: "auto", tagClass: "ok", label: "Tự động" };
  }
  if (type === "csv") {
    return { dotClass: "csv", tagClass: "warn", label: "Nhập tệp" };
  }
  if (type === "manual") {
    return { dotClass: "manual", tagClass: "cyan", label: "Thủ công" };
  }
  return { dotClass: "", tagClass: "", label: "Hệ thống" };
}

function renderHistoryEmptyState({ title, description, actionHtml = "" }) {
  return `
    <div class="py-12 px-6 text-center flex flex-col items-center">
      <div class="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-slate-800 mb-3">
        ${icon("archive", 22)}
      </div>
      <h2 class="text-[15px] font-semibold text-slate-800">${escapeHtml(title)}</h2>
      <p class="text-[13px] text-stone-500 max-w-[480px] mt-1.5 mb-4">${escapeHtml(description)}</p>
      ${actionHtml}
    </div>
  `;
}

function matchesHistoryQuery(query, fields = []) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => String(f || "").toLowerCase().includes(q));
}

function renderPrintedReportsTab(reports = [], searchQuery = "") {
  const filtered = (reports || []).filter((rep) =>
    matchesHistoryQuery(searchQuery, [
      rep.projectName,
      rep.reportTitle,
      rep.dateRange,
      rep.accountName,
      rep.accountId
    ])
  );

  if (filtered.length === 0) {
    return renderHistoryEmptyState({
      title: searchQuery ? "Không tìm thấy báo cáo PDF phù hợp" : "Chưa có báo cáo PDF nào được lưu",
      description: searchQuery
        ? "Thử thay đổi từ khóa tìm kiếm theo tên dự án hoặc tiêu đề báo cáo."
        : "Khi bạn duyệt và xuất PDF ở mục Xuất PDF hoặc Báo cáo hàng loạt, hồ sơ báo cáo sẽ tự động lưu tại đây để xem lại hoặc in lại.",
      actionHtml: searchQuery
        ? ""
        : `<button type="button" class="btn-ghost btn-sm" data-history-action="go-reports">Mở trang Xuất PDF</button>`
    });
  }

  const rowsHtml = filtered
    .map((rep, idx) => {
      const totals = resolveReportTotals(rep);
      const evalObj = rep.evaluation || {};
      const snippetRaw = evalObj.ketQua || evalObj.danhGia || evalObj.toiUu || "";
      const snippet = truncateSnippet(snippetRaw, 78);
      const themeLabel = rep.pdfTheme === "classic" ? "Bản cũ" : "Seline mới";
      const subParts = [
        rep.dateRange ? `Kỳ: ${rep.dateRange}` : "",
        rep.projectName || "",
        themeLabel
      ].filter(Boolean);

      return `
        <tr>
          <td class="num whitespace-nowrap">
            <div class="history-title-main">PDF #${filtered.length - idx}</div>
            <div class="history-sub-meta">${escapeHtml(rep.exportedAt || "—")}</div>
          </td>
          <td>
            <div class="history-title-main">${escapeHtml(rep.reportTitle || rep.projectName || "Báo cáo Facebook Ads")}</div>
            <div class="history-sub-meta num">${escapeHtml(subParts.join(" · "))}</div>
          </td>
          <td class="history-snippet-cell">
            ${
              snippet
                ? `<span>${escapeHtml(snippet)}</span>`
                : `<span class="text-stone-400">Chưa có tóm tắt nhận xét</span>`
            }
          </td>
          <td class="text-right num whitespace-nowrap">
            <div class="history-title-main font-semibold">${fmtVN(totals.spend)}đ</div>
            <div class="history-sub-meta">${fmtVN(totals.messages)} tin nhắn</div>
          </td>
          <td class="text-right">
            <div class="history-row-actions">
              <button type="button" class="btn-ghost btn-sm" data-history-action="preview-report" data-report-id="${escapeHtml(rep.id)}">Xem A4</button>
              <button type="button" class="btn-ghost btn-sm" data-history-action="download-report" data-report-id="${escapeHtml(rep.id)}" title="Tải thẳng file PDF">Tải PDF</button>
              <button type="button" class="btn-ghost btn-sm" data-history-action="print-report" data-report-id="${escapeHtml(rep.id)}" title="In nhanh báo cáo này">In lại</button>
              <button type="button" class="btn-ghost btn-sm" data-history-action="open-in-reports" data-report-id="${escapeHtml(rep.id)}">Mở Studio</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <div class="table-wrapper border-0 rounded-none">
      <table class="seline-table">
        <thead>
          <tr>
            <th>Ngày xuất</th>
            <th>Tiêu đề &amp; Kỳ báo cáo</th>
            <th>Tóm tắt nhận xét Admin</th>
            <th class="text-right">Chi phí / Tin nhắn</th>
            <th class="text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}

function renderScanSnapshotsTab(snapshots = [], searchQuery = "") {
  const filtered = (snapshots || []).filter((snap) =>
    matchesHistoryQuery(searchQuery, [
      snap.projectName,
      snap.accountName,
      snap.accountId,
      snap.dateRange,
      snap.scannedAt
    ])
  );

  if (filtered.length === 0) {
    return renderHistoryEmptyState({
      title: searchQuery ? "Không tìm thấy bản chụp phù hợp" : "Chưa có bản chụp dữ liệu nào",
      description: searchQuery
        ? "Thử thay đổi từ khóa tìm kiếm theo tên dự án hoặc tài khoản Ads."
        : "Mỗi khi bạn nhấn Cập nhật số liệu trên Tổng quan hoặc Chi tiết dự án, hệ thống sẽ tự động lưu 1 bản chụp vào đây để đối chiếu hoặc khôi phục.",
      actionHtml: searchQuery
        ? ""
        : `<button type="button" class="btn-ghost btn-sm" data-history-action="go-dashboard">Đi tới Tổng quan</button>`
    });
  }

  const rowsHtml = filtered
    .map((snap, idx) => {
      const adGroupCount = Array.isArray(snap.adGroups) ? snap.adGroups.length : 0;
      const spend = Number(snap.totals?.spend) || 0;
      const messages = Number(snap.totals?.messages) || 0;
      const gmv = Number(snap.totals?.gmv) || 0;
      const accLabel = snap.accountName
        ? `${snap.accountName} (${snap.accountId || ""})`
        : snap.accountId || "—";

      return `
        <tr>
          <td class="num whitespace-nowrap">
            <div class="history-title-main">#${filtered.length - idx} · ${escapeHtml(snap.scannedAt || "—")}</div>
            <div class="history-sub-meta">${fmtVN(adGroupCount)} dòng quảng cáo</div>
          </td>
          <td>
            <div class="history-title-main">${escapeHtml(snap.projectName || "Dự án")}</div>
            <div class="history-sub-meta">${escapeHtml(accLabel)}</div>
          </td>
          <td class="num">${escapeHtml(snap.dateRange || "—")}</td>
          <td class="text-right num whitespace-nowrap">
            <div class="history-title-main font-semibold">${fmtVN(spend)}đ</div>
            <div class="history-sub-meta">${fmtVN(messages)} tin nhắn · GMV ${fmtVN(gmv)}đ</div>
          </td>
          <td class="text-right">
            <button type="button" class="btn-ghost btn-sm" data-history-action="restore-snapshot" data-snapshot-id="${escapeHtml(snap.id)}">Khôi phục</button>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <div class="table-wrapper border-0 rounded-none">
      <table class="seline-table">
        <thead>
          <tr>
            <th>Thời điểm chụp</th>
            <th>Dự án &amp; Tài khoản Ads</th>
            <th>Kỳ dữ liệu</th>
            <th class="text-right">Chi phí / Tin nhắn / GMV</th>
            <th class="text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}

function renderSyncLogsTab(syncLogs = [], searchQuery = "") {
  const filtered = (syncLogs || []).filter((log) =>
    matchesHistoryQuery(searchQuery, [log?.message, log?.time, log?.type])
  );

  if (filtered.length === 0) {
    return renderHistoryEmptyState({
      title: searchQuery ? "Không tìm thấy nhật ký phù hợp" : "Chưa có nhật ký hoạt động",
      description: searchQuery
        ? "Thử thay đổi từ khóa tìm kiếm theo tên dự án hoặc nội dung thông báo."
        : "Các sự kiện quét số liệu thủ công, tự động, nhập tệp CSV hoặc lỗi kết nối sẽ được ghi nhận theo trình tự thời gian tại đây."
    });
  }

  const itemsHtml = filtered
    .map((log) => {
      const meta = getSyncLogMeta(log?.type);
      const tagHtml = meta.tagClass
        ? `<span class="status-tag ${meta.tagClass}">${escapeHtml(meta.label)}</span>`
        : `<span class="status-tag">${escapeHtml(meta.label)}</span>`;
      return `
        <div class="history-log-item">
          <div class="history-log-left">
            <span class="history-log-dot-wrap" aria-hidden="true">
              <span class="history-log-dot ${meta.dotClass}"></span>
            </span>
            <div class="history-log-body">
              <div class="history-log-msg">${escapeHtml(log?.message || "—")}</div>
            </div>
          </div>
          <div class="history-log-right">
            ${tagHtml}
            <span class="history-log-time">${escapeHtml(log?.time || "—")}</span>
          </div>
        </div>
      `;
    })
    .join("");

  return `<div class="history-log-list">${itemsHtml}</div>`;
}

export function renderHistoryTabContent({
  activeTab = "reports",
  printedReports = [],
  scanSnapshots = [],
  syncLogs = [],
  searchQuery = ""
} = {}) {
  if (activeTab === "snapshots") {
    return renderScanSnapshotsTab(scanSnapshots, searchQuery);
  }
  if (activeTab === "logs") {
    return renderSyncLogsTab(syncLogs, searchQuery);
  }
  return renderPrintedReportsTab(printedReports, searchQuery);
}

export function renderHistoryView({
  activeTab = "reports",
  printedReports = [],
  scanSnapshots = [],
  syncLogs = [],
  searchQuery = "",
  dbStats = null,
  isRefreshingStats = false,
  isResetting = false
} = {}) {
  const validTab = HISTORY_TABS.some((t) => t.id === activeTab) ? activeTab : "reports";
  const counts = {
    reports: printedReports.length,
    snapshots: scanSnapshots.length,
    logs: syncLogs.length
  };

  const tabsHtml = HISTORY_TABS.map(
    (t) => `
      <button
        type="button"
        class="tab-pill ${validTab === t.id ? "active" : ""}"
        data-history-tab="${t.id}"
        aria-pressed="${validTab === t.id ? "true" : "false"}"
      >
        <span>${escapeHtml(t.label)}</span>
        <span class="history-tab-count">${fmtVN(counts[t.id] || 0)}</span>
      </button>
    `
  ).join("");

  const activeContentHtml = renderHistoryTabContent({
    activeTab: validTab,
    printedReports,
    scanSnapshots,
    syncLogs,
    searchQuery
  });

  const rawSize = Number(dbStats?.sizeKB);
  const sizeText = Number.isFinite(rawSize)
    ? `${String(Number(rawSize.toFixed(1))).replace(".", ",")} KB`
    : "0 KB";
  const snapCount = fmtVN(scanSnapshots.length);
  const repCount = fmtVN(printedReports.length);

  return `
    <div class="history-module flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-[20px] font-semibold text-slate-800 leading-tight">Lịch sử &amp; Bản lưu</h1>
          <p class="text-[13px] text-stone-500 mt-1">
            Xem lại báo cáo PDF đã xuất, khôi phục bản chụp số liệu quét và kiểm tra nhật ký đồng bộ.
          </p>
        </div>
        <div>
          <button type="button" class="btn-ghost" data-history-action="go-reports">Đi tới Xuất PDF</button>
        </div>
      </div>

      <!-- Unified Single Card: 3 Tabs + Search Filter + Table/Log Content -->
      <section class="flat-card shadowless p-0 overflow-hidden">
        <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-stone-200 bg-white">
          <div class="tab-pill-group" role="tablist" aria-label="Phân mục lịch sử">
            ${tabsHtml}
          </div>
          <div class="w-full sm:w-[260px]">
            <input
              type="search"
              id="history-search-input"
              class="seline-input text-[14px]"
              value="${escapeHtml(searchQuery)}"
              placeholder="Lọc theo tên dự án, tiêu đề..."
              aria-label="Lọc lịch sử theo tên dự án"
            />
          </div>
        </div>

        <div id="history-tab-panel" aria-live="polite">
          ${activeContentHtml}
        </div>
      </section>

      <div class="history-storage-bar">
        <div class="history-storage-info">
          <span class="status-dot ok" aria-hidden="true"></span>
          <span>
            <strong>Lưu trữ cục bộ SQLite</strong> · ${escapeHtml(sizeText)} · ${snapCount} bản chụp · ${repCount} báo cáo
          </span>
        </div>
        <div class="history-storage-actions">
          <button
            type="button"
            class="btn-ghost btn-sm ${isRefreshingStats ? "spinning" : ""}"
            data-history-action="refresh-stats"
            ${isRefreshingStats ? "disabled" : ""}
          >
            ${isRefreshingStats ? "Đang làm mới..." : "Làm mới"}
          </button>
          <button
            type="button"
            class="btn-ghost btn-sm history-danger-btn"
            data-history-action="reset-data"
            ${isResetting ? "disabled" : ""}
          >
            ${isResetting ? "Đang đặt lại..." : "Đặt lại dữ liệu"}
          </button>
        </div>
      </div>
    </div>
  `;
}
