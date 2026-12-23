import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
import {
  CHART_FONT_FAMILY,
  CLASSIC_PDF_PALETTE,
  SELINE_PALETTE,
  applyBaseChartTheme
} from "../frontend/shared/charts/seline-theme.js";
import { mountChart, renderChartSvg } from "../frontend/shared/charts/index.js";
import {
  buildDashboardDailyTrendOption,
  buildDashboardHealthAndPacingData,
  buildDashboardProjectComboOption,
  buildDashboardSpendShareOption,
  computeProjectDailyBudget
} from "../frontend/shared/charts/dashboard-charts.js";
import {
  buildPdfProjectChartsHtml,
  buildProjectContributionOption,
  buildProjectDailyComboOption,
  buildProjectFunnelAndFrequency,
  buildProjectPeriodDeltaOption
} from "../frontend/shared/charts/project-charts.js";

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

test("seline-theme and renderChartSvg apply Be Vietnam Pro, dashed grid, and dual PDF palettes", () => {
  assert.ok(CHART_FONT_FAMILY.includes("Be Vietnam Pro"));
  assert.equal(SELINE_PALETTE[0], "#1c1917");
  assert.equal(SELINE_PALETTE[1], "#3ba6f1");
  assert.equal(CLASSIC_PDF_PALETTE[1], "#1a9e52");

  const themed = applyBaseChartTheme(
    {
      xAxis: { type: "category", data: ["T2", "T3"] },
      yAxis: { type: "value" },
      series: [{ type: "bar", data: [100, 200] }]
    },
    "seline"
  );
  assert.equal(themed.yAxis.splitLine.lineStyle.type, "dashed");
  assert.equal(themed.yAxis.splitLine.lineStyle.color, "#e8e6e5");
  assert.ok(themed.textStyle.fontFamily.includes("Be Vietnam Pro"));

  const svgModern = renderChartSvg(
    {
      xAxis: { type: "category", data: ["A", "B"] },
      yAxis: { type: "value" },
      series: [{ type: "bar", data: [120, 80], itemStyle: { color: "#3ba6f1" } }]
    },
    { width: 420, height: 180, palette: "modern" }
  );
  assert.ok(svgModern.includes("<svg"));
  assert.ok(svgModern.includes("Be Vietnam Pro"));
  assert.ok(svgModern.includes("#3ba6f1"));

  const noContainerMount = mountChart(null, themed);
  assert.equal(noContainerMount.instance, null);
  noContainerMount.update(themed);
  noContainerMount.dispose();
});

test("A1 spend share donut groups Top 6 + Du an khac and handles 0d gracefully", () => {
  const projects = Array.from({ length: 8 }, (_, idx) => ({
    id: `p_${idx + 1}`,
    name: `Dự án ${idx + 1}`,
    adGroups: [
      {
        id: `ag_${idx + 1}`,
        status: "active",
        delivery: "Đang hoạt động",
        spend: (10 - idx) * 100000,
        messages: 10 - idx
      }
    ]
  }));

  const { option, meta } = buildDashboardSpendShareOption(projects, { onlyActive: true });
  assert.equal(meta.isEmpty, false);
  assert.equal(meta.activeProjectCount, 8);
  assert.equal(meta.items.length, 7, "Top 6 + 1 'Dự án khác'");
  assert.equal(meta.items[0].projectId, "p_1");
  assert.equal(meta.items[6].name, "Dự án khác");
  assert.equal(meta.items[6].otherCount, 2);
  assert.equal(meta.items[6].value, 300000 + 400000);
  assert.ok(option.title.text.includes("đ"));

  const zeroProjects = [
    { id: "pz", name: "Empty", adGroups: [{ id: "az", status: "paused", spend: 0, messages: 0 }] }
  ];
  const emptyRes = buildDashboardSpendShareOption(zeroProjects, { onlyActive: true });
  assert.equal(emptyRes.meta.isEmpty, true);
  assert.equal(emptyRes.meta.totalSpend, 0);
  assert.equal(emptyRes.option.title.text, "0đ");
  assert.ok(emptyRes.option.title.subtext.includes("Chưa phát sinh chi tiêu"));
});

test("A2 combo & A4 computeProjectDailyBudget deduplicate CBO campaigns and isolate shared accounts", () => {
  const cboProject = {
    id: "p_cbo",
    name: "Dự án CBO",
    accountId: "act_shared",
    adGroups: [
      { id: "ad1", campaignId: "c_1", adsetId: "as_1", status: "active", delivery: "Đang hoạt động", budgetType: "CBO Hàng ngày", budget: 325581, spend: 100000, messages: 4 },
      { id: "ad2", campaignId: "c_1", adsetId: "as_2", status: "active", delivery: "Đang hoạt động", budgetType: "CBO Hàng ngày", budget: 325581, spend: 120000, messages: 5 },
      { id: "ad3", campaignId: "c_1", adsetId: "as_3", status: "active", delivery: "Đang hoạt động", budgetType: "CBO Hàng ngày", budget: 325581, spend: 80000, messages: 3 },
      { id: "ad4", campaignId: "c_2", adsetId: "as_4", status: "active", delivery: "Đang hoạt động", budgetType: "Hàng ngày", budget: 150000, spend: 50000, messages: 0 },
      { id: "ad5", campaignId: "c_3", adsetId: "as_5", status: "paused", delivery: "Đang tắt", budgetType: "Hàng ngày", budget: 200000, spend: 0, messages: 0 }
    ]
  };
  const zeroBudgetSharedProj = {
    id: "p_csv",
    name: "Dự án CSV dùng chung TK",
    accountId: "act_shared",
    adGroups: [{ id: "csv1", status: "active", delivery: "Đang hoạt động", budgetType: "Ngân sách", budget: 0, spend: 200000, messages: 4 }]
  };
  const zeroBudgetSoloProj = {
    id: "p_solo",
    name: "Dự án riêng 1 TK",
    accountId: "act_solo",
    adGroups: [{ id: "s1", status: "active", delivery: "Đang hoạt động", budgetType: "Ngân sách", budget: 0, spend: 250000, messages: 5 }]
  };
  const accounts = [
    { id: "act_shared", dailyLimit: 5000000 },
    { id: "act_solo", dailyLimit: 1200000 }
  ];
  const allProjects = [cboProject, zeroBudgetSharedProj, zeroBudgetSoloProj];

  // CBO c_1 (325581 counted once) + ABO c_2 (150000) = 475581 (paused ad5 ignored)
  const cboBudget = computeProjectDailyBudget(cboProject, accounts, allProjects);
  assert.deepEqual(cboBudget, { budget: 475581, source: "configured" });

  // Shared account across 2 projects must NOT claim account.dailyLimit
  const sharedBudget = computeProjectDailyBudget(zeroBudgetSharedProj, accounts, allProjects);
  assert.deepEqual(sharedBudget, { budget: 0, source: "none" });

  // Solo account with 0 configured budget CAN fall back to account.dailyLimit
  const soloBudget = computeProjectDailyBudget(zeroBudgetSoloProj, accounts, allProjects);
  assert.deepEqual(soloBudget, { budget: 1200000, source: "account_limit" });

  const combo = buildDashboardProjectComboOption(allProjects, { metric: "cpr" });
  assert.equal(combo.option.series[0].itemStyle.color, "#1c1917");
  assert.equal(combo.option.series[1].lineStyle.color, "#3ba6f1");
  assert.equal(combo.option.series[0].data[0].projectId, "p_cbo");

  const { healthCounts, pacingRows } = buildDashboardHealthAndPacingData(allProjects, accounts, { daysCount: 1 });
  assert.equal(healthCounts.total, 7);
  assert.equal(healthCounts.effective, 5);
  assert.equal(healthCounts.noMessages, 1);
  assert.equal(healthCounts.paused, 1);
  const sharedRow = pacingRows.find((r) => r.projectId === "p_csv");
  assert.equal(sharedRow.budgetSource, "none");
  assert.equal(sharedRow.pacingPct, null);
  assert.ok(sharedRow.statusLabel.includes("Chưa có thông tin ngân sách ngày"));
});

test("A3 & B1 switch cleanly to single-day fallback without NaN/Infinity and handle multi-day trends", () => {
  const projOneDay = makeCatTuongMinhFixture();
  projOneDay.dailyMetrics = [
    { isoDate: "2026-12-14", date: "14/12", spend: 1088350, messages: 18 }
  ];
  projOneDay.adGroups[0].prevSpend = 300000;
  projOneDay.adGroups[0].prevMessages = 3;
  projOneDay.adGroups[0].prevReach = 3200;

  const a3Single = buildDashboardDailyTrendOption([projOneDay], {
    startDate: "2026-12-14",
    endDate: "2026-12-14"
  });
  assert.equal(a3Single.mode, "single_day");
  assert.equal(a3Single.option.series[0].data[0].value, 1088350);

  const b1Single = buildProjectDailyComboOption(projOneDay, { metric: "messages" });
  assert.equal(b1Single.mode, "single_day_compare");
  assert.equal(b1Single.option.xAxis.data.length, 4);
  for (const s of b1Single.option.series) {
    for (const pt of s.data) {
      assert.ok(Number.isFinite(pt.value), "B1 single_day_compare values must be finite");
      assert.ok(Number.isFinite(pt.rawValue), "B1 single_day_compare rawValue must be finite");
    }
  }

  const projMulti = {
    ...projOneDay,
    dailyMetrics: [
      { isoDate: "2026-12-13", date: "13/12", spend: 500000, messages: 8, engagement: 100, cpc: 2500 },
      { isoDate: "2026-12-14", date: "14/12", spend: 600000, messages: 12, engagement: 140, cpc: 2400 }
    ]
  };
  const a3Daily = buildDashboardDailyTrendOption([projMulti]);
  assert.equal(a3Daily.mode, "daily");
  assert.deepEqual(a3Daily.option.xAxis.data, ["13/12", "14/12"]);

  const b1Daily = buildProjectDailyComboOption(projMulti, { metric: "cpr" });
  assert.equal(b1Daily.mode, "daily");
  assert.equal(b1Daily.option.series[1].data[0].value, 62500);
  assert.equal(b1Daily.option.series[1].data[1].value, 50000);
});

test("B2 contribution, B3 frequency thresholds, and B4 inverted CP/KQ polarity + zero guards", () => {
  const proj = makeCatTuongMinhFixture();
  const contrib = buildProjectContributionOption(proj.adGroups, { level: "adset", onlyActive: true });
  assert.equal(contrib.rows.length, 3);
  const sumSpendPct = contrib.rows.reduce((acc, r) => acc + r.spendPct, 0);
  assert.ok(Math.abs(sumSpendPct - 100) <= 0.3);

  const emptyF = buildProjectFunnelAndFrequency({ impressions: 1000, reach: 0, engagement: 0, messages: 0 });
  assert.equal(emptyF.frequency, 0);
  assert.equal(emptyF.fatigueLevel, "empty");

  const freshF = buildProjectFunnelAndFrequency({ impressions: 1800, reach: 1000, engagement: 90, messages: 5 });
  assert.equal(freshF.frequency, 1.8);
  assert.equal(freshF.fatigueLevel, "fresh");

  const watchF = buildProjectFunnelAndFrequency({ impressions: 2700, reach: 1000, engagement: 90, messages: 5 });
  assert.equal(watchF.frequency, 2.7);
  assert.equal(watchF.fatigueLevel, "watch");

  const highF = buildProjectFunnelAndFrequency({ impressions: 3600, reach: 1000, engagement: 90, messages: 5 });
  assert.equal(highF.frequency, 3.6);
  assert.equal(highF.fatigueLevel, "high");

  // B4: CP/KQ dropping 80,000 -> 50,000 (-37.5%) must be positive (#0f766e)
  const deltaBetter = buildProjectPeriodDeltaOption([
    {
      status: "active",
      spend: 500000,
      messages: 10,
      reach: 5000,
      engagement: 200,
      impressions: 8000,
      prevSpend: 800000,
      prevMessages: 10,
      prevReach: 6000,
      prevEngagement: 200,
      prevImpressions: 9000
    }
  ]);
  assert.equal(deltaBetter.hasComparison, true);
  const cprItem = deltaBetter.items.find((i) => i.key === "cpr");
  assert.equal(cprItem.deltaPct, -37.5);
  assert.equal(cprItem.sentiment, "positive");
  assert.equal(cprItem.color, "#0f766e");

  const spendItem = deltaBetter.items.find((i) => i.key === "spend");
  assert.equal(spendItem.sentiment, "neutral");

  // B4 zero guard: messages = 0 & prevMessages = 0 (even when spend > 0 & prevSpend > 0) must never produce -100% or NaN for CP/KQ
  const deltaZeroMsgs = buildProjectPeriodDeltaOption([
    {
      status: "active",
      spend: 100000,
      messages: 0,
      reach: 0,
      engagement: 0,
      impressions: 1000,
      prevSpend: 200000,
      prevMessages: 0,
      prevReach: 0,
      prevEngagement: 0,
      prevImpressions: 2000
    }
  ]);
  const zeroCpr = deltaZeroMsgs.items.find((i) => i.key === "cpr");
  assert.equal(zeroCpr.deltaPct, null);
  const zeroReach = deltaZeroMsgs.items.find((i) => i.key === "reach");
  assert.equal(zeroReach.deltaPct, null);
});

test("buildPdfProjectChartsHtml emits 2 inline SVGs with Be Vietnam Pro and classic/modern themes", () => {
  const selectedGroups = [
    { name: "Nhóm 01 - Nhà phố", spend: 700000, messages: 14, impressions: 12000, reach: 8000, engagement: 320 },
    { name: "Nhóm 02 - Chung cư", spend: 300000, messages: 4, impressions: 6000, reach: 4200, engagement: 140 }
  ];
  const dailyRows = [
    { isoDate: "2026-12-13", date: "13/12", spend: 450000, messages: 8 },
    { isoDate: "2026-12-14", date: "14/12", spend: 550000, messages: 10 }
  ];
  const totals = { spend: 1000000, messages: 18, impressions: 18000, reach: 12200, engagement: 460 };

  const modernHtml = buildPdfProjectChartsHtml({ selectedGroups, dailyRows, totals, pdfTheme: "modern" });
  assert.ok(modernHtml.includes('class="pdf-charts-section"'));
  assert.ok(modernHtml.includes("break-inside: avoid"));
  assert.equal((modernHtml.match(/<svg\b/g) || []).length, 2);
  assert.ok(modernHtml.includes("Be Vietnam Pro"));
  assert.ok(modernHtml.includes("#3ba6f1"));
  assert.equal(EMOJI_RE.test(modernHtml), false);

  const classicHtml = buildPdfProjectChartsHtml(
    { selectedGroups, dailyRows: [{ isoDate: "2026-12-14", date: "14/12", spend: 1000000, messages: 18 }], totals },
    { pdfTheme: "classic" }
  );
  assert.equal((classicHtml.match(/<svg\b/g) || []).length, 2);
  assert.ok(classicHtml.includes("Phễu chuyển đổi"), "Single-day PDF left chart should fall back to 4-stage funnel");
  assert.ok(classicHtml.includes("Be Vietnam Pro"));
  assert.ok(classicHtml.includes("#1a9e52"));
  assert.equal(classicHtml.includes("#3ba6f1"), false);
  assert.equal(EMOJI_RE.test(classicHtml), false);
});

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function collectFrontendSourceFiles(dirPath) {
  const results = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (fullPath.replace(/\\/g, "/").endsWith("/frontend/vendor")) continue;
      results.push(...collectFrontendSourceFiles(fullPath));
    } else if (/\.(js|mjs|css)$/i.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

test("Task 6-7 integration: index.html uses modular /frontend/main.js without Google Fonts or legacy hero/mascot/ticker", () => {
  const indexHtml = fs.readFileSync(path.join(REPO_ROOT, "index.html"), "utf8");
  assert.ok(
    indexHtml.includes('<script type="module" src="/frontend/main.js">'),
    "index.html must load /frontend/main.js as ES module"
  );
  assert.ok(
    indexHtml.includes('<script src="/frontend/vendor/tailwindcss-browser.js"></script>'),
    "index.html must load local Tailwind browser runtime"
  );
  assert.ok(
    indexHtml.includes('<style type="text/tailwindcss">') && indexHtml.includes("--font-sans"),
    "index.html must configure @theme tokens for local Tailwind"
  );
  assert.ok(
    fs.existsSync(path.join(REPO_ROOT, "frontend", "vendor", "tailwindcss-browser.js")),
    "Local frontend/vendor/tailwindcss-browser.js must exist"
  );
  assert.equal(indexHtml.includes("cdn.tailwindcss.com"), false, "index.html must not use external Tailwind CDN");
  assert.equal(indexHtml.includes("fonts.googleapis.com"), false, "index.html must not reference Google Fonts");
  assert.equal(indexHtml.includes("hero-section"), false, "index.html must not contain .hero-section");
  assert.equal(indexHtml.includes("mascot-sticker"), false, "index.html must not contain .mascot-sticker");
  assert.equal(indexHtml.includes("stock-ticker-strip"), false, "index.html must not contain .stock-ticker-strip");
});

test("Task 6-7 integration: all 6 route modules import cleanly and export { id, cssUrl, mount, unmount }", async () => {
  const expectedIds = [
    "dashboard",
    "project-detail",
    "accounts",
    "report-studio",
    "batch-reports",
    "history"
  ];
  for (const modName of expectedIds) {
    const modPath = path.join(REPO_ROOT, "frontend", "modules", modName, "index.js");
    const imported = await import(pathToFileURL(modPath).href);
    const mod = imported.default || imported;
    assert.equal(mod.id, modName, `Module ${modName} must export id === "${modName}"`);
    assert.equal(
      mod.cssUrl,
      `/frontend/modules/${modName}/style.css`,
      `Module ${modName} must export cssUrl`
    );
    assert.equal(typeof mod.mount, "function", `Module ${modName} must export mount()`);
    assert.equal(typeof mod.unmount, "function", `Module ${modName} must export unmount()`);
  }
});

test("Task 6-7 integration: zero emojis across index.html & frontend/ (excluding vendor), zero SQL inspector dumps in history, and root app.js/styles.css removed", () => {
  const filesToScan = [
    path.join(REPO_ROOT, "index.html"),
    ...collectFrontendSourceFiles(path.join(REPO_ROOT, "frontend"))
  ];
  assert.ok(filesToScan.length > 10);

  for (const filePath of filesToScan) {
    const content = fs.readFileSync(filePath, "utf8");
    const rel = path.relative(REPO_ROOT, filePath).replace(/\\/g, "/");
    assert.equal(EMOJI_RE.test(content), false, `Found disallowed emoji in ${rel}`);
  }

  const historyDir = path.join(REPO_ROOT, "frontend", "modules", "history");
  for (const filePath of collectFrontendSourceFiles(historyDir)) {
    const content = fs.readFileSync(filePath, "utf8");
    const rel = path.relative(REPO_ROOT, filePath).replace(/\\/g, "/");
    assert.equal(content.includes("sqlite-schema-inspector"), false, `Disallowed sqlite-schema-inspector in ${rel}`);
    assert.equal(/\bPK\s*\/\s*FK\b/.test(content), false, `Disallowed raw SQL PK / FK dump string in ${rel}`);
  }

  assert.equal(fs.existsSync(path.join(REPO_ROOT, "app.js")), false, "Root monolithic app.js must be removed");
  assert.equal(fs.existsSync(path.join(REPO_ROOT, "styles.css")), false, "Root monolithic styles.css must be removed");
});
