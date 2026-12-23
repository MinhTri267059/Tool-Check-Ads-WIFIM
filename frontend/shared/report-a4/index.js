/**
 * Pure ES Module A4 Printable Report Builder (Page 1, Page 2 Meta Ads, Page 3 Daily Metrics)
 * with dual PDF themes ("classic" WIFIM green vs "modern" Seline Editorial) and synchronous inline SVG charts.
 */

import { escapeHtml, fmtVN, formatIsoToVNDate } from "../../core/format.js";
import {
  computeTotalsFromAdGroups,
  getAdItemAdSetName,
  getAdItemDisplayName,
  getReportSelectedAdGroups,
  isActiveCampaignRow
} from "../adgroups.js";
import { buildPdfProjectChartsHtml } from "../charts/project-charts.js";

function normKeyPart(val) {
  return String(val || "").trim().toLowerCase();
}

function computeDerivedAggMetrics(target, weightedClicks) {
  const spend = Number(target.spend) || 0;
  const imp = Number(target.impressions) || 0;
  const eng = Number(target.engagement) || 0;
  target.cpm = imp > 0 ? Math.round((spend / imp) * 1000) : 0;
  target.cpc =
    weightedClicks > 0
      ? Math.round(spend / weightedClicks)
      : eng > 0
      ? Math.round(spend / eng)
      : 0;
  target.ctr =
    imp > 0 && weightedClicks > 0
      ? Number(((weightedClicks / imp) * 100).toFixed(2))
      : 0;
}

export function prepareReportRowsAndDaily(reportData, opts = {}) {
  const data = reportData || {};
  const onlyActiveAds = opts.onlyActiveAds !== false;
  const rowLevel = opts.reportRowLevel === "ad" ? "ad" : "adset";

  const allAdGroups = data.adGroups || [];
  const selectedLeafItems = getReportSelectedAdGroups(allAdGroups, onlyActiveAds);
  const totals = computeTotalsFromAdGroups(selectedLeafItems);

  // Build exact matching sets for daily rows so unselected sibling ads or same-named adsets in other campaigns NEVER leak
  const selectedAdIdSet = new Set();
  const selectedThreeTierKeySet = new Set();
  const selectedTwoTierKeySet = new Set();
  const selectedLegacyNameSet = new Set();

  for (const g of selectedLeafItems) {
    if (g.adId) {
      selectedAdIdSet.add(String(g.adId).trim());
    }
    const cNorm = normKeyPart(g.campaignName);
    const asNorm = normKeyPart(getAdItemAdSetName(g));
    const adNorm = normKeyPart(getAdItemDisplayName(g));
    selectedThreeTierKeySet.add(`${cNorm}||${asNorm}||${adNorm}`);
    selectedTwoTierKeySet.add(`${cNorm}||${adNorm}`);
    if (!cNorm) {
      selectedLegacyNameSet.add(adNorm);
    }
  }

  const matchedDaily = (data.dailyMetrics || []).filter((d) => {
    if (selectedLeafItems.length === 0) return false;
    if (d.adId) {
      return selectedAdIdSet.has(String(d.adId).trim());
    }
    const dc = normKeyPart(d.campaignName);
    const das = normKeyPart(d.adsetName || d.name);
    const dad = normKeyPart(d.adName || d.name);
    if (dc && das && dad && selectedThreeTierKeySet.has(`${dc}||${das}||${dad}`)) {
      return true;
    }
    if (dc && dad && selectedTwoTierKeySet.has(`${dc}||${dad}`)) {
      return true;
    }
    if (!dc && dad && selectedLegacyNameSet.has(dad)) {
      return true;
    }
    return false;
  });

  if (rowLevel === "ad") {
    const rows = selectedLeafItems.map((g) => ({
      ...g,
      name: getAdItemDisplayName(g)
    }));
    const dailyRows = matchedDaily.map((d) => ({
      ...d,
      name: d.adName || d.name || d.adsetName || ""
    }));
    return {
      rows,
      dailyRows,
      totals,
      selectedRaw: selectedLeafItems,
      selectedLeafCount: selectedLeafItems.length,
      totalRawCount: allAdGroups.length,
      rowLevel
    };
  }

  // Roll up selected leaf items by Ad Set
  const adsetMap = new Map();
  for (const g of selectedLeafItems) {
    const asName = getAdItemAdSetName(g);
    const asKey = `${normKeyPart(g.campaignName)}||${String(g.adsetId || "")}||${normKeyPart(asName)}`;
    if (!adsetMap.has(asKey)) {
      adsetMap.set(asKey, {
        id: g.adsetId ? `adset_${g.adsetId}` : g.id,
        campaignId: g.campaignId || "",
        campaignName: g.campaignName || "",
        adsetId: g.adsetId || "",
        adsetName: asName,
        name: asName,
        status: g.status || "paused",
        delivery: g.delivery || "Đang tắt",
        messages: 0,
        orders: 0,
        gmv: 0,
        engagement: 0,
        impressions: 0,
        reach: 0,
        spend: 0,
        _clicks: 0
      });
    }
    const entry = adsetMap.get(asKey);
    const s = Number(g.spend) || 0;
    const cpcVal = Number(g.cpc) || 0;
    if (isActiveCampaignRow(g)) {
      entry.status = "active";
      if (!String(entry.delivery || "").toLowerCase().includes("lỗi")) {
        entry.delivery = g.delivery && String(g.delivery).toLowerCase().includes("lỗi")
          ? g.delivery
          : "Đang hoạt động";
      }
    }
    entry.messages += Number(g.messages) || 0;
    entry.orders += Number(g.orders) || 0;
    entry.gmv += Number(g.gmv) || 0;
    entry.engagement += Number(g.engagement) || 0;
    entry.impressions += Number(g.impressions) || 0;
    entry.reach += Number(g.reach) || 0;
    entry.spend += s;
    if (cpcVal > 0 && s > 0) {
      entry._clicks += s / cpcVal;
    }
  }

  const rolledRows = Array.from(adsetMap.values()).map((r) => {
    computeDerivedAggMetrics(r, r._clicks);
    delete r._clicks;
    return r;
  });

  // Roll up matched daily rows by (date, campaignName, adsetId, adsetName)
  const dailyMap = new Map();
  for (const d of matchedDaily) {
    const dAsName = String(d.adsetName || d.name || d.campaignName || "—");
    const dDateKey = d.isoDate || d.date || "";
    const dKey = `${dDateKey}||${normKeyPart(d.campaignName)}||${String(d.adsetId || "")}||${normKeyPart(dAsName)}`;
    if (!dailyMap.has(dKey)) {
      dailyMap.set(dKey, {
        isoDate: d.isoDate || "",
        date: d.date || "",
        campaignId: d.campaignId || "",
        campaignName: d.campaignName || "",
        adsetId: d.adsetId || "",
        adsetName: dAsName,
        name: dAsName,
        messages: 0,
        orders: 0,
        gmv: 0,
        engagement: 0,
        impressions: 0,
        reach: 0,
        spend: 0,
        _clicks: 0
      });
    }
    const entry = dailyMap.get(dKey);
    const s = Number(d.spend) || 0;
    const cpcVal = Number(d.cpc) || 0;
    entry.messages += Number(d.messages) || 0;
    entry.orders += Number(d.orders) || 0;
    entry.gmv += Number(d.gmv) || 0;
    entry.engagement += Number(d.engagement) || 0;
    entry.impressions += Number(d.impressions) || 0;
    entry.reach += Number(d.reach) || 0;
    entry.spend += s;
    if (cpcVal > 0 && s > 0) {
      entry._clicks += s / cpcVal;
    }
  }

  const rolledDaily = Array.from(dailyMap.values()).map((d) => {
    d.cpc =
      d._clicks > 0
        ? Math.round(d.spend / d._clicks)
        : d.engagement > 0
        ? Math.round(d.spend / d.engagement)
        : 0;
    delete d._clicks;
    return d;
  });

  return {
    rows: rolledRows,
    dailyRows: rolledDaily,
    totals,
    selectedRaw: selectedLeafItems,
    selectedLeafCount: selectedLeafItems.length,
    totalRawCount: allAdGroups.length,
    rowLevel
  };
}

/**
 * Reusable A4 HTML builder used by Report Studio Preview, Batch Preview Modal, Backend ZIP PDF Renderer, and render_sheets.mjs.
 */
export function buildReportA4SheetHtml(reportData, opts = {}) {
  const data = reportData || {};
  const showExtendedCols = opts.showExtendedCols === true;
  const showCharts = opts.showCharts !== false;
  const showPage2 = opts.showPage2 !== false;
  const showPage3 = opts.showPage3 !== false;
  const onlyActiveAds = opts.onlyActiveAds !== false;
  const rowLevel = opts.reportRowLevel === "ad" ? "ad" : "adset";
  const pdfTheme = opts.pdfTheme === "modern" ? "modern" : "classic";

  const prep = prepareReportRowsAndDaily(data, {
    onlyActiveAds,
    reportRowLevel: rowLevel
  });
  const selectedGroups = prep.rows;
  const dailyMetrics = prep.dailyRows;
  const totals = prep.totals;
  const allAdGroups = data.adGroups || [];
  const accLabel = data.accountName
    ? `${data.accountName} (${data.accountId || ""})`
    : data.accountId || "";

  const isAdLevel = rowLevel === "ad";
  const unitHeadingLabel = isAdLevel ? "Quảng cáo" : "Nhóm quảng cáo";
  const emptyTableMsg =
    allAdGroups.length === 0
      ? "Chưa có dữ liệu nhóm quảng cáo / quảng cáo nào trong kỳ này."
      : onlyActiveAds
      ? `Hiện có 0 quảng cáo đang hoạt động được chọn (tổng ${allAdGroups.length} mục). Bạn có thể bỏ tích "Chỉ hiện quảng cáo đang hoạt động" hoặc chọn ở cột bên trái.`
      : "Chưa tích chọn nhóm quảng cáo hoặc quảng cáo nào ở khung bên trái.";

  const page1RowsHtml =
    selectedGroups.length === 0
      ? `<tr><td colspan="${showExtendedCols ? 10 : 7}" style="text-align:center; padding: 16px; color:#78716c;">${emptyTableMsg}</td></tr>`
      : selectedGroups
          .map((g) => {
            const cprText = g.messages > 0 ? fmtVN(Math.round(g.spend / g.messages)) : "—";
            return `
            <tr>
              ${showExtendedCols ? `<td style="text-align: left; font-size: 11.5px;">${escapeHtml(g.campaignName || "—")}</td>` : ""}
              <td>${escapeHtml(g.name)}</td>
              <td>${fmtVN(g.messages)}</td>
              <td>${fmtVN(g.engagement)}</td>
              <td>${fmtVN(g.impressions)}</td>
              <td>${fmtVN(g.reach)}</td>
              ${showExtendedCols ? `<td>${g.cpc ? fmtVN(g.cpc) : "—"}</td>` : ""}
              ${showExtendedCols ? `<td>${g.gmv ? fmtVN(g.gmv) : "—"}</td>` : ""}
              <td>${fmtVN(g.spend)}</td>
              <td>${cprText}</td>
            </tr>
          `;
          })
          .join("");

  const page2RowsHtml = selectedGroups
    .map((g) => {
      const cprText = g.messages > 0 ? `${fmtVN(Math.round(g.spend / g.messages))} ₫` : "—";
      const isLive = isActiveCampaignRow(g);
      const adsetSub =
        isAdLevel && g.adsetName && g.adsetName !== g.name
          ? `<div style="font-size:9px;color:#65676b;">Nhóm: ${escapeHtml(g.adsetName)}</div>`
          : "";
      return `
      <tr>
        <td style="text-align: center;">
          <span class="meta-toggle-pill ${isLive ? "active" : ""}"></span>
        </td>
        <td style="font-weight: 500; color: #1c1e21;">${escapeHtml(g.campaignName || "—")}</td>
        <td class="meta-ad-link">${escapeHtml(g.name)}${adsetSub}</td>
        <td><span class="meta-delivery-dot ${isLive ? "active" : ""}"></span>${escapeHtml(g.delivery)}</td>
        <td><strong>${g.messages > 0 ? fmtVN(g.messages) : "—"}</strong><div style="font-size:9px;color:#65676b;">Lượt bắt đầu cuộc trò...</div></td>
        <td><strong>${cprText}</strong><div style="font-size:9px;color:#65676b;">Trên mỗi lượt bắt đầu...</div></td>
        <td>${g.reach > 0 ? fmtVN(g.reach) : "—"}</td>
        <td>${g.impressions > 0 ? fmtVN(g.impressions) : "—"}</td>
        <td>${g.engagement > 0 ? fmtVN(g.engagement) : "—"}</td>
        <td>${g.gmv > 0 ? `${fmtVN(g.gmv)} ₫` : "—"}</td>
        <td>${g.spend > 0 ? `${fmtVN(g.spend)} ₫` : "0 ₫"}</td>
        <td>${g.cpm > 0 ? `${fmtVN(g.cpm)} ₫` : "—"}</td>
        <td>${g.ctr > 0 ? `${String(g.ctr).replace(".", ",")}%` : "—"}</td>
        <td>${g.cpc > 0 ? `${fmtVN(g.cpc)} ₫` : "—"}</td>
      </tr>
    `;
    })
    .join("");

  const page3RowsHtml =
    dailyMetrics.length === 0
      ? `<tr><td colspan="${showExtendedCols ? 11 : 8}" style="text-align:center; padding: 16px; color:#78716c;">Chưa có số liệu hàng ngày trong kỳ báo cáo.</td></tr>`
      : dailyMetrics
          .map((d) => {
            const cprText = d.messages > 0 ? fmtVN(Math.round(d.spend / d.messages)) : "—";
            return `
            <tr>
              <td>${escapeHtml(d.date)}</td>
              ${showExtendedCols ? `<td style="text-align: left; font-size: 11.5px;">${escapeHtml(d.campaignName || "—")}</td>` : ""}
              <td style="text-align: left;">${escapeHtml(d.name)}</td>
              <td>${fmtVN(d.messages)}</td>
              <td>${fmtVN(d.engagement)}</td>
              <td>${fmtVN(d.impressions)}</td>
              <td>${fmtVN(d.reach)}</td>
              ${showExtendedCols ? `<td>${d.cpc ? fmtVN(d.cpc) : "—"}</td>` : ""}
              ${showExtendedCols ? `<td>${d.gmv ? fmtVN(d.gmv) : "—"}</td>` : ""}
              <td>${cprText}</td>
              <td>${fmtVN(d.spend)}</td>
            </tr>
          `;
          })
          .join("");

  const repGenDate = data.reportDate || "";
  const repGenTime = data.reportTime || "";
  const generatedMetaText =
    repGenDate || repGenTime
      ? `Thời điểm lập báo cáo: ${repGenTime ? `${repGenTime} · ` : ""}${repGenDate ? formatIsoToVNDate(repGenDate) : ""}`
      : "";

  const chartsHtml = showCharts
    ? buildPdfProjectChartsHtml(
        {
          selectedGroups,
          dailyRows: dailyMetrics,
          totals,
          pdfTheme
        },
        { pdfTheme }
      )
    : "";

  return `
  <div class="pdf-theme-${pdfTheme}">
    <!-- ==================== TRANG 1: BÁO CÁO TỔNG QUAN & NHẬN XÉT ==================== -->
    <div class="pdf-page-1">
      <header class="pdf-doc-header">
        <h1 class="pdf-main-title">${escapeHtml(data.reportTitle || "")}</h1>
        <div class="pdf-date-subtitle">${escapeHtml(data.dateRange || "")}</div>
        ${generatedMetaText ? `<div class="pdf-generated-meta">${escapeHtml(generatedMetaText)}</div>` : ""}
      </header>

      <div class="pdf-summary-boxes">
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">CHI PHÍ ĐÃ<br/>CHẠY</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.spend)}đ</div>
        </div>
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">TIN NHẮN</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.messages)}</div>
        </div>
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">TƯƠNG TÁC BÀI<br/>VIẾT</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.engagement)}</div>
        </div>
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">TIẾP CẬN</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.reach)}</div>
        </div>
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">HIỂN THỊ</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.impressions)}</div>
        </div>
      </div>

      <div class="pdf-vat-note">${escapeHtml(data.vatNote || "Chi phí quảng cáo chưa gồm VAT 10%.")}</div>

      <h2 class="pdf-section-title">Kết quả từng ${isAdLevel ? "quảng cáo" : "nhóm quảng cáo"}</h2>
      <table class="pdf-table">
        <thead>
          <tr>
            ${showExtendedCols ? `<th style="text-align: left;">Tên chiến dịch</th>` : ""}
            <th style="width: ${showExtendedCols ? "28%" : "40%"};">${unitHeadingLabel}</th>
            <th>Tin<br/>nhắn</th>
            <th>Tương<br/>tác</th>
            <th>Hiển thị</th>
            <th>Tiếp cận</th>
            ${showExtendedCols ? `<th>CPC</th>` : ""}
            ${showExtendedCols ? `<th>GMV</th>` : ""}
            <th>Chi phí</th>
            <th>CP/KQ</th>
          </tr>
        </thead>
        <tbody>
          ${page1RowsHtml}
        </tbody>
      </table>

      <h2 class="pdf-section-title">Tổng quan &amp; nhận xét</h2>
      <div class="pdf-eval-box">
        <div><strong>KẾT QUẢ:</strong> ${escapeHtml(data.evaluation?.ketQua || "Chưa nhập")}</div>
        <div><strong>ĐÁNH GIÁ:</strong> ${escapeHtml(data.evaluation?.danhGia || "Chưa nhập")}</div>
        <div><strong>THỰC HIỆN TỐI ƯU:</strong> ${escapeHtml(data.evaluation?.toiUu || "Chưa nhập")}</div>
      </div>

      ${chartsHtml}
    </div>

    ${
      showPage2
        ? `
    <!-- ==================== TRANG 2: ẢNH DỮ LIỆU TỪ META ADS MANAGER ==================== -->
    <div class="pdf-page-divider no-print"><span>Ngắt trang PDF · Trang 2</span></div>
    <div class="pdf-page-break">
      <h2 class="pdf-section-title" style="font-size: 19px; margin-bottom: 12px;">Ảnh dữ liệu từ Meta Ads Manager</h2>
      <div class="meta-manager-frame">
        <div class="meta-manager-toolbar">
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <span class="meta-tab-badge">Chiến dịch</span>
            <span class="meta-tab-badge" style="${!isAdLevel ? "background:#e7f3ff; color:#1877f2;" : ""}">Nhóm quảng cáo ${!isAdLevel ? `(${selectedGroups.length})` : ""}</span>
            <span class="meta-tab-badge" style="${isAdLevel ? "background:#e7f3ff; color:#1877f2;" : ""}">Quảng cáo ${isAdLevel ? `(${selectedGroups.length})` : ""}</span>
          </div>
          <div style="font-weight: 600; color: #1c1e21;">Kỳ: ${escapeHtml(data.dateRange || "")}</div>
        </div>
        <div class="meta-manager-toolbar" style="background: #ffffff;">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span class="meta-create-btn">+ Tạo</span>
            <span style="padding: 3px 8px; border: 1px solid #ccd0d5; border-radius: 4px;">Nhân bản</span>
            <span style="padding: 3px 8px; border: 1px solid #ccd0d5; border-radius: 4px;">Chỉnh sửa</span>
          </div>
          <div style="font-size: 10.5px; color: #65676b;">
            Tài khoản Ads: <strong>${escapeHtml(accLabel)}</strong>
          </div>
        </div>
        <table class="meta-table">
          <thead>
            <tr>
              <th>Tắt...</th>
              <th>Tên chiến dịch</th>
              <th>${unitHeadingLabel}</th>
              <th>Phân phối</th>
              <th>Kết quả</th>
              <th>CP/KQ</th>
              <th>Tiếp cận</th>
              <th>Hiển thị</th>
              <th>Tương tác</th>
              <th>GMV (Doanh thu)</th>
              <th>Số tiền đã chi tiêu</th>
              <th>CPM</th>
              <th>CTR</th>
              <th>CPC</th>
            </tr>
          </thead>
          <tbody>
            ${page2RowsHtml}
            <tr style="background: #f5f6f7; font-weight: 700;">
              <td></td>
              <td>Tổng cộng</td>
              <td>Kết quả từ ${selectedGroups.length} ${isAdLevel ? "quảng cáo" : "nhóm quảng cáo"}</td>
              <td></td>
              <td>${fmtVN(totals.messages)}</td>
              <td>${fmtVN(totals.cpr)} ₫</td>
              <td>${fmtVN(totals.reach)}</td>
              <td>${fmtVN(totals.impressions)}</td>
              <td>${fmtVN(totals.engagement)}</td>
              <td>${fmtVN(totals.gmv)} ₫</td>
              <td>${fmtVN(totals.spend)} ₫</td>
              <td>${fmtVN(totals.avgCpm)} ₫</td>
              <td>${String(totals.avgCtr).replace(".", ",")}%</td>
              <td>${fmtVN(totals.avgCpc)} ₫</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    `
        : ""
    }

    ${
      showPage3
        ? `
    <!-- ==================== TRANG 3: SỐ LIỆU HÀNG NGÀY ==================== -->
    <div class="pdf-page-divider no-print"><span>Ngắt trang PDF · Trang 3</span></div>
    <div class="pdf-page-break">
      <h2 class="pdf-main-title" style="font-size: 22px;">SỐ LIỆU HÀNG NGÀY</h2>
      <div class="pdf-date-subtitle" style="margin-bottom: 14px;">${escapeHtml(data.dateRange || "")}</div>
      <table class="pdf-table">
        <thead>
          <tr>
            <th style="width: 58px; text-align: center;">Ngày</th>
            ${showExtendedCols ? `<th style="text-align: left;">Tên chiến dịch</th>` : ""}
            <th style="width: ${showExtendedCols ? "28%" : "38%"};">${unitHeadingLabel}</th>
            <th>Kết<br/>quả</th>
            <th>Tương<br/>tác</th>
            <th>Hiển thị</th>
            <th>Tiếp cận</th>
            ${showExtendedCols ? `<th>CPC</th>` : ""}
            ${showExtendedCols ? `<th>GMV</th>` : ""}
            <th>CP/KQ</th>
            <th>Chi phí</th>
          </tr>
        </thead>
        <tbody>
          ${page3RowsHtml}
        </tbody>
      </table>
    </div>
    `
        : ""
    }
  </div>
  `;
}
