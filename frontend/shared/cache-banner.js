/**
 * Pure HTML builder and coverage aggregator for the SQLite cache coverage banner.
 * Strict UI constraints: ZERO <svg>, ZERO emojis, ZERO .caption-text, ZERO .btn-outline-cyan.
 */

import { escapeHtml, fmtVN, formatIsoToVNDate } from "../core/format.js";

/**
 * Summarize SQLite cache coverage across a list of projects, deduplicated by ad account.
 */
export function summarizeCoverageAcrossProjects(projects = [], windowCacheState = null) {
  const byAccount = new Map();

  for (const p of projects || []) {
    if (!p) continue;
    const cov = p.cacheCoverage || windowCacheState?.projectsById?.[p.id]?.coverage || null;
    if (!cov || !(Number(cov.totalDays) > 0)) continue;
    const key = String(cov.accountId || p.accountId || p.id || "");
    if (!key) continue;
    if (!byAccount.has(key)) {
      byAccount.set(key, cov);
    }
  }

  const uniqueCoverages = Array.from(byAccount.values());
  if (uniqueCoverages.length === 0) {
    return {
      hasCoverageData: false,
      totalDays: 0,
      cachedDays: 0,
      missingDays: 0,
      chunkCount: 0,
      accountCount: 0,
      incompleteAccounts: 0,
      isComplete: true
    };
  }

  if (uniqueCoverages.length === 1) {
    const c = uniqueCoverages[0];
    const totalDays = Math.max(0, Number(c.totalDays) || 0);
    const cachedDays = Math.max(0, Number(c.cachedDays) || 0);
    const missingDays = Math.max(0, Number(c.missingDays) || 0);
    const chunks = Array.isArray(c.missingChunks)
      ? c.missingChunks
      : Array.isArray(c.syncChunks)
      ? c.syncChunks
      : [];
    return {
      hasCoverageData: true,
      totalDays,
      cachedDays,
      missingDays,
      chunkCount: chunks.length,
      accountCount: 1,
      incompleteAccounts: missingDays > 0 ? 1 : 0,
      isComplete: missingDays === 0
    };
  }

  let maxTotalDays = 0;
  let minCachedDays = Infinity;
  let maxMissingDays = 0;
  let sumMissingChunks = 0;
  let incompleteAccounts = 0;

  for (const c of uniqueCoverages) {
    const t = Math.max(0, Number(c.totalDays) || 0);
    const cd = Math.max(0, Number(c.cachedDays) || 0);
    const md = Math.max(0, Number(c.missingDays) || 0);
    const chunks = Array.isArray(c.missingChunks)
      ? c.missingChunks
      : Array.isArray(c.syncChunks)
      ? c.syncChunks
      : [];
    if (t > maxTotalDays) maxTotalDays = t;
    if (cd < minCachedDays) minCachedDays = cd;
    if (md > maxMissingDays) maxMissingDays = md;
    sumMissingChunks += chunks.length;
    if (md > 0) incompleteAccounts += 1;
  }

  const cachedDays = minCachedDays === Infinity ? 0 : minCachedDays;
  return {
    hasCoverageData: true,
    totalDays: maxTotalDays,
    cachedDays,
    missingDays: maxMissingDays,
    chunkCount: sumMissingChunks,
    accountCount: uniqueCoverages.length,
    incompleteAccounts,
    isComplete: maxMissingDays === 0
  };
}

/**
 * Render the compact cache coverage / progressive sync progress banner.
 * Returns "" when there is no active sync and no coverage data (e.g., offline unit tests).
 */
export function buildCacheCoverageBannerHtml(coverageSummary, syncProgress = null) {
  if (syncProgress && syncProgress.active) {
    const totalChunks = Math.max(1, Number(syncProgress.totalChunks) || 1);
    const currentChunk = Math.max(1, Number(syncProgress.currentChunk) || 1);
    const pct = Math.min(100, Math.max(4, Math.round(((currentChunk - 1) / totalChunks) * 100)));
    const rangeLabel = `${formatIsoToVNDate(syncProgress.chunkStart)} – ${formatIsoToVNDate(syncProgress.chunkEnd)}`;

    return `
      <div class="cache-coverage-banner is-syncing" role="status" aria-live="polite">
        <div class="cache-banner-main">
          <span class="status-dot cyan" aria-hidden="true"></span>
          <div class="cache-banner-copy">
            <span>Đang tải &amp; lưu cache chặng ${fmtVN(currentChunk)}/${fmtVN(totalChunks)} (${escapeHtml(rangeLabel)})...</span>
            <div class="cache-progress-track" aria-hidden="true">
              <div class="cache-progress-fill" style="width:${pct}%"></div>
            </div>
          </div>
        </div>
        <div class="cache-banner-actions">
          <button type="button" class="btn-ghost btn-sm" data-cache-action="cancel-sync">Dừng sau chặng này</button>
        </div>
      </div>
    `.trim();
  }

  if (!coverageSummary || !coverageSummary.hasCoverageData || coverageSummary.totalDays <= 0) {
    return "";
  }

  if (coverageSummary.missingDays > 0) {
    const chunkSuffix =
      coverageSummary.chunkCount > 0 ? ` (${fmtVN(coverageSummary.chunkCount)} chặng 30 ngày)` : "";
    return `
      <div class="cache-coverage-banner is-partial" role="status">
        <div class="cache-banner-main">
          <span class="status-dot warn" aria-hidden="true"></span>
          <div class="cache-banner-copy">
            <span>Mới có <strong>${fmtVN(coverageSummary.cachedDays)}/${fmtVN(coverageSummary.totalDays)} ngày</strong> trong bộ nhớ máy — Còn thiếu <strong>${fmtVN(coverageSummary.missingDays)} ngày</strong>${chunkSuffix} chưa tải từ Meta.</span>
          </div>
        </div>
        <div class="cache-banner-actions">
          <button type="button" class="btn-primary btn-sm" data-cache-action="sync-missing">Tải bù ngày thiếu</button>
          <button type="button" class="btn-ghost btn-sm" data-cache-action="force-resync">Quét lại toàn bộ</button>
        </div>
      </div>
    `.trim();
  }

  return `
    <div class="cache-coverage-banner is-complete" role="status">
      <div class="cache-banner-main">
        <span class="status-dot ok" aria-hidden="true"></span>
        <div class="cache-banner-copy">
          <span>Đã đồng bộ đủ <strong>${fmtVN(coverageSummary.totalDays)}/${fmtVN(coverageSummary.totalDays)} ngày</strong> từ bộ nhớ máy</span>
        </div>
      </div>
      <div class="cache-banner-actions">
        <button type="button" class="btn-ghost btn-sm" data-cache-action="force-resync">Quét lại toàn bộ</button>
      </div>
    </div>
  `.trim();
}
