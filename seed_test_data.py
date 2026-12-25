"""Demo data seeder (3-tier Campaign > Ad Set > Ad) + sample report ZIP exporter.

Usage:
    python seed_test_data.py --dry-run               # validate demo state without touching ads_monitor.db
    python seed_test_data.py                         # seed ads_monitor.db for browser testing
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
DATES = [
    ("2026-12-09", "09/12"),
    ("2026-12-10", "10/12"),
    ("2026-12-11", "11/12"),
    ("2026-12-12", "12/12"),
    ("2026-12-13", "13/12"),
    ("2026-12-14", "14/12"),
    ("2026-12-15", "15/12"),
]
# Weights summing to 7.00 so 7-day curves look realistic while preserving exact 7-day totals.
DAY_WEIGHTS = [0.85, 0.92, 1.00, 1.08, 1.15, 0.95, 1.05]

# Tuple format:
# (campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name,
#  active, daily_spend, daily_msgs, included, budget_type, budget, delivery)
IZHOME_ADS = [
    ("c1", "Mosfly Window HCM - tn - 14.10", "as1", "Nhóm 01 - Tệp Nhà Phố HCM", "ad11", "Bài QC 1 - Video Lắp Cửa Lưới", True, 70000, 3, True, "CBO Hàng ngày", 220000, "Đang hoạt động"),
    ("c1", "Mosfly Window HCM - tn - 14.10", "as1", "Nhóm 01 - Tệp Nhà Phố HCM", "ad12", "Bài QC 2 - Ảnh Báo Giá Tháng 12", True, 45000, 2, True, "CBO Hàng ngày", 220000, "Đang hoạt động"),
    ("c1", "Mosfly Window HCM - tn - 14.10", "as1", "Nhóm 01 - Tệp Nhà Phố HCM", "ad13", "Bài Test Cũ (Không đưa vào báo cáo)", True, 20000, 0, False, "CBO Hàng ngày", 220000, "Đang hoạt động"),
    ("c1", "Mosfly Window HCM - tn - 14.10", "as2", "Nhóm 02 - Tệp Chung Cư", "ad21", "Bài QC Chung Cư 1", True, 55000, 1, False, "CBO Hàng ngày", 220000, "Đang hoạt động"),
    ("c1", "Mosfly Window HCM - tn - 14.10", "as2", "Nhóm 02 - Tệp Chung Cư", "ad22", "Bài QC Chung Cư 2", False, 0, 0, False, "CBO Hàng ngày", 220000, "Đang tắt"),
    ("c2", "Đại lý bên Campuchia - 6.7", "as3", "Nhóm 01 - Tệp Nhà Phố HCM", "ad31", "Bài QC Đại Lý Phnom Penh", True, 40000, 1, True, "Hàng ngày", 100000, "Đang hoạt động"),
    ("c2", "Đại lý bên Campuchia - 6.7", "as4", "Nhóm B - Tệp Thử Nghiệm Cũ", "ad41", "Bài QC Thử Nghiệm", False, 0, 0, False, "Hàng ngày", 100000, "Đang tắt"),
]

PANDA_ADS = [
    ("c9", "Master Panda - Tuyển sinh", "as9", "Nhóm bài viết AI TIN ĐƯỢC KHÔNG", "ad91", "Bài viết: AI TIN ĐƯỢC KHÔNG?", True, 90000, 4, True, "Hàng ngày", 140000, "Đang hoạt động"),
    ("c9", "Master Panda - Tuyển sinh", "as9", "Nhóm bài viết AI TIN ĐƯỢC KHÔNG", "ad92", "Bài viết: Nhìn chữ Hán bật Pinyin", True, 45000, 2, True, "Hàng ngày", 140000, "Đang hoạt động"),
    ("c9", "Master Panda - Tuyển sinh", "as10", "Nhóm bài viết Khai giảng T12", "ad93", "Bài viết: Lịch học HSK cấp tốc", True, 35000, 0, True, "Hàng ngày", 80000, "Đang hoạt động"),
]

LAIXE_ADS = [
    ("c_bo_doi", "Page Cát Tường Minh_BỘ ĐỘI XUẤT NGŨ", "as_w1", "W_GẦN CUỐI NĂM RỒI, NÂNG CẤP BẰNG", "ad_w1", "Bài 1 - Video Thẻ Nghề", True, 345000, 5, True, "CBO Hàng ngày", 980000, "Lỗi thanh toán"),
    ("c_bo_doi", "Page Cát Tường Minh_BỘ ĐỘI XUẤT NGŨ", "as_w2", "W_BỘ ĐỘI XUẤT NGŨ: THẺ NGHỀ 2027", "ad_w2", "Bài 2 - Ảnh Ưu Đãi Bộ Đội", True, 330000, 3, True, "CBO Hàng ngày", 980000, "Lỗi thanh toán / Phân phối"),
    ("c_bo_doi", "Page Cát Tường Minh_BỘ ĐỘI XUẤT NGŨ", "as_w3", "MÀU ÁO LÍNH - HÀNH TRANG LẬP NGHIỆP", "ad_w3a", "Bài 3A - Học Lái Xe B2", True, 300000, 9, True, "CBO Hàng ngày", 980000, "Đang hoạt động"),
    ("c_bo_doi", "Page Cát Tường Minh_BỘ ĐỘI XUẤT NGŨ", "as_w3", "MÀU ÁO LÍNH - HÀNH TRANG LẬP NGHIỆP", "ad_w3b", "Bài 3B - Tắt cuối ngày", False, 90000, 2, True, "CBO Hàng ngày", 980000, "Đang tắt"),
    ("c_bo_doi", "Page Cát Tường Minh_BỘ ĐỘI XUẤT NGŨ", "as_w4", "W_Nhà giáo VN", "ad_w4", "Bài 4 - Tệp Giáo Viên", False, 0, 0, False, "Hàng ngày", 150000, "Đang tắt"),
]

LEA_ADS = [
    ("c_lea_1", "Nha khoa LEA - Bọc răng sứ T12", "as_lea_1", "Nhóm 01 - Lookalike Khách Cũ", "ad_lea_1", "Video Review Bọc Sứ 16 Răng", True, 210000, 7, True, "Hàng ngày", 250000, "Đang hoạt động"),
    ("c_lea_1", "Nha khoa LEA - Bọc răng sứ T12", "as_lea_2", "Nhóm 02 - Tệp Quận 1 / Quận 3", "ad_lea_2", "Ảnh Bảng Giá Trả Góp 0%", True, 160000, 4, True, "Hàng ngày", 200000, "Đang hoạt động"),
    ("c_lea_2", "Nha khoa LEA - Trồng Implant", "as_lea_3", "Nhóm 03 - Độ tuổi 35-55 HCM", "ad_lea_3", "Video Bác Sĩ Tư Vấn Implant", True, 180000, 4, True, "Hàng ngày", 220000, "Đang hoạt động"),
]


def _distribute_across_days(total_val: int, weights=DAY_WEIGHTS) -> list[int]:
    if total_val <= 0:
        return [0] * len(weights)
    raw = [total_val * (w / sum(weights)) for w in weights]
    floored = [int(x) for x in raw]
    remainder = int(total_val) - sum(floored)
    if remainder > 0:
        order = sorted(range(len(weights)), key=lambda i: raw[i] - floored[i], reverse=True)
        for idx in order[:remainder]:
            floored[idx] += 1
    return floored


def _make_project(
    pid,
    name,
    acc_id,
    ads,
    *,
    prev_factors=None,
    evaluation=None,
):
    prev_factors = prev_factors or {
        "spend": 0.92,
        "messages": 0.85,
        "reach": 0.90,
        "engagement": 0.88,
        "impressions": 0.91,
    }
    ad_groups, daily = [], []
    days_count = len(DATES)

    for (cid, cname, asid, asname, adid, adname, active, dspend, dmsg, included, btype, bval, delivery) in ads:
        spend = dspend * days_count
        msgs = dmsg * days_count
        eng = spend // 380
        imp = spend // 55
        reach = spend // 85
        cpc = 2650 if eng > 0 else 0
        cpm = round((spend / imp) * 1000) if imp > 0 else 0
        ctr = round((eng / imp) * 100, 2) if imp > 0 else 0

        prev_spend = int(round(spend * prev_factors["spend"]))
        prev_msgs = int(round(msgs * prev_factors["messages"]))
        prev_reach = int(round(reach * prev_factors["reach"]))
        prev_eng = int(round(eng * prev_factors["engagement"]))
        prev_imp = int(round(imp * prev_factors["impressions"]))

        ad_groups.append({
            "id": f"ad_{adid}",
            "campaignId": cid,
            "campaignName": cname,
            "adsetId": asid,
            "adsetName": asname,
            "adId": adid,
            "adName": adname,
            "name": adname,
            "status": "active" if active else "paused",
            "delivery": delivery,
            "budgetType": btype,
            "budget": bval,
            "messages": msgs,
            "orders": 0,
            "gmv": 0,
            "engagement": eng,
            "impressions": imp,
            "reach": reach,
            "spend": spend,
            "prevSpend": prev_spend,
            "prevMessages": prev_msgs,
            "prevGmv": 0,
            "prevEngagement": prev_eng,
            "prevReach": prev_reach,
            "prevImpressions": prev_imp,
            "cpm": cpm,
            "ctr": ctr,
            "cpc": cpc,
            "includeInReport": included,
        })

        if spend > 0:
            daily_spends = _distribute_across_days(spend)
            daily_msgs = _distribute_across_days(msgs)
            daily_engs = _distribute_across_days(eng)
            daily_imps = _distribute_across_days(imp)
            daily_reaches = _distribute_across_days(reach)
            for idx, (iso, vn) in enumerate(DATES):
                daily.append({
                    "isoDate": iso,
                    "date": vn,
                    "campaignId": cid,
                    "campaignName": cname,
                    "adsetId": asid,
                    "adsetName": asname,
                    "adId": adid,
                    "adName": adname,
                    "name": adname,
                    "messages": daily_msgs[idx],
                    "orders": 0,
                    "gmv": 0,
                    "engagement": daily_engs[idx],
                    "impressions": daily_imps[idx],
                    "reach": daily_reaches[idx],
                    "spend": daily_spends[idx],
                    "cpc": cpc,
                })

    active_rows = [g for g in ad_groups if g["status"] == "active" or g["spend"] > 0]
    prev_metrics = {
        "spend": sum(g["prevSpend"] for g in active_rows),
        "messages": sum(g["prevMessages"] for g in active_rows),
        "reach": sum(g["prevReach"] for g in active_rows),
        "engagement": sum(g["prevEngagement"] for g in active_rows),
        "impressions": sum(g["prevImpressions"] for g in active_rows),
    }

    return {
        "id": pid,
        "name": name,
        "reportTitle": f"BÁO CÁO FACEBOOK ADS – {name}",
        "accountId": acc_id,
        "datePreset": "custom",
        "startDate": "2026-12-09",
        "endDate": "2026-12-15",
        "startTime": "00:00",
        "endTime": "23:59",
        "reportDate": "2026-12-15",
        "reportTime": "14:00",
        "compareStartDate": "2026-12-02",
        "compareEndDate": "2026-12-08",
        "dateRange": "09/12/2026 00:00 – 15/12/2026 23:59",
        "vatNote": "Chi phí quảng cáo chưa gồm VAT 10%.",
        "status": "running",
        "DraftStatus": "Đã duyệt Demo",
        "lastUpdated": "2026-12-15 14:00:00",
        "prevMetrics": prev_metrics,
        "adGroups": ad_groups,
        "dailyMetrics": daily,
        "evaluation": evaluation or {
            "ketQua": f"Tổng kết kỳ 09/12–15/12 cho dự án {name} ghi nhận lượng tin nhắn ổn định.",
            "danhGia": "Tỷ lệ phân phối và chi phí trên mỗi kết quả nằm trong ngưỡng mục tiêu.",
            "toiUu": "Duy trì nhóm hiệu quả cao và tiếp tục A/B test mẫu video mới.",
        },
    }


def _compute_selected_totals(ad_groups):
    selected = [g for g in ad_groups if g.get("includeInReport", True) and (g.get("status") == "active" or g.get("spend", 0) > 0)]
    spend = sum(g["spend"] for g in selected)
    msgs = sum(g["messages"] for g in selected)
    eng = sum(g["engagement"] for g in selected)
    reach = sum(g["reach"] for g in selected)
    imp = sum(g["impressions"] for g in selected)
    return {
        "spend": spend,
        "gmv": 0,
        "roas": "0.00",
        "messages": msgs,
        "cpr": round(spend / msgs) if msgs > 0 else 0,
        "engagement": eng,
        "reach": reach,
        "impressions": imp,
        "avgCpc": round(spend / eng) if eng > 0 else 0,
    }


def build_demo_state():
    acc_mosfly = {
        "id": "act_124612581653516",
        "name": "Mosfly Window (DEMO)",
        "bmName": "BM Demo WIFIM",
        "role": "Quản trị viên (Admin)",
        "opportunityScore": 96,
        "authMethod": "cookie",
        "cookiePreview": "DEMO",
        "rawCredential": "",
        "accessToken": "",
        "status": "active",
        "health": "healthy",
        "dailyLimit": 5000000,
        "currentSpend24h": 400000,
        "prevSpend24h": 365000,
        "lastChecked": "2026-12-15 14:00:00",
    }
    acc_agency = {
        "id": "act_408844772592913",
        "name": "WIFIM Agency Pool (DEMO)",
        "bmName": "BM Agency WIFIM",
        "role": "Quản trị viên (Admin)",
        "opportunityScore": 88,
        "authMethod": "cookie",
        "cookiePreview": "DEMO_AGENCY",
        "rawCredential": "",
        "accessToken": "",
        "status": "active",
        "health": "healthy",
        "dailyLimit": 12000000,
        "currentSpend24h": 1615000,
        "prevSpend24h": 1490000,
        "lastChecked": "2026-12-15 14:00:00",
    }

    # Note: IZHOME must remain first so 01_BAO_CAO_IZHOME* and CSV totals stay deterministic.
    projects = [
        _make_project(
            "proj_demo_izhome",
            "IZHOME",
            acc_mosfly["id"],
            IZHOME_ADS,
            prev_factors={"spend": 1.05, "messages": 0.80, "reach": 0.88, "engagement": 0.90, "impressions": 0.93},
            evaluation={
                "ketQua": "Chiến dịch cửa lưới IZHOME đạt 42 tin nhắn với chi phí 1.085.000đ (CP/KQ giảm mạnh so với kỳ trước).",
                "danhGia": "Nhóm 01 - Tệp Nhà Phố HCM đóng góp 83% tổng tin nhắn; video lắp đặt thực tế chuyển đổi tốt.",
                "toiUu": "Tăng nhẹ ngân sách nhóm Nhà Phố HCM và giữ nhóm Đại lý Campuchia ở mức duy trì.",
            },
        ),
        _make_project(
            "proj_demo_panda",
            "MASTER PANDA",
            acc_mosfly["id"],
            PANDA_ADS,
            prev_factors={"spend": 0.92, "messages": 0.86, "reach": 0.94, "engagement": 0.89, "impressions": 0.95},
            evaluation={
                "ketQua": "Tuyển sinh Master Panda ghi nhận 42 tin nhắn trong tuần với tổng chi phí 1.190.000đ.",
                "danhGia": "Bài viết AI TIN ĐƯỢC KHÔNG giữ CP/KQ tốt nhất; nhóm Khai giảng T12 chưa phát sinh tin nhắn.",
                "toiUu": "Tạm tắt bài Lịch học HSK nếu sau 48h không có tin nhắn, dồn ngân sách sang nhóm hiệu quả.",
            },
        ),
        _make_project(
            "proj_demo_laixe",
            "LÁI XE CÁT TƯỜNG MINH",
            acc_agency["id"],
            LAIXE_ADS,
            prev_factors={"spend": 0.88, "messages": 0.95, "reach": 0.91, "engagement": 0.92, "impressions": 0.89},
            evaluation={
                "ketQua": "Dự án đạt 133 tin nhắn với chi phí 7.455.000đ qua chiến dịch CBO Bộ Đội Xuất Ngũ.",
                "danhGia": "Nhóm MÀU ÁO LÍNH dẫn đầu hiệu suất; 2 nhóm W_GẦN CUỐI NĂM và W_BỘ ĐỘI đang cảnh báo Lỗi thanh toán.",
                "toiUu": "Kiểm tra lại phương thức thanh toán thẻ Visa trên TKQC để tránh gián đoạn phân phối cuối tuần.",
            },
        ),
        _make_project(
            "proj_demo_lea",
            "NHA KHOA LEA",
            acc_agency["id"],
            LEA_ADS,
            prev_factors={"spend": 0.96, "messages": 0.82, "reach": 0.87, "engagement": 0.84, "impressions": 0.90},
            evaluation={
                "ketQua": "Nha khoa LEA thu về 105 tin nhắn khách hàng tiềm năng với CP/KQ tối ưu.",
                "danhGia": "Video Review Bọc Sứ 16 Răng trên tệp Lookalike tạo lượng inbox vượt trội so với kỳ đối chiếu.",
                "toiUu": "Nhân bản mẫu video review cho tệp Quận 1/Quận 3 và giữ tần suất hiển thị dưới 2,4.",
            },
        ),
    ]

    acc_map = {acc_mosfly["id"]: acc_mosfly["name"], acc_agency["id"]: acc_agency["name"]}

    items = []
    for i, p in enumerate(projects, 1):
        items.append({
            "itemId": f"batch_demo_item_{i}",
            "projectId": p["id"],
            "projectName": p["name"],
            "accountId": p["accountId"],
            "accountName": acc_map[p["accountId"]],
            "reportTitle": p["reportTitle"],
            "startDate": p["startDate"],
            "endDate": p["endDate"],
            "dateRange": p["dateRange"],
            "reportDate": p["reportDate"],
            "reportTime": p["reportTime"],
            "vatNote": p["vatNote"],
            "status": "approved",
            "approvedAt": "2026-12-15 14:05",
            "evaluation": copy.deepcopy(p["evaluation"]),
            "totals": _compute_selected_totals(p["adGroups"]),
            "adGroups": copy.deepcopy(p["adGroups"]),
            "dailyMetrics": copy.deepcopy(p["dailyMetrics"]),
        })

    batch = {
        "id": "batch_demo_1",
        "name": "Báo cáo demo 09/12 – 15/12",
        "createdAt": "2026-12-15 14:00:00",
        "startDate": "2026-12-09",
        "endDate": "2026-12-15",
        "dateRange": "09/12/2026 – 15/12/2026",
        "status": "approved",
        "items": items,
        "exportedAt": "",
    }

    iz = projects[0]
    panda = projects[1]
    iz_totals = _compute_selected_totals(iz["adGroups"])
    panda_totals = _compute_selected_totals(panda["adGroups"])

    scan_snapshots = [
        {
            "id": "snap_demo_izhome_1",
            "scannedAt": "2026-12-15 14:00:00",
            "projectId": iz["id"],
            "projectName": iz["name"],
            "accountId": iz["accountId"],
            "accountName": acc_mosfly["name"],
            "dateRange": iz["dateRange"],
            "startDate": iz["startDate"],
            "endDate": iz["endDate"],
            "datePreset": "last_7d",
            "totals": iz_totals,
            "adGroups": copy.deepcopy(iz["adGroups"]),
        },
        {
            "id": "snap_demo_laixe_1",
            "scannedAt": "2026-12-15 13:55:00",
            "projectId": projects[2]["id"],
            "projectName": projects[2]["name"],
            "accountId": projects[2]["accountId"],
            "accountName": acc_agency["name"],
            "dateRange": projects[2]["dateRange"],
            "startDate": projects[2]["startDate"],
            "endDate": projects[2]["endDate"],
            "datePreset": "last_7d",
            "totals": _compute_selected_totals(projects[2]["adGroups"]),
            "adGroups": copy.deepcopy(projects[2]["adGroups"]),
        },
    ]

    printed_reports = [
        {
            "id": "rep_demo_izhome_modern",
            "exportedAt": "2026-12-15 14:10:00",
            "projectId": iz["id"],
            "projectName": iz["name"],
            "reportTitle": iz["reportTitle"],
            "dateRange": iz["dateRange"],
            "vatNote": iz["vatNote"],
            "accountId": iz["accountId"],
            "accountName": acc_mosfly["name"],
            "pdfTheme": "modern",
            "evaluation": copy.deepcopy(iz["evaluation"]),
            "totals": iz_totals,
            "adGroups": copy.deepcopy(iz["adGroups"]),
            "dailyMetrics": copy.deepcopy(iz["dailyMetrics"]),
        },
        {
            "id": "rep_demo_panda_classic",
            "exportedAt": "2026-12-15 14:12:00",
            "projectId": panda["id"],
            "projectName": panda["name"],
            "reportTitle": panda["reportTitle"],
            "dateRange": panda["dateRange"],
            "vatNote": panda["vatNote"],
            "accountId": panda["accountId"],
            "accountName": acc_mosfly["name"],
            "pdfTheme": "classic",
            "evaluation": copy.deepcopy(panda["evaluation"]),
            "totals": panda_totals,
            "adGroups": copy.deepcopy(panda["adGroups"]),
            "dailyMetrics": copy.deepcopy(panda["dailyMetrics"]),
        },
    ]

    sync_logs = [
        {"time": "2026-12-15 14:12:00", "type": "manual", "message": "Xuất báo cáo mẫu Master Panda (Classic) & IZHOME (Modern)."},
        {"time": "2026-12-15 14:00:00", "type": "auto", "message": "Khởi tạo dữ liệu demo 3 tầng (4 dự án, 2 tài khoản Ads)."},
        {"time": "2026-12-15 13:55:00", "type": "csv", "message": "Nạp chuỗi ngày 09/12–15/12 cho biểu đồ A1–A4 và B1–B4."},
    ]

    return {
        "lastSync": "2026-12-15 14:00:00",
        "datePreset": "custom",
        "startDate": "2026-12-09",
        "endDate": "2026-12-15",
        "accounts": [acc_mosfly, acc_agency],
        "projects": projects,
        "batchReports": [batch],
        "scanSnapshots": scan_snapshots,
        "printedReports": printed_reports,
        "syncLogs": sync_logs,
    }


def _render_sheets(items, opts):
    proc = subprocess.run(
        ["node", os.path.join(HERE, "render_sheets.mjs")],
        input=json.dumps({"items": items, "opts": opts}).encode("utf-8"),
        capture_output=True,
        check=True,
    )
    return json.loads(proc.stdout.decode("utf-8"))


def export_demo_zip_bytes(state=None, row_level="adset", pdf_theme="modern"):
    import server

    state = state or build_demo_state()
    batch = state["batchReports"][0]
    opts = {
        "onlyActiveAds": True,
        "reportRowLevel": row_level,
        "pdfTheme": pdf_theme,
        "showCharts": True,
        "showPage2": True,
        "showPage3": True,
    }
    rendered = _render_sheets(batch["items"], opts)
    payload = []
    for item, r in zip(batch["items"], rendered):
        payload.append({
            **{
                k: item.get(k)
                for k in (
                    "projectId",
                    "projectName",
                    "accountId",
                    "accountName",
                    "reportTitle",
                    "startDate",
                    "endDate",
                    "dateRange",
                    "reportDate",
                    "reportTime",
                    "status",
                    "evaluation",
                )
            },
            "totals": r.get("totals") or item.get("totals") or {},
            "sheetHtml": r["sheetHtml"],
        })
    return server.build_batch_zip_bytes(batch["name"], payload)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="Validate build_demo_state() without modifying ads_monitor.db")
    ap.add_argument("--export-zip", metavar="PATH")
    ap.add_argument("--row-level", choices=("adset", "ad"), default="adset")
    ap.add_argument("--pdf-theme", choices=("modern", "classic"), default="modern")
    args = ap.parse_args()

    state = build_demo_state()
    if args.dry_run:
        summary = {
            "dryRun": True,
            "accounts": len(state["accounts"]),
            "projects": [
                {
                    "id": p["id"],
                    "name": p["name"],
                    "adGroups": len(p["adGroups"]),
                    "dailyMetrics": len(p["dailyMetrics"]),
                    "prevSpend": p["prevMetrics"]["spend"],
                }
                for p in state["projects"]
            ],
            "batchReports": len(state["batchReports"]),
            "scanSnapshots": len(state["scanSnapshots"]),
            "printedReports": len(state["printedReports"]),
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        database.init_db()
        database.sync_full_state_to_db(state)
        print("Seeded demo data into", database.DB_PATH)

    if args.export_zip:
        with open(args.export_zip, "wb") as f:
            f.write(export_demo_zip_bytes(state, args.row_level, args.pdf_theme))
        print("Wrote", args.export_zip)


if __name__ == "__main__":
    sys.exit(main())
