import type { GarminExerciseMatch } from '../schemas/api/GarminExerciseCatalog.api.zod.ts';

/** Only use measured data. Garmin can return zero or null when the user has
 * not entered a weight or repetition count; do not erase a planned value. */
type ReviewSet = {
  set_number?: number;
  reps?: number | null;
  weight?: number | null;
  duration?: number | null;
};
type ReviewExercise<S extends ReviewSet> = {
  exercise_id: string;
  exercise_name?: string;
  sets: S[];
};

/**
 * Build a review copy, never a diary mutation. Keep the preset's progression,
 * machine, rest, ordering and other settings. Match exact library IDs in
 * occurrence order. Leave unmatched exercises and unperformed planned sets
 * alone, and extend a matched exercise if more sets were performed.
 */
export function reviewGarminPreset<
  S extends ReviewSet,
  E extends ReviewExercise<S>,
  P extends { exercises: E[] },
>(
  preset: P,
  session: {
    exercises: readonly {
      exercise_id: string | null;
      exercise_snapshot?: { name?: string | null } | null;
      sets: readonly ReviewSet[];
    }[];
  },
  catalogMatches: readonly GarminExerciseMatch[] = []
): {
  preset: P;
  matched: number;
  unmatched: number;
} {
  const catalogKeys = new Map(
    catalogMatches.flatMap((item) =>
      item.match && (item.status === 'exact' || item.status === 'normalized')
        ? [
            [
              item.name,
              JSON.stringify([item.match.category, item.match.exercise]),
            ] as const,
          ]
        : []
    )
  );
  const consumed = new Set<number>();
  let matched = 0;
  const exercises = preset.exercises.map((exercise) => {
    let index = session.exercises.findIndex(
      (actual, i) =>
        !consumed.has(i) && actual.exercise_id === exercise.exercise_id
    );
    if (index < 0 && exercise.exercise_name) {
      const key = catalogKeys.get(exercise.exercise_name);
      if (
        key &&
        preset.exercises.filter(
          (candidate) =>
            candidate.exercise_name &&
            catalogKeys.get(candidate.exercise_name) === key
        ).length === 1
      ) {
        const candidates = session.exercises.flatMap((candidate, i) =>
          !consumed.has(i) &&
          candidate.exercise_snapshot?.name &&
          catalogKeys.get(candidate.exercise_snapshot.name) === key
            ? [i]
            : []
        );
        if (candidates.length === 1) index = candidates[0] ?? -1;
      }
    }
    const sessionExercise = session.exercises[index];
    if (!sessionExercise) return exercise;
    consumed.add(index);
    const actual = sessionExercise.sets.filter(
      (set) => (set.reps ?? 0) > 0 || (set.duration ?? 0) > 0
    );
    if (!actual.length || !exercise.sets.length) return exercise;
    matched++;
    const sets = Array.from(
      {
        length: Math.max(exercise.sets.length, actual.length),
      },
      (_, i) => {
        const current =
          exercise.sets[i] ?? exercise.sets[exercise.sets.length - 1];
        const measured = actual[i];
        if (!measured) return current;
        return {
          ...current,
          set_number: i + 1,
          ...((measured.reps ?? 0) > 0 ? { reps: measured.reps } : {}),
          ...((measured.weight ?? 0) > 0 ? { weight: measured.weight } : {}),
          ...((measured.duration ?? 0) > 0 && (measured.reps ?? 0) === 0
            ? { duration: measured.duration }
            : {}),
        };
      }
    );
    return { ...exercise, sets };
  });
  return {
    preset: { ...preset, exercises },
    matched,
    unmatched: session.exercises.length - consumed.size,
  };
}
