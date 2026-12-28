import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiCall } from '@/api/api';
import {
  garminMatchNames,
  lookupGarminExerciseMatches,
  garminExerciseMatchesResponseSchema,
} from '@workspace/shared';

export function useGarminExerciseMatches(
  names: string[],
  userId: string | undefined
) {
  const matchNames = garminMatchNames(names);
  const { data } = useQuery({
    queryKey: ['garminExerciseMatches', userId, matchNames],
    queryFn: () =>
      lookupGarminExerciseMatches(matchNames, async (batch) =>
        garminExerciseMatchesResponseSchema.parse(
          await apiCall('/integrations/garmin/exercise-matches', {
            method: 'POST',
            body: JSON.stringify({ names: batch }),
          })
        )
      ),
    enabled: Boolean(userId) && matchNames.length > 0,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  return useMemo(
    () => new Map(data?.map((match) => [match.name, match])),
    [data]
  );
}
