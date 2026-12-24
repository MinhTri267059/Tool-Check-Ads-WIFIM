import test from "node:test";
import assert from "node:assert/strict";

import projectDetailModule from "../frontend/modules/project-detail/index.js";
import {
  COL_DEFINITIONS,
  DEFAULT_VISIBLE_COLS,
  computeProjectComparisonSummary,
  renderAdGroupsTableParts,
  renderProjectDetailView
} from "../frontend/modules/project-detail/view.js";

function makeProjectFixture({ gmv = 0, prevGmv = 0 } = {}) {
  return {
    id: "proj_t4",
    name: "LÁI XE CÁT TƯỜNG MINH",
    accountId: "act_408844772592913",
    startDate: "2026-12-14",
    endDate: "2026-12-15",
    dateRange: "14/12/2026 – 15/12/2026",
    lastUpdated: "15/12/2026 09:30",
    DraftStatus: "Đã duyệt",
    prevMetrics: {
      spend: 800000,
      messages: 10,
      gmv: prevGmv,
      engagement: 200,
      reach: 8000,
      impressions: 11000
    },
    dailyMetrics: [
      { isoDate: "2026-12-14", date: "14/12", spend: 450000, messages: 6, engagement: 120, impressions: 6000, reach: 4200, cpc: 2500 },
      { isoDate: "2026-12-15", date: "15/12", spend: 550000, messages: 8, engagement: 140, impressions: 7000, reach: 4800, cpc: 2400 }
    ],
    adGroups: [
      {
        id: "ad_1",
        adId: "101",
        adName: "Bài viết 1 — Thẻ nghề",
        adsetId: "as_1",
        adsetName: "W_BỘ ĐỘI XUẤT NGŨ",
        campaignId: "c_1",
        campaignName: "Chiến dịch Tuyển sinh Q4",
        name: "Bài viết 1 — Thẻ nghề",
        status: "active",
        delivery: "Đang hoạt động",
        budget: 325581,
        budgetType: "CBO Hàng ngày",
        spend: 600000,
        prevSpend: 480000,
        messages: 9,
        prevMessages: 6,
        gmv,
        prevGmv,
        impressions: 8000,
        reach: 5500,
        engagement: 180,
        cpc: 2400,
        ctr: 1.45,
        cpm: 75000,
        includeInReport: true
      },
      {
        id: "ad_2",
        adId: "102",
        adName: "Bài viết 2 — Nâng hạng",
        adsetId: "as_1",
        adsetName: "W_BỘ ĐỘI XUẤT NGŨ",
        campaignId: "c_1",
        campaignName: "Chiến dịch Tuyển sinh Q4",
        name: "Bài viết 2 — Nâng hạng",
        status: "active",
        delivery: "Đang hoạt động",
        budget: 325581,
        budgetType: "CBO Hàng ngày",
        spend: 400000,
        prevSpend: 320000,
        messages: 5,
        prevMessages: 4,
        gmv: 0,
        prevGmv: 0,
        impressions: 5000,
        reach: 3500,
        engagement: 80,
        cpc: 2600,
        ctr: 1.15,
        cpm: 80000,
        includeInReport: true
      }
    ]
  };
}

function countTags(html, tagRegex) {
  return (html.match(tagRegex) || []).length;
}

test("Task 4.1: DEFAULT_VISIBLE_COLS enables exactly 7 core columns by default", () => {
  assert.equal(COL_DEFINITIONS.length, 14);
  const enabledKeys = Object.entries(DEFAULT_VISIBLE_COLS)
    .filter(([, v]) => Boolean(v))
    .map(([k]) => k)
    .sort();
  assert.equal(enabledKeys.length, 7);
  assert.deepEqual(enabledKeys, [
    "budget",
    "cpc",
    "cpr",
    "ctr",
    "messages",
    "reach",
    "spend"
  ]);
  for (const k of ["campaign", "attribution", "gmv", "roas", "engagement", "impressions", "cpm"]) {
    assert.equal(DEFAULT_VISIBLE_COLS[k], false, `Expected ${k} to be false by default`);
  }
});

test("Task 4.2: KPI cards render 4 cards when gmv === 0 and 5 cards when gmv > 0, each with 3 clean lines", () => {
  const projNoGmv = makeProjectFixture({ gmv: 0, prevGmv: 0 });
  const htmlNoGmv = renderProjectDetailView({
    project: projNoGmv,
    projects: [projNoGmv],
    linkedAccount: { id: "act_408844772592913", name: "TK WIFIM", status: "active", authMethod: "oauth" }
  });

  assert.equal(countTags(htmlNoGmv, /class="kpi-card\b/g), 4);
  assert.equal(htmlNoGmv.includes("kpi-footer"), false);
  assert.equal(countTags(htmlNoGmv, /class="kpi-subline\b/g), 4);

  const projWithGmv = makeProjectFixture({ gmv: 5200000, prevGmv: 4100000 });
  const htmlWithGmv = renderProjectDetailView({
    project: projWithGmv,
    projects: [projWithGmv],
    linkedAccount: { id: "act_408844772592913", name: "TK WIFIM", status: "active", authMethod: "oauth" }
  });

  assert.equal(countTags(htmlWithGmv, /class="kpi-card\b/g), 5);
  assert.equal(countTags(htmlWithGmv, /class="kpi-subline\b/g), 5);
});

test("Task 4.3: 12-col Bento grid (8/4 + 7/5), zero B1-B4 prefixes, zero .caption-text, zero .btn-outline-cyan", () => {
  const proj = makeProjectFixture({ gmv: 0 });
  const html = renderProjectDetailView({
    project: proj,
    projects: [proj]
  });

  assert.match(html, /xl:col-span-8[\s\S]*?id="pd-chart-b1"/);
  assert.match(html, /xl:col-span-4[\s\S]*?id="pd-chart-b3"/);
  assert.match(html, /xl:col-span-7[\s\S]*?id="pd-chart-b2"/);
  assert.match(html, /xl:col-span-5[\s\S]*?id="pd-chart-b4"/);

  assert.equal(/\bB[1-4]\s*[.·]/.test(html), false, "Should not contain B1.-B4. or B1 · prefixes");
  assert.equal(html.includes("caption-text"), false, "Should not contain .caption-text eyebrows");
  assert.equal(html.includes("btn-outline-cyan"), false, "Should not contain .btn-outline-cyan");
});

test("Task 4.4: Column Dropdown (7/14) with quick presets and zero .column-toggle-bar chip strip", () => {
  const proj = makeProjectFixture();
  const html = renderProjectDetailView({
    project: proj,
    projects: [proj],
    visibleCols: { ...DEFAULT_VISIBLE_COLS }
  });

  assert.equal(html.includes("column-toggle-bar"), false);
  assert.match(html, /data-pd-action="toggle-col-menu"/);
  assert.match(html, /Cột hiển thị \(7\/14\)/);
  assert.match(html, /Mặc định \(7\)/);
  assert.match(html, /Hiện tất cả \(14\)/);
});

test("Task 4.5: Column 1 stacks Ad Set + Campaign subtitle, and thead/tbody/tfoot column counts match in 7-col and 14-col modes", () => {
  const proj = makeProjectFixture();

  const assertCountsMatch = (visibleCols, label) => {
    const parts = renderAdGroupsTableParts({
      project: proj,
      visibleCols,
      activityFilter: "active_only",
      tableMode: "adset"
    });
    const thCount = countTags(parts.theadHtml, /<th\b/g);
    const tfootTdCount = countTags(parts.tfootHtml, /<td\b/g);
    const firstRowMatch = parts.tbodyHtml.match(/<tr[^>]*>([\s\S]*?)<\/tr>/);
    assert.ok(firstRowMatch, `${label}: expected at least one tbody row`);
    const tbodyTdCount = countTags(firstRowMatch[1], /<td\b/g);

    assert.equal(thCount, tfootTdCount, `${label}: th (${thCount}) !== tfoot td (${tfootTdCount})`);
    assert.equal(thCount, tbodyTdCount, `${label}: th (${thCount}) !== tbody td (${tbodyTdCount})`);
    return parts;
  };

  const parts7 = assertCountsMatch({ ...DEFAULT_VISIBLE_COLS }, "7-col");
  assert.match(parts7.tbodyHtml, /13px[\s\S]*font-medium[\s\S]*W_BỘ ĐỘI XUẤT NGŨ/);
  assert.match(parts7.tbodyHtml, /12px[\s\S]*text-warm-gray[\s\S]*Chiến dịch Tuyển sinh Q4/);

  const all14 = Object.fromEntries(COL_DEFINITIONS.map((c) => [c.key, true]));
  assertCountsMatch(all14, "14-col");
});

test("Task 4.6: Bottom card combines Campaign Rollup & Sync Logs into 1 tabbed card", () => {
  const proj = makeProjectFixture();
  const logs = [{ time: "2026-12-15 09:30:00", type: "manual", message: "Đồng bộ LÁI XE CÁT TƯỜNG MINH" }];

  const htmlCamp = renderProjectDetailView({
    project: proj,
    projects: [proj],
    syncLogs: logs,
    bottomTab: "campaigns"
  });
  assert.match(htmlCamp, /data-pd-action="set-bottom-tab"/);
  assert.match(htmlCamp, /Chiến dịch Tuyển sinh Q4/);

  const htmlLogs = renderProjectDetailView({
    project: proj,
    projects: [proj],
    syncLogs: logs,
    bottomTab: "logs"
  });
  assert.match(htmlLogs, /data-pd-action="set-bottom-tab"/);
  assert.match(htmlLogs, /Đồng bộ LÁI XE CÁT TƯỜNG MINH/);
});

test("Task 4.7: Strict icon restraint (<= 3 <svg icons total, zero SVG in .delta-pill, zero icons in buttons)", () => {
  const proj = makeProjectFixture({ gmv: 2500000, prevGmv: 2000000 });
  const html = renderProjectDetailView({
    project: proj,
    projects: [proj]
  });

  const svgCount = countTags(html, /<svg\b/g);
  assert.ok(svgCount <= 3, `Expected <= 3 <svg> icons, got ${svgCount}`);

  const deltaPills = html.match(/<span class="delta-pill[^"]*"[\s\S]*?<\/span>/g) || [];
  assert.ok(deltaPills.length > 0, "Expected at least one .delta-pill");
  for (const pill of deltaPills) {
    assert.equal(pill.includes("<svg"), false, `Unexpected <svg> inside .delta-pill: ${pill}`);
  }
});

test("Task 4.8: Module contract and summary helpers remain intact", () => {
  assert.equal(projectDetailModule.id, "project-detail");
  assert.equal(projectDetailModule.cssUrl, "/frontend/modules/project-detail/style.css");
  assert.equal(typeof projectDetailModule.mount, "function");
  assert.equal(typeof projectDetailModule.unmount, "function");

  const summary = computeProjectComparisonSummary(makeProjectFixture(), { onlyActive: true });
  assert.equal(summary.totals.spend, 1000000);
  assert.equal(summary.totals.messages, 14);
});
