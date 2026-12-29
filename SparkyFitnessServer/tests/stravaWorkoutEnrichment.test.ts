import { describe, expect, it, vi } from 'vitest';
vi.mock('../db/poolManager.js');
vi.mock('../config/logging.js');
vi.mock('../integrations/strava/stravaService.js');
vi.mock('../services/providerSyncClaim.js');
import {
  buildStravaUpdate,
  hasWriteScope,
  matchGarminWorkout,
  type GarminWorkout,
  type StravaWorkout,
} from '../services/stravaWorkoutEnrichment.js';

const workout: GarminWorkout = {
  id: 'g1',
  name: 'Chest and back',
  startedAt: '2026-12-29T10:00:00Z',
  elapsedSeconds: 3600,
  sets: [
    { exercise: 'Bench Press', reps: 6, weight: 100, duration: null },
    { exercise: 'Row', reps: 10, weight: 50, duration: 40 },
  ],
};
const activity: StravaWorkout = {
  id: 1,
  name: 'Weight Training',
  start_date: '2026-12-29T10:00:15Z',
  elapsed_time: 3605,
  sport_type: 'WeightTraining',
  device_name: 'Garmin epix Pro',
  description: 'Personal notes',
};

describe('Strava workout enrichment', () => {
  it('only enables explicitly granted write scope', () => {
    expect(hasWriteScope('read,activity:read_all')).toBe(false);
    expect(hasWriteScope('read,activity:write')).toBe(true);
    expect(hasWriteScope(null)).toBe(false);
    expect(hasWriteScope('not-activity:write')).toBe(false);
  });
  it('matches unique Garmin workouts but not manual, other devices, mismatched time or duration', () => {
    expect(matchGarminWorkout(activity, [workout], [activity])).toEqual(
      workout
    );
    for (const other of [
      { ...activity, manual: true },
      { ...activity, device_name: 'Apple Watch' },
      { ...activity, elapsed_time: 1200 },
      { ...activity, start_date: '2026-12-29T11:00:00Z' },
    ]) {
      expect(matchGarminWorkout(other, [workout], [other])).toBeUndefined();
    }
    expect(
      matchGarminWorkout(
        activity,
        [workout, { ...workout, id: 'g2' }],
        [activity]
      )
    ).toBeUndefined();
    expect(
      matchGarminWorkout(
        activity,
        [workout],
        [activity, { ...activity, id: 2 }]
      )
    ).toBeUndefined();
  });
  it('preserves personal notes, formats reps, weights and volume and does not repeat unchanged writes', () => {
    const update = buildStravaUpdate(workout, activity)!;
    expect(update.name).toBe('Chest and back');
    expect(update.description).toContain('Personal notes\n\n');
    expect(update.description).toContain('Volume: 1100 kg');
    expect(update.description).toContain('Bench Press: 6 reps · 100 kg');
    expect(
      buildStravaUpdate(workout, { ...activity, ...update })
    ).toBeUndefined();
    const edit = buildStravaUpdate(
      { ...workout, name: 'New name', sets: [{ ...workout.sets[0], reps: 8 }] },
      { ...activity, ...update }
    )!;
    expect(edit.name).toBe('New name');
    expect(edit.description).toContain('Volume: 800 kg');
    expect(edit.description).not.toContain('Row:');
    expect(edit.description.match(/\[SparkyFitness workout\]/g)).toHaveLength(
      1
    );
  });
  it('preserves custom titles, skips missing descriptions and refuses malformed blocks or overflow', () => {
    expect(
      buildStravaUpdate(workout, { ...activity, name: 'My personal title' })
        ?.name
    ).toBe('My personal title');
    expect(
      buildStravaUpdate(workout, { ...activity, description: undefined })
    ).toBeUndefined();
    expect(
      buildStravaUpdate(workout, {
        ...activity,
        description: '[SparkyFitness workout] incomplete',
      })
    ).toBeUndefined();
    expect(
      buildStravaUpdate(workout, { ...activity, description: 'a'.repeat(3990) })
    ).toBeUndefined();
  });
});

import axios from 'axios';
import { getClient } from '../db/poolManager.js';
import strava from '../integrations/strava/stravaService.js';
import { enrichStravaWorkouts } from '../services/stravaWorkoutEnrichment.js';

vi.mock('axios', () => ({
  default: { put: vi.fn(), isAxiosError: vi.fn().mockReturnValue(false) },
}));

function mockQueries(scope: string) {
  const query = vi.fn().mockImplementation((sql: string, _args: unknown[]) => {
    if (sql.includes('SELECT scope')) return { rows: [{ scope }] };
    return {
      rows: [
        {
          id: workout.id,
          name: workout.name,
          detail: { startTimeGMT: '2026-12-29 10:00:00', elapsedDuration: 60 },
          exercise: 'Bench Press',
          reps: 6,
          weight: '100.00',
          duration: null,
        },
      ],
    };
  });
  vi.mocked(getClient).mockResolvedValue({ query, release: vi.fn() });
  return query;
}

describe('Strava workout API writes', () => {
  it('does not fetch or update an activity for read-only accounts', async () => {
    vi.clearAllMocks();
    const query = mockQueries('read,activity:read_all');
    await enrichStravaWorkouts('user', 'token', '2026-12-29', '2026-12-29', {
      1: activity,
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(strava.fetchActivityById).not.toHaveBeenCalled();
    expect(axios.put).not.toHaveBeenCalled();
  });
  it('re-reads remote notes and updates an existing activity only', async () => {
    vi.clearAllMocks();
    const query = mockQueries('read,activity:write');
    vi.mocked(strava.getValidAccessToken).mockResolvedValue('token');
    vi.mocked(strava.fetchActivityById).mockResolvedValue({
      ...activity,
      description: 'Latest user note',
    });
    await enrichStravaWorkouts('user', 'token', '2026-12-29', '2026-12-29', {
      1: activity,
    });
    expect(query.mock.calls.every(([, args]) => args[0] === 'user')).toBe(true);
    expect(axios.put).toHaveBeenCalledTimes(1);
    expect(axios.put).toHaveBeenCalledWith(
      'https://www.strava.com/api/v3/activities/1',
      {
        name: 'Chest and back',
        description: expect.stringContaining(
          'Latest user note\n\n[SparkyFitness workout]'
        ),
      },
      expect.objectContaining({ headers: { Authorization: 'Bearer token' } })
    );
  });
  it('stops if OAuth authorization changes before the write', async () => {
    vi.clearAllMocks();
    mockQueries('activity:write');
    vi.mocked(strava.getValidAccessToken).mockResolvedValue('different-token');
    vi.mocked(strava.fetchActivityById).mockResolvedValue(activity);
    await enrichStravaWorkouts('user', 'token', '2026-12-29', '2026-12-29', {
      1: activity,
    });
    expect(axios.put).not.toHaveBeenCalled();
  });
});
