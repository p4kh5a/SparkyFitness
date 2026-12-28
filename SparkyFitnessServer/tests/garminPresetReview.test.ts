import { describe, it, expect } from 'vitest';
import { reviewGarminPreset } from '@workspace/shared';

describe('Garmin preset review', () => {
  it('copies actual values into a review without losing rest, progression or untouched sets', () => {
    const preset = {
      name: 'Push A',
      exercises: [
        {
          exercise_id: 'a',
          garmin_rest_mode: 'manual',
          machine_id: 'm',
          sets: [
            { set_number: 1, reps: 8, weight: 80, rest_time: 90 },
            { set_number: 2, reps: 8, weight: 90, rest_time: 120 },
          ],
        },
        {
          exercise_id: 'b',
          garmin_rest_mode: 'off',
          machine_id: 'n',
          sets: [{ set_number: 1, reps: 5, weight: 50, rest_time: 0 }],
        },
      ],
    };
    const original = JSON.stringify(preset);
    const review = reviewGarminPreset(preset, {
      exercises: [
        {
          exercise_id: 'a',
          sets: [
            { reps: 7, weight: 100 },
            { reps: 6, weight: 0 },
            { reps: 3, weight: 110 },
          ],
        },
        { exercise_id: 'unmatched', sets: [{ reps: 1, weight: 20 }] },
      ],
    });
    expect(review.matched).toBe(1);
    expect(review.unmatched).toBe(1);
    expect(review.preset.exercises[0]).toMatchObject({
      garmin_rest_mode: 'manual',
      machine_id: 'm',
      sets: [
        { reps: 7, weight: 100, rest_time: 90 },
        { reps: 6, weight: 90, rest_time: 120 },
        { reps: 3, weight: 110, rest_time: 120, set_number: 3 },
      ],
    });
    expect(review.preset.exercises[1]).toEqual(preset.exercises[1]);
    expect(JSON.stringify(preset)).toBe(original);
  });
});
