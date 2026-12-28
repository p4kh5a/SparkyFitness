import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from workout_publish import publish_workout, publish_workout_on_days, update_linked_workout


async def direct_call(fn, *args, **kwargs):
    return fn(*args, **kwargs)


class FakeGarmin:
    def __init__(self, workouts=None, scheduled=None):
        self.workouts = workouts or []
        self.scheduled = scheduled or []
        self.calls = []

    def get_workouts(self, start, limit, **kwargs):
        self.calls.append(("get_workouts", start))
        return self.workouts[start : start + limit]

    def get_scheduled_workouts_by_period(self, start, end):
        return self.scheduled

    def upload_workout(self, workout):
        self.calls.append(("upload", workout["workoutName"]))
        return {"workoutId": 900}

    def update_workout(self, workout_id, workout):
        self.calls.append(("update", workout_id, workout["workoutId"]))
        return {}

    def schedule_workout(self, workout_id, day):
        self.calls.append(("schedule", workout_id, day))
        return {}


WORKOUT = {"workoutName": "Plan W1D1"}


class PublishWorkoutTests(unittest.IsolatedAsyncioTestCase):
    async def test_new_workout_is_uploaded_and_scheduled(self):
        garmin = FakeGarmin()
        result = await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call)
        self.assertEqual(
            result,
            {"workout_id": 900, "replaced": False, "already_scheduled": False},
        )
        self.assertIn(("upload", "Plan W1D1"), garmin.calls)
        self.assertIn(("schedule", 900, "2026-12-06"), garmin.calls)

    async def test_same_name_is_replaced_in_place_and_scheduled_once(self):
        garmin = FakeGarmin(
            workouts=[{"workoutName": "Plan W1D1", "workoutId": 7}],
            scheduled=[{"workoutId": 7, "date": "2026-12-06"}],
        )
        result = await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call)
        self.assertEqual(
            result, {"workout_id": 7, "replaced": True, "already_scheduled": True}
        )
        self.assertIn(("update", 7, 7), garmin.calls)
        self.assertFalse([c for c in garmin.calls if c[0] in ("upload", "schedule")])

    async def test_replaced_workout_not_on_that_day_is_scheduled(self):
        garmin = FakeGarmin(
            workouts=[{"workoutName": "Plan W1D1", "workoutId": 7}],
            scheduled=[{"workoutId": 8}],
        )
        result = await publish_workout(garmin, WORKOUT, "2026-12-07", direct_call)
        self.assertTrue(result["replaced"])
        self.assertFalse(result["already_scheduled"])
        self.assertIn(("schedule", 7, "2026-12-07"), garmin.calls)

    async def test_finds_the_workout_on_a_later_page(self):
        many = [{"workoutName": f"Other {i}", "workoutId": i} for i in range(100)]
        many += [{"workoutName": "Plan W1D1", "workoutId": 555}]
        garmin = FakeGarmin(workouts=many)
        result = await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call)
        self.assertEqual(result["workout_id"], 555)

    async def test_duplicate_names_on_different_pages_are_not_overwritten(self):
        workouts = [{"workoutName": "Plan W1D1", "workoutId": 7}]
        workouts += [
            {"workoutName": f"Other {i}", "workoutId": i + 100}
            for i in range(99)
        ]
        workouts.append({"workoutName": "Plan W1D1", "workoutId": 8})
        garmin = FakeGarmin(workouts=workouts)
        with self.assertRaisesRegex(ValueError, "Multiple workouts"):
            await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call)
        self.assertFalse([c for c in garmin.calls if c[0] in ("upload", "update", "schedule")])

    async def test_repeated_same_id_is_not_a_duplicate(self):
        garmin = FakeGarmin(workouts=[
            {"workoutName": "Plan W1D1", "workoutId": 7},
            {"workoutName": "Plan W1D1", "workoutId": "7"},
        ])
        result = await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call)
        self.assertTrue(result["replaced"])
        self.assertEqual(str(result["workout_id"]), "7")

    async def test_match_without_id_does_not_create_copy(self):
        garmin = FakeGarmin(workouts=[{"workoutName": "Plan W1D1"}])
        with self.assertRaisesRegex(ValueError, "no id"):
            await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call)
        self.assertFalse([c for c in garmin.calls if c[0] in ("upload", "update", "schedule")])

    async def test_unverified_uniqueness_does_not_overwrite(self):
        workouts = [{"workoutName": "Plan W1D1", "workoutId": 7}]
        workouts += [
            {"workoutName": f"Other {i}", "workoutId": i + 100}
            for i in range(499)
        ]
        garmin = FakeGarmin(workouts=workouts)
        with self.assertRaisesRegex(ValueError, "unique workout"):
            await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call)
        self.assertFalse([c for c in garmin.calls if c[0] in ("upload", "update", "schedule")])

    async def test_missing_workout_id_from_garmin_is_an_error(self):
        garmin = FakeGarmin()
        garmin.upload_workout = lambda workout: {}
        with self.assertRaises(ValueError):
            await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call)


class LinkedWorkoutTests(unittest.IsolatedAsyncioTestCase):
    async def test_updates_linked_id_without_creating_or_scheduling(self):
        garmin = FakeGarmin()
        garmin.get_workout_by_id = lambda workout_id: {"workoutId": 7}
        result = await update_linked_workout(garmin, WORKOUT, 7, direct_call, "user:7")
        self.assertEqual(result["workout_id"], 7)
        self.assertEqual(garmin.calls, [("update", 7, 7)])

    async def test_linked_schedule_uses_id_even_after_rename(self):
        garmin = FakeGarmin(workouts=[{"workoutName": "Plan W1D1", "workoutId": 8}])
        garmin.get_workout_by_id = lambda workout_id: {"workoutId": 7}
        result = await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call, linked_id=7)
        self.assertEqual(result["workout_id"], 7)
        self.assertEqual(garmin.calls, [("update", 7, 7), ("schedule", 7, "2026-12-06")])

    async def test_existing_name_owned_by_other_preset_is_not_overwritten(self):
        garmin = FakeGarmin(workouts=[{"workoutName": "Plan W1D1", "workoutId": 8}])
        with self.assertRaisesRegex(ValueError, "already linked"):
            await publish_workout(garmin, WORKOUT, "2026-12-06", direct_call, excluded_ids=[8])
        self.assertFalse([c for c in garmin.calls if c[0] in ("upload", "update", "schedule")])

    async def test_missing_or_mismatched_target_fails_without_writes(self):
        for existing in (None, {}, {"workoutId": 8}):
            garmin = FakeGarmin()
            garmin.get_workout_by_id = lambda workout_id: existing
            with self.assertRaises(ValueError):
                await update_linked_workout(garmin, WORKOUT, 7, direct_call, "user:7")
            self.assertEqual(garmin.calls, [])

    async def test_update_failure_does_not_create_copy(self):
        garmin = FakeGarmin()
        garmin.get_workout_by_id = lambda workout_id: {"workoutId": 7}
        def fail(*args):
            raise RuntimeError("network error")
        garmin.update_workout = fail
        with self.assertRaises(RuntimeError):
            await update_linked_workout(garmin, WORKOUT, 7, direct_call, "user:7")
        self.assertEqual(garmin.calls, [])


class PublishOnDaysTests(unittest.IsolatedAsyncioTestCase):
    async def test_uploads_once_and_schedules_every_day(self):
        garmin = FakeGarmin()
        result = await publish_workout_on_days(
            garmin, WORKOUT, ["2026-12-07", "2026-12-14", "2026-12-21"], direct_call
        )
        self.assertEqual(
            [c for c in garmin.calls if c[0] in ("upload", "update")],
            [("upload", "Plan W1D1")],
        )
        self.assertEqual(
            [c[2] for c in garmin.calls if c[0] == "schedule"],
            ["2026-12-07", "2026-12-14", "2026-12-21"],
        )
        self.assertEqual(result["scheduled"], ["2026-12-07", "2026-12-14", "2026-12-21"])
        self.assertFalse(result["replaced"])

    async def test_a_day_already_on_the_calendar_is_not_scheduled_again(self):
        garmin = FakeGarmin(
            workouts=[{"workoutName": "Plan W1D1", "workoutId": 7}],
            scheduled=[
                {"workoutId": 7, "date": "2026-12-07"},
                {"workoutId": 7, "date": "2026-12-14"},
            ],
        )
        result = await publish_workout_on_days(
            garmin, WORKOUT, ["2026-12-07", "2026-12-14"], direct_call
        )
        self.assertEqual([c for c in garmin.calls if c[0] == "schedule"], [])
        self.assertEqual(result["scheduled"], [])
        self.assertTrue(result["replaced"])

    async def test_duplicate_input_days_are_not_scheduled_twice(self):
        garmin = FakeGarmin()
        result = await publish_workout_on_days(
            garmin,
            WORKOUT,
            ["2026-12-07", "2026-12-07", "2026-12-14", "2026-12-14"],
            direct_call,
        )
        self.assertEqual(
            [c[2] for c in garmin.calls if c[0] == "schedule"],
            ["2026-12-07", "2026-12-14"],
        )
        self.assertEqual(result["scheduled"], ["2026-12-07", "2026-12-14"])

    async def test_needs_a_day(self):
        with self.assertRaises(ValueError):
            await publish_workout_on_days(FakeGarmin(), WORKOUT, [], direct_call)


if __name__ == "__main__":
    unittest.main()
