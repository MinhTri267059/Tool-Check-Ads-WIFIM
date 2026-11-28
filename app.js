/* ==========================================================================
   Seline Ads Monitor & Report Studio — Application Logic (Clean Slate Version)
   - Clean initial state (0 sample accounts, 0 sample projects)
   - Decoupled Add Account: Add Ads accounts independently to the account pool
   - Mandatory Project Linking: Creating a project strictly requires selecting a managed Ads account
   - Facebook Ads Manager style Date Range Picker + Manual "Cập nhật" Sync button
   - Detailed Metrics Table: Campaign Name, GMV, ROAS, CPC, CTR, CPM, Reach, Engagement, Messages
   ========================================================================== */

const EMPTY_CLEAN_STATE = {
  lastSync: "Chưa quét",
  datePreset: "lifetime",
  startDate: "2023-01-23",
  endDate: "2026-11-26",
  accounts: [],
  projects: [],
  scanSnapshots: [],
  printedReports: [],
  syncLogs: []
};

let appState = JSON.parse(JSON.stringify(EMPTY_CLEAN_STATE));
let currentProjectId = "";
let currentAuthMode = "cookie";

// Active table columns state
let visibleCols = {
  campaign: true,
  attribution: true,
  budget: true,
  messages: true,
  gmv: true,
  roas: true,
  engagement: true,
  reach: true,
  impressions: true,
  cpc: true,
  ctr: true,
  cpm: true,
  spend: true,
  cpr: true
};

let currentChartMode = "campaign"; // 'campaign' | 'daily' | 'compare'

// Dynamic CSV / TSV / JSON parser for files exported directly from Meta Ads Manager
function parseMetaAdsExportText(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return [];

  // Check if JSON array
  if (text.startsWith("[") || text.startsWith("{")) {
    try {
      const obj = JSON.parse(text);
      const arr = Array.isArray(obj) ? obj : (obj.data || obj.campaigns || []);
      return arr.map((item, idx) => ({
        id: item.id || `csv_${Date.now()}_${idx}`,
        campaignId: item.campaignId || item.id || "",
        campaignName: item.campaignName || item.name || `Chiến dịch #${idx + 1}`,
        name: item.name || item.adset_name || item.campaignName || `Nhóm QC #${idx + 1}`,
        attributionSetting: item.attributionSetting || "7 ngày click hoặc 1 ngày xem",
        resultType: item.resultType || "Kết quả chiến dịch",
        budgetType: item.budgetType || "Hàng ngày",
        budget: Number(item.budget) || 0,
        status: item.status || "active",
        delivery: item.delivery || "Đang hoạt động",
        messages: Number(item.messages || item.results) || 0,
        orders: Number(item.orders) || 0,
        gmv: Number(item.gmv) || 0,
        engagement: Number(item.engagement) || 0,
        impressions: Number(item.impressions) || 0,
        reach: Number(item.reach) || 0,
        spend: Number(item.spend) || 0,
        prevSpend: Number(item.prevSpend) || 0,
        cpm: Number(item.cpm) || 0,
        ctr: Number(item.ctr) || 0,
        cpc: Number(item.cpc) || 0,
        includeInReport: true
      }));
    } catch (_) {}
  }

  // Parse CSV / TSV lines
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const sep = lines[0].includes("\t") ? "\t" : ",";

  const splitRow = (line) => {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const findCol = (keywords) => headers.findIndex((h) => keywords.some((k) => h.includes(k)));

  const idxCamp = findCol(["tên chiến dịch", "campaign name", "chiến dịch"]);
  const idxAdSet = findCol(["tên nhóm quảng cáo", "ad set name", "nhóm quảng cáo"]);
  const idxDelivery = findCol(["phân phối", "delivery", "trạng thái"]);
  const idxResults = findCol(["kết quả", "results", "tin nhắn", "messaging"]);
  const idxReach = findCol(["người tiếp cận", "tiếp cận", "reach"]);
  const idxImp = findCol(["lượt hiển thị", "hiển thị", "impressions"]);
  const idxSpend = findCol(["số tiền đã chi tiêu", "chi phí", "amount spent", "spend"]);
  const idxGmv = findCol(["giá trị chuyển đổi", "doanh thu", "gmv", "purchase conversion value"]);
  const idxCpc = findCol(["cpc"]);
  const idxCpm = findCol(["cpm"]);
  const idxCtr = findCol(["ctr"]);
  const idxEng = findCol(["tương tác", "engagement"]);
  const idxBudget = findCol(["ngân sách", "budget"]);

  const cleanNum = (val) => {
    if (!val) return 0;
    const s = String(val).replace(/[^0-9.,-]/g, "").replace(/\./g, "").replace(",", ".");
    return Math.round(Number(s) || 0);
  };

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    if (cols.length < 2) continue;
    const campName = (idxCamp >= 0 ? cols[idxCamp] : cols[0]) || "";
    const adsetName = (idxAdSet >= 0 ? cols[idxAdSet] : campName) || campName;
    if (!campName && !adsetName) continue;

    const deliv = (idxDelivery >= 0 ? cols[idxDelivery] : "Đã đồng bộ") || "Đã đồng bộ";
    const spend = idxSpend >= 0 ? cleanNum(cols[idxSpend]) : 0;
    const messages = idxResults >= 0 ? cleanNum(cols[idxResults]) : 0;
    const reach = idxReach >= 0 ? cleanNum(cols[idxReach]) : 0;
    const imp = idxImp >= 0 ? cleanNum(cols[idxImp]) : 0;
    const gmv = idxGmv >= 0 ? cleanNum(cols[idxGmv]) : 0;
    const cpc = idxCpc >= 0 ? cleanNum(cols[idxCpc]) : 0;
    const cpm = idxCpm >= 0 ? cleanNum(cols[idxCpm]) : (imp > 0 ? Math.round((spend / imp) * 1000) : 0);
    const ctr = idxCtr >= 0 ? Number(String(cols[idxCtr] || "0").replace(",", ".").replace(/[^0-9.]/g, "")) || 0 : 0;
    const eng = idxEng >= 0 ? cleanNum(cols[idxEng]) : messages;
    const budget = idxBudget >= 0 ? cleanNum(cols[idxBudget]) : 0;

    const dLow = deliv.toLowerCase();
    const status = dLow.includes("active") || dLow.includes("hoạt động")
      ? "active"
      : dLow.includes("completed") || dLow.includes("hoàn tất")
      ? "completed"
      : "paused";

    rows.push({
      id: `csv_${Date.now()}_${i}`,
      campaignId: `${i}`,
      campaignName: campName,
      name: adsetName,
      attributionSetting: "7 ngày click hoặc 1 ngày xem",
      resultType: "Kết quả từ file CSV Ads Manager",
      budgetType: "Ngân sách",
      budget,
      status,
      delivery: deliv,
      messages,
      orders: 0,
      gmv,
      engagement: eng,
      impressions: imp,
      reach,
      spend,
      prevSpend: 0,
      cpm,
      ctr,
      cpc,
      includeInReport: true
    });
  }
  return rows;
}

function handleImportAdsCSV(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  const project = getCurrentProject();
  if (!project) {
    showToast("Vui lòng tạo dự án trước khi tải file CSV lên!");
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    const content = e.target?.result || "";
    const parsedRows = parseMetaAdsExportText(content);
    if (parsedRows.length === 0) {
      showToast("Không đọc được dòng chiến dịch nào từ file. Hãy kiểm tra định dạng CSV xuất từ Meta Ads Manager.");
      return;
    }
    project.adGroups = parsedRows;
    const totals = computeProjectTotals(project);
    const nowStr = new Date().toISOString().slice(0, 19).replace("T", " ");
    if (!Array.isArray(appState.scanSnapshots)) appState.scanSnapshots = [];
    appState.scanSnapshots.unshift({
      id: "snap_csv_" + Date.now(),
      scannedAt: nowStr,
      projectId: project.id,
      projectName: project.name,
      accountId: project.accountId,
      accountName: `Import CSV (${file.name})`,
      dateRange: project.dateRange,
      startDate: project.startDate,
      endDate: project.endDate,
      datePreset: project.datePreset,
      totals,
      adGroups: JSON.parse(JSON.stringify(parsedRows))
    });
    persistState();
    renderAll();
    showToast(`Đã nạp thành công ${parsedRows.length} chiến dịch từ file "${file.name}"!`);
  };
  reader.readAsText(file, "utf-8");
}

// Format numbers in Vietnamese dot notation: 1.792.537
function fmtVN(num) {
  const n = Math.round(Number(num) || 0);
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function showToast(message) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const el = document.createElement("div");
  el.className = "seline-toast";
  el.innerHTML = `<span class="pulse-dot"></span><span>${escapeHtml(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatIsoToVNDate(isoStr) {
  if (!isoStr || !isoStr.includes("-")) return isoStr;
  const parts = isoStr.split("-");
  if (parts.length !== 3) return isoStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function normalizeActId(rawId) {
  const trimmed = String(rawId || "").trim();
  const digits = trimmed.replace(/[^0-9]/g, "");
  if (digits.length >= 5) {
    return `act_${digits}`;
  }
  return trimmed.startsWith("act_") ? trimmed : `act_${trimmed}`;
}

function extractCUserFromCookie(cookieStr) {
  const m = String(cookieStr || "").match(/c_user=([0-9]+)/);
  return m ? m[1] : "";
}

// Fetch initial state from Python backend (with localStorage v3 clean state)
async function initApp() {
  // Remove old sample cache keys from previous versions
  localStorage.removeItem("seline_ads_state_v1");
  localStorage.removeItem("seline_ads_state_v2");

  try {
    const res = await fetch("/api/data");
    if (res.ok) {
      const serverData = await res.json();
      if (serverData && Array.isArray(serverData.accounts) && Array.isArray(serverData.projects)) {
        appState = serverData;
      }
    }
  } catch (e) {
    const cached = localStorage.getItem("seline_ads_state_v3_clean");
    if (cached) {
      try {
        appState = JSON.parse(cached);
      } catch (_) {
        appState = JSON.parse(JSON.stringify(EMPTY_CLEAN_STATE));
      }
    }
  }

  currentProjectId = appState.projects.length > 0 ? appState.projects[0].id : "";
  populateProjectSelectors();
  syncDateControlsFromProject();
  loadProjectIntoEditor();
  renderAll();
}

async function persistState() {
  localStorage.setItem("seline_ads_state_v3_clean", JSON.stringify(appState));
  try {
    const res = await fetch("/api/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(appState)
    });
    if (res.ok) {
      const payload = await res.json();
      if (payload && payload.dbStats) {
        appState.dbStats = payload.dbStats;
      }
    }
  } catch (e) {
    // Offline fallback handled by localStorage
  }
}

async function refreshDatabaseStats() {
  try {
    const res = await fetch("/api/db-stats");
    if (res.ok) {
      appState.dbStats = await res.json();
      renderArchivesView();
      showToast(`Đã đồng bộ trạng thái SQLite Database (${appState.dbStats.dbFile} · ${appState.dbStats.sizeKB} KB)`);
    }
  } catch (e) {
    showToast("Không thể kết nối tới SQLite Engine trên server.py");
  }
}

async function clearAllAppData() {
  localStorage.removeItem("seline_ads_state_v1");
  localStorage.removeItem("seline_ads_state_v2");
  localStorage.removeItem("seline_ads_state_v3_clean");
  appState = JSON.parse(JSON.stringify(EMPTY_CLEAN_STATE));
  currentProjectId = "";

  try {
    await fetch("/api/reset", { method: "POST" });
  } catch (e) {
    // Ignore
  }

  populateProjectSelectors();
  loadProjectIntoEditor();
  renderAll();
  showToast("Đã xóa sạch toàn bộ dữ liệu mẫu! Hệ thống đang ở trạng thái trống.");
}

function getCurrentProject() {
  if (!appState.projects || appState.projects.length === 0) return null;
  return appState.projects.find((p) => p.id === currentProjectId) || appState.projects[0];
}

function getAccountById(accId) {
  return (appState.accounts || []).find((a) => a.id === accId);
}

// Compute aggregated metrics for a project (only active/report-included ad groups)
function computeProjectTotals(project) {
  if (!project) {
    return {
      spend: 0,
      messages: 0,
      gmv: 0,
      orders: 0,
      roas: "0.00",
      engagement: 0,
      reach: 0,
      impressions: 0,
      cpr: 0,
      avgCpc: 0,
      avgCpm: 0,
      avgCtr: "0.00",
      groups: []
    };
  }

  const groups = (project.adGroups || []).filter((g) => g.includeInReport !== false);
  let spend = 0;
  let messages = 0;
  let gmv = 0;
  let orders = 0;
  let engagement = 0;
  let reach = 0;
  let impressions = 0;
  let weightedClicks = 0;

  for (const g of groups) {
    const s = Number(g.spend) || 0;
    const m = Number(g.messages) || 0;
    const rev = Number(g.gmv) || 0;
    const ord = Number(g.orders) || 0;
    const eng = Number(g.engagement) || 0;
    const r = Number(g.reach) || 0;
    const imp = Number(g.impressions) || 0;
    const cpcVal = Number(g.cpc) || 0;

    spend += s;
    messages += m;
    gmv += rev;
    orders += ord;
    engagement += eng;
    reach += r;
    impressions += imp;
    if (cpcVal > 0 && s > 0) {
      weightedClicks += s / cpcVal;
    }
  }

  const cpr = messages > 0 ? Math.round(spend / messages) : 0;
  const roas = spend > 0 ? (gmv / spend).toFixed(2) : "0.00";
  const avgCpc =
    weightedClicks > 0
      ? Math.round(spend / weightedClicks)
      : engagement > 0
      ? Math.round(spend / engagement)
      : 0;
  const avgCpm = impressions > 0 ? Math.round((spend / impressions) * 1000) : 0;
  const avgCtr = impressions > 0 ? ((weightedClicks / impressions) * 100).toFixed(2) : "0.00";

  return {
    spend,
    messages,
    gmv,
    orders,
    roas,
    engagement,
    reach,
    impressions,
    cpr,
    avgCpc,
    avgCpm,
    avgCtr,
    groups
  };
}

// Format increase/decrease badge vs previous period
function buildDeltaBadge(currentVal, prevVal) {
  const curr = Number(currentVal) || 0;
  const prev = Number(prevVal) || 0;
  if (prev <= 0 || curr === prev) {
    return `<span class="delta-pill neutral">— 0%</span>`;
  }
  const diff = curr - prev;
  const pct = ((diff / prev) * 100).toFixed(1);
  const isUp = diff > 0;
  const arrow = isUp ? "↑" : "↓";
  const sign = isUp ? "+" : "";
  const pillClass = isUp ? "up" : "down";
  return `<span class="delta-pill ${pillClass}" title="So với kỳ trước (${fmtVN(prev)})">${arrow} ${sign}${pct}%</span>`;
}

// Switch between top-level views: 'monitor' | 'accounts' | 'report' | 'archives'
function switchTab(tabName) {
  const views = ["monitor", "accounts", "report", "archives"];
  for (const v of views) {
    const section = document.getElementById(`view-${v}`);
    const navBtn = document.getElementById(`nav-btn-${v}`);
    if (section) {
      section.style.display = v === tabName ? "block" : "none";
    }
    if (navBtn) {
      navBtn.classList.toggle("active", v === tabName);
    }
  }
  renderAll();
}

function populateProjectSelectors() {
  const globalSelect = document.getElementById("global-project-select");
  if (globalSelect) {
    if (appState.projects.length === 0) {
      globalSelect.innerHTML = `<option value="">-- Chưa có dự án (Nhấn + Tạo dự án) --</option>`;
    } else {
      globalSelect.innerHTML = appState.projects
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}" ${p.id === currentProjectId ? "selected" : ""}>Dự án: ${escapeHtml(p.name)}</option>`
        )
        .join("");
    }
  }

  const editAccSelect = document.getElementById("edit-linked-account");
  if (editAccSelect) {
    if (appState.accounts.length === 0) {
      editAccSelect.innerHTML = `<option value="">-- Chưa có Tài khoản Ads --</option>`;
    } else {
      const curProj = getCurrentProject();
      editAccSelect.innerHTML = appState.accounts
        .map(
          (a) =>
            `<option value="${escapeHtml(a.id)}" ${curProj && curProj.accountId === a.id ? "selected" : ""}>${escapeHtml(a.name)} (${escapeHtml(a.id)})</option>`
        )
        .join("");
    }
  }

  const countLabel = document.getElementById("top-accounts-count-label");
  if (countLabel) {
    countLabel.textContent = `${appState.accounts.length} tài khoản · ${appState.projects.length} dự án`;
  }
}

function onSelectProject(projectId) {
  if (!projectId) return;
  currentProjectId = projectId;
  syncDateControlsFromProject();
  loadProjectIntoEditor();
  renderAll();
  const p = getCurrentProject();
  if (p) showToast(`Đã chuyển sang dự án ${p.name}`);
}

/* ==========================================================================
   FACEBOOK ADS STYLE DATE RANGE PICKER & MANUAL SYNC ("CẬP NHẬT")
   ========================================================================== */

const FB_DATE_PRESETS = {
  today: { start: "2026-11-27", end: "2026-11-27", cmpStart: "2026-11-26", cmpEnd: "2026-11-26", label: "27/11/2026 – 27/11/2026" },
  yesterday: { start: "2026-11-26", end: "2026-11-26", cmpStart: "2026-11-25", cmpEnd: "2026-11-25", label: "26/11/2026 – 26/11/2026" },
  last_3d: { start: "2026-11-25", end: "2026-11-27", cmpStart: "2026-11-22", cmpEnd: "2026-11-24", label: "25/11/2026 – 27/11/2026" },
  last_7d: { start: "2026-11-21", end: "2026-11-27", cmpStart: "2026-11-14", cmpEnd: "2026-11-20", label: "21/11/2026 – 27/11/2026" },
  last_14d: { start: "2026-11-14", end: "2026-11-27", cmpStart: "2026-10-31", cmpEnd: "2026-11-13", label: "14/11/2026 – 27/11/2026" },
  last_30d: { start: "2026-10-29", end: "2026-11-27", cmpStart: "2026-09-29", cmpEnd: "2026-10-28", label: "29/10/2026 – 27/11/2026" },
  this_month: { start: "2026-11-01", end: "2026-11-27", cmpStart: "2026-10-01", cmpEnd: "2026-10-27", label: "01/11/2026 – 27/11/2026" },
  may_2026: { start: "2026-05-01", end: "2026-05-31", cmpStart: "2026-04-01", cmpEnd: "2026-04-30", label: "01/05/2026 – 31/05/2026" },
  lifetime: { start: "2023-01-01", end: "2026-11-27", cmpStart: "2022-01-01", cmpEnd: "2022-12-31", label: "01/01/2023 – 27/11/2026" }
};

function computePreviousWindow(startIso, endIso, mode = "prev_period") {
  try {
    const d1 = new Date(startIso);
    const d2 = new Date(endIso);
    if (mode === "prev_month") {
      const m1 = new Date(d1);
      m1.setMonth(m1.getMonth() - 1);
      const m2 = new Date(d2);
      m2.setMonth(m2.getMonth() - 1);
      return {
        cmpStart: m1.toISOString().slice(0, 10),
        cmpEnd: m2.toISOString().slice(0, 10)
      };
    }
    const diffMs = Math.max(86400000, d2.getTime() - d1.getTime() + 86400000);
    const prevEnd = new Date(d1.getTime() - 86400000);
    const prevStart = new Date(prevEnd.getTime() - diffMs + 86400000);
    return {
      cmpStart: prevStart.toISOString().slice(0, 10),
      cmpEnd: prevEnd.toISOString().slice(0, 10)
    };
  } catch (e) {
    return { cmpStart: "2026-11-14", cmpEnd: "2026-11-20" };
  }
}

function syncDateControlsFromProject() {
  const project = getCurrentProject();
  const presetEl = document.getElementById("fb-date-preset");
  const startEl = document.getElementById("fb-start-date");
  const endEl = document.getElementById("fb-end-date");
  const cmpStartEl = document.getElementById("fb-cmp-start-date");
  const cmpEndEl = document.getElementById("fb-cmp-end-date");
  const labelEl = document.getElementById("active-date-range-label");

  if (!project) {
    if (labelEl) labelEl.textContent = "21/11/2026 – 27/11/2026";
    return;
  }

  if (presetEl && project.datePreset) {
    presetEl.value = project.datePreset;
  }
  if (startEl && project.startDate) {
    startEl.value = project.startDate;
  }
  if (endEl && project.endDate) {
    endEl.value = project.endDate;
  }
  if (cmpStartEl && project.compareStartDate) {
    cmpStartEl.value = project.compareStartDate;
  }
  if (cmpEndEl && project.compareEndDate) {
    cmpEndEl.value = project.compareEndDate;
  }
  if (labelEl) {
    labelEl.textContent = project.dateRange;
  }
}

function onChangeDatePreset(presetKey) {
  const cfg = FB_DATE_PRESETS[presetKey];
  const startEl = document.getElementById("fb-start-date");
  const endEl = document.getElementById("fb-end-date");
  const cmpStartEl = document.getElementById("fb-cmp-start-date");
  const cmpEndEl = document.getElementById("fb-cmp-end-date");
  const labelEl = document.getElementById("active-date-range-label");

  if (cfg) {
    if (startEl) startEl.value = cfg.start;
    if (endEl) endEl.value = cfg.end;
    if (cmpStartEl) cmpStartEl.value = cfg.cmpStart;
    if (cmpEndEl) cmpEndEl.value = cfg.cmpEnd;
    if (labelEl) labelEl.textContent = cfg.label;
  }

  const project = getCurrentProject();
  if (project) {
    project.datePreset = presetKey;
    if (cfg) {
      project.startDate = cfg.start;
      project.endDate = cfg.end;
      project.compareStartDate = cfg.cmpStart;
      project.compareEndDate = cfg.cmpEnd;
      project.dateRange = cfg.label;
    }
    // Immediately re-scan / re-aggregate when the user picks a new date preset!
    triggerManualDataSync();
  }
}

function onCustomDateInput() {
  const startVal = document.getElementById("fb-start-date")?.value || "2026-11-21";
  const endVal = document.getElementById("fb-end-date")?.value || "2026-11-27";
  const presetEl = document.getElementById("fb-date-preset");
  if (presetEl) presetEl.value = "custom";

  const cmpMode = document.getElementById("fb-compare-preset")?.value || "prev_period";
  const prevWin = computePreviousWindow(startVal, endVal, cmpMode);
  const cmpStartEl = document.getElementById("fb-cmp-start-date");
  const cmpEndEl = document.getElementById("fb-cmp-end-date");
  if (cmpMode !== "custom_compare") {
    if (cmpStartEl) cmpStartEl.value = prevWin.cmpStart;
    if (cmpEndEl) cmpEndEl.value = prevWin.cmpEnd;
  }

  const formattedRange = `${formatIsoToVNDate(startVal)} – ${formatIsoToVNDate(endVal)}`;
  const labelEl = document.getElementById("active-date-range-label");
  if (labelEl) labelEl.textContent = formattedRange;

  const project = getCurrentProject();
  if (project) {
    project.datePreset = "custom";
    project.startDate = startVal;
    project.endDate = endVal;
    project.compareStartDate = cmpStartEl?.value || prevWin.cmpStart;
    project.compareEndDate = cmpEndEl?.value || prevWin.cmpEnd;
    project.dateRange = formattedRange;
    loadProjectIntoEditor();
    persistState();
    renderAll();
  }
}

function onChangeComparePreset(cmpMode) {
  const startVal = document.getElementById("fb-start-date")?.value || "2026-11-21";
  const endVal = document.getElementById("fb-end-date")?.value || "2026-11-27";
  if (cmpMode !== "custom_compare") {
    const prevWin = computePreviousWindow(startVal, endVal, cmpMode);
    const cmpStartEl = document.getElementById("fb-cmp-start-date");
    const cmpEndEl = document.getElementById("fb-cmp-end-date");
    if (cmpStartEl) cmpStartEl.value = prevWin.cmpStart;
    if (cmpEndEl) cmpEndEl.value = prevWin.cmpEnd;
    const project = getCurrentProject();
    if (project) {
      project.compareStartDate = prevWin.cmpStart;
      project.compareEndDate = prevWin.cmpEnd;
    }
    triggerManualDataSync();
  }
}

function onCustomCompareInput() {
  const cmpPresetEl = document.getElementById("fb-compare-preset");
  if (cmpPresetEl) cmpPresetEl.value = "custom_compare";
  const project = getCurrentProject();
  if (project) {
    project.compareStartDate = document.getElementById("fb-cmp-start-date")?.value || "2026-11-14";
    project.compareEndDate = document.getElementById("fb-cmp-end-date")?.value || "2026-11-20";
  }
}

async function fetchMetaGraphDirectlyFromBrowser(actId, token, startVal, endVal, cmpStartVal, cmpEndVal) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken || !cleanToken.startsWith("EAA")) return null;

  const currRange = JSON.stringify({ since: startVal, until: endVal });
  const cmpRange = JSON.stringify({ since: cmpStartVal, until: cmpEndVal });
  const fields =
    `id,name,objective,effective_status,configured_status,daily_budget,lifetime_budget,` +
    `insights.time_range(${currRange}){spend,impressions,reach,cpc,cpm,ctr,actions,action_values},` +
    `cmp_insights:insights.time_range(${cmpRange}){spend,impressions,reach,cpc,cpm,ctr,actions,action_values}`;

  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(actId)}/campaigns?fields=${encodeURIComponent(fields)}&limit=150&access_token=${encodeURIComponent(cleanToken)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson?.error?.message || `Graph API HTTP ${res.status}`);
  }
  const payload = await res.json();
  const extractActs = (insObj) => {
    const acts = insObj?.actions || [];
    const vals = insObj?.action_values || [];
    let messages = 0, engagement = 0, orders = 0, gmv = 0;
    for (const a of acts) {
      const t = a.action_type || "";
      const v = Math.round(Number(a.value) || 0);
      if (t.includes("messaging_conversation_started") || t.includes("total_messaging_connection")) messages = Math.max(messages, v);
      else if (t === "post_engagement" || t === "page_engagement") engagement = Math.max(engagement, v);
      else if (t.includes("purchase")) orders = Math.max(orders, v);
    }
    for (const av of vals) {
      if ((av.action_type || "").includes("purchase")) gmv = Math.max(gmv, Math.round(Number(av.value) || 0));
    }
    return { messages, engagement, orders, gmv };
  };

  const rows = (payload.data || []).map((item) => {
    const ins = item?.insights?.data?.[0] || {};
    const cmpIns = item?.cmp_insights?.data?.[0] || {};
    const pCurr = extractActs(ins);
    const pCmp = extractActs(cmpIns);
    const eff = item.effective_status || "PAUSED";
    const statusKey = eff === "ACTIVE" ? "active" : (eff === "COMPLETED" || eff === "ARCHIVED" ? "completed" : "paused");
    const deliveryLabel = statusKey === "active" ? "Đang hoạt động" : (statusKey === "completed" ? "Đã hoàn tất" : "Đang tắt");
    const lifeB = Math.round(Number(item.lifetime_budget) || 0);
    const dailyB = Math.round(Number(item.daily_budget) || 0);
    return {
      id: `camp_${item.id}`,
      campaignId: item.id,
      campaignName: item.name || "",
      name: item.name || "",
      objective: item.objective || "",
      attributionSetting: "7 ngày click hoặc 1 ngày xem",
      resultType: item.objective || "Kết quả chiến dịch",
      budgetType: lifeB > 0 ? "Trọn đời" : (dailyB > 0 ? "Hàng ngày" : "Ngân sách nhóm QC"),
      budget: lifeB > 0 ? lifeB : dailyB,
      status: statusKey,
      delivery: deliveryLabel,
      messages: pCurr.messages,
      orders: pCurr.orders,
      gmv: pCurr.gmv,
      engagement: pCurr.engagement,
      impressions: Math.round(Number(ins.impressions) || 0),
      reach: Math.round(Number(ins.reach) || 0),
      spend: Math.round(Number(ins.spend) || 0),
      prevSpend: Math.round(Number(cmpIns.spend) || 0),
      prevMessages: pCmp.messages,
      prevGmv: pCmp.gmv,
      prevEngagement: pCmp.engagement,
      prevReach: Math.round(Number(cmpIns.reach) || 0),
      prevImpressions: Math.round(Number(cmpIns.impressions) || 0),
      cpm: Math.round(Number(ins.cpm) || 0),
      ctr: Number(Number(ins.ctr || 0).toFixed(2)),
      cpc: Math.round(Number(ins.cpc) || 0),
      includeInReport: true
    };
  });

  return { campaigns: rows, dailyMetrics: [] };
}

async function triggerManualDataSync() {
  const project = getCurrentProject();
  if (!project) {
    showToast("Chưa có dự án nào! Hãy Thêm tài khoản Ads rồi Tạo dự án trước khi quét.");
    openAddProjectModal();
    return;
  }

  const linkedAcc = getAccountById(project.accountId);
  if (!linkedAcc) {
    showToast("Dự án chưa được nối với Tài khoản Ads hợp lệ!");
    openLinkProjectModal();
    return;
  }

  // Always read the exact current date inputs from the UI toolbar before scanning
  const startVal = document.getElementById("fb-start-date")?.value || project.startDate || "2026-11-21";
  const endVal = document.getElementById("fb-end-date")?.value || project.endDate || "2026-11-27";
  const cmpStartVal = document.getElementById("fb-cmp-start-date")?.value || project.compareStartDate || "2026-11-14";
  const cmpEndVal = document.getElementById("fb-cmp-end-date")?.value || project.compareEndDate || "2026-11-20";

  project.startDate = startVal;
  project.endDate = endVal;
  project.compareStartDate = cmpStartVal;
  project.compareEndDate = cmpEndVal;
  project.dateRange = `${formatIsoToVNDate(startVal)} – ${formatIsoToVNDate(endVal)}`;

  const labelEl = document.getElementById("active-date-range-label");
  if (labelEl) labelEl.textContent = project.dateRange;

  const btn = document.getElementById("btn-manual-sync");
  if (btn) btn.classList.add("spinning");

  let syncedCampaigns = null;
  let syncedDaily = null;
  let syncErrorMsg = "";

  try {
    const res = await fetch("/api/sync-account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: project.id,
        accountId: linkedAcc.id,
        cookie: linkedAcc.rawCredential || "",
        accessToken: linkedAcc.accessToken || "",
        startDate: startVal,
        endDate: endVal,
        compareStartDate: cmpStartVal,
        compareEndDate: cmpEndVal
      })
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.campaigns)) {
        syncedCampaigns = data.campaigns;
        syncedDaily = data.dailyMetrics || [];
      } else if (data && data.error) {
        syncErrorMsg = data.error;
      }
    }
  } catch (e) {
    syncErrorMsg = "Không thể kết nối tới backend /api/sync-account.";
  }

  if (syncErrorMsg && (linkedAcc.accessToken || (linkedAcc.rawCredential || "").includes("EAA"))) {
    // If Python server had a DNS/network error, try calling Meta Graph API directly from the user's browser!
    const tok = linkedAcc.accessToken || linkedAcc.rawCredential;
    try {
      const browserRes = await fetchMetaGraphDirectlyFromBrowser(
        linkedAcc.id,
        tok,
        startVal,
        endVal,
        cmpStartVal,
        cmpEndVal
      );
      if (browserRes && Array.isArray(browserRes.campaigns)) {
        syncedCampaigns = browserRes.campaigns;
        syncedDaily = browserRes.dailyMetrics || [];
        syncErrorMsg = "";
      }
    } catch (browserErr) {
      syncErrorMsg = `Lỗi Graph API: ${browserErr.message}`;
    }
  }

  if (btn) btn.classList.remove("spinning");

  if (syncErrorMsg) {
    const now = new Date();
    const fullTimeStr = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 8)}`;
    // Only mark account expired if Facebook explicitly redirected to login/checkpoint or returned OAuth 190/401
    const isAuthExpired =
      syncErrorMsg.toLowerCase().includes("chuyển hướng tới trang đăng nhập") ||
      syncErrorMsg.toLowerCase().includes("checkpoint") ||
      syncErrorMsg.toLowerCase().includes("error 190") ||
      syncErrorMsg.toLowerCase().includes("http 401");
    if (isAuthExpired) {
      linkedAcc.status = "expired";
      linkedAcc.health = "cookie_expired";
    }
    appState.syncLogs.unshift({
      time: fullTimeStr,
      type: "error",
      message: `TK [${linkedAcc.id}]: ${syncErrorMsg}`
    });
    persistState();
    renderAll();
    showToast(syncErrorMsg);
    return;
  }

  if (syncedCampaigns) {
    project.adGroups = syncedCampaigns;
  }
  if (syncedDaily) {
    project.dailyMetrics = syncedDaily;
  }

  // Compute comparison period totals from per-campaign prev fields
  const prevSpendSum = (project.adGroups || []).reduce((s, g) => s + (Number(g.prevSpend) || 0), 0);
  const prevMsgSum = (project.adGroups || []).reduce((s, g) => s + (Number(g.prevMessages) || 0), 0);
  const prevGmvSum = (project.adGroups || []).reduce((s, g) => s + (Number(g.prevGmv) || 0), 0);
  const prevEngSum = (project.adGroups || []).reduce((s, g) => s + (Number(g.prevEngagement) || 0), 0);
  const prevReachSum = (project.adGroups || []).reduce((s, g) => s + (Number(g.prevReach) || 0), 0);
  const prevImpSum = (project.adGroups || []).reduce((s, g) => s + (Number(g.prevImpressions) || 0), 0);

  project.prevMetrics = {
    spend: prevSpendSum,
    messages: prevMsgSum,
    gmv: prevGmvSum,
    engagement: prevEngSum,
    reach: prevReachSum,
    impressions: prevImpSum,
    cpr: prevMsgSum > 0 ? Math.round(prevSpendSum / prevMsgSum) : 0
  };

  // Reset filter to "all" if current filter hides synced rows
  const statusFilterEl = document.getElementById("table-status-filter");
  if (statusFilterEl && statusFilterEl.value === "active") {
    const hasActive = (project.adGroups || []).some((g) => g.status === "active");
    if (!hasActive && (project.adGroups || []).length > 0) {
      statusFilterEl.value = "all";
    }
  }

  const now = new Date();
  const timeStr = now.toTimeString().slice(0, 5);
  const fullTimeStr = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 8)}`;

  const totals = computeProjectTotals(project);
  project.lastUpdated = fullTimeStr;

  linkedAcc.lastChecked = fullTimeStr;
  linkedAcc.currentSpend24h = totals.spend;

  // Automatically save an immutable Scan Snapshot into appState.scanSnapshots
  if (!Array.isArray(appState.scanSnapshots)) {
    appState.scanSnapshots = [];
  }
  const snapId = "snap_" + Date.now();
  appState.scanSnapshots.unshift({
    id: snapId,
    scannedAt: fullTimeStr,
    projectId: project.id,
    projectName: project.name,
    accountId: linkedAcc.id,
    accountName: linkedAcc.name,
    dateRange: project.dateRange,
    startDate: project.startDate,
    endDate: project.endDate,
    datePreset: project.datePreset,
    totals: {
      spend: totals.spend,
      gmv: totals.gmv,
      messages: totals.messages,
      engagement: totals.engagement,
      reach: totals.reach,
      impressions: totals.impressions,
      avgCpc: totals.avgCpc,
      cpr: totals.cpr
    },
    adGroups: JSON.parse(JSON.stringify(project.adGroups || []))
  });

  appState.lastSync = timeStr;
  appState.syncLogs.unshift({
    time: fullTimeStr,
    type: "manual",
    message: `[Bản quét #${appState.scanSnapshots.length}] TK [${linkedAcc.id}] · Dự án [${project.name}] kỳ (${project.dateRange}): Chi phí ${fmtVN(totals.spend)}đ · GMV ${fmtVN(totals.gmv)}đ · ${fmtVN(totals.messages)} tin nhắn.`
  });

  const lastSyncLabel = document.getElementById("last-sync-label");
  if (lastSyncLabel) lastSyncLabel.textContent = timeStr;

  loadProjectIntoEditor();
  persistState();
  renderAll();
  showToast(`Đã quét kỳ ${project.dateRange}: Chi phí ${fmtVN(totals.spend)}đ · GMV ${fmtVN(totals.gmv)}đ · ${fmtVN(totals.messages)} tin nhắn`);
}

function toggleTableCol(colKey, isChecked) {
  visibleCols[colKey] = isChecked;
  renderMonitorDashboard();
}

function renderAll() {
  populateProjectSelectors();
  renderMonitorDashboard();
  renderAccountsAndProjectsView();
  renderReportPreview();
  renderArchivesView();
}

/* ==========================================================================
   VIEW 1: MONITOR DASHBOARD & EXPANDED METRICS TABLE
   ========================================================================== */

function renderMonitorDashboard() {
  const project = getCurrentProject();
  const emptyStateEl = document.getElementById("monitor-empty-state");
  const activeContentEl = document.getElementById("monitor-active-content");

  if (!project) {
    if (emptyStateEl) emptyStateEl.style.display = "block";
    if (activeContentEl) activeContentEl.style.display = "none";
    return;
  }

  if (emptyStateEl) emptyStateEl.style.display = "none";
  if (activeContentEl) activeContentEl.style.display = "block";

  const linkedAcc = getAccountById(project.accountId);
  const totals = computeProjectTotals(project);
  const prev = project.prevMetrics || {
    spend: totals.spend,
    messages: totals.messages,
    engagement: totals.engagement,
    reach: totals.reach,
    impressions: totals.impressions,
    cpr: totals.cpr,
    gmv: totals.gmv
  };

  const titleEl = document.getElementById("monitor-project-title");
  if (titleEl) {
    titleEl.textContent = `Dự án: ${project.name} (${project.dateRange})`;
  }

  const badgeEl = document.getElementById("monitor-linked-account-badge");
  if (badgeEl) {
    if (linkedAcc) {
      const authLabel = linkedAcc.authMethod === "cookie" ? "Cookie Session" : "OAuth Token";
      badgeEl.innerHTML = `<span class="pulse-dot"></span><span>Nối TK: <strong>${escapeHtml(linkedAcc.name)}</strong> (${escapeHtml(linkedAcc.id)} · ${authLabel})</span>`;
    } else {
      badgeEl.innerHTML = `<span>⚠️ Chưa nối tài khoản Ads</span>`;
    }
  }

  const draftBadge = document.getElementById("monitor-draft-badge");
  if (draftBadge) {
    draftBadge.textContent = `Bản nháp: ${project.DraftStatus || "Mới"}`;
  }

  // 6 KPI Cards including GMV (ROAS) and CPC
  const kpiGrid = document.getElementById("monitor-kpi-grid");
  if (kpiGrid) {
    const cards = [
      {
        label: "CHI PHÍ ĐÃ CHẠY",
        value: `${fmtVN(totals.spend)}đ`,
        subLeft: `Kỳ trước: ${fmtVN(prev.spend)}đ`,
        subRight: `CPM: ${fmtVN(totals.avgCpm)}đ`,
        badge: buildDeltaBadge(totals.spend, prev.spend)
      },
      {
        label: "DOANH THU (GMV)",
        value: `${fmtVN(totals.gmv)}đ`,
        subLeft: `ROAS: ${totals.roas}x`,
        subRight: `Đơn: ${fmtVN(totals.orders)}`,
        badge: buildDeltaBadge(totals.gmv, prev.gmv || totals.gmv)
      },
      {
        label: "TIN NHẮN (KẾT QUẢ)",
        value: fmtVN(totals.messages),
        subLeft: `CP/KQ: ${fmtVN(totals.cpr)}đ`,
        subRight: `Kỳ trước: ${fmtVN(prev.messages)}`,
        badge: buildDeltaBadge(totals.messages, prev.messages)
      },
      {
        label: "TƯƠNG TÁC BÀI VIẾT",
        value: fmtVN(totals.engagement),
        subLeft: `CTR: ${totals.avgCtr}%`,
        subRight: `Kỳ trước: ${fmtVN(prev.engagement)}`,
        badge: buildDeltaBadge(totals.engagement, prev.engagement)
      },
      {
        label: "TIẾP CẬN (REACH)",
        value: fmtVN(totals.reach),
        subLeft: `Tần suất: ${totals.reach > 0 ? (totals.impressions / totals.reach).toFixed(2) : "1.00"}`,
        subRight: `Kỳ trước: ${fmtVN(prev.reach)}`,
        badge: buildDeltaBadge(totals.reach, prev.reach)
      },
      {
        label: "HIỂN THỊ & CPC TB",
        value: fmtVN(totals.impressions),
        subLeft: `CPC TB: ${fmtVN(totals.avgCpc)}đ`,
        subRight: `CPM: ${fmtVN(totals.avgCpm)}đ`,
        badge: buildDeltaBadge(totals.impressions, prev.impressions)
      }
    ];

    kpiGrid.innerHTML = cards
      .map(
        (c) => `
      <div class="kpi-card">
        <div class="kpi-header">
          <span class="kpi-label">${c.label}</span>
          ${c.badge}
        </div>
        <div class="kpi-value">${c.value}</div>
        <div class="kpi-footer">
          <span style="color: var(--color-ink-black); font-weight: 500;">${c.subLeft}</span>
          <span style="color: var(--color-ash-gray);">${c.subRight}</span>
        </div>
      </div>
    `
      )
      .join("");
  }

  // Render Dynamic Table Headers based on visibleCols (Read-Only Scanned Metrics)
  const thead = document.getElementById("monitor-adgroups-thead");
  if (thead) {
    thead.innerHTML = `
      <tr>
        <th>Trạng thái</th>
        ${visibleCols.campaign ? `<th>Tên chiến dịch</th>` : ""}
        <th>Nhóm quảng cáo / Bài viết</th>
        ${visibleCols.attribution ? `<th>Cài đặt ghi nhận / Loại KQ</th>` : ""}
        ${visibleCols.budget ? `<th class="text-right">Ngân sách</th>` : ""}
        ${visibleCols.messages ? `<th class="text-right">Tin nhắn</th>` : ""}
        ${visibleCols.gmv ? `<th class="text-right">GMV (VNĐ)</th>` : ""}
        ${visibleCols.roas ? `<th class="text-right">ROAS</th>` : ""}
        ${visibleCols.engagement ? `<th class="text-right">Tương tác</th>` : ""}
        ${visibleCols.reach ? `<th class="text-right">Tiếp cận</th>` : ""}
        ${visibleCols.impressions ? `<th class="text-right">Hiển thị</th>` : ""}
        ${visibleCols.cpc ? `<th class="text-right">CPC</th>` : ""}
        ${visibleCols.ctr ? `<th class="text-right">CTR</th>` : ""}
        ${visibleCols.cpm ? `<th class="text-right">CPM</th>` : ""}
        ${visibleCols.spend ? `<th class="text-right">Số tiền chi tiêu</th>` : ""}
        ${visibleCols.cpr ? `<th class="text-right">CP/KQ</th>` : ""}
        <th class="text-center">Đưa vào PDF</th>
      </tr>
    `;
  }

  const snapBadge = document.getElementById("snapshot-count-badge");
  if (snapBadge) snapBadge.textContent = (appState.scanSnapshots || []).length;

  const printedBadge = document.getElementById("printed-count-badge");
  if (printedBadge) printedBadge.textContent = (appState.printedReports || []).length;

  const searchQuery = (document.getElementById("table-search-input")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("table-status-filter")?.value || "all";

  const filteredGroups = (project.adGroups || []).filter((ag) => {
    if (statusFilter !== "all" && ag.status !== statusFilter) return false;
    if (searchQuery) {
      const hay = `${ag.campaignName || ""} ${ag.name || ""}`.toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("monitor-adgroups-tbody");
  if (tbody) {
    if (filteredGroups.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="17" class="text-center" style="padding: 28px; color: var(--color-warm-gray);">
            Chưa có dữ liệu chiến dịch cho bộ lọc hiện tại. Nhấn nút <strong>Cập nhật (Quét dữ liệu mới)</strong> ở thanh công cụ phía trên để quét dữ liệu từ Tài khoản Ads.
          </td>
        </tr>
      `;
    } else {
      tbody.innerHTML = filteredGroups
        .map((ag) => {
          const cpr = ag.messages > 0 ? `${fmtVN(Math.round(ag.spend / ag.messages))}đ` : "—";
          const roasVal = ag.spend > 0 && ag.gmv > 0 ? `${(ag.gmv / ag.spend).toFixed(2)}x` : "—";
          const spendDelta = buildDeltaBadge(ag.spend, ag.prevSpend || ag.spend);
          const isIncluded = ag.includeInReport !== false;
          const statusClass =
            ag.status === "active" ? "active" : ag.status === "review" ? "warning" : "paused";
          const budgetDisplay =
            ag.budget && ag.budget > 0
              ? `<div><strong>${fmtVN(ag.budget)}đ</strong></div><div style="font-size:10.5px; color:var(--color-warm-gray);">${escapeHtml(ag.budgetType || "Trọn đời")}</div>`
              : `<div style="font-size:11px; color:var(--color-warm-gray);">${escapeHtml(ag.budgetType || "Ngân sách nhóm QC")}</div>`;

          // Multi-objective evaluation for row badge (Conversions, Engagement, Awareness)
          const spendNum = Number(ag.spend) || 0;
          const msgNum = Number(ag.messages) || 0;
          const gmvNum = Number(ag.gmv) || 0;
          const engNum = Number(ag.engagement) || 0;
          const reachNum = Number(ag.reach) || 0;
          const cpcNum = Number(ag.cpc) || 0;
          const ctrNum = Number(ag.ctr) || 0;
          const cpmNum = Number(ag.cpm) || 0;

          const isPositiveCamp =
            spendNum > 0 &&
            (msgNum >= 1 ||
              gmvNum > 0 ||
              (engNum >= 25 && (ctrNum >= 2.0 || (cpcNum > 0 && cpcNum <= 3000))) ||
              (reachNum >= 5000 && cpmNum > 0 && cpmNum <= 8000 && cpcNum <= 3500));

          const isNegativeCamp =
            spendNum === 0 ||
            (spendNum > 15000 && msgNum === 0 && gmvNum === 0 && (cpcNum >= 5000 || ctrNum < 0.25));

          const rowColorClass = isPositiveCamp ? "row-positive" : (isNegativeCamp ? "row-negative" : "");
          const perfPill = isPositiveCamp
            ? `<span class="delta-pill positive" style="margin-left:6px;">▲ Mã Xanh</span>`
            : (isNegativeCamp ? `<span class="delta-pill negative" style="margin-left:6px;">▼ Mã Đỏ</span>` : "");

          return `
          <tr class="${rowColorClass}">
            <td>
              <span class="status-tag ${statusClass}">
                <span>●</span>
                <span>${escapeHtml(ag.delivery)}</span>
              </span>
              ${perfPill}
            </td>
            ${
              visibleCols.campaign
                ? `<td style="min-width: 185px; font-weight: 500; color: var(--color-ink-black);">
                    ${escapeHtml(ag.campaignName || "—")}
                   </td>`
                : ""
            }
            <td style="min-width: 210px; font-weight: 500; color: var(--color-ink-black);">
              ${escapeHtml(ag.name || "—")}
            </td>
            ${
              visibleCols.attribution
                ? `<td style="min-width: 155px; font-size: 11px;">
                    <div style="color: var(--color-ink-black); font-weight: 500;">${escapeHtml(ag.resultType || "Lượt bắt đầu trò chuyện")}</div>
                    <div style="color: var(--color-warm-gray);">${escapeHtml(ag.attributionSetting || "7 ngày click / 1 ngày xem")}</div>
                   </td>`
                : ""
            }
            ${
              visibleCols.budget
                ? `<td class="text-right" style="min-width: 115px;">
                    ${budgetDisplay}
                   </td>`
                : ""
            }
            ${
              visibleCols.messages
                ? `<td class="text-right" style="font-weight: 500;">${ag.messages > 0 ? fmtVN(ag.messages) : "0"}</td>`
                : ""
            }
            ${
              visibleCols.gmv
                ? `<td class="text-right" style="font-weight: 500;">${ag.gmv > 0 ? `${fmtVN(ag.gmv)}đ` : "0đ"}</td>`
                : ""
            }
            ${
              visibleCols.roas
                ? `<td class="text-right" style="font-weight: 500;">${roasVal}</td>`
                : ""
            }
            ${
              visibleCols.engagement
                ? `<td class="text-right">${ag.engagement > 0 ? fmtVN(ag.engagement) : "0"}</td>`
                : ""
            }
            ${
              visibleCols.reach
                ? `<td class="text-right">${ag.reach > 0 ? fmtVN(ag.reach) : "0"}</td>`
                : ""
            }
            ${
              visibleCols.impressions
                ? `<td class="text-right">${ag.impressions > 0 ? fmtVN(ag.impressions) : "0"}</td>`
                : ""
            }
            ${
              visibleCols.cpc
                ? `<td class="text-right">${ag.cpc > 0 ? `${fmtVN(ag.cpc)}đ` : "—"}</td>`
                : ""
            }
            ${
              visibleCols.ctr
                ? `<td class="text-right" style="white-space: nowrap;">${ag.ctr ? `${String(ag.ctr).replace(".", ",")}%` : "—"}</td>`
                : ""
            }
            ${
              visibleCols.cpm
                ? `<td class="text-right" style="white-space: nowrap;">${ag.cpm ? `${fmtVN(ag.cpm)}đ` : "—"}</td>`
                : ""
            }
            ${
              visibleCols.spend
                ? `<td class="text-right">
                    <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 3px;">
                      <strong style="font-weight: 600;">${ag.spend > 0 ? `${fmtVN(ag.spend)}đ` : "0đ"}</strong>
                      ${spendDelta}
                    </div>
                   </td>`
                : ""
            }
            ${
              visibleCols.cpr
                ? `<td class="text-right" style="font-weight: 500; white-space: nowrap;">${cpr}</td>`
                : ""
            }
            <td class="text-center">
              <input type="checkbox" ${isIncluded ? "checked" : ""} onchange="toggleAdGroupInclude('${escapeHtml(ag.id)}', this.checked)" title="Tích chọn để đưa chiến dịch này vào bảng Trang 1 PDF" />
            </td>
          </tr>
        `;
        })
        .join("");
    }
  }

  // Render Table Footer Summary Row
  const totalBudget = (project.adGroups || []).reduce((sum, g) => sum + (Number(g.budget) || 0), 0);
  const tfoot = document.getElementById("monitor-adgroups-tfoot");
  if (tfoot) {
    tfoot.innerHTML = `
      <tr>
        <td>Kết quả từ ${(project.adGroups || []).length} chiến dịch (${totals.groups.length} nhóm in PDF)</td>
        ${visibleCols.campaign ? `<td>—</td>` : ""}
        <td>Kỳ: ${escapeHtml(project.dateRange)}</td>
        ${visibleCols.attribution ? `<td>—</td>` : ""}
        ${visibleCols.budget ? `<td class="text-right">${fmtVN(totalBudget)}đ</td>` : ""}
        ${visibleCols.messages ? `<td class="text-right">${fmtVN(totals.messages)}</td>` : ""}
        ${visibleCols.gmv ? `<td class="text-right">${fmtVN(totals.gmv)}đ</td>` : ""}
        ${visibleCols.roas ? `<td class="text-right">${totals.roas}x</td>` : ""}
        ${visibleCols.engagement ? `<td class="text-right">${fmtVN(totals.engagement)}</td>` : ""}
        ${visibleCols.reach ? `<td class="text-right">${fmtVN(totals.reach)}</td>` : ""}
        ${visibleCols.impressions ? `<td class="text-right">${fmtVN(totals.impressions)}</td>` : ""}
        ${visibleCols.cpc ? `<td class="text-right">${fmtVN(totals.avgCpc)}đ</td>` : ""}
        ${visibleCols.ctr ? `<td class="text-right">${String(totals.avgCtr).replace(".", ",")}%</td>` : ""}
        ${visibleCols.cpm ? `<td class="text-right">${fmtVN(totals.avgCpm)}đ</td>` : ""}
        ${visibleCols.spend ? `<td class="text-right">${fmtVN(totals.spend)}đ</td>` : ""}
        ${visibleCols.cpr ? `<td class="text-right">${fmtVN(totals.cpr)}đ</td>` : ""}
        <td class="text-center">✓</td>
      </tr>
    `;
  }

  // Render Campaign Rollup Breakdown Table
  const rollupTbody = document.getElementById("campaign-rollup-tbody");
  if (rollupTbody) {
    const campaignMap = new Map();
    for (const ag of project.adGroups || []) {
      const cName = ag.campaignName || "Chưa phân loại chiến dịch";
      if (!campaignMap.has(cName)) {
        campaignMap.set(cName, {
          name: cName,
          messages: 0,
          reach: 0,
          gmv: 0,
          spend: 0,
          clicks: 0
        });
      }
      const entry = campaignMap.get(cName);
      entry.messages += Number(ag.messages) || 0;
      entry.reach += Number(ag.reach) || 0;
      entry.gmv += Number(ag.gmv) || 0;
      entry.spend += Number(ag.spend) || 0;
      if (Number(ag.cpc) > 0 && Number(ag.spend) > 0) {
        entry.clicks += Number(ag.spend) / Number(ag.cpc);
      }
    }

    if (campaignMap.size === 0) {
      rollupTbody.innerHTML = `<tr><td colspan="6" class="text-center" style="color: var(--color-warm-gray); padding: 16px;">Chưa có dữ liệu chiến dịch</td></tr>`;
    } else {
      rollupTbody.innerHTML = Array.from(campaignMap.values())
        .map((c) => {
          const cpcAvg = c.clicks > 0 ? Math.round(c.spend / c.clicks) : 0;
          return `
          <tr>
            <td style="font-weight: 500;">${escapeHtml(c.name)}</td>
            <td class="text-right">${fmtVN(c.messages)}</td>
            <td class="text-right">${fmtVN(c.reach)}</td>
            <td class="text-right">${cpcAvg > 0 ? `${fmtVN(cpcAvg)}đ` : "—"}</td>
            <td class="text-right" style="font-weight: 500;">${fmtVN(c.gmv)}đ</td>
            <td class="text-right" style="font-weight: 500;">${fmtVN(c.spend)}đ</td>
          </tr>
        `;
        })
        .join("");
    }
  }

  // Render Sync Logs
  const logsContainer = document.getElementById("sync-logs-list");
  if (logsContainer) {
    if (!appState.syncLogs || appState.syncLogs.length === 0) {
      logsContainer.innerHTML = `<div style="color: var(--color-warm-gray); font-size: 12.5px;">Chưa có lịch sử quét. Nhấn nút "Cập nhật (Quét dữ liệu mới)" để bắt đầu.</div>`;
    } else {
      logsContainer.innerHTML = appState.syncLogs
        .slice(0, 6)
        .map(
          (l) => `
        <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding-bottom: 8px; border-bottom: 1px solid var(--color-stone-border); font-size: 12.5px;">
          <div style="color: var(--color-ink-black);">${escapeHtml(l.message)}</div>
          <span style="color: var(--color-ash-gray); font-size: 11px; white-space: nowrap;">${escapeHtml(l.time.split(" ")[1] || l.time)}</span>
        </div>
      `
        )
        .join("");
    }
  }

  // Render Multi-Project Positive / Negative Campaign Radar & Visual SVG Charts
  renderMultiProjectRadar();
  renderVisualCharts(project, totals);
}

/* ==========================================================================
   GLOBAL STOCK-MARKET BOARD: POSITIVE (GREEN GAINERS) VS NEGATIVE (RED LOSERS)
   Aggregates across ALL Accounts & ALL Projects like a Stock Exchange Ticker
   ========================================================================== */

function scrollToChartsSection() {
  const el = document.getElementById("section-visual-charts");
  if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderMultiProjectRadar() {
  const posContainer = document.getElementById("positive-campaigns-list");
  const negContainer = document.getElementById("negative-campaigns-list");
  const tickerStrip = document.getElementById("global-stock-ticker-strip");
  const posCountEl = document.getElementById("positive-camps-count");
  const negCountEl = document.getElementById("negative-camps-count");
  if (!posContainer || !negContainer) return;

  const positiveItems = [];
  const negativeItems = [];
  const allTickerItems = [];

  for (const proj of appState.projects || []) {
    const acc = getAccountById(proj.accountId);
    const accLabel = acc ? `${acc.name} (${acc.id})` : proj.accountId;
    const projTotals = computeProjectTotals(proj);
    const avgCpr = projTotals.cpr || 50000;

    for (let idx = 0; idx < (proj.adGroups || []).length; idx++) {
      const ag = proj.adGroups[idx];
      const spend = Number(ag.spend) || 0;
      const messages = Number(ag.messages) || 0;
      const gmv = Number(ag.gmv) || 0;
      const engagement = Number(ag.engagement) || 0;
      const reach = Number(ag.reach) || 0;
      const impressions = Number(ag.impressions) || 0;
      const cpc = Number(ag.cpc) || 0;
      const ctr = Number(ag.ctr) || 0;
      const cpm = Number(ag.cpm) || 0;
      const cpr = messages > 0 ? Math.round(spend / messages) : 0;
      const roas = spend > 0 && gmv > 0 ? (gmv / spend).toFixed(1) : 0;
      const codeSymbol = `${(proj.name || "PRJ").slice(0, 4).toUpperCase()}-C${idx + 1}`;

      // 1. Check Positive Criteria (Works for Messages/GMV, Post Engagement, and Brand Awareness objectives)
      let isPositive = false;
      let posHighlight = "";

      if (spend > 0) {
        if (messages >= 1 || gmv > 0) {
          if (cpr === 0 || cpr <= avgCpr * 1.25 || Number(roas) >= 3) {
            isPositive = true;
            posHighlight =
              gmv > 0
                ? `▲ +${fmtVN(messages)} mess · GMV ${fmtVN(gmv)}đ (ROAS ${roas}x)`
                : `▲ +${fmtVN(messages)} tin nhắn · CP/KQ ${fmtVN(cpr)}đ`;
          }
        } else if (engagement >= 20 && (ctr >= 2.0 || (cpc > 0 && cpc <= 3000))) {
          isPositive = true;
          posHighlight = `▲ +${fmtVN(engagement)} tương tác · CTR cao ${String(ctr).replace(".", ",")}%`;
        } else if (reach >= 5000 && cpm > 0 && cpm <= 8000 && cpc <= 3500) {
          isPositive = true;
          posHighlight = `▲ +${fmtVN(reach)} tiếp cận · CPM rẻ ${fmtVN(cpm)}đ`;
        }
      }

      if (isPositive) {
        const entry = {
          codeSymbol,
          projectId: proj.id,
          projectName: proj.name,
          accountLabel: accLabel,
          campaignName: ag.campaignName || ag.name,
          name: ag.name,
          spend,
          messages,
          gmv,
          engagement,
          reach,
          cpc,
          ctr,
          cpm,
          highlight: posHighlight,
          score: messages * 10000 + gmv / 100 + engagement * 50 + reach
        };
        positiveItems.push(entry);
        allTickerItems.push({ ...entry, isUp: true });
        continue;
      }

      // 2. Check Negative Criteria (High CPC, Low CTR, High Spend 0 Results, or 0 Spend Paused/Stuck)
      let negReason = "";
      let severity = "medium";

      if (spend === 0) {
        negReason = `▼ 0đ chi tiêu (${ag.delivery}) · Kẹt/Tắt phân phối`;
        severity = "low";
      } else if (cpc >= 5000 || (ctr > 0 && ctr < 0.25)) {
        negReason = `▼ CPC đắt (${fmtVN(cpc)}đ) · CTR thấp ${String(ctr).replace(".", ",")}% (${fmtVN(engagement)} TT)`;
        severity = "high";
      } else if (spend > 50000 && messages === 0 && gmv === 0 && engagement < 15) {
        negReason = `▼ Đã chi ${fmtVN(spend)}đ nhưng hiệu quả thấp (${fmtVN(engagement)} TT)`;
        severity = "high";
      } else if (cpr > avgCpr * 1.35) {
        negReason = `▼ CP/KQ đắt (${fmtVN(cpr)}đ/mess)`;
        severity = "high";
      }

      if (negReason) {
        const entry = {
          codeSymbol,
          projectId: proj.id,
          projectName: proj.name,
          accountLabel: accLabel,
          campaignName: ag.campaignName || ag.name,
          name: ag.name,
          spend,
          cpc,
          ctr,
          delivery: ag.delivery,
          severity,
          reason: negReason
        };
        negativeItems.push(entry);
        allTickerItems.push({ ...entry, isUp: false, highlight: negReason });
      }
    }
  }

  positiveItems.sort((a, b) => b.score - a.score);
  negativeItems.sort((a, b) => b.spend - a.spend);

  if (posCountEl) posCountEl.textContent = `▲ ${positiveItems.length} mã xanh (Tốt)`;
  if (negCountEl) negCountEl.textContent = `▼ ${negativeItems.length} mã đỏ (Cảnh báo)`;

  // Render Top Stock Exchange Ticker Strip
  if (tickerStrip) {
    if (allTickerItems.length === 0) {
      tickerStrip.innerHTML = `
        <span style="font-size: 12px; color: #a8a29e;">
          📈 SÀN CHỨNG KHOÁN ADS TOÀN HỆ THỐNG: Chưa có dữ liệu chiến dịch. Nhấn <strong>Cập nhật (Quét dữ liệu mới)</strong> để quét toàn bộ tài khoản &amp; dự án.
        </span>
      `;
    } else {
      const summaryHeader = `
        <div style="display: inline-flex; align-items: center; gap: 8px; padding-right: 12px; border-right: 1px solid rgba(255,255,255,0.2);">
          <span style="font-size: 11px; font-weight: 700; color: #3ba6f1;">LIVE ADS MARKET</span>
          <span class="stock-up">▲ ${positiveItems.length} Xanh</span>
          <span class="stock-down">▼ ${negativeItems.length} Đỏ</span>
        </div>
      `;
      const chips = allTickerItems
        .map(
          (t) => `
        <div class="stock-ticker-item" onclick="onSelectProject('${escapeHtml(t.projectId)}')">
          <span class="stock-symbol">${escapeHtml(t.codeSymbol)}</span>
          <span style="color: #e7e5e4; max-width: 170px; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(t.campaignName)}</span>
          <span class="${t.isUp ? "stock-up" : "stock-down"}">
            ${t.isUp ? `▲ CTR ${String(t.ctr).replace(".", ",")}% · CPC ${fmtVN(t.cpc)}đ` : `▼ ${t.spend > 0 ? `CPC ${fmtVN(t.cpc)}đ` : "0đ (Tắt)"}`}
          </span>
        </div>
      `
        )
        .join("");
      tickerStrip.innerHTML = summaryHeader + chips;
    }
  }

  // Render Left Table: Top Positive Gainers (Green)
  if (positiveItems.length === 0) {
    posContainer.innerHTML = `
      <tr>
        <td colspan="5" class="text-center" style="padding: 18px; color: var(--color-warm-gray);">
          Chưa có chiến dịch nào đạt chỉ số tích cực trên toàn hệ thống.
        </td>
      </tr>
    `;
  } else {
    posContainer.innerHTML = positiveItems
      .map(
        (item) => `
      <tr style="background: #ffffff; cursor: pointer;" onclick="onSelectProject('${escapeHtml(item.projectId)}')" title="Nhấn để chuyển sang dự án ${escapeHtml(item.projectName)}">
        <td>
          <span class="delta-pill positive" style="font-family: ui-monospace, monospace;">${escapeHtml(item.codeSymbol)}</span>
          <div style="font-size: 11px; font-weight: 600; color: var(--color-ink-black); margin-top: 2px;">${escapeHtml(item.projectName)}</div>
          <div style="font-size: 10px; color: var(--color-warm-gray);">${escapeHtml(item.accountLabel)}</div>
        </td>
        <td style="font-weight: 600; color: var(--color-ink-black); max-width: 220px;">
          ${escapeHtml(item.campaignName)}
        </td>
        <td class="text-right" style="color: var(--color-positive-green); font-weight: 700;">
          ${escapeHtml(item.highlight)}
        </td>
        <td class="text-right" style="white-space: nowrap;">
          <div style="font-weight: 600; color: var(--color-positive-green);">CPC: ${fmtVN(item.cpc)}đ</div>
          <div style="font-size: 11px; color: var(--color-warm-gray);">CTR: ${String(item.ctr).replace(".", ",")}%</div>
        </td>
        <td class="text-right" style="font-weight: 600; white-space: nowrap;">
          ${fmtVN(item.spend)}đ
        </td>
      </tr>
    `
      )
      .join("");
  }

  // Render Right Table: Top Negative / Warning Losers (Red)
  if (negativeItems.length === 0) {
    negContainer.innerHTML = `
      <tr>
        <td colspan="5" class="text-center" style="padding: 18px; color: var(--color-warm-gray);">
          Không có chiến dịch tiêu cực nào trên toàn hệ thống.
        </td>
      </tr>
    `;
  } else {
    negContainer.innerHTML = negativeItems
      .map(
        (item) => `
      <tr style="background: #ffffff; cursor: pointer;" onclick="onSelectProject('${escapeHtml(item.projectId)}')" title="Nhấn để kiểm tra dự án ${escapeHtml(item.projectName)}">
        <td>
          <span class="delta-pill negative" style="font-family: ui-monospace, monospace;">${escapeHtml(item.codeSymbol)}</span>
          <div style="font-size: 11px; font-weight: 600; color: var(--color-ink-black); margin-top: 2px;">${escapeHtml(item.projectName)}</div>
          <div style="font-size: 10px; color: var(--color-warm-gray);">${escapeHtml(item.accountLabel)}</div>
        </td>
        <td style="font-weight: 600; color: var(--color-ink-black); max-width: 220px;">
          ${escapeHtml(item.campaignName)}
        </td>
        <td class="text-right" style="color: var(--color-negative-red); font-weight: 600;">
          ${escapeHtml(item.reason)}
        </td>
        <td class="text-right" style="white-space: nowrap;">
          <div style="font-weight: 600; color: var(--color-negative-red);">${item.cpc > 0 ? `CPC: ${fmtVN(item.cpc)}đ` : "—"}</div>
          <div style="font-size: 11px; color: var(--color-warm-gray);">${item.ctr > 0 ? `CTR: ${String(item.ctr).replace(".", ",")}%` : escapeHtml(item.delivery)}</div>
        </td>
        <td class="text-right" style="font-weight: 600; color: var(--color-negative-red); white-space: nowrap;">
          ${fmtVN(item.spend)}đ
        </td>
      </tr>
    `
      )
      .join("");
  }
}

/* ==========================================================================
   VISUAL SVG ANALYTICS CHARTS (CAMPAIGN COMPARISON, DAILY TREND, PERIOD COMPARISON)
   ========================================================================== */

function setChartMode(mode) {
  currentChartMode = mode;
  ["campaign", "daily", "compare"].forEach((m) => {
    const btn = document.getElementById(`chart-mode-btn-${m}`);
    if (btn) btn.classList.toggle("active", m === mode);
  });
  const project = getCurrentProject();
  if (project) {
    renderVisualCharts(project, computeProjectTotals(project));
  }
}

function renderVisualCharts(project, totals) {
  const container = document.getElementById("visual-charts-container");
  if (!container || !project) return;

  const activeCamps = (project.adGroups || []).filter(
    (g) => Number(g.spend) > 0 || Number(g.reach) > 0 || Number(g.budget) > 0
  );

  if (currentChartMode === "campaign") {
    // Chart 1: Horizontal Bar Chart of Spend & Reach / GMV per Campaign (colored Green for good, Red for expensive)
    const maxSpend = Math.max(...activeCamps.map((g) => Number(g.spend) || 1), 1);
    const barsHtml = activeCamps
      .slice(0, 8)
      .map((g) => {
        const spendVal = Number(g.spend) || 0;
        const reachVal = Number(g.reach) || 0;
        const engVal = Number(g.engagement) || 0;
        const cpcVal = Number(g.cpc) || 0;
        const ctrVal = Number(g.ctr) || 0;
        const widthPct = spendVal > 0 ? Math.max(6, Math.round((spendVal / maxSpend) * 100)) : 3;
        const isGood =
          spendVal > 0 &&
          (Number(g.messages) > 0 ||
            (engVal >= 20 && ctrVal >= 2.0) ||
            (reachVal >= 5000 && cpcVal <= 3500));
        const barColor =
          spendVal === 0
            ? "var(--color-stone-muted)"
            : isGood
            ? "var(--color-positive-green)"
            : "var(--color-negative-red)";
        const shortName = (g.campaignName || g.name || "").slice(0, 38);

        return `
        <div style="margin-bottom: 10px;">
          <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 3px; gap: 8px;">
            <span style="color: var(--color-ink-black); font-weight: 500;">${escapeHtml(shortName)}</span>
            <span style="color: var(--color-warm-gray); white-space: nowrap;">
              Chi: <strong style="color:var(--color-ink-black);">${fmtVN(spendVal)}đ</strong>
              · Tiếp cận: <strong>${fmtVN(reachVal)}</strong>
              · CPC: <strong style="color:${isGood ? "var(--color-positive-green)" : "var(--color-negative-red)"};">${fmtVN(cpcVal)}đ</strong>
            </span>
          </div>
          <div style="width: 100%; height: 13px; background: var(--color-stone-canvas); border: 1px solid var(--color-stone-border); border-radius: 999px; overflow: hidden;">
            <div style="width: ${widthPct}%; height: 100%; background: ${barColor}; border-radius: 999px;"></div>
          </div>
        </div>
      `;
      })
      .join("");

    // Chart 2: Vertical Column Chart of Engagement & CTR across Campaigns
    const maxEng = Math.max(...activeCamps.map((g) => Number(g.engagement) || 1), 10);
    const colsHtml = activeCamps
      .slice(0, 8)
      .map((g) => {
        const eng = Number(g.engagement) || 0;
        const ctr = Number(g.ctr) || 0;
        const hPct = eng > 0 ? Math.max(10, Math.round((eng / maxEng) * 100)) : 4;
        const isGood = eng >= 18 || ctr >= 2.0;
        const colColor = isGood ? "var(--color-positive-green)" : (eng > 0 ? "var(--color-negative-red)" : "var(--color-stone-muted)");
        const label = (g.campaignName || g.name || "").slice(0, 13);
        return `
        <div style="display: flex; flex-direction: column; align-items: center; gap: 5px; flex: 1;">
          <div style="font-size: 10.5px; font-weight: 700; color: ${isGood ? "var(--color-positive-green)" : "var(--color-warm-gray)"};">
            ${String(ctr).replace(".", ",")}%
          </div>
          <div style="width: 100%; max-width: 42px; height: 130px; background: var(--color-stone-canvas); border: 1px solid var(--color-stone-border); border-radius: 6px; display: flex; align-items: flex-end; padding: 3px;">
            <div style="width: 100%; height: ${hPct}%; background: ${colColor}; border-radius: 4px;" title="${escapeHtml(g.campaignName)}: ${eng} tương tác · CTR ${ctr}%"></div>
          </div>
          <div style="font-size: 10.5px; color: var(--color-ink-black); font-weight: 500; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 74px;">${escapeHtml(label)}</div>
          <div style="font-size: 10px; color: var(--color-warm-gray);">${fmtVN(eng)} TT</div>
        </div>
      `;
      })
      .join("");

    container.innerHTML = `
      <div style="padding: 14px; border: 1px solid var(--color-stone-border); border-radius: 10px;">
        <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 12px;">
          1A. Biểu đồ Chi phí &amp; Hiệu quả CPC theo từng Chiến dịch (Xanh = Tối ưu · Đỏ = CPC đắt)
        </div>
        ${barsHtml || `<div style="color:var(--color-warm-gray); font-size:12.5px;">Chưa có dữ liệu chiến dịch.</div>`}
      </div>
      <div style="padding: 14px; border: 1px solid var(--color-stone-border); border-radius: 10px; display: flex; flex-direction: column; justify-content: space-between;">
        <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 12px;">
          1B. Biểu đồ Lượt Tương tác &amp; Tỷ lệ CTR (%) giữa các Chiến dịch
        </div>
        <div style="display: flex; align-items: flex-end; justify-content: space-around; gap: 8px; padding-top: 10px;">
          ${colsHtml || `<div style="color:var(--color-warm-gray); font-size:12.5px;">Chưa có dữ liệu.</div>`}
        </div>
      </div>
    `;
    return;
  }

  if (currentChartMode === "daily") {
    const dayMap = new Map();
    for (const d of project.dailyMetrics || []) {
      const k = d.date;
      if (!dayMap.has(k)) {
        dayMap.set(k, { date: k, spend: 0, gmv: 0, messages: 0, engagement: 0, reach: 0 });
      }
      const item = dayMap.get(k);
      item.spend += Number(d.spend) || 0;
      item.gmv += Number(d.gmv) || 0;
      item.messages += Number(d.messages) || 0;
      item.engagement += Number(d.engagement) || 0;
      item.reach += Number(d.reach) || 0;
    }
    const days = Array.from(dayMap.values());

    if (days.length === 0) {
      container.innerHTML = `
        <div style="grid-column: 1 / -1; padding: 24px; text-align: center; background: var(--color-stone-canvas); border-radius: 10px; color: var(--color-warm-gray); font-size: 13px;">
          Trong kỳ <strong>${escapeHtml(project.dateRange)}</strong> không có ngày nào phát sinh chi tiêu. Hãy chọn mốc <strong>Toàn thời gian</strong> và nhấn <strong>Cập nhật</strong> để xem biểu đồ diễn biến theo từng ngày.
        </div>
      `;
      return;
    }

    const maxSpend = Math.max(...days.map((d) => d.spend), 1);
    const maxReach = Math.max(...days.map((d) => d.reach || d.engagement || 1), 1);

    const spendCols = days
      .slice(-14)
      .map((d) => {
        const h = Math.max(10, Math.round((d.spend / maxSpend) * 100));
        return `
        <div style="display: flex; flex-direction: column; align-items: center; gap: 4px; flex: 1;">
          <div style="font-size: 10px; font-weight: 600; color: var(--color-ink-black);">${fmtVN(Math.round(d.spend / 1000))}k</div>
          <div style="width: 100%; max-width: 34px; height: 120px; background: var(--color-stone-canvas); border: 1px solid var(--color-stone-border); border-radius: 6px; display: flex; align-items: flex-end; padding: 2px;">
            <div style="width: 100%; height: ${h}%; background: var(--color-soot); border-radius: 4px;" title="Ngày ${d.date}: Chi phí ${fmtVN(d.spend)}đ"></div>
          </div>
          <div style="font-size: 10px; font-weight: 500; color: var(--color-ink-black);">${escapeHtml(d.date)}</div>
        </div>
      `;
      })
      .join("");

    const reachCols = days
      .slice(-14)
      .map((d) => {
        const val = d.reach || d.engagement || 0;
        const h = Math.max(10, Math.round((val / maxReach) * 100));
        return `
        <div style="display: flex; flex-direction: column; align-items: center; gap: 4px; flex: 1;">
          <div style="font-size: 10px; font-weight: 600; color: var(--color-positive-green);">${fmtVN(val)}</div>
          <div style="width: 100%; max-width: 34px; height: 120px; background: var(--color-stone-canvas); border: 1px solid var(--color-stone-border); border-radius: 6px; display: flex; align-items: flex-end; padding: 2px;">
            <div style="width: 100%; height: ${h}%; background: var(--color-positive-green); border-radius: 4px;" title="Ngày ${d.date}: Tiếp cận ${fmtVN(d.reach)} · Tương tác ${fmtVN(d.engagement)}"></div>
          </div>
          <div style="font-size: 10px; font-weight: 500; color: var(--color-ink-black);">${escapeHtml(d.date)}</div>
        </div>
      `;
      })
      .join("");

    container.innerHTML = `
      <div style="padding: 14px; border: 1px solid var(--color-stone-border); border-radius: 10px;">
        <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 12px;">
          2A. Biểu đồ Chi phí Quảng cáo theo từng Ngày (${escapeHtml(project.dateRange)})
        </div>
        <div style="display: flex; align-items: flex-end; justify-content: space-around; gap: 4px; overflow-x: auto;">${spendCols}</div>
      </div>
      <div style="padding: 14px; border: 1px solid var(--color-stone-border); border-radius: 10px;">
        <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 12px;">
          2B. Biểu đồ Lượt Tiếp cận (Reach) &amp; Tương tác theo từng Ngày (${escapeHtml(project.dateRange)})
        </div>
        <div style="display: flex; align-items: flex-end; justify-content: space-around; gap: 4px; overflow-x: auto;">${reachCols}</div>
      </div>
    `;
    return;
  }

  // Mode 3: Current Period vs Comparison Period
  const prev = project.prevMetrics || { spend: 0, gmv: 0, messages: 0, reach: 0, engagement: 0 };
  const cmpRangeLabel = `${formatIsoToVNDate(project.compareStartDate || "")} – ${formatIsoToVNDate(project.compareEndDate || "")}`;

  const buildCompareRow = (label, currVal, prevVal, unit = "") => {
    const maxV = Math.max(currVal, prevVal, 1);
    const currPct = Math.max(4, Math.round((currVal / maxV) * 100));
    const prevPct = Math.max(4, Math.round((prevVal / maxV) * 100));
    return `
      <div style="margin-bottom: 12px;">
        <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px;">
          <strong style="color: var(--color-ink-black);">${label}</strong>
          <span>Kỳ này: <strong>${fmtVN(currVal)}${unit}</strong> vs Kỳ SS: ${fmtVN(prevVal)}${unit} ${buildDeltaBadge(currVal, prevVal)}</span>
        </div>
        <div style="display: flex; flex-direction: column; gap: 4px;">
          <div style="width: ${currPct}%; height: 10px; background: var(--color-cyan-signal); border-radius: 999px;" title="Kỳ này: ${fmtVN(currVal)}${unit}"></div>
          <div style="width: ${prevPct}%; height: 10px; background: var(--color-stone-muted); border-radius: 999px;" title="Kỳ so sánh: ${fmtVN(prevVal)}${unit}"></div>
        </div>
      </div>
    `;
  };

  container.innerHTML = `
    <div style="padding: 14px; border: 1px solid var(--color-stone-border); border-radius: 10px;">
      <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 12px;">
        Đối chiếu Hiệu suất Tài chính: Kỳ này (${escapeHtml(project.dateRange)}) vs Kỳ so sánh (${escapeHtml(cmpRangeLabel)})
      </div>
      ${buildCompareRow("Chi phí đã chạy", totals.spend, prev.spend, "đ")}
      ${buildCompareRow("Doanh thu (GMV)", totals.gmv, prev.gmv, "đ")}
    </div>
    <div style="padding: 14px; border: 1px solid var(--color-stone-border); border-radius: 10px;">
      <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 12px;">
        Đối chiếu Chuyển đổi &amp; Tương tác: Kỳ này (Xanh Cyan) vs Kỳ so sánh (Xám)
      </div>
      ${buildCompareRow("Tin nhắn (Kết quả)", totals.messages, prev.messages, "")}
      ${buildCompareRow("Lượt tương tác bài viết", totals.engagement, prev.engagement, "")}
      ${buildCompareRow("Tiếp cận (Reach)", totals.reach, prev.reach, "")}
    </div>
  `;
}

function toggleAdGroupStatus(agId) {
  const project = getCurrentProject();
  if (!project) return;
  const ag = (project.adGroups || []).find((g) => g.id === agId);
  if (!ag) return;

  if (ag.status === "active") {
    ag.status = "paused";
    ag.delivery = "Đang tắt";
  } else {
    ag.status = "active";
    ag.delivery = "Đang hoạt động";
  }
  persistState();
  renderAll();
  showToast(`Đã chuyển trạng thái nhóm sang: ${ag.delivery}`);
}

function toggleAdGroupInclude(agId, checked) {
  const project = getCurrentProject();
  if (!project) return;
  const ag = (project.adGroups || []).find((g) => g.id === agId);
  if (!ag) return;
  ag.includeInReport = checked;
  persistState();
  renderAll();
}

function deleteAdGroupRow(agId) {
  const project = getCurrentProject();
  if (!project) return;
  project.adGroups = (project.adGroups || []).filter((g) => g.id !== agId);
  persistState();
  renderAll();
  showToast("Đã xóa dòng nhóm quảng cáo.");
}

function updateAdGroupField(agId, field, rawVal) {
  const project = getCurrentProject();
  if (!project) return;
  const ag = (project.adGroups || []).find((g) => g.id === agId);
  if (!ag) return;
  ag[field] = Math.max(0, Number(rawVal) || 0);
  if (ag.impressions > 0 && ag.spend > 0) {
    ag.cpm = Math.round((ag.spend / ag.impressions) * 1000);
  }
  persistState();
  renderAll();
}

function updateAdGroupTextField(agId, field, rawVal) {
  const project = getCurrentProject();
  if (!project) return;
  const ag = (project.adGroups || []).find((g) => g.id === agId);
  if (!ag) return;
  ag[field] = String(rawVal || "").trim();
  persistState();
  renderAll();
}

/* ==========================================================================
   VIEW 2: MULTI-ACCOUNT ADS MANAGER (INDEPENDENT POOL) & PROJECT LINKING
   ========================================================================== */

function renderAccountsAndProjectsView() {
  const container = document.getElementById("accounts-cards-container");
  if (container) {
    if (appState.accounts.length === 0) {
      container.innerHTML = `
        <div class="flat-card" style="grid-column: 1 / -1; text-align: center; padding: 32px;">
          <div style="font-size: 14px; font-weight: 500; color: var(--color-ink-black); margin-bottom: 6px;">
            Kho Tài khoản Ads đang trống (0 tài khoản)
          </div>
          <p style="font-size: 12.5px; color: var(--color-warm-gray); margin-bottom: 14px;">
            Hãy thêm tài khoản Ads bằng đoạn Cookie (<code>c_user=...; xs=...</code>) hoặc Access Token vào kho quản lý. Bạn không cần tạo dự án trước khi thêm tài khoản.
          </p>
          <button type="button" class="btn-outline-cyan" onclick="openAddAccountModal()">
            + Thêm Tài khoản Ads đầu tiên
          </button>
        </div>
      `;
    } else {
      container.innerHTML = appState.accounts
        .map((acc) => {
          const linkedProjects = appState.projects.filter((p) => p.accountId === acc.id);
          const isHealthy = acc.status === "active";
          const isExpired = acc.status === "expired" || acc.status === "warning";
          const authBadge =
            acc.authMethod === "cookie"
              ? `<span class="status-tag">Session Cookie (c_user/xs)</span>`
              : `<span class="status-tag">OAuth / Access Token</span>`;
          const statusPillHtml = isHealthy
            ? `<span class="delta-pill positive">● Tài khoản Live</span>`
            : `<span class="delta-pill negative">⚠ Cookie / Token hết hạn (Cần cập nhật)</span>`;

          return `
          <div class="flat-card ${isExpired ? "radar-card-negative" : ""}">
            <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px;">
              <div>
                <div class="caption-text">${escapeHtml(acc.platform)} · ID: ${escapeHtml(acc.id)}</div>
                <h3 class="subheading" style="margin-top: 2px;">${escapeHtml(acc.name)}</h3>
              </div>
              ${statusPillHtml}
            </div>

            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px;">
              ${authBadge}
              <span class="status-tag">BM: ${escapeHtml(acc.bmName || "Tài khoản Cá nhân / BM")}</span>
              <span class="status-tag">Điểm cơ hội: ${acc.opportunityScore ?? 100}/100</span>
              <span style="font-size: 12px; color: var(--color-warm-gray); font-family: ui-monospace, monospace; background: var(--color-stone-canvas); padding: 2px 8px; border-radius: 4px; border: 1px solid var(--color-stone-border);">
                ${escapeHtml(acc.cookiePreview || "Đã xác thực phiên")}
              </span>
            </div>

            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; padding: 12px 0; border-top: 1px solid var(--color-stone-border); border-bottom: 1px solid var(--color-stone-border); margin-bottom: 14px;">
              <div>
                <div style="font-size: 11px; color: var(--color-ash-gray);">QUYỀN &amp; TIỀN TỆ</div>
                <div style="font-size: 13px; font-weight: 500; color: var(--color-ink-black); margin-top: 3px;">
                  ${escapeHtml(acc.role || "Quản trị viên")} · ${escapeHtml(acc.currency || "VND")}
                </div>
              </div>
              <div>
                <div style="font-size: 11px; color: var(--color-ash-gray);">NGƯỠNG NGÂN SÁCH / NGÀY</div>
                <div style="font-size: 16px; font-weight: 500; color: var(--color-ink-black); margin-top: 2px;">
                  ${fmtVN(acc.dailyLimit)}đ
                </div>
              </div>
              <div>
                <div style="font-size: 11px; color: var(--color-ash-gray);">CẬP NHẬT LẦN CUỐI</div>
                <div style="font-size: 13px; font-weight: 500; color: var(--color-ink-black); margin-top: 4px;">
                  ${escapeHtml(acc.lastChecked || "Vừa thêm")}
                </div>
              </div>
            </div>

            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
              <div style="font-size: 12.5px; color: var(--color-ink-black);">
                Dự án đang nối (${linkedProjects.length}):
                ${
                  linkedProjects.length > 0
                    ? linkedProjects
                        .map((p) => `<strong style="font-weight: 500;">${escapeHtml(p.name)}</strong>`)
                        .join(", ")
                    : `<span style="color: var(--color-ash-gray);">Độc lập (Chưa nối dự án)</span>`
                }
              </div>
              <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                <button type="button" class="btn-outline-cyan btn-sm" onclick="openRenewCookieModal('${escapeHtml(acc.id)}')">
                  ↻ Cập nhật Cookie / Token
                </button>
                <button type="button" class="btn-ghost btn-sm" onclick="openAddProjectWithAccount('${escapeHtml(acc.id)}')">
                  + Tạo dự án
                </button>
                <button type="button" class="btn-ghost btn-sm" onclick="verifyAccountSession('${escapeHtml(acc.id)}')">
                  Check Cookie
                </button>
                <button type="button" class="btn-ghost btn-sm" onclick="removeAccount('${escapeHtml(acc.id)}')">
                  Xóa
                </button>
              </div>
            </div>
          </div>
        `;
        })
        .join("");
    }
  }

  // Render Project <-> Ads Account mapping table
  const mappingBody = document.getElementById("projects-mapping-tbody");
  if (mappingBody) {
    if (appState.projects.length === 0) {
      mappingBody.innerHTML = `
        <tr>
          <td colspan="8" class="text-center" style="padding: 28px; color: var(--color-warm-gray);">
            Chưa có dự án nào. Sau khi có Tài khoản Ads trong kho, hãy nhấn <strong>+ Tạo dự án mới</strong> để khởi tạo dự án và nối với tài khoản Ads.
          </td>
        </tr>
      `;
    } else {
      mappingBody.innerHTML = appState.projects
        .map((p) => {
          const totals = computeProjectTotals(p);
          const acc = getAccountById(p.accountId);
          const optionsHtml = appState.accounts
            .map(
              (a) =>
                `<option value="${escapeHtml(a.id)}" ${a.id === p.accountId ? "selected" : ""}>${escapeHtml(a.name)} (${escapeHtml(a.id)})</option>`
            )
            .join("");

          return `
          <tr>
            <td style="font-weight: 600;">${escapeHtml(p.name)}</td>
            <td>${escapeHtml(p.reportTitle)}</td>
            <td>${escapeHtml(p.dateRange)}</td>
            <td>
              <select class="seline-select" style="min-width: 220px;" onchange="changeProjectAccount('${escapeHtml(p.id)}', this.value)">
                ${optionsHtml}
              </select>
            </td>
            <td>
              <span class="status-tag active">
                ${acc ? (acc.authMethod === "cookie" ? "Cookie Session" : "OAuth Login") : "Chưa nối"}
              </span>
            </td>
            <td class="text-right" style="font-weight: 500;">${fmtVN(totals.gmv)}đ</td>
            <td class="text-right" style="font-weight: 500;">${fmtVN(totals.spend)}đ</td>
            <td class="text-right">
              <div style="display: inline-flex; gap: 6px;">
                <button type="button" class="btn-outline-cyan btn-sm" onclick="onSelectProject('${escapeHtml(p.id)}'); switchTab('report');">
                  Xem &amp; Xuất PDF →
                </button>
                <button type="button" class="btn-ghost btn-sm" onclick="deleteProject('${escapeHtml(p.id)}')">
                  Xóa
                </button>
              </div>
            </td>
          </tr>
        `;
        })
        .join("");
    }
  }
}

async function verifyAccountSession(accId) {
  const acc = getAccountById(accId);
  if (!acc) return;
  try {
    const res = await fetch("/api/test-connection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: acc.id,
        authMethod: acc.authMethod,
        credential: acc.rawCredential || acc.cookiePreview,
        accessToken: acc.accessToken || ""
      })
    });
    const data = await res.json();
    if (data.ok) {
      acc.status = "active";
      acc.health = "healthy";
    } else {
      acc.status = "expired";
      acc.health = "cookie_expired";
    }
    acc.lastChecked = data.verifiedAt || "Vừa xong";
    persistState();
    renderAll();
    showToast(data.message || `Đã kiểm tra phiên tài khoản ${acc.name}.`);
  } catch (e) {
    renderAll();
    showToast(`Không thể kiểm tra kết nối tài khoản ${acc.name}.`);
  }
}

function openRenewCookieModal(accId) {
  const acc = getAccountById(accId);
  if (!acc) return;
  document.getElementById("renew-acc-id-hidden").value = acc.id;
  const titleEl = document.getElementById("renew-modal-account-title");
  if (titleEl) {
    titleEl.textContent = `Gia hạn Cookie / Token: ${acc.name} (${acc.id})`;
  }
  document.getElementById("renew-cookie-input").value = acc.rawCredential || "";
  document.getElementById("renew-token-input").value = acc.accessToken || "";
  openDialog("modal-renew-cookie");
}

function handleSaveRenewedCookie(e) {
  e.preventDefault();
  const accId = document.getElementById("renew-acc-id-hidden").value;
  const acc = getAccountById(accId);
  if (!acc) return;

  const newCookie = document.getElementById("renew-cookie-input").value.trim();
  const newToken = document.getElementById("renew-token-input").value.trim();

  if (!newCookie && !newToken) {
    showToast("Vui lòng dán Chuỗi Cookie mới hoặc Access Token mới!");
    return;
  }

  const cUser = extractCUserFromCookie(newCookie);
  if (newCookie) {
    acc.rawCredential = newCookie;
    acc.authMethod = "cookie";
    acc.cookiePreview = cUser ? `c_user=${cUser}; xs=***` : newCookie.slice(0, 36) + "...";
    if (cUser) acc.viaUid = cUser;
  }
  if (newToken) {
    acc.accessToken = newToken;
    if (!newCookie) {
      acc.authMethod = "oauth";
      acc.cookiePreview = newToken.slice(0, 24) + "...";
    }
  }

  const nowStr = new Date().toISOString().slice(0, 19).replace("T", " ");
  acc.status = "active";
  acc.health = "healthy";
  acc.lastChecked = nowStr;

  appState.syncLogs.unshift({
    time: nowStr,
    type: "manual",
    message: `[Đã gia hạn Cookie/Token] Tài khoản [${acc.name} (${acc.id})] đã được cập nhật khóa xác thực mới trong SQLite Database.`
  });

  closeDialog("modal-renew-cookie");
  persistState();
  renderAll();
  showToast(`Đã cập nhật Cookie / Token mới cho tài khoản "${acc.name}"! Dự án & dữ liệu cũ được giữ nguyên.`);
}

function removeAccount(accId) {
  const linkedProj = appState.projects.find((p) => p.accountId === accId);
  if (linkedProj) {
    showToast(`Tài khoản đang nối với dự án "${linkedProj.name}". Hãy đổi tài khoản của dự án hoặc xóa dự án trước.`);
    return;
  }
  appState.accounts = appState.accounts.filter((a) => a.id !== accId);
  persistState();
  renderAll();
  showToast("Đã xóa tài khoản Ads khỏi kho quản lý.");
}

function deleteProject(projId) {
  appState.projects = appState.projects.filter((p) => p.id !== projId);
  currentProjectId = appState.projects.length > 0 ? appState.projects[0].id : "";
  persistState();
  loadProjectIntoEditor();
  renderAll();
  showToast("Đã xóa dự án.");
}

function changeProjectAccount(projectId, newAccountId) {
  const proj = appState.projects.find((p) => p.id === projectId);
  if (!proj) return;
  proj.accountId = newAccountId;
  persistState();
  loadProjectIntoEditor();
  renderAll();
  const acc = getAccountById(newAccountId);
  showToast(`Đã nối dự án ${proj.name} với tài khoản ${acc ? acc.name : newAccountId}`);
}

/* ==========================================================================
   VIEW 3: REPORT PREVIEW, ADMIN EVALUATION EDITOR & PDF EXPORT
   ========================================================================== */

function loadProjectIntoEditor() {
  const project = getCurrentProject();
  const titleInput = document.getElementById("edit-report-title");
  const datesInput = document.getElementById("edit-report-dates");
  const accSelect = document.getElementById("edit-linked-account");
  const vatInput = document.getElementById("edit-vat-note");
  const kqInput = document.getElementById("edit-eval-ketqua");
  const dgInput = document.getElementById("edit-eval-danhgia");
  const tuInput = document.getElementById("edit-eval-toiuu");

  if (!project) {
    if (titleInput) titleInput.value = "";
    if (datesInput) datesInput.value = "";
    if (vatInput) vatInput.value = "Chi phí quảng cáo chưa gồm VAT 10%.";
    if (kqInput) kqInput.value = "";
    if (dgInput) dgInput.value = "";
    if (tuInput) tuInput.value = "";
    return;
  }

  if (titleInput) titleInput.value = project.reportTitle || "";
  if (datesInput) datesInput.value = project.dateRange || "";
  if (accSelect) accSelect.value = project.accountId || "";
  if (vatInput) vatInput.value = project.vatNote || "Chi phí quảng cáo chưa gồm VAT 10%.";
  if (kqInput) kqInput.value = project.evaluation?.ketQua || "";
  if (dgInput) dgInput.value = project.evaluation?.danhGia || "";
  if (tuInput) tuInput.value = project.evaluation?.toiUu || "";
}

function liveUpdatePreviewFromEditor() {
  const project = getCurrentProject();
  if (!project) return;

  project.reportTitle = document.getElementById("edit-report-title")?.value || project.reportTitle;
  project.dateRange = document.getElementById("edit-report-dates")?.value || project.dateRange;
  project.accountId = document.getElementById("edit-linked-account")?.value || project.accountId;
  project.vatNote = document.getElementById("edit-vat-note")?.value || project.vatNote;

  project.evaluation = {
    ketQua: document.getElementById("edit-eval-ketqua")?.value || "",
    danhGia: document.getElementById("edit-eval-danhgia")?.value || "",
    toiUu: document.getElementById("edit-eval-toiuu")?.value || ""
  };
  project.DraftStatus = "Đang sửa nháp";

  const pill = document.getElementById("draft-status-pill");
  if (pill) pill.textContent = "Đang sửa nháp";

  const labelEl = document.getElementById("active-date-range-label");
  if (labelEl) labelEl.textContent = project.dateRange;

  renderReportPreview();
}

function saveDraftOnly() {
  const project = getCurrentProject();
  if (!project) {
    showToast("Vui lòng tạo dự án trước khi lưu bản nháp!");
    return;
  }
  liveUpdatePreviewFromEditor();
  project.DraftStatus = "Đã cập nhật bản nháp";
  project.lastUpdated = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });

  const pill = document.getElementById("draft-status-pill");
  if (pill) pill.textContent = "Đã lưu bản nháp";

  persistState();
  renderAll();
  showToast("Đã lưu & cập nhật lại bản nháp báo cáo!");
}

function autoGenerateEvaluation() {
  const project = getCurrentProject();
  if (!project) {
    showToast("Chưa có dự án để tổng hợp nhận xét!");
    return;
  }
  const totals = computeProjectTotals(project);
  const sortedByMessages = [...totals.groups].sort((a, b) => (b.messages || 0) - (a.messages || 0));
  const bestGroup = sortedByMessages[0];

  project.evaluation = {
    ketQua: `${fmtVN(totals.messages)} tin nhắn, chi phí trung bình ${fmtVN(totals.cpr)}đ/tin nhắn${totals.gmv > 0 ? ` (GMV đạt ${fmtVN(totals.gmv)}đ, CPC TB ${fmtVN(totals.avgCpc)}đ)` : ""}.`,
    danhGia: bestGroup
      ? `Nhóm “${bestGroup.name}” mang lại ${fmtVN(bestGroup.messages)} tin nhắn, cao nhất trong kỳ.`
      : "Chưa có dữ liệu nhóm quảng cáo.",
    toiUu: `Tắt các bài quảng cáo chi phí cao không ra tin nhắn, tập trung ngân sách vào nhóm quảng cáo hiệu quả tốt nhất.`
  };

  loadProjectIntoEditor();
  renderReportPreview();
  persistState();
  showToast("Đã tự động tổng hợp nhận xét từ bảng số liệu!");
}

function renderReportPreview() {
  const project = getCurrentProject();
  const sheet = document.getElementById("pdf-printable-area");
  const accIndicator = document.getElementById("preview-account-indicator");

  if (!project) {
    if (accIndicator) accIndicator.textContent = "Chưa có dự án";
    if (sheet) {
      sheet.innerHTML = `
        <div style="text-align: center; padding: 64px 20px; font-family: var(--font-inter); color: var(--color-warm-gray);">
          <h3 style="color: var(--color-ink-black); font-weight: 500; margin-bottom: 8px;">Chưa có dự án để hiển thị bản xem trước PDF</h3>
          <p style="font-size: 13px; margin-bottom: 16px;">Hãy thêm Tài khoản Ads và bấm <strong>+ Tạo dự án mới</strong> để khởi tạo báo cáo theo mẫu Master Panda.</p>
          <button type="button" class="btn-outline-cyan" onclick="openAddProjectModal()">+ Tạo dự án mới</button>
        </div>
      `;
    }
    return;
  }

  const totals = computeProjectTotals(project);
  const linkedAcc = getAccountById(project.accountId);

  if (accIndicator) {
    accIndicator.textContent = linkedAcc
      ? `Tài khoản Ads: ${linkedAcc.name} (${linkedAcc.id})`
      : "Chưa nối tài khoản";
  }

  const showExtendedCols = document.getElementById("toggle-pdf-extended-cols")?.checked === true;
  const showPage2 = document.getElementById("toggle-page2-meta")?.checked !== false;
  const showPage3 = document.getElementById("toggle-page3-daily")?.checked !== false;

  const page1RowsHtml =
    totals.groups.length === 0
      ? `<tr><td colspan="${showExtendedCols ? 10 : 7}" style="text-align:center; padding: 16px; color:#666;">Chưa có nhóm quảng cáo nào. Nhấn "+ Thêm nhóm quảng cáo" để bổ sung số liệu.</td></tr>`
      : totals.groups
          .map((g) => {
            const cprText = g.messages > 0 ? fmtVN(Math.round(g.spend / g.messages)) : "—";
            return `
            <tr>
              ${showExtendedCols ? `<td style="text-align: left; font-size: 11.5px;">${escapeHtml(g.campaignName || "—")}</td>` : ""}
              <td>${escapeHtml(g.name)}</td>
              <td>${fmtVN(g.messages)}</td>
              <td>${fmtVN(g.engagement)}</td>
              <td>${fmtVN(g.impressions)}</td>
              <td>${fmtVN(g.reach)}</td>
              ${showExtendedCols ? `<td>${g.cpc ? fmtVN(g.cpc) : "—"}</td>` : ""}
              ${showExtendedCols ? `<td>${g.gmv ? fmtVN(g.gmv) : "—"}</td>` : ""}
              <td>${fmtVN(g.spend)}</td>
              <td>${cprText}</td>
            </tr>
          `;
          })
          .join("");

  const page2RowsHtml = (project.adGroups || [])
    .map((g) => {
      const cprText = g.messages > 0 ? `${fmtVN(Math.round(g.spend / g.messages))} ₫` : "—";
      const isLive = g.status === "active";
      return `
      <tr>
        <td style="text-align: center;">
          <span style="display:inline-block; width: 22px; height: 12px; border-radius: 10px; background: ${isLive ? "#1877f2" : "#ccd0d5"}; position: relative;"></span>
        </td>
        <td style="font-weight: 500; color: #1c1e21;">${escapeHtml(g.campaignName || "—")}</td>
        <td class="meta-ad-link">${escapeHtml(g.name)}</td>
        <td>● ${escapeHtml(g.delivery)}</td>
        <td><strong>${g.messages > 0 ? fmtVN(g.messages) : "—"}</strong><div style="font-size:9px;color:#65676b;">Lượt bắt đầu cuộc trò...</div></td>
        <td><strong>${cprText}</strong><div style="font-size:9px;color:#65676b;">Trên mỗi lượt bắt đầu...</div></td>
        <td>${g.reach > 0 ? fmtVN(g.reach) : "—"}</td>
        <td>${g.impressions > 0 ? fmtVN(g.impressions) : "—"}</td>
        <td>${g.engagement > 0 ? fmtVN(g.engagement) : "—"}</td>
        <td>${g.gmv > 0 ? `${fmtVN(g.gmv)} ₫` : "—"}</td>
        <td>${g.spend > 0 ? `${fmtVN(g.spend)} ₫` : "0 ₫"}</td>
        <td>${g.cpm > 0 ? `${fmtVN(g.cpm)} ₫` : "—"}</td>
        <td>${g.ctr > 0 ? `${String(g.ctr).replace(".", ",")}%` : "—"}</td>
        <td>${g.cpc > 0 ? `${fmtVN(g.cpc)} ₫` : "—"}</td>
      </tr>
    `;
    })
    .join("");

  const page3RowsHtml =
    (project.dailyMetrics || []).length === 0
      ? `<tr><td colspan="${showExtendedCols ? 11 : 8}" style="text-align:center; padding: 16px; color:#666;">Chưa có số liệu hàng ngày. Nhấn "+ Thêm dòng số liệu ngày" để bổ sung.</td></tr>`
      : (project.dailyMetrics || [])
          .map((d) => {
            const cprText = d.messages > 0 ? fmtVN(Math.round(d.spend / d.messages)) : "—";
            return `
            <tr>
              <td>${escapeHtml(d.date)}</td>
              ${showExtendedCols ? `<td style="text-align: left; font-size: 11.5px;">${escapeHtml(d.campaignName || "—")}</td>` : ""}
              <td style="text-align: left;">${escapeHtml(d.name)}</td>
              <td>${fmtVN(d.messages)}</td>
              <td>${fmtVN(d.engagement)}</td>
              <td>${fmtVN(d.impressions)}</td>
              <td>${fmtVN(d.reach)}</td>
              ${showExtendedCols ? `<td>${d.cpc ? fmtVN(d.cpc) : "—"}</td>` : ""}
              ${showExtendedCols ? `<td>${d.gmv ? fmtVN(d.gmv) : "—"}</td>` : ""}
              <td>${cprText}</td>
              <td>${fmtVN(d.spend)}</td>
            </tr>
          `;
          })
          .join("");

  if (!sheet) return;

  sheet.innerHTML = `
    <!-- ==================== TRANG 1: BÁO CÁO TỔNG QUAN & NHẬN XÉT ==================== -->
    <div class="pdf-page-1">
      <h1 class="pdf-main-title">${escapeHtml(project.reportTitle)}</h1>
      <div class="pdf-date-subtitle">${escapeHtml(project.dateRange)}</div>

      <div class="pdf-summary-boxes">
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">CHI PHÍ ĐÃ<br/>CHẠY</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.spend)}đ</div>
        </div>
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">TIN NHẮN</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.messages)}</div>
        </div>
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">TƯƠNG TÁC BÀI<br/>VIẾT</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.engagement)}</div>
        </div>
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">TIẾP CẬN</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.reach)}</div>
        </div>
        <div class="pdf-summary-box">
          <div class="pdf-summary-box-title">HIỂN THỊ</div>
          <div class="pdf-summary-box-value">${fmtVN(totals.impressions)}</div>
        </div>
      </div>

      <div class="pdf-vat-note">${escapeHtml(project.vatNote)}</div>

      <h2 class="pdf-section-title">Kết quả từng nhóm quảng cáo</h2>
      <table class="pdf-table">
        <thead>
          <tr>
            ${showExtendedCols ? `<th style="text-align: left;">Tên chiến dịch</th>` : ""}
            <th style="width: ${showExtendedCols ? "28%" : "40%"};">Nhóm quảng cáo</th>
            <th>Tin<br/>nhắn</th>
            <th>Tương<br/>tác</th>
            <th>Hiển thị</th>
            <th>Tiếp cận</th>
            ${showExtendedCols ? `<th>CPC</th>` : ""}
            ${showExtendedCols ? `<th>GMV</th>` : ""}
            <th>Chi phí</th>
            <th>CP/KQ</th>
          </tr>
        </thead>
        <tbody>
          ${page1RowsHtml}
        </tbody>
      </table>

      <h2 class="pdf-section-title">Tổng quan &amp; nhận xét</h2>
      <div class="pdf-eval-box">
        <div><strong>KẾT QUẢ:</strong> ${escapeHtml(project.evaluation?.ketQua || "Chưa nhập")}</div>
        <div><strong>ĐÁNH GIÁ:</strong> ${escapeHtml(project.evaluation?.danhGia || "Chưa nhập")}</div>
        <div><strong>THỰC HIỆN TỐI ƯU:</strong> ${escapeHtml(project.evaluation?.toiUu || "Chưa nhập")}</div>
      </div>
    </div>

    ${
      showPage2
        ? `
    <!-- ==================== TRANG 2: ẢNH DỮ LIỆU TỪ META ADS MANAGER ==================== -->
    <div class="pdf-page-divider no-print"><span>Ngắt trang PDF · Trang 2</span></div>
    <div class="pdf-page-break">
      <h2 class="pdf-section-title" style="font-size: 20px; margin-bottom: 14px;">Ảnh dữ liệu từ Meta Ads Manager</h2>
      <div class="meta-manager-frame">
        <div class="meta-manager-toolbar">
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <span class="meta-tab-badge">Chiến dịch</span>
            <span class="meta-tab-badge" style="background:#e7f3ff; color:#1877f2;">Nhóm quảng cáo (${(project.adGroups || []).length})</span>
            <span class="meta-tab-badge">Quảng cáo</span>
          </div>
          <div style="font-weight: 600; color: #1c1e21;">📅 ${escapeHtml(project.dateRange)}</div>
        </div>
        <div class="meta-manager-toolbar" style="background: #ffffff;">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span class="meta-create-btn">+ Tạo</span>
            <span style="padding: 3px 8px; border: 1px solid #ccd0d5; border-radius: 4px;">Nhân bản</span>
            <span style="padding: 3px 8px; border: 1px solid #ccd0d5; border-radius: 4px;">Chỉnh sửa</span>
          </div>
          <div style="font-size: 10.5px; color: #65676b;">
            Tài khoản Ads: <strong>${escapeHtml(linkedAcc ? `${linkedAcc.name} (${linkedAcc.id})` : project.accountId)}</strong>
          </div>
        </div>
        <table class="meta-table">
          <thead>
            <tr>
              <th>Tắt...</th>
              <th>Tên chiến dịch</th>
              <th>Nhóm quảng cáo</th>
              <th>Phân phối</th>
              <th>Kết quả</th>
              <th>CP/KQ</th>
              <th>Tiếp cận</th>
              <th>Hiển thị</th>
              <th>Tương tác</th>
              <th>GMV (Doanh thu)</th>
              <th>Số tiền đã chi tiêu</th>
              <th>CPM</th>
              <th>CTR</th>
              <th>CPC</th>
            </tr>
          </thead>
          <tbody>
            ${page2RowsHtml}
            <tr style="background: #f5f6f7; font-weight: 700;">
              <td></td>
              <td>Tổng cộng</td>
              <td>Kết quả từ ${(project.adGroups || []).length} nhóm quảng cáo</td>
              <td></td>
              <td>${fmtVN(totals.messages)}</td>
              <td>${fmtVN(totals.cpr)} ₫</td>
              <td>${fmtVN(totals.reach)}</td>
              <td>${fmtVN(totals.impressions)}</td>
              <td>${fmtVN(totals.engagement)}</td>
              <td>${fmtVN(totals.gmv)} ₫</td>
              <td>${fmtVN(totals.spend)} ₫</td>
              <td>${fmtVN(totals.avgCpm)} ₫</td>
              <td>${String(totals.avgCtr).replace(".", ",")}%</td>
              <td>${fmtVN(totals.avgCpc)} ₫</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    `
        : ""
    }

    ${
      showPage3
        ? `
    <!-- ==================== TRANG 3: SỐ LIỆU HÀNG NGÀY ==================== -->
    <div class="pdf-page-divider no-print"><span>Ngắt trang PDF · Trang 3</span></div>
    <div class="pdf-page-break">
      <h2 class="pdf-main-title" style="font-size: 24px;">SỐ LIỆU HÀNG NGÀY</h2>
      <div class="pdf-date-subtitle">${escapeHtml(project.dateRange)}</div>
      <table class="pdf-table">
        <thead>
          <tr>
            <th style="width: 58px; text-align: center;">Ngày</th>
            ${showExtendedCols ? `<th style="text-align: left;">Tên chiến dịch</th>` : ""}
            <th style="width: ${showExtendedCols ? "28%" : "38%"};">Nhóm quảng cáo</th>
            <th>Kết<br/>quả</th>
            <th>Tương<br/>tác</th>
            <th>Hiển thị</th>
            <th>Tiếp cận</th>
            ${showExtendedCols ? `<th>CPC</th>` : ""}
            ${showExtendedCols ? `<th>GMV</th>` : ""}
            <th>CP/KQ</th>
            <th>Chi phí</th>
          </tr>
        </thead>
        <tbody>
          ${page3RowsHtml}
        </tbody>
      </table>
    </div>
    `
        : ""
    }
  `;
}

/* ==========================================================================
   DIALOG MODALS & FORM HANDLERS
   - Add Account: completely independent (no project field)
   - Create Project: mandatory Ads Account selection
   ========================================================================== */

function openDialog(id) {
  const dlg = document.getElementById(id);
  if (dlg && typeof dlg.showModal === "function") {
    dlg.showModal();
  }
}

function closeDialog(id) {
  const dlg = document.getElementById(id);
  if (dlg && typeof dlg.close === "function") {
    dlg.close();
  }
}

function openLoginGuideModal() {
  openDialog("modal-login-guide");
}

function setAccountAuthMode(mode) {
  currentAuthMode = mode;
  document.getElementById("auth-tab-cookie")?.classList.toggle("active", mode === "cookie");
  document.getElementById("auth-tab-oauth")?.classList.toggle("active", mode === "oauth");
  const cookieSec = document.getElementById("auth-section-cookie");
  const oauthSec = document.getElementById("auth-section-oauth");
  if (cookieSec) cookieSec.style.display = mode === "cookie" ? "block" : "none";
  if (oauthSec) oauthSec.style.display = mode === "oauth" ? "block" : "none";
}

function openAddAccountModal() {
  document.getElementById("acc-id-input").value = "";
  document.getElementById("acc-name-input").value = "";
  document.getElementById("acc-cookie-input").value = "";
  document.getElementById("acc-token-input").value = "";
  document.getElementById("acc-email-input").value = "";
  openDialog("modal-add-account");
}

function simulateOAuthPopupLogin() {
  const statusEl = document.getElementById("oauth-login-status");
  if (statusEl) {
    statusEl.style.display = "block";
    statusEl.textContent = "✓ Đã mở cổng xác thực Meta Business OAuth! Hãy điền ID tài khoản act_... và lưu.";
  }
}

function handleSaveAccount(e) {
  e.preventDefault();
  const rawId = document.getElementById("acc-id-input").value.trim();
  const id = normalizeActId(rawId);
  const name = document.getElementById("acc-name-input").value.trim();
  const bmName = document.getElementById("acc-bm-input")?.value.trim() || "BM Chính / TK Cá nhân";
  const role = document.getElementById("acc-role-input")?.value || "Quản trị viên (Admin)";
  const opportunityScore = Number(document.getElementById("acc-score-input")?.value ?? 100);
  const cookieStr = document.getElementById("acc-cookie-input").value.trim();
  const tokenStr = document.getElementById("acc-token-input").value.trim();
  const emailStr = document.getElementById("acc-email-input").value.trim();
  const limit = Number(document.getElementById("acc-limit-input").value) || 5000000;

  if (currentAuthMode === "cookie" && !cookieStr) {
    showToast("Vui lòng dán chuỗi Cookie (c_user=...; xs=...) của tài khoản Ads!");
    return;
  }

  const cUser = extractCUserFromCookie(cookieStr);
  const preview =
    currentAuthMode === "cookie"
      ? (cUser ? `c_user=${cUser}; xs=***` : cookieStr.slice(0, 36) + "...")
      : (tokenStr ? tokenStr.slice(0, 24) + "..." : `OAuth: ${emailStr || "Meta Ads"}`);

  const nowStr = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });

  // Update if same account ID already exists, else add new
  const existingIdx = appState.accounts.findIndex((a) => a.id === id);
  const newAcc = {
    id,
    name,
    bmName,
    role,
    opportunityScore,
    viaUid: cUser || "",
    platform: "Meta Ads",
    authMethod: currentAuthMode,
    cookiePreview: preview,
    rawCredential: currentAuthMode === "cookie" ? cookieStr : tokenStr,
    accessToken: tokenStr,
    currency: "VND",
    timezone: "Asia/Ho_Chi_Minh (GMT+7)",
    status: "active",
    health: "healthy",
    dailyLimit: limit,
    currentSpend24h: 0,
    prevSpend24h: 0,
    lastChecked: `Hôm nay ${nowStr}`
  };

  if (existingIdx >= 0) {
    appState.accounts[existingIdx] = newAcc;
  } else {
    appState.accounts.unshift(newAcc);
  }

  closeDialog("modal-add-account");
  persistState();
  renderAll();
  showToast(`Đã lưu tài khoản Ads "${name}" (${id}) vào kho quản lý!`);
}

// Open Create Project modal (strictly requires at least 1 Ads account in the pool)
function openAddProjectModal(preselectedAccountId = "") {
  const warningBox = document.getElementById("no-account-warning-box");
  const formEl = document.getElementById("form-add-project");
  const accSel = document.getElementById("new-proj-account");

  if (!appState.accounts || appState.accounts.length === 0) {
    if (warningBox) warningBox.style.display = "block";
    if (formEl) formEl.style.display = "none";
  } else {
    if (warningBox) warningBox.style.display = "none";
    if (formEl) formEl.style.display = "block";
    if (accSel) {
      accSel.innerHTML = appState.accounts
        .map(
          (a) =>
            `<option value="${escapeHtml(a.id)}" ${preselectedAccountId && a.id === preselectedAccountId ? "selected" : ""}>${escapeHtml(a.name)} — ${escapeHtml(a.id)} [${a.authMethod.toUpperCase()}]</option>`
        )
        .join("");
    }
  }
  openDialog("modal-add-project");
}

function openAddProjectWithAccount(accId) {
  openAddProjectModal(accId);
}

function handleAddProject(e) {
  e.preventDefault();
  if (!appState.accounts || appState.accounts.length === 0) {
    showToast("Bắt buộc phải có ít nhất 1 Tài khoản Ads để nối khi tạo dự án!");
    return;
  }

  const name = document.getElementById("new-proj-name").value.trim().toUpperCase();
  const accId = document.getElementById("new-proj-account").value;
  const startVal = document.getElementById("new-proj-start").value || "2026-11-23";
  const endVal = document.getElementById("new-proj-end").value || "2026-11-26";
  const vatNote = document.getElementById("new-proj-vat").value.trim() || "Chi phí quảng cáo chưa gồm VAT 10%.";

  if (!accId) {
    showToast("Vui lòng chọn Tài khoản Ads bắt buộc nối với dự án!");
    return;
  }

  const formattedDates = `${formatIsoToVNDate(startVal)} – ${formatIsoToVNDate(endVal)}`;
  const newProjId = "proj_" + Date.now();

  const newProj = {
    id: newProjId,
    name,
    reportTitle: `BÁO CÁO FACEBOOK ADS – ${name}`,
    datePreset: "custom",
    startDate: startVal,
    endDate: endVal,
    dateRange: formattedDates,
    accountId: accId,
    vatNote,
    status: "running",
    DraftStatus: "Bản nháp mới",
    lastUpdated: "Vừa tạo",
    prevMetrics: {
      spend: 0,
      messages: 0,
      engagement: 0,
      reach: 0,
      impressions: 0,
      cpr: 0,
      gmv: 0,
      orders: 0
    },
    adGroups: [],
    dailyMetrics: [],
    evaluation: {
      ketQua: "",
      danhGia: "",
      toiUu: ""
    }
  };

  appState.projects.push(newProj);
  currentProjectId = newProjId;
  closeDialog("modal-add-project");
  syncDateControlsFromProject();
  loadProjectIntoEditor();
  persistState();
  renderAll();
  const acc = getAccountById(accId);
  showToast(`Đã tạo dự án "${name}" và nối với tài khoản ${acc ? acc.name : accId}!`);
}

function openLinkProjectModal() {
  if (appState.projects.length === 0) {
    openAddProjectModal();
    return;
  }
  const projSel = document.getElementById("link-proj-select");
  const accSel = document.getElementById("link-acc-select");
  const curProj = getCurrentProject();

  if (projSel) {
    projSel.innerHTML = appState.projects
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}" ${p.id === currentProjectId ? "selected" : ""}>${escapeHtml(p.name)} (${escapeHtml(p.dateRange)})</option>`
      )
      .join("");
  }
  if (accSel) {
    accSel.innerHTML = appState.accounts
      .map(
        (a) =>
          `<option value="${escapeHtml(a.id)}" ${curProj && a.id === curProj.accountId ? "selected" : ""}>${escapeHtml(a.name)} — ${escapeHtml(a.id)} [${a.authMethod.toUpperCase()}]</option>`
      )
      .join("");
  }
  openDialog("modal-link-project");
}

function handleLinkProject(e) {
  e.preventDefault();
  const projId = document.getElementById("link-proj-select").value;
  const accId = document.getElementById("link-acc-select").value;
  changeProjectAccount(projId, accId);
  closeDialog("modal-link-project");
}

function openAddAdGroupModal() {
  if (!getCurrentProject()) {
    showToast("Hãy tạo dự án trước khi thêm Chiến dịch / Nhóm quảng cáo!");
    openAddProjectModal();
    return;
  }
  openDialog("modal-add-adgroup");
}

function handleAddAdGroup(e) {
  e.preventDefault();
  const project = getCurrentProject();
  if (!project) return;

  const campaignName = document.getElementById("ag-campaign-input").value.trim();
  const name = document.getElementById("ag-name-input").value.trim();
  const messages = Number(document.getElementById("ag-msg-input").value) || 0;
  const gmv = Number(document.getElementById("ag-gmv-input").value) || 0;
  const engagement = Number(document.getElementById("ag-eng-input").value) || 0;
  const spend = Number(document.getElementById("ag-spend-input").value) || 0;
  const impressions = Number(document.getElementById("ag-imp-input").value) || 0;
  const reach = Number(document.getElementById("ag-reach-input").value) || 0;
  const cpc =
    Number(document.getElementById("ag-cpc-input").value) ||
    (engagement > 0 ? Math.round(spend / engagement) : 0);

  project.adGroups.push({
    id: "ag_" + Date.now(),
    campaignName,
    name,
    status: "active",
    delivery: "Đang hoạt động",
    messages,
    orders: messages > 0 ? Math.max(1, Math.round(messages / 2)) : 0,
    gmv,
    engagement,
    impressions,
    reach,
    spend,
    prevSpend: spend,
    prevMessages: messages,
    prevGmv: gmv,
    cpm: impressions > 0 ? Math.round((spend / impressions) * 1000) : 0,
    ctr: impressions > 0 && engagement > 0 ? Number(((engagement / impressions) * 100).toFixed(2)) : 0,
    cpc,
    includeInReport: true
  });

  closeDialog("modal-add-adgroup");
  persistState();
  renderAll();
  showToast(`Đã thêm chiến dịch / nhóm quảng cáo "${name}" vào dự án!`);
}

function openAddDailyRowModal() {
  if (!getCurrentProject()) {
    showToast("Hãy tạo dự án trước khi thêm số liệu hàng ngày!");
    openAddProjectModal();
    return;
  }
  openDialog("modal-add-daily");
}

function handleAddDailyRow(e) {
  e.preventDefault();
  const project = getCurrentProject();
  if (!project) return;

  project.dailyMetrics.push({
    date: document.getElementById("daily-date-input").value.trim(),
    campaignName: document.getElementById("daily-campaign-input").value.trim(),
    name: document.getElementById("daily-name-input").value.trim(),
    messages: Number(document.getElementById("daily-msg-input").value) || 0,
    gmv: Number(document.getElementById("daily-gmv-input").value) || 0,
    cpc: Number(document.getElementById("daily-cpc-input").value) || 0,
    engagement: Number(document.getElementById("daily-eng-input").value) || 0,
    impressions: Number(document.getElementById("daily-imp-input").value) || 0,
    reach: Number(document.getElementById("daily-reach-input").value) || 0,
    spend: Number(document.getElementById("daily-spend-input").value) || 0
  });

  closeDialog("modal-add-daily");
  persistState();
  renderReportPreview();
  showToast("Đã thêm dòng số liệu hàng ngày vào Trang 3 báo cáo.");
}

/* ==========================================================================
   APPROVE DRAFT ("NHẤN OK CHO XUẤT PDF") WORKFLOW
   ========================================================================== */

function openApproveExportModal() {
  const project = getCurrentProject();
  if (!project) {
    showToast("Vui lòng tạo dự án trước khi duyệt xuất PDF!");
    openAddProjectModal();
    return;
  }

  liveUpdatePreviewFromEditor();
  const totals = computeProjectTotals(project);
  const acc = getAccountById(project.accountId);

  const summaryBox = document.getElementById("approve-summary-box");
  if (summaryBox) {
    summaryBox.innerHTML = `
      <div><strong>Tiêu đề PDF:</strong> ${escapeHtml(project.reportTitle)} (${escapeHtml(project.dateRange)})</div>
      <div><strong>Tài khoản Ads kết nối:</strong> ${escapeHtml(acc ? `${acc.name} (${acc.id})` : project.accountId)}</div>
      <div><strong>Chỉ số tổng hợp:</strong> Chi phí <strong>${fmtVN(totals.spend)}đ</strong> · GMV <strong>${fmtVN(totals.gmv)}đ</strong> (ROAS ${totals.roas}x) · <strong>${fmtVN(totals.messages)}</strong> tin nhắn · CPC TB <strong>${fmtVN(totals.avgCpc)}đ</strong> · <strong>${fmtVN(totals.engagement)}</strong> tương tác · <strong>${fmtVN(totals.reach)}</strong> tiếp cận · <strong>${fmtVN(totals.impressions)}</strong> hiển thị</div>
      <div style="padding-top: 6px; border-top: 1px solid var(--color-stone-border);">
        <div><strong>KẾT QUẢ:</strong> ${escapeHtml(project.evaluation?.ketQua || "Chưa nhập")}</div>
        <div><strong>ĐÁNH GIÁ:</strong> ${escapeHtml(project.evaluation?.danhGia || "Chưa nhập")}</div>
        <div><strong>THỰC HIỆN TỐI ƯU:</strong> ${escapeHtml(project.evaluation?.toiUu || "Chưa nhập")}</div>
      </div>
    `;
  }

  openDialog("modal-approve-export");
}

function confirmAndExportPDF() {
  const project = getCurrentProject();
  if (project) {
    project.DraftStatus = "Đã duyệt & Xuất PDF";

    // Save immutable Printed Report Archive into appState.printedReports
    if (!Array.isArray(appState.printedReports)) {
      appState.printedReports = [];
    }
    const totals = computeProjectTotals(project);
    const acc = getAccountById(project.accountId);
    const now = new Date();
    const exportedAt = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 8)}`;

    appState.printedReports.unshift({
      id: "rep_" + Date.now(),
      exportedAt,
      projectId: project.id,
      projectName: project.name,
      reportTitle: project.reportTitle,
      dateRange: project.dateRange,
      vatNote: project.vatNote,
      accountId: project.accountId,
      accountName: acc ? acc.name : project.accountId,
      evaluation: JSON.parse(JSON.stringify(project.evaluation || {})),
      totals: {
        spend: totals.spend,
        gmv: totals.gmv,
        messages: totals.messages,
        engagement: totals.engagement,
        reach: totals.reach,
        impressions: totals.impressions,
        avgCpc: totals.avgCpc,
        cpr: totals.cpr
      },
      adGroups: JSON.parse(JSON.stringify(project.adGroups || [])),
      dailyMetrics: JSON.parse(JSON.stringify(project.dailyMetrics || []))
    });
  }
  const pill = document.getElementById("draft-status-pill");
  if (pill) pill.textContent = "Đã duyệt OK";

  closeDialog("modal-approve-export");
  persistState();
  renderAll();

  switchTab("report");
  setTimeout(() => {
    window.print();
  }, 180);
}

/* ==========================================================================
   VIEW 4: ARCHIVES (SAVED SCAN SNAPSHOTS & PRINTED PDF REPORTS)
   ========================================================================== */

function renderArchivesView() {
  const snaps = appState.scanSnapshots || [];
  const reports = appState.printedReports || [];

  // Render SQLite Schema Inspector Table
  const schemaTbody = document.getElementById("sqlite-schema-inspector-tbody");
  const sizePill = document.getElementById("db-file-size-pill");
  const stats = appState.dbStats || {
    dbFile: "ads_monitor.db",
    sizeKB: 48.0,
    tables: {
      business_managers: appState.accounts?.length || 0,
      ads_accounts: appState.accounts?.length || 0,
      projects: appState.projects?.length || 0,
      campaigns: (appState.projects || []).reduce((s, p) => s + (p.adGroups?.length || 0), 0),
      campaign_daily_insights: (appState.projects || []).reduce((s, p) => s + (p.dailyMetrics?.length || 0), 0),
      scan_snapshots: snaps.length,
      printed_reports: reports.length,
      sync_logs: (appState.syncLogs || []).length
    }
  };

  if (sizePill) {
    sizePill.textContent = `File: ${stats.dbFile || "ads_monitor.db"} (${stats.sizeKB || 48} KB)`;
  }

  if (schemaTbody) {
    const t = stats.tables || {};
    const schemaRows = [
      {
        table: "business_managers",
        keys: "PK: bm_id",
        desc: "Lưu trữ danh sách BM (Business Manager) & UID Via cầm tài khoản quảng cáo",
        count: t.business_managers ?? 0
      },
      {
        table: "ads_accounts",
        keys: "PK: account_id · FK: bm_id",
        desc: "Kho Tài khoản Quảng cáo độc lập (Session Cookie, Access Token, Điểm cơ hội, Ngưỡng chi tiêu)",
        count: t.ads_accounts ?? 0
      },
      {
        table: "projects",
        keys: "PK: project_id · FK: account_id (ON DELETE RESTRICT)",
        desc: "Bảng Dự án báo cáo — Ràng buộc khóa ngoại bắt buộc nối với 1 Tài khoản Ads trong kho",
        count: t.projects ?? 0
      },
      {
        table: "campaigns",
        keys: "PK: row_id · FK: project_id, account_id (ON DELETE CASCADE)",
        desc: "Bảng Chiến dịch & Nhóm quảng cáo thuộc Dự án (GMV, ROAS, CPC, CPM, CTR, Tiếp cận, Tương tác, Tin nhắn)",
        count: t.campaigns ?? 0
      },
      {
        table: "campaign_daily_insights",
        keys: "PK: id · INDEX(project_id, iso_date) · UNIQUE(project_id, campaign, iso_date)",
        desc: "Bảng Fact lưu chỉ số theo từng ngày phục vụ truy vấn SQL `WHERE iso_date BETWEEN start AND end`",
        count: t.campaign_daily_insights ?? 0
      },
      {
        table: "scan_snapshots",
        keys: "PK: snapshot_id · FK: project_id, account_id",
        desc: "Kho lưu trữ đóng băng các Bản quét lịch sử mỗi khi bấm nút Cập nhật",
        count: t.scan_snapshots ?? 0
      },
      {
        table: "printed_reports",
        keys: "PK: report_id · FK: project_id, account_id",
        desc: "Kho lưu trữ các Hồ sơ Báo cáo PDF đã được Admin phê duyệt và xuất in",
        count: t.printed_reports ?? 0
      },
      {
        table: "sync_logs",
        keys: "PK: id (AUTOINCREMENT)",
        desc: "Nhật ký kiểm toán (Audit Log) toàn bộ hoạt động quét dữ liệu và xác thực phiên Cookie/Token",
        count: t.sync_logs ?? 0
      }
    ];

    schemaTbody.innerHTML = schemaRows
      .map(
        (r) => `
      <tr>
        <td><code style="font-weight: 600; color: var(--color-ink-black); background: var(--color-stone-canvas); padding: 2px 7px; border-radius: 4px; border: 1px solid var(--color-stone-border);">${escapeHtml(r.table)}</code></td>
        <td style="font-family: ui-monospace, monospace; font-size: 11.5px; color: var(--color-warm-gray);">${escapeHtml(r.keys)}</td>
        <td style="color: var(--color-ink-black);">${escapeHtml(r.desc)}</td>
        <td class="text-right"><strong style="font-size: 13.5px; color: var(--color-ink-black);">${fmtVN(r.count)}</strong> dòng</td>
      </tr>
    `
      )
      .join("");
  }

  const snapsTotalEl = document.getElementById("archives-snapshots-total");
  if (snapsTotalEl) snapsTotalEl.textContent = `${snaps.length} bản quét`;

  const reportsTotalEl = document.getElementById("archives-reports-total");
  if (reportsTotalEl) reportsTotalEl.textContent = `${reports.length} báo cáo đã in`;

  const snapsTbody = document.getElementById("archives-snapshots-tbody");
  if (snapsTbody) {
    if (snaps.length === 0) {
      snapsTbody.innerHTML = `
        <tr>
          <td colspan="5" class="text-center" style="padding: 24px; color: var(--color-warm-gray);">
            Chưa có bản quét nào được lưu. Mỗi lần bạn nhấn <strong>Cập nhật (Quét dữ liệu mới)</strong>, hệ thống sẽ tự động đóng băng và lưu 1 bản chụp vào đây.
          </td>
        </tr>
      `;
    } else {
      snapsTbody.innerHTML = snaps
        .map(
          (s, idx) => `
        <tr>
          <td>
            <div style="font-weight: 500; color: var(--color-ink-black);">#${snaps.length - idx} · ${escapeHtml(s.scannedAt)}</div>
            <div style="font-size: 11px; color: var(--color-warm-gray);">${(s.adGroups || []).length} chiến dịch/nhóm QC</div>
          </td>
          <td>
            <div style="font-weight: 500;">${escapeHtml(s.projectName)}</div>
            <div style="font-size: 11px; color: var(--color-warm-gray);">${escapeHtml(s.accountName)} (${escapeHtml(s.accountId)})</div>
          </td>
          <td>${escapeHtml(s.dateRange)}</td>
          <td class="text-right">
            <div style="font-weight: 600;">${fmtVN(s.totals?.spend || 0)}đ</div>
            <div style="font-size: 11px; color: var(--color-warm-gray);">GMV: ${fmtVN(s.totals?.gmv || 0)}đ · ${fmtVN(s.totals?.messages || 0)} mess</div>
          </td>
          <td class="text-right">
            <button type="button" class="btn-outline-cyan btn-sm" onclick="restoreScanSnapshot('${escapeHtml(s.id)}')">
              Nạp lại bản quét này
            </button>
          </td>
        </tr>
      `
        )
        .join("");
    }
  }

  const reportsTbody = document.getElementById("archives-reports-tbody");
  if (reportsTbody) {
    if (reports.length === 0) {
      reportsTbody.innerHTML = `
        <tr>
          <td colspan="5" class="text-center" style="padding: 24px; color: var(--color-warm-gray);">
            Chưa có báo cáo PDF nào đã duyệt in. Khi bạn nhấn <strong>✓ OK · Duyệt &amp; Xuất File PDF</strong> ở tab Bản xem trước, hồ sơ báo cáo sẽ tự động lưu trữ tại đây.
          </td>
        </tr>
      `;
    } else {
      reportsTbody.innerHTML = reports
        .map(
          (r, idx) => `
        <tr>
          <td>
            <div style="font-weight: 500; color: var(--color-ink-black);">PDF #${reports.length - idx}</div>
            <div style="font-size: 11px; color: var(--color-warm-gray);">${escapeHtml(r.exportedAt)}</div>
          </td>
          <td>
            <div style="font-weight: 500;">${escapeHtml(r.reportTitle)}</div>
            <div style="font-size: 11px; color: var(--color-warm-gray);">Kỳ: ${escapeHtml(r.dateRange)}</div>
          </td>
          <td style="max-width: 240px; font-size: 11.5px; color: var(--color-warm-gray);">
            <div><strong>KQ:</strong> ${escapeHtml((r.evaluation?.ketQua || "").slice(0, 65))}...</div>
          </td>
          <td class="text-right">
            <div style="font-weight: 600;">${fmtVN(r.totals?.spend || 0)}đ</div>
            <div style="font-size: 11px; color: var(--color-warm-gray);">${fmtVN(r.totals?.messages || 0)} tin nhắn</div>
          </td>
          <td class="text-right">
            <div style="display: inline-flex; gap: 6px;">
              <button type="button" class="btn-outline-cyan btn-sm" onclick="openArchivedReport('${escapeHtml(r.id)}', false)">
                Xem lại
              </button>
              <button type="button" class="btn-ghost btn-sm" onclick="openArchivedReport('${escapeHtml(r.id)}', true)">
                In lại PDF
              </button>
            </div>
          </td>
        </tr>
      `
        )
        .join("");
    }
  }
}

function restoreScanSnapshot(snapId) {
  const snap = (appState.scanSnapshots || []).find((s) => s.id === snapId);
  if (!snap) return;

  let proj = appState.projects.find((p) => p.id === snap.projectId) || getCurrentProject();
  if (!proj) return;

  currentProjectId = proj.id;
  proj.dateRange = snap.dateRange;
  proj.startDate = snap.startDate || proj.startDate;
  proj.endDate = snap.endDate || proj.endDate;
  proj.datePreset = snap.datePreset || proj.datePreset;
  proj.adGroups = JSON.parse(JSON.stringify(snap.adGroups || []));

  persistState();
  syncDateControlsFromProject();
  loadProjectIntoEditor();
  switchTab("monitor");
  showToast(`Đã khôi phục Bản quét lúc ${snap.scannedAt} (Kỳ ${snap.dateRange}) mà không cần quét lại!`);
}

function openArchivedReport(repId, triggerPrint = false) {
  const rep = (appState.printedReports || []).find((r) => r.id === repId);
  if (!rep) return;

  let proj = appState.projects.find((p) => p.id === rep.projectId) || getCurrentProject();
  if (!proj) return;

  currentProjectId = proj.id;
  proj.reportTitle = rep.reportTitle;
  proj.dateRange = rep.dateRange;
  proj.vatNote = rep.vatNote || proj.vatNote;
  proj.evaluation = JSON.parse(JSON.stringify(rep.evaluation || {}));
  proj.adGroups = JSON.parse(JSON.stringify(rep.adGroups || []));
  proj.dailyMetrics = JSON.parse(JSON.stringify(rep.dailyMetrics || []));
  proj.DraftStatus = `Bản lưu ngày ${rep.exportedAt}`;

  persistState();
  loadProjectIntoEditor();
  switchTab("report");
  showToast(`Đã mở lại Hồ sơ Báo cáo PDF đã lưu lúc ${rep.exportedAt}!`);

  if (triggerPrint) {
    setTimeout(() => {
      window.print();
    }, 200);
  }
}

window.addEventListener("DOMContentLoaded", initApp);
