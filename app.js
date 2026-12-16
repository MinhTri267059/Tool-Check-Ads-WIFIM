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
  batchReports: [],
  syncLogs: []
};

let appState = JSON.parse(JSON.stringify(EMPTY_CLEAN_STATE));
let currentProjectId = "";
let monitorScope = "__ALL__"; // '__ALL__' for aggregate view across all projects, or a specific project.id
let monitorActivityFilter = "active_only"; // default: chỉ hiện quảng cáo đang hoạt động ('active_only' | 'all')
let currentBatchId = "";
let currentBatchItemFilter = "all"; // 'all' | 'draft' | 'pending_approval' | 'approved'
let expandedBatchCampPanels = new Set();
let batchCampSearchMap = {};
let singleReportPickerMode = "tree"; // 'tree' | 'direct_ad'
let expandedReportCampGroups = new Set();
let expandedReportAdSetGroups = new Set();
let batchPickerModeMap = {}; // itemId -> 'tree' | 'direct_ad'
let expandedBatchCampGroupsMap = {}; // itemId -> Set
let expandedBatchAdSetGroupsMap = {}; // itemId -> Set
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
      return arr.map((item, idx) => {
        const campName = item.campaignName || item.campaign_name || item.name || `Chiến dịch #${idx + 1}`;
        const adsetName = item.adsetName || item.adset_name || item.name || campName;
        const adName = item.adName || item.ad_name || (item.adId || item.ad_id ? item.name : "");
        return {
          id: item.id || `csv_${Date.now()}_${idx}`,
          campaignId: item.campaignId || item.campaign_id || item.id || "",
          campaignName: campName,
          adsetId: item.adsetId || item.adset_id || "",
          adsetName,
          adId: item.adId || item.ad_id || "",
          adName,
          name: adName || adsetName || campName,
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
        };
      });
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
  const idxAd = findCol(["tên quảng cáo", "ad name", "quảng cáo"]);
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
    const adName = idxAd >= 0 && idxAd !== idxAdSet && idxAd !== idxCamp ? (cols[idxAd] || "") : "";
    if (!campName && !adsetName && !adName) continue;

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
      adsetId: "",
      adsetName,
      adId: "",
      adName,
      name: adName || adsetName,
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

function getLocalIsoDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getLocalTimeHM(d = new Date()) {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatDateTimeRangeLabel(startDate, startTime, endDate, endTime) {
  const sDate = formatIsoToVNDate(startDate || "");
  const eDate = formatIsoToVNDate(endDate || "");
  const sTime = String(startTime || "").trim();
  const eTime = String(endTime || "").trim();
  if (sTime || eTime) {
    return `${sDate} ${sTime || "00:00"} – ${eDate} ${eTime || "23:59"}`;
  }
  return `${sDate} – ${eDate}`;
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
  monitorScope = appState.projects.length > 0 ? "__ALL__" : "";
  if (!Array.isArray(appState.batchReports)) appState.batchReports = [];
  currentBatchId = appState.batchReports.length > 0 ? appState.batchReports[0].id : "";
  refreshDatePresetDropdownLabels();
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
  monitorScope = "";
  currentBatchId = "";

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

// Compute aggregated metrics from any list of adGroups
function computeTotalsFromAdGroups(adGroupsList) {
  const groups = (adGroupsList || []).filter((g) => g.includeInReport !== false);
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

// Compute aggregated metrics for a project (only active/report-included ad groups)
function computeProjectTotals(project) {
  if (!project) {
    return computeTotalsFromAdGroups([]);
  }
  return computeTotalsFromAdGroups(project.adGroups || []);
}

function isActiveCampaignRow(ag) {
  if (!ag) return false;
  if ((Number(ag.spend) || 0) > 0) return true;
  if (ag.status === "active") return true;
  const deliv = String(ag.delivery || "").toLowerCase();
  return (
    deliv.includes("đang hoạt động") ||
    deliv.includes("lỗi thanh toán") ||
    deliv.includes("lỗi phân phối") ||
    deliv === "active"
  );
}

// Roll up 3-tier Ad rows into Ad Set (Nhóm quảng cáo) rows for Monitor Dashboard (View 1)
function rollupAdGroupsByAdSet(adGroups, projMeta = null) {
  const adsetMap = new Map();
  for (const g of adGroups || []) {
    if (!g) continue;
    const projId = projMeta ? projMeta.id : (g._projectId || "");
    const projName = projMeta ? projMeta.name : (g._projectName || "");
    const accId = projMeta ? projMeta.accountId : (g._accountId || "");
    const accName = projMeta ? projMeta.accountName : (g._accountName || "");
    const asName = getAdItemAdSetName(g);
    const cKey = normKeyPart(g.campaignId || g.campaignName);
    const asKey = `${projId}||${cKey}||${String(g.adsetId || "")}||${normKeyPart(asName)}`;
    const uiAdsetKey = getAdItemAdSetKey(g);

    if (!adsetMap.has(asKey)) {
      adsetMap.set(asKey, {
        id: g.adsetId ? `adset_${g.adsetId}` : (g.id || uiAdsetKey),
        _adsetKey: uiAdsetKey,
        _projectId: projId,
        _projectName: projName,
        _accountId: accId,
        _accountName: accName,
        campaignId: g.campaignId || "",
        campaignName: g.campaignName || "",
        adsetId: g.adsetId || "",
        adsetName: asName,
        adId: "",
        adName: "",
        name: asName,
        objective: g.objective || "",
        attributionSetting: g.attributionSetting || "7 ngày click hoặc 1 ngày xem",
        resultType: g.resultType || "Lượt bắt đầu trò chuyện",
        budgetType: g.budgetType || "Ngân sách nhóm QC",
        budget: Number(g.budget) || 0,
        status: g.status || "paused",
        delivery: g.delivery || "Đang tắt",
        messages: 0,
        orders: 0,
        gmv: 0,
        engagement: 0,
        impressions: 0,
        reach: 0,
        spend: 0,
        prevSpend: 0,
        prevMessages: 0,
        prevGmv: 0,
        prevEngagement: 0,
        prevReach: 0,
        prevImpressions: 0,
        cpm: 0,
        ctr: 0,
        cpc: 0,
        includeInReport: false,
        _cpcClicks: 0,
        _ctrClicks: 0,
        _childAdIds: [],
        _childAdNames: []
      });
    }

    const entry = adsetMap.get(asKey);
    const bVal = Number(g.budget) || 0;
    if (bVal > entry.budget) {
      entry.budget = bVal;
      entry.budgetType = g.budgetType || entry.budgetType;
    }

    const gDelivLow = String(g.delivery || "").toLowerCase();
    const eDelivLow = String(entry.delivery || "").toLowerCase();
    if (g.status === "active") {
      entry.status = "active";
      if (
        gDelivLow.includes("đang hoạt động") ||
        eDelivLow.includes("đang tắt") ||
        eDelivLow.includes("hoàn tất")
      ) {
        entry.delivery = g.delivery || "Đang hoạt động";
      }
    } else if (entry.status !== "active" && g.status === "review") {
      entry.status = "review";
      entry.delivery = g.delivery || "Đang xét duyệt";
    }

    const s = Number(g.spend) || 0;
    const impVal = Number(g.impressions) || 0;
    const cpcVal = Number(g.cpc) || 0;
    const ctrVal = Number(g.ctr) || 0;

    entry.messages += Number(g.messages) || 0;
    entry.orders += Number(g.orders) || 0;
    entry.gmv += Number(g.gmv) || 0;
    entry.engagement += Number(g.engagement) || 0;
    entry.impressions += impVal;
    entry.reach += Number(g.reach) || 0;
    entry.spend += s;

    entry.prevSpend += Number(g.prevSpend) || 0;
    entry.prevMessages += Number(g.prevMessages) || 0;
    entry.prevGmv += Number(g.prevGmv) || 0;
    entry.prevEngagement += Number(g.prevEngagement) || 0;
    entry.prevReach += Number(g.prevReach) || 0;
    entry.prevImpressions += Number(g.prevImpressions) || 0;

    if (cpcVal > 0 && s > 0) {
      entry._cpcClicks += s / cpcVal;
    }
    if (ctrVal > 0 && impVal > 0) {
      entry._ctrClicks += (impVal * ctrVal) / 100;
    }
    if (g.includeInReport !== false) {
      entry.includeInReport = true;
    }
    if (g.id) {
      entry._childAdIds.push(g.id);
    }
    const childAdLabel = String(g.adName || "").trim();
    if (childAdLabel && childAdLabel !== asName && !entry._childAdNames.includes(childAdLabel)) {
      entry._childAdNames.push(childAdLabel);
    }
  }

  return Array.from(adsetMap.values()).map((entry) => {
    const spend = entry.spend;
    const imp = entry.impressions;
    const eng = entry.engagement;
    entry.cpm = imp > 0 ? Math.round((spend / imp) * 1000) : 0;
    entry.cpc = entry._cpcClicks > 0 ? Math.round(spend / entry._cpcClicks) : (eng > 0 ? Math.round(spend / eng) : 0);
    entry.ctr =
      imp > 0 && entry._ctrClicks > 0
        ? Number(((entry._ctrClicks / imp) * 100).toFixed(2))
        : (imp > 0 && entry._cpcClicks > 0 ? Number(((entry._cpcClicks / imp) * 100).toFixed(2)) : 0);
    delete entry._cpcClicks;
    delete entry._ctrClicks;
    return entry;
  });
}

function filterAdGroupsByMonitorActivity(adGroups) {
  const list = adGroups || [];
  if (monitorActivityFilter === "active_only") {
    return list.filter(isActiveCampaignRow);
  }
  return list;
}

function setMonitorActivityFilter(mode) {
  monitorActivityFilter = mode === "active_only" ? "active_only" : "all";
  const statusSelect = document.getElementById("table-status-filter");
  if (statusSelect) {
    statusSelect.value = monitorActivityFilter === "active_only" ? "active" : "all";
  }
  renderAll();
  showToast(
    monitorActivityFilter === "active_only"
      ? "🟢 Bảng giám sát: Chỉ hiển thị các chiến dịch đang hoạt động"
      : "📋 Bảng giám sát: Hiển thị Full list toàn bộ chiến dịch"
  );
}

// Build unified Monitor view context supporting both "__ALL__" (Tổng tất cả dự án) and specific project
function getMonitorViewContext() {
  const allProjects = appState.projects || [];
  if (allProjects.length === 0) return null;

  const isAll = monitorScope === "__ALL__" || !allProjects.some((p) => p.id === monitorScope);

  if (isAll) {
    const rawGroups = [];
    const allDaily = [];
    const prevAgg = { spend: 0, messages: 0, gmv: 0, engagement: 0, reach: 0, impressions: 0 };

    for (const p of allProjects) {
      const acc = getAccountById(p.accountId);
      const accName = acc ? acc.name : p.accountId;
      const rolledForProj = rollupAdGroupsByAdSet(p.adGroups || [], {
        id: p.id,
        name: p.name,
        accountId: p.accountId,
        accountName: accName
      });
      for (const ag of rolledForProj) {
        rawGroups.push(ag);
      }
      for (const d of p.dailyMetrics || []) {
        allDaily.push({
          ...d,
          _projectId: p.id,
          _projectName: p.name
        });
      }
      const pm = p.prevMetrics || {};
      prevAgg.spend += Number(pm.spend) || 0;
      prevAgg.messages += Number(pm.messages) || 0;
      prevAgg.gmv += Number(pm.gmv) || 0;
      prevAgg.engagement += Number(pm.engagement) || 0;
      prevAgg.reach += Number(pm.reach) || 0;
      prevAgg.impressions += Number(pm.impressions) || 0;
    }

    const decoratedGroups = filterAdGroupsByMonitorActivity(rawGroups);
    const activeOnlyCount = rawGroups.filter(isActiveCampaignRow).length;
    const totals = computeTotalsFromAdGroups(decoratedGroups);
    const refProj = allProjects[0];
    const activeRange =
      document.getElementById("active-date-range-label")?.textContent ||
      refProj?.dateRange ||
      "";

    return {
      isAll: true,
      project: null,
      projects: allProjects,
      adGroups: decoratedGroups,
      totalRawCount: rawGroups.length,
      activeOnlyCount,
      dailyMetrics: allDaily,
      totals,
      prevMetrics: prevAgg,
      dateRange: activeRange,
      compareStartDate: refProj?.compareStartDate || "",
      compareEndDate: refProj?.compareEndDate || ""
    };
  }

  const project = allProjects.find((p) => p.id === monitorScope) || allProjects[0];
  const acc = getAccountById(project.accountId);
  const accName = acc ? acc.name : project.accountId;
  const rawGroups = rollupAdGroupsByAdSet(project.adGroups || [], {
    id: project.id,
    name: project.name,
    accountId: project.accountId,
    accountName: accName
  });
  const decoratedGroups = filterAdGroupsByMonitorActivity(rawGroups);
  const activeOnlyCount = rawGroups.filter(isActiveCampaignRow).length;
  const totals = computeTotalsFromAdGroups(decoratedGroups);
  return {
    isAll: false,
    project,
    projects: [project],
    adGroups: decoratedGroups,
    totalRawCount: rawGroups.length,
    activeOnlyCount,
    dailyMetrics: project.dailyMetrics || [],
    totals,
    prevMetrics: project.prevMetrics || {
      spend: totals.spend,
      messages: totals.messages,
      engagement: totals.engagement,
      reach: totals.reach,
      impressions: totals.impressions,
      cpr: totals.cpr,
      gmv: totals.gmv
    },
    dateRange: project.dateRange || "",
    compareStartDate: project.compareStartDate || "",
    compareEndDate: project.compareEndDate || ""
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

// Switch between top-level views: 'monitor' | 'accounts' | 'report' | 'batch' | 'archives'
function switchTab(tabName) {
  const views = ["monitor", "accounts", "report", "batch", "archives"];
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
  const projects = appState.projects || [];
  if (projects.length > 0 && !currentProjectId) {
    currentProjectId = projects[0].id;
  }
  if (projects.length > 0 && monitorScope !== "__ALL__" && !projects.some((p) => p.id === monitorScope)) {
    monitorScope = "__ALL__";
  }

  const buildScopeOptionsHtml = () => {
    if (projects.length === 0) {
      return `<option value="">-- Chưa có dự án (Nhấn + Tạo dự án) --</option>`;
    }
    const allOpt = `<option value="__ALL__" ${monitorScope === "__ALL__" ? "selected" : ""}>📊 Xem Tổng (Tất cả ${projects.length} dự án)</option>`;
    const projOpts = projects
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}" ${monitorScope === p.id ? "selected" : ""}>📁 Dự án: ${escapeHtml(p.name)}</option>`
      )
      .join("");
    return allOpt + projOpts;
  };

  const globalSelect = document.getElementById("global-project-select");
  if (globalSelect) {
    globalSelect.innerHTML = buildScopeOptionsHtml();
  }

  const tableScopeSelect = document.getElementById("table-project-scope-select");
  if (tableScopeSelect) {
    tableScopeSelect.innerHTML = buildScopeOptionsHtml();
  }

  const reportProjSelect = document.getElementById("edit-report-project-select");
  if (reportProjSelect) {
    if (projects.length === 0) {
      reportProjSelect.innerHTML = `<option value="">-- Chưa có dự án --</option>`;
    } else {
      const curProj = getCurrentProject();
      reportProjSelect.innerHTML = projects
        .map((p) => {
          const acc = getAccountById(p.accountId);
          return `<option value="${escapeHtml(p.id)}" ${curProj && p.id === curProj.id ? "selected" : ""}>${escapeHtml(p.name)} · TK: ${escapeHtml(acc ? acc.name : p.accountId)}</option>`;
        })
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
    countLabel.textContent = `${appState.accounts.length} tài khoản · ${projects.length} dự án`;
  }

  renderScopeSwitcherBars();
}

function renderScopeSwitcherBars() {
  const projects = appState.projects || [];
  const ctx = getMonitorViewContext();
  const totalRawInScope = ctx ? ctx.totalRawCount : 0;
  const activeInScope = ctx ? ctx.activeOnlyCount : 0;

  const totalCampaigns = projects.reduce(
    (s, p) => s + filterAdGroupsByMonitorActivity(rollupAdGroupsByAdSet(p.adGroups || [])).length,
    0
  );
  const totalSpendAll = projects.reduce(
    (s, p) => s + computeTotalsFromAdGroups(filterAdGroupsByMonitorActivity(rollupAdGroupsByAdSet(p.adGroups || []))).spend,
    0
  );

  const activityFilterHtml =
    projects.length === 0
      ? ""
      : `
      <div class="activity-filter-divider"></div>
      <span style="font-size: 11.5px; font-weight: 600; color: var(--color-warm-gray); margin-right: 2px;">Lọc nhóm:</span>
      <button type="button" class="scope-pill ${monitorActivityFilter === "all" ? "active" : ""}" onclick="setMonitorActivityFilter('all')" title="Hiển thị toàn bộ nhóm quảng cáo (bao gồm cả đang tắt / đã hoàn tất)">
        <span>📋 Full list nhóm QC</span>
        <span class="scope-pill-meta">(${totalRawInScope})</span>
      </button>
      <button type="button" class="scope-pill ${monitorActivityFilter === "active_only" ? "active-green" : ""}" onclick="setMonitorActivityFilter('active_only')" title="Chỉ hiển thị các nhóm quảng cáo đang hoạt động / có chi tiêu trong kỳ">
        <span>🟢 Chỉ đang hoạt động</span>
        <span class="scope-pill-meta">(${activeInScope})</span>
      </button>
    `;

  const pillsHtml =
    projects.length === 0
      ? ""
      : `
      <span style="font-size: 11.5px; font-weight: 600; color: var(--color-warm-gray); margin-right: 4px;">Chế độ xem:</span>
      <button type="button" class="scope-pill ${monitorScope === "__ALL__" ? "active" : ""}" onclick="onSelectMonitorScope('__ALL__')">
        <span>📊 Xem Tổng (Tất cả ${projects.length} dự án)</span>
        <span class="scope-pill-meta">· ${totalCampaigns} nhóm · ${fmtVN(totalSpendAll)}đ</span>
      </button>
      ${projects
        .map((p) => {
          const filtered = filterAdGroupsByMonitorActivity(rollupAdGroupsByAdSet(p.adGroups || []));
          const pt = computeTotalsFromAdGroups(filtered);
          const campCnt = filtered.length;
          return `
          <button type="button" class="scope-pill ${monitorScope === p.id ? "active" : ""}" onclick="onSelectMonitorScope('${escapeHtml(p.id)}')">
            <span>📁 ${escapeHtml(p.name)}</span>
            <span class="scope-pill-meta">· ${campCnt} nhóm · ${fmtVN(pt.spend)}đ</span>
          </button>
        `;
        })
        .join("")}
      ${activityFilterHtml}
    `;

  const topBar = document.getElementById("monitor-scope-bar");
  if (topBar) topBar.innerHTML = pillsHtml;

  const tableBar = document.getElementById("general-table-scope-bar");
  if (tableBar) tableBar.innerHTML = pillsHtml;
}

function onSelectMonitorScope(scopeValue) {
  if (!scopeValue) return;
  if (scopeValue === "__ALL__") {
    monitorScope = "__ALL__";
    renderAll();
    showToast(`Đang xem Bảng Tổng hợp Toàn bộ (${(appState.projects || []).length} dự án)`);
    return;
  }
  monitorScope = scopeValue;
  currentProjectId = scopeValue;
  syncDateControlsFromProject();
  loadProjectIntoEditor();
  renderAll();
  const p = getCurrentProject();
  if (p) showToast(`Đã lọc dữ liệu theo dự án: ${p.name}`);
}

function onSelectProject(projectId) {
  onSelectMonitorScope(projectId);
}

function onSelectReportProject(projectId) {
  if (!projectId) return;
  currentProjectId = projectId;
  if (monitorScope !== "__ALL__") {
    monitorScope = projectId;
  }
  syncDateControlsFromProject();
  loadProjectIntoEditor();
  renderAll();
  const p = getCurrentProject();
  if (p) showToast(`Đã chọn dự án báo cáo: ${p.name}`);
}

/* ==========================================================================
   FACEBOOK ADS STYLE DATE & TIME RANGE PICKER & MANUAL SYNC ("CẬP NHẬT")
   ========================================================================== */

function buildFbDatePresets() {
  const now = new Date();
  const shiftIso = (daysDelta) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysDelta);
    return getLocalIsoDate(d);
  };
  const todayIso = shiftIso(0);
  const yestIso = shiftIso(-1);
  const twoDaysAgoIso = shiftIso(-2);
  const start3d = shiftIso(-2);
  const start7d = shiftIso(-6);
  const start14d = shiftIso(-13);
  const start30d = shiftIso(-29);
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const prevMonthStartObj = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonthSameDayObj = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), 28));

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
    today: makeEntry(todayIso, todayIso, yestIso, yestIso),
    yesterday: makeEntry(yestIso, yestIso, twoDaysAgoIso, twoDaysAgoIso),
    last_3d: makeEntry(start3d, todayIso, shiftIso(-5), shiftIso(-3)),
    last_7d: makeEntry(start7d, todayIso, shiftIso(-13), shiftIso(-7)),
    last_14d: makeEntry(start14d, todayIso, shiftIso(-27), shiftIso(-14)),
    last_30d: makeEntry(start30d, todayIso, shiftIso(-59), shiftIso(-30)),
    this_month: makeEntry(monthStart, todayIso, getLocalIsoDate(prevMonthStartObj), getLocalIsoDate(prevMonthSameDayObj)),
    may_2026: makeEntry("2026-05-01", "2026-05-31", "2026-04-01", "2026-04-30"),
    lifetime: makeEntry("2023-01-01", todayIso, "2022-01-01", "2022-12-31")
  };
}

function refreshDatePresetDropdownLabels() {
  const presetEl = document.getElementById("fb-date-preset");
  if (!presetEl) return;
  const presets = buildFbDatePresets();
  const labels = {
    today: `Hôm nay (${formatIsoToVNDate(presets.today.start)})`,
    yesterday: `Hôm qua (${formatIsoToVNDate(presets.yesterday.start)})`,
    last_3d: `3 ngày qua (${formatIsoToVNDate(presets.last_3d.start)} – ${formatIsoToVNDate(presets.last_3d.end)})`,
    last_7d: `7 ngày qua (${formatIsoToVNDate(presets.last_7d.start)} – ${formatIsoToVNDate(presets.last_7d.end)})`,
    last_14d: `14 ngày qua (${formatIsoToVNDate(presets.last_14d.start)} – ${formatIsoToVNDate(presets.last_14d.end)})`,
    last_30d: `30 ngày qua (${formatIsoToVNDate(presets.last_30d.start)} – ${formatIsoToVNDate(presets.last_30d.end)})`,
    this_month: `Tháng này (${formatIsoToVNDate(presets.this_month.start)} – ${formatIsoToVNDate(presets.this_month.end)})`,
    may_2026: `Tháng 5/2026 (01/05 – 31/05/2026)`,
    lifetime: `Toàn thời gian (01/01/2023 – ${formatIsoToVNDate(presets.lifetime.end)})`,
    custom: `Tùy chỉnh ngày & giờ (Từ – Đến)`
  };
  for (const opt of presetEl.options) {
    if (labels[opt.value]) {
      opt.textContent = labels[opt.value];
    }
  }
}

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
  const startTimeEl = document.getElementById("fb-start-time");
  const endEl = document.getElementById("fb-end-date");
  const endTimeEl = document.getElementById("fb-end-time");
  const cmpStartEl = document.getElementById("fb-cmp-start-date");
  const cmpEndEl = document.getElementById("fb-cmp-end-date");
  const labelEl = document.getElementById("active-date-range-label");

  if (!project) {
    const presets = buildFbDatePresets();
    if (startEl) startEl.value = presets.last_7d.start;
    if (endEl) endEl.value = presets.last_7d.end;
    if (startTimeEl) startTimeEl.value = "00:00";
    if (endTimeEl) endTimeEl.value = "23:59";
    if (labelEl) labelEl.textContent = presets.last_7d.label;
    return;
  }

  if (presetEl && project.datePreset) {
    presetEl.value = project.datePreset;
  }
  if (startEl && project.startDate) {
    startEl.value = project.startDate;
  }
  if (startTimeEl) {
    startTimeEl.value = project.startTime || "00:00";
  }
  if (endEl && project.endDate) {
    endEl.value = project.endDate;
  }
  if (endTimeEl) {
    endTimeEl.value = project.endTime || "23:59";
  }
  if (cmpStartEl && project.compareStartDate) {
    cmpStartEl.value = project.compareStartDate;
  }
  if (cmpEndEl && project.compareEndDate) {
    cmpEndEl.value = project.compareEndDate;
  }
  if (labelEl) {
    labelEl.textContent =
      project.dateRange ||
      formatDateTimeRangeLabel(
        project.startDate,
        project.startTime || "00:00",
        project.endDate,
        project.endTime || "23:59"
      );
  }
}

function getTargetProjectsForToolbarDate() {
  if (monitorScope === "__ALL__") {
    return appState.projects || [];
  }
  const p = getCurrentProject();
  return p ? [p] : [];
}

function onChangeDatePreset(presetKey) {
  const presets = buildFbDatePresets();
  const cfg = presets[presetKey];
  const startEl = document.getElementById("fb-start-date");
  const startTimeEl = document.getElementById("fb-start-time");
  const endEl = document.getElementById("fb-end-date");
  const endTimeEl = document.getElementById("fb-end-time");
  const cmpStartEl = document.getElementById("fb-cmp-start-date");
  const cmpEndEl = document.getElementById("fb-cmp-end-date");
  const labelEl = document.getElementById("active-date-range-label");

  const sTime = startTimeEl?.value || "00:00";
  const eTime = endTimeEl?.value || "23:59";

  if (cfg) {
    if (startEl) startEl.value = cfg.start;
    if (endEl) endEl.value = cfg.end;
    if (cmpStartEl) cmpStartEl.value = cfg.cmpStart;
    if (cmpEndEl) cmpEndEl.value = cfg.cmpEnd;
    const formatted = formatDateTimeRangeLabel(cfg.start, sTime, cfg.end, eTime);
    if (labelEl) labelEl.textContent = formatted;
  }

  const targets = getTargetProjectsForToolbarDate();
  if (targets.length > 0) {
    for (const project of targets) {
      project.datePreset = presetKey;
      if (cfg) {
        project.startDate = cfg.start;
        project.endDate = cfg.end;
        project.startTime = sTime;
        project.endTime = eTime;
        project.compareStartDate = cfg.cmpStart;
        project.compareEndDate = cfg.cmpEnd;
        project.dateRange = formatDateTimeRangeLabel(cfg.start, sTime, cfg.end, eTime);
      }
    }
    triggerManualDataSync();
  }
}

function onCustomDateInput() {
  const todayIso = getLocalIsoDate();
  const startVal = document.getElementById("fb-start-date")?.value || todayIso;
  const startTimeVal = document.getElementById("fb-start-time")?.value || "00:00";
  const endVal = document.getElementById("fb-end-date")?.value || todayIso;
  const endTimeVal = document.getElementById("fb-end-time")?.value || "23:59";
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

  const formattedRange = formatDateTimeRangeLabel(startVal, startTimeVal, endVal, endTimeVal);
  const labelEl = document.getElementById("active-date-range-label");
  if (labelEl) labelEl.textContent = formattedRange;

  const targets = getTargetProjectsForToolbarDate();
  if (targets.length > 0) {
    for (const project of targets) {
      project.datePreset = "custom";
      project.startDate = startVal;
      project.startTime = startTimeVal;
      project.endDate = endVal;
      project.endTime = endTimeVal;
      project.compareStartDate = cmpStartEl?.value || prevWin.cmpStart;
      project.compareEndDate = cmpEndEl?.value || prevWin.cmpEnd;
      project.dateRange = formattedRange;
    }
    loadProjectIntoEditor();
    persistState();
    renderAll();
  }
}

function onChangeComparePreset(cmpMode) {
  const todayIso = getLocalIsoDate();
  const startVal = document.getElementById("fb-start-date")?.value || todayIso;
  const endVal = document.getElementById("fb-end-date")?.value || todayIso;
  if (cmpMode !== "custom_compare") {
    const prevWin = computePreviousWindow(startVal, endVal, cmpMode);
    const cmpStartEl = document.getElementById("fb-cmp-start-date");
    const cmpEndEl = document.getElementById("fb-cmp-end-date");
    if (cmpStartEl) cmpStartEl.value = prevWin.cmpStart;
    if (cmpEndEl) cmpEndEl.value = prevWin.cmpEnd;
    for (const project of getTargetProjectsForToolbarDate()) {
      project.compareStartDate = prevWin.cmpStart;
      project.compareEndDate = prevWin.cmpEnd;
    }
    triggerManualDataSync();
  }
}

function onCustomCompareInput() {
  const cmpPresetEl = document.getElementById("fb-compare-preset");
  if (cmpPresetEl) cmpPresetEl.value = "custom_compare";
  for (const project of getTargetProjectsForToolbarDate()) {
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
    `id,name,effective_status,configured_status,adset_id,campaign_id,` +
    `adset{id,name,effective_status,daily_budget,lifetime_budget},` +
    `campaign{id,name,objective,effective_status,daily_budget,lifetime_budget},` +
    `insights.time_range(${currRange}){spend,impressions,reach,cpc,cpm,ctr,actions,action_values},` +
    `cmp_insights:insights.time_range(${cmpRange}){spend,impressions,reach,cpc,cpm,ctr,actions,action_values}`;

  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(actId)}/ads?fields=${encodeURIComponent(fields)}&limit=200&access_token=${encodeURIComponent(cleanToken)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson?.error?.message || `Graph API HTTP ${res.status}`);
  }
  const payload = await res.json();
  const extractActs = (insObj) => {
    const acts = insObj?.actions || [];
    const vals = insObj?.action_values || [];
    let msgStarted = 0, msgConnFallback = 0, engagement = 0, orders = 0, gmv = 0;
    for (const a of acts) {
      const t = a.action_type || "";
      const v = Math.round(Number(a.value) || 0);
      if (t.includes("messaging_conversation_started")) msgStarted = Math.max(msgStarted, v);
      else if (t.includes("total_messaging_connection")) msgConnFallback = Math.max(msgConnFallback, v);
      else if (t === "post_engagement" || t === "page_engagement") engagement = Math.max(engagement, v);
      else if (t.includes("purchase")) orders = Math.max(orders, v);
    }
    const messages = msgStarted > 0 ? msgStarted : msgConnFallback;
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
    const adsetObj = item.adset || {};
    const campObj = item.campaign || {};
    const adEff = String(item.effective_status || "PAUSED").toUpperCase();
    const adsetEff = String(adsetObj.effective_status || "ACTIVE").toUpperCase();
    const campEff = String(campObj.effective_status || "ACTIVE").toUpperCase();
    const statuses = [adEff, adsetEff, campEff];
    const isPausedAny = statuses.some((s) => s.includes("PAUSED"));
    const isDoneAny = statuses.some((s) => s === "COMPLETED" || s === "ARCHIVED" || s === "DELETED");
    const isActiveAll = adEff === "ACTIVE" && adsetEff === "ACTIVE" && campEff === "ACTIVE";
    const hasBillingIssue = statuses.some((s) => s === "PENDING_BILLING_INFO");
    const hasDeliveryIssue = statuses.some((s) => s === "WITH_ISSUES");
    let statusKey = "paused";
    let deliveryLabel = "Đang tắt";
    if (isPausedAny) {
      statusKey = "paused";
      deliveryLabel = "Đang tắt";
    } else if (isDoneAny) {
      statusKey = "completed";
      deliveryLabel = "Đã hoàn tất";
    } else if (isActiveAll) {
      statusKey = "active";
      deliveryLabel = "Đang hoạt động";
    } else if (hasBillingIssue) {
      statusKey = "active";
      deliveryLabel = "Lỗi thanh toán";
    } else if (hasDeliveryIssue) {
      statusKey = "active";
      deliveryLabel = "Lỗi thanh toán / Phân phối";
    }
    const lifeB = Math.round(Number(adsetObj.lifetime_budget) || Number(campObj.lifetime_budget) || 0);
    const dailyB = Math.round(Number(adsetObj.daily_budget) || Number(campObj.daily_budget) || 0);
    const adName = item.name || "";
    const adsetName = adsetObj.name || "";
    const campName = campObj.name || "";
    return {
      id: `ad_${item.id}`,
      campaignId: String(item.campaign_id || campObj.id || ""),
      campaignName: campName,
      adsetId: String(item.adset_id || adsetObj.id || ""),
      adsetName,
      adId: String(item.id || ""),
      adName,
      name: adName || adsetName || campName,
      objective: campObj.objective || "",
      attributionSetting: "7 ngày click hoặc 1 ngày xem",
      resultType: campObj.objective || "Kết quả quảng cáo",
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

async function syncSingleProjectData(project, opts = {}) {
  const linkedAcc = getAccountById(project.accountId);
  if (!linkedAcc) {
    return { ok: false, error: `Dự án "${project.name}" chưa được nối với Tài khoản Ads hợp lệ!` };
  }

  const startVal = opts.startDate || document.getElementById("fb-start-date")?.value || project.startDate || getLocalIsoDate();
  const startTimeVal = opts.startTime || document.getElementById("fb-start-time")?.value || project.startTime || "00:00";
  const endVal = opts.endDate || document.getElementById("fb-end-date")?.value || project.endDate || getLocalIsoDate();
  const endTimeVal = opts.endTime || document.getElementById("fb-end-time")?.value || project.endTime || "23:59";
  const cmpStartVal = opts.compareStartDate || document.getElementById("fb-cmp-start-date")?.value || project.compareStartDate || "2026-11-14";
  const cmpEndVal = opts.compareEndDate || document.getElementById("fb-cmp-end-date")?.value || project.compareEndDate || "2026-11-20";

  project.startDate = startVal;
  project.startTime = startTimeVal;
  project.endDate = endVal;
  project.endTime = endTimeVal;
  project.compareStartDate = cmpStartVal;
  project.compareEndDate = cmpEndVal;
  project.dateRange = formatDateTimeRangeLabel(startVal, startTimeVal, endVal, endTimeVal);

  let syncedCampaigns = null;
  let syncedDaily = null;
  let syncErrorMsg = "";

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 18000);
    const res = await fetch("/api/sync-account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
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
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.campaigns)) {
        syncedCampaigns = data.campaigns;
        syncedDaily = data.dailyMetrics || [];
        if (data.refreshedToken) {
          linkedAcc.accessToken = data.refreshedToken;
          linkedAcc.status = "active";
          linkedAcc.health = "healthy";
        }
      } else if (data && data.error) {
        syncErrorMsg = data.error;
      }
    }
  } catch (e) {
    syncErrorMsg =
      e && e.name === "AbortError"
        ? `Quá thời gian chờ (18s) khi kết nối Facebook cho tài khoản ${linkedAcc.id}.`
        : "Không thể kết nối tới backend /api/sync-account.";
  }

  // Only attempt browser-direct Graph API fallback when backend itself had a local network/DNS failure,
  // NOT when Meta Graph API already responded with an OAuth/app error (such as 'Error loading application').
  const isBackendNetworkFailure =
    syncErrorMsg.includes("Không thể kết nối tới backend") ||
    syncErrorMsg.includes("nodename") ||
    syncErrorMsg.includes("URLError") ||
    syncErrorMsg.includes("Không thể kết nối tới Meta Graph API");

  if (syncErrorMsg && isBackendNetworkFailure && (linkedAcc.accessToken || (linkedAcc.rawCredential || "").includes("EAA"))) {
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

  const now = new Date();
  const timeStr = now.toTimeString().slice(0, 5);
  const fullTimeStr = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 8)}`;

  if (syncErrorMsg) {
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
      message: `TK [${linkedAcc.id}] · Dự án [${project.name}]: ${syncErrorMsg}`
    });
    return { ok: false, error: syncErrorMsg };
  }

  if (syncedCampaigns) {
    project.adGroups = syncedCampaigns;
  }
  if (syncedDaily) {
    project.dailyMetrics = syncedDaily;
  }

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

  const totals = computeProjectTotals(project);
  project.lastUpdated = fullTimeStr;
  linkedAcc.lastChecked = fullTimeStr;
  linkedAcc.currentSpend24h = totals.spend;

  if (!Array.isArray(appState.scanSnapshots)) {
    appState.scanSnapshots = [];
  }
  appState.scanSnapshots.unshift({
    id: "snap_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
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

  return { ok: true, totals, timeStr };
}

async function triggerManualDataSync() {
  const targets = getTargetProjectsForToolbarDate();
  if (targets.length === 0) {
    showToast("Chưa có dự án nào! Hãy Thêm tài khoản Ads rồi Tạo dự án trước khi quét.");
    openAddProjectModal();
    return;
  }

  const startVal = document.getElementById("fb-start-date")?.value || getLocalIsoDate();
  const startTimeVal = document.getElementById("fb-start-time")?.value || "00:00";
  const endVal = document.getElementById("fb-end-date")?.value || getLocalIsoDate();
  const endTimeVal = document.getElementById("fb-end-time")?.value || "23:59";
  const labelEl = document.getElementById("active-date-range-label");
  if (labelEl) labelEl.textContent = formatDateTimeRangeLabel(startVal, startTimeVal, endVal, endTimeVal);

  const btn = document.getElementById("btn-manual-sync");
  const origBtnHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.classList.add("spinning");
    btn.disabled = true;
  }

  let okCount = 0;
  let lastError = "";
  let failedProjects = [];
  let totalSpendSynced = 0;
  let totalMsgSynced = 0;
  let lastTimeStr = "";

  for (let i = 0; i < targets.length; i++) {
    const proj = targets[i];
    if (btn) {
      btn.innerHTML = `<span>⏳ Đang quét ${i + 1}/${targets.length}: ${escapeHtml(proj.name)}...</span>`;
    }
    const res = await syncSingleProjectData(proj);
    if (res.ok) {
      okCount += 1;
      totalSpendSynced += res.totals.spend;
      totalMsgSynced += res.totals.messages;
      lastTimeStr = res.timeStr;
    } else {
      lastError = res.error;
      failedProjects.push(proj.name);
    }
    // Gentle pacing between projects in bulk scan to avoid Meta Graph API code 4 rate-limit bursts
    if (i < targets.length - 1) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  if (btn) {
    btn.classList.remove("spinning");
    btn.disabled = false;
    btn.innerHTML = origBtnHtml;
  }

  // Reset status filter if it hides synced rows
  const statusFilterEl = document.getElementById("table-status-filter");
  if (statusFilterEl && statusFilterEl.value === "active") {
    const anyActive = targets.some((p) => (p.adGroups || []).some((g) => g.status === "active"));
    const anyRows = targets.some((p) => (p.adGroups || []).length > 0);
    if (!anyActive && anyRows) {
      statusFilterEl.value = "all";
    }
  }

  const lastSyncLabel = document.getElementById("last-sync-label");
  if (lastSyncLabel && lastTimeStr) lastSyncLabel.textContent = lastTimeStr;

  loadProjectIntoEditor();
  persistState();
  renderAll();

  if (okCount === 0 && lastError) {
    showToast(lastError);
  } else if (targets.length > 1) {
    const failNote =
      failedProjects.length > 0
        ? ` · ⚠️ Lỗi ${failedProjects.length} dự án (${failedProjects.slice(0, 3).join(", ")}${failedProjects.length > 3 ? "..." : ""}): xem Nhật ký bên dưới`
        : "";
    showToast(`Đã quét ${okCount}/${targets.length} dự án: Tổng chi ${fmtVN(totalSpendSynced)}đ · ${fmtVN(totalMsgSynced)} tin nhắn${failNote}`);
  } else {
    const p = targets[0];
    const t = computeProjectTotals(p);
    showToast(`Đã quét dự án ${p.name} (${p.dateRange}): Chi phí ${fmtVN(t.spend)}đ · GMV ${fmtVN(t.gmv)}đ · ${fmtVN(t.messages)} tin nhắn`);
  }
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
  renderBatchReportsView();
  renderArchivesView();
}

/* ==========================================================================
   VIEW 1: MONITOR DASHBOARD & EXPANDED METRICS TABLE
   ========================================================================== */

function renderMonitorDashboard() {
  const ctx = getMonitorViewContext();
  const emptyStateEl = document.getElementById("monitor-empty-state");
  const activeContentEl = document.getElementById("monitor-active-content");

  if (!ctx) {
    if (emptyStateEl) emptyStateEl.style.display = "block";
    if (activeContentEl) activeContentEl.style.display = "none";
    return;
  }

  if (emptyStateEl) emptyStateEl.style.display = "none";
  if (activeContentEl) activeContentEl.style.display = "block";

  const { isAll, project, projects, adGroups, totals } = ctx;
  const prev = ctx.prevMetrics || {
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
    titleEl.textContent = isAll
      ? `Tổng hợp Toàn bộ Hệ thống (${projects.length} dự án · ${(appState.accounts || []).length} tài khoản Ads)`
      : `Dự án: ${project.name} (${project.dateRange})`;
  }

  const badgeEl = document.getElementById("monitor-linked-account-badge");
  if (badgeEl) {
    if (isAll) {
      badgeEl.innerHTML = `<span class="pulse-dot"></span><span>Chế độ: <strong>Xem Tổng tất cả ${projects.length} dự án</strong></span>`;
    } else {
      const linkedAcc = getAccountById(project.accountId);
      if (linkedAcc) {
        const authLabel = linkedAcc.authMethod === "cookie" ? "Cookie Session" : "OAuth Token";
        badgeEl.innerHTML = `<span class="pulse-dot"></span><span>Nối TK: <strong>${escapeHtml(linkedAcc.name)}</strong> (${escapeHtml(linkedAcc.id)} · ${authLabel})</span>`;
      } else {
        badgeEl.innerHTML = `<span>⚠️ Chưa nối tài khoản Ads</span>`;
      }
    }
  }

  const draftBadge = document.getElementById("monitor-draft-badge");
  if (draftBadge) {
    draftBadge.textContent = isAll
      ? `Tổng cộng: ${adGroups.length} chiến dịch`
      : `Bản nháp: ${project.DraftStatus || "Mới"}`;
  }

  const kpiSecLabel = document.getElementById("monitor-kpi-section-label");
  if (kpiSecLabel) {
    kpiSecLabel.textContent = isAll
      ? `CHỈ SỐ TỔNG HỢP TOÀN BỘ (${projects.length} DỰ ÁN) & BÁO CÁO BIỂU ĐỒ TRỰC QUAN`
      : `CHỈ SỐ TỔNG HỢP CỦA DỰ ÁN [${project.name}] & BÁO CÁO BIỂU ĐỒ TRỰC QUAN`;
  }

  const tableHeading = document.getElementById("general-table-heading");
  if (tableHeading) {
    tableHeading.textContent = isAll
      ? `Bảng dữ liệu chung — Xem Tổng tất cả ${projects.length} Dự án (${adGroups.length} chiến dịch · Chỉ đọc)`
      : `Bảng dữ liệu chung — Dự án: ${project.name} (${adGroups.length} chiến dịch · Chỉ đọc)`;
  }

  // Render All-Projects Summary Breakdown Card when in Xem Tổng mode
  const allSummaryCard = document.getElementById("all-projects-summary-card");
  const allSummaryTbody = document.getElementById("all-projects-summary-tbody");
  const allSummaryBadge = document.getElementById("all-projects-summary-badge");
  if (allSummaryCard) {
    allSummaryCard.style.display = isAll ? "block" : "none";
  }
  if (isAll && allSummaryTbody) {
    if (allSummaryBadge) {
      allSummaryBadge.textContent = `${projects.length} dự án · Tổng chi: ${fmtVN(totals.spend)}đ`;
    }
    allSummaryTbody.innerHTML = projects
      .map((p) => {
        const filteredRows = filterAdGroupsByMonitorActivity(rollupAdGroupsByAdSet(p.adGroups || []));
        const pt = computeTotalsFromAdGroups(filteredRows);
        const acc = getAccountById(p.accountId);
        return `
        <tr>
          <td style="font-weight: 600; color: var(--color-ink-black);">
            <button type="button" class="project-chip-btn" onclick="onSelectMonitorScope('${escapeHtml(p.id)}')" title="Nhấn để lọc xem riêng dự án ${escapeHtml(p.name)}">
              📁 ${escapeHtml(p.name)}
            </button>
          </td>
          <td style="font-size: 12px; color: var(--color-warm-gray);">
            ${escapeHtml(acc ? `${acc.name} (${acc.id})` : p.accountId)}
          </td>
          <td class="text-right">${filteredRows.length}</td>
          <td class="text-right" style="font-weight: 500;">${fmtVN(pt.messages)}</td>
          <td class="text-right" style="font-weight: 500;">${fmtVN(pt.gmv)}đ <span style="font-size:11px; color:var(--color-warm-gray);">(${pt.roas}x)</span></td>
          <td class="text-right">${fmtVN(pt.engagement)}</td>
          <td class="text-right">${fmtVN(pt.reach)}</td>
          <td class="text-right">${pt.avgCpc > 0 ? `${fmtVN(pt.avgCpc)}đ` : "—"}</td>
          <td class="text-right" style="font-weight: 600;">${fmtVN(pt.spend)}đ</td>
          <td class="text-right">
            <div style="display: inline-flex; gap: 6px;">
              <button type="button" class="btn-ghost btn-sm" onclick="onSelectMonitorScope('${escapeHtml(p.id)}')">
                Xem riêng
              </button>
              <button type="button" class="btn-outline-cyan btn-sm" onclick="openReportPickerModal('${escapeHtml(p.id)}')">
                📄 Báo cáo
              </button>
            </div>
          </td>
        </tr>
      `;
      })
      .join("");
  }

  // 6 KPI Cards including GMV (ROAS) and CPC
  const kpiGrid = document.getElementById("monitor-kpi-grid");
  if (kpiGrid) {
    const cards = [
      {
        label: isAll ? "TỔNG CHI PHÍ TOÀN HỆ THỐNG" : "CHI PHÍ ĐÃ CHẠY",
        value: `${fmtVN(totals.spend)}đ`,
        subLeft: `Kỳ trước: ${fmtVN(prev.spend)}đ`,
        subRight: `CPM: ${fmtVN(totals.avgCpm)}đ`,
        badge: buildDeltaBadge(totals.spend, prev.spend)
      },
      {
        label: isAll ? "TỔNG DOANH THU (GMV)" : "DOANH THU (GMV)",
        value: `${fmtVN(totals.gmv)}đ`,
        subLeft: `ROAS: ${totals.roas}x`,
        subRight: `Đơn: ${fmtVN(totals.orders)}`,
        badge: buildDeltaBadge(totals.gmv, prev.gmv || totals.gmv)
      },
      {
        label: isAll ? "TỔNG TIN NHẮN (KẾT QUẢ)" : "TIN NHẮN (KẾT QUẢ)",
        value: fmtVN(totals.messages),
        subLeft: `CP/KQ: ${fmtVN(totals.cpr)}đ`,
        subRight: `Kỳ trước: ${fmtVN(prev.messages)}`,
        badge: buildDeltaBadge(totals.messages, prev.messages)
      },
      {
        label: isAll ? "TỔNG TƯƠNG TÁC BÀI VIẾT" : "TƯƠNG TÁC BÀI VIẾT",
        value: fmtVN(totals.engagement),
        subLeft: `CTR: ${totals.avgCtr}%`,
        subRight: `Kỳ trước: ${fmtVN(prev.engagement)}`,
        badge: buildDeltaBadge(totals.engagement, prev.engagement)
      },
      {
        label: isAll ? "TỔNG TIẾP CẬN (REACH)" : "TIẾP CẬN (REACH)",
        value: fmtVN(totals.reach),
        subLeft: `Tần suất: ${totals.reach > 0 ? (totals.impressions / totals.reach).toFixed(2) : "1.00"}`,
        subRight: `Kỳ trước: ${fmtVN(prev.reach)}`,
        badge: buildDeltaBadge(totals.reach, prev.reach)
      },
      {
        label: isAll ? "TỔNG HIỂN THỊ & CPC TB" : "HIỂN THỊ & CPC TB",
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
        ${isAll ? `<th>Dự án / TK Ads</th>` : ""}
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

  const filteredGroups = adGroups.filter((ag) => {
    if (statusFilter === "active") {
      if (!isActiveCampaignRow(ag)) return false;
    } else if (statusFilter !== "all" && ag.status !== statusFilter) {
      return false;
    }
    if (searchQuery) {
      const childHay = (ag._childAdNames || []).join(" ");
      const hay = `${ag._projectName || ""} ${ag._accountName || ""} ${ag.campaignName || ""} ${ag.adsetName || ""} ${ag.name || ""} ${childHay}`.toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("monitor-adgroups-tbody");
  if (tbody) {
    if (filteredGroups.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="${isAll ? 18 : 17}" class="text-center" style="padding: 28px; color: var(--color-warm-gray);">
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
              isAll
                ? `<td style="min-width: 145px;">
                    <button type="button" class="project-chip-btn" onclick="onSelectMonitorScope('${escapeHtml(ag._projectId)}')" title="Nhấn để xem riêng dự án ${escapeHtml(ag._projectName)}">
                      📁 ${escapeHtml(ag._projectName)}
                    </button>
                    <div style="font-size: 10.5px; color: var(--color-warm-gray); margin-top: 3px;">${escapeHtml(ag._accountName || ag._accountId)}</div>
                   </td>`
                : ""
            }
            ${
              visibleCols.campaign
                ? `<td style="min-width: 185px; font-weight: 500; color: var(--color-ink-black);">
                    ${escapeHtml(ag.campaignName || "—")}
                   </td>`
                : ""
            }
            <td style="min-width: 210px; font-weight: 500; color: var(--color-ink-black);">
              <div>📁 ${escapeHtml(ag.adsetName || ag.name || "—")}</div>
              ${
                Array.isArray(ag._childAdNames) && ag._childAdNames.length > 0
                  ? `<div style="font-size: 11px; color: var(--color-warm-gray); font-weight: 400; margin-top: 2px;">📄 ${ag._childAdNames.length} bài QC: ${escapeHtml(ag._childAdNames.slice(0, 2).join(", "))}${ag._childAdNames.length > 2 ? "..." : ""}</div>`
                  : (ag.adsetName && ag.adName && ag.adsetName !== ag.adName
                      ? `<div style="font-size: 11px; color: var(--color-warm-gray); font-weight: 400; margin-top: 2px;">📄 ${escapeHtml(ag.adName)}</div>`
                      : "")
              }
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
              <input type="checkbox" ${isIncluded ? "checked" : ""} onchange="toggleAdGroupInclude(decodeURIComponent('${encodeJsAttrArg(ag._adsetKey || ag.id)}'), this.checked, decodeURIComponent('${encodeJsAttrArg(ag._projectId)}'))" title="Tích chọn để đưa nhóm quảng cáo này vào bảng Trang 1 PDF" />
            </td>
          </tr>
        `;
        })
        .join("");
    }
  }

  // Render Table Footer Summary Row
  const totalBudget = adGroups.reduce((sum, g) => sum + (Number(g.budget) || 0), 0);
  const tfoot = document.getElementById("monitor-adgroups-tfoot");
  if (tfoot) {
    tfoot.innerHTML = `
      <tr>
        <td>${isAll ? `Tổng ${projects.length} dự án · ${adGroups.length} chiến dịch` : `Kết quả từ ${adGroups.length} chiến dịch (${totals.groups.length} nhóm in PDF)`}</td>
        ${isAll ? `<td>${projects.length} dự án</td>` : ""}
        ${visibleCols.campaign ? `<td>—</td>` : ""}
        <td>Kỳ: ${escapeHtml(ctx.dateRange)}</td>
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
    for (const ag of adGroups) {
      const baseName = ag.campaignName || "Chưa phân loại chiến dịch";
      const cName = isAll ? `[${ag._projectName}] ${baseName}` : baseName;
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

  // Render Positive / Negative Campaign Radar (respects active monitorScope: All Projects or Specific Project) & Visual SVG Charts
  renderMultiProjectRadar(ctx);
  renderVisualCharts(ctx);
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

function renderMultiProjectRadar(ctx = null) {
  const posContainer = document.getElementById("positive-campaigns-list");
  const negContainer = document.getElementById("negative-campaigns-list");
  const tickerStrip = document.getElementById("global-stock-ticker-strip");
  const posCountEl = document.getElementById("positive-camps-count");
  const negCountEl = document.getElementById("negative-camps-count");
  const posCaptionEl = document.getElementById("radar-positive-caption");
  const negCaptionEl = document.getElementById("radar-negative-caption");
  if (!posContainer || !negContainer) return;

  const activeCtx = ctx || getMonitorViewContext();
  const isAll = !activeCtx || activeCtx.isAll;
  const scopedProjects = activeCtx ? activeCtx.projects : (appState.projects || []);
  const scopeLabel = isAll
    ? `TOÀN HỆ THỐNG (${scopedProjects.length} DỰ ÁN)`
    : `DỰ ÁN: ${activeCtx.project?.name || ""}`;

  const filterSuffix = monitorActivityFilter === "active_only" ? " · CHỈ CAMP ĐANG HOẠT ĐỘNG" : "";

  if (posCaptionEl) {
    posCaptionEl.textContent = isAll
      ? `BẢNG ĐIỆN TỬ TOÀN HỆ THỐNG (GOM TẤT CẢ ${scopedProjects.length} DỰ ÁN${filterSuffix}) · MÃ TĂNG TRƯỞNG XANH`
      : `TÌNH HÌNH CHIẾN DỊCH DỰ ÁN [${activeCtx.project?.name || ""}]${filterSuffix} · MÃ TĂNG TRƯỞNG XANH`;
  }
  if (negCaptionEl) {
    negCaptionEl.textContent = isAll
      ? `BẢNG ĐIỆN TỬ TOÀN HỆ THỐNG (GOM TẤT CẢ ${scopedProjects.length} DỰ ÁN${filterSuffix}) · MÃ CẢNH BÁO ĐỎ`
      : `TÌNH HÌNH CHIẾN DỊCH DỰ ÁN [${activeCtx.project?.name || ""}]${filterSuffix} · MÃ CẢNH BÁO ĐỎ`;
  }

  const positiveItems = [];
  const negativeItems = [];
  const allTickerItems = [];

  for (const proj of scopedProjects) {
    const acc = getAccountById(proj.accountId);
    const accLabel = acc ? `${acc.name} (${acc.id})` : proj.accountId;
    const rolledAdSets = rollupAdGroupsByAdSet(proj.adGroups || [], {
      id: proj.id,
      name: proj.name,
      accountId: proj.accountId,
      accountName: acc ? acc.name : proj.accountId
    });
    const scopedAdGroups = filterAdGroupsByMonitorActivity(rolledAdSets);
    const projTotals = computeTotalsFromAdGroups(scopedAdGroups);
    const avgCpr = projTotals.cpr || 50000;

    for (let idx = 0; idx < scopedAdGroups.length; idx++) {
      const ag = scopedAdGroups[idx];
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
      const codeSymbol = `${(proj.name || "PRJ").slice(0, 4).toUpperCase()}-N${idx + 1}`;
      const displayAdSetName = ag.adsetName || ag.name || ag.campaignName || "—";

      // 1. Check Positive Criteria (Works for Messages/GMV, Post Engagement, and Brand Awareness objectives)
      let isPositive = false;
      let posHighlight = "";

      if (spend > 0) {
        if (messages >= 1 || gmv > 0) {
          if (cpr === 0 || cpr <= avgCpr * 1.35 || Number(roas) >= 3) {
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
          campaignName: ag.campaignName || "",
          adsetName: displayAdSetName,
          name: displayAdSetName,
          delivery: ag.delivery,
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

      // 2. Check Negative Criteria (High CPC, Low CTR, High Spend 0 Results, Expensive CPR, or 0 Spend Paused/Stuck)
      let negReason = "";
      let severity = "medium";

      if (spend === 0) {
        negReason = `▼ 0đ chi tiêu (${ag.delivery}) · Kẹt/Tắt phân phối`;
        severity = "low";
      } else if (cpr > avgCpr * 1.35) {
        negReason = `▼ CP/KQ cao (${fmtVN(cpr)}đ/mess · +${fmtVN(messages)} tin nhắn)`;
        severity = "high";
      } else if (cpc >= 5000 || (ctr > 0 && ctr < 0.25)) {
        negReason = `▼ CPC đắt (${fmtVN(cpc)}đ) · CTR thấp ${String(ctr).replace(".", ",")}% (${fmtVN(engagement)} TT)`;
        severity = "high";
      } else if (messages === 0 && gmv === 0) {
        negReason = `▼ Đã chi ${fmtVN(spend)}đ nhưng chưa ra tin nhắn (${fmtVN(engagement)} TT)`;
        severity = spend > 50000 ? "high" : "medium";
      }

      if (negReason) {
        const entry = {
          codeSymbol,
          projectId: proj.id,
          projectName: proj.name,
          accountLabel: accLabel,
          campaignName: ag.campaignName || "",
          adsetName: displayAdSetName,
          name: displayAdSetName,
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
  // Sort ticker strip so active/positive and highest-spend items show first (instead of 0đ paused camps)
  allTickerItems.sort((a, b) => {
    if (a.isUp !== b.isUp) return a.isUp ? -1 : 1;
    return (b.spend || 0) - (a.spend || 0);
  });

  if (posCountEl) posCountEl.textContent = `▲ ${positiveItems.length} mã xanh (Tốt)`;
  if (negCountEl) negCountEl.textContent = `▼ ${negativeItems.length} mã đỏ (Cảnh báo)`;

  // Render Top Stock Exchange Ticker Strip
  if (tickerStrip) {
    if (allTickerItems.length === 0) {
      tickerStrip.innerHTML = `
        <span style="font-size: 12px; color: #a8a29e;">
          📈 SÀN CHỨNG KHOÁN ADS (${escapeHtml(scopeLabel)}): Chưa có dữ liệu chiến dịch. Nhấn <strong>Cập nhật (Quét dữ liệu mới)</strong> để quét dữ liệu.
        </span>
      `;
    } else {
      const summaryHeader = `
        <div style="display: inline-flex; align-items: center; gap: 8px; padding-right: 12px; border-right: 1px solid rgba(255,255,255,0.2);">
          <span style="font-size: 11px; font-weight: 700; color: #3ba6f1;">LIVE ADS · ${escapeHtml(isAll ? "TẤT CẢ DỰ ÁN" : (activeCtx.project?.name || ""))}</span>
          <span class="stock-up">▲ ${positiveItems.length} Xanh</span>
          <span class="stock-down">▼ ${negativeItems.length} Đỏ</span>
        </div>
      `;
      const chips = allTickerItems
        .map(
          (t) => `
        <div class="stock-ticker-item" onclick="onSelectProject('${escapeHtml(t.projectId)}')">
          <span class="stock-symbol">${escapeHtml(t.codeSymbol)}</span>
          <span style="color: #e7e5e4; max-width: 170px; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(t.name || t.campaignName)}</span>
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
          Chưa có chiến dịch nào đạt chỉ số tích cực ${isAll ? "trên toàn hệ thống" : `trong dự án ${escapeHtml(activeCtx.project?.name || "")}`}.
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
        <td style="font-weight: 600; color: var(--color-ink-black); max-width: 240px;">
          <div>${escapeHtml(item.name || item.campaignName)}</div>
          ${
            item.campaignName && item.campaignName !== item.name
              ? `<div style="font-size: 11px; font-weight: 400; color: var(--color-warm-gray); margin-top: 2px;">Chiến dịch: ${escapeHtml(item.campaignName)}</div>`
              : ""
          }
          ${
            item.delivery && String(item.delivery).toLowerCase().includes("lỗi")
              ? `<div style="font-size: 10.5px; font-weight: 500; color: #d97706; margin-top: 2px;">⚠ ${escapeHtml(item.delivery)}</div>`
              : ""
          }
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
          Không có chiến dịch tiêu cực nào ${isAll ? "trên toàn hệ thống" : `trong dự án ${escapeHtml(activeCtx.project?.name || "")}`}.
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
        <td style="font-weight: 600; color: var(--color-ink-black); max-width: 240px;">
          <div>${escapeHtml(item.name || item.campaignName)}</div>
          ${
            item.campaignName && item.campaignName !== item.name
              ? `<div style="font-size: 11px; font-weight: 400; color: var(--color-warm-gray); margin-top: 2px;">Chiến dịch: ${escapeHtml(item.campaignName)}</div>`
              : ""
          }
          ${
            item.delivery && String(item.delivery).toLowerCase().includes("lỗi")
              ? `<div style="font-size: 10.5px; font-weight: 500; color: #d97706; margin-top: 2px;">⚠ ${escapeHtml(item.delivery)}</div>`
              : ""
          }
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
  const ctx = getMonitorViewContext();
  if (ctx) {
    renderVisualCharts(ctx);
  }
}

function renderVisualCharts(ctx) {
  const container = document.getElementById("visual-charts-container");
  if (!container || !ctx) return;

  const { isAll, adGroups, dailyMetrics, totals, dateRange, compareStartDate, compareEndDate } = ctx;
  const activeCamps = (adGroups || []).filter(
    (g) => Number(g.spend) > 0 || Number(g.reach) > 0 || Number(g.budget) > 0
  );

  if (currentChartMode === "campaign") {
    const maxSpend = Math.max(...activeCamps.map((g) => Number(g.spend) || 1), 1);
    const barsHtml = activeCamps
      .slice(0, 10)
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
        const baseLabel = g.adsetName || g.name || g.campaignName || "";
        const rawLabel = isAll ? `[${g._projectName}] ${baseLabel}` : baseLabel;
        const shortName = rawLabel.slice(0, 42);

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

    const maxEng = Math.max(...activeCamps.map((g) => Number(g.engagement) || 1), 10);
    const colsHtml = activeCamps
      .slice(0, 8)
      .map((g) => {
        const eng = Number(g.engagement) || 0;
        const ctr = Number(g.ctr) || 0;
        const hPct = eng > 0 ? Math.max(10, Math.round((eng / maxEng) * 100)) : 4;
        const isGood = eng >= 18 || ctr >= 2.0;
        const colColor = isGood ? "var(--color-positive-green)" : (eng > 0 ? "var(--color-negative-red)" : "var(--color-stone-muted)");
        const label = (g.adsetName || g.name || g.campaignName || "").slice(0, 13);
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
          1A. Biểu đồ Chi phí &amp; Hiệu quả CPC ${isAll ? "(Tổng toàn bộ Dự án)" : "theo từng Chiến dịch"} (Xanh = Tối ưu · Đỏ = CPC đắt)
        </div>
        ${barsHtml || `<div style="color:var(--color-warm-gray); font-size:12.5px;">Chưa có dữ liệu chiến dịch.</div>`}
      </div>
      <div style="padding: 14px; border: 1px solid var(--color-stone-border); border-radius: 10px; display: flex; flex-direction: column; justify-content: space-between;">
        <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 12px;">
          1B. Biểu đồ Lượt Tương tác &amp; Tỷ lệ CTR (%) ${isAll ? "(Tổng toàn bộ Dự án)" : "giữa các Chiến dịch"}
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
    for (const d of dailyMetrics || []) {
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
          Trong kỳ <strong>${escapeHtml(dateRange)}</strong> không có ngày nào phát sinh chi tiêu. Hãy chọn mốc <strong>Toàn thời gian</strong> và nhấn <strong>Cập nhật</strong> để xem biểu đồ diễn biến theo từng ngày.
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
          2A. Biểu đồ Chi phí Quảng cáo theo từng Ngày (${escapeHtml(dateRange)})
        </div>
        <div style="display: flex; align-items: flex-end; justify-content: space-around; gap: 4px; overflow-x: auto;">${spendCols}</div>
      </div>
      <div style="padding: 14px; border: 1px solid var(--color-stone-border); border-radius: 10px;">
        <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 12px;">
          2B. Biểu đồ Lượt Tiếp cận (Reach) &amp; Tương tác theo từng Ngày (${escapeHtml(dateRange)})
        </div>
        <div style="display: flex; align-items: flex-end; justify-content: space-around; gap: 4px; overflow-x: auto;">${reachCols}</div>
      </div>
    `;
    return;
  }

  const prev = ctx.prevMetrics || { spend: 0, gmv: 0, messages: 0, reach: 0, engagement: 0 };
  const cmpRangeLabel = `${formatIsoToVNDate(compareStartDate || "")} – ${formatIsoToVNDate(compareEndDate || "")}`;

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
        Đối chiếu Hiệu suất Tài chính: Kỳ này (${escapeHtml(dateRange)}) vs Kỳ so sánh (${escapeHtml(cmpRangeLabel)})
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

function toggleAdGroupInclude(agIdOrKey, checked, projectId = "") {
  const project = projectId
    ? (appState.projects || []).find((p) => p.id === projectId)
    : getCurrentProject();
  if (!project) return;
  let matched = false;
  for (const g of project.adGroups || []) {
    if (
      g.id === agIdOrKey ||
      getAdItemAdSetKey(g) === agIdOrKey ||
      (g.adsetId && `adset_${g.adsetId}` === agIdOrKey)
    ) {
      g.includeInReport = checked;
      matched = true;
    }
  }
  if (!matched) return;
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
      if (data.refreshedToken) {
        acc.accessToken = data.refreshedToken;
      }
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
  const rawToken = document.getElementById("renew-token-input").value.trim();
  const tokenMatch = rawToken.match(/EAA[A-Za-z0-9_-]{25,}/);
  const newToken = tokenMatch ? tokenMatch[0] : rawToken;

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
  // Always sync acc.accessToken (clearing it if user emptied the input so Cookie can auto-extract EAAG)
  acc.accessToken = newToken;
  if (newToken && !newCookie) {
    acc.authMethod = "oauth";
    acc.cookiePreview = newToken.slice(0, 24) + "...";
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
  if (appState.projects.length === 0) {
    monitorScope = "";
  } else if (monitorScope === projId) {
    monitorScope = "__ALL__";
  }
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
  const projSel = document.getElementById("edit-report-project-select");
  const titleInput = document.getElementById("edit-report-title");
  const startDateInput = document.getElementById("edit-start-date");
  const startTimeInput = document.getElementById("edit-start-time");
  const endDateInput = document.getElementById("edit-end-date");
  const endTimeInput = document.getElementById("edit-end-time");
  const genDateInput = document.getElementById("edit-report-gen-date");
  const genTimeInput = document.getElementById("edit-report-gen-time");
  const datesInput = document.getElementById("edit-report-dates");
  const accSelect = document.getElementById("edit-linked-account");
  const vatInput = document.getElementById("edit-vat-note");
  const kqInput = document.getElementById("edit-eval-ketqua");
  const dgInput = document.getElementById("edit-eval-danhgia");
  const tuInput = document.getElementById("edit-eval-toiuu");

  if (!project) {
    if (titleInput) titleInput.value = "";
    if (startDateInput) startDateInput.value = "";
    if (startTimeInput) startTimeInput.value = "00:00";
    if (endDateInput) endDateInput.value = "";
    if (endTimeInput) endTimeInput.value = "23:59";
    if (genDateInput) genDateInput.value = getLocalIsoDate();
    if (genTimeInput) genTimeInput.value = getLocalTimeHM();
    if (datesInput) datesInput.value = "";
    if (vatInput) vatInput.value = "Chi phí quảng cáo chưa gồm VAT 10%.";
    if (kqInput) kqInput.value = "";
    if (dgInput) dgInput.value = "";
    if (tuInput) tuInput.value = "";
    return;
  }

  if (projSel) projSel.value = project.id;
  if (titleInput) titleInput.value = project.reportTitle || "";
  if (startDateInput) startDateInput.value = project.startDate || getLocalIsoDate();
  if (startTimeInput) startTimeInput.value = project.startTime || "00:00";
  if (endDateInput) endDateInput.value = project.endDate || getLocalIsoDate();
  if (endTimeInput) endTimeInput.value = project.endTime || "23:59";
  if (genDateInput) genDateInput.value = project.reportDate || getLocalIsoDate();
  if (genTimeInput) genTimeInput.value = project.reportTime || getLocalTimeHM();
  if (datesInput) datesInput.value = project.dateRange || "";
  if (accSelect) accSelect.value = project.accountId || "";
  if (vatInput) vatInput.value = project.vatNote || "Chi phí quảng cáo chưa gồm VAT 10%.";
  if (kqInput) kqInput.value = project.evaluation?.ketQua || "";
  if (dgInput) dgInput.value = project.evaluation?.danhGia || "";
  if (tuInput) tuInput.value = project.evaluation?.toiUu || "";
}

function setNowForEditorReportTime() {
  const genDateInput = document.getElementById("edit-report-gen-date");
  const genTimeInput = document.getElementById("edit-report-gen-time");
  if (genDateInput) genDateInput.value = getLocalIsoDate();
  if (genTimeInput) genTimeInput.value = getLocalTimeHM();
  liveUpdatePreviewFromEditor();
}

function onReportDateTimeChange() {
  const project = getCurrentProject();
  if (!project) return;
  const sDate = document.getElementById("edit-start-date")?.value || project.startDate || getLocalIsoDate();
  const sTime = document.getElementById("edit-start-time")?.value || "00:00";
  const eDate = document.getElementById("edit-end-date")?.value || project.endDate || getLocalIsoDate();
  const eTime = document.getElementById("edit-end-time")?.value || "23:59";

  project.startDate = sDate;
  project.startTime = sTime;
  project.endDate = eDate;
  project.endTime = eTime;
  project.datePreset = "custom";
  const formatted = formatDateTimeRangeLabel(sDate, sTime, eDate, eTime);
  project.dateRange = formatted;

  const datesInput = document.getElementById("edit-report-dates");
  if (datesInput) datesInput.value = formatted;

  // Keep top toolbar date/time inputs in sync
  const fbStart = document.getElementById("fb-start-date");
  const fbStartTime = document.getElementById("fb-start-time");
  const fbEnd = document.getElementById("fb-end-date");
  const fbEndTime = document.getElementById("fb-end-time");
  if (fbStart) fbStart.value = sDate;
  if (fbStartTime) fbStartTime.value = sTime;
  if (fbEnd) fbEnd.value = eDate;
  if (fbEndTime) fbEndTime.value = eTime;

  liveUpdatePreviewFromEditor();
}

function liveUpdatePreviewFromEditor() {
  const project = getCurrentProject();
  if (!project) return;

  project.reportTitle = document.getElementById("edit-report-title")?.value || project.reportTitle;
  project.dateRange = document.getElementById("edit-report-dates")?.value || project.dateRange;
  project.accountId = document.getElementById("edit-linked-account")?.value || project.accountId;
  project.vatNote = document.getElementById("edit-vat-note")?.value || project.vatNote;
  project.startDate = document.getElementById("edit-start-date")?.value || project.startDate;
  project.startTime = document.getElementById("edit-start-time")?.value || project.startTime || "00:00";
  project.endDate = document.getElementById("edit-end-date")?.value || project.endDate;
  project.endTime = document.getElementById("edit-end-time")?.value || project.endTime || "23:59";
  project.reportDate = document.getElementById("edit-report-gen-date")?.value || project.reportDate || getLocalIsoDate();
  project.reportTime = document.getElementById("edit-report-gen-time")?.value || project.reportTime || getLocalTimeHM();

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

function generateAutoEvaluationObj(adGroups, totals) {
  const included = totals.groups || adGroups || [];
  const sortedByMessages = [...included].sort((a, b) => (b.messages || 0) - (a.messages || 0));
  const sortedByEngagement = [...included].sort((a, b) => (b.engagement || 0) - (a.engagement || 0));
  const bestMsgGroup = sortedByMessages[0];
  const bestEngGroup = sortedByEngagement[0];

  const ketQua =
    totals.messages > 0
      ? `Đạt ${fmtVN(totals.messages)} tin nhắn với tổng chi phí ${fmtVN(totals.spend)}đ (CP/KQ TB ${fmtVN(totals.cpr)}đ/tin nhắn${totals.gmv > 0 ? `, GMV ${fmtVN(totals.gmv)}đ, ROAS ${totals.roas}x` : ""}, tiếp cận ${fmtVN(totals.reach)}).`
      : `Chi tiêu ${fmtVN(totals.spend)}đ, đạt ${fmtVN(totals.reach)} tiếp cận, ${fmtVN(totals.impressions)} hiển thị và ${fmtVN(totals.engagement)} tương tác (CPC TB ${fmtVN(totals.avgCpc)}đ, CTR ${totals.avgCtr}%).`;

  let danhGia = "Chưa có dữ liệu nhóm quảng cáo trong kỳ.";
  if (bestMsgGroup && (bestMsgGroup.messages || 0) > 0) {
    const bestCpr = Math.round((bestMsgGroup.spend || 0) / bestMsgGroup.messages);
    danhGia = `Nhóm “${bestMsgGroup.name}” hiệu quả nhất với ${fmtVN(bestMsgGroup.messages)} tin nhắn (CP/KQ ${fmtVN(bestCpr)}đ).`;
  } else if (bestEngGroup && (bestEngGroup.spend || 0) > 0) {
    danhGia = `Nhóm “${bestEngGroup.name}” dẫn đầu với ${fmtVN(bestEngGroup.engagement)} tương tác và ${fmtVN(bestEngGroup.reach)} tiếp cận (CTR ${bestEngGroup.ctr || 0}%).`;
  }

  const toiUu =
    totals.messages > 0
      ? "Tắt các nhóm quảng cáo CPC/CP-KQ cao không ra tin nhắn; tập trung và tăng ngân sách vào các nhóm ra tin nhắn rẻ nhất."
      : "Tối ưu lại nội dung/hình ảnh bài chạy, kiểm tra mục tiêu chiến dịch và tắt các nhóm CPC cao / CTR thấp.";

  return { ketQua, danhGia, toiUu };
}

function getReportSelectedAdGroups(adGroups, onlyActiveAds = true) {
  return (adGroups || []).filter((g) => {
    if (g.includeInReport === false) return false;
    if (onlyActiveAds && !isActiveCampaignRow(g)) return false;
    return true;
  });
}

function getSingleReportOnlyActiveFlag() {
  const el = document.getElementById("toggle-pdf-active-only");
  return el ? el.checked : true;
}

function getSingleReportRowLevel() {
  const el = document.getElementById("toggle-pdf-row-level");
  return el && el.value === "ad" ? "ad" : "adset";
}

function onChangeSingleReportRowLevel() {
  renderReportPreview();
}

function onTogglePdfActiveOnly() {
  renderReportCampaignSelector();
  renderReportPreview();
}

function normKeyPart(val) {
  return String(val || "").trim().toLowerCase();
}

function getAdItemCampaignKey(g) {
  return String(g?.campaignId || g?.campaignName || "__NO_CAMP__");
}

function getAdItemAdSetKey(g) {
  return `${getAdItemCampaignKey(g)}::${String(g?.adsetId || g?.adsetName || g?.name || "__NO_ADSET__")}`;
}

function getAdItemAdSetName(g) {
  return String(g?.adsetName || g?.name || g?.campaignName || "—");
}

function getAdItemDisplayName(g) {
  return String(g?.adName || g?.name || g?.adsetName || g?.campaignName || "—");
}

function buildThreeTierPickerTree(adGroups, searchQuery = "") {
  const q = normKeyPart(searchQuery);
  const campMap = new Map();

  for (const g of adGroups || []) {
    const cName = String(g.campaignName || "Chưa phân loại chiến dịch");
    const cKey = getAdItemCampaignKey(g);
    const asName = getAdItemAdSetName(g);
    const asKey = getAdItemAdSetKey(g);
    const adName = getAdItemDisplayName(g);

    const campMatches = !q || normKeyPart(cName).includes(q);
    const adsetMatches = !q || normKeyPart(asName).includes(q);
    const adMatches = !q || normKeyPart(adName).includes(q);
    if (!campMatches && !adsetMatches && !adMatches) continue;

    if (!campMap.has(cKey)) {
      campMap.set(cKey, {
        campaignKey: cKey,
        campaignName: cName,
        adsetsMap: new Map(),
        totalSpend: 0,
        totalMessages: 0,
        totalCount: 0,
        checkedCount: 0,
        hasActive: false,
        autoExpand: false
      });
    }
    const cNode = campMap.get(cKey);
    if (!cNode.adsetsMap.has(asKey)) {
      cNode.adsetsMap.set(asKey, {
        adsetKey: asKey,
        adsetName: asName,
        ads: [],
        totalSpend: 0,
        totalMessages: 0,
        totalCount: 0,
        checkedCount: 0,
        hasActive: false,
        autoExpand: false
      });
    }
    const asNode = cNode.adsetsMap.get(asKey);

    const spendVal = Number(g.spend) || 0;
    const msgVal = Number(g.messages) || 0;
    const isChecked = g.includeInReport !== false;
    const isAct = isActiveCampaignRow(g);

    asNode.ads.push(g);
    asNode.totalSpend += spendVal;
    asNode.totalMessages += msgVal;
    asNode.totalCount += 1;
    if (isChecked) asNode.checkedCount += 1;
    if (isAct) asNode.hasActive = true;
    if (q && adMatches && !adsetMatches) asNode.autoExpand = true;

    cNode.totalSpend += spendVal;
    cNode.totalMessages += msgVal;
    cNode.totalCount += 1;
    if (isChecked) cNode.checkedCount += 1;
    if (isAct) cNode.hasActive = true;
    if (q && (adsetMatches || adMatches) && !campMatches) cNode.autoExpand = true;
  }

  const result = [];
  for (const cNode of campMap.values()) {
    const adsets = Array.from(cNode.adsetsMap.values()).map((asNode) => {
      asNode.ads.sort((a, b) => {
        const aAct = isActiveCampaignRow(a) ? 1 : 0;
        const bAct = isActiveCampaignRow(b) ? 1 : 0;
        if (aAct !== bAct) return bAct - aAct;
        return (Number(b.spend) || 0) - (Number(a.spend) || 0);
      });
      const hasDistinctChildAds =
        asNode.ads.length > 1 ||
        asNode.ads.some((x) => Boolean(x.adId) || (x.adName && x.adName !== asNode.adsetName));
      return {
        ...asNode,
        hasDistinctChildAds,
        allChecked: asNode.totalCount > 0 && asNode.checkedCount === asNode.totalCount,
        partiallyChecked: asNode.checkedCount > 0 && asNode.checkedCount < asNode.totalCount
      };
    });

    adsets.sort((a, b) => {
      if (a.hasActive !== b.hasActive) return a.hasActive ? -1 : 1;
      return b.totalSpend - a.totalSpend;
    });

    result.push({
      campaignKey: cNode.campaignKey,
      campaignName: cNode.campaignName,
      adsets,
      totalSpend: cNode.totalSpend,
      totalMessages: cNode.totalMessages,
      totalCount: cNode.totalCount,
      checkedCount: cNode.checkedCount,
      hasActive: cNode.hasActive,
      autoExpand: cNode.autoExpand,
      allChecked: cNode.totalCount > 0 && cNode.checkedCount === cNode.totalCount,
      partiallyChecked: cNode.checkedCount > 0 && cNode.checkedCount < cNode.totalCount
    });
  }

  result.sort((a, b) => {
    if (a.hasActive !== b.hasActive) return a.hasActive ? -1 : 1;
    return b.totalSpend - a.totalSpend;
  });

  return result;
}

function encodeJsAttrArg(val) {
  return encodeURIComponent(String(val ?? '')).replace(/'/g, '%27');
}

function buildPickerChecklistHtml(adGroups, opts) {
  const {
    mode = "tree",
    onlyActive = true,
    searchQuery = "",
    expandedCampSet = new Set(),
    expandedAdSetSet = new Set(),
    onToggleItem,
    onToggleCampGroup,
    onToggleAdSetGroup,
    onToggleExpandCamp,
    onToggleExpandAdSet
  } = opts;

  if (!adGroups || adGroups.length === 0) {
    return `<div style="padding: 10px; font-size: 11.5px; color: var(--color-warm-gray); text-align: center;">Chưa có dữ liệu chiến dịch / nhóm quảng cáo nào.</div>`;
  }

  const q = normKeyPart(searchQuery);

  if (mode === "direct_ad") {
    const sorted = [...adGroups].sort((a, b) => {
      const aAct = isActiveCampaignRow(a) ? 1 : 0;
      const bAct = isActiveCampaignRow(b) ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      return (Number(b.spend) || 0) - (Number(a.spend) || 0);
    });
    const filtered = sorted.filter((g) => {
      if (!q) return true;
      const hay = `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase();
      return hay.includes(q);
    });
    if (filtered.length === 0) {
      return `<div style="padding: 10px; font-size: 11.5px; color: var(--color-warm-gray); text-align: center;">Không tìm thấy quảng cáo khớp "${escapeHtml(searchQuery)}".</div>`;
    }
    return filtered
      .map((g) => {
        const isAct = isActiveCampaignRow(g);
        const isChecked = g.includeInReport !== false;
        const hiddenByAct = onlyActive && !isAct;
        const label = getAdItemDisplayName(g);
        const asName = getAdItemAdSetName(g);
        const subMeta = `${g.campaignName ? `Chiến dịch: ${g.campaignName}` : ""}${asName && asName !== label ? ` · Nhóm: ${asName}` : ""}`;
        return `
        <label class="report-camp-item ${isChecked && !hiddenByAct ? "selected" : ""}" style="${hiddenByAct ? "opacity: 0.58;" : ""}">
          <div style="display: flex; align-items: flex-start; gap: 7px; min-width: 0; flex: 1;">
            <input type="checkbox" ${isChecked ? "checked" : ""} onchange="${onToggleItem}(decodeURIComponent('${encodeJsAttrArg(g.id)}'), this.checked)" style="margin-top: 2px;" />
            <div style="min-width: 0;">
              <div style="font-weight: 500; color: var(--color-ink-black); word-break: break-word;">📄 ${escapeHtml(label)}</div>
              ${subMeta ? `<div style="font-size: 10.5px; color: var(--color-warm-gray); margin-top: 1px;">${escapeHtml(subMeta)}</div>` : ""}
              <div style="font-size: 10.5px; color: ${isAct ? "var(--color-positive-green)" : "var(--color-warm-gray)"}; margin-top: 1px;">
                ● ${escapeHtml(g.delivery || (isAct ? "Đang hoạt động" : "Đang tắt"))}${hiddenByAct ? " (đang ẩn vì bật lọc QC hoạt động)" : ""}
              </div>
            </div>
          </div>
          <div style="text-align: right; white-space: nowrap; flex-shrink: 0;">
            <div style="font-weight: 600; color: var(--color-ink-black);">${fmtVN(g.spend)}đ</div>
            <div style="font-size: 10.5px; color: var(--color-warm-gray);">${fmtVN(g.messages)} mess</div>
          </div>
        </label>
      `;
      })
      .join("");
  }

  const tree = buildThreeTierPickerTree(adGroups, searchQuery);
  if (tree.length === 0) {
    return `<div style="padding: 10px; font-size: 11.5px; color: var(--color-warm-gray); text-align: center;">Không tìm thấy chiến dịch / nhóm quảng cáo khớp "${escapeHtml(searchQuery)}".</div>`;
  }

  return tree
    .map((cNode) => {
      const isCampExpanded = expandedCampSet.has(cNode.campaignKey) || cNode.autoExpand;
      const campBtnLabel = isCampExpanded
        ? `▾ Ẩn nhóm (${cNode.adsets.length})`
        : `▸ Xem ${cNode.adsets.length} nhóm`;

      const adsetsHtml = isCampExpanded
        ? `<div class="tree-children">
            ${cNode.adsets
              .map((asNode) => {
                const isAsExpanded = expandedAdSetSet.has(asNode.adsetKey) || asNode.autoExpand;
                const asWillShow = asNode.checkedCount > 0 && (!onlyActive || asNode.hasActive);

                if (!asNode.hasDistinctChildAds && asNode.ads.length === 1) {
                  const g = asNode.ads[0];
                  const isAct = isActiveCampaignRow(g);
                  const isChecked = g.includeInReport !== false;
                  const hiddenByAct = onlyActive && !isAct;
                  return `
                  <label class="report-camp-item ${isChecked && !hiddenByAct ? "selected" : ""}" style="${hiddenByAct ? "opacity: 0.58;" : ""}">
                    <div style="display: flex; align-items: flex-start; gap: 7px; min-width: 0; flex: 1;">
                      <input type="checkbox" ${isChecked ? "checked" : ""} onchange="${onToggleItem}(decodeURIComponent('${encodeJsAttrArg(g.id)}'), this.checked)" style="margin-top: 2px;" />
                      <div style="min-width: 0;">
                        <div style="font-weight: 500; color: var(--color-ink-black); word-break: break-word;">📁 ${escapeHtml(asNode.adsetName)}</div>
                        <div style="font-size: 10.5px; color: ${isAct ? "var(--color-positive-green)" : "var(--color-warm-gray)"}; margin-top: 1px;">
                          ● ${escapeHtml(g.delivery || (isAct ? "Đang hoạt động" : "Đang tắt"))}${hiddenByAct ? " (đang ẩn vì bật lọc QC hoạt động)" : ""}
                        </div>
                      </div>
                    </div>
                    <div style="text-align: right; white-space: nowrap; flex-shrink: 0;">
                      <div style="font-weight: 600; color: var(--color-ink-black);">${fmtVN(g.spend)}đ</div>
                      <div style="font-size: 10.5px; color: var(--color-warm-gray);">${fmtVN(g.messages)} mess</div>
                    </div>
                  </label>
                  `;
                }

                const adBtnLabel = isAsExpanded
                  ? `▾ Ẩn QC (${asNode.checkedCount}/${asNode.totalCount})`
                  : `▸ Xem ${asNode.totalCount} QC (${asNode.checkedCount}/${asNode.totalCount})`;

                const childAdsHtml = isAsExpanded
                  ? `<div class="tree-ad-children">
                      ${asNode.ads
                        .map((g) => {
                          const isAct = isActiveCampaignRow(g);
                          const isChecked = g.includeInReport !== false;
                          const hiddenByAct = onlyActive && !isAct;
                          return `
                          <label class="report-camp-item ${isChecked && !hiddenByAct ? "selected" : ""}" style="padding: 5px 7px; ${hiddenByAct ? "opacity: 0.58;" : ""}">
                            <div style="display: flex; align-items: flex-start; gap: 6px; min-width: 0; flex: 1;">
                              <input type="checkbox" ${isChecked ? "checked" : ""} onchange="${onToggleItem}(decodeURIComponent('${encodeJsAttrArg(g.id)}'), this.checked)" style="margin-top: 2px;" />
                              <div style="min-width: 0;">
                                <div style="font-weight: 500; color: var(--color-ink-black); word-break: break-word;">📄 ${escapeHtml(getAdItemDisplayName(g))}</div>
                                <div style="font-size: 10px; color: ${isAct ? "var(--color-positive-green)" : "var(--color-warm-gray)"};">
                                  ● ${escapeHtml(g.delivery || (isAct ? "Đang hoạt động" : "Đang tắt"))}${hiddenByAct ? " (đang ẩn)" : ""}
                                </div>
                              </div>
                            </div>
                            <div style="text-align: right; white-space: nowrap; flex-shrink: 0;">
                              <div style="font-weight: 600; color: var(--color-ink-black);">${fmtVN(g.spend)}đ</div>
                              <div style="font-size: 10px; color: var(--color-warm-gray);">${fmtVN(g.messages)} mess</div>
                            </div>
                          </label>
                          `;
                        })
                        .join("")}
                    </div>`
                  : "";

                return `
                <div class="tree-adset-group ${asWillShow ? "selected" : ""}">
                  <div class="tree-adset-header">
                    <label class="tree-camp-left" style="cursor: pointer;">
                      <input type="checkbox" ${asNode.allChecked ? "checked" : ""} ${asNode.partiallyChecked ? 'data-indeterminate="1"' : ""} onchange="${onToggleAdSetGroup}(decodeURIComponent('${encodeJsAttrArg(asNode.adsetKey)}'), this.checked)" style="margin-top: 2px;" />
                      <div style="min-width: 0;">
                        <div style="font-weight: 600; color: var(--color-ink-black); word-break: break-word;">📁 ${escapeHtml(asNode.adsetName)}</div>
                        <div style="font-size: 10.5px; color: var(--color-warm-gray);">
                          ${asNode.checkedCount}/${asNode.totalCount} quảng cáo · ${fmtVN(asNode.totalSpend)}đ · ${fmtVN(asNode.totalMessages)} mess
                        </div>
                      </div>
                    </label>
                    <button type="button" class="tree-expand-btn" onclick="${onToggleExpandAdSet}(decodeURIComponent('${encodeJsAttrArg(asNode.adsetKey)}'))">
                      ${adBtnLabel}
                    </button>
                  </div>
                  ${childAdsHtml}
                </div>
                `;
              })
              .join("")}
           </div>`
        : "";

      return `
      <div class="tree-camp-group">
        <div class="tree-camp-header">
          <label class="tree-camp-left" style="cursor: pointer;">
            <input type="checkbox" ${cNode.allChecked ? "checked" : ""} ${cNode.partiallyChecked ? 'data-indeterminate="1"' : ""} onchange="${onToggleCampGroup}(decodeURIComponent('${encodeJsAttrArg(cNode.campaignKey)}'), this.checked)" style="margin-top: 2px;" />
            <div style="min-width: 0;">
              <div style="font-weight: 600; color: var(--color-ink-black); word-break: break-word;">📢 ${escapeHtml(cNode.campaignName)}</div>
              <div style="font-size: 10.5px; color: var(--color-warm-gray);">
                Chọn ${cNode.checkedCount}/${cNode.totalCount} mục · ${fmtVN(cNode.totalSpend)}đ · ${fmtVN(cNode.totalMessages)} mess
              </div>
            </div>
          </label>
          <button type="button" class="tree-expand-btn" onclick="${onToggleExpandCamp}(decodeURIComponent('${encodeJsAttrArg(cNode.campaignKey)}'))">
            ${campBtnLabel}
          </button>
        </div>
        ${adsetsHtml}
      </div>
      `;
    })
    .join("");
}

function applyIndeterminateCheckboxes(containerEl) {
  if (!containerEl || typeof containerEl.querySelectorAll !== "function") return;
  containerEl.querySelectorAll('input[type="checkbox"][data-indeterminate="1"]').forEach((cb) => {
    cb.indeterminate = true;
  });
}

function setSingleReportPickerMode(mode) {
  singleReportPickerMode = mode === "direct_ad" ? "direct_ad" : "tree";
  document.getElementById("report-mode-btn-tree")?.classList.toggle("active", singleReportPickerMode === "tree");
  document.getElementById("report-mode-btn-direct_ad")?.classList.toggle("active", singleReportPickerMode === "direct_ad");
  renderReportCampaignSelector();
}

function toggleExpandReportCampaignGroup(campKey) {
  if (expandedReportCampGroups.has(campKey)) {
    expandedReportCampGroups.delete(campKey);
  } else {
    expandedReportCampGroups.add(campKey);
  }
  renderReportCampaignSelector();
}

function toggleExpandReportAdSetGroup(adsetKey) {
  if (expandedReportAdSetGroups.has(adsetKey)) {
    expandedReportAdSetGroups.delete(adsetKey);
  } else {
    expandedReportAdSetGroups.add(adsetKey);
  }
  renderReportCampaignSelector();
}

function applyToggleToMatchingItems(adGroups, predicateFn, checked, onlyActiveCheckFn, turnOffOnlyActiveFn) {
  let turnedOnPaused = false;
  for (const g of adGroups || []) {
    if (predicateFn(g)) {
      g.includeInReport = checked;
      if (checked && !isActiveCampaignRow(g)) turnedOnPaused = true;
    }
  }
  if (turnedOnPaused && onlyActiveCheckFn()) {
    turnOffOnlyActiveFn();
  }
}

function toggleReportCampaignGroup(campKey, checked) {
  const project = getCurrentProject();
  if (!project) return;
  const query = normKeyPart(document.getElementById("report-camp-search")?.value || "");
  applyToggleToMatchingItems(
    project.adGroups,
    (g) => {
      if (getAdItemCampaignKey(g) !== campKey) return false;
      if (!query) return true;
      return `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase().includes(query);
    },
    checked,
    getSingleReportOnlyActiveFlag,
    () => {
      const activeCb = document.getElementById("toggle-pdf-active-only");
      if (activeCb) activeCb.checked = false;
      showToast(`Đã bỏ lọc "Chỉ QC đang hoạt động" để hiển thị các mục bạn vừa chọn trên PDF.`);
    }
  );
  persistState();
  renderReportCampaignSelector();
  renderReportPreview();
}

function toggleReportAdSetGroup(adsetKey, checked) {
  const project = getCurrentProject();
  if (!project) return;
  const query = normKeyPart(document.getElementById("report-camp-search")?.value || "");
  applyToggleToMatchingItems(
    project.adGroups,
    (g) => {
      if (getAdItemAdSetKey(g) !== adsetKey) return false;
      if (!query) return true;
      return `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase().includes(query);
    },
    checked,
    getSingleReportOnlyActiveFlag,
    () => {
      const activeCb = document.getElementById("toggle-pdf-active-only");
      if (activeCb) activeCb.checked = false;
      showToast(`Đã bỏ lọc "Chỉ QC đang hoạt động" để hiển thị các mục bạn vừa chọn trên PDF.`);
    }
  );
  persistState();
  renderReportCampaignSelector();
  renderReportPreview();
}

function renderReportCampaignSelector() {
  const project = getCurrentProject();
  const listEl = document.getElementById("report-campaigns-checklist");
  const badgeEl = document.getElementById("report-camp-selected-badge");
  if (!listEl) return;

  if (!project || !(project.adGroups || []).length) {
    if (badgeEl) badgeEl.textContent = "0/0 mục";
    listEl.innerHTML = `<div style="padding: 10px; font-size: 11.5px; color: var(--color-warm-gray); text-align: center;">Chưa có chiến dịch / nhóm quảng cáo nào trong dự án này.</div>`;
    return;
  }

  const onlyActive = getSingleReportOnlyActiveFlag();
  const allGroups = project.adGroups || [];
  const selectedForPdf = getReportSelectedAdGroups(allGroups, onlyActive);
  const query = (document.getElementById("report-camp-search")?.value || "").trim();

  if (badgeEl) {
    badgeEl.textContent = `${selectedForPdf.length} in PDF / ${allGroups.length} tổng`;
  }

  listEl.innerHTML = buildPickerChecklistHtml(allGroups, {
    mode: singleReportPickerMode,
    onlyActive,
    searchQuery: query,
    expandedCampSet: expandedReportCampGroups,
    expandedAdSetSet: expandedReportAdSetGroups,
    onToggleItem: "toggleReportCampaign",
    onToggleCampGroup: "toggleReportCampaignGroup",
    onToggleAdSetGroup: "toggleReportAdSetGroup",
    onToggleExpandCamp: "toggleExpandReportCampaignGroup",
    onToggleExpandAdSet: "toggleExpandReportAdSetGroup"
  });
  applyIndeterminateCheckboxes(listEl);
}

function toggleReportCampaign(agId, checked) {
  const project = getCurrentProject();
  if (!project) return;
  const ag = (project.adGroups || []).find((g) => g.id === agId);
  if (!ag) return;
  ag.includeInReport = checked;
  if (checked && !isActiveCampaignRow(ag) && getSingleReportOnlyActiveFlag()) {
    const activeCb = document.getElementById("toggle-pdf-active-only");
    if (activeCb) activeCb.checked = false;
    showToast(`Đã bỏ lọc "Chỉ QC đang hoạt động" để hiển thị mục bạn vừa chọn trên PDF.`);
  }
  persistState();
  renderReportCampaignSelector();
  renderReportPreview();
}

function selectReportCampaignsByPreset(preset) {
  const project = getCurrentProject();
  if (!project) return;
  const query = (document.getElementById("report-camp-search")?.value || "").trim().toLowerCase();
  const activeCb = document.getElementById("toggle-pdf-active-only");

  for (const g of project.adGroups || []) {
    const hay = `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase();
    const matchesSearch = !query || hay.includes(query);

    if (preset === "active") {
      g.includeInReport = isActiveCampaignRow(g);
    } else if (preset === "spend") {
      g.includeInReport = (Number(g.spend) || 0) > 0;
    } else if (preset === "all_visible") {
      if (matchesSearch) g.includeInReport = true;
    } else if (preset === "none_visible") {
      if (matchesSearch) g.includeInReport = false;
    }
  }

  if (preset === "active" && activeCb) {
    activeCb.checked = true;
  } else if (preset === "spend" && activeCb) {
    const hasPausedSpend = (project.adGroups || []).some((g) => (Number(g.spend) || 0) > 0 && !isActiveCampaignRow(g));
    if (hasPausedSpend) activeCb.checked = false;
  } else if (preset === "all_visible" && query && activeCb) {
    const hasPausedMatch = (project.adGroups || []).some(
      (g) => `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase().includes(query) && !isActiveCampaignRow(g)
    );
    if (hasPausedMatch) activeCb.checked = false;
  }

  persistState();
  renderReportCampaignSelector();
  renderReportPreview();
}

function autoGenerateEvaluation() {
  const project = getCurrentProject();
  if (!project) {
    showToast("Chưa có dự án để tổng hợp nhận xét!");
    return;
  }
  const prep = prepareReportRowsAndDaily(project, {
    onlyActiveAds: getSingleReportOnlyActiveFlag(),
    reportRowLevel: getSingleReportRowLevel()
  });
  project.evaluation = generateAutoEvaluationObj(prep.rows, prep.totals);

  loadProjectIntoEditor();
  renderReportPreview();
  persistState();
  showToast("Đã tự động tổng hợp nhận xét từ các nhóm / quảng cáo đang chọn!");
}

function computeDerivedAggMetrics(target, weightedClicks) {
  const spend = Number(target.spend) || 0;
  const imp = Number(target.impressions) || 0;
  const eng = Number(target.engagement) || 0;
  target.cpm = imp > 0 ? Math.round((spend / imp) * 1000) : 0;
  target.cpc = weightedClicks > 0 ? Math.round(spend / weightedClicks) : (eng > 0 ? Math.round(spend / eng) : 0);
  target.ctr = imp > 0 && weightedClicks > 0 ? Number(((weightedClicks / imp) * 100).toFixed(2)) : 0;
}

function prepareReportRowsAndDaily(reportData, opts = {}) {
  const onlyActiveAds = opts.onlyActiveAds !== false;
  const rowLevel = opts.reportRowLevel === "ad" ? "ad" : "adset";

  const allAdGroups = reportData.adGroups || [];
  const selectedLeafItems = getReportSelectedAdGroups(allAdGroups, onlyActiveAds);
  const totals = computeTotalsFromAdGroups(selectedLeafItems);

  // Build exact matching sets for daily rows so unselected sibling ads or same-named adsets in other campaigns NEVER leak
  const selectedAdIdSet = new Set();
  const selectedThreeTierKeySet = new Set();
  const selectedTwoTierKeySet = new Set();
  const selectedLegacyNameSet = new Set();

  for (const g of selectedLeafItems) {
    if (g.adId) {
      selectedAdIdSet.add(String(g.adId).trim());
    }
    const cNorm = normKeyPart(g.campaignName);
    const asNorm = normKeyPart(getAdItemAdSetName(g));
    const adNorm = normKeyPart(getAdItemDisplayName(g));
    selectedThreeTierKeySet.add(`${cNorm}||${asNorm}||${adNorm}`);
    selectedTwoTierKeySet.add(`${cNorm}||${adNorm}`);
    if (!cNorm) {
      selectedLegacyNameSet.add(adNorm);
    }
  }

  const matchedDaily = (reportData.dailyMetrics || []).filter((d) => {
    if (selectedLeafItems.length === 0) return false;
    if (d.adId) {
      return selectedAdIdSet.has(String(d.adId).trim());
    }
    const dc = normKeyPart(d.campaignName);
    const das = normKeyPart(d.adsetName || d.name);
    const dad = normKeyPart(d.adName || d.name);
    if (dc && das && dad && selectedThreeTierKeySet.has(`${dc}||${das}||${dad}`)) {
      return true;
    }
    if (dc && dad && selectedTwoTierKeySet.has(`${dc}||${dad}`)) {
      return true;
    }
    if (!dc && dad && selectedLegacyNameSet.has(dad)) {
      return true;
    }
    return false;
  });

  if (rowLevel === "ad") {
    const rows = selectedLeafItems.map((g) => ({
      ...g,
      name: getAdItemDisplayName(g)
    }));
    const dailyRows = matchedDaily.map((d) => ({
      ...d,
      name: d.adName || d.name || d.adsetName || ""
    }));
    return {
      rows,
      dailyRows,
      totals,
      selectedLeafCount: selectedLeafItems.length,
      totalRawCount: allAdGroups.length,
      rowLevel
    };
  }

  // Roll up selected leaf items by Ad Set
  const adsetMap = new Map();
  for (const g of selectedLeafItems) {
    const asName = getAdItemAdSetName(g);
    const asKey = `${normKeyPart(g.campaignName)}||${String(g.adsetId || "")}||${normKeyPart(asName)}`;
    if (!adsetMap.has(asKey)) {
      adsetMap.set(asKey, {
        id: g.adsetId ? `adset_${g.adsetId}` : g.id,
        campaignId: g.campaignId || "",
        campaignName: g.campaignName || "",
        adsetId: g.adsetId || "",
        adsetName: asName,
        name: asName,
        status: g.status || "paused",
        delivery: g.delivery || "Đang tắt",
        messages: 0,
        orders: 0,
        gmv: 0,
        engagement: 0,
        impressions: 0,
        reach: 0,
        spend: 0,
        _clicks: 0
      });
    }
    const entry = adsetMap.get(asKey);
    const s = Number(g.spend) || 0;
    const cpcVal = Number(g.cpc) || 0;
    if (isActiveCampaignRow(g)) {
      entry.status = "active";
      entry.delivery = "Đang hoạt động";
    }
    entry.messages += Number(g.messages) || 0;
    entry.orders += Number(g.orders) || 0;
    entry.gmv += Number(g.gmv) || 0;
    entry.engagement += Number(g.engagement) || 0;
    entry.impressions += Number(g.impressions) || 0;
    entry.reach += Number(g.reach) || 0;
    entry.spend += s;
    if (cpcVal > 0 && s > 0) {
      entry._clicks += s / cpcVal;
    }
  }

  const rolledRows = Array.from(adsetMap.values()).map((r) => {
    computeDerivedAggMetrics(r, r._clicks);
    delete r._clicks;
    return r;
  });

  // Roll up matched daily rows by (date, campaignName, adsetId, adsetName)
  const dailyMap = new Map();
  for (const d of matchedDaily) {
    const dAsName = String(d.adsetName || d.name || d.campaignName || "—");
    const dDateKey = d.isoDate || d.date || "";
    const dKey = `${dDateKey}||${normKeyPart(d.campaignName)}||${String(d.adsetId || "")}||${normKeyPart(dAsName)}`;
    if (!dailyMap.has(dKey)) {
      dailyMap.set(dKey, {
        isoDate: d.isoDate || "",
        date: d.date || "",
        campaignId: d.campaignId || "",
        campaignName: d.campaignName || "",
        adsetId: d.adsetId || "",
        adsetName: dAsName,
        name: dAsName,
        messages: 0,
        orders: 0,
        gmv: 0,
        engagement: 0,
        impressions: 0,
        reach: 0,
        spend: 0,
        _clicks: 0
      });
    }
    const entry = dailyMap.get(dKey);
    const s = Number(d.spend) || 0;
    const cpcVal = Number(d.cpc) || 0;
    entry.messages += Number(d.messages) || 0;
    entry.orders += Number(d.orders) || 0;
    entry.gmv += Number(d.gmv) || 0;
    entry.engagement += Number(d.engagement) || 0;
    entry.impressions += Number(d.impressions) || 0;
    entry.reach += Number(d.reach) || 0;
    entry.spend += s;
    if (cpcVal > 0 && s > 0) {
      entry._clicks += s / cpcVal;
    }
  }

  const rolledDaily = Array.from(dailyMap.values()).map((d) => {
    d.cpc = d._clicks > 0 ? Math.round(d.spend / d._clicks) : (d.engagement > 0 ? Math.round(d.spend / d.engagement) : 0);
    delete d._clicks;
    return d;
  });

  return {
    rows: rolledRows,
    dailyRows: rolledDaily,
    totals,
    selectedLeafCount: selectedLeafItems.length,
    totalRawCount: allAdGroups.length,
    rowLevel
  };
}

// Reusable A4 HTML builder used by Single Preview, Batch Preview Modal, and Backend ZIP PDF Renderer
function buildReportA4SheetHtml(reportData, opts = {}) {
  const showExtendedCols = opts.showExtendedCols === true;
  const showPage2 = opts.showPage2 !== false;
  const showPage3 = opts.showPage3 !== false;
  const onlyActiveAds = opts.onlyActiveAds !== false;
  const rowLevel = opts.reportRowLevel === "ad" ? "ad" : "adset";

  const prep = prepareReportRowsAndDaily(reportData, {
    onlyActiveAds,
    reportRowLevel: rowLevel
  });
  const selectedGroups = prep.rows;
  const dailyMetrics = prep.dailyRows;
  const totals = prep.totals;
  const allAdGroups = reportData.adGroups || [];
  const accLabel = reportData.accountName
    ? `${reportData.accountName} (${reportData.accountId || ""})`
    : reportData.accountId || "";

  const isAdLevel = rowLevel === "ad";
  const unitHeadingLabel = isAdLevel ? "Quảng cáo" : "Nhóm quảng cáo";
  const emptyTableMsg =
    allAdGroups.length === 0
      ? "Chưa có dữ liệu nhóm quảng cáo / quảng cáo nào trong kỳ này."
      : onlyActiveAds
      ? `Hiện có 0 quảng cáo đang hoạt động được chọn (tổng ${allAdGroups.length} mục). Bạn có thể bỏ tích "Chỉ hiện quảng cáo đang hoạt động" hoặc chọn ở cột bên trái.`
      : "Chưa tích chọn nhóm quảng cáo hoặc quảng cáo nào ở khung bên trái.";

  const page1RowsHtml =
    selectedGroups.length === 0
      ? `<tr><td colspan="${showExtendedCols ? 10 : 7}" style="text-align:center; padding: 16px; color:#666;">${emptyTableMsg}</td></tr>`
      : selectedGroups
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

  const page2RowsHtml = selectedGroups
    .map((g) => {
      const cprText = g.messages > 0 ? `${fmtVN(Math.round(g.spend / g.messages))} ₫` : "—";
      const isLive = isActiveCampaignRow(g);
      const adsetSub = isAdLevel && g.adsetName && g.adsetName !== g.name
        ? `<div style="font-size:9px;color:#65676b;">Nhóm: ${escapeHtml(g.adsetName)}</div>`
        : "";
      return `
      <tr>
        <td style="text-align: center;">
          <span style="display:inline-block; width: 22px; height: 12px; border-radius: 10px; background: ${isLive ? "#1877f2" : "#ccd0d5"}; position: relative;"></span>
        </td>
        <td style="font-weight: 500; color: #1c1e21;">${escapeHtml(g.campaignName || "—")}</td>
        <td class="meta-ad-link">${escapeHtml(g.name)}${adsetSub}</td>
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
    dailyMetrics.length === 0
      ? `<tr><td colspan="${showExtendedCols ? 11 : 8}" style="text-align:center; padding: 16px; color:#666;">Chưa có số liệu hàng ngày trong kỳ báo cáo.</td></tr>`
      : dailyMetrics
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

  const repGenDate = reportData.reportDate || "";
  const repGenTime = reportData.reportTime || "";
  const generatedMetaText =
    repGenDate || repGenTime
      ? `Thời điểm lập báo cáo: ${repGenTime ? `${repGenTime} · ` : ""}${repGenDate ? formatIsoToVNDate(repGenDate) : ""}`
      : "";

  return `
    <!-- ==================== TRANG 1: BÁO CÁO TỔNG QUAN & NHẬN XÉT ==================== -->
    <div class="pdf-page-1">
      <h1 class="pdf-main-title">${escapeHtml(reportData.reportTitle || "")}</h1>
      <div class="pdf-date-subtitle">${escapeHtml(reportData.dateRange || "")}</div>
      ${generatedMetaText ? `<div class="pdf-generated-meta">${escapeHtml(generatedMetaText)}</div>` : ""}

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

      <div class="pdf-vat-note">${escapeHtml(reportData.vatNote || "Chi phí quảng cáo chưa gồm VAT 10%.")}</div>

      <h2 class="pdf-section-title">Kết quả từng ${isAdLevel ? "quảng cáo" : "nhóm quảng cáo"}</h2>
      <table class="pdf-table">
        <thead>
          <tr>
            ${showExtendedCols ? `<th style="text-align: left;">Tên chiến dịch</th>` : ""}
            <th style="width: ${showExtendedCols ? "28%" : "40%"};">${unitHeadingLabel}</th>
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
        <div><strong>KẾT QUẢ:</strong> ${escapeHtml(reportData.evaluation?.ketQua || "Chưa nhập")}</div>
        <div><strong>ĐÁNH GIÁ:</strong> ${escapeHtml(reportData.evaluation?.danhGia || "Chưa nhập")}</div>
        <div><strong>THỰC HIỆN TỐI ƯU:</strong> ${escapeHtml(reportData.evaluation?.toiUu || "Chưa nhập")}</div>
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
            <span class="meta-tab-badge" style="${!isAdLevel ? "background:#e7f3ff; color:#1877f2;" : ""}">Nhóm quảng cáo ${!isAdLevel ? `(${selectedGroups.length})` : ""}</span>
            <span class="meta-tab-badge" style="${isAdLevel ? "background:#e7f3ff; color:#1877f2;" : ""}">Quảng cáo ${isAdLevel ? `(${selectedGroups.length})` : ""}</span>
          </div>
          <div style="font-weight: 600; color: #1c1e21;">📅 ${escapeHtml(reportData.dateRange || "")}</div>
        </div>
        <div class="meta-manager-toolbar" style="background: #ffffff;">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span class="meta-create-btn">+ Tạo</span>
            <span style="padding: 3px 8px; border: 1px solid #ccd0d5; border-radius: 4px;">Nhân bản</span>
            <span style="padding: 3px 8px; border: 1px solid #ccd0d5; border-radius: 4px;">Chỉnh sửa</span>
          </div>
          <div style="font-size: 10.5px; color: #65676b;">
            Tài khoản Ads: <strong>${escapeHtml(accLabel)}</strong>
          </div>
        </div>
        <table class="meta-table">
          <thead>
            <tr>
              <th>Tắt...</th>
              <th>Tên chiến dịch</th>
              <th>${unitHeadingLabel}</th>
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
              <td>Kết quả từ ${selectedGroups.length} ${isAdLevel ? "quảng cáo" : "nhóm quảng cáo"}</td>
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
      <div class="pdf-date-subtitle">${escapeHtml(reportData.dateRange || "")}</div>
      <table class="pdf-table">
        <thead>
          <tr>
            <th style="width: 58px; text-align: center;">Ngày</th>
            ${showExtendedCols ? `<th style="text-align: left;">Tên chiến dịch</th>` : ""}
            <th style="width: ${showExtendedCols ? "28%" : "38%"};">${unitHeadingLabel}</th>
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

  const linkedAcc = getAccountById(project.accountId);
  if (accIndicator) {
    accIndicator.textContent = linkedAcc
      ? `Tài khoản Ads: ${linkedAcc.name} (${linkedAcc.id})`
      : "Chưa nối tài khoản";
  }

  if (!sheet) return;
  renderReportCampaignSelector();
  sheet.innerHTML = buildReportA4SheetHtml(
    {
      ...project,
      accountName: linkedAcc ? linkedAcc.name : project.accountId
    },
    {
      onlyActiveAds: getSingleReportOnlyActiveFlag(),
      reportRowLevel: getSingleReportRowLevel(),
      showExtendedCols: document.getElementById("toggle-pdf-extended-cols")?.checked === true,
      showPage2: document.getElementById("toggle-page2-meta")?.checked !== false,
      showPage3: document.getElementById("toggle-page3-daily")?.checked !== false
    }
  );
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

  const formattedDates = formatDateTimeRangeLabel(startVal, "00:00", endVal, "23:59");
  const newProjId = "proj_" + Date.now();

  const newProj = {
    id: newProjId,
    name,
    reportTitle: `BÁO CÁO FACEBOOK ADS – ${name}`,
    datePreset: "custom",
    startDate: startVal,
    startTime: "00:00",
    endDate: endVal,
    endTime: "23:59",
    reportDate: getLocalIsoDate(),
    reportTime: getLocalTimeHM(),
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
  if (!monitorScope) {
    monitorScope = "__ALL__";
  }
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
  const approvePrep = prepareReportRowsAndDaily(project, {
    onlyActiveAds: getSingleReportOnlyActiveFlag(),
    reportRowLevel: getSingleReportRowLevel()
  });
  const selectedForPdf = approvePrep.rows;
  const totals = approvePrep.totals;
  const rowLevelLabel = approvePrep.rowLevel === "ad" ? "quảng cáo lẻ" : "nhóm quảng cáo";
  const acc = getAccountById(project.accountId);

  const summaryBox = document.getElementById("approve-summary-box");
  if (summaryBox) {
    const genInfo =
      project.reportDate || project.reportTime
        ? `${project.reportTime || ""} · ${formatIsoToVNDate(project.reportDate || "")}`
        : `${getLocalTimeHM()} · ${formatIsoToVNDate(getLocalIsoDate())}`;
    summaryBox.innerHTML = `
      <div><strong>Dự án báo cáo:</strong> ${escapeHtml(project.name)} (${selectedForPdf.length} ${rowLevelLabel} được chọn in PDF)</div>
      <div><strong>Tiêu đề PDF:</strong> ${escapeHtml(project.reportTitle)} (${escapeHtml(project.dateRange)})</div>
      <div><strong>Ngày &amp; Giờ lập báo cáo:</strong> ${escapeHtml(genInfo)}</div>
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

/* ==========================================================================
   MODAL 9: CHỌN DỰ ÁN BÁO CÁO, CHỌN GIỜ VÀ NGÀY
   ========================================================================== */

function openReportPickerModal(preselectProjectId = "") {
  const projects = appState.projects || [];
  const warnBox = document.getElementById("report-picker-empty-warning");
  const formEl = document.getElementById("form-select-report");
  const projSel = document.getElementById("report-picker-project");

  if (projects.length === 0) {
    if (warnBox) warnBox.style.display = "block";
    if (formEl) formEl.style.display = "none";
    openDialog("modal-select-report");
    return;
  }

  if (warnBox) warnBox.style.display = "none";
  if (formEl) formEl.style.display = "block";

  const targetId =
    preselectProjectId && projects.some((p) => p.id === preselectProjectId)
      ? preselectProjectId
      : currentProjectId && projects.some((p) => p.id === currentProjectId)
      ? currentProjectId
      : projects[0].id;

  if (projSel) {
    projSel.innerHTML = projects
      .map((p) => {
        const acc = getAccountById(p.accountId);
        const cnt = (p.adGroups || []).length;
        return `<option value="${escapeHtml(p.id)}" ${p.id === targetId ? "selected" : ""}>📁 ${escapeHtml(p.name)} — TK: ${escapeHtml(acc ? acc.name : p.accountId)} (${cnt} camp)</option>`;
      })
      .join("");
  }

  onChangeReportPickerProject(targetId);
  openDialog("modal-select-report");
}

function onChangeReportPickerProject(projectId) {
  const project = (appState.projects || []).find((p) => p.id === projectId);
  const todayIso = getLocalIsoDate();
  const nowHM = getLocalTimeHM();

  const sDateEl = document.getElementById("report-picker-start-date");
  const sTimeEl = document.getElementById("report-picker-start-time");
  const eDateEl = document.getElementById("report-picker-end-date");
  const eTimeEl = document.getElementById("report-picker-end-time");
  const gDateEl = document.getElementById("report-picker-gen-date");
  const gTimeEl = document.getElementById("report-picker-gen-time");

  if (sDateEl) sDateEl.value = project?.startDate || document.getElementById("fb-start-date")?.value || todayIso;
  if (sTimeEl) sTimeEl.value = project?.startTime || document.getElementById("fb-start-time")?.value || "00:00";
  if (eDateEl) eDateEl.value = project?.endDate || document.getElementById("fb-end-date")?.value || todayIso;
  if (eTimeEl) eTimeEl.value = project?.endTime || document.getElementById("fb-end-time")?.value || "23:59";
  if (gDateEl) gDateEl.value = project?.reportDate || todayIso;
  if (gTimeEl) gTimeEl.value = project?.reportTime || nowHM;
}

function setNowForPickerReportTime() {
  const gDateEl = document.getElementById("report-picker-gen-date");
  const gTimeEl = document.getElementById("report-picker-gen-time");
  if (gDateEl) gDateEl.value = getLocalIsoDate();
  if (gTimeEl) gTimeEl.value = getLocalTimeHM();
}

async function handleApplyReportPicker(e, shouldSyncFirst = false) {
  if (e && typeof e.preventDefault === "function") e.preventDefault();
  const projId = document.getElementById("report-picker-project")?.value;
  const project = (appState.projects || []).find((p) => p.id === projId);
  if (!project) {
    showToast("Vui lòng chọn dự án cần báo cáo!");
    return;
  }

  const sDate = document.getElementById("report-picker-start-date")?.value || getLocalIsoDate();
  const sTime = document.getElementById("report-picker-start-time")?.value || "00:00";
  const eDate = document.getElementById("report-picker-end-date")?.value || getLocalIsoDate();
  const eTime = document.getElementById("report-picker-end-time")?.value || "23:59";
  const gDate = document.getElementById("report-picker-gen-date")?.value || getLocalIsoDate();
  const gTime = document.getElementById("report-picker-gen-time")?.value || getLocalTimeHM();

  const cmpMode = document.getElementById("fb-compare-preset")?.value || "prev_period";
  const prevWin = computePreviousWindow(sDate, eDate, cmpMode);

  currentProjectId = project.id;
  project.datePreset = "custom";
  project.startDate = sDate;
  project.startTime = sTime;
  project.endDate = eDate;
  project.endTime = eTime;
  project.reportDate = gDate;
  project.reportTime = gTime;
  project.compareStartDate = prevWin.cmpStart;
  project.compareEndDate = prevWin.cmpEnd;
  project.dateRange = formatDateTimeRangeLabel(sDate, sTime, eDate, eTime);

  closeDialog("modal-select-report");
  syncDateControlsFromProject();
  loadProjectIntoEditor();
  switchTab("report");

  if (shouldSyncFirst) {
    showToast(`Đang quét dữ liệu mới cho dự án ${project.name} (${project.dateRange})...`);
    const res = await syncSingleProjectData(project, {
      startDate: sDate,
      startTime: sTime,
      endDate: eDate,
      endTime: eTime,
      compareStartDate: prevWin.cmpStart,
      compareEndDate: prevWin.cmpEnd
    });
    if (!res.ok && res.error) {
      showToast(res.error);
    } else {
      showToast(`Đã cập nhật số liệu mới cho báo cáo ${project.name}!`);
    }
  } else {
    showToast(`Đã chọn báo cáo dự án ${project.name} · Kỳ: ${project.dateRange} · Lập lúc ${gTime} ${formatIsoToVNDate(gDate)}`);
  }

  loadProjectIntoEditor();
  persistState();
  renderAll();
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
        table: "batch_reports",
        keys: "PK: batch_id",
        desc: "Quản lý các Đợt Báo cáo Hàng loạt (Nháp → Chờ duyệt → Admin nhận xét → Xuất file ZIP)",
        count: t.batch_reports ?? (appState.batchReports || []).length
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

/* ==========================================================================
   VIEW 4: BÁO CÁO HÀNG LOẠT (NHÁP -> CHỜ DUYỆT -> ADMIN NHẬN XÉT -> XUẤT ZIP)
   ========================================================================== */

function getActiveBatch() {
  const list = appState.batchReports || [];
  if (list.length === 0) return null;
  return list.find((b) => b.id === currentBatchId) || list[0];
}

function getBatchStatusMeta(status) {
  switch (status) {
    case "pending_approval":
      return { label: "⏳ Chờ duyệt (Admin nhận xét)", cls: "pending_approval" };
    case "approved":
      return { label: "✅ Đã duyệt OK (Sẵn sàng xuất ZIP)", cls: "approved" };
    case "exported":
      return { label: "📦 Đã xuất ZIP", cls: "exported" };
    default:
      return { label: "📝 Nháp", cls: "draft" };
  }
}

function recomputeBatchStatus(batch) {
  if (!batch || !Array.isArray(batch.items) || batch.items.length === 0) return;
  const allApproved = batch.items.every((it) => it.status === "approved");
  const anyPendingOrApproved = batch.items.some(
    (it) => it.status === "pending_approval" || it.status === "approved"
  );
  if (allApproved) {
    batch.status = batch.exportedAt ? "exported" : "approved";
  } else if (anyPendingOrApproved) {
    batch.status = "pending_approval";
    batch.exportedAt = "";
  } else {
    batch.status = "draft";
    batch.exportedAt = "";
  }
}

function openCreateBatchModal() {
  const projects = appState.projects || [];
  const warnBox = document.getElementById("batch-create-empty-warning");
  const formEl = document.getElementById("form-create-batch");
  const listEl = document.getElementById("batch-projects-checklist");

  if (projects.length === 0) {
    if (warnBox) warnBox.style.display = "block";
    if (formEl) formEl.style.display = "none";
    openDialog("modal-create-batch");
    return;
  }

  if (warnBox) warnBox.style.display = "none";
  if (formEl) formEl.style.display = "block";

  const todayIso = getLocalIsoDate();
  const nowHM = getLocalTimeHM();
  const tbStart = document.getElementById("fb-start-date")?.value || projects[0]?.startDate || todayIso;
  const tbStartTime = document.getElementById("fb-start-time")?.value || projects[0]?.startTime || "00:00";
  const tbEnd = document.getElementById("fb-end-date")?.value || projects[0]?.endDate || todayIso;
  const tbEndTime = document.getElementById("fb-end-time")?.value || projects[0]?.endTime || "23:59";

  const nameInput = document.getElementById("batch-name-input");
  if (nameInput) {
    nameInput.value = `Báo cáo hàng loạt ${formatIsoToVNDate(tbStart)} – ${formatIsoToVNDate(tbEnd)}`;
  }
  const sDateEl = document.getElementById("batch-start-date");
  const sTimeEl = document.getElementById("batch-start-time");
  const eDateEl = document.getElementById("batch-end-date");
  const eTimeEl = document.getElementById("batch-end-time");
  const gDateEl = document.getElementById("batch-gen-date");
  const gTimeEl = document.getElementById("batch-gen-time");

  if (sDateEl) sDateEl.value = tbStart;
  if (sTimeEl) sTimeEl.value = tbStartTime;
  if (eDateEl) eDateEl.value = tbEnd;
  if (eTimeEl) eTimeEl.value = tbEndTime;
  if (gDateEl) gDateEl.value = todayIso;
  if (gTimeEl) gTimeEl.value = nowHM;

  if (listEl) {
    listEl.innerHTML = projects
      .map((p) => {
        const acc = getAccountById(p.accountId);
        const pt = computeProjectTotals(p);
        const campCnt = (p.adGroups || []).length;
        return `
        <label class="batch-check-row">
          <div style="display: flex; align-items: center; gap: 10px;">
            <input type="checkbox" class="batch-proj-checkbox" value="${escapeHtml(p.id)}" checked onchange="updateBatchSelectedCount()" />
            <div>
              <div style="font-size: 13px; font-weight: 600; color: var(--color-ink-black);">📁 ${escapeHtml(p.name)}</div>
              <div style="font-size: 11px; color: var(--color-warm-gray);">
                TK Ads: ${escapeHtml(acc ? `${acc.name} (${acc.id})` : p.accountId)} · ${campCnt} chiến dịch
              </div>
            </div>
          </div>
          <div style="text-align: right; white-space: nowrap;">
            <div style="font-size: 12.5px; font-weight: 600; color: var(--color-ink-black);">${fmtVN(pt.spend)}đ</div>
            <div style="font-size: 11px; color: var(--color-positive-green);">${fmtVN(pt.messages)} tin nhắn</div>
          </div>
        </label>
      `;
      })
      .join("");
  }

  updateBatchSelectedCount();
  openDialog("modal-create-batch");
}

function toggleAllBatchProjectCheckboxes(checked) {
  document.querySelectorAll(".batch-proj-checkbox").forEach((cb) => {
    cb.checked = checked;
  });
  updateBatchSelectedCount();
}

function updateBatchSelectedCount() {
  const checkedCnt = document.querySelectorAll(".batch-proj-checkbox:checked").length;
  const el = document.getElementById("batch-selected-proj-count");
  if (el) el.textContent = String(checkedCnt);
}

function setNowForBatchModalTime() {
  const gDateEl = document.getElementById("batch-gen-date");
  const gTimeEl = document.getElementById("batch-gen-time");
  if (gDateEl) gDateEl.value = getLocalIsoDate();
  if (gTimeEl) gTimeEl.value = getLocalTimeHM();
}

async function handleCreateBatchSubmit(e, initialStatus = "draft") {
  if (e && typeof e.preventDefault === "function") e.preventDefault();

  const selectedIds = Array.from(document.querySelectorAll(".batch-proj-checkbox:checked")).map(
    (cb) => cb.value
  );
  if (selectedIds.length === 0) {
    showToast("Vui lòng tích chọn ít nhất 1 dự án để tạo đợt báo cáo hàng loạt!");
    return;
  }

  const batchName =
    document.getElementById("batch-name-input")?.value.trim() ||
    `Báo cáo hàng loạt ${formatIsoToVNDate(getLocalIsoDate())}`;
  const sDate = document.getElementById("batch-start-date")?.value || getLocalIsoDate();
  const sTime = document.getElementById("batch-start-time")?.value || "00:00";
  const eDate = document.getElementById("batch-end-date")?.value || getLocalIsoDate();
  const eTime = document.getElementById("batch-end-time")?.value || "23:59";
  const gDate = document.getElementById("batch-gen-date")?.value || getLocalIsoDate();
  const gTime = document.getElementById("batch-gen-time")?.value || getLocalTimeHM();
  const autoSuggest = document.getElementById("batch-auto-suggest-eval")?.checked !== false;
  const syncLiveFirst = document.getElementById("batch-sync-live-first")?.checked === true;

  const dateRangeLabel = formatDateTimeRangeLabel(sDate, sTime, eDate, eTime);
  const cmpWin = computePreviousWindow(sDate, eDate, "prev_period");

  closeDialog("modal-create-batch");
  switchTab("batch");

  const selectedProjects = selectedIds
    .map((id) => (appState.projects || []).find((p) => p.id === id))
    .filter(Boolean);

  if (syncLiveFirst) {
    showToast(`Đang quét dữ liệu mới nhất cho ${selectedProjects.length} dự án trước khi tạo danh sách...`);
    for (const proj of selectedProjects) {
      await syncSingleProjectData(proj, {
        startDate: sDate,
        startTime: sTime,
        endDate: eDate,
        endTime: eTime,
        compareStartDate: cmpWin.cmpStart,
        compareEndDate: cmpWin.cmpEnd
      });
    }
  }

  const now = new Date();
  const createdAtStr = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;
  const batchId = "batch_" + Date.now();

  const items = selectedProjects.map((p, idx) => {
    const acc = getAccountById(p.accountId);
    const adGroupsCopy = JSON.parse(JSON.stringify(p.adGroups || []));
    const dailyCopy = JSON.parse(JSON.stringify(p.dailyMetrics || []));
    const totals = computeTotalsFromAdGroups(adGroupsCopy);

    let evalObj = {
      ketQua: p.evaluation?.ketQua || "",
      danhGia: p.evaluation?.danhGia || "",
      toiUu: p.evaluation?.toiUu || ""
    };
    if (autoSuggest && (!evalObj.ketQua && !evalObj.danhGia && !evalObj.toiUu)) {
      evalObj = generateAutoEvaluationObj(adGroupsCopy, totals);
    }

    return {
      itemId: `${batchId}_item_${idx + 1}`,
      projectId: p.id,
      projectName: p.name,
      accountId: p.accountId,
      accountName: acc ? acc.name : p.accountId,
      reportTitle: p.reportTitle || `BÁO CÁO FACEBOOK ADS – ${p.name}`,
      startDate: sDate,
      startTime: sTime,
      endDate: eDate,
      endTime: eTime,
      reportDate: gDate,
      reportTime: gTime,
      dateRange: dateRangeLabel,
      vatNote: p.vatNote || "Chi phí quảng cáo chưa gồm VAT 10%.",
      status: initialStatus, // 'draft' | 'pending_approval' | 'approved'
      evaluation: evalObj,
      totals: {
        spend: totals.spend,
        gmv: totals.gmv,
        orders: totals.orders,
        roas: totals.roas,
        messages: totals.messages,
        cpr: totals.cpr,
        engagement: totals.engagement,
        reach: totals.reach,
        impressions: totals.impressions,
        avgCpc: totals.avgCpc,
        avgCpm: totals.avgCpm,
        avgCtr: totals.avgCtr
      },
      adGroups: adGroupsCopy,
      dailyMetrics: dailyCopy,
      approvedAt: ""
    };
  });

  const newBatch = {
    id: batchId,
    name: batchName,
    createdAt: createdAtStr,
    startDate: sDate,
    startTime: sTime,
    endDate: eDate,
    endTime: eTime,
    reportDate: gDate,
    reportTime: gTime,
    dateRange: dateRangeLabel,
    status: initialStatus,
    items,
    exportedAt: ""
  };

  if (!Array.isArray(appState.batchReports)) appState.batchReports = [];
  appState.batchReports.unshift(newBatch);
  currentBatchId = batchId;
  currentBatchItemFilter = "all";

  appState.syncLogs.unshift({
    time: createdAtStr,
    type: "manual",
    message: `[Báo cáo hàng loạt] Tạo đợt "${batchName}" gồm ${items.length} dự án (${initialStatus === "pending_approval" ? "Chờ duyệt" : "Danh sách Nháp"}).`
  });

  persistState();
  renderAll();
  showToast(
    initialStatus === "pending_approval"
      ? `Đã tạo đợt "${batchName}" (${items.length} dự án) ở trạng thái Chờ duyệt để Admin nhập nhận xét!`
      : `Đã tạo danh sách Nháp gồm ${items.length} dự án! Hãy kiểm tra và chuyển sang Chờ duyệt.`
  );
}

function selectBatchJob(batchId) {
  currentBatchId = batchId;
  currentBatchItemFilter = "all";
  renderBatchReportsView();
}

function setBatchItemFilter(statusKey) {
  currentBatchItemFilter = statusKey;
  renderBatchReportsView();
}

function updateBatchItemField(itemId, field, value) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;
  item[field] = value;
  persistState();
}

function updateBatchItemEval(itemId, evalKey, value) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;
  if (!item.evaluation) item.evaluation = { ketQua: "", danhGia: "", toiUu: "" };
  item.evaluation[evalKey] = value;
  // Also sync back to the live project so Admin's latest commentary is never lost
  const liveProj = (appState.projects || []).find((p) => p.id === item.projectId);
  if (liveProj) {
    if (!liveProj.evaluation) liveProj.evaluation = { ketQua: "", danhGia: "", toiUu: "" };
    liveProj.evaluation[evalKey] = value;
  }
  persistState();
}

function setBatchItemStatus(itemId, newStatus) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;

  item.status = newStatus;
  if (newStatus === "approved") {
    const now = new Date();
    item.approvedAt = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 5)}`;
  } else {
    item.approvedAt = "";
  }
  recomputeBatchStatus(batch);
  persistState();
  renderAll();

  const labelMap = {
    draft: "Nháp",
    pending_approval: "Chờ duyệt (Admin nhận xét)",
    approved: "Đã duyệt OK"
  };
  showToast(`Dự án [${item.projectName}] → ${labelMap[newStatus] || newStatus}`);
}

function moveAllBatchItemsToPending() {
  const batch = getActiveBatch();
  if (!batch) return;
  let changed = 0;
  for (const item of batch.items || []) {
    if (item.status === "draft") {
      item.status = "pending_approval";
      changed += 1;
    }
  }
  recomputeBatchStatus(batch);
  persistState();
  renderAll();
  showToast(
    changed > 0
      ? `Đã chuyển ${changed} dự án từ Nháp sang trạng thái Chờ duyệt để Admin nhập nhận xét!`
      : "Tất cả dự án đã ở trạng thái Chờ duyệt hoặc Đã duyệt OK."
  );
}

function autoGenerateSingleBatchItemEval(itemId) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;
  const opts = getBatchExportOptions();
  const prep = prepareReportRowsAndDaily(item, opts);
  item.totals = { ...prep.totals };
  item.evaluation = generateAutoEvaluationObj(prep.rows, prep.totals);
  persistState();
  renderBatchReportsView();
  showToast(`Đã tự động gợi ý nhận xét cho dự án ${item.projectName} (${prep.rows.length} dòng đã chọn)!`);
}

function autoGenerateAllBatchEvaluations() {
  const batch = getActiveBatch();
  if (!batch) return;
  const opts = getBatchExportOptions();
  for (const item of batch.items || []) {
    const prep = prepareReportRowsAndDaily(item, opts);
    item.totals = { ...prep.totals };
    item.evaluation = generateAutoEvaluationObj(prep.rows, prep.totals);
  }
  persistState();
  renderBatchReportsView();
  showToast(`Đã tự động gợi ý nhận xét cho tất cả ${(batch.items || []).length} dự án!`);
}

function toggleBatchItemCampPanel(itemId) {
  if (expandedBatchCampPanels.has(itemId)) {
    expandedBatchCampPanels.delete(itemId);
  } else {
    expandedBatchCampPanels.add(itemId);
  }
  renderBatchReportsView();
}

function setBatchItemPickerMode(itemId, mode) {
  batchPickerModeMap[itemId] = mode === "direct_ad" ? "direct_ad" : "tree";
  renderBatchReportsView();
}

function getBatchItemExpandedCampSet(itemId) {
  if (!expandedBatchCampGroupsMap[itemId]) expandedBatchCampGroupsMap[itemId] = new Set();
  return expandedBatchCampGroupsMap[itemId];
}

function getBatchItemExpandedAdSetSet(itemId) {
  if (!expandedBatchAdSetGroupsMap[itemId]) expandedBatchAdSetGroupsMap[itemId] = new Set();
  return expandedBatchAdSetGroupsMap[itemId];
}

function toggleExpandBatchCampaignGroup(itemId, campKey) {
  const set = getBatchItemExpandedCampSet(itemId);
  if (set.has(campKey)) set.delete(campKey);
  else set.add(campKey);
  renderBatchReportsView();
}

function toggleExpandBatchAdSetGroup(itemId, adsetKey) {
  const set = getBatchItemExpandedAdSetSet(itemId);
  if (set.has(adsetKey)) set.delete(adsetKey);
  else set.add(adsetKey);
  renderBatchReportsView();
}

function onBatchItemCampSearch(itemId, query) {
  batchCampSearchMap[itemId] = query;
  renderBatchReportsView();
  const inputEl = document.getElementById(`batch-camp-search-${itemId}`);
  if (inputEl) {
    inputEl.focus();
    const len = inputEl.value.length;
    inputEl.setSelectionRange(len, len);
  }
}

function toggleBatchItemCampaign(itemId, agId, checked) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;
  const ag = (item.adGroups || []).find((g) => g.id === agId);
  if (!ag) return;
  ag.includeInReport = checked;
  const opts = getBatchExportOptions();
  if (checked && !isActiveCampaignRow(ag) && opts.onlyActiveAds) {
    const cb = document.getElementById("batch-opt-active-only");
    if (cb) cb.checked = false;
  }
  const selected = getReportSelectedAdGroups(item.adGroups || [], getBatchExportOptions().onlyActiveAds);
  item.totals = { ...computeTotalsFromAdGroups(selected) };
  persistState();
  renderBatchReportsView();
}

function toggleBatchItemCampaignGroup(itemId, campKey, checked) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;
  const query = normKeyPart(batchCampSearchMap[itemId] || "");
  applyToggleToMatchingItems(
    item.adGroups,
    (g) => {
      if (getAdItemCampaignKey(g) !== campKey) return false;
      if (!query) return true;
      return `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase().includes(query);
    },
    checked,
    () => getBatchExportOptions().onlyActiveAds,
    () => {
      const cb = document.getElementById("batch-opt-active-only");
      if (cb) cb.checked = false;
    }
  );
  const selected = getReportSelectedAdGroups(item.adGroups || [], getBatchExportOptions().onlyActiveAds);
  item.totals = { ...computeTotalsFromAdGroups(selected) };
  persistState();
  renderBatchReportsView();
}

function toggleBatchItemAdSetGroup(itemId, adsetKey, checked) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;
  const query = normKeyPart(batchCampSearchMap[itemId] || "");
  applyToggleToMatchingItems(
    item.adGroups,
    (g) => {
      if (getAdItemAdSetKey(g) !== adsetKey) return false;
      if (!query) return true;
      return `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase().includes(query);
    },
    checked,
    () => getBatchExportOptions().onlyActiveAds,
    () => {
      const cb = document.getElementById("batch-opt-active-only");
      if (cb) cb.checked = false;
    }
  );
  const selected = getReportSelectedAdGroups(item.adGroups || [], getBatchExportOptions().onlyActiveAds);
  item.totals = { ...computeTotalsFromAdGroups(selected) };
  persistState();
  renderBatchReportsView();
}

function selectBatchItemCampaignsPreset(itemId, preset) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;
  const query = (batchCampSearchMap[itemId] || "").trim().toLowerCase();
  const cb = document.getElementById("batch-opt-active-only");

  for (const g of item.adGroups || []) {
    const hay = `${g.campaignName || ""} ${g.adsetName || ""} ${g.adName || ""} ${g.name || ""}`.toLowerCase();
    const matches = !query || hay.includes(query);
    if (preset === "active") {
      g.includeInReport = isActiveCampaignRow(g);
    } else if (preset === "spend") {
      g.includeInReport = (Number(g.spend) || 0) > 0;
    } else if (preset === "all_visible") {
      if (matches) g.includeInReport = true;
    } else if (preset === "none_visible") {
      if (matches) g.includeInReport = false;
    }
  }
  if (preset === "spend" && cb) {
    const hasPausedSpend = (item.adGroups || []).some((g) => (Number(g.spend) || 0) > 0 && !isActiveCampaignRow(g));
    if (hasPausedSpend) cb.checked = false;
  }
  const selected = getReportSelectedAdGroups(item.adGroups || [], getBatchExportOptions().onlyActiveAds);
  item.totals = { ...computeTotalsFromAdGroups(selected) };
  persistState();
  renderBatchReportsView();
}

function approveAllBatchItems() {
  const batch = getActiveBatch();
  if (!batch) return;
  const now = new Date();
  const approvedAt = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 5)}`;
  for (const item of batch.items || []) {
    item.status = "approved";
    item.approvedAt = approvedAt;
  }
  recomputeBatchStatus(batch);
  persistState();
  renderAll();
  showToast(`✓ Đã duyệt OK toàn bộ ${(batch.items || []).length} dự án! Sẵn sàng bấm Xuất file ZIP.`);
}

function updateBatchExportOptions() {
  renderBatchReportsView();
}

function getBatchExportOptions() {
  const rowLvlEl = document.getElementById("batch-opt-row-level");
  return {
    onlyActiveAds: document.getElementById("batch-opt-active-only")?.checked !== false,
    reportRowLevel: rowLvlEl && rowLvlEl.value === "ad" ? "ad" : "adset",
    showExtendedCols: document.getElementById("batch-opt-extended-cols")?.checked === true,
    showPage2: document.getElementById("batch-opt-page2")?.checked !== false,
    showPage3: document.getElementById("batch-opt-page3")?.checked !== false
  };
}

function openBatchItemPreviewModal(itemId) {
  const batch = getActiveBatch();
  if (!batch) return;
  const item = (batch.items || []).find((i) => i.itemId === itemId);
  if (!item) return;

  const titleEl = document.getElementById("batch-preview-modal-title");
  if (titleEl) {
    titleEl.textContent = `Bản xem trước PDF: ${item.projectName} (${item.dateRange})`;
  }
  const sheetEl = document.getElementById("batch-preview-a4-sheet");
  if (sheetEl) {
    sheetEl.innerHTML = buildReportA4SheetHtml(item, getBatchExportOptions());
  }
  const approveBtn = document.getElementById("batch-preview-approve-btn");
  if (approveBtn) {
    if (item.status === "approved") {
      approveBtn.textContent = "✓ Đã duyệt OK";
      approveBtn.onclick = () => closeDialog("modal-batch-preview");
    } else {
      approveBtn.textContent = "✓ Duyệt OK dự án này";
      approveBtn.onclick = () => {
        setBatchItemStatus(item.itemId, "approved");
        closeDialog("modal-batch-preview");
      };
    }
  }
  openDialog("modal-batch-preview");
}

function deleteActiveBatch() {
  const batch = getActiveBatch();
  if (!batch) return;
  appState.batchReports = (appState.batchReports || []).filter((b) => b.id !== batch.id);
  currentBatchId = appState.batchReports.length > 0 ? appState.batchReports[0].id : "";
  persistState();
  renderAll();
  showToast(`Đã xóa đợt báo cáo "${batch.name}".`);
}

async function exportActiveBatchZip() {
  const batch = getActiveBatch();
  if (!batch || !batch.items || batch.items.length === 0) {
    showToast("Chưa có dự án nào trong đợt báo cáo để xuất ZIP!");
    return;
  }

  const approvedItems = batch.items.filter((i) => i.status === "approved");
  if (approvedItems.length === 0) {
    showToast("Chưa có dự án nào ở trạng thái Đã duyệt OK! Hãy chuyển Chờ duyệt, nhập nhận xét và nhấn '✓ Duyệt OK' trước khi xuất ZIP.");
    return;
  }

  const exportBtn = document.getElementById("btn-export-batch-zip");
  const origBtnHtml = exportBtn ? exportBtn.innerHTML : "";
  if (exportBtn) {
    exportBtn.disabled = true;
    exportBtn.innerHTML = `⏳ Đang tạo PDF & đóng gói ZIP (${approvedItems.length} dự án)...`;
  }

  const opts = getBatchExportOptions();
  const payloadItems = approvedItems.map((item) => {
    const selected = getReportSelectedAdGroups(item.adGroups || [], opts.onlyActiveAds);
    const liveTotals = computeTotalsFromAdGroups(selected);
    return {
      projectId: item.projectId,
      projectName: item.projectName,
      accountId: item.accountId,
      accountName: item.accountName,
      reportTitle: item.reportTitle,
      startDate: item.startDate,
      endDate: item.endDate,
      dateRange: item.dateRange,
      reportDate: item.reportDate,
      reportTime: item.reportTime,
      status: item.status,
      totals: liveTotals,
      evaluation: item.evaluation,
      sheetHtml: buildReportA4SheetHtml(item, opts)
    };
  });

  try {
    const res = await fetch("/api/export-batch-zip", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        batchName: batch.name,
        items: payloadItems
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }

    const blob = await res.blob();
    const headerFname = res.headers.get("X-Export-Filename");
    const fallbackFname = `BAO_CAO_HANG_LOAT_${getLocalIsoDate().replace(/-/g, "")}.zip`;
    const downloadName = headerFname || fallbackFname;

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = downloadName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);

    const now = new Date();
    const exportedAt = `${getLocalIsoDate(now)} ${now.toTimeString().slice(0, 8)}`;
    batch.exportedAt = exportedAt;
    if (approvedItems.length === batch.items.length) {
      batch.status = "exported";
    }

    // Archive every exported project into printedReports (SQLite) as well
    if (!Array.isArray(appState.printedReports)) appState.printedReports = [];
    for (const item of approvedItems) {
      appState.printedReports.unshift({
        id: "rep_zip_" + Date.now() + "_" + Math.floor(Math.random() * 10000),
        exportedAt,
        projectId: item.projectId,
        projectName: item.projectName,
        reportTitle: item.reportTitle,
        dateRange: item.dateRange,
        vatNote: item.vatNote,
        accountId: item.accountId,
        accountName: item.accountName,
        evaluation: JSON.parse(JSON.stringify(item.evaluation || {})),
        totals: JSON.parse(JSON.stringify(item.totals || {})),
        adGroups: JSON.parse(JSON.stringify(item.adGroups || [])),
        dailyMetrics: JSON.parse(JSON.stringify(item.dailyMetrics || []))
      });
    }

    appState.syncLogs.unshift({
      time: exportedAt,
      type: "manual",
      message: `[Xuất ZIP thành công] Đợt "${batch.name}" — Đã đóng gói ${approvedItems.length} file PDF + bảng tổng hợp CSV vào file ${downloadName}.`
    });

    persistState();
    renderAll();
    showToast(`📦 Đã xuất thành công file ZIP "${downloadName}" gồm ${approvedItems.length} báo cáo PDF + 1 file CSV tổng hợp!`);
  } catch (err) {
    showToast(`Lỗi khi xuất file ZIP: ${err.message}`);
  } finally {
    if (exportBtn) {
      exportBtn.disabled = false;
      exportBtn.innerHTML = origBtnHtml;
    }
  }
}

function renderBatchReportsView() {
  const batches = appState.batchReports || [];
  const navPill = document.getElementById("nav-batch-pending-pill");
  const pendingTotal = batches.reduce(
    (sum, b) =>
      sum + (b.items || []).filter((i) => i.status === "draft" || i.status === "pending_approval").length,
    0
  );
  if (navPill) {
    if (pendingTotal > 0) {
      navPill.style.display = "inline-flex";
      navPill.textContent = String(pendingTotal);
    } else {
      navPill.style.display = "none";
    }
  }

  const emptyEl = document.getElementById("batch-empty-state");
  const activeEl = document.getElementById("batch-active-container");
  if (!emptyEl || !activeEl) return;

  if (batches.length === 0) {
    emptyEl.style.display = "block";
    activeEl.style.display = "none";
    return;
  }

  emptyEl.style.display = "none";
  activeEl.style.display = "block";

  const activeBatch = getActiveBatch();
  if (!activeBatch) return;
  currentBatchId = activeBatch.id;

  const countBadge = document.getElementById("batch-total-count-badge");
  if (countBadge) countBadge.textContent = `${batches.length} đợt báo cáo`;

  // Render batch selector list
  const selListEl = document.getElementById("batch-selector-list");
  if (selListEl) {
    selListEl.innerHTML = batches
      .map((b) => {
        const total = (b.items || []).length;
        const okCnt = (b.items || []).filter((i) => i.status === "approved").length;
        const meta = getBatchStatusMeta(b.status);
        return `
        <button type="button" class="batch-job-pill ${b.id === activeBatch.id ? "active" : ""}" onclick="selectBatchJob('${escapeHtml(b.id)}')">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px;">
            <strong style="font-size: 13px; color: var(--color-ink-black);">${escapeHtml(b.name)}</strong>
            <span class="batch-status-badge ${meta.cls}" style="font-size: 10.5px; padding: 2px 7px;">${okCnt}/${total} OK</span>
          </div>
          <div style="font-size: 11px; color: var(--color-warm-gray);">
            Kỳ: ${escapeHtml(b.dateRange)} · Tạo: ${escapeHtml(b.createdAt)}
          </div>
        </button>
      `;
      })
      .join("");
  }

  // Active batch stats
  const items = activeBatch.items || [];
  const draftCnt = items.filter((i) => i.status === "draft").length;
  const pendingCnt = items.filter((i) => i.status === "pending_approval").length;
  const approvedCnt = items.filter((i) => i.status === "approved").length;
  const statusMeta = getBatchStatusMeta(activeBatch.status);

  const titleEl = document.getElementById("active-batch-title");
  if (titleEl) titleEl.textContent = activeBatch.name;

  const badgeEl = document.getElementById("active-batch-status-badge");
  if (badgeEl) {
    badgeEl.className = `batch-status-badge ${statusMeta.cls}`;
    badgeEl.textContent = statusMeta.label;
  }

  const metaEl = document.getElementById("active-batch-meta");
  if (metaEl) {
    metaEl.innerHTML = `Kỳ dữ liệu: <strong>${escapeHtml(activeBatch.dateRange)}</strong> · Thời điểm làm báo cáo: <strong>${escapeHtml(activeBatch.reportTime || "")} ${escapeHtml(formatIsoToVNDate(activeBatch.reportDate || ""))}</strong> · Tiến độ duyệt: <strong style="color: var(--color-positive-green);">${approvedCnt}/${items.length} dự án OK</strong>${activeBatch.exportedAt ? ` · Xuất ZIP lúc: <strong>${escapeHtml(activeBatch.exportedAt)}</strong>` : ""}`;
  }

  const exportBtn = document.getElementById("btn-export-batch-zip");
  if (exportBtn) {
    if (approvedCnt === items.length && items.length > 0) {
      exportBtn.innerHTML = `📦 Xuất file ZIP tất cả ${approvedCnt} dự án (PDF)`;
    } else if (approvedCnt > 0) {
      exportBtn.innerHTML = `📦 Xuất file ZIP (${approvedCnt}/${items.length} dự án đã OK)`;
    } else {
      exportBtn.innerHTML = `📦 Xuất file ZIP (Cần duyệt OK trước)`;
    }
  }

  // Render 4-step workflow stepper
  const stepperEl = document.getElementById("batch-stepper-row");
  if (stepperEl) {
    const s1Done = items.length > 0;
    const s2Done = draftCnt === 0 && items.length > 0;
    const s3Done = approvedCnt === items.length && items.length > 0;
    const s4Done = Boolean(activeBatch.exportedAt);

    stepperEl.innerHTML = `
      <div class="batch-step-box ${s1Done ? "done" : "active"}">
        <div style="font-weight: 600; color: var(--color-ink-black);">1. Danh sách Nháp</div>
        <div style="color: var(--color-warm-gray); margin-top: 2px;">${items.length} dự án (${draftCnt} đang ở Nháp)</div>
      </div>
      <div class="batch-step-box ${s2Done ? "done" : (pendingCnt > 0 ? "active" : "")}">
        <div style="font-weight: 600; color: var(--color-ink-black);">2. Chuyển Chờ duyệt</div>
        <div style="color: var(--color-warm-gray); margin-top: 2px;">${pendingCnt} dự án đang chờ Admin nhận xét</div>
      </div>
      <div class="batch-step-box ${s3Done ? "done" : (pendingCnt > 0 || approvedCnt > 0 ? "active" : "")}">
        <div style="font-weight: 600; color: var(--color-ink-black);">3. Admin Nhận xét &amp; Duyệt OK</div>
        <div style="color: var(--color-warm-gray); margin-top: 2px;">Đã duyệt OK: <strong>${approvedCnt}/${items.length}</strong> dự án</div>
      </div>
      <div class="batch-step-box ${s4Done ? "done" : (s3Done ? "active" : "")}">
        <div style="font-weight: 600; color: var(--color-ink-black);">4. Xuất file ZIP</div>
        <div style="color: var(--color-warm-gray); margin-top: 2px;">${s4Done ? `Đã xuất lúc ${escapeHtml(activeBatch.exportedAt)}` : (s3Done ? "Sẵn sàng đóng gói PDF + CSV" : "Duyệt OK để xuất ZIP")}</div>
      </div>
    `;
  }

  // Render filter pills
  const filterPillsEl = document.getElementById("batch-item-filter-pills");
  if (filterPillsEl) {
    const filters = [
      { key: "all", label: `Tất cả (${items.length})` },
      { key: "draft", label: `📝 Nháp (${draftCnt})` },
      { key: "pending_approval", label: `⏳ Chờ duyệt (${pendingCnt})` },
      { key: "approved", label: `✅ Đã duyệt OK (${approvedCnt})` }
    ];
    filterPillsEl.innerHTML = filters
      .map(
        (f) => `
      <button type="button" class="scope-pill ${currentBatchItemFilter === f.key ? "active" : ""}" onclick="setBatchItemFilter('${f.key}')">
        ${f.label}
      </button>
    `
      )
      .join("");
  }

  // Render project cards in active batch
  const itemsListEl = document.getElementById("batch-items-list");
  if (itemsListEl) {
    const visibleItems = items.filter((it) =>
      currentBatchItemFilter === "all" ? true : it.status === currentBatchItemFilter
    );

    if (visibleItems.length === 0) {
      itemsListEl.innerHTML = `
        <div style="text-align: center; padding: 28px; color: var(--color-warm-gray); font-size: 13px; border: 1px dashed var(--color-stone-border); border-radius: 10px;">
          Không có dự án nào trong bộ lọc trạng thái này.
        </div>
      `;
      return;
    }

    const batchOpts = getBatchExportOptions();
    itemsListEl.innerHTML = visibleItems
      .map((item, idx) => {
        const stMeta = getBatchStatusMeta(item.status);
        const allItemGroups = item.adGroups || [];
        const selectedItemGroups = getReportSelectedAdGroups(allItemGroups, batchOpts.onlyActiveAds);
        const tot = computeTotalsFromAdGroups(selectedItemGroups);
        const ev = item.evaluation || { ketQua: "", danhGia: "", toiUu: "" };
        const isCampPanelOpen = expandedBatchCampPanels.has(item.itemId);
        const searchQ = (batchCampSearchMap[item.itemId] || "").trim();
        const pickerMode = batchPickerModeMap[item.itemId] === "direct_ad" ? "direct_ad" : "tree";
        const itemPrep = prepareReportRowsAndDaily(item, batchOpts);

        const campPanelHtml = isCampPanelOpen
          ? (() => {
              const rowsHtml = buildPickerChecklistHtml(allItemGroups, {
                mode: pickerMode,
                onlyActive: batchOpts.onlyActiveAds,
                searchQuery: searchQ,
                expandedCampSet: getBatchItemExpandedCampSet(item.itemId),
                expandedAdSetSet: getBatchItemExpandedAdSetSet(item.itemId),
                onToggleItem: `toggleBatchItemCampaign.bind(null, decodeURIComponent('${encodeJsAttrArg(item.itemId)}'))`,
                onToggleCampGroup: `toggleBatchItemCampaignGroup.bind(null, decodeURIComponent('${encodeJsAttrArg(item.itemId)}'))`,
                onToggleAdSetGroup: `toggleBatchItemAdSetGroup.bind(null, decodeURIComponent('${encodeJsAttrArg(item.itemId)}'))`,
                onToggleExpandCamp: `toggleExpandBatchCampaignGroup.bind(null, decodeURIComponent('${encodeJsAttrArg(item.itemId)}'))`,
                onToggleExpandAdSet: `toggleExpandBatchAdSetGroup.bind(null, decodeURIComponent('${encodeJsAttrArg(item.itemId)}'))`
              });

              return `
              <div class="batch-camp-selector-panel">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 8px;">
                  <span style="font-size: 12px; font-weight: 600; color: var(--color-ink-black);">🎯 Chọn Nhóm QC / Quảng cáo cho ${escapeHtml(item.projectName)} (${selectedItemGroups.length}/${allItemGroups.length} mục · Xuất ${itemPrep.rows.length} dòng ${batchOpts.reportRowLevel === "ad" ? "QC lẻ" : "Nhóm QC"})</span>
                  <div style="display: flex; gap: 5px; flex-wrap: wrap;">
                    <button type="button" class="btn-ghost btn-sm" style="height: 23px; padding: 0 8px; font-size: 11px;" onclick="selectBatchItemCampaignsPreset('${escapeHtml(item.itemId)}', 'active')">🟢 Chỉ đang chạy</button>
                    <button type="button" class="btn-ghost btn-sm" style="height: 23px; padding: 0 8px; font-size: 11px;" onclick="selectBatchItemCampaignsPreset('${escapeHtml(item.itemId)}', 'spend')">💰 Có chi tiêu</button>
                    <button type="button" class="btn-ghost btn-sm" style="height: 23px; padding: 0 8px; font-size: 11px;" onclick="selectBatchItemCampaignsPreset('${escapeHtml(item.itemId)}', 'all_visible')">✓ Chọn hết</button>
                    <button type="button" class="btn-ghost btn-sm" style="height: 23px; padding: 0 8px; font-size: 11px;" onclick="selectBatchItemCampaignsPreset('${escapeHtml(item.itemId)}', 'none_visible')">✕ Bỏ chọn</button>
                  </div>
                </div>
                <div class="picker-mode-tabs">
                  <button type="button" class="picker-mode-btn ${pickerMode === "tree" ? "active" : ""}" onclick="setBatchItemPickerMode('${escapeHtml(item.itemId)}', 'tree')">
                    📂 Theo cây Nhóm QC ▸ QC con
                  </button>
                  <button type="button" class="picker-mode-btn ${pickerMode === "direct_ad" ? "active" : ""}" onclick="setBatchItemPickerMode('${escapeHtml(item.itemId)}', 'direct_ad')">
                    📄 Chọn trực tiếp Quảng cáo
                  </button>
                </div>
                <input type="search" id="batch-camp-search-${escapeHtml(item.itemId)}" class="seline-input" style="padding: 5px 9px; font-size: 12px; margin-bottom: 6px;" value="${escapeHtml(searchQ)}" placeholder="Tìm theo tên Page / chiến dịch / nhóm QC / quảng cáo..." oninput="onBatchItemCampSearch('${escapeHtml(item.itemId)}', this.value)" />
                <div class="report-camp-checklist">${rowsHtml}</div>
              </div>
            `;
            })()
          : "";

        let actionBtnsHtml = "";
        if (item.status === "draft") {
          actionBtnsHtml = `
            <button type="button" class="btn-outline-cyan btn-sm" onclick="setBatchItemStatus('${escapeHtml(item.itemId)}', 'pending_approval')">
              ⏳ Chuyển Chờ duyệt →
            </button>
            <button type="button" class="btn-ghost btn-sm" onclick="setBatchItemStatus('${escapeHtml(item.itemId)}', 'approved')">
              ✓ Duyệt OK luôn
            </button>
          `;
        } else if (item.status === "pending_approval") {
          actionBtnsHtml = `
            <button type="button" class="btn-ghost btn-sm" onclick="setBatchItemStatus('${escapeHtml(item.itemId)}', 'draft')">
              ← Về Nháp
            </button>
            <button type="button" class="btn-primary" style="padding: 5px 12px; font-size: 12px;" onclick="setBatchItemStatus('${escapeHtml(item.itemId)}', 'approved')">
              ✓ Duyệt OK dự án này
            </button>
          `;
        } else {
          actionBtnsHtml = `
            <button type="button" class="btn-ghost btn-sm" onclick="setBatchItemStatus('${escapeHtml(item.itemId)}', 'pending_approval')">
              ✎ Mở sửa lại
            </button>
          `;
        }

        return `
        <div class="batch-item-card status-${escapeHtml(item.status)}">
          <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
            <div>
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span style="font-size: 12px; font-weight: 700; color: var(--color-warm-gray);">#${idx + 1}</span>
                <strong style="font-size: 15px; color: var(--color-ink-black);">📁 ${escapeHtml(item.projectName)}</strong>
                <span class="batch-status-badge ${stMeta.cls}">${stMeta.label}</span>
                ${item.approvedAt ? `<span style="font-size: 11px; color: var(--color-positive-green);">Duyệt lúc ${escapeHtml(item.approvedAt)}</span>` : ""}
              </div>
              <div style="font-size: 12px; color: var(--color-warm-gray); margin-top: 4px;">
                TK Ads: <strong>${escapeHtml(item.accountName)}</strong> (${escapeHtml(item.accountId)}) · Kỳ: <strong>${escapeHtml(item.dateRange)}</strong> · Đang chọn in PDF: <strong>${itemPrep.rows.length} dòng ${batchOpts.reportRowLevel === "ad" ? "QC lẻ" : "Nhóm QC"}</strong> (${selectedItemGroups.length}/${allItemGroups.length} mục)
              </div>
            </div>

            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
              <button type="button" class="btn-ghost btn-sm" onclick="toggleBatchItemCampPanel('${escapeHtml(item.itemId)}')">
                🎯 Chọn Nhóm / QC (${selectedItemGroups.length}/${allItemGroups.length})
              </button>
              <button type="button" class="btn-ghost btn-sm" onclick="openBatchItemPreviewModal('${escapeHtml(item.itemId)}')">
                👁 Xem trước A4
              </button>
              <button type="button" class="btn-ghost btn-sm" onclick="autoGenerateSingleBatchItemEval('${escapeHtml(item.itemId)}')">
                ✨ Gợi ý nhận xét
              </button>
              ${actionBtnsHtml}
            </div>
          </div>

          ${campPanelHtml}

          <!-- Compact Metrics Bar -->
          <div class="batch-metrics-strip">
            <div>
              <div style="font-size: 10.5px; color: var(--color-ash-gray);">CHI PHÍ</div>
              <div style="font-size: 13.5px; font-weight: 600; color: var(--color-ink-black);">${fmtVN(tot.spend)}đ</div>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--color-ash-gray);">TIN NHẮN</div>
              <div style="font-size: 13.5px; font-weight: 600; color: var(--color-positive-green);">${fmtVN(tot.messages)}</div>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--color-ash-gray);">CP/KQ</div>
              <div style="font-size: 13.5px; font-weight: 600; color: var(--color-ink-black);">${tot.cpr > 0 ? `${fmtVN(tot.cpr)}đ` : "—"}</div>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--color-ash-gray);">GMV (ROAS)</div>
              <div style="font-size: 13.5px; font-weight: 600; color: var(--color-ink-black);">${fmtVN(tot.gmv)}đ (${tot.roas || "0.00"}x)</div>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--color-ash-gray);">TƯƠNG TÁC</div>
              <div style="font-size: 13.5px; font-weight: 600; color: var(--color-ink-black);">${fmtVN(tot.engagement)}</div>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--color-ash-gray);">TIẾP CẬN</div>
              <div style="font-size: 13.5px; font-weight: 600; color: var(--color-ink-black);">${fmtVN(tot.reach)}</div>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--color-ash-gray);">CPC TB</div>
              <div style="font-size: 13.5px; font-weight: 600; color: var(--color-ink-black);">${tot.avgCpc > 0 ? `${fmtVN(tot.avgCpc)}đ` : "—"}</div>
            </div>
          </div>

          <!-- Inline Admin Title + Commentary Editor -->
          <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 10px; margin-bottom: 10px;">
            <div>
              <label style="display: block; font-size: 11px; font-weight: 600; color: var(--color-warm-gray); margin-bottom: 3px;">Tiêu đề trang 1 PDF</label>
              <input type="text" class="seline-input" style="padding: 6px 10px; font-size: 12.5px;" value="${escapeHtml(item.reportTitle || "")}" oninput="updateBatchItemField('${escapeHtml(item.itemId)}', 'reportTitle', this.value)" />
            </div>
            <div>
              <label style="display: block; font-size: 11px; font-weight: 600; color: var(--color-warm-gray); margin-bottom: 3px;">Ghi chú VAT</label>
              <input type="text" class="seline-input" style="padding: 6px 10px; font-size: 12.5px;" value="${escapeHtml(item.vatNote || "")}" oninput="updateBatchItemField('${escapeHtml(item.itemId)}', 'vatNote', this.value)" />
            </div>
          </div>

          <div class="batch-eval-grid">
            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 4px;">1. KẾT QUẢ (Admin nhập nhận xét)</label>
              <textarea class="seline-textarea" style="min-height: 68px; font-size: 12.5px;" placeholder="Nhập tổng kết quả đạt được..." oninput="updateBatchItemEval('${escapeHtml(item.itemId)}', 'ketQua', this.value)">${escapeHtml(ev.ketQua || "")}</textarea>
            </div>
            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 4px;">2. ĐÁNH GIÁ (Admin nhập nhận xét)</label>
              <textarea class="seline-textarea" style="min-height: 68px; font-size: 12.5px;" placeholder="Nhập đánh giá hiệu quả từng nhóm quảng cáo..." oninput="updateBatchItemEval('${escapeHtml(item.itemId)}', 'danhGia', this.value)">${escapeHtml(ev.danhGia || "")}</textarea>
            </div>
            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: var(--color-ink-black); margin-bottom: 4px;">3. THỰC HIỆN TỐI ƯU (Admin nhập kế hoạch)</label>
              <textarea class="seline-textarea" style="min-height: 68px; font-size: 12.5px;" placeholder="Nhập hướng tối ưu tiếp theo..." oninput="updateBatchItemEval('${escapeHtml(item.itemId)}', 'toiUu', this.value)">${escapeHtml(ev.toiUu || "")}</textarea>
            </div>
          </div>
        </div>
      `;
      })
      .join("");
    applyIndeterminateCheckboxes(itemsListEl);
  }
}

window.addEventListener("DOMContentLoaded", initApp);
