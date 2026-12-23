/**
 * Pure Seline HTML view builders for /accounts (Accounts Pool, Project Mapping, 3-Step Cookie Guide).
 * Zero structural emojis; tabular-nums applied on all numerical cells.
 */

import { escapeHtml, fmtVN } from "../../core/format.js";
import { computeTotalsFromAdGroups } from "../../shared/adgroups.js";
import { icon } from "../../shared/icons.js";

function renderAccountCardsHtml(accounts, projects, testingAccountIds = new Set()) {
  if (!accounts || accounts.length === 0) {
    return `
      <div class="empty-state-card" style="grid-column: 1 / -1;">
        <div class="caption-text">KHO TÀI KHOẢN META ADS</div>
        <h3 class="subheading" style="margin-top: 6px;">Kho tài khoản Ads đang trống (0 tài khoản)</h3>
        <p class="muted-text" style="max-width: 520px; margin: 8px auto 16px;">
          Hãy thêm tài khoản Ads bằng chuỗi Cookie (<code>c_user=...; xs=...</code>) hoặc Access Token <code>EAAG</code>. Bạn có thể quản lý nhiều tài khoản độc lập trước khi tạo dự án.
        </p>
        <button type="button" class="btn-outline-cyan" data-acc-action="open-add-account">
          ${icon("plus", 15)}
          <span>Thêm Tài khoản Ads đầu tiên</span>
        </button>
      </div>
    `;
  }

  return accounts
    .map((acc) => {
      const linkedProjects = (projects || []).filter((p) => p.accountId === acc.id);
      const isHealthy = acc.status === "active";
      const isExpired = acc.status === "expired" || acc.status === "warning";
      const isTesting = testingAccountIds.has(acc.id);
      const hasLinkedProjects = linkedProjects.length > 0;

      const authBadge =
        acc.authMethod === "cookie"
          ? `<span class="status-tag">Session Cookie (c_user/xs)</span>`
          : `<span class="status-tag">OAuth / Access Token</span>`;

      const statusPillHtml = isHealthy
        ? `<span class="status-tag ok"><span class="status-dot ok" aria-hidden="true"></span><span>Kết nối ổn định</span></span>`
        : `<span class="status-tag err"><span class="status-dot err" aria-hidden="true"></span><span>Cookie / Token hết hạn</span></span>`;

      const linkedHtml = hasLinkedProjects
        ? linkedProjects
            .map(
              (p) =>
                `<button type="button" class="project-chip-btn" data-acc-action="open-project" data-project-id="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>`
            )
            .join("")
        : `<span class="muted-text">Độc lập (Chưa nối dự án)</span>`;

      return `
        <article class="flat-card shadowless account-card ${isExpired ? "account-card-expired" : ""}">
          <div class="account-card-top">
            <div style="min-width: 0;">
              <div class="caption-text">${escapeHtml(acc.platform || "Meta Ads")} · ID: ${escapeHtml(acc.id)}</div>
              <h3 class="subheading truncate" style="margin-top: 2px;">${escapeHtml(acc.name)}</h3>
            </div>
            ${statusPillHtml}
          </div>

          <div class="account-tags-row">
            ${authBadge}
            <span class="status-tag">BM: ${escapeHtml(acc.bmName || "Tài khoản Cá nhân / BM")}</span>
            <span class="status-tag num">Điểm cơ hội: ${acc.opportunityScore ?? 100}/100</span>
            <code class="account-cookie-preview">${escapeHtml(acc.cookiePreview || "Đã xác thực phiên")}</code>
          </div>

          <div class="account-meta-strip">
            <div>
              <div class="caption-text">QUYỀN &amp; TIỀN TỆ</div>
              <div class="account-meta-val">${escapeHtml(acc.role || "Quản trị viên")} · ${escapeHtml(acc.currency || "VND")}</div>
            </div>
            <div>
              <div class="caption-text">NGƯỠNG NGÂN SÁCH / NGÀY</div>
              <div class="account-meta-val num">${fmtVN(acc.dailyLimit)}đ</div>
            </div>
            <div>
              <div class="caption-text">CẬP NHẬT LẦN CUỐI</div>
              <div class="account-meta-val num">${escapeHtml(acc.lastChecked || "Vừa thêm")}</div>
            </div>
          </div>

          <div class="account-card-footer">
            <div class="account-linked-list">
              <span class="muted-text">Dự án nối (${linkedProjects.length}):</span>
              ${linkedHtml}
            </div>
            <div class="account-card-actions">
              <button type="button" class="btn-outline-cyan btn-sm ${isTesting ? "spinning" : ""}" data-acc-action="test-connection" data-account-id="${escapeHtml(acc.id)}" ${isTesting ? "disabled" : ""}>
                ${icon("refresh", 13)}
                <span>${isTesting ? "Đang kiểm tra..." : "Kiểm tra kết nối"}</span>
              </button>
              <button type="button" class="btn-ghost btn-sm" data-acc-action="renew-cookie" data-account-id="${escapeHtml(acc.id)}">
                ${icon("key", 13)}
                <span>Gia hạn Cookie / Token</span>
              </button>
              <button type="button" class="btn-ghost btn-sm" data-acc-action="create-project-with-account" data-account-id="${escapeHtml(acc.id)}">
                ${icon("plus", 13)}
                <span>Tạo dự án</span>
              </button>
              <button type="button" class="btn-danger-ghost btn-sm" data-acc-action="delete-account" data-account-id="${escapeHtml(acc.id)}" title="${hasLinkedProjects ? "Cần gỡ hoặc đổi tài khoản của các dự án liên kết trước khi xóa" : "Xóa tài khoản khỏi kho"}">
                ${icon("trash", 13)}
                <span>Xóa</span>
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderProjectsMappingRowsHtml(projects, accounts) {
  if (!projects || projects.length === 0) {
    return `
      <tr>
        <td colspan="7" class="text-center" style="padding: 28px; color: var(--color-warm-gray);">
          Chưa có dự án nào. Hãy thêm Tài khoản Ads vào kho rồi nhấn <strong>Tạo dự án mới</strong> để khởi tạo dự án.
        </td>
      </tr>
    `;
  }

  return projects
    .map((p) => {
      const totals = computeTotalsFromAdGroups(p.adGroups || []);
      const acc = (accounts || []).find((a) => a.id === p.accountId);
      const optionsHtml = (accounts || [])
        .map(
          (a) =>
            `<option value="${escapeHtml(a.id)}" ${a.id === p.accountId ? "selected" : ""}>${escapeHtml(a.name)} (${escapeHtml(a.id)})</option>`
        )
        .join("");

      const authTag = acc
        ? `<span class="status-tag">${acc.authMethod === "cookie" ? "Cookie Session" : "OAuth / Token"}</span>`
        : `<span class="status-tag err">Chưa nối TK</span>`;

      return `
        <tr>
          <td>
            <button type="button" class="project-chip-btn" data-acc-action="open-project" data-project-id="${escapeHtml(p.id)}">
              ${icon("folder", 12)}
              <span>${escapeHtml(p.name)}</span>
            </button>
            <div class="muted-text" style="margin-top: 3px;">${escapeHtml(p.reportTitle || "")}</div>
          </td>
          <td class="num">${escapeHtml(p.dateRange || "—")}</td>
          <td>
            <select class="seline-select" style="min-width: 210px;" data-acc-action="change-project-account" data-project-id="${escapeHtml(p.id)}" aria-label="Tài khoản Ads nối với ${escapeHtml(p.name)}">
              ${optionsHtml || `<option value="">-- Không có TK Ads --</option>`}
            </select>
          </td>
          <td>${authTag}</td>
          <td class="text-right num">${fmtVN(totals.gmv)}đ</td>
          <td class="text-right num" style="font-weight: 600;">${fmtVN(totals.spend)}đ</td>
          <td class="text-right">
            <div style="display: inline-flex; gap: 6px; flex-wrap: nowrap;">
              <button type="button" class="btn-ghost btn-sm" data-acc-action="open-project" data-project-id="${escapeHtml(p.id)}">
                ${icon("eye", 13)}
                <span>Chi tiết</span>
              </button>
              <button type="button" class="btn-outline-cyan btn-sm" data-acc-action="open-reports" data-project-id="${escapeHtml(p.id)}">
                ${icon("file-text", 13)}
                <span>Xuất PDF</span>
              </button>
              <button type="button" class="btn-danger-ghost btn-sm" data-acc-action="delete-project" data-project-id="${escapeHtml(p.id)}">
                ${icon("trash", 13)}
                <span>Xóa</span>
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

export function renderAccountsView({
  accounts = [],
  projects = [],
  testingAccountIds = new Set()
} = {}) {
  return `
    <div class="accounts-module">
      <div class="section-header-row">
        <div>
          <div class="caption-text">QUẢN TRỊ KẾT NỐI META ADS &amp; DỰ ÁN</div>
          <h1 class="page-title" style="margin-top: 4px;">Tài khoản Ads &amp; Dự án</h1>
          <p class="muted-text" style="margin-top: 6px;">
            Quản lý kho tài khoản Meta Ads độc lập (Cookie hoặc Token EAAG) và liên kết từng dự án khách hàng với tài khoản tương ứng.
          </p>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" class="btn-ghost" data-acc-action="open-add-account">
            ${icon("plus", 15)}
            <span>Thêm Tài khoản Ads</span>
          </button>
          <button type="button" class="btn-primary" data-acc-action="open-add-project">
            ${icon("folder", 15)}
            <span>Tạo Dự án mới</span>
          </button>
        </div>
      </div>

      <!-- 1. Kho Tài khoản Ads -->
      <div class="accounts-section-head">
        <h2 class="subheading">1. Kho Tài khoản Quảng cáo (${accounts.length})</h2>
        <button type="button" class="btn-ghost btn-sm" data-acc-action="open-add-account">
          ${icon("plus", 13)}
          <span>Thêm tài khoản</span>
        </button>
      </div>
      <div class="accounts-grid">
        ${renderAccountCardsHtml(accounts, projects, testingAccountIds)}
      </div>

      <!-- 2. Bảng liên kết Dự án <-> Tài khoản Ads -->
      <div class="flat-card shadowless" style="margin-bottom: 24px;">
        <div class="accounts-table-header">
          <div>
            <div class="caption-text">LIÊN KẾT DỰ ÁN - TÀI KHOẢN ADS</div>
            <h2 class="subheading" style="margin-top: 3px;">2. Danh sách Dự án (${projects.length})</h2>
          </div>
          <button type="button" class="btn-outline-cyan btn-sm" data-acc-action="open-add-project">
            ${icon("plus", 13)}
            <span>Tạo dự án mới</span>
          </button>
        </div>

        <div class="table-wrapper rounded-all">
          <table class="seline-table">
            <thead>
              <tr>
                <th>Tên dự án</th>
                <th>Kỳ báo cáo đang chọn</th>
                <th>Tài khoản Ads đang nối</th>
                <th>Xác thực</th>
                <th class="text-right">GMV kỳ</th>
                <th class="text-right">Chi phí kỳ</th>
                <th class="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              ${renderProjectsMappingRowsHtml(projects, accounts)}
            </tbody>
          </table>
        </div>
      </div>

      <!-- 3. Cẩm nang lấy Cookie & Token EAAG (Thu gọn mặc định) -->
      <details class="flat-card shadowless accounts-guide-details">
        <summary class="accounts-guide-summary">
          <div>
            <div class="caption-text">CẨM NANG KẾT NỐI AN TOÀN</div>
            <h2 class="subheading" style="margin-top: 2px;">3. Hướng dẫn 3 bước lấy Cookie / Token EAAG &amp; Tạo Dự án</h2>
          </div>
          <span class="status-tag">
            ${icon("chevron-down", 14)}
            <span>Mở / Thu gọn</span>
          </span>
        </summary>

        <div class="three-col-grid" style="margin-top: 16px;">
          <div class="guide-step-card">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="step-number-badge">1</span>
              <strong style="color: var(--color-ink-black); font-size: 13.5px;">Lấy Cookie &amp; ID Tài khoản Ads</strong>
            </div>
            <p class="muted-text">Trong trình duyệt đang mở <strong>adsmanager.facebook.com</strong>:</p>
            <ol class="accounts-guide-ol">
              <li>Nhấn <strong>F12</strong>, chọn tab <strong>Network (Mạng)</strong> rồi nhấn <strong>F5</strong>.</li>
              <li>Bấm dòng đầu tiên <code>accounts?act=86388990...</code> để lấy dãy số sau <code>act=</code>.</li>
              <li>Ở tab <strong>Headers / Tiêu đề</strong>, copy toàn bộ dòng <strong>Cookie</strong> (<code>c_user=...; xs=...</code>).</li>
              <li>Hoặc mở <code>business.facebook.com/content_management</code> nhấn <strong>Ctrl+U</strong> và tìm <code>EAAG</code>.</li>
            </ol>
            <div class="code-snippet">act_86388990... | c_user=1000...; xs=...</div>
          </div>

          <div class="guide-step-card">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="step-number-badge">2</span>
              <strong style="color: var(--color-ink-black); font-size: 13.5px;">Thêm tài khoản vào kho</strong>
            </div>
            <p class="muted-text">Lưu trữ độc lập nhiều tài khoản Meta Ads trước khi gắn vào dự án:</p>
            <ol class="accounts-guide-ol">
              <li>Nhấn <strong>+ Thêm Tài khoản Ads</strong> trên thanh công cụ hoặc phía trên.</li>
              <li>Dán <strong>ID Tài khoản</strong> (<code>act_...</code>) và đặt tên gợi nhớ dễ phân biệt.</li>
              <li>Dán <strong>Cookie</strong> (hoặc Token <code>EAAG</code>) rồi bấm <strong>Lưu Tài khoản Ads</strong>.</li>
            </ol>
            <div class="code-snippet">Bấm "Kiểm tra kết nối" để xác minh token</div>
          </div>

          <div class="guide-step-card">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="step-number-badge">3</span>
              <strong style="color: var(--color-ink-black); font-size: 13.5px;">Tạo Dự án &amp; Quét số liệu</strong>
            </div>
            <p class="muted-text">Mỗi dự án khách hàng nối cố định với 1 tài khoản Ads:</p>
            <ol class="accounts-guide-ol">
              <li>Nhấn <strong>+ Tạo Dự án mới</strong> và chọn Tài khoản Ads tương ứng.</li>
              <li>Mở dự án để chọn kỳ phân tích và nhấn <strong>Cập nhật số liệu</strong>.</li>
              <li>Chuyển sang <strong>Xuất PDF</strong> để chỉnh nhận xét Admin và xuất báo cáo A4.</li>
            </ol>
            <div class="code-snippet">Dự án - Tài khoản Ads - Quét &amp; Xuất PDF</div>
          </div>
        </div>
      </details>
    </div>
  `;
}
