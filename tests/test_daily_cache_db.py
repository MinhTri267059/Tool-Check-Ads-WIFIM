import os
import sqlite3
import sys
import tempfile
import unittest

WORKTREE_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if WORKTREE_ROOT not in sys.path:
    sys.path.insert(0, WORKTREE_ROOT)

import database
from backend.repositories import db


class DailyCacheDbTests(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.orig_db_path = database.DB_PATH
        self.orig_json_path = database.LEGACY_JSON_PATH
        database.DB_PATH = os.path.join(self.tmp_dir.name, "test_daily_cache.db")
        database.LEGACY_JSON_PATH = os.path.join(self.tmp_dir.name, "legacy.json")

    def tearDown(self):
        database.DB_PATH = self.orig_db_path
        database.LEGACY_JSON_PATH = self.orig_json_path
        self.tmp_dir.cleanup()

    def _seed_account_and_project(self, account_id: str = "act_1", project_id: str = "p1"):
        with db.get_connection() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO ads_accounts (account_id, name, created_at) VALUES (?, ?, '2026-01-01')",
                (account_id, f"Account {account_id}"),
            )
            conn.execute(
                """
                INSERT OR IGNORE INTO projects (project_id, name, report_title, account_id, created_at)
                VALUES (?, ?, ?, ?, '2026-01-01')
                """,
                (project_id, f"Project {project_id}", f"Report {project_id}", account_id),
            )

    def test_init_db_creates_cache_table_backfills_stats_and_resets(self):
        # Pre-create legacy DB with campaign_daily_insights rows before account_daily_cache exists
        conn = sqlite3.connect(database.DB_PATH)
        conn.executescript(
            """
            CREATE TABLE ads_accounts (account_id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
            CREATE TABLE projects (
                project_id TEXT PRIMARY KEY, name TEXT NOT NULL, report_title TEXT NOT NULL,
                account_id TEXT NOT NULL, created_at TEXT NOT NULL
            );
            CREATE TABLE campaign_daily_insights (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id TEXT NOT NULL, account_id TEXT NOT NULL,
                campaign_id TEXT DEFAULT '', campaign_name TEXT NOT NULL,
                adset_id TEXT DEFAULT '', adgroup_name TEXT NOT NULL,
                ad_id TEXT DEFAULT '', ad_name TEXT DEFAULT '',
                iso_date TEXT NOT NULL, vn_date TEXT NOT NULL,
                messages INTEGER DEFAULT 0, orders INTEGER DEFAULT 0, gmv INTEGER DEFAULT 0,
                engagement INTEGER DEFAULT 0, impressions INTEGER DEFAULT 0, reach INTEGER DEFAULT 0,
                spend INTEGER DEFAULT 0, clicks INTEGER DEFAULT 0, cpc INTEGER DEFAULT 0,
                cpm INTEGER DEFAULT 0, ctr REAL DEFAULT 0
            );
            INSERT INTO ads_accounts VALUES ('act_1', 'TK 1', '2026-12-01');
            INSERT INTO projects VALUES ('p1', 'Proj 1', 'Rep 1', 'act_1', '2026-12-01');
            INSERT INTO campaign_daily_insights (project_id, account_id, campaign_name, adgroup_name, iso_date, vn_date, spend)
                VALUES ('p1', 'act_1', 'Camp A', 'Set A', '2026-12-10', '10/12', 100000),
                       ('p1', 'act_1', 'Camp A', 'Set A', '2026-12-11', '11/12', 150000),
                       ('p1', '', 'Camp Empty', 'Set Empty', '2026-12-12', '12/12', 50000);
            """
        )
        conn.close()

        db.init_db()

        stats = db.get_db_stats()
        self.assertIn("account_daily_cache", stats["tables"])
        self.assertEqual(stats["tables"]["account_daily_cache"], 2)

        with db.get_connection() as conn:
            cached = [
                r["iso_date"]
                for r in conn.execute(
                    "SELECT iso_date FROM account_daily_cache WHERE account_id = 'act_1' ORDER BY iso_date"
                ).fetchall()
            ]
        self.assertEqual(cached, ["2026-12-10", "2026-12-11"])

        db.reset_all_db()
        stats_after = db.get_db_stats()
        self.assertEqual(stats_after["tables"]["account_daily_cache"], 0)

    def test_future_date_clamping_chunk_splitting_and_72h_attribution_refresh(self):
        db.init_db()
        self._seed_account_and_project("act_1", "p1")

        # 2026-01-01 .. 2026-12-26 with today_iso="2026-12-25" -> clamped to 2026-12-25 (359 days)
        cov = db.compute_account_cache_coverage(
            "act_1",
            "2026-01-01",
            "2026-12-26",
            today_iso="2026-12-25",
        )
        self.assertEqual(cov["effectiveEnd"], "2026-12-25")
        self.assertEqual(cov["totalDays"], 359)
        self.assertEqual(cov["cachedDays"], 0)
        self.assertEqual(cov["missingDays"], 359)
        self.assertFalse(cov["isComplete"])
        # 359 days = 11 * 30 + 29 = 12 chunks, each <= 30 days
        self.assertEqual(len(cov["missingChunks"]), 12)
        self.assertTrue(all(c["days"] <= 30 for c in cov["missingChunks"]))
        self.assertEqual(cov["missingChunks"][-1]["endDate"], "2026-12-25")
        self.assertEqual(cov["missingChunks"][-1]["days"], 29)
        self.assertEqual(len(cov["syncChunks"]), 12)

        # Save all chunks (including attempting to pass chunk_end="2026-12-26" -> must clamp to today_iso)
        for ch in cov["syncChunks"]:
            res = db.save_synced_chunk_to_db(
                "p1",
                "act_1",
                ch["startDate"],
                "2026-12-26" if ch["endDate"] == "2026-12-25" else ch["endDate"],
                campaigns_meta=[],
                daily_rows=[],
                today_iso="2026-12-25",
            )
            self.assertEqual(res["savedDays"], ch["days"])

        # Verify 2026-12-26 is NEVER cached
        with db.get_connection() as conn:
            future_row = conn.execute(
                "SELECT 1 FROM account_daily_cache WHERE account_id = 'act_1' AND iso_date = '2026-12-26'"
            ).fetchone()
        self.assertIsNone(future_row)

        # Now all 359 days are cached, but include_recent_refresh=True should schedule 72h (3 days: Dec 23..25)
        cov_recent = db.compute_account_cache_coverage(
            "act_1",
            "2026-01-01",
            "2026-12-26",
            today_iso="2026-12-25",
            include_recent_refresh=True,
            attribution_days=3,
        )
        self.assertTrue(cov_recent["isComplete"])
        self.assertEqual(cov_recent["missingChunks"], [])
        self.assertEqual(
            cov_recent["syncChunks"],
            [{"startDate": "2026-12-23", "endDate": "2026-12-25", "days": 3, "reason": "recent_refresh"}],
        )

        # force_refresh=True splits all 359 days with reason="force"
        cov_force = db.compute_account_cache_coverage(
            "act_1",
            "2026-01-01",
            "2026-12-26",
            today_iso="2026-12-25",
            force_refresh=True,
        )
        self.assertEqual(len(cov_force["syncChunks"]), 12)
        self.assertTrue(all(c["reason"] == "force" for c in cov_force["syncChunks"]))

    def test_zero_spend_paused_month_is_cached(self):
        db.init_db()
        self._seed_account_and_project("act_1", "p1")

        # Sync a 30-day paused month with 0 rows
        save_res = db.save_synced_chunk_to_db(
            "p1",
            "act_1",
            "2026-02-01",
            "2026-02-28",
            campaigns_meta=[],
            daily_rows=[],
            today_iso="2026-12-25",
        )
        self.assertEqual(save_res["savedDays"], 28)
        self.assertEqual(save_res["dailyRowCount"], 0)

        cov = db.compute_account_cache_coverage(
            "act_1",
            "2026-02-01",
            "2026-02-28",
            today_iso="2026-12-25",
            include_recent_refresh=True,
        )
        self.assertTrue(cov["isComplete"])
        self.assertEqual(cov["cachedDays"], 28)
        self.assertEqual(cov["syncChunks"], [])

    def test_resync_deletes_ghost_rows_in_chunk_and_preserves_include_in_report_and_outside_dates(self):
        db.init_db()
        self._seed_account_and_project("act_1", "p1")

        # Seed initial campaign metadata with include_in_report = 0 and existing spend
        with db.get_connection() as conn:
            conn.execute(
                """
                INSERT INTO campaigns (
                    row_id, project_id, account_id, campaign_id, campaign_name,
                    adset_id, adgroup_name, ad_id, ad_name,
                    spend, messages, include_in_report, updated_at
                ) VALUES ('row_ad1', 'p1', 'act_1', 'c1', 'Camp 1', 'as1', 'Set 1', 'ad1', 'Ad 1', 999, 9, 0, '2026-12-01')
                """
            )

        # Initial sync for Dec 01..05 with a ghost ad on Dec 03 and a kept row on Dec 01 (outside re-sync chunk)
        db.save_synced_chunk_to_db(
            "p1",
            "act_1",
            "2026-12-01",
            "2026-12-05",
            campaigns_meta=[{
                "id": "row_ad1",
                "campaignId": "c1",
                "campaignName": "Camp 1",
                "adsetId": "as1",
                "adsetName": "Set 1",
                "adId": "ad1",
                "adName": "Ad 1 Updated",
                "status": "active",
                "delivery": "Đang hoạt động",
            }],
            daily_rows=[
                {
                    "isoDate": "2026-12-01", "date": "01/12",
                    "campaignId": "c1", "campaignName": "Camp 1",
                    "adsetId": "as1", "adsetName": "Set 1",
                    "adId": "ad1", "adName": "Ad 1",
                    "spend": 100000, "messages": 2, "clicks": 10, "impressions": 1000,
                },
                {
                    "isoDate": "2026-12-03", "date": "03/12",
                    "campaignId": "c1", "campaignName": "Camp 1",
                    "adsetId": "as1", "adsetName": "Set 1",
                    "adId": "ad_ghost", "adName": "Ghost Ad",
                    "spend": 50000, "messages": 1, "clicks": 5, "impressions": 500,
                },
            ],
            today_iso="2026-12-25",
        )

        # Verify include_in_report=0 and period spend=999 were preserved
        with db.get_connection() as conn:
            c_row = conn.execute("SELECT ad_name, include_in_report, spend FROM campaigns WHERE row_id = 'row_ad1'").fetchone()
        self.assertEqual(c_row["ad_name"], "Ad 1 Updated")
        self.assertEqual(c_row["include_in_report"], 0)
        self.assertEqual(c_row["spend"], 999)

        # Re-sync only [2026-12-03, 2026-12-05] without ad_ghost -> ad_ghost must be deleted, Dec 01 must remain
        db.save_synced_chunk_to_db(
            "p1",
            "act_1",
            "2026-12-03",
            "2026-12-05",
            campaigns_meta=[],
            daily_rows=[
                {
                    "isoDate": "2026-12-03", "date": "03/12",
                    "campaignId": "c1", "campaignName": "Camp 1",
                    "adsetId": "as1", "adsetName": "Set 1",
                    "adId": "ad1", "adName": "Ad 1 Updated",
                    "spend": 200000, "messages": 4, "clicks": 20, "impressions": 2000,
                },
            ],
            today_iso="2026-12-25",
        )

        with db.get_connection() as conn:
            rows = conn.execute(
                "SELECT iso_date, ad_id, spend FROM campaign_daily_insights WHERE project_id = 'p1' ORDER BY iso_date, ad_id"
            ).fetchall()
        self.assertEqual([(r["iso_date"], r["ad_id"], r["spend"]) for r in rows], [
            ("2026-12-01", "ad1", 100000),
            ("2026-12-03", "ad1", 200000),
        ])

    def test_query_projects_cache_window_compact_vs_detailed_historical_synthesis_and_shared_account(self):
        db.init_db()
        self._seed_account_and_project("act_shared", "p1")
        self._seed_account_and_project("act_shared", "p2")

        # Save metadata for p1 only (ad_active), plus daily rows for ad_active and historical ad_hist
        # Note: save_synced_chunk_to_db with project_id="p1" & account_id="act_shared" updates all projects on act_shared;
        # to test shared-account fallback when p2 has 0 rows in campaign_daily_insights, insert p1 rows directly or delete p2's daily rows.
        db.save_synced_chunk_to_db(
            "p1",
            "act_shared",
            "2026-11-01",
            "2026-12-20",
            campaigns_meta=[{
                "id": "r_active",
                "campaignId": "c1",
                "campaignName": "Camp Main",
                "adsetId": "as1",
                "adsetName": "Set 1",
                "adId": "ad_active",
                "adName": "Active Ad",
                "status": "active",
                "delivery": "Đang hoạt động",
            }],
            daily_rows=[
                # Compare window (2026-11-01..2026-11-10)
                {
                    "isoDate": "2026-11-05", "date": "05/11",
                    "campaignId": "c1", "campaignName": "Camp Main",
                    "adsetId": "as1", "adsetName": "Set 1",
                    "adId": "ad_active", "adName": "Active Ad",
                    "spend": 100000, "messages": 2, "clicks": 10, "impressions": 1000,
                },
                # Current window (2026-12-01..2026-12-10) - active ad + historical deleted ad
                {
                    "isoDate": "2026-12-02", "date": "02/12",
                    "campaignId": "c1", "campaignName": "Camp Main",
                    "adsetId": "as1", "adsetName": "Set 1",
                    "adId": "ad_active", "adName": "Active Ad",
                    "spend": 300000, "messages": 6, "clicks": 30, "impressions": 3000,
                },
                {
                    "isoDate": "2026-12-02", "date": "02/12",
                    "campaignId": "c1", "campaignName": "Camp Main",
                    "adsetId": "as2", "adsetName": "Set Old",
                    "adId": "ad_hist", "adName": "Deleted Old Ad",
                    "spend": 200000, "messages": 4, "clicks": 20, "impressions": 2000,
                },
            ],
            today_iso="2026-12-25",
        )

        # Clear p2's daily rows so p2 triggers account_id fallback (and add a 3rd project p3 on act_shared with duplicate facts to verify MAX deduplication!)
        self._seed_account_and_project("act_shared", "p3")
        with db.get_connection() as conn:
            conn.execute("DELETE FROM campaign_daily_insights WHERE project_id = 'p2'")
            conn.execute(
                """
                INSERT INTO campaign_daily_insights (
                    project_id, account_id, campaign_id, campaign_name,
                    adset_id, adgroup_name, ad_id, ad_name,
                    iso_date, vn_date, messages, impressions, spend, clicks
                ) VALUES ('p3', 'act_shared', 'c1', 'Camp Main', 'as1', 'Set 1', 'ad_active', 'Active Ad', '2026-12-02', '02/12', 6, 3000, 300000, 30)
                """
            )

        # 1) <= 45 days -> per-Ad dailyMetrics (with clicks & ctr) + historical ad synthesis + no double counting on p2
        res_short = db.query_projects_cache_window(
            ["p1", "p2"],
            "2026-12-01",
            "2026-12-10",
            cmp_start="2026-11-01",
            cmp_end="2026-11-10",
            today_iso="2026-12-25",
        )
        self.assertEqual(res_short["compareStartDate"], "2026-11-01")
        self.assertEqual(res_short["compareEndDate"], "2026-11-10")

        p1_data = res_short["projects"]["p1"]
        self.assertEqual(len(p1_data["adGroups"]), 2)
        hist_ad = next(a for a in p1_data["adGroups"] if a["adId"] == "ad_hist")
        self.assertEqual(hist_ad["status"], "paused")
        self.assertEqual(hist_ad["delivery"], "Đang tắt / Lưu trữ")
        self.assertTrue(hist_ad["includeInReport"])
        self.assertEqual(hist_ad["spend"], 200000)

        self.assertEqual(len(p1_data["dailyMetrics"]), 2)
        self.assertIn("adId", p1_data["dailyMetrics"][0])
        self.assertIn("clicks", p1_data["dailyMetrics"][0])
        self.assertIn("ctr", p1_data["dailyMetrics"][0])
        self.assertTrue(p1_data["coverage"]["isComplete"])
        self.assertTrue(p1_data["compareCoverage"]["isComplete"])

        # p2 fell back to act_shared without double-counting p1 + p3
        p2_data = res_short["projects"]["p2"]
        p2_active = next(a for a in p2_data["adGroups"] if a["adId"] == "ad_active")
        self.assertEqual(p2_active["spend"], 300000)
        self.assertEqual(p2_active["prevSpend"], 100000)
        self.assertEqual(len(p2_data["dailyMetrics"]), 2)

        # 2) > 45 days -> compact date-summed dailyMetrics (1 dict per active iso_date)
        res_long = db.query_projects_cache_window(
            ["p1", "p2"],
            "2026-10-15",
            "2026-12-10",
            today_iso="2026-12-25",
        )
        p1_long_daily = res_long["projects"]["p1"]["dailyMetrics"]
        self.assertEqual(len(p1_long_daily), 2)  # 2026-11-05 and 2026-12-02
        dec2 = next(d for d in p1_long_daily if d["isoDate"] == "2026-12-02")
        self.assertNotIn("adId", dec2)
        self.assertEqual(dec2["spend"], 500000)
        self.assertEqual(dec2["messages"], 10)
        self.assertEqual(dec2["clicks"], 50)
        self.assertEqual(dec2["cpc"], 10000)

        # p2 compact fallback also deduplicates without double counting
        p2_long_daily = res_long["projects"]["p2"]["dailyMetrics"]
        p2_dec2 = next(d for d in p2_long_daily if d["isoDate"] == "2026-12-02")
        self.assertEqual(p2_dec2["spend"], 500000)

    def test_api_cache_window_and_sync_chunk_end_to_end_contract(self):
        import json
        from unittest import mock
        from backend.routes import api

        db.init_db()
        self._seed_account_and_project("act_e2e", "proj_e2e")

        # 1) Failed Meta chunk MUST NOT poison account_daily_cache
        with mock.patch("backend.services.meta_ads.fetch_meta_chunk_data") as m_fetch:
            m_fetch.return_value = {
                "ok": False,
                "error": "Meta Graph API lỗi HTTP 500: Please reduce the amount of data",
                "rateLimited": False,
                "refreshedToken": "",
                "campaignsMeta": [],
                "dailyMetrics": [],
            }
            st, _, raw = api.handle_api_post(
                "/api/sync-chunk",
                {
                    "projectId": "proj_e2e",
                    "accountId": "act_e2e",
                    "accessToken": "EAAG_TEST",
                    "chunkStart": "2026-01-01",
                    "chunkEnd": "2026-01-30",
                    "includeMetadata": True,
                    "todayIso": "2026-12-25",
                },
            )
            self.assertEqual(st, 200)
            res_fail = json.loads(raw.decode("utf-8"))
            self.assertFalse(res_fail["ok"])

        cov_after_fail = db.compute_account_cache_coverage(
            "act_e2e", "2026-01-01", "2026-01-30", today_iso="2026-12-25"
        )
        self.assertEqual(cov_after_fail["cachedDays"], 0)

        # 2) Successful Meta chunk persists metadata + daily rows + cache coverage
        with mock.patch("backend.services.meta_ads.fetch_meta_chunk_data") as m_fetch:
            m_fetch.return_value = {
                "ok": True,
                "refreshedToken": "EAAG_REFRESHED",
                "campaignsMeta": [
                    {
                        "id": "ad_jan_1",
                        "campaignId": "c_jan",
                        "campaignName": "Chiến dịch Năm 2026",
                        "adsetId": "as_jan",
                        "adsetName": "Nhóm QC Tháng 1",
                        "adId": "ad_jan_1",
                        "adName": "Bài QC Tết",
                        "status": "active",
                        "delivery": "Đang hoạt động",
                        "budgetType": "Hàng ngày",
                        "budget": 300000,
                    }
                ],
                "dailyMetrics": [
                    {
                        "isoDate": "2026-01-15",
                        "date": "15/01",
                        "campaignId": "c_jan",
                        "campaignName": "Chiến dịch Năm 2026",
                        "adsetId": "as_jan",
                        "adsetName": "Nhóm QC Tháng 1",
                        "adId": "ad_jan_1",
                        "adName": "Bài QC Tết",
                        "spend": 1250000,
                        "messages": 25,
                        "impressions": 15000,
                        "reach": 11000,
                        "clicks": 320,
                        "engagement": 450,
                        "orders": 0,
                        "gmv": 0,
                        "cpc": 3906,
                        "cpm": 83333,
                        "ctr": 2.13,
                    }
                ],
            }
            st, _, raw = api.handle_api_post(
                "/api/sync-chunk",
                {
                    "projectId": "proj_e2e",
                    "accountId": "act_e2e",
                    "accessToken": "EAAG_TEST",
                    "chunkStart": "2026-01-01",
                    "chunkEnd": "2026-01-30",
                    "includeMetadata": True,
                    "todayIso": "2026-12-25",
                },
            )
            self.assertEqual(st, 200)
            res_ok = json.loads(raw.decode("utf-8"))
            self.assertTrue(res_ok["ok"])
            self.assertEqual(res_ok["savedDays"], 30)
            self.assertEqual(res_ok["refreshedToken"], "EAAG_REFRESHED")

        # 3) /api/cache-window returns both projects & projectsById and both campaigns & adGroups
        st_w, _, raw_w = api.handle_api_post(
            "/api/cache-window",
            {
                "projectIds": ["proj_e2e"],
                "startDate": "2026-01-01",
                "endDate": "2026-12-26",
                "todayIso": "2026-12-25",
            },
        )
        self.assertEqual(st_w, 200)
        win_payload = json.loads(raw_w.decode("utf-8"))
        self.assertTrue(win_payload["ok"])
        p_entry = win_payload["projectsById"]["proj_e2e"]
        self.assertEqual(p_entry["coverage"]["totalDays"], 359)
        self.assertEqual(p_entry["coverage"]["cachedDays"], 30)
        self.assertEqual(p_entry["coverage"]["missingDays"], 329)
        self.assertEqual(p_entry["campaigns"][0]["spend"], 1250000)
        self.assertEqual(p_entry["adGroups"][0]["messages"], 25)


if __name__ == "__main__":
    unittest.main()
