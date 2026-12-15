"""Demo data seeder (3-tier Campaign > Ad Set > Ad) + sample report ZIP exporter.

Usage:
    python seed_test_data.py                       # seed ads_monitor.db for browser testing
    python seed_test_data.py --export-zip sample_reports.zip   # also write a ready-to-send ZIP

The app itself never loads this data; it only runs when you call this script.
"""
import argparse
import copy
import json
import os
import subprocess
import sys

import database

HERE = os.path.dirname(os.path.abspath(__file__))
DATES = [("2026-12-09", "09/12"), ("2026-12-10", "10/12"), ("2026-12-11", "11/12"),
         ("2026-12-12", "12/12"), ("2026-12-13", "13/12"), ("2026-12-14", "14/12"),
         ("2026-12-15", "15/12")]

# (campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name, active, daily_spend, daily_msgs, included)
IZHOME_ADS = [
    ("c1", "Mosfly Window HCM - tn - 14.10", "as1", "Nhóm 01 - Tệp Nhà Phố HCM", "ad11", "Bài QC 1 - Video Lắp Cửa Lưới", True, 70000, 3, True),
    ("c1", "Mosfly Window HCM - tn - 14.10", "as1", "Nhóm 01 - Tệp Nhà Phố HCM", "ad12", "Bài QC 2 - Ảnh Báo Giá Tháng 12", True, 45000, 2, True),
    ("c1", "Mosfly Window HCM - tn - 14.10", "as1", "Nhóm 01 - Tệp Nhà Phố HCM", "ad13", "Bài Test Cũ (Không đưa vào báo cáo)", True, 20000, 0, False),
    ("c1", "Mosfly Window HCM - tn - 14.10", "as2", "Nhóm 02 - Tệp Chung Cư", "ad21", "Bài QC Chung Cư 1", True, 55000, 1, False),
    ("c1", "Mosfly Window HCM - tn - 14.10", "as2", "Nhóm 02 - Tệp Chung Cư", "ad22", "Bài QC Chung Cư 2", False, 0, 0, False),
    ("c2", "Đại lý bên Campuchia - 6.7", "as3", "Nhóm 01 - Tệp Nhà Phố HCM", "ad31", "Bài QC Đại Lý Phnom Penh", True, 40000, 1, True),
    ("c2", "Đại lý bên Campuchia - 6.7", "as4", "Nhóm B - Tệp Thử Nghiệm Cũ", "ad41", "Bài QC Thử Nghiệm", False, 0, 0, False),
]
PANDA_ADS = [
    ("c9", "Master Panda - Tuyển sinh", "as9", "Nhóm bài viết AI TIN ĐƯỢC KHÔNG", "ad91", "Bài viết: AI TIN ĐƯỢC KHÔNG?", True, 60000, 3, True),
    ("c9", "Master Panda - Tuyển sinh", "as9", "Nhóm bài viết AI TIN ĐƯỢC KHÔNG", "ad92", "Bài viết: Nhìn chữ Hán bật Pinyin", True, 30000, 0, True),
]


def _make_project(pid, name, acc_id, ads):
    ad_groups, daily = [], []
    for (cid, cname, asid, asname, adid, adname, active, dspend, dmsg, included) in ads:
        spend, msgs = dspend * len(DATES), dmsg * len(DATES)
        ad_groups.append({
            "id": f"ad_{adid}", "campaignId": cid, "campaignName": cname,
            "adsetId": asid, "adsetName": asname, "adId": adid, "adName": adname, "name": adname,
            "status": "active" if active else "paused",
            "delivery": "Đang hoạt động" if active else "Đang tắt",
            "budgetType": "Hàng ngày", "budget": 150000,
            "messages": msgs, "orders": 0, "gmv": 0, "engagement": spend // 400,
            "impressions": spend // 60, "reach": spend // 80, "spend": spend, "prevSpend": int(spend * 0.9),
            "cpm": 60000, "ctr": 2.1, "cpc": 2800, "includeInReport": included,
        })
        if spend:
            for iso, vn in DATES:
                daily.append({
                    "isoDate": iso, "date": vn, "campaignId": cid, "campaignName": cname,
                    "adsetId": asid, "adsetName": asname, "adId": adid, "adName": adname, "name": adname,
                    "messages": dmsg, "orders": 0, "gmv": 0, "engagement": dspend // 400,
                    "impressions": dspend // 60, "reach": dspend // 80, "spend": dspend, "cpc": 2800,
                })
    return {
        "id": pid, "name": name, "reportTitle": f"BÁO CÁO FACEBOOK ADS – {name}", "accountId": acc_id,
        "datePreset": "custom", "startDate": "2026-12-09", "endDate": "2026-12-15",
        "startTime": "00:00", "endTime": "23:59", "reportDate": "2026-12-15", "reportTime": "14:00",
        "compareStartDate": "2026-12-02", "compareEndDate": "2026-12-08",
        "dateRange": "09/12/2026 00:00 – 15/12/2026 23:59",
        "vatNote": "Chi phí quảng cáo chưa gồm VAT 10%.", "status": "running", "DraftStatus": "Bản nháp mới",
        "lastUpdated": "2026-12-15 14:00:00", "prevMetrics": {},
        "adGroups": ad_groups, "dailyMetrics": daily,
        "evaluation": {"ketQua": "", "danhGia": "", "toiUu": ""},
    }


def build_demo_state():
    acc = {"id": "act_124612581653516", "name": "Mosfly Window (DEMO)", "bmName": "BM Demo",
           "authMethod": "cookie", "cookiePreview": "DEMO", "rawCredential": "", "accessToken": "",
           "status": "active", "health": "healthy", "dailyLimit": 5000000}
    projects = [_make_project("proj_demo_izhome", "IZHOME", acc["id"], IZHOME_ADS),
                _make_project("proj_demo_panda", "MASTER PANDA", acc["id"], PANDA_ADS)]
    items = []
    for i, p in enumerate(projects, 1):
        items.append({
            "itemId": f"batch_demo_item_{i}", "projectId": p["id"], "projectName": p["name"],
            "accountId": acc["id"], "accountName": acc["name"], "reportTitle": p["reportTitle"],
            "startDate": p["startDate"], "endDate": p["endDate"], "dateRange": p["dateRange"],
            "reportDate": p["reportDate"], "reportTime": p["reportTime"], "vatNote": p["vatNote"],
            "status": "approved", "approvedAt": "2026-12-15 14:05",
            "evaluation": {"ketQua": "Kết quả demo.", "danhGia": "Đánh giá demo.", "toiUu": "Tối ưu demo."},
            "totals": {}, "adGroups": copy.deepcopy(p["adGroups"]), "dailyMetrics": copy.deepcopy(p["dailyMetrics"]),
        })
    batch = {"id": "batch_demo_1", "name": "Báo cáo demo 09/12 – 15/12", "createdAt": "2026-12-15 14:00:00",
             "startDate": "2026-12-09", "endDate": "2026-12-15", "dateRange": "09/12/2026 – 15/12/2026",
             "status": "approved", "items": items, "exportedAt": ""}
    for item in items:
        selected = [g for g in item["adGroups"] if g.get("includeInReport", True) and g.get("status") == "active"]
        spend = sum(g["spend"] for g in selected)
        msgs = sum(g["messages"] for g in selected)
        eng = sum(g["engagement"] for g in selected)
        reach = sum(g["reach"] for g in selected)
        imp = sum(g["impressions"] for g in selected)
        item["totals"] = {
            "spend": spend, "gmv": 0, "roas": "0.00", "messages": msgs,
            "cpr": round(spend / msgs) if msgs > 0 else 0,
            "engagement": eng, "reach": reach, "impressions": imp,
            "avgCpc": round(spend / eng) if eng > 0 else 0
        }
    return {"accounts": [acc], "projects": projects, "batchReports": [batch],
            "scanSnapshots": [], "printedReports": [], "syncLogs": []}


def _render_sheets(items, opts):
    proc = subprocess.run(["node", os.path.join(HERE, "render_sheets.mjs")],
                          input=json.dumps({"items": items, "opts": opts}).encode("utf-8"),
                          capture_output=True, check=True)
    return json.loads(proc.stdout.decode("utf-8"))


def export_demo_zip_bytes(state=None, row_level="adset"):
    import server
    state = state or build_demo_state()
    batch = state["batchReports"][0]
    opts = {"onlyActiveAds": True, "reportRowLevel": row_level, "showPage2": True, "showPage3": True}
    rendered = _render_sheets(batch["items"], opts)
    payload = []
    for item, r in zip(batch["items"], rendered):
        payload.append({**{k: item.get(k) for k in (
            "projectId", "projectName", "accountId", "accountName", "reportTitle", "startDate",
            "endDate", "dateRange", "reportDate", "reportTime", "status", "evaluation")},
            "totals": r.get("totals") or item.get("totals") or {},
            "sheetHtml": r["sheetHtml"]})
    return server.build_batch_zip_bytes(batch["name"], payload)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--export-zip", metavar="PATH")
    ap.add_argument("--row-level", choices=("adset", "ad"), default="adset")
    args = ap.parse_args()
    database.init_db()
    state = build_demo_state()
    database.sync_full_state_to_db(state)
    print("Seeded demo data into", database.DB_PATH)
    if args.export_zip:
        with open(args.export_zip, "wb") as f:
            f.write(export_demo_zip_bytes(state, args.row_level))
        print("Wrote", args.export_zip)


if __name__ == "__main__":
    sys.exit(main())
