import test from "node:test";
import assert from "node:assert/strict";

import {
  buildFbDatePresets,
  calcDeltaPercent,
  computePreviousWindow,
  fmtCompactVN,
  fmtCurrency,
  fmtPercent,
  fmtVN
} from "../frontend/core/format.js";
import { createRouter, matchRoutePattern, parseUrl } from "../frontend/core/router.js";
import { createStore, sliceProjectForWindow } from "../frontend/core/store.js";
import { icon } from "../frontend/shared/icons.js";
import {
  buildPickerChecklistHtml,
  buildThreeTierPickerTree,
  classifyOperationalItems,
  computeTotalsFromAdGroups,
  generateAutoEvaluation,
  isActiveCampaignRow,
  isBillingOrDeliveryIssueRow,
  parseMetaAdsExportText,
  rollupAdGroupsByAdSet
} from "../frontend/shared/adgroups.js";

const EMOJI_RE = /\p{Extended_Pictographic}/u;

function makeCatTuongMinhFixture() {
  const campName = "Page Cát Tường Minh_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!";
  return {
    id: "proj_laixe",
    name: "LÁI XE CÁT TƯỜNG MINH",
    accountId: "act_408844772592913",
    startDate: "2026-12-14",
    endDate: "2026-12-14",
    dateRange: "14/12/2026 00:00 – 14/12/2026 23:59",
    adGroups: [
      {
        id: "ad_1",
        adId: "1",
        adName: "Bài 1",
        adsetId: "as_1",
        adsetName: "W_GẦN CUỐI NĂM RỒI, BẠN ĐÃ NGHĨ ĐẾN VIỆC NÂNG CẤP BẰNG",
        campaignId: "c_1",
        campaignName: campName,
        name: "Bài 1",
        status: "active",
        delivery: "Lỗi thanh toán",
        budget: 325581,
        budgetType: "Hàng ngày",
        spend: 345088,
        messages: 4,
        impressions: 5205,
        reach: 3712,
        engagement: 120,
        cpc: 2800,
        ctr: 1.2,
        includeInReport: true
      },
      {
        id: "ad_2",
        adId: "2",
        adName: "Bài 2",
        adsetId: "as_2",
        adsetName: "W_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!",
        campaignId: "c_1",
        campaignName: campName,
        name: "Bài 2",
        status: "active",
        delivery: "Lỗi thanh toán / Phân phối",
        budget: 325581,
        budgetType: "Hàng ngày",
        spend: 330755,
        messages: 2,
        impressions: 13108,
        reach: 9919,
        engagement: 180,
        cpc: 2600,
        ctr: 1.3,
        includeInReport: true
      },
      {
        id: "ad_3a",
        adId: "3a",
        adName: "Bài 3A",
        adsetId: "as_3",
        adsetName: "MÀU ÁO LÍNH - HÀNH TRANG LẬP NGHIỆP 2027",
        campaignId: "c_1",
        campaignName: campName,
        name: "Bài 3A",
        status: "active",
        delivery: "Lỗi thanh toán",
        budget: 325581,
        budgetType: "Hàng ngày",
        spend: 300000,
        messages: 9,
        impressions: 9000,
        reach: 6000,
        engagement: 210,
        cpc: 2400,
        ctr: 1.5,
        includeInReport: true
      },
      {
        id: "ad_3b",
        adId: "3b",
        adName: "Bài 3B (Tắt cuối ngày)",
        adsetId: "as_3",
        adsetName: "MÀU ÁO LÍNH - HÀNH TRANG LẬP NGHIỆP 2027",
        campaignId: "c_1",
        campaignName: campName,
        name: "Bài 3B (Tắt cuối ngày)",
        status: "paused",
        delivery: "Đang tắt",
        budget: 325581,
        budgetType: "Hàng ngày",
        spend: 112507,
        messages: 3,
        impressions: 3898,
        reach: 2759,
        engagement: 90,
        cpc: 2500,
        ctr: 1.4,
        includeInReport: true
      },
      {
        id: "ad_4",
        adId: "4",
        adName: "Bài 4",
        adsetId: "as_4",
        adsetName: "W_Nhà giáo VN",
        campaignId: "c_1",
        campaignName: campName,
        name: "Bài 4",
        status: "paused",
        delivery: "Đang tắt",
        budget: 125581,
        budgetType: "Hàng ngày",
        spend: 0,
        messages: 0,
        impressions: 0,
        reach: 0,
        engagement: 0,
        cpc: 0,
        ctr: 0,
        includeInReport: true
      },
      {
        id: "ad_5",
        adId: "5",
        adName: "Bài 5",
        adsetId: "as_5",
        adsetName: "ĐÀO TẠO LÁI XE HẠNG B1/B2 CHỈ TỪ 18 TRIỆU",
        campaignId: "c_1",
        campaignName: campName,
        name: "Bài 5",
        status: "paused",
        delivery: "Đang tắt",
        budget: 150000,
        budgetType: "Hàng ngày",
        spend: 0,
        messages: 0,
        impressions: 0,
        reach: 0,
        engagement: 0,
        cpc: 0,
        ctr: 0,
        includeInReport: true
      }
    ],
    dailyMetrics: []
  };
}

test("router matchRoutePattern, parseUrl normalization, and module unmount/mount lifecycle", async () => {
  assert.deepEqual(matchRoutePattern("/projects/:id", "/projects/proj_cat_tuong"), {
    id: "proj_cat_tuong"
  });
  assert.equal(matchRoutePattern("/projects/:id", "/dashboard"), null);
  assert.deepEqual(matchRoutePattern("/dashboard", "/"), {});

  assert.deepEqual(parseUrl("/"), { pathname: "/dashboard", query: {} });
  assert.deepEqual(parseUrl("/reports?projectId=p1&tab=preview"), {
    pathname: "/reports",
    query: { projectId: "p1", tab: "preview" }
  });

  const events = [];
  const outletEl = { innerHTML: "" };
  const modDashboard = {
    id: "dashboard",
    mount(_el, ctx) {
      events.push(`mount:dashboard:${ctx.pathname}`);
    },
    unmount() {
      events.push("unmount:dashboard");
    }
  };
  const modProject = {
    id: "project-detail",
    mount(_el, ctx) {
      events.push(`mount:project:${ctx.params.id}`);
    },
    unmount() {
      events.push("unmount:project");
    }
  };

  const router = createRouter({
    outletEl,
    routes: [
      { pattern: "/dashboard", module: modDashboard },
      { pattern: "/projects/:id", module: modProject }
    ]
  });

  await router.navigate("/");
  await router.navigate("/projects/proj_laixe");
  assert.deepEqual(events, [
    "mount:dashboard:/dashboard",
    "unmount:dashboard",
    "mount:project:proj_laixe"
  ]);
  assert.equal(router.getCurrentRoute().params.id, "proj_laixe");
});

test("store.sliceProjectForWindow aggregates sub-window dailyMetrics without mutating source project", () => {
  const originalProject = {
    id: "p1",
    name: "Test Project",
    startDate: "2026-12-10",
    endDate: "2026-12-14",
    startTime: "00:00",
    endTime: "23:59",
    adGroups: [
      {
        id: "ad_1",
        adId: "ad_1",
        adName: "Video 01",
        adsetId: "as_1",
        adsetName: "Nhom 1",
        campaignId: "c_1",
        campaignName: "Camp 1",
        name: "Video 01",
        status: "active",
        delivery: "Đang hoạt động",
        budget: 300000,
        spend: 350000,
        messages: 7,
        impressions: 7000,
        reach: 5000,
        engagement: 140,
        cpc: 2500,
        includeInReport: true
      }
    ],
    dailyMetrics: [
      {
        isoDate: "2026-12-10",
        date: "10/12",
        adId: "ad_1",
        adName: "Video 01",
        adsetId: "as_1",
        adsetName: "Nhom 1",
        campaignId: "c_1",
        campaignName: "Camp 1",
        spend: 150000,
        messages: 3,
        impressions: 3000,
        reach: 2200,
        engagement: 60,
        cpc: 2500
      },
      {
        isoDate: "2026-12-14",
        date: "14/12",
        adId: "ad_1",
        adName: "Video 01",
        adsetId: "as_1",
        adsetName: "Nhom 1",
        campaignId: "c_1",
        campaignName: "Camp 1",
        spend: 200000,
        messages: 4,
        impressions: 4000,
        reach: 2800,
        engagement: 80,
        cpc: 2500
      }
    ]
  };

  const s = createStore({ accounts: [], projects: [originalProject] });
  const sliced = s.sliceProjectForWindow(originalProject, "2026-12-14", "2026-12-14");

  assert.equal(sliced.startDate, "2026-12-14");
  assert.equal(sliced.endDate, "2026-12-14");
  assert.equal(sliced.dailyMetrics.length, 1);
  assert.equal(sliced.adGroups.length, 1);
  assert.equal(sliced.adGroups[0].spend, 200000);
  assert.equal(sliced.adGroups[0].messages, 4);
  assert.equal(sliced.adGroups[0].budget, 300000);

  // Original project remains untouched
  assert.equal(originalProject.startDate, "2026-12-10");
  assert.equal(originalProject.endDate, "2026-12-14");
  assert.equal(originalProject.adGroups[0].spend, 350000);
  assert.equal(originalProject.adGroups[0].messages, 7);
  assert.equal(originalProject.dailyMetrics.length, 2);

  // Legacy project without dailyMetrics returns safe copy gracefully
  const legacy = { id: "leg", name: "Legacy", startDate: "2026-12-01", endDate: "2026-12-07", adGroups: [{ id: "a", spend: 50000 }] };
  const legacySliced = sliceProjectForWindow(legacy, "2026-12-05", "2026-12-05");
  assert.equal(legacySliced.adGroups[0].spend, 50000);
  assert.notEqual(legacySliced.adGroups, legacy.adGroups);
});

test("rollupAdGroupsByAdSet & classifyOperationalItems on LAI XE CAT TUONG MINH fixture", () => {
  const proj = makeCatTuongMinhFixture();
  const rolledAll = rollupAdGroupsByAdSet(proj.adGroups, {
    id: proj.id,
    name: proj.name,
    accountId: proj.accountId,
    accountName: "Lái xe Cát Tường Minh"
  });

  assert.equal(rolledAll.length, 5, "Must roll 6 child ads into 5 distinct Ad Sets");
  const activeAdSets = rolledAll.filter(isActiveCampaignRow);
  assert.equal(activeAdSets.length, 3, "Must identify 3 active/spending Ad Sets");

  const totals = computeTotalsFromAdGroups(activeAdSets);
  assert.equal(totals.spend, 1088350);
  assert.equal(totals.messages, 18);

  const { highlights, alerts } = classifyOperationalItems(activeAdSets);
  assert.ok(highlights.some((h) => h.adsetName.includes("MÀU ÁO LÍNH")));
  assert.ok(alerts.some((a) => a.tags.includes("billing_issue") && a.reason.includes("Lỗi thanh toán")));
  assert.ok(alerts.some((a) => a.tags.includes("high_cpr") && a.adsetName.includes("W_BỘ ĐỘI XUẤT NGŨ")));
  assert.ok(isBillingOrDeliveryIssueRow(activeAdSets[0]));

  const serialized = JSON.stringify({ highlights, alerts });
  assert.equal(EMOJI_RE.test(serialized), false, "Operational items must contain zero emojis");
});

test("icon() returns 1.5px monochrome SVG with zero emojis and buildPickerChecklistHtml uses SVGs", () => {
  const requiredIcons = [
    "dashboard", "folder", "users", "file-text", "package", "clock", "refresh",
    "plus", "search", "check", "alert", "chevron-right", "chevron-down", "upload",
    "download", "help", "printer", "layers", "sliders", "trash", "link", "key",
    "eye", "sparkles"
  ];
  for (const name of requiredIcons) {
    const svg = icon(name, 16);
    assert.ok(svg.startsWith("<svg "), `Expected <svg> for ${name}`);
    assert.ok(svg.includes('stroke-width="1.5"'), `Expected 1.5px stroke for ${name}`);
    assert.ok(svg.includes('stroke="currentColor"'), `Expected monochrome currentColor for ${name}`);
    assert.equal(EMOJI_RE.test(svg), false, `Icon ${name} must not contain emojis`);
  }

  const proj = makeCatTuongMinhFixture();
  const tree = buildThreeTierPickerTree(proj.adGroups, "");
  assert.equal(tree.length, 1);
  assert.equal(tree[0].adsets.length, 5);

  const pickerHtml = buildPickerChecklistHtml(proj.adGroups, {
    mode: "tree",
    onlyActive: false,
    expandedCampSet: new Set([tree[0].campaignKey]),
    expandedAdSetSet: new Set()
  });
  assert.ok(pickerHtml.includes('data-picker-action="toggle-camp"'));
  assert.ok(pickerHtml.includes("<svg "));
  assert.equal(EMOJI_RE.test(pickerHtml), false, "Picker HTML must contain zero emojis");
});

test("format helpers, CSV parser, and generateAutoEvaluation handle edge cases cleanly", () => {
  assert.equal(fmtVN(1088350), "1.088.350");
  assert.equal(fmtCurrency(1088350), "1.088.350đ");
  assert.equal(fmtCompactVN(1500000), "1,5 tr");
  assert.equal(fmtPercent(12.34, 1), "12,3%");
  assert.equal(calcDeltaPercent(0, 0), null);
  assert.equal(calcDeltaPercent(100, 0), null);
  assert.equal(calcDeltaPercent(50000, 80000), -37.5);

  const win = computePreviousWindow("2026-12-14", "2026-12-14", "prev_period");
  assert.deepEqual(win, { cmpStart: "2026-12-13", cmpEnd: "2026-12-13", days: 1 });

  const presets = buildFbDatePresets("2026-12-15");
  assert.equal(presets.yesterday.start, "2026-12-14");
  assert.equal(presets.last_7d.start, "2026-12-09");

  const csv = [
    "Tên chiến dịch,Tên nhóm quảng cáo,Phân phối,Kết quả,Số tiền đã chi tiêu,Lượt hiển thị,Người tiếp cận",
    "Camp A,Nhóm 1,Đang hoạt động,10,500000,5000,3000"
  ].join("\n");
  const parsed = parseMetaAdsExportText(csv);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].spend, 500000);
  assert.equal(parsed[0].messages, 10);

  const ev = generateAutoEvaluation("CÁT TƯỜNG MINH", parsed);
  assert.ok(ev.ketQua.includes("10 tin nhắn"));
  assert.ok(ev.danhGia.includes("Nhóm 1"));
  assert.equal(EMOJI_RE.test(JSON.stringify(ev)), false);
});
