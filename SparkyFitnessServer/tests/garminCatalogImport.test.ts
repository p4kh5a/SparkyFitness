import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient } from '../db/poolManager.js';
import exerciseRepository from '../models/exercise.js';
import { importGarminCatalogExercise } from '../services/garmin/garminCatalogImport.js';

vi.mock('../db/poolManager.js', () => ({ getClient: vi.fn() }));
vi.mock('../models/exercise.js', () => ({
  default: { createExercise: vi.fn() },
}));
vi.mock('../config/logging.js', () => ({ log: vi.fn() }));

const query = vi.fn();
const release = vi.fn();
const native = {
  name: 'Barbell Bench Press',
  category: 'BENCH_PRESS',
  exercise: 'BARBELL_BENCH_PRESS',
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getClient).mockResolvedValue({ query, release });
  query.mockImplementation(async () => ({ rows: [] }));
});

describe('Garmin catalog selection', () => {
  it('creates one private exercise with explicit native identity', async () => {
    vi.mocked(exerciseRepository.createExercise).mockResolvedValue({
      id: 'new',
    });
    expect(await importGarminCatalogExercise('u', native)).toBe('new');
    expect(exerciseRepository.createExercise).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'garmin',
        source_id: 'catalog:BENCH_PRESS:BARBELL_BENCH_PRESS',
        user_id: 'u',
        shared_with_public: false,
      }),
      expect.any(Object)
    );
    expect(query).toHaveBeenCalledWith('COMMIT');
    expect(release).toHaveBeenCalled();
  });

  it('reuses an existing exercise without creating another', async () => {
    query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('SELECT id FROM exercises')
        ? [{ id: 'existing' }]
        : [],
    }));
    expect(await importGarminCatalogExercise('u', native)).toBe('existing');
    expect(exerciseRepository.createExercise).not.toHaveBeenCalled();
  });
});
