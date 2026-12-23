// Helper for seed_test_data.py: renders A4 sheet HTML and computes live totals using native ES Modules.
// stdin: {"items":[reportData...], "opts":{...}}  ->  stdout: JSON array of {sheetHtml, totals}
import fs from "node:fs";
import {
  buildReportA4SheetHtml,
  prepareReportRowsAndDaily
} from "./frontend/shared/report-a4/index.js";

const input = JSON.parse(fs.readFileSync(0, "utf8"));
const opts = input.opts || {};
const out = (input.items || []).map((item) => {
  const prep = prepareReportRowsAndDaily(item, opts);
  return {
    sheetHtml: buildReportA4SheetHtml(item, opts),
    totals: prep.totals
  };
});
process.stdout.write(JSON.stringify(out));
