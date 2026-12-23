/**
 * Pure Seline Editorial HTML view builders for /history:
 * - Tab 1: Printed PDF Reports (printedReports)
 * - Tab 2: Scan Snapshots (scanSnapshots)
 * - Tab 3: Sync Logs (syncLogs)
 * - Bottom Compact SQLite Storage Bar
 * Zero structural emojis; zero raw SQL table schema exposure.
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

function renderPrintedReportsTab(reports = []) {
  if (!reports || reports.length === 0) {
    return `
      <div class="empty-state-card">
        <div class="caption-text">KHO BÁO CÁO PDF ĐÃ XUẤT</div>
        <h2 class="subheading" style="margin-top: 6px;">Chưa có báo cáo PDF nào được lưu</h2>
        <p class="muted-text" style="max-width: 480px; margin: 8px auto 16px;">
          Khi bạn duyệt và xuất PDF ở mục Xuất PDF hoặc Báo cáo hàng loạt, hồ sơ báo cáo sẽ tự động lưu tại đây để xem lại hoặc in lại bất kỳ lúc nào.
        </p>
        <button type="button" class="btn-ghost btn-sm" data-history-action="go-reports">
          ${icon("file-text", 14)}
          <span>Mở trang Xuất PDF</span>
        </button>
      </div>
    `;
  }

  const rowsHtml = reports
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
          <td class="num" style="white-space: nowrap;">
            <div class="history-title-main">PDF #${reports.length - idx}</div>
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
                : `<span class="muted-text">Chưa có tóm tắt nhận xét</span>`
            }
          </td>
          <td class="text-right num" style="white-space: nowrap;">
            <div class="history-title-main" style="font-weight: 600;">${fmtVN(totals.spend)}đ</div>
            <div class="history-sub-meta">${fmtVN(totals.messages)} tin nhắn</div>
          </td>
          <td class="text-right">
            <div class="history-row-actions">
              <button type="button" class="btn-ghost btn-sm" data-history-action="preview-report" data-report-id="${escapeHtml(rep.id)}">
                ${icon("eye", 13)}
                <span>Xem &amp; In lại PDF</span>
              </button>
              <button type="button" class="btn-ghost btn-sm" data-history-action="print-report" data-report-id="${escapeHtml(rep.id)}" title="In nhanh báo cáo này">
                ${icon("printer", 13)}
                <span>In</span>
              </button>
              <button type="button" class="btn-ghost btn-sm" data-history-action="open-in-reports" data-report-id="${escapeHtml(rep.id)}">
                ${icon("file-text", 13)}
                <span>Mở trong Xuất PDF</span>
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <div class="flat-card shadowless history-panel-card">
      <div class="history-panel-header">
        <div>
          <h2 class="subheading">Báo cáo PDF đã xuất (${reports.length})</h2>
          <div class="muted-text">Xem trước bản A4 theo đúng giao diện đã chọn, in lại PDF hoặc mở lại trong Studio.</div>
        </div>
      </div>
      <div class="table-wrapper" style="border: none; border-radius: 0;">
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
    </div>
  `;
}

function renderScanSnapshotsTab(snapshots = []) {
  if (!snapshots || snapshots.length === 0) {
    return `
      <div class="empty-state-card">
        <div class="caption-text">BẢN CHỤP DỮ LIỆU QUÉT</div>
        <h2 class="subheading" style="margin-top: 6px;">Chưa có bản chụp dữ liệu nào</h2>
        <p class="muted-text" style="max-width: 480px; margin: 8px auto 16px;">
          Mỗi khi bạn nhấn Cập nhật số liệu trên Tổng quan hoặc Chi tiết dự án, hệ thống sẽ tự động đóng băng 1 bản chụp vào đây để đối chiếu hoặc khôi phục khi cần.
        </p>
        <button type="button" class="btn-ghost btn-sm" data-history-action="go-dashboard">
          ${icon("dashboard", 14)}
          <span>Đi tới Tổng quan</span>
        </button>
      </div>
    `;
  }

  const rowsHtml = snapshots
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
          <td class="num" style="white-space: nowrap;">
            <div class="history-title-main">#${snapshots.length - idx} · ${escapeHtml(snap.scannedAt || "—")}</div>
            <div class="history-sub-meta">${fmtVN(adGroupCount)} dòng quảng cáo</div>
          </td>
          <td>
            <div class="history-title-main">${escapeHtml(snap.projectName || "Dự án")}</div>
            <div class="history-sub-meta">${escapeHtml(accLabel)}</div>
          </td>
          <td class="num">${escapeHtml(snap.dateRange || "—")}</td>
          <td class="text-right num" style="white-space: nowrap;">
            <div class="history-title-main" style="font-weight: 600;">${fmtVN(spend)}đ</div>
            <div class="history-sub-meta">${fmtVN(messages)} tin nhắn · GMV ${fmtVN(gmv)}đ</div>
          </td>
          <td class="text-right">
            <button type="button" class="btn-ghost btn-sm" data-history-action="restore-snapshot" data-snapshot-id="${escapeHtml(snap.id)}">
              ${icon("refresh", 13)}
              <span>Khôi phục dữ liệu</span>
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <div class="flat-card shadowless history-panel-card">
      <div class="history-panel-header">
        <div>
          <h2 class="subheading">Bản chụp dữ liệu quét (${snapshots.length})</h2>
          <div class="muted-text">Khôi phục lại số liệu quảng cáo đã quét trước đó cho đúng dự án mà không cần quét lại Meta Ads.</div>
        </div>
      </div>
      <div class="table-wrapper" style="border: none; border-radius: 0;">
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
    </div>
  `;
}

function renderSyncLogsTab(syncLogs = []) {
  if (!syncLogs || syncLogs.length === 0) {
    return `
      <div class="empty-state-card">
        <div class="caption-text">NHẬT KÝ ĐỒNG BỘ</div>
        <h2 class="subheading" style="margin-top: 6px;">Chưa có nhật ký hoạt động</h2>
        <p class="muted-text" style="max-width: 460px; margin: 8px auto 0;">
          Các sự kiện quét số liệu thủ công, tự động, nhập tệp CSV hoặc lỗi kết nối sẽ được ghi nhận theo trình tự thời gian tại đây.
        </p>
      </div>
    `;
  }

  const itemsHtml = syncLogs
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

  return `
    <div class="flat-card shadowless history-panel-card">
      <div class="history-panel-header">
        <div>
          <h2 class="subheading">Nhật ký đồng bộ (${syncLogs.length})</h2>
          <div class="muted-text">Theo dõi lịch sử quét dữ liệu, nhập tệp và cảnh báo phiên kết nối.</div>
        </div>
      </div>
      <div class="history-log-list">
        ${itemsHtml}
      </div>
    </div>
  `;
}

export function renderHistoryView({
  activeTab = "reports",
  printedReports = [],
  scanSnapshots = [],
  syncLogs = [],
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

  let activeContentHtml = "";
  if (validTab === "snapshots") {
    activeContentHtml = renderScanSnapshotsTab(scanSnapshots);
  } else if (validTab === "logs") {
    activeContentHtml = renderSyncLogsTab(syncLogs);
  } else {
    activeContentHtml = renderPrintedReportsTab(printedReports);
  }

  const rawSize = Number(dbStats?.sizeKB);
  const sizeText = Number.isFinite(rawSize)
    ? `${String(Number(rawSize.toFixed(1))).replace(".", ",")} KB`
    : "0 KB";
  const snapCount = fmtVN(scanSnapshots.length);
  const repCount = fmtVN(printedReports.length);

  return `
    <div class="history-module">
      <div class="section-header-row" style="margin-bottom: 4px;">
        <div>
          <div class="caption-text">LỊCH SỬ HOẠT ĐỘNG &amp; LƯU TRỮ</div>
          <h1 class="page-title" style="margin-top: 4px;">Lịch sử &amp; Bản lưu</h1>
          <p class="muted-text" style="margin-top: 6px;">
            Xem lại báo cáo PDF đã xuất, khôi phục bản chụp số liệu quét và kiểm tra nhật ký đồng bộ.
          </p>
        </div>
        <div>
          <button type="button" class="btn-primary" data-history-action="go-reports">
            ${icon("file-text", 15)}
            <span>Đi tới Xuất PDF</span>
          </button>
        </div>
      </div>

      <div class="history-tabs-bar">
        <div class="tab-pill-group" role="tablist" aria-label="Phân mục lịch sử">
          ${tabsHtml}
        </div>
      </div>

      <section aria-live="polite">
        ${activeContentHtml}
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
            ${icon("refresh", 13)}
            <span>${isRefreshingStats ? "Đang làm mới..." : "Làm mới"}</span>
          </button>
          <button
            type="button"
            class="btn-ghost btn-sm history-danger-btn"
            data-history-action="reset-data"
            ${isResetting ? "disabled" : ""}
          >
            ${icon("trash", 13)}
            <span>${isResetting ? "Đang đặt lại..." : "Đặt lại dữ liệu"}</span>
          </button>
        </div>
      </div>
    </div>
  `;
}
