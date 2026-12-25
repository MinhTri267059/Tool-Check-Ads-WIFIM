/**
 * HTTP client for the Python stdlib backend (/api/* endpoints).
 */

async function requestJson(url, options = {}) {
  const { timeoutMs = 0, ...fetchOpts } = options;
  let ctrl = null;
  let timer = null;
  if (timeoutMs > 0 && typeof AbortController !== "undefined") {
    ctrl = new AbortController();
    timer = setTimeout(() => ctrl.abort(), timeoutMs);
    fetchOpts.signal = ctrl.signal;
  }

  try {
    const res = await fetch(url, fetchOpts);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = { raw: text };
    }
    if (!res.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchAppState() {
  return requestJson("/api/data", { cache: "no-store" });
}

export async function saveAppState(state) {
  return requestJson("/api/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state || {})
  });
}

export async function resetAppState() {
  return requestJson("/api/reset", { method: "POST" });
}

export async function fetchDbStats() {
  return requestJson("/api/db-stats", { cache: "no-store" });
}

export async function syncAccountData(payload) {
  return requestJson("/api/sync-account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
    timeoutMs: 18000
  });
}

export async function testAccountConnection(payload) {
  return requestJson("/api/test-connection", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {})
  });
}

export async function queryProjectWindow(payload) {
  return requestJson("/api/query-window", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {})
  });
}

export async function fetchCacheWindow(payload) {
  return requestJson("/api/cache-window", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
    timeoutMs: 15000
  });
}

export async function syncAccountChunk(payload) {
  return requestJson("/api/sync-chunk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
    timeoutMs: 35000
  });
}

export function triggerBlobDownload(blob, filename = "download") {
  if (typeof document === "undefined" || typeof URL === "undefined" || !blob) {
    return false;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

export async function exportSinglePdf(payload) {
  const res = await fetch("/api/export-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {})
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const err = new Error(errData?.error || `HTTP ${res.status}`);
    err.fallbackPrint = Boolean(errData?.fallbackPrint);
    throw err;
  }
  const blob = await res.blob();
  const filename = res.headers.get("X-Export-Filename") || "BAO_CAO_FACEBOOK_ADS.pdf";
  return { blob, filename };
}

export async function exportBatchZip(payload) {
  const res = await fetch("/api/export-batch-zip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {})
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData?.error || `HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const filename = res.headers.get("X-Export-Filename") || "";
  return { blob, filename };
}
