import os
import sqlite3
import sys
import tempfile
import unittest

WORKTREE_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if WORKTREE_ROOT not in sys.path:
    sys.path.insert(0, WORKTREE_ROOT)

import database


class DatabaseThreeTierPersistenceTests(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.orig_db_path = database.DB_PATH
        self.orig_json_path = database.LEGACY_JSON_PATH
        database.DB_PATH = os.path.join(self.tmp_dir.name, "test_ads.db")
        database.LEGACY_JSON_PATH = os.path.join(self.tmp_dir.name, "legacy.json")

    def tearDown(self):
        database.DB_PATH = self.orig_db_path
        database.LEGACY_JSON_PATH = self.orig_json_path
        self.tmp_dir.cleanup()

    def test_migrates_legacy_db_without_3tier_columns_and_preserves_data(self):
        conn = sqlite3.connect(database.DB_PATH)
        conn.executescript(
            """
            CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE business_managers (
                bm_id TEXT PRIMARY KEY, bm_name TEXT NOT NULL,
                via_uid TEXT DEFAULT '', role TEXT DEFAULT '', created_at TEXT NOT NULL
            );
            CREATE TABLE ads_accounts (
                account_id TEXT PRIMARY KEY, name TEXT NOT NULL,
                bm_id TEXT DEFAULT '', bm_name TEXT DEFAULT '', role TEXT DEFAULT '',
                opportunity_score INTEGER DEFAULT 100, via_uid TEXT DEFAULT '',
                platform TEXT DEFAULT 'Meta Ads', auth_method TEXT DEFAULT 'cookie',
                cookie_preview TEXT DEFAULT '', raw_credential TEXT DEFAULT '',
                access_token TEXT DEFAULT '', currency TEXT DEFAULT 'VND',
                timezone TEXT DEFAULT 'Asia/Ho_Chi_Minh (GMT+7)',
                status TEXT DEFAULT 'active', health TEXT DEFAULT 'healthy',
                daily_limit INTEGER DEFAULT 5000000,
                current_spend_24h INTEGER DEFAULT 0, prev_spend_24h INTEGER DEFAULT 0,
                last_checked TEXT DEFAULT '', created_at TEXT NOT NULL
            );
            CREATE TABLE projects (
                project_id TEXT PRIMARY KEY, name TEXT NOT NULL, report_title TEXT NOT NULL,
                account_id TEXT NOT NULL, date_preset TEXT DEFAULT 'last_7d',
                start_date TEXT DEFAULT '2026-12-07', end_date TEXT DEFAULT '2026-12-13',
                start_time TEXT DEFAULT '00:00', end_time TEXT DEFAULT '23:59',
                report_date TEXT DEFAULT '', report_time TEXT DEFAULT '',
                compare_start_date TEXT DEFAULT '2026-11-30', compare_end_date TEXT DEFAULT '2026-12-06',
                date_range TEXT DEFAULT '07/12/2026 – 13/12/2026',
                vat_note TEXT DEFAULT '', status TEXT DEFAULT 'running',
                draft_status TEXT DEFAULT 'Bản nháp mới',
                eval_ket_qua TEXT DEFAULT '', eval_danh_gia TEXT DEFAULT '', eval_toi_uu TEXT DEFAULT '',
                prev_metrics_json TEXT DEFAULT '{}', last_updated TEXT DEFAULT '', created_at TEXT NOT NULL
            );
            CREATE TABLE campaigns (
                row_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, account_id TEXT NOT NULL,
                campaign_id TEXT DEFAULT '', campaign_name TEXT NOT NULL, adgroup_name TEXT NOT NULL,
                objective TEXT DEFAULT '', attribution_setting TEXT DEFAULT '',
                result_type TEXT DEFAULT '', budget_type TEXT DEFAULT '', budget INTEGER DEFAULT 0,
                status TEXT DEFAULT 'active', delivery TEXT DEFAULT 'Đang hoạt động',
                messages INTEGER DEFAULT 0, orders INTEGER DEFAULT 0, gmv INTEGER DEFAULT 0,
                engagement INTEGER DEFAULT 0, impressions INTEGER DEFAULT 0, reach INTEGER DEFAULT 0,
                spend INTEGER DEFAULT 0, prev_spend INTEGER DEFAULT 0, prev_messages INTEGER DEFAULT 0,
                prev_gmv INTEGER DEFAULT 0, prev_engagement INTEGER DEFAULT 0,
                prev_reach INTEGER DEFAULT 0, prev_impressions INTEGER DEFAULT 0,
                cpm INTEGER DEFAULT 0, ctr REAL DEFAULT 0, cpc INTEGER DEFAULT 0,
                include_in_report INTEGER DEFAULT 1, updated_at TEXT NOT NULL
            );
            CREATE TABLE campaign_daily_insights (
                id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, account_id TEXT NOT NULL,
                campaign_id TEXT DEFAULT '', campaign_name TEXT NOT NULL, adgroup_name TEXT NOT NULL,
                iso_date TEXT NOT NULL, vn_date TEXT NOT NULL,
                messages INTEGER DEFAULT 0, orders INTEGER DEFAULT 0, gmv INTEGER DEFAULT 0,
                engagement INTEGER DEFAULT 0, impressions INTEGER DEFAULT 0, reach INTEGER DEFAULT 0,
                spend INTEGER DEFAULT 0, clicks INTEGER DEFAULT 0, cpc INTEGER DEFAULT 0,
                cpm INTEGER DEFAULT 0, ctr REAL DEFAULT 0,
                UNIQUE(project_id, campaign_name, adgroup_name, iso_date)
            );
            INSERT INTO ads_accounts (account_id, name, created_at) VALUES ('act_1', 'TK 1', '2026-12-01');
            INSERT INTO projects (project_id, name, report_title, account_id, created_at)
                VALUES ('p1', 'IZHOME', 'BC IZHOME', 'act_1', '2026-12-01');
            INSERT INTO campaigns (row_id, project_id, account_id, campaign_id, campaign_name, adgroup_name, spend, messages, updated_at)
                VALUES ('r1', 'p1', 'act_1', 'c1', 'Camp Legacy', 'Camp Legacy', 500000, 10, '2026-12-10');
            INSERT INTO campaign_daily_insights (project_id, account_id, campaign_id, campaign_name, adgroup_name, iso_date, vn_date, spend, messages)
                VALUES ('p1', 'act_1', 'c1', 'Camp Legacy', 'Camp Legacy', '2026-12-09', '09/12', 500000, 10);
            """
        )
        conn.close()

        database.init_db()
        state = database.load_full_state_from_db()
        ag = state["projects"][0]["adGroups"][0]
        dm = state["projects"][0]["dailyMetrics"][0]
        self.assertEqual(ag["adsetId"], "")
        self.assertEqual(ag["adId"], "")
        self.assertEqual(ag["adName"], "")
        self.assertEqual(ag["adsetName"], "Camp Legacy")
        self.assertEqual(dm["adsetId"], "")
        self.assertEqual(dm["adId"], "")

        # Verify migrated DB now allows multiple child Ads under the same Ad Set on the same day
        state["projects"][0]["adGroups"].extend([
            {
                "id": "ad_1", "adId": "ad_1", "adName": "Video 1", "adsetId": "as_1",
                "adsetName": "Nhóm Legacy", "campaignId": "c1", "campaignName": "Camp Legacy",
                "name": "Video 1", "spend": 200000, "messages": 4, "status": "active",
                "delivery": "Đang hoạt động", "includeInReport": True
            },
            {
                "id": "ad_2", "adId": "ad_2", "adName": "Ảnh 2", "adsetId": "as_1",
                "adsetName": "Nhóm Legacy", "campaignId": "c1", "campaignName": "Camp Legacy",
                "name": "Ảnh 2", "spend": 300000, "messages": 6, "status": "active",
                "delivery": "Đang hoạt động", "includeInReport": True
            }
        ])
        state["projects"][0]["dailyMetrics"].extend([
            {
                "isoDate": "2026-12-10", "date": "10/12", "adId": "ad_1", "adName": "Video 1",
                "adsetId": "as_1", "adsetName": "Nhóm Legacy", "campaignId": "c1",
                "campaignName": "Camp Legacy", "name": "Video 1", "spend": 200000, "messages": 4
            },
            {
                "isoDate": "2026-12-10", "date": "10/12", "adId": "ad_2", "adName": "Ảnh 2",
                "adsetId": "as_1", "adsetName": "Nhóm Legacy", "campaignId": "c1",
                "campaignName": "Camp Legacy", "name": "Ảnh 2", "spend": 300000, "messages": 6
            }
        ])
        database.sync_full_state_to_db(state)
        reloaded = database.load_full_state_from_db()
        self.assertEqual(len(reloaded["projects"][0]["dailyMetrics"]), 3)

        camps, daily = database.query_project_metrics_by_sql_window(
            "p1", "2026-12-07", "2026-12-13", "2026-11-30", "2026-12-06"
        )
        self.assertEqual(len(camps), 3)
        self.assertEqual(len(daily), 3)

    def test_persists_and_queries_3tier_campaign_adset_and_multiple_child_ads(self):
        database.init_db()
        sample_state = {
            "accounts": [{"id": "act_99", "name": "Mosfly Window"}],
            "projects": [{
                "id": "proj_iz",
                "name": "IZHOME",
                "reportTitle": "BÁO CÁO FACEBOOK ADS – IZHOME",
                "accountId": "act_99",
                "startDate": "2026-12-07",
                "endDate": "2026-12-13",
                "adGroups": [
                    {
                        "id": "ad_101", "adId": "101", "adName": "Bài QC 1 - Video",
                        "adsetId": "as_1", "adsetName": "Nhóm 01 - Tệp Chung",
                        "campaignId": "c_mosfly", "campaignName": "Mosfly Window HCM",
                        "name": "Bài QC 1 - Video", "spend": 500000, "messages": 12,
                        "status": "active", "delivery": "Đang hoạt động"
                    },
                    {
                        "id": "ad_102", "adId": "102", "adName": "Bài QC 2 - Ảnh",
                        "adsetId": "as_1", "adsetName": "Nhóm 01 - Tệp Chung",
                        "campaignId": "c_mosfly", "campaignName": "Mosfly Window HCM",
                        "name": "Bài QC 2 - Ảnh", "spend": 300000, "messages": 8,
                        "status": "active", "delivery": "Đang hoạt động"
                    },
                    {
                        "id": "ad_201", "adId": "201", "adName": "Bài QC 1 - Video",
                        "adsetId": "as_2", "adsetName": "Nhóm 01 - Tệp Chung",
                        "campaignId": "c_cam", "campaignName": "Đại lý bên Campuchia",
                        "name": "Bài QC 1 - Video", "spend": 400000, "messages": 9,
                        "status": "active", "delivery": "Đang hoạt động"
                    },
                ],
                "dailyMetrics": [
                    {
                        "isoDate": "2026-12-09", "date": "09/12",
                        "adId": "101", "adName": "Bài QC 1 - Video",
                        "adsetId": "as_1", "adsetName": "Nhóm 01 - Tệp Chung",
                        "campaignId": "c_mosfly", "campaignName": "Mosfly Window HCM",
                        "name": "Bài QC 1 - Video", "spend": 500000, "messages": 12
                    },
                    {
                        "isoDate": "2026-12-09", "date": "09/12",
                        "adId": "102", "adName": "Bài QC 2 - Ảnh",
                        "adsetId": "as_1", "adsetName": "Nhóm 01 - Tệp Chung",
                        "campaignId": "c_mosfly", "campaignName": "Mosfly Window HCM",
                        "name": "Bài QC 2 - Ảnh", "spend": 300000, "messages": 8
                    },
                    {
                        "isoDate": "2026-12-09", "date": "09/12",
                        "adId": "201", "adName": "Bài QC 1 - Video",
                        "adsetId": "as_2", "adsetName": "Nhóm 01 - Tệp Chung",
                        "campaignId": "c_cam", "campaignName": "Đại lý bên Campuchia",
                        "name": "Bài QC 1 - Video", "spend": 400000, "messages": 9
                    },
                ]
            }]
        }
        database.sync_full_state_to_db(sample_state)
        loaded = database.load_full_state_from_db()
        proj = loaded["projects"][0]
        self.assertEqual([g["adId"] for g in proj["adGroups"]], ["101", "102", "201"])
        self.assertEqual([g["adsetName"] for g in proj["adGroups"]], ["Nhóm 01 - Tệp Chung"] * 3)
        self.assertEqual([d["adId"] for d in proj["dailyMetrics"]], ["101", "102", "201"])

        camps, daily = database.query_project_metrics_by_sql_window(
            "proj_iz", "2026-12-07", "2026-12-13", "2026-11-30", "2026-12-06"
        )
        self.assertEqual([c["spend"] for c in camps], [500000, 300000, 400000])
        self.assertEqual(len(daily), 3)


if __name__ == "__main__":
    unittest.main()
