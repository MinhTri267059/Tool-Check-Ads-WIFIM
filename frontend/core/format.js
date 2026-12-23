/**
 * Formatting, escaping, percentage delta, and Facebook Ads date-window helpers.
 */

export function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function encodeJsAttrArg(val) {
  return encodeURIComponent(String(val ?? "")).replace(/'/g, "%27");
}

export function fmtVN(num) {
  const n = Math.round(Number(num) || 0);
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function fmtCurrency(num) {
  return `${fmtVN(num)}đ`;
}

export function fmtCompactVN(num) {
  const n = Number(num) || 0;
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) {
    return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, "").replace(".", ",")} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "").replace(".", ",")} tr`;
  }
  if (abs >= 1_000) {
    return `${Math.round(n / 1_000)}k`;
  }
  return fmtVN(n);
}

export function fmtPercent(num, digits = 1) {
  const n = Number(num);
  const safe = Number.isFinite(n) ? n : 0;
  return `${safe.toFixed(digits).replace(".", ",")}%`;
}

export function calcDeltaPercent(curr, prev) {
  const c = Number(curr);
  const p = Number(prev);
  if (!Number.isFinite(c) || !Number.isFinite(p) || p <= 0) {
    return null;
  }
  return Number((((c - p) / p) * 100).toFixed(1));
}

export function getLocalIsoDate(d = new Date()) {
  const dateObj = d instanceof Date ? d : new Date(d);
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const day = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatIsoToVNDate(iso) {
  const str = String(iso || "");
  if (!str.includes("-")) return str;
  const parts = str.split("-");
  if (parts.length !== 3) return str;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateTimeRangeLabel(sDate, sTime, eDate, eTime) {
  const sVn = formatIsoToVNDate(sDate || "");
  const eVn = formatIsoToVNDate(eDate || "");
  const startT = String(sTime || "").trim();
  const endT = String(eTime || "").trim();
  if (startT || endT) {
    return `${sVn} ${startT || "00:00"} – ${eVn} ${endT || "23:59"}`;
  }
  return `${sVn} – ${eVn}`;
}

function parseIsoUtcDate(isoStr) {
  const m = String(isoStr || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function formatUtcIsoDate(d) {
  return d.toISOString().slice(0, 10);
}

export function computePreviousWindow(startIso, endIso, mode = "prev_period") {
  const d1 = parseIsoUtcDate(startIso);
  const d2 = parseIsoUtcDate(endIso);
  if (!d1 || !d2 || Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) {
    return { cmpStart: "2026-11-14", cmpEnd: "2026-11-20", days: 7 };
  }
  const startMs = Math.min(d1.getTime(), d2.getTime());
  const endMs = Math.max(d1.getTime(), d2.getTime());
  const days = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);

  if (mode === "prev_month") {
    const m1 = new Date(startMs);
    m1.setUTCMonth(m1.getUTCMonth() - 1);
    const m2 = new Date(endMs);
    m2.setUTCMonth(m2.getUTCMonth() - 1);
    return {
      cmpStart: formatUtcIsoDate(m1),
      cmpEnd: formatUtcIsoDate(m2),
      days
    };
  }

  const prevEnd = new Date(startMs - 86400000);
  const prevStart = new Date(startMs - days * 86400000);
  return {
    cmpStart: formatUtcIsoDate(prevStart),
    cmpEnd: formatUtcIsoDate(prevEnd),
    days
  };
}

export function buildFbDatePresets(todayIso) {
  const baseDate = todayIso ? parseIsoUtcDate(todayIso) : null;
  const nowUtc =
    baseDate ||
    (() => {
      const n = new Date();
      return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
    })();

  const shiftIso = (daysDelta) => {
    const d = new Date(nowUtc.getTime() + daysDelta * 86400000);
    return formatUtcIsoDate(d);
  };

  const today = shiftIso(0);
  const yesterday = shiftIso(-1);
  const twoDaysAgo = shiftIso(-2);
  const year = nowUtc.getUTCFullYear();
  const monthIdx = nowUtc.getUTCMonth();
  const dayNum = nowUtc.getUTCDate();
  const monthStart = `${year}-${String(monthIdx + 1).padStart(2, "0")}-01`;
  const prevMonthStart = formatUtcIsoDate(new Date(Date.UTC(year, monthIdx - 1, 1)));
  const prevMonthEndDay = Math.min(dayNum, new Date(Date.UTC(year, monthIdx, 0)).getUTCDate());
  const prevMonthSameDay = formatUtcIsoDate(new Date(Date.UTC(year, monthIdx - 1, prevMonthEndDay)));

  const makeEntry = (start, end, cmpStart, cmpEnd) => ({
    start,
    end,
    startTime: "00:00",
    endTime: "23:59",
    cmpStart,
    cmpEnd,
    label: formatDateTimeRangeLabel(start, "00:00", end, "23:59")
  });

  return {
    today: makeEntry(today, today, yesterday, yesterday),
    yesterday: makeEntry(yesterday, yesterday, twoDaysAgo, twoDaysAgo),
    last_3d: makeEntry(shiftIso(-2), today, shiftIso(-5), shiftIso(-3)),
    last_7d: makeEntry(shiftIso(-6), today, shiftIso(-13), shiftIso(-7)),
    last_14d: makeEntry(shiftIso(-13), today, shiftIso(-27), shiftIso(-14)),
    last_30d: makeEntry(shiftIso(-29), today, shiftIso(-59), shiftIso(-30)),
    this_month: makeEntry(monthStart, today, prevMonthStart, prevMonthSameDay),
    may_2026: makeEntry("2026-05-01", "2026-05-31", "2026-04-01", "2026-04-30"),
    lifetime: makeEntry("2023-01-01", today, "2022-01-01", "2022-12-31")
  };
}
