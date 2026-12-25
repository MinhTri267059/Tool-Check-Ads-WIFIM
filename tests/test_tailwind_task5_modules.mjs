import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderAccountsView } from "../frontend/modules/accounts/view.js";
import { renderReportStudioView } from "../frontend/modules/report-studio/view.js";
import {
  buildBatchZipPayload,
  renderBatchReportsView
} from "../frontend/modules/batch-reports/view.js";
import { renderHistoryView } from "../frontend/modules/history/view.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const EMOJI_RE = /\p{Extended_Pictographic}/u;

function countSvgIcons(html) {
  const matches = String(html || "").match(/<svg\b/g);
  return matches ? matches.length : 0;
}

function countPrimaryButtons(html) {
  const matches = String(html || "").match(/\bbtn-primary\b/g);
  return matches ? matches.length : 0;
}

function makeSampleAccount(id = "act_1001") {
  return {
    id,
    name: "TK Ads WIFIM 01",
    platform: "Meta Ads",
    authMethod: "cookie",
    status: "active",
    bmName: "BM WIFIM",
    opportunityScore: 98,
    cookiePreview: "c_user=1000...; xs=...",
    role: "Quản trị viên",
    currency: "VND",
    dailyLimit: 5000000,
    lastChecked: "2026-12-23 09:00"
  };
}

function makeSampleProject(id = "proj_1") {
  return {
    id,
    name: "Nha khoa Minh Tâm",
    accountId: "act_1001",
    reportTitle: "BÁO CÁO FACEBOOK ADS – NHA KHOA MINH TÂM",
    startDate: "2026-12-16",
    endDate: "2026-12-22",
    dateRange: "16/12/2026 00:00 – 22/12/2026 23:59",
    evaluation: {
      ketQua: "Đạt 120 tin nhắn với CP/KQ 45.000đ.",
      danhGia: "Nhóm Implant dẫn đầu chuyển đổi.",
      toiUu: "Tăng ngân sách 20% cho nhóm Implant."
    },
    adGroups: [
      {
        id: "ad_1",
        adId: "1",
        adName: "Bài Implant 01",
        adsetId: "as_1",
        adsetName: "Implant - TP.HCM",
        campaignId: "c_1",
        campaignName: "Chiến dịch Implant T12",
        name: "Bài Implant 01",
        status: "active",
        delivery: "Đang hoạt động",
        budget: 500000,
        budgetType: "Hàng ngày",
        spend: 480000,
        messages: 12,
        impressions: 12000,
        reach: 8500,
        engagement: 320,
        cpc: 1500,
        ctr: 1.8,
        includeInReport: true
      }
    ],
    dailyMetrics: []
  };
}

test("/accounts enforces zero .caption-text, zero .btn-outline-cyan, closed 3-step <details> guide, single .btn-primary, and <= 1 icon", () => {
  const emptyHtml = renderAccountsView({ accounts: [], projects: [] });
  assert.equal(emptyHtml.includes("caption-text"), false, "empty /accounts must not use .caption-text");
  assert.equal(emptyHtml.includes("btn-outline-cyan"), false, "empty /accounts must not use .btn-outline-cyan");
  assert.ok(countSvgIcons(emptyHtml) <= 1, `empty /accounts must have <= 1 icon, got ${countSvgIcons(emptyHtml)}`);
  assert.equal(EMOJI_RE.test(emptyHtml), false, "empty /accounts must have zero emojis");

  const populatedHtml = renderAccountsView({
    accounts: [makeSampleAccount("act_1001")],
    projects: [makeSampleProject("proj_1")]
  });
  assert.equal(populatedHtml.includes("caption-text"), false, "/accounts must have zero .caption-text eyebrows");
  assert.equal(populatedHtml.includes("btn-outline-cyan"), false, "/accounts must have zero .btn-outline-cyan");
  assert.equal(countPrimaryButtons(populatedHtml), 1, "/accounts must have exactly 1 .btn-primary");
  assert.ok(populatedHtml.includes("Tạo dự án mới"), "/accounts primary CTA must be 'Tạo dự án mới'");
  assert.ok(countSvgIcons(populatedHtml) <= 1, `populated /accounts must have <= 1 icon, got ${countSvgIcons(populatedHtml)}`);
  assert.match(populatedHtml, /<details\b(?![^>]*\bopen\b)[^>]*>/i, "/accounts 3-step guide must be wrapped in a closed <details>");
  assert.equal(EMOJI_RE.test(populatedHtml), false, "/accounts must have zero emojis");
});

test("/reports uses 2-pane 380px workbench, 4 <details> accordions, single .btn-primary, zero .btn-outline-cyan, and <= 2 icons", () => {
  const project = makeSampleProject("proj_1");
  const account = makeSampleAccount("act_1001");
  const html = renderReportStudioView({
    project,
    projects: [project],
    accounts: [account],
    uiState: {}
  });

  assert.equal(html.includes("caption-text"), false, "/reports must have zero .caption-text eyebrows");
  assert.equal(html.includes("btn-outline-cyan"), false, "/reports must have zero .btn-outline-cyan");
  assert.equal(countPrimaryButtons(html), 1, "/reports must have exactly 1 .btn-primary");
  assert.ok(html.includes("Duyệt &amp; Xuất PDF") || html.includes("Duyệt & Xuất PDF"), "/reports primary CTA must be 'Duyệt & Xuất PDF'");
  assert.ok(html.includes('data-rs-action="download-pdf"'), "/reports toolbar must include direct PDF download button");
  assert.ok(html.includes("studio-layout"), "/reports must render .studio-layout");
  assert.ok(html.includes("380px"), "/reports .studio-layout must configure 380px left workbench sidebar");
  assert.ok(html.includes('id="pdf-printable-area"'), "/reports must render #pdf-printable-area preview canvas");

  const sidebarStart = html.indexOf("studio-editor-sidebar");
  const sidebarEnd = html.indexOf("</aside>", sidebarStart);
  assert.ok(sidebarStart > -1 && sidebarEnd > sidebarStart, "/reports must render <aside class='studio-editor-sidebar'>");
  const sidebarHtml = html.slice(sidebarStart, sidebarEnd);
  const detailsMatches = sidebarHtml.match(/<details\b/g) || [];
  assert.equal(detailsMatches.length, 4, `/reports sidebar must contain 4 <details> accordion sections, got ${detailsMatches.length}`);

  const previewStart = html.indexOf('id="pdf-printable-area"');
  const chromeHtml = previewStart > -1 ? html.slice(0, previewStart) : html;
  const checklistStart = chromeHtml.indexOf('id="report-campaigns-checklist"');
  const checklistEnd = chromeHtml.indexOf("<!-- 3. Nhận xét Admin -->", checklistStart);
  const studioChromeWithoutTree =
    checklistStart > -1 && checklistEnd > checklistStart
      ? chromeHtml.slice(0, checklistStart) + chromeHtml.slice(checklistEnd)
      : chromeHtml;
  const iconCount = countSvgIcons(studioChromeWithoutTree);
  assert.ok(iconCount <= 2, `/reports chrome must have <= 2 icons (search + primary CTA), got ${iconCount}`);
  assert.equal(EMOJI_RE.test(html), false, "/reports must have zero emojis");
});

test("/batch collapses approved items by default, expands pending/draft or expandedApprovedItems, keeps buildBatchZipPayload working, and uses <= 2 icons", () => {
  const proj = makeSampleProject("proj_1");
  const approvedItem = {
    itemId: "item_approved_1",
    projectId: proj.id,
    projectName: proj.name,
    accountId: proj.accountId,
    accountName: "TK Ads WIFIM 01",
    reportTitle: proj.reportTitle,
    startDate: proj.startDate,
    endDate: proj.endDate,
    dateRange: proj.dateRange,
    reportDate: "2026-12-23",
    reportTime: "09:00",
    vatNote: "Chưa gồm VAT 10%",
    status: "approved",
    approvedAt: "2026-12-23 09:05",
    evaluation: { ...proj.evaluation },
    adGroups: proj.adGroups,
    dailyMetrics: []
  };
  const batchAllApproved = {
    id: "batch_1",
    name: "Đợt T12/2026",
    dateRange: proj.dateRange,
    createdAt: "2026-12-23",
    status: "approved",
    items: [approvedItem]
  };

  const collapsedHtml = renderBatchReportsView({
    batches: [batchAllApproved],
    activeBatchId: "batch_1",
    uiState: { expandedApprovedItems: new Set() }
  });
  assert.equal(collapsedHtml.includes("btn-outline-cyan"), false, "/batch must have zero .btn-outline-cyan");
  assert.equal(collapsedHtml.includes("<textarea"), false, "/batch must collapse approved items by default with no <textarea>");
  assert.ok(collapsedHtml.includes('data-batch-action="toggle-expand-item"'), "/batch collapsed approved row must have toggle-expand-item button");
  assert.ok(countSvgIcons(collapsedHtml) <= 2, `/batch must have <= 2 icons, got ${countSvgIcons(collapsedHtml)}`);
  assert.equal(EMOJI_RE.test(collapsedHtml), false, "/batch must have zero emojis");

  const expandedApprovedHtml = renderBatchReportsView({
    batches: [batchAllApproved],
    activeBatchId: "batch_1",
    uiState: { expandedApprovedItems: new Set(["item_approved_1"]) }
  });
  const expandedTextareaCount = (expandedApprovedHtml.match(/<textarea\b/g) || []).length;
  assert.equal(expandedTextareaCount, 3, "expanded approved item must render 3 <textarea>s");

  const pendingItem = { ...approvedItem, itemId: "item_pending_1", status: "pending_approval", approvedAt: "" };
  const batchPending = { ...batchAllApproved, status: "pending_approval", items: [pendingItem] };
  const pendingHtml = renderBatchReportsView({
    batches: [batchPending],
    activeBatchId: "batch_1",
    uiState: { expandedApprovedItems: new Set() }
  });
  const pendingTextareaCount = (pendingHtml.match(/<textarea\b/g) || []).length;
  assert.equal(pendingTextareaCount, 3, "pending_approval item must render 3 <textarea>s");

  const zipPayload = buildBatchZipPayload(batchAllApproved);
  assert.equal(zipPayload.items.length, 1, "buildBatchZipPayload must still package all approved items");
  assert.equal(zipPayload.items[0].projectId, "proj_1");
});

test("/history renders unified single card with 3 tabs + history-search-input, zero .caption-text, zero SQL PK/FK dumps, and <= 1 icon", () => {
  const emptyHtml = renderHistoryView({
    activeTab: "reports",
    printedReports: [],
    scanSnapshots: [],
    syncLogs: [],
    dbStats: { sizeKB: 42.5 }
  });
  assert.equal(emptyHtml.includes("caption-text"), false, "empty /history must have zero .caption-text");
  assert.ok(emptyHtml.includes('id="history-search-input"'), "/history must include #history-search-input");
  assert.ok(countSvgIcons(emptyHtml) <= 1, `empty /history must have <= 1 icon, got ${countSvgIcons(emptyHtml)}`);

  const populatedHtml = renderHistoryView({
    activeTab: "reports",
    printedReports: [
      {
        id: "rep_1",
        exportedAt: "2026-12-23 09:00",
        projectId: "proj_1",
        projectName: "Nha khoa Minh Tâm",
        reportTitle: "Báo cáo T12",
        dateRange: "16/12/2026 – 22/12/2026",
        pdfTheme: "modern",
        totals: { spend: 480000, messages: 12 },
        evaluation: { ketQua: "Tốt" }
      }
    ],
    scanSnapshots: [],
    syncLogs: [],
    dbStats: { sizeKB: 42.5 }
  });

  assert.equal(populatedHtml.includes("caption-text"), false, "/history must have zero .caption-text eyebrows");
  assert.equal(populatedHtml.includes("btn-outline-cyan"), false, "/history must have zero .btn-outline-cyan");
  assert.ok(populatedHtml.includes('id="history-search-input"'), "/history must render #history-search-input");
  assert.equal((populatedHtml.match(/data-history-tab="/g) || []).length, 3, "/history must render 3 tabs");
  assert.ok(populatedHtml.includes('data-history-action="download-report"'), "/history must expose direct PDF download button per report");
  assert.equal(/\b(PK|FK|CREATE TABLE|INTEGER PRIMARY KEY)\b/.test(populatedHtml), false, "/history must have zero raw SQL PK/FK dumps");
  assert.ok(countSvgIcons(populatedHtml) <= 1, `populated /history must have <= 1 icon, got ${countSvgIcons(populatedHtml)}`);
  assert.equal(EMOJI_RE.test(populatedHtml), false, "/history must have zero emojis");
});

test("Combined icon( calls across Task 5 view.js files is <= 8 and zero .btn-outline-cyan exists", () => {
  const files = [
    "frontend/modules/accounts/view.js",
    "frontend/modules/report-studio/view.js",
    "frontend/modules/batch-reports/view.js",
    "frontend/modules/history/view.js"
  ];
  let totalIconCalls = 0;
  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const calls = (content.match(/\bicon\s*\(/g) || []).length;
    totalIconCalls += calls;
    assert.equal(content.includes("btn-outline-cyan"), false, `${rel} must not contain btn-outline-cyan`);
  }
  assert.ok(totalIconCalls <= 8, `Combined icon() calls across the 4 Task 5 view.js files must be <= 8, got ${totalIconCalls}`);
});
