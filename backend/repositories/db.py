from __future__ import annotations

import json
import os
import sqlite3
import sys
from datetime import datetime, timedelta

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_DB_PATH = os.path.join(REPO_ROOT, "ads_monitor.db")
DEFAULT_LEGACY_JSON_PATH = os.path.join(REPO_ROOT, "ads_data.json")


def _get_db_path() -> str:
    db_mod = sys.modules.get("database")
    if db_mod is not None and hasattr(db_mod, "DB_PATH"):
        return str(db_mod.DB_PATH)
    return DEFAULT_DB_PATH


def _get_legacy_json_path() -> str:
    db_mod = sys.modules.get("database")
    if db_mod is not None and hasattr(db_mod, "LEGACY_JSON_PATH"):
        return str(db_mod.LEGACY_JSON_PATH)
    return DEFAULT_LEGACY_JSON_PATH


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(_get_db_path(), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript(
            """
            -- 1. App Global Settings
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            -- 2. Business Managers (BM) & Via Accounts
            CREATE TABLE IF NOT EXISTS business_managers (
                bm_id TEXT PRIMARY KEY,
                bm_name TEXT NOT NULL,
                via_uid TEXT DEFAULT '',
                role TEXT DEFAULT 'Quản trị viên (Admin)',
                created_at TEXT NOT NULL
            );

            -- 3. Ads Accounts (Independent Account Pool)
            CREATE TABLE IF NOT EXISTS ads_accounts (
                account_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                bm_id TEXT DEFAULT '',
                bm_name TEXT DEFAULT 'BM Chính / TK Cá nhân',
                role TEXT DEFAULT 'Quản trị viên (Admin)',
                opportunity_score INTEGER DEFAULT 100,
                via_uid TEXT DEFAULT '',
                platform TEXT DEFAULT 'Meta Ads',
                auth_method TEXT DEFAULT 'cookie',
                cookie_preview TEXT DEFAULT '',
                raw_credential TEXT DEFAULT '',
                access_token TEXT DEFAULT '',
                currency TEXT DEFAULT 'VND',
                timezone TEXT DEFAULT 'Asia/Ho_Chi_Minh (GMT+7)',
                status TEXT DEFAULT 'active',
                health TEXT DEFAULT 'healthy',
                daily_limit INTEGER DEFAULT 5000000,
                current_spend_24h INTEGER DEFAULT 0,
                prev_spend_24h INTEGER DEFAULT 0,
                last_checked TEXT DEFAULT '',
                created_at TEXT NOT NULL
            );

            -- 4. Projects (Strictly linked to an Ads Account via account_id FOREIGN KEY)
            CREATE TABLE IF NOT EXISTS projects (
                project_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                report_title TEXT NOT NULL,
                account_id TEXT NOT NULL,
                date_preset TEXT DEFAULT 'last_7d',
                start_date TEXT DEFAULT '2026-11-21',
                end_date TEXT DEFAULT '2026-11-27',
                start_time TEXT DEFAULT '00:00',
                end_time TEXT DEFAULT '23:59',
                report_date TEXT DEFAULT '',
                report_time TEXT DEFAULT '',
                compare_start_date TEXT DEFAULT '2026-11-14',
                compare_end_date TEXT DEFAULT '2026-11-20',
                date_range TEXT DEFAULT '21/11/2026 – 27/11/2026',
                vat_note TEXT DEFAULT 'Chi phí quảng cáo chưa gồm VAT 10%.',
                status TEXT DEFAULT 'running',
                draft_status TEXT DEFAULT 'Bản nháp mới',
                eval_ket_qua TEXT DEFAULT '',
                eval_danh_gia TEXT DEFAULT '',
                eval_toi_uu TEXT DEFAULT '',
                prev_metrics_json TEXT DEFAULT '{}',
                last_updated TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY (account_id) REFERENCES ads_accounts(account_id) ON DELETE RESTRICT
            );

            -- 5. Campaigns, AdGroups & Child Ads Current Period Metrics
            CREATE TABLE IF NOT EXISTS campaigns (
                row_id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                account_id TEXT NOT NULL,
                campaign_id TEXT DEFAULT '',
                campaign_name TEXT NOT NULL,
                adset_id TEXT DEFAULT '',
                adgroup_name TEXT NOT NULL,
                ad_id TEXT DEFAULT '',
                ad_name TEXT DEFAULT '',
                objective TEXT DEFAULT '',
                attribution_setting TEXT DEFAULT '7 ngày click hoặc 1 ngày xem',
                result_type TEXT DEFAULT 'Kết quả chiến dịch',
                budget_type TEXT DEFAULT 'Trọn đời',
                budget INTEGER DEFAULT 0,
                status TEXT DEFAULT 'paused',
                delivery TEXT DEFAULT 'Đang tắt',
                messages INTEGER DEFAULT 0,
                orders INTEGER DEFAULT 0,
                gmv INTEGER DEFAULT 0,
                engagement INTEGER DEFAULT 0,
                impressions INTEGER DEFAULT 0,
                reach INTEGER DEFAULT 0,
                spend INTEGER DEFAULT 0,
                prev_spend INTEGER DEFAULT 0,
                prev_messages INTEGER DEFAULT 0,
                prev_gmv INTEGER DEFAULT 0,
                prev_engagement INTEGER DEFAULT 0,
                prev_reach INTEGER DEFAULT 0,
                prev_impressions INTEGER DEFAULT 0,
                cpm INTEGER DEFAULT 0,
                ctr REAL DEFAULT 0,
                cpc INTEGER DEFAULT 0,
                include_in_report INTEGER DEFAULT 1,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE
            );

            -- 6. Daily Insights Facts Table (Indexed by account_id, project_id, iso_date for SQL BETWEEN queries)
            CREATE TABLE IF NOT EXISTS campaign_daily_insights (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id TEXT NOT NULL,
                account_id TEXT NOT NULL,
                campaign_id TEXT DEFAULT '',
                campaign_name TEXT NOT NULL,
                adset_id TEXT DEFAULT '',
                adgroup_name TEXT NOT NULL,
                ad_id TEXT DEFAULT '',
                ad_name TEXT DEFAULT '',
                iso_date TEXT NOT NULL,
                vn_date TEXT NOT NULL,
                messages INTEGER DEFAULT 0,
                orders INTEGER DEFAULT 0,
                gmv INTEGER DEFAULT 0,
                engagement INTEGER DEFAULT 0,
                impressions INTEGER DEFAULT 0,
                reach INTEGER DEFAULT 0,
                spend INTEGER DEFAULT 0,
                clicks INTEGER DEFAULT 0,
                cpc INTEGER DEFAULT 0,
                cpm INTEGER DEFAULT 0,
                ctr REAL DEFAULT 0,
                UNIQUE(project_id, ad_id, adset_id, campaign_name, adgroup_name, ad_name, iso_date),
                FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_daily_insights_date
                ON campaign_daily_insights(project_id, iso_date);

            CREATE INDEX IF NOT EXISTS idx_daily_insights_account_date
                ON campaign_daily_insights(account_id, iso_date);

            -- 7. Immutable Scan Snapshots Archive
            CREATE TABLE IF NOT EXISTS scan_snapshots (
                snapshot_id TEXT PRIMARY KEY,
                scanned_at TEXT NOT NULL,
                project_id TEXT NOT NULL,
                project_name TEXT NOT NULL,
                account_id TEXT NOT NULL,
                account_name TEXT NOT NULL,
                date_range TEXT NOT NULL,
                start_date TEXT DEFAULT '',
                end_date TEXT DEFAULT '',
                date_preset TEXT DEFAULT '',
                totals_json TEXT NOT NULL,
                adgroups_json TEXT NOT NULL
            );

            -- 8. Immutable Printed / Approved PDF Reports Archive
            CREATE TABLE IF NOT EXISTS printed_reports (
                report_id TEXT PRIMARY KEY,
                exported_at TEXT NOT NULL,
                project_id TEXT NOT NULL,
                project_name TEXT NOT NULL,
                report_title TEXT NOT NULL,
                date_range TEXT NOT NULL,
                vat_note TEXT DEFAULT '',
                account_id TEXT NOT NULL,
                account_name TEXT NOT NULL,
                evaluation_json TEXT NOT NULL,
                totals_json TEXT NOT NULL,
                adgroups_json TEXT NOT NULL,
                daily_metrics_json TEXT NOT NULL
            );

            -- 9. System Sync Audit Logs
            CREATE TABLE IF NOT EXISTS sync_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                log_time TEXT NOT NULL,
                log_type TEXT DEFAULT 'manual',
                message TEXT NOT NULL
            );

            -- 10. Batch Reporting Workflow (Draft -> Pending Approval -> Approved -> ZIP Export)
            CREATE TABLE IF NOT EXISTS batch_reports (
                batch_id TEXT PRIMARY KEY,
                batch_name TEXT NOT NULL,
                created_at TEXT NOT NULL,
                start_date TEXT DEFAULT '',
                start_time TEXT DEFAULT '00:00',
                end_date TEXT DEFAULT '',
                end_time TEXT DEFAULT '23:59',
                report_date TEXT DEFAULT '',
                report_time TEXT DEFAULT '',
                date_range TEXT NOT NULL,
                status TEXT DEFAULT 'draft',
                items_json TEXT NOT NULL,
                exported_at TEXT DEFAULT ''
            );
            """
        )

        # Safe schema migration for existing SQLite databases (preserves all user data)
        existing_proj_cols = {
            row["name"] for row in conn.execute("PRAGMA table_info(projects)").fetchall()
        }
        migrations = [
            ("start_time", "TEXT DEFAULT '00:00'"),
            ("end_time", "TEXT DEFAULT '23:59'"),
            ("report_date", "TEXT DEFAULT ''"),
            ("report_time", "TEXT DEFAULT ''"),
        ]
        for col_name, col_def in migrations:
            if col_name not in existing_proj_cols:
                conn.execute(f"ALTER TABLE projects ADD COLUMN {col_name} {col_def}")

        existing_camp_cols = {
            row["name"] for row in conn.execute("PRAGMA table_info(campaigns)").fetchall()
        }
        for col_name, col_def in (
            ("adset_id", "TEXT DEFAULT ''"),
            ("ad_id", "TEXT DEFAULT ''"),
            ("ad_name", "TEXT DEFAULT ''"),
        ):
            if col_name not in existing_camp_cols:
                conn.execute(f"ALTER TABLE campaigns ADD COLUMN {col_name} {col_def}")

        existing_daily_cols = {
            row["name"] for row in conn.execute("PRAGMA table_info(campaign_daily_insights)").fetchall()
        }
        if "ad_id" not in existing_daily_cols:
            conn.executescript(
                """
                CREATE TABLE campaign_daily_insights_v2 (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id TEXT NOT NULL,
                    account_id TEXT NOT NULL,
                    campaign_id TEXT DEFAULT '',
                    campaign_name TEXT NOT NULL,
                    adset_id TEXT DEFAULT '',
                    adgroup_name TEXT NOT NULL,
                    ad_id TEXT DEFAULT '',
                    ad_name TEXT DEFAULT '',
                    iso_date TEXT NOT NULL,
                    vn_date TEXT NOT NULL,
                    messages INTEGER DEFAULT 0,
                    orders INTEGER DEFAULT 0,
                    gmv INTEGER DEFAULT 0,
                    engagement INTEGER DEFAULT 0,
                    impressions INTEGER DEFAULT 0,
                    reach INTEGER DEFAULT 0,
                    spend INTEGER DEFAULT 0,
                    clicks INTEGER DEFAULT 0,
                    cpc INTEGER DEFAULT 0,
                    cpm INTEGER DEFAULT 0,
                    ctr REAL DEFAULT 0,
                    UNIQUE(project_id, ad_id, adset_id, campaign_name, adgroup_name, ad_name, iso_date),
                    FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE
                );
                INSERT INTO campaign_daily_insights_v2 (
                    id, project_id, account_id, campaign_id, campaign_name,
                    adset_id, adgroup_name, ad_id, ad_name, iso_date, vn_date,
                    messages, orders, gmv, engagement, impressions, reach,
                    spend, clicks, cpc, cpm, ctr
                )
                SELECT
                    id, project_id, account_id, campaign_id, campaign_name,
                    '', adgroup_name, '', '', iso_date, vn_date,
                    messages, orders, gmv, engagement, impressions, reach,
                    spend, clicks, cpc, cpm, ctr
                FROM campaign_daily_insights;
                DROP TABLE campaign_daily_insights;
                ALTER TABLE campaign_daily_insights_v2 RENAME TO campaign_daily_insights;
                CREATE INDEX IF NOT EXISTS idx_daily_insights_date
                    ON campaign_daily_insights(project_id, iso_date);
                CREATE INDEX IF NOT EXISTS idx_daily_insights_account_date
                    ON campaign_daily_insights(account_id, iso_date);
                """
            )
        else:
            for col_name, col_def in (
                ("adset_id", "TEXT DEFAULT ''"),
                ("ad_name", "TEXT DEFAULT ''"),
            ):
                if col_name not in existing_daily_cols:
                    conn.execute(f"ALTER TABLE campaign_daily_insights ADD COLUMN {col_name} {col_def}")

    migrate_legacy_json_if_needed()


def migrate_legacy_json_if_needed() -> None:
    legacy_path = _get_legacy_json_path()
    if not os.path.exists(legacy_path):
        return
    with get_connection() as conn:
        cnt = conn.execute("SELECT COUNT(*) FROM ads_accounts").fetchone()[0]
        if cnt > 0:
            return
    try:
        with open(legacy_path, "r", encoding="utf-8") as f:
            legacy = json.load(f)
        if legacy.get("accounts") or legacy.get("projects"):
            sync_full_state_to_db(legacy)
    except Exception:
        pass


def get_db_stats() -> dict:
    db_path = _get_db_path()
    with get_connection() as conn:
        acc_cnt = conn.execute("SELECT COUNT(*) FROM ads_accounts").fetchone()[0]
        bm_cnt = conn.execute("SELECT COUNT(*) FROM business_managers").fetchone()[0]
        proj_cnt = conn.execute("SELECT COUNT(*) FROM projects").fetchone()[0]
        camp_cnt = conn.execute("SELECT COUNT(*) FROM campaigns").fetchone()[0]
        daily_cnt = conn.execute("SELECT COUNT(*) FROM campaign_daily_insights").fetchone()[0]
        snap_cnt = conn.execute("SELECT COUNT(*) FROM scan_snapshots").fetchone()[0]
        rep_cnt = conn.execute("SELECT COUNT(*) FROM printed_reports").fetchone()[0]
        log_cnt = conn.execute("SELECT COUNT(*) FROM sync_logs").fetchone()[0]
        batch_cnt = conn.execute("SELECT COUNT(*) FROM batch_reports").fetchone()[0]

    size_kb = round(os.path.getsize(db_path) / 1024, 1) if os.path.exists(db_path) else 0
    return {
        "engine": "SQLite 3 (WAL Mode · Foreign Keys ON)",
        "dbFile": os.path.basename(db_path),
        "dbPath": db_path,
        "sizeKB": size_kb,
        "tables": {
            "business_managers": bm_cnt,
            "ads_accounts": acc_cnt,
            "projects": proj_cnt,
            "campaigns": camp_cnt,
            "campaign_daily_insights": daily_cnt,
            "scan_snapshots": snap_cnt,
            "printed_reports": rep_cnt,
            "batch_reports": batch_cnt,
            "sync_logs": log_cnt,
        },
    }


def load_full_state_from_db() -> dict:
    with get_connection() as conn:
        settings_rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
        settings = {r["key"]: r["value"] for r in settings_rows}

        acc_rows = conn.execute("SELECT * FROM ads_accounts ORDER BY created_at DESC").fetchall()
        accounts = []
        for r in acc_rows:
            accounts.append({
                "id": r["account_id"],
                "name": r["name"],
                "bmId": r["bm_id"],
                "bmName": r["bm_name"],
                "role": r["role"],
                "opportunityScore": r["opportunity_score"],
                "viaUid": r["via_uid"],
                "platform": r["platform"],
                "authMethod": r["auth_method"],
                "cookiePreview": r["cookie_preview"],
                "rawCredential": r["raw_credential"],
                "accessToken": r["access_token"],
                "currency": r["currency"],
                "timezone": r["timezone"],
                "status": r["status"],
                "health": r["health"],
                "dailyLimit": r["daily_limit"],
                "currentSpend24h": r["current_spend_24h"],
                "prevSpend24h": r["prev_spend_24h"],
                "lastChecked": r["last_checked"],
            })

        proj_rows = conn.execute("SELECT * FROM projects ORDER BY created_at ASC").fetchall()
        projects = []
        for p in proj_rows:
            pid = p["project_id"]
            c_rows = conn.execute(
                "SELECT * FROM campaigns WHERE project_id = ? ORDER BY row_id ASC",
                (pid,),
            ).fetchall()
            ad_groups = []
            for c in c_rows:
                c_keys = set(c.keys())
                adset_id = c["adset_id"] if "adset_id" in c_keys and c["adset_id"] else ""
                ad_id = c["ad_id"] if "ad_id" in c_keys and c["ad_id"] else ""
                ad_name = c["ad_name"] if "ad_name" in c_keys and c["ad_name"] else ""
                adset_name = c["adgroup_name"] or ""
                ad_groups.append({
                    "id": c["row_id"],
                    "campaignId": c["campaign_id"],
                    "campaignName": c["campaign_name"],
                    "adsetId": adset_id,
                    "adsetName": adset_name,
                    "adId": ad_id,
                    "adName": ad_name,
                    "name": ad_name or adset_name,
                    "objective": c["objective"],
                    "attributionSetting": c["attribution_setting"],
                    "resultType": c["result_type"],
                    "budgetType": c["budget_type"],
                    "budget": c["budget"],
                    "status": c["status"],
                    "delivery": c["delivery"],
                    "messages": c["messages"],
                    "orders": c["orders"],
                    "gmv": c["gmv"],
                    "engagement": c["engagement"],
                    "impressions": c["impressions"],
                    "reach": c["reach"],
                    "spend": c["spend"],
                    "prevSpend": c["prev_spend"],
                    "prevMessages": c["prev_messages"],
                    "prevGmv": c["prev_gmv"],
                    "prevEngagement": c["prev_engagement"],
                    "prevReach": c["prev_reach"],
                    "prevImpressions": c["prev_impressions"],
                    "cpm": c["cpm"],
                    "ctr": c["ctr"],
                    "cpc": c["cpc"],
                    "includeInReport": bool(c["include_in_report"]),
                })

            d_rows = conn.execute(
                """
                SELECT * FROM campaign_daily_insights
                WHERE project_id = ? AND iso_date BETWEEN ? AND ?
                ORDER BY iso_date ASC, id ASC
                """,
                (pid, p["start_date"], p["end_date"]),
            ).fetchall()
            daily_metrics = []
            for d in d_rows:
                d_keys = set(d.keys())
                d_adset_id = d["adset_id"] if "adset_id" in d_keys and d["adset_id"] else ""
                d_ad_id = d["ad_id"] if "ad_id" in d_keys and d["ad_id"] else ""
                d_ad_name = d["ad_name"] if "ad_name" in d_keys and d["ad_name"] else ""
                d_adset_name = d["adgroup_name"] or ""
                daily_metrics.append({
                    "isoDate": d["iso_date"],
                    "date": d["vn_date"],
                    "campaignId": d["campaign_id"] if "campaign_id" in d_keys and d["campaign_id"] else "",
                    "campaignName": d["campaign_name"],
                    "adsetId": d_adset_id,
                    "adsetName": d_adset_name,
                    "adId": d_ad_id,
                    "adName": d_ad_name,
                    "name": d_ad_name or d_adset_name,
                    "messages": d["messages"],
                    "orders": d["orders"],
                    "gmv": d["gmv"],
                    "engagement": d["engagement"],
                    "impressions": d["impressions"],
                    "reach": d["reach"],
                    "spend": d["spend"],
                    "cpc": d["cpc"],
                })

            try:
                prev_metrics = json.loads(p["prev_metrics_json"] or "{}")
            except Exception:
                prev_metrics = {}

            p_keys = set(p.keys())
            projects.append({
                "id": pid,
                "name": p["name"],
                "reportTitle": p["report_title"],
                "accountId": p["account_id"],
                "datePreset": p["date_preset"],
                "startDate": p["start_date"],
                "endDate": p["end_date"],
                "startTime": p["start_time"] if "start_time" in p_keys and p["start_time"] else "00:00",
                "endTime": p["end_time"] if "end_time" in p_keys and p["end_time"] else "23:59",
                "reportDate": p["report_date"] if "report_date" in p_keys and p["report_date"] else "",
                "reportTime": p["report_time"] if "report_time" in p_keys and p["report_time"] else "",
                "compareStartDate": p["compare_start_date"],
                "compareEndDate": p["compare_end_date"],
                "dateRange": p["date_range"],
                "vatNote": p["vat_note"],
                "status": p["status"],
                "DraftStatus": p["draft_status"],
                "lastUpdated": p["last_updated"],
                "prevMetrics": prev_metrics,
                "adGroups": ad_groups,
                "dailyMetrics": daily_metrics,
                "evaluation": {
                    "ketQua": p["eval_ket_qua"],
                    "danhGia": p["eval_danh_gia"],
                    "toiUu": p["eval_toi_uu"],
                },
            })

        snap_rows = conn.execute("SELECT * FROM scan_snapshots ORDER BY scanned_at DESC LIMIT 50").fetchall()
        snapshots = []
        for s in snap_rows:
            snapshots.append({
                "id": s["snapshot_id"],
                "scannedAt": s["scanned_at"],
                "projectId": s["project_id"],
                "projectName": s["project_name"],
                "accountId": s["account_id"],
                "accountName": s["account_name"],
                "dateRange": s["date_range"],
                "startDate": s["start_date"],
                "endDate": s["end_date"],
                "datePreset": s["date_preset"],
                "totals": json.loads(s["totals_json"] or "{}"),
                "adGroups": json.loads(s["adgroups_json"] or "[]"),
            })

        rep_rows = conn.execute("SELECT * FROM printed_reports ORDER BY exported_at DESC LIMIT 50").fetchall()
        reports = []
        for r in rep_rows:
            reports.append({
                "id": r["report_id"],
                "exportedAt": r["exported_at"],
                "projectId": r["project_id"],
                "projectName": r["project_name"],
                "reportTitle": r["report_title"],
                "dateRange": r["date_range"],
                "vatNote": r["vat_note"],
                "accountId": r["account_id"],
                "accountName": r["account_name"],
                "evaluation": json.loads(r["evaluation_json"] or "{}"),
                "totals": json.loads(r["totals_json"] or "{}"),
                "adGroups": json.loads(r["adgroups_json"] or "[]"),
                "dailyMetrics": json.loads(r["daily_metrics_json"] or "[]"),
            })

        log_rows = conn.execute("SELECT * FROM sync_logs ORDER BY id DESC LIMIT 30").fetchall()
        logs = [{"time": l["log_time"], "type": l["log_type"], "message": l["message"]} for l in log_rows]

        batch_rows = conn.execute("SELECT * FROM batch_reports ORDER BY created_at DESC LIMIT 30").fetchall()
        batch_reports = []
        for b in batch_rows:
            batch_reports.append({
                "id": b["batch_id"],
                "name": b["batch_name"],
                "createdAt": b["created_at"],
                "startDate": b["start_date"],
                "startTime": b["start_time"],
                "endDate": b["end_date"],
                "endTime": b["end_time"],
                "reportDate": b["report_date"],
                "reportTime": b["report_time"],
                "dateRange": b["date_range"],
                "status": b["status"],
                "items": json.loads(b["items_json"] or "[]"),
                "exportedAt": b["exported_at"] or "",
            })

    return {
        "lastSync": settings.get("lastSync", "Chưa quét"),
        "datePreset": settings.get("datePreset", "last_30d"),
        "startDate": settings.get("startDate", "2026-10-29"),
        "endDate": settings.get("endDate", "2026-11-27"),
        "accounts": accounts,
        "projects": projects,
        "scanSnapshots": snapshots,
        "printedReports": reports,
        "batchReports": batch_reports,
        "syncLogs": logs,
        "dbStats": get_db_stats(),
    }


def sync_full_state_to_db(state: dict) -> None:
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with get_connection() as conn:
        for k in ("lastSync", "datePreset", "startDate", "endDate"):
            if k in state:
                conn.execute(
                    "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)",
                    (k, str(state[k])),
                )

        incoming_accounts = state.get("accounts") or []
        incoming_acc_ids = [a["id"] for a in incoming_accounts if a.get("id")]

        incoming_projects = state.get("projects") or []
        incoming_proj_ids = [p["id"] for p in incoming_projects if p.get("id")]
        if incoming_proj_ids:
            placeholders = ",".join("?" for _ in incoming_proj_ids)
            conn.execute(f"DELETE FROM projects WHERE project_id NOT IN ({placeholders})", incoming_proj_ids)
        else:
            conn.execute("DELETE FROM projects")

        if incoming_acc_ids:
            placeholders = ",".join("?" for _ in incoming_acc_ids)
            conn.execute(f"DELETE FROM ads_accounts WHERE account_id NOT IN ({placeholders})", incoming_acc_ids)
        else:
            conn.execute("DELETE FROM ads_accounts")
            conn.execute("DELETE FROM business_managers")

        for a in incoming_accounts:
            acc_id = a.get("id")
            if not acc_id:
                continue
            bm_name = a.get("bmName") or "BM Chính / TK Cá nhân"
            bm_id = a.get("bmId") or f"bm_{acc_id}"
            conn.execute(
                """
                INSERT INTO business_managers (bm_id, bm_name, via_uid, role, created_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(bm_id) DO UPDATE SET
                    bm_name = excluded.bm_name,
                    via_uid = excluded.via_uid,
                    role = excluded.role
                """,
                (bm_id, bm_name, a.get("viaUid", ""), a.get("role", "Quản trị viên (Admin)"), now_str),
            )
            conn.execute(
                """
                INSERT INTO ads_accounts (
                    account_id, name, bm_id, bm_name, role, opportunity_score, via_uid,
                    platform, auth_method, cookie_preview, raw_credential, access_token,
                    currency, timezone, status, health, daily_limit,
                    current_spend_24h, prev_spend_24h, last_checked, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(account_id) DO UPDATE SET
                    name = excluded.name,
                    bm_id = excluded.bm_id,
                    bm_name = excluded.bm_name,
                    role = excluded.role,
                    opportunity_score = excluded.opportunity_score,
                    via_uid = excluded.via_uid,
                    platform = excluded.platform,
                    auth_method = excluded.auth_method,
                    cookie_preview = excluded.cookie_preview,
                    raw_credential = excluded.raw_credential,
                    access_token = excluded.access_token,
                    currency = excluded.currency,
                    timezone = excluded.timezone,
                    status = excluded.status,
                    health = excluded.health,
                    daily_limit = excluded.daily_limit,
                    current_spend_24h = excluded.current_spend_24h,
                    prev_spend_24h = excluded.prev_spend_24h,
                    last_checked = excluded.last_checked
                """,
                (
                    acc_id,
                    a.get("name", acc_id),
                    bm_id,
                    bm_name,
                    a.get("role", "Quản trị viên (Admin)"),
                    int(a.get("opportunityScore", 100) or 100),
                    a.get("viaUid", ""),
                    a.get("platform", "Meta Ads"),
                    a.get("authMethod", "cookie"),
                    a.get("cookiePreview", ""),
                    a.get("rawCredential", ""),
                    a.get("accessToken", ""),
                    a.get("currency", "VND"),
                    a.get("timezone", "Asia/Ho_Chi_Minh (GMT+7)"),
                    a.get("status", "active"),
                    a.get("health", "healthy"),
                    int(a.get("dailyLimit", 5000000) or 5000000),
                    int(a.get("currentSpend24h", 0) or 0),
                    int(a.get("prevSpend24h", 0) or 0),
                    a.get("lastChecked", now_str),
                    now_str,
                ),
            )

        for p in incoming_projects:
            pid = p.get("id")
            acc_id = p.get("accountId")
            if not pid or not acc_id:
                continue
            eval_obj = p.get("evaluation") or {}
            conn.execute(
                """
                INSERT INTO projects (
                    project_id, name, report_title, account_id, date_preset,
                    start_date, end_date, start_time, end_time, report_date, report_time,
                    compare_start_date, compare_end_date,
                    date_range, vat_note, status, draft_status,
                    eval_ket_qua, eval_danh_gia, eval_toi_uu,
                    prev_metrics_json, last_updated, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(project_id) DO UPDATE SET
                    name = excluded.name,
                    report_title = excluded.report_title,
                    account_id = excluded.account_id,
                    date_preset = excluded.date_preset,
                    start_date = excluded.start_date,
                    end_date = excluded.end_date,
                    start_time = excluded.start_time,
                    end_time = excluded.end_time,
                    report_date = excluded.report_date,
                    report_time = excluded.report_time,
                    compare_start_date = excluded.compare_start_date,
                    compare_end_date = excluded.compare_end_date,
                    date_range = excluded.date_range,
                    vat_note = excluded.vat_note,
                    status = excluded.status,
                    draft_status = excluded.draft_status,
                    eval_ket_qua = excluded.eval_ket_qua,
                    eval_danh_gia = excluded.eval_danh_gia,
                    eval_toi_uu = excluded.eval_toi_uu,
                    prev_metrics_json = excluded.prev_metrics_json,
                    last_updated = excluded.last_updated
                """,
                (
                    pid,
                    p.get("name", "DỰ ÁN"),
                    p.get("reportTitle", ""),
                    acc_id,
                    p.get("datePreset", "custom"),
                    p.get("startDate", "2026-11-21"),
                    p.get("endDate", "2026-11-27"),
                    p.get("startTime", "00:00") or "00:00",
                    p.get("endTime", "23:59") or "23:59",
                    p.get("reportDate", "") or "",
                    p.get("reportTime", "") or "",
                    p.get("compareStartDate", "2026-11-14"),
                    p.get("compareEndDate", "2026-11-20"),
                    p.get("dateRange", ""),
                    p.get("vatNote", "Chi phí quảng cáo chưa gồm VAT 10%."),
                    p.get("status", "running"),
                    p.get("DraftStatus", "Bản nháp mới"),
                    eval_obj.get("ketQua", ""),
                    eval_obj.get("danhGia", ""),
                    eval_obj.get("toiUu", ""),
                    json.dumps(p.get("prevMetrics") or {}, ensure_ascii=False),
                    p.get("lastUpdated", now_str),
                    now_str,
                ),
            )

            conn.execute("DELETE FROM campaigns WHERE project_id = ?", (pid,))
            for idx, c in enumerate(p.get("adGroups") or []):
                row_id = c.get("id") or f"{pid}_camp_{idx}"
                ad_id_val = str(c.get("adId") or "")
                ad_name_val = str(c.get("adName") or (c.get("name", "") if ad_id_val else ""))
                adset_name_val = str(c.get("adsetName") or c.get("name", ""))
                conn.execute(
                    """
                    INSERT OR REPLACE INTO campaigns (
                        row_id, project_id, account_id, campaign_id, campaign_name,
                        adset_id, adgroup_name, ad_id, ad_name,
                        objective, attribution_setting, result_type, budget_type, budget,
                        status, delivery, messages, orders, gmv, engagement, impressions, reach,
                        spend, prev_spend, prev_messages, prev_gmv, prev_engagement, prev_reach,
                        prev_impressions, cpm, ctr, cpc, include_in_report, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        row_id,
                        pid,
                        acc_id,
                        c.get("campaignId", ""),
                        c.get("campaignName", ""),
                        str(c.get("adsetId") or ""),
                        adset_name_val,
                        ad_id_val,
                        ad_name_val,
                        c.get("objective", ""),
                        c.get("attributionSetting", "7 ngày click hoặc 1 ngày xem"),
                        c.get("resultType", "Kết quả chiến dịch"),
                        c.get("budgetType", "Trọn đời"),
                        int(c.get("budget", 0) or 0),
                        c.get("status", "paused"),
                        c.get("delivery", "Đang tắt"),
                        int(c.get("messages", 0) or 0),
                        int(c.get("orders", 0) or 0),
                        int(c.get("gmv", 0) or 0),
                        int(c.get("engagement", 0) or 0),
                        int(c.get("impressions", 0) or 0),
                        int(c.get("reach", 0) or 0),
                        int(c.get("spend", 0) or 0),
                        int(c.get("prevSpend", 0) or 0),
                        int(c.get("prevMessages", 0) or 0),
                        int(c.get("prevGmv", 0) or 0),
                        int(c.get("prevEngagement", 0) or 0),
                        int(c.get("prevReach", 0) or 0),
                        int(c.get("prevImpressions", 0) or 0),
                        int(c.get("cpm", 0) or 0),
                        float(c.get("ctr", 0) or 0),
                        int(c.get("cpc", 0) or 0),
                        1 if c.get("includeInReport", True) is not False else 0,
                        now_str,
                    ),
                )

            daily_metrics_in = p.get("dailyMetrics") or []
            has_three_tier_daily = any(
                str(d.get("adId") or "").strip() or str(d.get("adsetId") or "").strip()
                for d in daily_metrics_in
            )
            if has_three_tier_daily:
                covered_dates = sorted({
                    str(d.get("isoDate") or "").strip()
                    for d in daily_metrics_in
                    if str(d.get("isoDate") or "").strip()
                })
                if covered_dates:
                    ph = ",".join("?" for _ in covered_dates)
                    conn.execute(
                        f"DELETE FROM campaign_daily_insights WHERE project_id = ? AND ad_id = '' AND adset_id = '' AND iso_date IN ({ph})",
                        [pid, *covered_dates],
                    )

            for d in daily_metrics_in:
                iso_d = d.get("isoDate") or ""
                vn_d = d.get("date") or ""
                if not iso_d and vn_d and "/" in vn_d:
                    parts = vn_d.split("/")
                    if len(parts) == 2:
                        iso_d = f"2026-{parts[1].zfill(2)}-{parts[0].zfill(2)}"
                if not iso_d:
                    iso_d = p.get("endDate", "2026-11-27")
                d_ad_id = str(d.get("adId") or "")
                d_ad_name = str(d.get("adName") or (d.get("name", "") if d_ad_id else ""))
                d_adset_name = str(d.get("adsetName") or d.get("name", ""))
                conn.execute(
                    """
                    INSERT OR REPLACE INTO campaign_daily_insights (
                        project_id, account_id, campaign_id, campaign_name,
                        adset_id, adgroup_name, ad_id, ad_name,
                        iso_date, vn_date, messages, orders, gmv, engagement,
                        impressions, reach, spend, cpc
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        pid,
                        acc_id,
                        str(d.get("campaignId") or ""),
                        d.get("campaignName", ""),
                        str(d.get("adsetId") or ""),
                        d_adset_name,
                        d_ad_id,
                        d_ad_name,
                        iso_d,
                        vn_d or iso_d,
                        int(d.get("messages", 0) or 0),
                        int(d.get("orders", 0) or 0),
                        int(d.get("gmv", 0) or 0),
                        int(d.get("engagement", 0) or 0),
                        int(d.get("impressions", 0) or 0),
                        int(d.get("reach", 0) or 0),
                        int(d.get("spend", 0) or 0),
                        int(d.get("cpc", 0) or 0),
                    ),
                )

        for s in state.get("scanSnapshots") or []:
            sid = s.get("id")
            if not sid:
                continue
            conn.execute(
                """
                INSERT OR REPLACE INTO scan_snapshots (
                    snapshot_id, scanned_at, project_id, project_name,
                    account_id, account_name, date_range, start_date, end_date,
                    date_preset, totals_json, adgroups_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    sid,
                    s.get("scannedAt", now_str),
                    s.get("projectId", ""),
                    s.get("projectName", ""),
                    s.get("accountId", ""),
                    s.get("accountName", ""),
                    s.get("dateRange", ""),
                    s.get("startDate", ""),
                    s.get("endDate", ""),
                    s.get("datePreset", ""),
                    json.dumps(s.get("totals") or {}, ensure_ascii=False),
                    json.dumps(s.get("adGroups") or [], ensure_ascii=False),
                ),
            )

        for r in state.get("printedReports") or []:
            rid = r.get("id")
            if not rid:
                continue
            conn.execute(
                """
                INSERT OR REPLACE INTO printed_reports (
                    report_id, exported_at, project_id, project_name,
                    report_title, date_range, vat_note, account_id, account_name,
                    evaluation_json, totals_json, adgroups_json, daily_metrics_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rid,
                    r.get("exportedAt", now_str),
                    r.get("projectId", ""),
                    r.get("projectName", ""),
                    r.get("reportTitle", ""),
                    r.get("dateRange", ""),
                    r.get("vatNote", ""),
                    r.get("accountId", ""),
                    r.get("accountName", ""),
                    json.dumps(r.get("evaluation") or {}, ensure_ascii=False),
                    json.dumps(r.get("totals") or {}, ensure_ascii=False),
                    json.dumps(r.get("adGroups") or [], ensure_ascii=False),
                    json.dumps(r.get("dailyMetrics") or [], ensure_ascii=False),
                ),
            )

        incoming_batches = state.get("batchReports") or []
        incoming_batch_ids = [b["id"] for b in incoming_batches if b.get("id")]
        if incoming_batch_ids:
            placeholders = ",".join("?" for _ in incoming_batch_ids)
            conn.execute(f"DELETE FROM batch_reports WHERE batch_id NOT IN ({placeholders})", incoming_batch_ids)
        else:
            conn.execute("DELETE FROM batch_reports")

        for b in incoming_batches:
            bid = b.get("id")
            if not bid:
                continue
            conn.execute(
                """
                INSERT OR REPLACE INTO batch_reports (
                    batch_id, batch_name, created_at, start_date, start_time,
                    end_date, end_time, report_date, report_time, date_range,
                    status, items_json, exported_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    bid,
                    b.get("name", "Đợt báo cáo hàng loạt"),
                    b.get("createdAt", now_str),
                    b.get("startDate", ""),
                    b.get("startTime", "00:00"),
                    b.get("endDate", ""),
                    b.get("endTime", "23:59"),
                    b.get("reportDate", ""),
                    b.get("reportTime", ""),
                    b.get("dateRange", ""),
                    b.get("status", "draft"),
                    json.dumps(b.get("items") or [], ensure_ascii=False),
                    b.get("exportedAt", ""),
                ),
            )

        conn.execute("DELETE FROM sync_logs")
        for l in reversed((state.get("syncLogs") or [])[:30]):
            conn.execute(
                "INSERT INTO sync_logs (log_time, log_type, message) VALUES (?, ?, ?)",
                (l.get("time", now_str), l.get("type", "manual"), l.get("message", "")),
            )


def _derive_previous_window(start_date: str, end_date: str) -> tuple[str, str]:
    try:
        s_dt = datetime.strptime(start_date, "%Y-%m-%d").date()
        e_dt = datetime.strptime(end_date, "%Y-%m-%d").date()
        days = max(1, (e_dt - s_dt).days + 1)
        cmp_end_dt = s_dt - timedelta(days=1)
        cmp_start_dt = cmp_end_dt - timedelta(days=days - 1)
        return cmp_start_dt.isoformat(), cmp_end_dt.isoformat()
    except Exception:
        return "", ""


def query_project_metrics_by_sql_window(
    project_id: str,
    start_date: str,
    end_date: str,
    cmp_start: str = "",
    cmp_end: str = "",
) -> tuple[list | None, list | None]:
    """
    Executes a relational SQL aggregation over `campaign_daily_insights` for [start_date, end_date]
    and compares it against [cmp_start, cmp_end] in SQLite.
    """
    if not cmp_start or not cmp_end:
        cmp_start, cmp_end = _derive_previous_window(start_date, end_date)

    with get_connection() as conn:
        fact_count = conn.execute(
            "SELECT COUNT(*) FROM campaign_daily_insights WHERE project_id = ?",
            (project_id,),
        ).fetchone()[0]

        if fact_count == 0:
            return None, None

        curr_rows = conn.execute(
            """
            SELECT
                ad_id,
                adset_id,
                campaign_name,
                adgroup_name,
                ad_name,
                SUM(messages) AS messages,
                SUM(orders) AS orders,
                SUM(gmv) AS gmv,
                SUM(engagement) AS engagement,
                SUM(impressions) AS impressions,
                SUM(reach) AS reach,
                SUM(spend) AS spend,
                SUM(clicks) AS clicks
            FROM campaign_daily_insights
            WHERE project_id = ? AND iso_date BETWEEN ? AND ?
            GROUP BY ad_id, adset_id, campaign_name, adgroup_name, ad_name
            """,
            (project_id, start_date, end_date),
        ).fetchall()

        curr_by_ad_id = {}
        curr_by_key = {}
        for r in curr_rows:
            if r["ad_id"]:
                curr_by_ad_id[r["ad_id"]] = r
            curr_by_key[(r["adset_id"], r["campaign_name"], r["adgroup_name"], r["ad_name"])] = r
            curr_by_key[(r["campaign_name"], r["adgroup_name"], r["ad_name"])] = r

        prev_rows = conn.execute(
            """
            SELECT
                ad_id,
                adset_id,
                campaign_name,
                adgroup_name,
                ad_name,
                SUM(messages) AS prev_messages,
                SUM(gmv) AS prev_gmv,
                SUM(engagement) AS prev_engagement,
                SUM(impressions) AS prev_impressions,
                SUM(reach) AS prev_reach,
                SUM(spend) AS prev_spend
            FROM campaign_daily_insights
            WHERE project_id = ? AND iso_date BETWEEN ? AND ?
            GROUP BY ad_id, adset_id, campaign_name, adgroup_name, ad_name
            """,
            (project_id, cmp_start, cmp_end),
        ).fetchall()
        prev_by_ad_id = {}
        prev_by_key = {}
        for r in prev_rows:
            if r["ad_id"]:
                prev_by_ad_id[r["ad_id"]] = r
            prev_by_key[(r["adset_id"], r["campaign_name"], r["adgroup_name"], r["ad_name"])] = r
            prev_by_key[(r["campaign_name"], r["adgroup_name"], r["ad_name"])] = r

        base_camps = conn.execute(
            "SELECT * FROM campaigns WHERE project_id = ? ORDER BY row_id ASC",
            (project_id,),
        ).fetchall()

        updated_campaigns = []
        for c in base_camps:
            c_keys = set(c.keys())
            c_adset_id = c["adset_id"] if "adset_id" in c_keys and c["adset_id"] else ""
            c_ad_id = c["ad_id"] if "ad_id" in c_keys and c["ad_id"] else ""
            c_ad_name = c["ad_name"] if "ad_name" in c_keys and c["ad_name"] else ""
            c_adset_name = c["adgroup_name"] or ""

            cr = (
                (curr_by_ad_id.get(c_ad_id) if c_ad_id else None)
                or curr_by_key.get((c_adset_id, c["campaign_name"], c_adset_name, c_ad_name))
                or curr_by_key.get((c["campaign_name"], c_adset_name, c_ad_name))
            )
            pr = (
                (prev_by_ad_id.get(c_ad_id) if c_ad_id else None)
                or prev_by_key.get((c_adset_id, c["campaign_name"], c_adset_name, c_ad_name))
                or prev_by_key.get((c["campaign_name"], c_adset_name, c_ad_name))
            )

            spend = int(cr["spend"] or 0) if cr else 0
            messages = int(cr["messages"] or 0) if cr else 0
            orders = int(cr["orders"] or 0) if cr else 0
            gmv = int(cr["gmv"] or 0) if cr else 0
            engagement = int(cr["engagement"] or 0) if cr else 0
            impressions = int(cr["impressions"] or 0) if cr else 0
            reach = int(cr["reach"] or 0) if cr else 0
            clicks = int(cr["clicks"] or 0) if cr else 0

            prev_spend = int(pr["prev_spend"] or 0) if pr else 0
            prev_messages = int(pr["prev_messages"] or 0) if pr else 0
            prev_gmv = int(pr["prev_gmv"] or 0) if pr else 0
            prev_engagement = int(pr["prev_engagement"] or 0) if pr else 0
            prev_reach = int(pr["prev_reach"] or 0) if pr else 0
            prev_impressions = int(pr["prev_impressions"] or 0) if pr else 0

            cpc = round(spend / clicks) if clicks > 0 else (round(spend / engagement) if engagement > 0 else 0)
            cpm = round((spend / impressions) * 1000) if impressions > 0 else 0
            ctr = round((clicks / impressions) * 100, 2) if impressions > 0 and clicks > 0 else 0

            updated_campaigns.append({
                "id": c["row_id"],
                "campaignId": c["campaign_id"],
                "campaignName": c["campaign_name"],
                "adsetId": c_adset_id,
                "adsetName": c_adset_name,
                "adId": c_ad_id,
                "adName": c_ad_name,
                "name": c_ad_name or c_adset_name,
                "objective": c["objective"],
                "attributionSetting": c["attribution_setting"],
                "resultType": c["result_type"],
                "budgetType": c["budget_type"],
                "budget": c["budget"],
                "status": c["status"],
                "delivery": c["delivery"],
                "messages": messages,
                "orders": orders,
                "gmv": gmv,
                "engagement": engagement,
                "impressions": impressions,
                "reach": reach,
                "spend": spend,
                "prevSpend": prev_spend,
                "prevMessages": prev_messages,
                "prevGmv": prev_gmv,
                "prevEngagement": prev_engagement,
                "prevReach": prev_reach,
                "prevImpressions": prev_impressions,
                "cpm": cpm,
                "ctr": ctr,
                "cpc": cpc,
                "includeInReport": bool(c["include_in_report"]),
            })

        daily_rows = conn.execute(
            """
            SELECT * FROM campaign_daily_insights
            WHERE project_id = ? AND iso_date BETWEEN ? AND ?
            ORDER BY iso_date ASC, id ASC
            """,
            (project_id, start_date, end_date),
        ).fetchall()

        daily_list = []
        for d in daily_rows:
            d_keys = set(d.keys())
            d_adset_id = d["adset_id"] if "adset_id" in d_keys and d["adset_id"] else ""
            d_ad_id = d["ad_id"] if "ad_id" in d_keys and d["ad_id"] else ""
            d_ad_name = d["ad_name"] if "ad_name" in d_keys and d["ad_name"] else ""
            d_adset_name = d["adgroup_name"] or ""
            daily_list.append({
                "isoDate": d["iso_date"],
                "date": d["vn_date"],
                "campaignId": d["campaign_id"] if "campaign_id" in d_keys and d["campaign_id"] else "",
                "campaignName": d["campaign_name"],
                "adsetId": d_adset_id,
                "adsetName": d_adset_name,
                "adId": d_ad_id,
                "adName": d_ad_name,
                "name": d_ad_name or d_adset_name,
                "messages": d["messages"],
                "orders": d["orders"],
                "gmv": d["gmv"],
                "engagement": d["engagement"],
                "impressions": d["impressions"],
                "reach": d["reach"],
                "spend": d["spend"],
                "cpc": d["cpc"],
            })

        return updated_campaigns, daily_list


def reset_all_db() -> dict:
    with get_connection() as conn:
        conn.executescript(
            """
            DELETE FROM sync_logs;
            DELETE FROM batch_reports;
            DELETE FROM printed_reports;
            DELETE FROM scan_snapshots;
            DELETE FROM campaign_daily_insights;
            DELETE FROM campaigns;
            DELETE FROM projects;
            DELETE FROM ads_accounts;
            DELETE FROM business_managers;
            DELETE FROM app_settings;
            """
        )
    legacy_path = _get_legacy_json_path()
    if os.path.exists(legacy_path):
        try:
            os.remove(legacy_path)
        except Exception:
            pass
    return load_full_state_from_db()
