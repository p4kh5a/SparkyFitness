import sys
import unittest
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
from garminconnect.exercises import EXERCISES

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from exercise_catalog import describe_exercise_match, get_exercise_catalog
from exercise_catalog_routes import router
from strength import match_garmin_exercise


class CatalogTests(unittest.TestCase):
    def test_complete_catalog_uses_unique_native_keys(self):
        catalog = get_exercise_catalog()
        entries = catalog["exercises"]
        self.assertEqual(len(entries), len(EXERCISES))
        self.assertEqual(len({(e["category"], e["exercise"]) for e in entries}), len(entries))
        self.assertEqual(len(catalog["catalog_version"]), 64)
        self.assertEqual(
            sum(bool(e["exercise"]) for e in entries),
            sum(bool(e["exercise"]) for e in EXERCISES),
        )

    def test_statuses_do_not_overpromise_native_matches(self):
        for name, status in (
            ("Barbell Bench Press", "exact"),
            ("barbell bench press", "exact"),
            ("Pull-ups", "normalized"),
            ("Machine Chest Press", "generic"),
            ("Overhead Press", "approximate"),
            ("Zzz Madeup", "unmatched"),
            ("Banded Face-Pull", "ambiguous"),
        ):
            with self.subTest(name=name):
                result = describe_exercise_match(name)
                self.assertEqual(result["status"], status)
                actual = match_garmin_exercise(name)
                self.assertEqual(
                    result["match"],
                    {k: actual[k] for k in ("name", "category", "exercise")} if actual else None,
                )

    def test_cached_matches_are_not_mutable_by_callers(self):
        describe_exercise_match("Pull-up")["match"]["name"] = "Bad"
        self.assertEqual(describe_exercise_match("Pull-up")["match"]["name"], "Pull-up")

    def test_catalog_routes_do_not_need_a_garmin_account(self):
        app = FastAPI()
        app.include_router(router)
        client = TestClient(app)
        response = client.get("/workouts/exercise_catalog")
        self.assertEqual(response.status_code, 200)
        results = client.post(
            "/workouts/exercise_matches", json={"names": ["Pull-up", "Zzz Madeup"]}
        )
        self.assertEqual(results.status_code, 200)
        self.assertEqual(results.json()["catalog_version"], response.json()["catalog_version"])
        self.assertEqual(results.json()["matches"][0]["status"], "exact")
        self.assertIsNone(results.json()["matches"][1]["match"])
        self.assertEqual(client.post("/workouts/exercise_matches", json={"names": ["a"] * 101}).status_code, 422)
        self.assertEqual(client.post("/workouts/exercise_matches", json={"names": [""]}).status_code, 422)


if __name__ == "__main__":
    unittest.main()
