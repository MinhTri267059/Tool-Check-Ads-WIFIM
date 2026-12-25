import io
import json
import os
import sys
import unittest
import urllib.error
from unittest.mock import patch

WORKTREE_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if WORKTREE_ROOT not in sys.path:
    sys.path.insert(0, WORKTREE_ROOT)

from backend.services import meta_ads


class _FakeUrlResponse:
    def __init__(self, payload, final_url="https://graph.facebook.com/v21.0/"):
        if isinstance(payload, str):
            self._raw = payload.encode("utf-8")
        else:
            self._raw = json.dumps(payload).encode("utf-8")
        self._final_url = final_url

    def geturl(self):
        return self._final_url

    def read(self):
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


def _make_http_error(url: str, code: int, body_obj: dict | str) -> urllib.error.HTTPError:
    raw = json.dumps(body_obj).encode("utf-8") if isinstance(body_obj, dict) else body_obj.encode("utf-8")
    return urllib.error.HTTPError(url, code, f"HTTP {code}", hdrs=None, fp=io.BytesIO(raw))


class MetaChunkServiceTests(unittest.TestCase):
    def setUp(self):
        meta_ads._COOKIE_TOKEN_CACHE.clear()

    def test_fail_closed_on_insights_http_500_rate_limit_and_page2_error(self):
        token = "EAAG" + "A" * 50

        # 1) HTTP 500 on /insights -> ok: False, rateLimited: False
        def fake_http_500(req, timeout=20, context=None):
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if "/insights?" in url:
                raise _make_http_error(url, 500, {"error": {"message": "Internal server error", "code": 2}})
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("urllib.request.urlopen", side_effect=fake_http_500):
            res_500 = meta_ads.fetch_meta_chunk_data(
                "12345", "", token, "2026-01-01", "2026-01-30", include_metadata=False
            )
        self.assertFalse(res_500["ok"])
        self.assertFalse(res_500["rateLimited"])
        self.assertEqual(res_500["dailyMetrics"], [])
        self.assertIn("500", res_500["error"])

        # 2) Rate limit code 17 -> ok: False, rateLimited: True
        def fake_rate_limit_17(req, timeout=20, context=None):
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if "/insights?" in url:
                raise _make_http_error(
                    url, 403, {"error": {"message": "User request limit reached", "code": 17}}
                )
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("urllib.request.urlopen", side_effect=fake_rate_limit_17):
            res_rl = meta_ads.fetch_meta_chunk_data(
                "act_12345", "", token, "2026-01-01", "2026-01-30", include_metadata=False
            )
        self.assertFalse(res_rl["ok"])
        self.assertTrue(res_rl["rateLimited"])
        self.assertEqual(res_rl["dailyMetrics"], [])
        self.assertIn("17", res_rl["error"])

        # 3) Page 2 pagination failure -> fail-closed (ok: False), never caches half-paginated month
        def fake_page2_fail(req, timeout=20, context=None):
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if "after=page2_cursor" in url:
                raise _make_http_error(url, 500, {"error": {"message": "Page 2 exploded", "code": 1}})
            if "/insights?" in url:
                return _FakeUrlResponse({
                    "data": [{
                        "ad_id": "ad_1", "ad_name": "Ad 1",
                        "adset_id": "as_1", "adset_name": "Adset 1",
                        "campaign_id": "c_1", "campaign_name": "Camp 1",
                        "date_start": "2026-01-05", "spend": "100000",
                        "impressions": "1000", "reach": "800", "clicks": "25",
                        "cpc": "4000", "cpm": "100000", "ctr": "2.5",
                    }],
                    "paging": {"next": "https://graph.facebook.com/v21.0/act_12345/insights?after=page2_cursor"},
                })
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("urllib.request.urlopen", side_effect=fake_page2_fail):
            res_p2 = meta_ads.fetch_meta_chunk_data(
                "act_12345", "", token, "2026-01-01", "2026-01-30", include_metadata=False
            )
        self.assertFalse(res_p2["ok"])
        self.assertFalse(res_p2["rateLimited"])
        self.assertEqual(res_p2["dailyMetrics"], [])

        # Verify graph_get_all_pages_ex strict=False remains backward-compatible while strict=True raises
        with patch("urllib.request.urlopen", side_effect=fake_page2_fail):
            items_non_strict, truncated = meta_ads.graph_get_all_pages_ex(
                "https://graph.facebook.com/v21.0/act_12345/insights?limit=500",
                {},
                strict=False,
            )
            self.assertEqual(len(items_non_strict), 1)
            self.assertTrue(truncated)
            with self.assertRaises(urllib.error.HTTPError):
                meta_ads.graph_get_all_pages_ex(
                    "https://graph.facebook.com/v21.0/act_12345/insights?limit=500",
                    {},
                    strict=True,
                )

    def test_include_metadata_false_skips_ads_and_adsets_and_paginates_4_plus_pages(self):
        token = "EAAG" + "B" * 50
        requested_urls = []

        def fake_4_pages(req, timeout=20, context=None):
            url = req.full_url if hasattr(req, "full_url") else str(req)
            requested_urls.append(url)
            if "/ads?" in url or "/adsets?" in url:
                raise AssertionError(f"Should NOT call /ads or /adsets when include_metadata=False: {url}")

            if "after=p2" in url:
                return _FakeUrlResponse({
                    "data": [{
                        "ad_id": "ad_2", "ad_name": "Bài 2", "adset_id": "as_1", "adset_name": "Nhóm 1",
                        "campaign_id": "c_1", "campaign_name": "Camp 1", "date_start": "2026-02-02",
                        "spend": "200000", "impressions": "2000", "reach": "1500", "clicks": "40",
                        "cpc": "5000", "cpm": "100000", "ctr": "2.0",
                        "actions": [{"action_type": "onsite_conversion.total_messaging_connection", "value": "5"}],
                    }],
                    "paging": {"next": "https://graph.facebook.com/v21.0/act_123/insights?after=p3"},
                })
            if "after=p3" in url:
                return _FakeUrlResponse({
                    "data": [{
                        "ad_id": "ad_3", "ad_name": "Bài 3", "adset_id": "as_1", "adset_name": "Nhóm 1",
                        "campaign_id": "c_1", "campaign_name": "Camp 1", "date_start": "2026-02-03",
                        "spend": "300000", "impressions": "3000", "reach": "2500", "clicks": "60",
                        "cpc": "5000", "cpm": "100000", "ctr": "2.0",
                        "actions": [],
                    }],
                    "paging": {"next": "https://graph.facebook.com/v21.0/act_123/insights?after=p4"},
                })
            if "after=p4" in url:
                return _FakeUrlResponse({
                    "data": [{
                        "ad_id": "ad_4", "ad_name": "Bài 4", "adset_id": "as_2", "adset_name": "Nhóm 2",
                        "campaign_id": "c_1", "campaign_name": "Camp 1", "date_start": "2026-02-04",
                        "spend": "400000", "impressions": "4000", "reach": "3200", "clicks": "88",
                        "cpc": "4545", "cpm": "100000", "ctr": "2.2",
                        "actions": [{"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "9"}],
                    }],
                })
            return _FakeUrlResponse({
                "data": [{
                    "ad_id": "ad_1", "ad_name": "Bài 1", "adset_id": "as_1", "adset_name": "Nhóm 1",
                    "campaign_id": "c_1", "campaign_name": "Camp 1", "date_start": "2026-02-01",
                    "spend": "150000", "impressions": "1500", "reach": "1100", "clicks": "33",
                    "cpc": "4545", "cpm": "100000", "ctr": "2.25",
                    "actions": [{"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "4"}],
                }],
                "paging": {"next": "https://graph.facebook.com/v21.0/act_123/insights?after=p2"},
            })

        with patch("urllib.request.urlopen", side_effect=fake_4_pages):
            res = meta_ads.fetch_meta_chunk_data(
                "act_123", "", token, "2026-02-01", "2026-02-28", include_metadata=False
            )

        self.assertTrue(res["ok"])
        self.assertEqual(res["source"], "live_meta_graph_chunk")
        self.assertEqual(res["campaignsMeta"], [])
        self.assertEqual(len(requested_urls), 4)
        self.assertFalse(any("/ads?" in u or "/adsets?" in u for u in requested_urls))
        self.assertEqual(len(res["dailyMetrics"]), 4)

        first = res["dailyMetrics"][0]
        self.assertEqual(first["isoDate"], "2026-02-01")
        self.assertEqual(first["date"], "01/02")
        self.assertEqual(first["spend"], 150000)
        self.assertEqual(first["clicks"], 33)
        self.assertEqual(first["ctr"], 2.25)
        self.assertEqual(first["cpm"], 100000)
        self.assertEqual(first["cpc"], 4545)
        self.assertEqual(first["messages"], 4)

    def test_include_metadata_true_fetches_ads_and_synthesizes_deleted_ad(self):
        token = "EAAG" + "C" * 50

        def fake_with_deleted_ad(req, timeout=20, context=None):
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if "/ads?" in url:
                return _FakeUrlResponse({
                    "data": [{
                        "id": "ad_live",
                        "name": "Bài đang chạy",
                        "effective_status": "ACTIVE",
                        "adset_id": "as_live",
                        "campaign_id": "camp_1",
                        "adset": {"id": "as_live", "name": "Nhóm Live", "effective_status": "ACTIVE", "daily_budget": "300000"},
                        "campaign": {"id": "camp_1", "name": "Camp Chính", "objective": "OUTCOME_ENGAGEMENT", "effective_status": "ACTIVE"},
                    }]
                })
            if "/insights?" in url:
                return _FakeUrlResponse({
                    "data": [
                        {
                            "ad_id": "ad_live", "ad_name": "Bài đang chạy",
                            "adset_id": "as_live", "adset_name": "Nhóm Live",
                            "campaign_id": "camp_1", "campaign_name": "Camp Chính",
                            "date_start": "2026-03-10", "spend": "120000",
                            "impressions": "1000", "reach": "800", "clicks": "20",
                            "cpc": "6000", "cpm": "120000", "ctr": "2.0",
                        },
                        {
                            "ad_id": "ad_deleted_77", "ad_name": "Bài đã xóa tháng 3",
                            "adset_id": "as_old", "adset_name": "Nhóm cũ",
                            "campaign_id": "camp_old", "campaign_name": "Chiến dịch cũ",
                            "date_start": "2026-03-11", "spend": "250000",
                            "impressions": "2200", "reach": "1800", "clicks": "44",
                            "cpc": "5681", "cpm": "113636", "ctr": "2.0",
                        },
                        {
                            "ad_id": "ad_deleted_77", "ad_name": "Bài đã xóa tháng 3",
                            "adset_id": "as_old", "adset_name": "Nhóm cũ",
                            "campaign_id": "camp_old", "campaign_name": "Chiến dịch cũ",
                            "date_start": "2026-03-12", "spend": "150000",
                            "impressions": "1200", "reach": "1000", "clicks": "24",
                            "cpc": "6250", "cpm": "125000", "ctr": "2.0",
                        },
                    ]
                })
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("urllib.request.urlopen", side_effect=fake_with_deleted_ad):
            res = meta_ads.fetch_meta_chunk_data(
                "act_123", "", token, "2026-03-01", "2026-03-31", include_metadata=True
            )

        self.assertTrue(res["ok"])
        self.assertEqual(len(res["dailyMetrics"]), 3)
        self.assertEqual(len(res["campaignsMeta"]), 2)
        by_ad = {m["adId"]: m for m in res["campaignsMeta"]}
        self.assertIn("ad_live", by_ad)
        self.assertEqual(by_ad["ad_live"]["status"], "active")
        self.assertIn("ad_deleted_77", by_ad)
        self.assertEqual(by_ad["ad_deleted_77"]["status"], "paused")
        self.assertEqual(by_ad["ad_deleted_77"]["delivery"], "Đang tắt / Lưu trữ")
        self.assertEqual(by_ad["ad_deleted_77"]["campaignName"], "Chiến dịch cũ")

    def test_zero_spend_paused_month_returns_ok_with_empty_daily_metrics(self):
        token = "EAAG" + "D" * 50

        def fake_empty_month(req, timeout=20, context=None):
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if "/insights?" in url:
                return _FakeUrlResponse({"data": []})
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("urllib.request.urlopen", side_effect=fake_empty_month):
            res = meta_ads.fetch_meta_chunk_data(
                "act_123", "", token, "2026-04-01", "2026-04-30", include_metadata=False
            )

        self.assertTrue(res["ok"])
        self.assertEqual(res["dailyMetrics"], [])
        self.assertEqual(res["campaignsMeta"], [])

    def test_fetch_live_meta_ads_data_skips_cmp_for_long_window_and_keeps_for_7d(self):
        token = "EAAG" + "E" * 50

        def make_fake_urlopen(captured_urls):
            def _fake(req, timeout=7, context=None):
                url = urllib.parse.unquote(req.full_url if hasattr(req, "full_url") else str(req))
                captured_urls.append(url)
                if "/ads?" in url:
                    return _FakeUrlResponse({
                        "data": [{
                            "id": "ad_1", "name": "Ad 1", "effective_status": "ACTIVE",
                            "adset_id": "as_1", "campaign_id": "c_1",
                            "adset": {"id": "as_1", "name": "As 1", "effective_status": "ACTIVE", "daily_budget": "100000"},
                            "campaign": {"id": "c_1", "name": "Camp 1", "objective": "OUTCOME_ENGAGEMENT", "effective_status": "ACTIVE"},
                        }]
                    })
                if "/insights?" in url and "time_increment=1" in url:
                    return _FakeUrlResponse({"data": []})
                if "/insights?" in url:
                    return _FakeUrlResponse({
                        "data": [{
                            "ad_id": "ad_1", "spend": "500000", "impressions": "5000",
                            "reach": "4000", "cpc": "2500", "cpm": "100000", "ctr": "2.0",
                            "actions": [{"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "5"}],
                        }]
                    })
                raise AssertionError(f"Unexpected URL: {url}")
            return _fake

        # Long window (> 90 days): 2026-01-01 .. 2026-12-25 -> MUST skip cmp_ins_url (2025-01-01..2025-12-25)
        long_urls = []
        with patch("urllib.request.urlopen", side_effect=make_fake_urlopen(long_urls)):
            res_long = meta_ads.fetch_live_meta_ads_data(
                "p1", "act_123", "", token,
                "2026-01-01", "2026-12-25", "2025-01-01", "2025-12-25",
            )
        self.assertTrue(res_long["ok"])
        self.assertFalse(any("2025-01-01" in u for u in long_urls))
        self.assertEqual(res_long["campaigns"][0]["prevSpend"], 0)

        # 7-day window (<= 90 days): MUST still call cmp_ins_url
        short_urls = []
        with patch("urllib.request.urlopen", side_effect=make_fake_urlopen(short_urls)):
            res_short = meta_ads.fetch_live_meta_ads_data(
                "p1", "act_123", "", token,
                "2026-12-07", "2026-12-13", "2026-11-30", "2026-12-06",
            )
        self.assertTrue(res_short["ok"])
        self.assertTrue(any("2026-11-30" in u for u in short_urls))
        self.assertEqual(res_short["campaigns"][0]["prevSpend"], 500000)


if __name__ == "__main__":
    unittest.main()
