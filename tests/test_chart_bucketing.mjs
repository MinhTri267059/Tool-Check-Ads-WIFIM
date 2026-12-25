import test from "node:test";
import assert from "node:assert/strict";

import {
  bucketDailyRows,
  calcDateSpanDays,
  chooseChartGranularity,
  getGranularityBadgeLabel
} from "../frontend/shared/charts/date-bucketing.js";
import { buildDashboardDailyTrendOption } from "../frontend/shared/charts/dashboard-charts.js";
import { buildProjectDailyComboOption } from "../frontend/shared/charts/project-charts.js";

test("chooseChartGranularity thresholds, calcDateSpanDays, and badge labels", () => {
  assert.equal(calcDateSpanDays("2026-12-01", "2026-12-01"), 1);
  assert.equal(calcDateSpanDays("2026-01-01", "2026-12-31"), 365);
  assert.equal(calcDateSpanDays("invalid", "2026-12-31", 7), 7);

  assert.equal(chooseChartGranularity(1), "day");
  assert.equal(chooseChartGranularity(45), "day");
  assert.equal(chooseChartGranularity(46), "week");
  assert.equal(chooseChartGranularity(180), "week");
  assert.equal(chooseChartGranularity(181), "month");
  assert.equal(chooseChartGranularity(365), "month");

  assert.equal(getGranularityBadgeLabel("day"), "Theo ngày");
  assert.equal(getGranularityBadgeLabel("week"), "Gom theo tuần");
  assert.equal(getGranularityBadgeLabel("month"), "Gom theo tháng");
  assert.equal(getGranularityBadgeLabel("single_day"), "Chế độ 1 ngày");
});

test("bucketDailyRows groups weekly rows by ISO Monday and clamps week end to endDate", () => {
  // 60-day range -> week granularity
  // 2026-10-05 is Monday, 2026-10-07 is Wednesday, 2026-10-11 is Sunday
  // 2026-11-30 is Monday, 2026-12-02 is Wednesday (clamped to endDate 2026-12-03 Thursday)
  const rows = [
    { isoDate: "2026-10-05", spend: 100000, messages: 2, engagement: 20, cpc: 2500 },
    { isoDate: "2026-10-07", spend: 200000, messages: 3, engagement: 30, cpc: 2000 },
    { isoDate: "2026-10-07", spend: 50000, messages: 1, engagement: 10, clicks: 25 },
    { isoDate: "2026-12-02", spend: 400000, messages: 8, engagement: 50, cpc: 4000 }
  ];

  const res = bucketDailyRows(rows, {
    startDate: "2026-10-05",
    endDate: "2026-12-03"
  });

  assert.equal(res.granularity, "week");
  assert.equal(res.granularityLabel, "Gom theo tuần");
  assert.equal(res.daySpan, 60);
  assert.equal(res.buckets.length, 2);

  assert.equal(res.buckets[0].key, "2026-10-05");
  assert.equal(res.buckets[0].label, "05/10");
  assert.equal(res.buckets[0].tooltipTitle, "Tuần 05/10 – 11/10/2026");
  assert.equal(res.buckets[0].daysWithData, 2);
  assert.equal(res.buckets[0].spend, 350000);
  assert.equal(res.buckets[0].messages, 6);
  assert.equal(res.buckets[0].clicks, 165); // 40 + 100 + 25

  assert.equal(res.buckets[1].key, "2026-11-30");
  assert.equal(res.buckets[1].label, "30/11");
  assert.equal(res.buckets[1].tooltipTitle, "Tuần 30/11 – 03/12/2026");
  assert.equal(res.buckets[1].spend, 400000);
  assert.equal(res.buckets[1].messages, 8);
});

test("bucketDailyRows zero-fills 1-year monthly buckets and clamps at maxFillEndDate", () => {
  const rows = [
    { isoDate: "2026-02-10", spend: 300000, messages: 5 },
    { isoDate: "2026-11-15", spend: 600000, messages: 10 }
  ];

  const fullYear = bucketDailyRows(rows, {
    startDate: "2026-01-01",
    endDate: "2026-12-31"
  });

  assert.equal(fullYear.granularity, "month");
  assert.equal(fullYear.granularityLabel, "Gom theo tháng");
  assert.equal(fullYear.buckets.length, 12);
  assert.equal(fullYear.buckets[0].label, "Thg 01/26");
  assert.equal(fullYear.buckets[0].tooltipTitle, "Tháng 01/2026");
  assert.equal(fullYear.buckets[0].spend, 0);
  assert.equal(fullYear.buckets[0].daysWithData, 0);

  assert.equal(fullYear.buckets[1].label, "Thg 02/26");
  assert.equal(fullYear.buckets[1].spend, 300000);
  assert.equal(fullYear.buckets[1].daysWithData, 1);

  assert.equal(fullYear.buckets[11].label, "Thg 12/26");
  assert.equal(fullYear.buckets[11].spend, 0);

  const clamped = bucketDailyRows(rows, {
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    maxFillEndDate: "2026-11-20"
  });
  assert.equal(clamped.buckets.length, 11);
  assert.equal(clamped.buckets[clamped.buckets.length - 1].label, "Thg 11/26");
});

test("A3 & B1 monthly bucketing computes exact SUM(spend)/SUM(messages) cpr and preserves single-day fallback", () => {
  // Two days in Jan with different daily CPRs:
  // Day 1: spend=100,000, msgs=1 (daily CPR = 100,000)
  // Day 2: spend=200,000, msgs=9 (daily CPR = 22,222)
  // Average of daily CPRs = 61,111; exact bucket CPR = 300,000 / 10 = 30,000!
  const project = {
    id: "proj_year",
    name: "Dự án 1 năm",
    adGroups: [
      { id: "ag1", status: "active", spend: 900000, messages: 15, prevSpend: 500000, prevMessages: 10 }
    ],
    dailyMetrics: [
      { isoDate: "2026-01-05", spend: 100000, messages: 1 },
      { isoDate: "2026-01-20", spend: 200000, messages: 9 },
      { isoDate: "2026-12-10", spend: 600000, messages: 5 }
    ]
  };

  const a3Month = buildDashboardDailyTrendOption([project], {
    startDate: "2026-01-01",
    endDate: "2026-12-25",
    maxFillEndDate: "2026-12-25"
  });
  assert.equal(a3Month.mode, "daily");
  assert.equal(a3Month.granularity, "month");
  assert.equal(a3Month.granularityLabel, "Gom theo tháng");
  assert.equal(a3Month.option.xAxis.data.length, 12);
  assert.equal(a3Month.option.xAxis.data[0], "Thg 01/26");
  assert.equal(a3Month.option.xAxis.data[11], "Thg 12/26");
  assert.equal(a3Month.option.series[0].data[0].value, 300000);
  assert.equal(a3Month.option.series[1].data[0].value, 10);

  const b1Month = buildProjectDailyComboOption(project, {
    metric: "cpr",
    startDate: "2026-01-01",
    endDate: "2026-12-25",
    maxFillEndDate: "2026-12-25"
  });
  assert.equal(b1Month.mode, "daily");
  assert.equal(b1Month.granularity, "month");
  assert.equal(b1Month.granularityLabel, "Gom theo tháng");
  assert.equal(b1Month.option.xAxis.data.length, 12);
  assert.equal(b1Month.option.series[0].data[0].value, 300000);
  assert.equal(b1Month.option.series[1].data[0].value, 30000); // Exact SUM/SUM, not 61111
  assert.equal(b1Month.option.series[1].data[1].value, 0);     // Zero-filled Feb
  assert.equal(b1Month.option.series[1].data[11].value, 120000); // 600000 / 5

  // Single-day fallback preservation
  const oneDayProject = {
    ...project,
    dailyMetrics: [{ isoDate: "2026-12-14", date: "14/12", spend: 500000, messages: 8 }]
  };
  const a3Single = buildDashboardDailyTrendOption([oneDayProject], {
    startDate: "2026-12-14",
    endDate: "2026-12-14"
  });
  assert.equal(a3Single.mode, "single_day");
  assert.equal(a3Single.granularity, "single_day");
  assert.equal(a3Single.granularityLabel, "Chế độ 1 ngày");

  const b1Single = buildProjectDailyComboOption(oneDayProject, { metric: "messages" });
  assert.equal(b1Single.mode, "single_day_compare");
  assert.equal(b1Single.granularity, "single_day");
  assert.equal(b1Single.granularityLabel, "Chế độ 1 ngày");
});
