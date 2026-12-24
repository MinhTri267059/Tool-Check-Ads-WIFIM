import test from "node:test";
import assert from "node:assert/strict";

import { icon } from "../frontend/shared/icons.js";
import {
  buildPickerChecklistHtml,
  buildThreeTierPickerTree,
  classifyOperationalItems
} from "../frontend/shared/adgroups.js";
import { applyBaseChartTheme } from "../frontend/shared/charts/seline-theme.js";
import { renderChartSvg } from "../frontend/shared/charts/index.js";
import {
  buildDashboardDailyTrendOption,
  buildDashboardProjectComboOption
} from "../frontend/shared/charts/dashboard-charts.js";
import {
  buildProjectContributionOption,
  buildProjectDailyComboOption,
  buildProjectPeriodDeltaOption
} from "../frontend/shared/charts/project-charts.js";

const EMOJI_RE = /\p{Extended_Pictographic}/u;

function makeLongVnFixture() {
  const longCampaign =
    "Page Cát Tường Minh_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!";
  return {
    id: "proj_ctm",
    name: "LÁI XE CÁT TƯỜNG MINH TP.HCM",
    accountId: "act_408844772592913",
    adGroups: [
      {
        id: "ad_1",
        adId: "1",
        adName: "Bài 1 - Video Thực Hành Sa Hình",
        adsetId: "as_1",
        adsetName: "W_GẦN CUỐI NĂM RỒI, BẠN ĐÃ NGHĨ ĐẾN VIỆC NÂNG CẤP BẰNG",
        campaignId: "c_1",
        campaignName: longCampaign,
        name: "Bài 1 - Video Thực Hành Sa Hình",
        status: "active",
        delivery: "Đang hoạt động",
        budget: 325581,
        budgetType: "Hàng ngày",
        spend: 345088,
        prevSpend: 290000,
        messages: 4,
        prevMessages: 3,
        impressions: 5205,
        prevImpressions: 4800,
        reach: 3712,
        prevReach: 3400,
        engagement: 120,
        prevEngagement: 95,
        cpc: 2800,
        ctr: 1.2,
        includeInReport: true
      },
      {
        id: "ad_2a",
        adId: "2a",
        adName: "Bài 2A - Ưu Đãi Bộ Đội Xuất Ngũ",
        adsetId: "as_2",
        adsetName: "W_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!",
        campaignId: "c_1",
        campaignName: longCampaign,
        name: "Bài 2A - Ưu Đãi Bộ Đội Xuất Ngũ",
        status: "active",
        delivery: "Đang hoạt động",
        budget: 325581,
        budgetType: "Hàng ngày",
        spend: 330755,
        prevSpend: 310000,
        messages: 6,
        prevMessages: 4,
        impressions: 13108,
        prevImpressions: 11200,
        reach: 9919,
        prevReach: 8700,
        engagement: 180,
        prevEngagement: 150,
        cpc: 2600,
        ctr: 1.3,
        includeInReport: true
      },
      {
        id: "ad_2b",
        adId: "2b",
        adName: "Bài 2B - Hình Ảnh Khai Giảng Khóa Mới",
        adsetId: "as_2",
        adsetName: "W_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!",
        campaignId: "c_1",
        campaignName: longCampaign,
        name: "Bài 2B - Hình Ảnh Khai Giảng Khóa Mới",
        status: "active",
        delivery: "Đang hoạt động",
        budget: 325581,
        budgetType: "Hàng ngày",
        spend: 180000,
        prevSpend: 150000,
        messages: 3,
        prevMessages: 2,
        impressions: 4200,
        prevImpressions: 3900,
        reach: 3100,
        prevReach: 2900,
        engagement: 85,
        prevEngagement: 70,
        cpc: 2400,
        ctr: 1.4,
        includeInReport: true
      }
    ],
    dailyMetrics: [
      {
        isoDate: "2026-12-13",
        date: "13/12",
        spend: 420000,
        messages: 6,
        engagement: 160,
        cpc: 2600
      },
      {
        isoDate: "2026-12-14",
        date: "14/12",
        spend: 435843,
        messages: 7,
        engagement: 225,
        cpc: 2500
      }
    ]
  };
}

test("Task 2.1: seline-theme sets axis label fontSize to 11 (micro tier) and legend textStyle fontSize to 12", () => {
  const themed = applyBaseChartTheme(
    {
      legend: { top: 0, left: 0, data: ["Chi phí", "Tin nhắn"] },
      xAxis: { type: "category", data: ["13/12", "14/12"] },
      yAxis: [
        { type: "value", name: "Chi phí" },
        { type: "value", name: "Tin nhắn" }
      ],
      series: [{ type: "bar", name: "Chi phí", data: [100, 200] }]
    },
    "seline"
  );

  assert.equal(themed.xAxis.axisLabel.fontSize, 11);
  assert.equal(themed.yAxis[0].axisLabel.fontSize, 11);
  assert.equal(themed.yAxis[1].axisLabel.fontSize, 11);
  assert.equal(themed.yAxis[0].nameTextStyle.fontSize, 11);
  assert.equal(themed.legend.textStyle.fontSize, 12);
});

test("Task 2.2: A2 combo and B1 multi-day combo align legend.left === 0 with grid.top >= 42 to prevent right yAxis.name collision", () => {
  const proj = makeLongVnFixture();

  const a2 = buildDashboardProjectComboOption([proj], { metric: "messages" });
  assert.equal(a2.option.legend.left, 0);
  assert.equal(a2.option.legend.top, 0);
  assert.equal(a2.option.legend.right, undefined);
  assert.ok(
    a2.option.grid.top >= 42,
    `Expected A2 grid.top >= 42, got ${a2.option.grid.top}`
  );

  const b1 = buildProjectDailyComboOption(proj, { metric: "messages" });
  assert.equal(b1.mode, "daily");
  assert.equal(b1.option.legend.left, 0);
  assert.equal(b1.option.legend.top, 0);
  assert.equal(b1.option.legend.right, undefined);
  assert.ok(
    b1.option.grid.top >= 42,
    `Expected B1 daily grid.top >= 42, got ${b1.option.grid.top}`
  );
});

test("Task 2.3: A3 single_day mode sets legend.left === 0, grid.top >= 52, grid.containLabel === true, and >= 25-char labels", () => {
  const proj = {
    ...makeLongVnFixture(),
    name: "W_GẦN CUỐI NĂM RỒI, BẠN ĐÃ NGHĨ ĐẾN VIỆC NÂNG CẤP BẰNG",
    dailyMetrics: [
      { isoDate: "2026-12-14", date: "14/12", spend: 855843, messages: 13 }
    ]
  };

  const a3 = buildDashboardDailyTrendOption([proj], {
    startDate: "2026-12-14",
    endDate: "2026-12-14"
  });
  assert.equal(a3.mode, "single_day");
  assert.equal(a3.option.legend.left, 0);
  assert.equal(a3.option.legend.top, 0);
  assert.equal(a3.option.legend.right, undefined);
  assert.ok(
    a3.option.grid.top >= 52,
    `Expected A3 single_day grid.top >= 52, got ${a3.option.grid.top}`
  );
  assert.equal(a3.option.grid.containLabel, true);

  const label = a3.option.yAxis.data[0];
  const charsBeforeEllipsis = label.replace(/…$/, "").length;
  assert.ok(
    charsBeforeEllipsis >= 25,
    `Expected >= 25 chars before ellipsis in A3 single_day label, got ${charsBeforeEllipsis} ("${label}")`
  );
});

test("Task 2.4: B2 contribution and B4 period delta set grid.containLabel === true and preserve >= 25-char Vietnamese labels before ellipsis", () => {
  const proj = makeLongVnFixture();
  const exact25Name = "W_GẦN CUỐI NĂM RỒI BẠN ƠI"; // 25 chars
  assert.equal(exact25Name.length, 25);

  const adGroupsWith25 = [
    ...proj.adGroups,
    {
      id: "ad_exact25",
      adId: "exact25",
      adName: exact25Name,
      adsetId: "as_exact25",
      adsetName: exact25Name,
      campaignId: "c_1",
      campaignName: "Camp",
      name: exact25Name,
      status: "active",
      delivery: "Đang hoạt động",
      spend: 120000,
      prevSpend: 100000,
      messages: 2,
      prevMessages: 2,
      impressions: 2000,
      prevImpressions: 1800,
      reach: 1500,
      prevReach: 1400,
      engagement: 60,
      prevEngagement: 50,
      includeInReport: true
    }
  ];

  const b2 = buildProjectContributionOption(adGroupsWith25, {
    level: "adset",
    onlyActive: true
  });
  assert.equal(b2.option.grid.containLabel, true);
  assert.equal(b2.option.legend.left, 0);

  const labels = b2.option.yAxis.data;
  assert.ok(
    labels.includes(exact25Name),
    `Expected 25-char label "${exact25Name}" not to be truncated, got ${JSON.stringify(labels)}`
  );
  const longTruncated = labels.find((l) => l.startsWith("W_GẦN CUỐI NĂM RỒI,"));
  assert.ok(longTruncated, "Expected long Vietnamese Ad Set label to be present");
  const prefixLen = longTruncated.replace(/…$/, "").length;
  assert.ok(
    prefixLen >= 25,
    `Expected >= 25 chars before ellipsis in B2 label, got ${prefixLen} ("${longTruncated}")`
  );

  const b4 = buildProjectPeriodDeltaOption(adGroupsWith25, { onlyActive: true });
  assert.equal(b4.hasComparison, true);
  assert.equal(b4.option.grid.containLabel, true);

  // Ensure SSR SVG rendering succeeds cleanly with containLabel: true
  const b2Svg = renderChartSvg(b2.option, { width: 520, height: 240 });
  const b4Svg = renderChartSvg(b4.option, { width: 460, height: 240 });
  assert.ok(b2Svg.includes("<svg"));
  assert.ok(b4Svg.includes("<svg"));
});

test("Task 2.5: classifyOperationalItems deduplicates billing/delivery issue text on 0d spend rows", () => {
  const zeroSpendBillingRow = {
    id: "as_billing_0",
    _projectId: "proj_1",
    _projectName: "Dự án A",
    adsetId: "as_billing_0",
    adsetName: "Nhóm Lỗi Thanh Toán 0đ",
    campaignName: "Chiến dịch A",
    status: "active",
    delivery: "Lỗi thanh toán / Phân phối",
    spend: 0,
    messages: 0,
    impressions: 0,
    reach: 0,
    engagement: 0
  };

  const { alerts } = classifyOperationalItems([zeroSpendBillingRow]);
  assert.equal(alerts.length, 1);
  const reason = alerts[0].reason;
  const occurrences = reason.split("Lỗi thanh toán / Phân phối").length - 1;
  assert.equal(
    occurrences,
    1,
    `Expected "Lỗi thanh toán / Phân phối" once in reason, got ${occurrences} in "${reason}"`
  );
  assert.ok(
    reason.includes("0đ chi tiêu"),
    `Expected reason to mention "0đ chi tiêu", got "${reason}"`
  );
  assert.equal(EMOJI_RE.test(reason), false);
});

test("Task 2.6: buildPickerChecklistHtml contains ZERO decorative folder/file-text/layers icons while keeping functional expand chevron SVGs", () => {
  const proj = makeLongVnFixture();
  const tree = buildThreeTierPickerTree(proj.adGroups, "");
  const campKey = tree[0].campaignKey;
  const multiAdSetKey = tree[0].adsets.find((a) => a.hasDistinctChildAds).adsetKey;

  const folderSvg = icon("folder", 13);
  const fileText13Svg = icon("file-text", 13);
  const fileText12Svg = icon("file-text", 12);
  const layersSvg = icon("layers", 13);
  const chevronDownSvg = icon("chevron-down", 12);

  const treeHtml = buildPickerChecklistHtml(proj.adGroups, {
    mode: "tree",
    onlyActive: false,
    expandedCampSet: new Set([campKey]),
    expandedAdSetSet: new Set([multiAdSetKey])
  });

  assert.ok(
    treeHtml.includes("<svg ") && treeHtml.includes(chevronDownSvg),
    "Tree picker must keep functional expand chevron SVGs"
  );
  assert.equal(
    treeHtml.includes(folderSvg),
    false,
    "Tree picker must not render decorative folder SVG"
  );
  assert.equal(
    treeHtml.includes(fileText12Svg) || treeHtml.includes(fileText13Svg),
    false,
    "Tree picker must not render decorative file-text SVG"
  );
  assert.equal(
    treeHtml.includes(layersSvg),
    false,
    "Tree picker must not render decorative layers SVG"
  );

  // Every <svg> in tree mode must belong solely to .tree-expand-btn
  const allSvgCount = (treeHtml.match(/<svg\b/g) || []).length;
  const expandBtnCount = (treeHtml.match(/class="tree-expand-btn"/g) || []).length;
  assert.ok(expandBtnCount >= 2);
  assert.equal(
    allSvgCount,
    expandBtnCount,
    `Expected every <svg> (${allSvgCount}) to be an expand chevron button (${expandBtnCount})`
  );

  const directAdHtml = buildPickerChecklistHtml(proj.adGroups, {
    mode: "direct_ad",
    onlyActive: false
  });
  assert.equal(
    directAdHtml.includes("<svg"),
    false,
    "direct_ad checklist rows have no expand chevrons so they must render zero decorative SVGs"
  );
  assert.equal(EMOJI_RE.test(treeHtml) || EMOJI_RE.test(directAdHtml), false);
});
