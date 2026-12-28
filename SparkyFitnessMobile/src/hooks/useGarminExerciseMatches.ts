import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  garminMatchNames,
  lookupGarminExerciseMatches,
  garminExerciseMatchesResponseSchema,
} from '@workspace/shared';
import { apiFetch } from '../services/api/apiClient';

export function fetchGarminExerciseMatches(matchNames: string[]) {
  return lookupGarminExerciseMatches(matchNames, async (batch) =>
    garminExerciseMatchesResponseSchema.parse(
      await apiFetch({
        endpoint: '/api/integrations/garmin/exercise-matches',
        serviceName: 'Garmin API',
        operation: 'check exercise catalog',
        method: 'POST',
        body: { names: batch },
      })
    )
  );
}

export function useGarminExerciseMatches(
  names: string[],
  userId: string | undefined,
  connected: boolean
) {
  const matchNames = garminMatchNames(names);
  const { data } = useQuery({
    queryKey: ['garminExerciseMatches', userId, matchNames],
    queryFn: () => fetchGarminExerciseMatches(matchNames),
    enabled: connected && matchNames.length > 0,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  return useMemo(
    () => new Map(data?.map((match) => [match.name, match])),
    [data]
  );
}
