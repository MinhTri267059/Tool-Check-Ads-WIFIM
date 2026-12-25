/**
 * Automatic Day / Week / Month bucketing for executive time-series charts.
 */

import { formatIsoToVNDate } from "../../core/format.js";

function parseIsoUtcDate(isoStr) {
  const s = String(isoStr || "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    return null;
  }
  return d;
}

function formatShortVN(iso) {
  const s = String(iso || "");
  if (s.length >= 10 && s[4] === "-" && s[7] === "-") {
    return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  }
  return s;
}

function getIsoWeekMonday(utcDate) {
  const day = utcDate.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return new Date(utcDate.getTime() + diffToMonday * 86400000);
}

function createEmptyBucket({ key, isoDate, label, tooltipTitle }) {
  return {
    key,
    isoDate,
    dateLabel: label,
    label,
    tooltipTitle,
    daysWithData: 0,
    spend: 0,
    messages: 0,
    orders: 0,
    gmv: 0,
    engagement: 0,
    impressions: 0,
    reach: 0,
    clicks: 0
  };
}

export function calcDateSpanDays(startDate, endDate, fallbackCount = 1) {
  const d1 = parseIsoUtcDate(startDate);
  const d2 = parseIsoUtcDate(endDate);
  if (d1 && d2) {
    return Math.max(
      1,
      Math.round(Math.abs(d2.getTime() - d1.getTime()) / 86400000) + 1
    );
  }
  return Math.max(1, Number(fallbackCount) || 1);
}

export function chooseChartGranularity(daySpan) {
  const span = Number(daySpan) || 0;
  if (span <= 45) return "day";
  if (span <= 180) return "week";
  return "month";
}

export function getGranularityBadgeLabel(granularity) {
  if (granularity === "week") return "Gom theo tuần";
  if (granularity === "month") return "Gom theo tháng";
  if (granularity === "single_day") return "Chế độ 1 ngày";
  return "Theo ngày";
}

export function bucketDailyRows(
  dailyRows = [],
  { startDate = "", endDate = "", maxFillEndDate = "" } = {}
) {
  const sDate = String(startDate || "").trim();
  const eDate = String(endDate || "").trim();
  const maxFill = String(maxFillEndDate || "").trim();

  // 1. Filter by [startDate, endDate] and merge rows sharing the same isoDate
  const mergedMap = new Map();
  for (const d of dailyRows || []) {
    if (!d) continue;
    const iso = String(d.isoDate || "").trim();
    if (iso) {
      if (sDate && iso < sDate) continue;
      if (eDate && iso > eDate) continue;
    }
    const key = iso || String(d.date || "").trim();
    if (!key) continue;

    if (!mergedMap.has(key)) {
      mergedMap.set(key, {
        isoDate: iso || key,
        isValidIso: Boolean(parseIsoUtcDate(iso)),
        dateLabel: d.date || (iso ? formatShortVN(iso) : key),
        spend: 0,
        messages: 0,
        orders: 0,
        gmv: 0,
        engagement: 0,
        impressions: 0,
        reach: 0,
        clicks: 0
      });
    }

    const row = mergedMap.get(key);
    const spendVal = Number(d.spend) || 0;
    const cpcVal = Number(d.cpc) || 0;
    const clicksVal =
      Number(d.clicks) ||
      (cpcVal > 0 && spendVal > 0 ? Math.round(spendVal / cpcVal) : 0);

    row.spend += spendVal;
    row.messages += Number(d.messages) || 0;
    row.orders += Number(d.orders) || 0;
    row.gmv += Number(d.gmv) || 0;
    row.engagement += Number(d.engagement) || 0;
    row.impressions += Number(d.impressions) || 0;
    row.reach += Number(d.reach) || 0;
    row.clicks += clicksVal;
  }

  const mergedRows = Array.from(mergedMap.values()).sort((a, b) =>
    a.isoDate.localeCompare(b.isoDate)
  );
  const validIsoRows = mergedRows.filter((r) => r.isValidIso);

  // 2. Determine daySpan and granularity
  const hasValidRange = Boolean(parseIsoUtcDate(sDate) && parseIsoUtcDate(eDate));
  let daySpan;
  if (hasValidRange) {
    daySpan = calcDateSpanDays(sDate, eDate);
  } else if (validIsoRows.length >= 2) {
    daySpan = calcDateSpanDays(
      validIsoRows[0].isoDate,
      validIsoRows[validIsoRows.length - 1].isoDate
    );
  } else {
    daySpan = mergedRows.length;
  }

  const granularity = chooseChartGranularity(daySpan);
  const granularityLabel = getGranularityBadgeLabel(granularity);
  const bucketMap = new Map();

  // 3. Pre-seed zero-value monthly buckets for long ranges when data exists
  if (granularity === "month" && mergedRows.length > 0 && hasValidRange) {
    const fillEnd =
      maxFill && parseIsoUtcDate(maxFill) && maxFill < eDate ? maxFill : eDate;
    const startMonth = sDate.slice(0, 7);
    const fillEndMonth = fillEnd.slice(0, 7);

    if (startMonth <= fillEndMonth) {
      let curYear = Number(startMonth.slice(0, 4));
      let curMonth = Number(startMonth.slice(5, 7));
      const endYear = Number(fillEndMonth.slice(0, 4));
      const endMonth = Number(fillEndMonth.slice(5, 7));
      const monthCount = (endYear - curYear) * 12 + (endMonth - curMonth) + 1;

      if (monthCount >= 1 && monthCount <= 36) {
        for (let i = 0; i < monthCount; i += 1) {
          const mm = String(curMonth).padStart(2, "0");
          const yyyy = String(curYear);
          const key = `${yyyy}-${mm}`;
          const label = `Thg ${mm}/${yyyy.slice(2, 4)}`;
          const tooltipTitle = `Tháng ${mm}/${yyyy}`;
          bucketMap.set(
            key,
            createEmptyBucket({
              key,
              isoDate: `${key}-01`,
              label,
              tooltipTitle
            })
          );
          curMonth += 1;
          if (curMonth > 12) {
            curMonth = 1;
            curYear += 1;
          }
        }
      }
    }
  }

  // 4. Group merged daily rows into target buckets
  const effectiveEnd =
    parseIsoUtcDate(eDate)
      ? eDate
      : validIsoRows.length > 0
      ? validIsoRows[validIsoRows.length - 1].isoDate
      : "";

  for (const item of mergedRows) {
    let key = item.isoDate;
    let label = item.dateLabel;
    let tooltipTitle = `Ngày ${item.isValidIso ? formatIsoToVNDate(item.isoDate) : label}`;

    if (granularity === "week" && item.isValidIso) {
      const utcDate = parseIsoUtcDate(item.isoDate);
      const monday = getIsoWeekMonday(utcDate);
      const mondayIso = monday.toISOString().slice(0, 10);
      const sunday = new Date(monday.getTime() + 6 * 86400000);
      const sundayIso = sunday.toISOString().slice(0, 10);
      const weekEndIso =
        effectiveEnd && effectiveEnd < sundayIso && effectiveEnd >= mondayIso
          ? effectiveEnd
          : sundayIso;

      key = mondayIso;
      label = formatShortVN(mondayIso);
      tooltipTitle = `Tuần ${formatShortVN(mondayIso)} – ${formatIsoToVNDate(weekEndIso)}`;
    } else if (granularity === "month" && item.isValidIso) {
      const yyyy = item.isoDate.slice(0, 4);
      const mm = item.isoDate.slice(5, 7);
      key = `${yyyy}-${mm}`;
      label = `Thg ${mm}/${yyyy.slice(2, 4)}`;
      tooltipTitle = `Tháng ${mm}/${yyyy}`;
    } else if (item.isValidIso) {
      label = formatShortVN(item.isoDate);
      tooltipTitle = `Ngày ${formatIsoToVNDate(item.isoDate)}`;
    }

    if (!bucketMap.has(key)) {
      bucketMap.set(
        key,
        createEmptyBucket({
          key,
          isoDate: item.isoDate,
          label,
          tooltipTitle
        })
      );
    }

    const bucket = bucketMap.get(key);
    if (bucket.daysWithData === 0) {
      bucket.isoDate = item.isoDate;
    }
    bucket.daysWithData += 1;
    bucket.spend += item.spend;
    bucket.messages += item.messages;
    bucket.orders += item.orders;
    bucket.gmv += item.gmv;
    bucket.engagement += item.engagement;
    bucket.impressions += item.impressions;
    bucket.reach += item.reach;
    bucket.clicks += item.clicks;
  }

  const buckets = Array.from(bucketMap.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );

  return {
    granularity,
    granularityLabel,
    daySpan,
    buckets
  };
}
