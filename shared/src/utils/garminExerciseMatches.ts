import type {
  GarminExerciseMatch,
  GarminExerciseMatchesResponse,
} from '../schemas/api/GarminExerciseCatalog.api.zod.ts';

/** Deduplicate names without changing the exact strings used by the exporter. */
export function garminMatchNames(names: readonly string[]): string[] {
  return [
    ...new Set(names.filter((name) => name.length > 0 && name.length <= 200)),
  ].sort();
}

/** Bound each lookup; an unavailable catalog must never imply "unmatched". */
export async function lookupGarminExerciseMatches(
  names: readonly string[],
  fetchBatch: (names: string[]) => Promise<GarminExerciseMatchesResponse>
): Promise<GarminExerciseMatch[]> {
  const unique = garminMatchNames(names);
  const matches: GarminExerciseMatch[] = [];
  let version: string | undefined;
  for (let offset = 0; offset < unique.length; offset += 100) {
    const batch = unique.slice(offset, offset + 100);
    const response = await fetchBatch(batch);
    if (version && response.catalog_version !== version) {
      throw new Error('Garmin catalog changed during lookup.');
    }
    version = response.catalog_version;
    if (
      response.matches.length !== batch.length ||
      response.matches.some((match, index) => match.name !== batch[index])
    ) {
      throw new Error('Invalid Garmin exercise match response.');
    }
    matches.push(...response.matches);
  }
  return matches;
}
