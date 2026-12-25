import test from "node:test";
import assert from "node:assert/strict";

import {
  buildCacheCoverageBannerHtml,
  summarizeCoverageAcrossProjects
} from "../frontend/shared/cache-banner.js";
import { createStore } from "../frontend/core/store.js";
import { buildThirtyDayChunks } from "../frontend/core/modals.js";

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

test("buildCacheCoverageBannerHtml renders empty, partial, complete, and syncing states cleanly without SVG/emoji", () => {
  assert.equal(buildCacheCoverageBannerHtml(null, null), "");
  assert.equal(
    buildCacheCoverageBannerHtml({ hasCoverageData: false, totalDays: 0, cachedDays: 0, missingDays: 0 }),
    ""
  );

  const partialHtml = buildCacheCoverageBannerHtml({
    hasCoverageData: true,
    totalDays: 365,
    cachedDays: 30,
    missingDays: 335,
    chunkCount: 12,
    isComplete: false
  });
  assert.ok(partialHtml.includes("cache-coverage-banner is-partial"));
  assert.ok(partialHtml.includes("30/365 ngày"));
  assert.ok(partialHtml.includes("335 ngày"));
  assert.ok(partialHtml.includes('data-cache-action="sync-missing"'));
  assert.ok(partialHtml.includes('data-cache-action="force-resync"'));

  const completeHtml = buildCacheCoverageBannerHtml({
    hasCoverageData: true,
    totalDays: 30,
    cachedDays: 30,
    missingDays: 0,
    chunkCount: 0,
    isComplete: true
  });
  assert.ok(completeHtml.includes("cache-coverage-banner is-complete"));
  assert.ok(completeHtml.includes("30/30 ngày"));
  assert.ok(completeHtml.includes('data-cache-action="force-resync"'));

  const syncingHtml = buildCacheCoverageBannerHtml(null, {
    active: true,
    currentChunk: 3,
    totalChunks: 12,
    chunkStart: "2026-03-02",
    chunkEnd: "2026-03-31"
  });
  assert.ok(syncingHtml.includes("cache-coverage-banner is-syncing"));
  assert.ok(syncingHtml.includes("3/12"));
  assert.ok(syncingHtml.includes('data-cache-action="cancel-sync"'));
  assert.ok(syncingHtml.includes("cache-progress-fill"));

  for (const html of [partialHtml, completeHtml, syncingHtml]) {
    assert.equal(html.includes("<svg"), false, "Must have zero <svg>");
    assert.equal(html.includes("btn-outline-cyan"), false, "Must have zero .btn-outline-cyan");
    assert.equal(html.includes("caption-text"), false, "Must have zero .caption-text");
    assert.equal(EMOJI_RE.test(html), false, "Must have zero emojis");
  }

  const agg = summarizeCoverageAcrossProjects(
    [
      { id: "p1", accountId: "act_1", cacheCoverage: { accountId: "act_1", totalDays: 30, cachedDays: 10, missingDays: 20, missingChunks: [1] } },
      { id: "p2", accountId: "act_1", cacheCoverage: { accountId: "act_1", totalDays: 30, cachedDays: 10, missingDays: 20, missingChunks: [1] } },
      { id: "p3", accountId: "act_2", cacheCoverage: { accountId: "act_2", totalDays: 30, cachedDays: 30, missingDays: 0, missingChunks: [] } }
    ]
  );
  assert.equal(agg.hasCoverageData, true);
  assert.equal(agg.accountCount, 2);
  assert.equal(agg.totalDays, 30);
  assert.equal(agg.cachedDays, 10);
  assert.equal(agg.missingDays, 20);
  assert.equal(agg.chunkCount, 1);
  assert.equal(agg.isComplete, false);
});

test("store.resolveProjectForWindow uses windowCacheState on exact window match and falls back to sliceProjectForWindow otherwise", () => {
  const s = createStore({
    projects: [
      {
        id: "proj_1",
        name: "Test Project",
        startDate: "2026-01-01",
        endDate: "2026-01-10",
        adGroups: [{ id: "ag_old", name: "Old", spend: 1000, messages: 1 }],
        dailyMetrics: [
          { isoDate: "2026-01-01", adId: "ad_1", adName: "Old", spend: 400, messages: 1 },
          { isoDate: "2026-01-05", adId: "ad_1", adName: "Old", spend: 600, messages: 2 }
        ]
      }
    ]
  });

  s.setWindowCacheState({
    startDate: "2026-01-01",
    endDate: "2026-01-07",
    projectsById: {
      proj_1: {
        campaigns: [{ id: "ag_cached", name: "From SQLite", spend: 5500, messages: 10 }],
        dailyMetrics: [{ isoDate: "2026-01-03", spend: 5500, messages: 10 }],
        coverage: { totalDays: 7, cachedDays: 7, missingDays: 0, missingChunks: [] },
        compareCoverage: { totalDays: 7, cachedDays: 7, missingDays: 0, missingChunks: [] }
      }
    }
  });

  const proj = s.getProjectById("proj_1");
  const hit = s.resolveProjectForWindow(proj, "2026-01-01", "2026-01-07");
  assert.equal(hit._isWindowSlice, true);
  assert.equal(hit.adGroups[0].id, "ag_cached");
  assert.equal(hit.adGroups[0].spend, 5500);
  assert.equal(hit.cacheCoverage.totalDays, 7);

  const fallback = s.resolveProjectForWindow(proj, "2026-01-01", "2026-01-03");
  assert.equal(fallback._isWindowSlice, true);
  assert.equal(fallback.dailyMetrics.length, 1);
  assert.equal(fallback.dailyMetrics[0].spend, 400);
  assert.equal(fallback.cacheCoverage, undefined);
});

test("store localStorage >400-row dailyMetrics guard strips localStorage copy without mutating in-memory state", () => {
  const storageMap = new Map();
  const prevLocalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => storageMap.get(k) ?? null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k)
  };

  try {
    const bigDaily = Array.from({ length: 450 }, (_, idx) => ({
      isoDate: "2026-01-01",
      spend: idx + 1
    }));
    const s = createStore();
    s.setState({
      projects: [
        { id: "p_big", name: "Big", dailyMetrics: bigDaily, adGroups: [] },
        { id: "p_small", name: "Small", dailyMetrics: [{ isoDate: "2026-01-01", spend: 10 }], adGroups: [] }
      ]
    });

    assert.equal(s.getState().projects[0].dailyMetrics.length, 450);

    const rawCached = storageMap.get("seline_ads_state_v3_clean");
    assert.ok(rawCached, "Expected localStorage cache to be written");
    const parsed = JSON.parse(rawCached);
    assert.equal(parsed.projects[0].dailyMetrics.length, 0);
    assert.equal(parsed.projects[1].dailyMetrics.length, 1);
  } finally {
    globalThis.localStorage = prevLocalStorage;
  }
});

test("buildThirtyDayChunks splits 359 days (2026-01-01 .. 2026-12-25) into 12 chunks of <= 30 days", () => {
  const chunks = buildThirtyDayChunks("2026-01-01", "2026-12-25", 30);
  assert.equal(chunks.length, 12);
  assert.equal(chunks[0].startDate, "2026-01-01");
  assert.equal(chunks[0].endDate, "2026-01-30");
  assert.equal(chunks[0].days, 30);
  assert.equal(chunks[11].endDate, "2026-12-25");
  assert.equal(chunks[11].days, 29);

  let totalDays = 0;
  for (const ch of chunks) {
    assert.ok(ch.days >= 1 && ch.days <= 30);
    totalDays += ch.days;
  }
  assert.equal(totalDays, 359);
});
