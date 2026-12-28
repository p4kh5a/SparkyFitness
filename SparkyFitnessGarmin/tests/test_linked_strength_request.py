import sys
import unittest
from pathlib import Path

from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from schemas import UpdateLinkedStrengthWorkoutRequest


class LinkedStrengthRequestTests(unittest.TestCase):
    def test_requires_positive_garmin_id_and_exercise(self):
        base = {
            "user_id": "user-1", "tokens": "tokens", "name": "Training",
            "workout_id": 7, "exercises": [{"name": "Bench Press", "sets": []}],
        }
        self.assertEqual(UpdateLinkedStrengthWorkoutRequest(**base).workout_id, 7)
        for overrides in ({"workout_id": 0}, {"workout_id": -1}, {"exercises": []}):
            with self.assertRaises(ValidationError):
                UpdateLinkedStrengthWorkoutRequest(**{**base, **overrides})


if __name__ == "__main__":
    unittest.main()
