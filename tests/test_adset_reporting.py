import io
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

WORKTREE_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if WORKTREE_ROOT not in sys.path:
    sys.path.insert(0, WORKTREE_ROOT)

import database
import server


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

        # Verify legacy 1-tier daily rows (ad_id='', adset_id='') for the same date are purged when 3-tier dailyMetrics sync
        with database.get_connection() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO campaign_daily_insights (
                    project_id, account_id, campaign_id, campaign_name,
                    adset_id, adgroup_name, ad_id, ad_name,
                    iso_date, vn_date, spend, messages
                ) VALUES ('proj_iz', 'act_99', 'c_mosfly', 'Mosfly Window HCM', '', 'Mosfly Window HCM', '', '', '2026-12-09', '09/12', 800000, 20)
                """
            )
        database.sync_full_state_to_db(sample_state)
        _, daily_after = database.query_project_metrics_by_sql_window(
            "proj_iz", "2026-12-07", "2026-12-13", "2026-11-30", "2026-12-06"
        )
        self.assertEqual(sum(d["spend"] for d in daily_after), 1200000)
        self.assertEqual(len(daily_after), 3)


class _FakeUrlResponse:
    def __init__(self, payload):
        self._raw = json.dumps(payload).encode("utf-8")

    def read(self):
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


class ServerThreeTierSyncTests(unittest.TestCase):
    def test_fetches_3tier_ads_metadata_insights_and_daily_metrics(self):
        requested_urls = []

        def fake_urlopen(req, timeout=7, context=None):
            url = req.full_url if hasattr(req, "full_url") else str(req)
            requested_urls.append(url)
            if "/ads?" in url:
                return _FakeUrlResponse({
                    "data": [
                        {
                            "id": "ad_11",
                            "name": "Video Cửa Lưới 01",
                            "effective_status": "ACTIVE",
                            "adset_id": "as_1",
                            "campaign_id": "camp_1",
                            "adset": {
                                "id": "as_1",
                                "name": "Nhóm 01 - HCM",
                                "effective_status": "ACTIVE",
                                "daily_budget": "300000"
                            },
                            "campaign": {
                                "id": "camp_1",
                                "name": "Mosfly Window HCM",
                                "objective": "OUTCOME_ENGAGEMENT",
                                "effective_status": "ACTIVE"
                            }
                        }
                    ]
                })
            if "/insights?" in url and "level=ad" in url and "time_increment=1" in url:
                return _FakeUrlResponse({
                    "data": [
                        {
                            "ad_id": "ad_11",
                            "ad_name": "Video Cửa Lưới 01",
                            "adset_id": "as_1",
                            "adset_name": "Nhóm 01 - HCM",
                            "campaign_id": "camp_1",
                            "campaign_name": "Mosfly Window HCM",
                            "date_start": "2026-12-09",
                            "spend": "216361",
                            "impressions": "3295",
                            "reach": "2242",
                            "cpc": "2850",
                            "actions": [
                                {"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "2"},
                                {"action_type": "post_engagement", "value": "253"}
                            ]
                        }
                    ]
                })
            if "/insights?" in url and "level=ad" in url and "2026-12-07" in url:
                return _FakeUrlResponse({
                    "data": [
                        {
                            "ad_id": "ad_11",
                            "ad_name": "Video Cửa Lưới 01",
                            "adset_id": "as_1",
                            "adset_name": "Nhóm 01 - HCM",
                            "campaign_id": "camp_1",
                            "campaign_name": "Mosfly Window HCM",
                            "spend": "650000",
                            "impressions": "9000",
                            "reach": "6000",
                            "cpc": "2800",
                            "cpm": "72222",
                            "ctr": "2.45",
                            "actions": [
                                {"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "12"},
                                {"action_type": "post_engagement", "value": "610"}
                            ]
                        }
                    ]
                })
            if "/insights?" in url and "level=ad" in url:
                return _FakeUrlResponse({
                    "data": [
                        {
                            "ad_id": "ad_11",
                            "spend": "500000",
                            "impressions": "7000",
                            "reach": "5000",
                            "actions": [
                                {"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "9"}
                            ]
                        }
                    ]
                })
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            res = server.fetch_live_meta_ads_data(
                "p1", "act_123", "", "EAAG" + "A" * 50,
                "2026-12-07", "2026-12-13", "2026-11-30", "2026-12-06"
            )

        self.assertTrue(res["ok"])
        self.assertTrue(any("/ads?" in u for u in requested_urls))
        self.assertTrue(any("level=ad" in u for u in requested_urls))
        row = res["campaigns"][0]
        self.assertEqual(row["adId"], "ad_11")
        self.assertEqual(row["adName"], "Video Cửa Lưới 01")
        self.assertEqual(row["adsetId"], "as_1")
        self.assertEqual(row["adsetName"], "Nhóm 01 - HCM")
        self.assertEqual(row["campaignId"], "camp_1")
        self.assertEqual(row["campaignName"], "Mosfly Window HCM")
        self.assertEqual(row["name"], "Video Cửa Lưới 01")
        self.assertEqual(row["spend"], 650000)
        self.assertEqual(row["prevSpend"], 500000)

        drow = res["dailyMetrics"][0]
        self.assertEqual(drow["adId"], "ad_11")
        self.assertEqual(drow["adsetId"], "as_1")
        self.assertEqual(drow["adsetName"], "Nhóm 01 - HCM")
        self.assertEqual(drow["campaignName"], "Mosfly Window HCM")
        self.assertEqual(drow["name"], "Video Cửa Lưới 01")

    def test_ancestor_paused_and_abo_vs_cbo_budget_inheritance(self):
        status_key, delivery, btype, bval = server.resolve_three_tier_status_and_budget({
            "effective_status": "ACTIVE",
            "adset": {"effective_status": "PAUSED", "daily_budget": "0", "lifetime_budget": "0"},
            "campaign": {"effective_status": "ACTIVE", "daily_budget": "500000"}
        })
        self.assertEqual(status_key, "paused")
        self.assertEqual(delivery, "Đang tắt")
        self.assertEqual(btype, "CBO Hàng ngày")
        self.assertEqual(bval, 500000)

        s2, d2, bt2, bv2 = server.resolve_three_tier_status_and_budget({
            "effective_status": "CAMPAIGN_PAUSED",
            "adset": {"effective_status": "ACTIVE", "daily_budget": "250000"},
            "campaign": {"effective_status": "PAUSED", "daily_budget": "900000"}
        })
        self.assertEqual(s2, "paused")
        self.assertEqual(bt2, "Hàng ngày")
        self.assertEqual(bv2, 250000)

    def test_synthesizes_deleted_ad_with_spend_and_falls_back_to_adsets_when_no_ads(self):
        # Case A: Insight returns an ad_id not listed in /ads
        def fake_urlopen_archived(req, timeout=7, context=None):
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if "/ads?" in url:
                return _FakeUrlResponse({"data": []})
            if "/insights?" in url and "time_increment=1" in url:
                return _FakeUrlResponse({"data": []})
            if "/insights?" in url and "2026-12-07" in url:
                return _FakeUrlResponse({
                    "data": [{
                        "ad_id": "ad_deleted_99",
                        "ad_name": "Bài đã xóa",
                        "adset_id": "as_old",
                        "adset_name": "Nhóm cũ",
                        "campaign_id": "camp_old",
                        "campaign_name": "Chiến dịch cũ",
                        "spend": "250000",
                        "impressions": "1500",
                        "reach": "1200",
                        "actions": [{"action_type": "post_engagement", "value": "30"}]
                    }]
                })
            if "/insights?" in url:
                return _FakeUrlResponse({"data": []})
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("urllib.request.urlopen", side_effect=fake_urlopen_archived):
            res = server.fetch_live_meta_ads_data(
                "p1", "act_123", "", "EAAG" + "A" * 50,
                "2026-12-07", "2026-12-13", "2026-11-30", "2026-12-06"
            )
        self.assertTrue(res["ok"])
        self.assertEqual(len(res["campaigns"]), 1)
        self.assertEqual(res["campaigns"][0]["adId"], "ad_deleted_99")
        self.assertEqual(res["campaigns"][0]["spend"], 250000)

        # Case B: Account has 0 ads and 0 insights, falls back to /adsets
        def fake_urlopen_adsets_only(req, timeout=7, context=None):
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if "/ads?" in url:
                return _FakeUrlResponse({"data": []})
            if "/insights?" in url:
                return _FakeUrlResponse({"data": []})
            if "/adsets?" in url:
                return _FakeUrlResponse({
                    "data": [{
                        "id": "as_only_1",
                        "name": "Nhóm Mới Tạo",
                        "effective_status": "ACTIVE",
                        "daily_budget": "150000",
                        "campaign_id": "camp_new",
                        "campaign": {"id": "camp_new", "name": "Camp Mới", "effective_status": "ACTIVE"}
                    }]
                })
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("urllib.request.urlopen", side_effect=fake_urlopen_adsets_only):
            res2 = server.fetch_live_meta_ads_data(
                "p1", "act_123", "", "EAAG" + "A" * 50,
                "2026-12-07", "2026-12-13", "2026-11-30", "2026-12-06"
            )
        self.assertTrue(res2["ok"])
        self.assertEqual(len(res2["campaigns"]), 1)
        self.assertEqual(res2["campaigns"][0]["adsetId"], "as_only_1")
        self.assertEqual(res2["campaigns"][0]["adsetName"], "Nhóm Mới Tạo")

    def test_lai_xe_3_adsets_billing_issue_pagination_and_message_priority(self):
        """
        Regression test for LÁI XE CÁT TƯỜNG MINH (14/12/2026):
        - Account has truncated /ads pages (paging.next present on unfiltered /ads).
        - 1 Campaign contains 3 running Ad Sets with PENDING_BILLING_INFO / WITH_ISSUES ('Lỗi thanh toán')
          spending 345,088 + 330,755 + 412,507 = 1,088,350đ and 4 + 2 + 12 = 18 messaging_conversation_started_7d
          (while total_messaging_connection is 20).
        - Must return all 3 Ad Sets as active ('Lỗi thanh toán'), preserve their 325,581đ daily_budget,
          and report 18 messages (not 20).
        """
        camp_obj = {
            "id": "camp_bo_doi",
            "name": "Page Cát Tường Minh_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!",
            "objective": "OUTCOME_ENGAGEMENT",
            "effective_status": "ACTIVE"
        }
        three_running_ads = [
            {
                "id": "ad_w1",
                "name": "Bài 1",
                "effective_status": "PENDING_BILLING_INFO",
                "configured_status": "ACTIVE",
                "adset_id": "as_w1",
                "campaign_id": "camp_bo_doi",
                "adset": {
                    "id": "as_w1",
                    "name": "W_GẦN CUỐI NĂM RỒI, BẠN ĐÃ NGHĨ ĐẾN VIỆC NÂNG CẤP BẰNG",
                    "effective_status": "PENDING_BILLING_INFO",
                    "daily_budget": "325581"
                },
                "campaign": camp_obj
            },
            {
                "id": "ad_w2",
                "name": "Bài 2",
                "effective_status": "WITH_ISSUES",
                "configured_status": "ACTIVE",
                "adset_id": "as_w2",
                "campaign_id": "camp_bo_doi",
                "adset": {
                    "id": "as_w2",
                    "name": "W_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!",
                    "effective_status": "WITH_ISSUES",
                    "daily_budget": "325581"
                },
                "campaign": camp_obj
            },
            {
                "id": "ad_w3",
                "name": "Bài 3",
                "effective_status": "PENDING_BILLING_INFO",
                "configured_status": "ACTIVE",
                "adset_id": "as_w3",
                "campaign_id": "camp_bo_doi",
                "adset": {
                    "id": "as_w3",
                    "name": "MÀU ÁO LÍNH - HÀNH TRANG LẬP NGHIỆP 2027",
                    "effective_status": "PENDING_BILLING_INFO",
                    "daily_budget": "325581"
                },
                "campaign": camp_obj
            }
        ]

        def fake_urlopen_laixe(req, timeout=7, context=None):
            url = urllib.parse.unquote(req.full_url if hasattr(req, "full_url") else str(req))
            if "/ads?" in url and "filtering=" in url:
                return _FakeUrlResponse({"data": three_running_ads})
            if "/ads?" in url:
                # Simulate large account where initial unfiltered pages only contain old paused ads + paging.next
                return _FakeUrlResponse({
                    "data": [{
                        "id": "ad_old_paused",
                        "name": "Bài cũ 2024",
                        "effective_status": "PAUSED",
                        "adset_id": "as_old",
                        "campaign_id": "camp_bo_doi",
                        "adset": {"id": "as_old", "name": "W_Nhà giáo VN", "effective_status": "PAUSED", "daily_budget": "125581"},
                        "campaign": camp_obj
                    }],
                    "paging": {"next": "https://graph.facebook.com/v21.0/act_408/ads?after=cursor_more"}
                })
            if "/adsets?" in url:
                return _FakeUrlResponse({"data": []})
            if "/insights?" in url and "time_increment=1" in url:
                return _FakeUrlResponse({"data": []})
            if "/insights?" in url and "2026-12-14" in url:
                return _FakeUrlResponse({
                    "data": [
                        {
                            "ad_id": "ad_w1", "ad_name": "Bài 1",
                            "adset_id": "as_w1", "adset_name": "W_GẦN CUỐI NĂM RỒI, BẠN ĐÃ NGHĨ ĐẾN VIỆC NÂNG CẤP BẰNG",
                            "campaign_id": "camp_bo_doi", "campaign_name": camp_obj["name"],
                            "spend": "345088", "impressions": "5205", "reach": "3712",
                            "actions": [
                                {"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "4"},
                                {"action_type": "onsite_conversion.total_messaging_connection", "value": "5"}
                            ]
                        },
                        {
                            "ad_id": "ad_w2", "ad_name": "Bài 2",
                            "adset_id": "as_w2", "adset_name": "W_BỘ ĐỘI XUẤT NGŨ: SỬ DỤNG THẺ NGHỀ NGAY KẺO PHÍ!",
                            "campaign_id": "camp_bo_doi", "campaign_name": camp_obj["name"],
                            "spend": "330755", "impressions": "13108", "reach": "9919",
                            "actions": [
                                {"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "2"},
                                {"action_type": "onsite_conversion.total_messaging_connection", "value": "3"}
                            ]
                        },
                        {
                            "ad_id": "ad_w3", "ad_name": "Bài 3",
                            "adset_id": "as_w3", "adset_name": "MÀU ÁO LÍNH - HÀNH TRANG LẬP NGHIỆP 2027",
                            "campaign_id": "camp_bo_doi", "campaign_name": camp_obj["name"],
                            "spend": "412507", "impressions": "12898", "reach": "8759",
                            "actions": [
                                {"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "12"},
                                {"action_type": "onsite_conversion.total_messaging_connection", "value": "12"}
                            ]
                        }
                    ]
                })
            if "/insights?" in url:
                return _FakeUrlResponse({"data": []})
            raise AssertionError(f"Unexpected URL: {url}")

        import urllib.parse
        with patch("urllib.request.urlopen", side_effect=fake_urlopen_laixe):
            res = server.fetch_live_meta_ads_data(
                "p_laixe", "act_408", "", "EAAG" + "B" * 50,
                "2026-12-14", "2026-12-14", "2026-12-13", "2026-12-13"
            )

        self.assertTrue(res["ok"])
        by_adset = {r["adsetId"]: r for r in res["campaigns"]}
        self.assertTrue({"as_w1", "as_w2", "as_w3"}.issubset(by_adset.keys()))
        for as_id in ("as_w1", "as_w2", "as_w3"):
            self.assertEqual(by_adset[as_id]["status"], "active")
            self.assertIn("Lỗi thanh toán", by_adset[as_id]["delivery"])
            self.assertEqual(by_adset[as_id]["budget"], 325581)
        total_spend = sum(by_adset[k]["spend"] for k in ("as_w1", "as_w2", "as_w3"))
        total_msgs = sum(by_adset[k]["messages"] for k in ("as_w1", "as_w2", "as_w3"))
        self.assertEqual(total_spend, 1088350)
        self.assertEqual(total_msgs, 18)


class DemoSeedAndZipExportTests(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.orig_db_path = database.DB_PATH
        self.orig_json_path = database.LEGACY_JSON_PATH
        database.DB_PATH = os.path.join(self.tmp_dir.name, "seed_test.db")
        database.LEGACY_JSON_PATH = os.path.join(self.tmp_dir.name, "legacy.json")

    def tearDown(self):
        database.DB_PATH = self.orig_db_path
        database.LEGACY_JSON_PATH = self.orig_json_path
        self.tmp_dir.cleanup()

    def test_seed_builds_valid_3tier_state_and_zip_archive(self):
        import zipfile
        import seed_test_data

        database.init_db()
        state = seed_test_data.build_demo_state()
        database.sync_full_state_to_db(state)
        loaded = database.load_full_state_from_db()
        proj = next(p for p in loaded["projects"] if p["name"] == "IZHOME")
        self.assertGreater(len(proj["adGroups"]), 4)
        for g in proj["adGroups"]:
            self.assertTrue(g["adId"])
            self.assertTrue(g["adsetName"])
            self.assertTrue(g["campaignName"])
        self.assertEqual(len({g["campaignName"] for g in proj["adGroups"]}), 2)
        self.assertGreaterEqual(len(proj["dailyMetrics"]), 7)
        self.assertTrue(loaded["batchReports"])

        zip_bytes = seed_test_data.export_demo_zip_bytes(state, row_level="adset")
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes))
        names = zf.namelist()
        self.assertIn("00_TONG_HOP_BAO_CAO_HANG_LOAT.csv", names)
        csv_text = zf.read("00_TONG_HOP_BAO_CAO_HANG_LOAT.csv").decode("utf-8-sig")
        self.assertIn("IZHOME", csv_text)
        self.assertIn(",1085000,", csv_text)  # (70k + 45k + 40k) * 7 days = 1,085,000 (excludes unchecked ad13 & ad21)
        self.assertIn(",42,", csv_text)       # (3 + 2 + 1) * 7 days = 42 messages

        izhome_files = [n for n in names if n.startswith("01_BAO_CAO_IZHOME")]
        self.assertEqual(len(izhome_files), 1)
        iz_bytes = zf.read(izhome_files[0])
        if izhome_files[0].endswith(".pdf"):
            self.assertTrue(iz_bytes.startswith(b"%PDF"))
            self.assertGreater(len(iz_bytes), 5000)
        else:
            html = iz_bytes.decode("utf-8")
            self.assertIn("Nhóm 01 - Tệp Nhà Phố HCM", html)
            self.assertNotIn("Bài Test Cũ (Không đưa vào báo cáo)", html)


class BackendModularRoutingAndSecurityTests(unittest.TestCase):
    def test_spa_clean_urls_resolve_to_index_html_while_sensitive_files_and_unknown_api_are_blocked(self):
        from backend.app import resolve_http_get_target
        from backend.routes.api import handle_api_get

        for route in ("/", "/dashboard", "/projects/proj_laixe", "/accounts", "/reports?projectId=p1", "/batch", "/history"):
            status, ctype, target = resolve_http_get_target(WORKTREE_ROOT, route)
            self.assertEqual(status, 200, route)
            self.assertIn("text/html", ctype)
            self.assertIsNotNone(target)
            self.assertTrue(target.endswith("index.html"))

        for blocked in ("/ads_monitor.db", "/ads_monitor.db-wal", "/server.py", "/database.py", "/.env", "/../server.py"):
            status, _, target = resolve_http_get_target(WORKTREE_ROOT, blocked)
            self.assertIn(status, (403, 404), blocked)
            self.assertIsNone(target)

        api_missing = handle_api_get("/api/does-not-exist")
        self.assertIsNotNone(api_missing)
        self.assertEqual(api_missing[0], 404)
        self.assertIn("application/json", api_missing[1].get("Content-Type", ""))

    def test_api_query_window_returns_filtered_project_daily_slice_with_mutated_database_db_path(self):
        from backend.routes.api import handle_api_post
        tmp = tempfile.TemporaryDirectory()
        orig = database.DB_PATH
        try:
            database.DB_PATH = os.path.join(tmp.name, "window_api.db")
            database.init_db()
            database.sync_full_state_to_db({
                "accounts": [{"id": "act_1", "name": "TK 1"}],
                "projects": [{
                    "id": "p1", "name": "P1", "reportTitle": "BC P1", "accountId": "act_1",
                    "adGroups": [{"id": "ad_1", "adId": "ad_1", "adName": "Ad 1", "adsetId": "as_1", "adsetName": "Set 1", "campaignId": "c1", "campaignName": "Camp 1", "name": "Ad 1", "spend": 300000, "messages": 6}],
                    "dailyMetrics": [
                        {"isoDate": "2026-12-10", "date": "10/12", "adId": "ad_1", "adName": "Ad 1", "adsetId": "as_1", "adsetName": "Set 1", "campaignId": "c1", "campaignName": "Camp 1", "spend": 100000, "messages": 2},
                        {"isoDate": "2026-12-14", "date": "14/12", "adId": "ad_1", "adName": "Ad 1", "adsetId": "as_1", "adsetName": "Set 1", "campaignId": "c1", "campaignName": "Camp 1", "spend": 200000, "messages": 4},
                    ],
                }],
            })
            status, _, payload_bytes = handle_api_post("/api/query-window", {
                "projectId": "p1", "startDate": "2026-12-14", "endDate": "2026-12-14"
            })
            self.assertEqual(status, 200)
            payload = json.loads(payload_bytes.decode("utf-8"))
            self.assertTrue(payload["ok"])
            self.assertEqual(len(payload["dailyMetrics"]), 1)
            self.assertEqual(payload["dailyMetrics"][0]["spend"], 200000)
        finally:
            database.DB_PATH = orig
            tmp.cleanup()

    def test_load_bundled_print_css_rewrites_font_uris_and_falls_back_cleanly(self):
        from backend.services.pdf_zip import build_standalone_report_html, load_bundled_print_css

        with tempfile.TemporaryDirectory() as tmp_root:
            tokens_dir = os.path.join(tmp_root, "frontend", "styles")
            fonts_dir = os.path.join(tmp_root, "frontend", "assets", "fonts")
            report_dir = os.path.join(tmp_root, "frontend", "shared", "report-a4")
            os.makedirs(tokens_dir, exist_ok=True)
            os.makedirs(fonts_dir, exist_ok=True)
            os.makedirs(report_dir, exist_ok=True)

            with open(os.path.join(tokens_dir, "tokens.css"), "w", encoding="utf-8") as fh:
                fh.write(
                    '@font-face { font-family: "Be Vietnam Pro"; '
                    'src: url("../assets/fonts/BeVietnamPro-Regular.woff2") format("woff2"); }\n'
                )

            with open(os.path.join(tmp_root, "styles.css"), "w", encoding="utf-8") as fh:
                fh.write(".legacy-fallback { color: #1a9e52; }\n")

            # Fallback to styles.css when report-a4.css does not exist yet
            fallback_css = load_bundled_print_css(tmp_root)
            self.assertIn("Be Vietnam Pro", fallback_css)
            self.assertIn("file:///", fallback_css)
            self.assertNotIn("../assets/fonts/", fallback_css)
            self.assertIn(".legacy-fallback", fallback_css)

            # Prefer report-a4.css when present
            with open(os.path.join(report_dir, "report-a4.css"), "w", encoding="utf-8") as fh:
                fh.write(".pdf-charts-section { break-inside: avoid; }\n")

            modular_css = load_bundled_print_css(tmp_root)
            self.assertIn("Be Vietnam Pro", modular_css)
            self.assertIn("file:///", modular_css)
            self.assertNotIn("../assets/fonts/", modular_css)
            self.assertIn(".pdf-charts-section", modular_css)
            self.assertNotIn(".legacy-fallback", modular_css)

            doc = build_standalone_report_html("<p>Hello</p>", modular_css, "Test Report")
            self.assertIn("Be Vietnam Pro", doc)
            self.assertIn("size: A4 portrait", doc)

    def test_api_export_pdf_returns_pdf_or_clean_fallback_print_flag(self):
        import json
        from unittest import mock
        from backend.routes import api

        status_400, _, raw_400 = api.handle_api_post("/api/export-pdf", {"projectName": "Test"})
        self.assertEqual(status_400, 400)
        self.assertFalse(json.loads(raw_400.decode("utf-8"))["ok"])

        with mock.patch("backend.services.pdf_zip.build_single_pdf_bytes", return_value=("BAO_CAO_TEST.pdf", b"%PDF-1.4\n%fake")):
            status_ok, hdrs_ok, raw_ok = api.handle_api_post(
                "/api/export-pdf",
                {
                    "projectName": "Test",
                    "reportTitle": "Báo cáo Test",
                    "sheetHtml": "<div class='pdf-theme-modern'>Test</div>",
                },
            )
            self.assertEqual(status_ok, 200)
            self.assertEqual(hdrs_ok["Content-Type"], "application/pdf")
            self.assertEqual(hdrs_ok["X-Export-Filename"], "BAO_CAO_TEST.pdf")
            self.assertTrue(raw_ok.startswith(b"%PDF-1.4"))

        with mock.patch("backend.services.pdf_zip.build_single_pdf_bytes", return_value=(None, None)):
            status_fb, _, raw_fb = api.handle_api_post(
                "/api/export-pdf",
                {
                    "projectName": "Test",
                    "sheetHtml": "<div>Test</div>",
                },
            )
            self.assertEqual(status_fb, 422)
            payload_fb = json.loads(raw_fb.decode("utf-8"))
            self.assertTrue(payload_fb["fallbackPrint"])


if __name__ == "__main__":
    unittest.main()
