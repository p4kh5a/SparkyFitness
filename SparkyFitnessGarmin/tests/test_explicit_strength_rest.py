import sys
import unittest
from pathlib import Path

from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from schemas import StrengthSet
from strength import build_strength_workout


def build(sets):
    workout, _ = build_strength_workout("Squat", [{"name": "Squat", "sets": sets}])
    return workout, workout["workoutSegments"][0]["workoutSteps"]


class ExplicitStrengthRestTests(unittest.TestCase):
    def assert_lap_rest(self, step):
        self.assertEqual(step["stepType"]["stepTypeKey"], "rest")
        self.assertEqual(step["endCondition"]["conditionTypeId"], 1)
        self.assertEqual(step["endCondition"]["conditionTypeKey"], "lap.button")
        self.assertNotIn("endConditionValue", step)

    def test_manual_repeat_block_skips_final_rest(self):
        workout, (block,) = build([{"reps": 5, "rest_mode": "manual"}] * 4)
        self.assertEqual(block["numberOfIterations"], 4)
        self.assertTrue(block["skipLastRestStep"])
        self.assert_lap_rest(block["workoutSteps"][1])
        self.assertEqual(workout["estimatedDurationInSecs"], 160)

    def test_manual_repeat_block_between_exercises_keeps_rest(self):
        workout, _ = build_strength_workout("Mixed", [
            {"name": "Squat", "sets": [{"reps": 5, "rest_mode": "manual"}] * 2},
            {"name": "Deadlift", "sets": [{"reps": 5, "rest_mode": "manual"}]},
        ])
        block, last = workout["workoutSegments"][0]["workoutSteps"]
        self.assertFalse(block.get("skipLastRestStep", False))
        self.assert_lap_rest(block["workoutSteps"][1])
        self.assertEqual(last["stepType"]["stepTypeKey"], "interval")

    def test_mixed_rest_modes_are_not_combined(self):
        workout, steps = build([
            {"reps": 5, "rest_mode": "manual"},
            {"reps": 5, "rest_mode": "off"},
            {"reps": 5, "rest_mode": "timed", "rest_seconds": 30},
            {"reps": 5, "rest_mode": "manual"},
        ])
        self.assertEqual([s["stepType"]["stepTypeKey"] for s in steps],
                         ["interval", "rest", "interval", "interval", "rest", "interval"])
        self.assert_lap_rest(steps[1])
        self.assertEqual(steps[4]["endConditionValue"], 30)
        self.assertEqual([s["stepOrder"] for s in steps], list(range(1, 7)))
        self.assertEqual(workout["estimatedDurationInSecs"], 190)

    def test_repeated_off_has_no_rest(self):
        _, steps = build([{"reps": 5, "rest_seconds": 90, "rest_mode": "off"}] * 3)
        self.assertEqual(len(steps), 3)
        self.assertTrue(all(s["stepType"]["stepTypeKey"] == "interval" for s in steps))

    def test_timed_repeat_skips_last_rest_in_estimate(self):
        workout, (block,) = build([{"reps": 5, "rest_mode": "timed", "rest_seconds": 30}] * 3)
        self.assertTrue(block["skipLastRestStep"])
        self.assertEqual(block["workoutSteps"][1]["endConditionValue"], 30)
        self.assertEqual(workout["estimatedDurationInSecs"], 180)

    def test_timed_exercise_with_manual_rest(self):
        _, steps = build([
            {"duration_seconds": 20, "rest_mode": "manual"},
            {"duration_seconds": 30, "rest_mode": "manual"},
        ])
        self.assertEqual(steps[0]["endConditionValue"], 20)
        self.assert_lap_rest(steps[1])
        self.assertEqual(steps[2]["endConditionValue"], 30)

    def test_mode_schema_and_legacy_default(self):
        self.assertIsNone(StrengthSet().rest_mode)
        self.assertEqual(StrengthSet(rest_mode="manual").model_dump()["rest_mode"], "manual")
        with self.assertRaises(ValidationError):
            StrengthSet(rest_mode="unknown")
        with self.assertRaises(ValueError):
            build([{"reps": 5, "rest_mode": "timed", "rest_seconds": 0}])
        with self.assertRaises(ValueError):
            build([{"reps": 5, "rest_mode": "unknown"}])


if __name__ == "__main__":
    unittest.main()
