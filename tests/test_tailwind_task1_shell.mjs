import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const EMOJI_RE = /\p{Extended_Pictographic}/u;

function extractPrintBlock(cssText) {
  const idx = cssText.indexOf("@media print");
  if (idx === -1) return "";
  const openBrace = cssText.indexOf("{", idx);
  if (openBrace === -1) return "";
  let depth = 0;
  for (let i = openBrace; i < cssText.length; i++) {
    if (cssText[i] === "{") depth += 1;
    else if (cssText[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        return cssText.slice(idx, i + 1);
      }
    }
  }
  return "";
}

function extractCssRule(cssText, selectorPattern) {
  const re = new RegExp(`${selectorPattern}\\s*\\{([^}]*)\\}`, "m");
  const match = cssText.match(re);
  return match ? match[1] : "";
}

test("Task 1.1: index.html implements Fixed Left Sidebar, Slim 52px Topbar, Date Popover, and preserves all required DOM & modal IDs", () => {
  const indexHtml = fs.readFileSync(path.join(REPO_ROOT, "index.html"), "utf8");

  const requiredNewShellIds = [
    "app-sidebar",
    "app-topbar",
    "btn-date-popover",
    "date-filter-popover",
    "sidebar-projects-list",
    "topbar-breadcrumb"
  ];
  for (const id of requiredNewShellIds) {
    assert.ok(
      indexHtml.includes(`id="${id}"`),
      `index.html must contain new App Shell element id="${id}"`
    );
  }

  const preservedFilterAndChromeIds = [
    "global-project-select",
    "global-filter-bar",
    "fb-date-preset",
    "fb-start-date",
    "fb-start-time",
    "fb-end-date",
    "fb-end-time",
    "fb-compare-preset",
    "fb-cmp-start-date",
    "fb-cmp-end-date",
    "active-date-range-label",
    "last-sync-label",
    "btn-manual-sync",
    "app-outlet",
    "footer-db-meta",
    "top-accounts-count-label",
    "nav-batch-pending-pill",
    "btn-nav-add-account",
    "btn-nav-add-project",
    "btn-nav-help",
    "toast-container"
  ];
  for (const id of preservedFilterAndChromeIds) {
    assert.ok(
      indexHtml.includes(`id="${id}"`),
      `index.html must preserve existing filter/chrome element id="${id}"`
    );
  }

  const preservedModalIds = [
    "modal-add-account",
    "modal-renew-cookie",
    "modal-add-project",
    "modal-link-project",
    "modal-login-guide",
    "modal-select-report",
    "modal-create-batch",
    "modal-add-adgroup",
    "modal-add-daily",
    "modal-html-preview"
  ];
  for (const modalId of preservedModalIds) {
    assert.ok(
      indexHtml.includes(`<dialog id="${modalId}"`),
      `index.html must preserve shared modal <dialog id="${modalId}">`
    );
  }
});

test("Task 1.2: index.html has zero .top-nav, zero btn-outline-cyan, zero uppercase .caption-text eyebrows, zero emojis, and <= 8 strict data-icon attributes", () => {
  const indexHtml = fs.readFileSync(path.join(REPO_ROOT, "index.html"), "utf8");

  assert.equal(
    indexHtml.includes("top-nav"),
    false,
    "index.html must have ZERO legacy .top-nav classes"
  );
  assert.equal(
    indexHtml.includes("btn-outline-cyan"),
    false,
    "index.html must have ZERO btn-outline-cyan occurrences (85-10-5 rule)"
  );
  assert.equal(
    indexHtml.includes("caption-text"),
    false,
    "index.html must have ZERO uppercase .caption-text eyebrow headings"
  );
  assert.equal(
    EMOJI_RE.test(indexHtml),
    false,
    "index.html must contain ZERO emojis"
  );

  const iconMatches = [...indexHtml.matchAll(/data-icon="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(
    iconMatches.length <= 8,
    `index.html must have at most 8 data-icon attributes, found ${iconMatches.length}: ${iconMatches.join(", ")}`
  );

  const allowedIcons = new Set([
    "dashboard",
    "users",
    "file-text",
    "package",
    "clock",
    "calendar",
    "refresh",
    "sliders",
    "layers",
    "x"
  ]);
  for (const name of iconMatches) {
    assert.ok(
      allowedIcons.has(name),
      `Unexpected data-icon="${name}" in index.html`
    );
  }
  for (const requiredNavIcon of ["dashboard", "users", "file-text", "package", "clock", "calendar", "refresh"]) {
    assert.ok(
      iconMatches.includes(requiredNavIcon),
      `index.html must include functional data-icon="${requiredNavIcon}"`
    );
  }

  // Ensure zero data-icon inside #btn-nav-add-account, #btn-nav-add-project, #btn-nav-help, and any <dialog>
  for (const btnId of ["btn-nav-add-account", "btn-nav-add-project", "btn-nav-help"]) {
    const btnRe = new RegExp(`<button[^>]*id="${btnId}"[^>]*>[\\s\\S]*?<\\/button>`, "m");
    const btnHtml = indexHtml.match(btnRe)?.[0] || "";
    assert.ok(btnHtml.length > 0, `Button #${btnId} must exist`);
    assert.equal(
      btnHtml.includes("data-icon"),
      false,
      `#${btnId} must have ZERO data-icon attributes`
    );
  }

  const dialogBlocks = indexHtml.match(/<dialog[\s\S]*?<\/dialog>/g) || [];
  assert.equal(dialogBlocks.length, 10, "Must have all 10 <dialog> blocks");
  for (const dlg of dialogBlocks) {
    assert.equal(
      dlg.includes("data-icon="),
      false,
      "Modal <dialog> blocks must have ZERO data-icon attributes"
    );
  }
});

test("Task 1.3: frontend/styles/shell.css enforces 232px sidebar, 52px topbar, and @media print full-width isolation", () => {
  const shellCss = fs.readFileSync(path.join(REPO_ROOT, "frontend", "styles", "shell.css"), "utf8");
  assert.equal(EMOJI_RE.test(shellCss), false, "shell.css must have ZERO emojis");
  assert.ok(shellCss.includes("232px"), "shell.css must define 232px sidebar width");
  assert.ok(shellCss.includes("52px"), "shell.css must define 52px slim topbar height");

  const printBlock = extractPrintBlock(shellCss);
  assert.ok(printBlock.length > 0, "shell.css must contain @media print block");

  for (const hiddenSel of ["#app-sidebar", "#app-topbar", "#date-filter-popover"]) {
    assert.ok(
      printBlock.includes(hiddenSel),
      `@media print in shell.css must hide ${hiddenSel}`
    );
  }
  assert.ok(
    /display\s*:\s*none\s*!important/.test(printBlock),
    "@media print must set display: none !important on hidden shell chrome"
  );

  for (const resetSel of [".app-shell", ".app-main", "#app-outlet"]) {
    assert.ok(
      printBlock.includes(resetSel),
      `@media print in shell.css must reset ${resetSel} to full width`
    );
  }
  assert.ok(/display\s*:\s*block\s*!important/.test(printBlock), "@media print must set display: block !important");
  assert.ok(/width\s*:\s*100%\s*!important/.test(printBlock), "@media print must set width: 100% !important");
  assert.ok(/margin\s*:\s*0\s*!important/.test(printBlock), "@media print must set margin: 0 !important");
  assert.ok(/padding\s*:\s*0\s*!important/.test(printBlock), "@media print must set padding: 0 !important");
});

test("Task 1.4: frontend/styles/base.css enforces strict 6-step type scale (28/20/15/14/13/12px) and sentence-case 13px .seline-table th", () => {
  const baseCss = fs.readFileSync(path.join(REPO_ROOT, "frontend", "styles", "base.css"), "utf8");
  assert.equal(EMOJI_RE.test(baseCss), false, "base.css must have ZERO emojis");

  for (const px of ["28px", "20px", "15px", "14px", "13px", "12px"]) {
    assert.ok(baseCss.includes(px), `base.css must define type scale step ${px}`);
  }

  const kpiValueRule = extractCssRule(baseCss, "\\.kpi-value");
  assert.ok(/font-size\s*:\s*28px/.test(kpiValueRule), ".kpi-value must use 28px font-size");
  assert.ok(/font-weight\s*:\s*600/.test(kpiValueRule), ".kpi-value must use 600 SemiBold weight");

  const pageTitleRule = extractCssRule(baseCss, "\\.page-title");
  assert.ok(/font-size\s*:\s*20px/.test(pageTitleRule), ".page-title must use 20px font-size");
  assert.ok(/font-weight\s*:\s*600/.test(pageTitleRule), ".page-title must use 600 SemiBold weight");

  const subheadingRule = extractCssRule(baseCss, "\\.subheading");
  assert.ok(/font-size\s*:\s*15px/.test(subheadingRule), ".subheading must use 15px font-size");

  const tableTdRule = extractCssRule(baseCss, "\\.seline-table\\s+td");
  assert.ok(/font-size\s*:\s*14px/.test(tableTdRule), ".seline-table td must use 14px font-size");

  const tableThRule = extractCssRule(baseCss, "\\.seline-table\\s+th");
  assert.ok(tableThRule.length > 0, "base.css must define .seline-table th");
  assert.ok(/font-size\s*:\s*13px/.test(tableThRule), ".seline-table th must be 13px");
  assert.equal(
    /text-transform\s*:\s*uppercase/i.test(tableThRule),
    false,
    ".seline-table th must NOT use text-transform: uppercase"
  );

  const deltaPillRule = extractCssRule(baseCss, "\\.delta-pill");
  assert.ok(/font-size\s*:\s*12px/.test(deltaPillRule), ".delta-pill must use 12px micro tier");
});

test("Task 1.5: frontend/main.js keeps icon() calls <= 2, zero emojis/btn-outline-cyan, and renders breadcrumbs + pinned projects + popover helpers", async () => {
  const mainPath = path.join(REPO_ROOT, "frontend", "main.js");
  const mainJs = fs.readFileSync(mainPath, "utf8");

  assert.equal(EMOJI_RE.test(mainJs), false, "frontend/main.js must have ZERO emojis");
  assert.equal(mainJs.includes("btn-outline-cyan"), false, "frontend/main.js must have ZERO btn-outline-cyan");

  const iconCalls = mainJs.match(/\bicon\s*\(/g) || [];
  assert.ok(
    iconCalls.length <= 2,
    `frontend/main.js must keep icon() calls <= 2, found ${iconCalls.length}`
  );

  assert.ok(mainJs.includes("date-filter-popover"), "main.js must manage #date-filter-popover");
  assert.ok(mainJs.includes("Escape"), "main.js must dismiss popover on Escape key");
  assert.ok(mainJs.includes("sidebar-projects-list"), "main.js must populate #sidebar-projects-list");
  assert.ok(mainJs.includes("topbar-breadcrumb"), "main.js must update #topbar-breadcrumb");

  const mainMod = await import(pathToFileURL(mainPath).href);
  assert.equal(typeof mainMod.computeTopbarBreadcrumb, "function", "main.js must export computeTopbarBreadcrumb");
  assert.equal(typeof mainMod.renderSidebarProjectsHtml, "function", "main.js must export renderSidebarProjectsHtml");

  const sampleState = {
    projects: [
      { id: "proj_1", name: "MASTER PANDA" },
      { id: "proj_2", name: "CÁT TƯỜNG MINH" }
    ]
  };
  assert.equal(mainMod.computeTopbarBreadcrumb({ pathname: "/dashboard" }, sampleState), "Tổng quan hệ thống");
  assert.equal(
    mainMod.computeTopbarBreadcrumb({ pathname: "/projects/proj_1", params: { id: "proj_1" } }, sampleState),
    "Dự án / MASTER PANDA"
  );
  assert.equal(mainMod.computeTopbarBreadcrumb({ pathname: "/accounts" }, sampleState), "Tài khoản & Dự án");
  assert.equal(mainMod.computeTopbarBreadcrumb({ pathname: "/reports" }, sampleState), "Xuất báo cáo PDF");
  assert.equal(mainMod.computeTopbarBreadcrumb({ pathname: "/batch" }, sampleState), "Báo cáo hàng loạt");
  assert.equal(mainMod.computeTopbarBreadcrumb({ pathname: "/history" }, sampleState), "Lịch sử & Bản lưu");

  const pinnedHtml = mainMod.renderSidebarProjectsHtml(sampleState.projects, "proj_2");
  assert.ok(pinnedHtml.includes('/projects/proj_1') && pinnedHtml.includes("MASTER PANDA"));
  assert.ok(pinnedHtml.includes('/projects/proj_2') && pinnedHtml.includes("active"));
});
