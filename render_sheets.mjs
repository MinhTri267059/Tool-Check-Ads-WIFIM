// Helper for seed_test_data.py: renders A4 sheet HTML and computes live totals with the real app.js builders.
// stdin: {"items":[reportData...], "opts":{...}}  ->  stdout: JSON array of {sheetHtml, totals}
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const stub = () => ({ value: "", checked: true, innerHTML: "", style: {}, classList: { toggle() {} } });
const ctx = {
  console, Date, Math, Set, Map, JSON, Array, Object, Number, String, Boolean, RegExp, Error, Promise,
  setTimeout, clearTimeout,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  fetch: async () => ({ ok: false }),
  document: { getElementById: stub, querySelectorAll: () => [], createElement: stub, body: { appendChild() {} } },
  window: { addEventListener() {}, print() {} }
};
vm.runInNewContext(fs.readFileSync(path.join(root, "app.js"), "utf8"), ctx, { filename: "app.js" });

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const opts = input.opts || {};
const out = input.items.map((item) => {
  const prep = ctx.prepareReportRowsAndDaily(item, opts);
  return {
    sheetHtml: ctx.buildReportA4SheetHtml(item, opts),
    totals: prep.totals
  };
});
process.stdout.write(JSON.stringify(out));
