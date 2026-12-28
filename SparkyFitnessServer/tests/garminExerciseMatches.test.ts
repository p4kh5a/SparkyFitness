import { describe, expect, it, vi } from 'vitest';
import {
  garminMatchNames,
  lookupGarminExerciseMatches,
  type GarminExerciseMatchesResponse,
} from '@workspace/shared';

const matchResponse = (names: string[]): GarminExerciseMatchesResponse => ({
  catalog_version: 'a'.repeat(64),
  matches: names.map((name) => ({ name, status: 'unmatched', match: null })),
});

describe('Garmin catalog lookups', () => {
  it('deduplicates, sorts and preserves the exact exported names', () => {
    expect(
      garminMatchNames(['Pull-up', 'Pull-up', 'pull-up', '', 'x'.repeat(201)])
    ).toEqual(['Pull-up', 'pull-up']);
  });

  it('requests bounded batches in deterministic order', async () => {
    const names = Array.from({ length: 205 }, (_, i) => `Exercise ${i}`);
    const fetch = vi.fn(async (batch: string[]) => matchResponse(batch));
    const matches = await lookupGarminExerciseMatches(names, fetch);
    expect(fetch.mock.calls.map(([batch]) => batch.length)).toEqual([
      100, 100, 5,
    ]);
    expect(matches.map((match) => match.name)).toEqual(garminMatchNames(names));
  });

  it('refuses partial or mismatched responses instead of making up results', async () => {
    await expect(
      lookupGarminExerciseMatches(['Pull-up'], async () => matchResponse([]))
    ).rejects.toThrow('Invalid Garmin exercise match response.');
  });

  it('refuses a mixture of catalog versions', async () => {
    const names = Array.from({ length: 101 }, (_, i) => `Exercise ${i}`);
    const fetch = vi.fn(async (batch: string[]) => matchResponse(batch));
    fetch.mockResolvedValueOnce({
      ...matchResponse(garminMatchNames(names).slice(0, 100)),
      catalog_version: 'b'.repeat(64),
    });
    await expect(lookupGarminExerciseMatches(names, fetch)).rejects.toThrow(
      'Garmin catalog changed during lookup.'
    );
  });
});
