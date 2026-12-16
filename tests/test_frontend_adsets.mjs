import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_ROOT = path.resolve(__dirname, "..");

function loadAppContext() {
  const elements = new Map();
  const makeStubEl = (id) => ({
    id,
    value: "",
    checked: true,
    innerHTML: "",
    textContent: "",
    style: {},
    options: [],
    classList: { toggle() {}, add() {}, remove() {} },
    setSelectionRange() {},
    focus() {},
    appendChild() {},
    remove() {}
  });
  const context = {
    console,
    Date,
    Math,
    Set,
    Map,
    JSON,
    Array,
    Object,
    Number,
    String,
    Boolean,
    RegExp,
    Error,
    Promise,
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {}
    },
    fetch: async () => ({ ok: false }),
    document: {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, makeStubEl(id));
        return elements.get(id);
      },
      querySelectorAll: () => [],
      createElement: () => makeStubEl("dyn"),
      body: { appendChild() {} }
    },
    window: {
      addEventListener() {},
      print() {}
    },
    URL: {
      createObjectURL: () => "blob:test",
      revokeObjectURL: () => {}
    }
  };
  context.globalThis = context;
  const src = fs.readFileSync(path.join(WORKTREE_ROOT, "app.js"), "utf8");
  vm.runInNewContext(src, context, { filename: "app.js" });
  return context;
}

function makeThreeTierSample() {
  const adGroups = [
    {
      id: "ad_1",
      adId: "ad_1",
      adName: "Bài QC 1 - Video Cửa Lưới",
      adsetId: "as_1",
      adsetName: "Nhóm 01 - Tệp Chung",
      campaignId: "c_1",
      campaignName: "Mosfly Window HCM",
      name: "Bài QC 1 - Video Cửa Lưới",
      status: "active",
      delivery: "Đang hoạt động",
      spend: 500000,
      messages: 10,
      engagement: 200,
      impressions: 5000,
      reach: 3000,
      cpc: 2500,
      gmv: 0,
      includeInReport: true
    },
    {
      id: "ad_2",
      adId: "ad_2",
      adName: "Bài QC 2 - Ảnh Báo Giá",
      adsetId: "as_1",
      adsetName: "Nhóm 01 - Tệp Chung",
      campaignId: "c_1",
      campaignName: "Mosfly Window HCM",
      name: "Bài QC 2 - Ảnh Báo Giá",
      status: "active",
      delivery: "Đang hoạt động",
      spend: 300000,
      messages: 5,
      engagement: 100,
      impressions: 3000,
      reach: 2000,
      cpc: 3000,
      gmv: 0,
      includeInReport: true
    },
    {
      id: "ad_3",
      adId: "ad_3",
      adName: "Bài QC 3 - Đã Bỏ Tích",
      adsetId: "as_1",
      adsetName: "Nhóm 01 - Tệp Chung",
      campaignId: "c_1",
      campaignName: "Mosfly Window HCM",
      name: "Bài QC 3 - Đã Bỏ Tích",
      status: "active",
      delivery: "Đang hoạt động",
      spend: 150000,
      messages: 1,
      engagement: 20,
      impressions: 1000,
      reach: 800,
      cpc: 5000,
      gmv: 0,
      includeInReport: false
    },
    {
      id: "ad_4",
      adId: "ad_4",
      adName: "Bài QC Cam - Tệp Đại Lý",
      adsetId: "as_2",
      adsetName: "Nhóm 01 - Tệp Chung",
      campaignId: "c_2",
      campaignName: "Đại lý bên Campuchia",
      name: "Bài QC Cam - Tệp Đại Lý",
      status: "active",
      delivery: "Đang hoạt động",
      spend: 400000,
      messages: 8,
      engagement: 80,
      impressions: 4000,
      reach: 2500,
      cpc: 2000,
      gmv: 0,
      includeInReport: false
    }
  ];

  const dailyMetrics = [
    {
      isoDate: "2026-12-09",
      date: "09/12",
      adId: "ad_1",
      adName: "Bài QC 1 - Video Cửa Lưới",
      adsetId: "as_1",
      adsetName: "Nhóm 01 - Tệp Chung",
      campaignId: "c_1",
      campaignName: "Mosfly Window HCM",
      name: "Bài QC 1 - Video Cửa Lưới",
      spend: 500000,
      messages: 10,
      engagement: 200,
      impressions: 5000,
      reach: 3000,
      cpc: 2500,
      gmv: 0
    },
    {
      isoDate: "2026-12-09",
      date: "09/12",
      adId: "ad_2",
      adName: "Bài QC 2 - Ảnh Báo Giá",
      adsetId: "as_1",
      adsetName: "Nhóm 01 - Tệp Chung",
      campaignId: "c_1",
      campaignName: "Mosfly Window HCM",
      name: "Bài QC 2 - Ảnh Báo Giá",
      spend: 300000,
      messages: 5,
      engagement: 100,
      impressions: 3000,
      reach: 2000,
      cpc: 3000,
      gmv: 0
    },
    {
      isoDate: "2026-12-09",
      date: "09/12",
      adId: "ad_3",
      adName: "Bài QC 3 - Đã Bỏ Tích",
      adsetId: "as_1",
      adsetName: "Nhóm 01 - Tệp Chung",
      campaignId: "c_1",
      campaignName: "Mosfly Window HCM",
      name: "Bài QC 3 - Đã Bỏ Tích",
      spend: 150000,
      messages: 1,
      engagement: 20,
      impressions: 1000,
      reach: 800,
      cpc: 5000,
      gmv: 0
    },
    {
      isoDate: "2026-12-09",
      date: "09/12",
      adId: "ad_4",
      adName: "Bài QC Cam - Tệp Đại Lý",
      adsetId: "as_2",
      adsetName: "Nhóm 01 - Tệp Chung",
      campaignId: "c_2",
      campaignName: "Đại lý bên Campuchia",
      name: "Bài QC Cam - Tệp Đại Lý",
      spend: 400000,
      messages: 8,
      engagement: 80,
      impressions: 4000,
      reach: 2500,
      cpc: 2000,
      gmv: 0
    }
  ];

  return { adGroups, dailyMetrics };
}

test("buildThreeTierPickerTree organizes Campaign -> AdSet -> Ads with collapsed defaults and search auto-expand", () => {
  const ctx = loadAppContext();
  assert.equal(typeof ctx.buildThreeTierPickerTree, "function");

  const { adGroups } = makeThreeTierSample();
  const treeNoQuery = ctx.buildThreeTierPickerTree(adGroups, "");
  assert.equal(treeNoQuery.length, 2);

  const mosfly = treeNoQuery.find((c) => c.campaignName === "Mosfly Window HCM");
  assert.ok(mosfly);
  assert.equal(mosfly.adsets.length, 1);
  assert.equal(mosfly.adsets[0].ads.length, 3);
  assert.equal(mosfly.adsets[0].checkedCount, 2);
  assert.equal(mosfly.adsets[0].partiallyChecked, true);
  assert.equal(mosfly.adsets[0].allChecked, false);
  assert.equal(mosfly.autoExpand, false);
  assert.equal(mosfly.adsets[0].autoExpand, false);

  const treeMatchedChild = ctx.buildThreeTierPickerTree(adGroups, "Video Cửa Lưới");
  assert.equal(treeMatchedChild.length, 1);
  assert.equal(treeMatchedChild[0].autoExpand, true);
  assert.equal(treeMatchedChild[0].adsets[0].autoExpand, true);
  assert.equal(treeMatchedChild[0].adsets[0].ads.length, 1);
});

test("prepareReportRowsAndDaily rolls up ONLY selected child ads per AdSet and isolates identically-named AdSets across campaigns", () => {
  const ctx = loadAppContext();
  assert.equal(typeof ctx.prepareReportRowsAndDaily, "function");

  const { adGroups, dailyMetrics } = makeThreeTierSample();
  const reportData = {
    reportTitle: "BÁO CÁO TEST 3 TẦNG",
    dateRange: "09/12/2026 – 09/12/2026",
    accountId: "act_1",
    accountName: "Mosfly",
    adGroups,
    dailyMetrics,
    evaluation: { ketQua: "OK", danhGia: "OK", toiUu: "OK" }
  };

  // Mode 1: AdSet rollup -> Nhóm 01 should sum ONLY ad_1 (500k) + ad_2 (300k) = 800k, excluding ad_3 (150k) & ad_4 (400k in Campuchia)
  const adsetResult = ctx.prepareReportRowsAndDaily(reportData, {
    onlyActiveAds: true,
    reportRowLevel: "adset"
  });
  assert.equal(adsetResult.rows.length, 1);
  assert.equal(adsetResult.rows[0].name, "Nhóm 01 - Tệp Chung");
  assert.equal(adsetResult.rows[0].spend, 800000);
  assert.equal(adsetResult.rows[0].messages, 15);
  assert.equal(adsetResult.dailyRows.length, 1);
  assert.equal(adsetResult.dailyRows[0].name, "Nhóm 01 - Tệp Chung");
  assert.equal(adsetResult.dailyRows[0].spend, 800000);
  assert.equal(adsetResult.dailyRows[0].messages, 15);

  // Mode 2: Individual Ads -> lists Bài QC 1 and Bài QC 2 separately, excluding ad_3 & ad_4
  const adResult = ctx.prepareReportRowsAndDaily(reportData, {
    onlyActiveAds: true,
    reportRowLevel: "ad"
  });
  assert.equal(adResult.rows.length, 2);
  assert.deepEqual(
    adResult.rows.map((r) => r.name),
    ["Bài QC 1 - Video Cửa Lưới", "Bài QC 2 - Ảnh Báo Giá"]
  );
  assert.equal(adResult.dailyRows.length, 2);
  assert.deepEqual(
    adResult.dailyRows.map((d) => d.spend),
    [500000, 300000]
  );

  // Verify A4 HTML reflects both modes cleanly
  const htmlAdset = ctx.buildReportA4SheetHtml(reportData, {
    onlyActiveAds: true,
    reportRowLevel: "adset"
  });
  assert.ok(htmlAdset.includes("Nhóm 01 - Tệp Chung"));
  assert.ok(htmlAdset.includes("800.000"));
  assert.ok(!htmlAdset.includes("Bài QC 3 - Đã Bỏ Tích"));
  assert.ok(!htmlAdset.includes("Đại lý bên Campuchia"));

  const htmlAd = ctx.buildReportA4SheetHtml(reportData, {
    onlyActiveAds: true,
    reportRowLevel: "ad"
  });
  assert.ok(htmlAd.includes("Bài QC 1 - Video Cửa Lưới"));
  assert.ok(htmlAd.includes("Bài QC 2 - Ảnh Báo Giá"));
  assert.ok(!htmlAd.includes("Bài QC 3 - Đã Bỏ Tích"));
});

test("prepareReportRowsAndDaily preserves backward compatibility for legacy rows without adId or adsetId", () => {
  const ctx = loadAppContext();
  const legacyData = {
    reportTitle: "LEGACY REPORT",
    dateRange: "23/11/2026 – 26/11/2026",
    accountId: "act_legacy",
    adGroups: [
      {
        id: "camp_1",
        campaignName: "Chiến dịch A",
        name: "Nhóm QC A",
        status: "active",
        delivery: "Đang hoạt động",
        spend: 250000,
        messages: 5,
        includeInReport: true
      },
      {
        id: "camp_2",
        campaignName: "Chiến dịch A",
        name: "Nhóm QC B",
        status: "active",
        delivery: "Đang hoạt động",
        spend: 100000,
        messages: 1,
        includeInReport: false
      }
    ],
    dailyMetrics: [
      { isoDate: "2026-11-23", date: "23/11", campaignName: "Chiến dịch A", name: "Nhóm QC A", spend: 250000, messages: 5 },
      { isoDate: "2026-11-23", date: "23/11", campaignName: "Chiến dịch A", name: "Nhóm QC B", spend: 100000, messages: 1 }
    ]
  };

  const res = ctx.prepareReportRowsAndDaily(legacyData, {
    onlyActiveAds: true,
    reportRowLevel: "adset"
  });
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].name, "Nhóm QC A");
  assert.equal(res.dailyRows.length, 1);
  assert.equal(res.dailyRows[0].name, "Nhóm QC A");
});

test("picker inline handlers survive quotes/backslashes in names", () => {
  const ctx = loadAppContext();
  const mk = (id, ad) => ({
    id, adId: id, adName: ad, adsetId: "", adsetName: "Nhom 'A'\\x",
    campaignId: "", campaignName: "Camp 'B' \"q\"", name: ad, status: "active",
    delivery: "active", spend: 1, messages: 1, engagement: 1,
    impressions: 1, reach: 1, daily: []
  });
  const groups = [mk("a1", "Ad 1"), mk("a2", "Ad 2")];
  const calls = [];
  const html = ctx.buildPickerChecklistHtml(groups, {
    mode: "tree", onlyActive: false, searchQuery: "",
    expandedCampSet: new Set(["Camp 'B' \"q\""]), expandedAdSetSet: new Set(),
    onToggleItem: "rec", onToggleCampGroup: "rec", onToggleAdSetGroup: "rec",
    onToggleExpandCamp: "rec", onToggleExpandAdSet: "rec"
  });
  const he = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const handlers = [...html.matchAll(/on(?:change|click)="([^"]*)"/g)].map((m) => he(m[1]));
  assert.ok(handlers.length > 0);
  for (const h of handlers) {
    vm.runInNewContext(h, { rec: (...a) => calls.push(a), this: { checked: true }, decodeURIComponent });
  }
  const keys = calls.map((c) => c[0]);
  assert.ok(keys.includes("Camp 'B' \"q\""), JSON.stringify(keys));
});

test("Monitor View 1 rolls up 3-tier ads into 3 distinct Ad Sets, keeps spending/billing-issue Ad Sets under active_only, and renders all 3 Ad Set names in Radar", () => {
  const ctx = loadAppContext();
  const campName = "Page Cát Tường Minh_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!";
  const sampleState = {
    accounts: [{ id: "act_408844772592913", name: "Lái xe Cát Tường Minh", authMethod: "cookie" }],
    projects: [
      {
        id: "proj_laixe",
        name: "LÁI XE CÁT TƯỜNG MINH",
        accountId: "act_408844772592913",
        dateRange: "14/12/2026 00:00 – 14/12/2026 23:59",
        adGroups: [
          {
            id: "ad_1", adId: "1", adName: "Bài 1",
            adsetId: "as_1", adsetName: "W_GẦN CUỐI NĂM RỒI, BẠN ĐÃ NGHĨ ĐẾN VIỆC NÂNG CẤP BẰNG",
            campaignId: "c_1", campaignName: campName, name: "Bài 1",
            status: "active", delivery: "Lỗi thanh toán", budget: 325581, budgetType: "Hàng ngày",
            spend: 345088, messages: 4, impressions: 5205, reach: 3712, engagement: 120, cpc: 2800, ctr: 1.2, includeInReport: true
          },
          {
            id: "ad_2", adId: "2", adName: "Bài 2",
            adsetId: "as_2", adsetName: "W_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!",
            campaignId: "c_1", campaignName: campName, name: "Bài 2",
            status: "active", delivery: "Lỗi thanh toán / Phân phối", budget: 325581, budgetType: "Hàng ngày",
            spend: 330755, messages: 2, impressions: 13108, reach: 9919, engagement: 180, cpc: 2600, ctr: 1.3, includeInReport: true
          },
          {
            id: "ad_3a", adId: "3a", adName: "Bài 3A",
            adsetId: "as_3", adsetName: "MÀU ÁO LÍNH - HÀNH TRANG LẬP NGHIỆP 2027",
            campaignId: "c_1", campaignName: campName, name: "Bài 3A",
            status: "active", delivery: "Lỗi thanh toán", budget: 325581, budgetType: "Hàng ngày",
            spend: 300000, messages: 9, impressions: 9000, reach: 6000, engagement: 210, cpc: 2400, ctr: 1.5, includeInReport: true
          },
          {
            // Second child ad in same Ad Set as_3 that spent 112,507đ on 14/12 then was paused
            id: "ad_3b", adId: "3b", adName: "Bài 3B (Tắt cuối ngày)",
            adsetId: "as_3", adsetName: "MÀU ÁO LÍNH - HÀNH TRANG LẬP NGHIỆP 2027",
            campaignId: "c_1", campaignName: campName, name: "Bài 3B (Tắt cuối ngày)",
            status: "paused", delivery: "Đang tắt", budget: 325581, budgetType: "Hàng ngày",
            spend: 112507, messages: 3, impressions: 3898, reach: 2759, engagement: 90, cpc: 2500, ctr: 1.4, includeInReport: true
          },
          {
            id: "ad_4", adId: "4", adName: "Bài 4",
            adsetId: "as_4", adsetName: "W_Nhà giáo VN",
            campaignId: "c_1", campaignName: campName, name: "Bài 4",
            status: "paused", delivery: "Đang tắt", budget: 125581, budgetType: "Hàng ngày",
            spend: 0, messages: 0, impressions: 0, reach: 0, engagement: 0, cpc: 0, ctr: 0, includeInReport: true
          },
          {
            id: "ad_5", adId: "5", adName: "Bài 5",
            adsetId: "as_5", adsetName: "ĐÀO TẠO LÁI XE HẠNG B1/B2 CHỈ TỪ 18 TRIỆU",
            campaignId: "c_1", campaignName: campName, name: "Bài 5",
            status: "paused", delivery: "Đang tắt", budget: 150000, budgetType: "Hàng ngày",
            spend: 0, messages: 0, impressions: 0, reach: 0, engagement: 0, cpc: 0, ctr: 0, includeInReport: true
          }
        ],
        dailyMetrics: []
      }
    ]
  };
  ctx.__sample = sampleState;
  vm.runInNewContext("appState.accounts = __sample.accounts; appState.projects = __sample.projects;", ctx);

  ctx.onSelectMonitorScope("proj_laixe");
  const mctx = ctx.getMonitorViewContext();
  assert.equal(mctx.totalRawCount, 5, "Full list should count 5 Ad Sets (Nhóm quảng cáo), not 6 child ads");
  assert.equal(mctx.activeOnlyCount, 3, "Active filter should count 3 running/spending Ad Sets");
  assert.equal(mctx.adGroups.length, 3, "Monitor should display all 3 active/spending Ad Sets");
  assert.equal(mctx.totals.spend, 1088350, "Total spend must include paused child ad_3b that spent 112,507đ in the period");
  assert.equal(mctx.totals.messages, 18);

  const posHtml = ctx.document.getElementById("positive-campaigns-list").innerHTML;
  const negHtml = ctx.document.getElementById("negative-campaigns-list").innerHTML;
  const combinedRadar = posHtml + "\n" + negHtml;
  assert.ok(combinedRadar.includes("W_GẦN CUỐI NĂM RỒI"), "Radar must display Ad Set 1 name");
  assert.ok(combinedRadar.includes("W_BỘ ĐỘI XUẤT NGŨ"), "Radar must display Ad Set 2 name");
  assert.ok(combinedRadar.includes("MÀU ÁO LÍNH - HÀNH TRANG LẬP NGHIỆP 2027"), "Radar must display Ad Set 3 name");

  const tfootHtml = ctx.document.getElementById("monitor-adgroups-tfoot").innerHTML;
  assert.ok(tfootHtml.includes("976.743đ"), `AdSet budget 325,581 * 3 = 976,743đ must not be multiplied by child ads: ${tfootHtml}`);
});
