import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiCall } from '@/api/api';
import { getExerciseById } from '@/api/Exercises/exerciseService';
import { getWorkoutPresetById } from '@/api/Exercises/workoutPresets';
import { exerciseKeys } from '@/api/keys/exercises';
import {
  garminExerciseCatalogResponseSchema,
  reviewGarminPreset,
  type PresetSessionResponse,
} from '@workspace/shared';
import { fetchGarminExerciseMatches } from './useGarminExerciseMatches';

export function useGarminCatalog(userId: string | undefined, open: boolean) {
  const queryClient = useQueryClient();
  const catalog = useQuery({
    queryKey: ['garminExerciseCatalog', userId],
    enabled: open && !!userId,
    queryFn: async () =>
      garminExerciseCatalogResponseSchema.parse(
        await apiCall('/integrations/garmin/exercise-catalog')
      ),
    staleTime: 300000,
    retry: false,
  });
  const importer = useMutation({
    mutationFn: async (entry: { category: string; exercise: string }) => {
      const result = (await apiCall(
        '/integrations/garmin/exercise-catalog/import',
        {
          method: 'POST',
          body: JSON.stringify({
            category: entry.category,
            exercise: entry.exercise,
          }),
        }
      )) as { id: string };
      return getExerciseById(result.id);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: exerciseKeys.all });
    },
  });
  return { catalog, importer };
}

export async function fetchGarminPresetReview(
  session: PresetSessionResponse,
  ownerId: string | undefined
) {
  if (session.workout_preset_id == null) throw new Error('Missing preset.');
  const preset = await getWorkoutPresetById(session.workout_preset_id);
  if (preset.user_id !== ownerId)
    throw new Error('Preset is not owned by this account.');
  const matches = await fetchGarminExerciseMatches([
    ...preset.exercises.map((exercise) => exercise.exercise_name ?? ''),
    ...session.exercises.map(
      (exercise) => exercise.exercise_snapshot?.name ?? ''
    ),
  ]).catch(() => []);
  return reviewGarminPreset(preset, session, matches);
}
