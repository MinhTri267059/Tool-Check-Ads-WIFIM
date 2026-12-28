import test from "node:test";
import assert from "node:assert/strict";

import dashboardModule, {
  default as defaultExport
} from "../frontend/modules/dashboard/index.js";
import {
  computeDashboardModel,
  DASHBOARD_FIELD_DEFINITIONS,
  DASHBOARD_FIELDS_STORAGE_KEY,
  loadDashboardVisibleFields,
  renderDashboardEmptyView,
  renderDashboardView,
  saveDashboardVisibleFields
} from "../frontend/modules/dashboard/view.js";

const EMOJI_RE = /\p{Extended_Pictographic}/u;

function makeDashboardState({ gmv = 0, alertCount = 12, highlightCount = 7 } = {}) {
  const adGroups = [];

  for (let i = 0; i < alertCount; i += 1) {
    adGroups.push({
      id: `alert_ad_${i + 1}`,
      adId: `alert_${i + 1}`,
      adName: `Bài cảnh báo ${i + 1}`,
      adsetId: `as_alert_${i + 1}`,
      adsetName: `Nhóm QC Cảnh báo ${i + 1}`,
      campaignId: "camp_alert",
      campaignName: "Chiến dịch Cảnh báo",
      name: `Bài cảnh báo ${i + 1}`,
      status: "active",
      delivery: i % 2 === 0 ? "Lỗi thanh toán / Phân phối" : "Đang hoạt động",
      budget: 300000,
      budgetType: "Hàng ngày",
      spend: i % 2 === 0 ? 0 : 250000,
      messages: 0,
      impressions: i % 2 === 0 ? 0 : 4000,
      reach: i % 2 === 0 ? 0 : 2500,
      engagement: 0,
      cpc: 0,
      ctr: 0,
      gmv: 0,
      orders: 0
    });
  }

  for (let j = 0; j < highlightCount; j += 1) {
    adGroups.push({
      id: `hl_ad_${j + 1}`,
      adId: `hl_${j + 1}`,
      adName: `Bài hiệu quả ${j + 1}`,
      adsetId: `as_hl_${j + 1}`,
      adsetName: `Nhóm QC Hiệu quả ${j + 1}`,
      campaignId: "camp_hl",
      campaignName: "Chiến dịch Hiệu quả",
      name: `Bài hiệu quả ${j + 1}`,
      status: "active",
      delivery: "Đang hoạt động",
      budget: 500000,
      budgetType: "Hàng ngày",
      spend: 420000,
      messages: 18 + j,
      impressions: 9000,
      reach: 6200,
      engagement: 210,
      cpc: 1800,
      ctr: 2.4,
      gmv: j === 0 ? gmv : 0,
      orders: j === 0 && gmv > 0 ? 5 : 0
    });
  }

  return {
    accounts: [
      {
        id: "act_1001",
        name: "TK Ads Chính",
        status: "active",
        dailyLimit: 5000000
      }
    ],
    projects: [
      {
        id: "proj_1",
        name: "Dự án Mẫu A",
        accountId: "act_1001",
        startDate: "2026-12-01",
        endDate: "2026-12-14",
        adGroups,
        dailyMetrics: [
          { isoDate: "2026-12-13", spend: 1200000, messages: 25, reach: 10000, impressions: 15000 },
          { isoDate: "2026-12-14", spend: 1400000, messages: 32, reach: 12000, impressions: 18000 }
        ]
      },
      {
        id: "proj_2",
        name: "Dự án Mẫu B",
        accountId: "act_1001",
        startDate: "2026-12-01",
        endDate: "2026-12-14",
        adGroups: [
          {
            id: "b_ad_1",
            adId: "b_1",
            adName: "Bài B1",
            adsetId: "b_as_1",
            adsetName: "Nhóm QC B1",
            campaignId: "b_camp_1",
            campaignName: "Chiến dịch B",
            status: "active",
            delivery: "Đang hoạt động",
            budget: 400000,
            budgetType: "Hàng ngày",
            spend: 350000,
            messages: 10,
            impressions: 5000,
            reach: 3400,
            engagement: 80,
            cpc: 2100,
            ctr: 1.8,
            gmv: 0,
            orders: 0
          }
        ],
        dailyMetrics: [
          { isoDate: "2026-12-13", spend: 150000, messages: 4, reach: 1600, impressions: 2300 },
          { isoDate: "2026-12-14", spend: 200000, messages: 6, reach: 1800, impressions: 2700 }
        ]
      }
    ]
  };
}

test("Task 3: KPI strip renders 4 cards when gmv === 0 and 5 when gmv > 0, with 3 clean lines and no .kpi-footer", () => {
  const filter = {
    startDate: "2026-12-01",
    endDate: "2026-12-14",
    startTime: "00:00",
    endTime: "23:59",
    activityFilter: "active_only"
  };

  const stateNoGmv = makeDashboardState({ gmv: 0 });
  const modelNoGmv = computeDashboardModel(stateNoGmv, filter, {});
  const htmlNoGmv = renderDashboardView(modelNoGmv, filter, {});

  assert.equal((htmlNoGmv.match(/class="kpi-card\b/g) || []).length, 4);
  assert.equal(htmlNoGmv.includes("kpi-footer"), false);

  const stateWithGmv = makeDashboardState({ gmv: 12500000 });
  const modelWithGmv = computeDashboardModel(stateWithGmv, filter, {});
  const htmlWithGmv = renderDashboardView(modelWithGmv, filter, {});

  assert.equal((htmlWithGmv.match(/class="kpi-card\b/g) || []).length, 5);
  assert.equal(htmlWithGmv.includes("kpi-footer"), false);
});

test("Task 3: 12-col asymmetric Bento grid, zero A1-A4 prefixes, zero .caption-text, zero .btn-outline-cyan, zero emojis, <= 1 SVG icon", () => {
  const filter = {
    startDate: "2026-12-01",
    endDate: "2026-12-14",
    startTime: "00:00",
    endTime: "23:59",
    activityFilter: "active_only"
  };
  const state = makeDashboardState({ gmv: 0, alertCount: 12, highlightCount: 6 });
  const model = computeDashboardModel(state, filter, {});
  const html = renderDashboardView(model, filter, {});

  assert.ok(html.includes("xl:col-span-8") && html.includes('id="dash-chart-a2"'));
  assert.ok(html.includes("xl:col-span-4") && html.includes('id="dash-chart-a1"'));
  assert.ok(html.includes("xl:col-span-7") && html.includes('id="dash-chart-a3"'));
  assert.ok(html.includes("xl:col-span-5") && html.includes('id="dash-chart-a4-health"'));

  // Asymmetric ordering check: A2 (8 cols) paired with A1 (4 cols), A3 (7 cols) paired with A4 (5 cols)
  const idxA2 = html.indexOf("xl:col-span-8");
  const idxA1 = html.indexOf("xl:col-span-4");
  const idxA3 = html.indexOf("xl:col-span-7");
  const idxA4 = html.indexOf("xl:col-span-5");
  assert.ok(idxA2 < idxA1 && idxA1 < idxA3 && idxA3 < idxA4);

  assert.equal(/\bA[1-4]\./.test(html), false);
  assert.equal(html.includes("caption-text"), false);
  assert.equal(html.includes("btn-outline-cyan"), false);
  assert.equal(EMOJI_RE.test(html), false);

  const svgCount = (html.match(/<svg\b/g) || []).length;
  assert.ok(svgCount <= 1, `Expected <= 1 <svg icon, found ${svgCount}`);

  const emptyHtml = renderDashboardEmptyView({ accountsCount: 0 });
  assert.equal(emptyHtml.includes("caption-text"), false);
  assert.equal(emptyHtml.includes("btn-outline-cyan"), false);
  assert.equal(EMOJI_RE.test(emptyHtml), false);
  const emptySvgCount = (emptyHtml.match(/<svg\b/g) || []).length;
  assert.ok(emptySvgCount <= 1, `Expected <= 1 <svg icon in empty view, found ${emptySvgCount}`);
});

test("Task 3: Bảng So sánh Dự án appears before Cảnh báo Vận hành and alerts/highlights collapse to Top 5 with toggle", () => {
  const filter = {
    startDate: "2026-12-01",
    endDate: "2026-12-14",
    startTime: "00:00",
    endTime: "23:59",
    activityFilter: "active_only"
  };
  const state = makeDashboardState({ gmv: 0, alertCount: 12, highlightCount: 6 });
  const model = computeDashboardModel(state, filter, {});
  assert.equal(model.operational.alerts.length, 12);
  assert.equal(model.operational.highlights.length, 7);

  const collapsedHtml = renderDashboardView(model, filter, {
    showAllAlerts: false,
    showAllHighlights: false
  });

  const tableIdx = collapsedHtml.indexOf("Bảng So sánh Dự án");
  const alertsIdx = collapsedHtml.indexOf("Cảnh báo Vận hành");
  assert.ok(tableIdx > -1 && alertsIdx > -1 && tableIdx < alertsIdx);

  // Top 5 alerts & Top 5 highlights initially
  const alertRowsCollapsed = (collapsedHtml.match(/data-dash-alert-row/g) || []).length;
  const hlRowsCollapsed = (collapsedHtml.match(/data-dash-highlight-row/g) || []).length;
  assert.equal(alertRowsCollapsed, 5);
  assert.equal(hlRowsCollapsed, 5);
  assert.ok(collapsedHtml.includes('data-dash-action="toggle-alerts-limit"'));
  assert.ok(collapsedHtml.includes("Xem tất cả 12 cảnh báo"));
  assert.ok(collapsedHtml.includes('data-dash-action="toggle-highlights-limit"'));
  assert.ok(collapsedHtml.includes("Xem tất cả 7 điểm sáng"));

  const expandedHtml = renderDashboardView(model, filter, {
    showAllAlerts: true,
    showAllHighlights: true
  });
  const alertRowsExpanded = (expandedHtml.match(/data-dash-alert-row/g) || []).length;
  const hlRowsExpanded = (expandedHtml.match(/data-dash-highlight-row/g) || []).length;
  assert.equal(alertRowsExpanded, 12);
  assert.equal(hlRowsExpanded, 7);
});

test("Task 3: module contract preserved", () => {
  assert.equal(dashboardModule.id, "dashboard");
  assert.equal(defaultExport.cssUrl, "/frontend/modules/dashboard/style.css");
  assert.equal(typeof dashboardModule.mount, "function");
  assert.equal(typeof dashboardModule.unmount, "function");
});

test("Task 3: dashboard top summary fields can be toggled via checklist and persisted in localStorage", () => {
  const memStore = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k)
  };

  try {
    const initial = loadDashboardVisibleFields();
    assert.equal(initial.hasSavedPrefs, false);

    saveDashboardVisibleFields({
      scopeFilter: false,
      metaSummary: false,
      quickActions: false,
      cacheBanner: false,
      kpiSpend: true,
      kpiMessages: true,
      kpiCpr: false,
      kpiReach: false,
      kpiGmv: false
    });

    assert.ok(memStore.has(DASHBOARD_FIELDS_STORAGE_KEY));
    const reloaded = loadDashboardVisibleFields();
    assert.equal(reloaded.hasSavedPrefs, true);
    assert.equal(reloaded.fields.scopeFilter, false);
    assert.equal(reloaded.fields.kpiSpend, true);
    assert.equal(reloaded.fields.kpiMessages, true);
    assert.equal(reloaded.fields.kpiCpr, false);
    assert.equal(reloaded.fields.kpiGmv, false);

    const filter = {
      startDate: "2026-12-01",
      endDate: "2026-12-14",
      startTime: "00:00",
      endTime: "23:59",
      activityFilter: "active_only"
    };
    const state = makeDashboardState({ gmv: 15982000 });
    const model = computeDashboardModel(state, filter, {});
    const html = renderDashboardView(model, filter, {});

    assert.ok(html.includes('id="dash-field-menu-btn"'));
    assert.ok(html.includes(`Trường hiển thị (2/${DASHBOARD_FIELD_DEFINITIONS.length})`));
    assert.equal((html.match(/data-dash-field="/g) || []).length, DASHBOARD_FIELD_DEFINITIONS.length);
    assert.equal((html.match(/class="kpi-card\b/g) || []).length, 2);
    const menuStart = html.indexOf('id="dash-field-menu"');
    const menuEnd = html.indexOf("</div>\n        </div>", menuStart);
    const htmlWithoutMenu =
      menuStart > -1 && menuEnd > menuStart ? html.slice(0, menuStart) + html.slice(menuEnd) : html;
    assert.ok(htmlWithoutMenu.includes("Chi phí hệ thống"));
    assert.ok(htmlWithoutMenu.includes("Tin nhắn"));
    assert.equal(htmlWithoutMenu.includes("CP/KQ trung bình"), false);
    assert.equal(htmlWithoutMenu.includes("GMV &amp; ROAS"), false);
    assert.equal(htmlWithoutMenu.includes("Chỉ nhóm đang hoạt động"), false);
    assert.equal(htmlWithoutMenu.includes("Chọn dự án báo cáo"), false);
    assert.equal((html.match(/<svg\b/g) || []).length, 0);
  } finally {
    if (prevStorage === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = prevStorage;
    }
  }
});
