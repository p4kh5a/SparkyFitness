import type { PoolClient } from 'pg';
import { getClient } from '../../db/poolManager.js';
import exerciseRepository from '../../models/exercise.js';
import {
  mapGarminCategoryToMuscles,
  mapGarminExerciseCategory,
  garminCatalogSourceId,
} from './garminExerciseMapper.js';

/** Import only a selected, server-validated native row. Reuse an existing
 * exact name or native identity instead of bulk-creating the whole catalog. */
export async function importGarminCatalogExercise(
  userId: string,
  entry: { name: string; category: string; exercise: string }
): Promise<string> {
  const client: PoolClient = await getClient(userId);
  const sourceId = garminCatalogSourceId(entry.category, entry.exercise);
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `garmin-exercise:${userId}:${sourceId}`,
    ]);
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM exercises WHERE
         ((user_id = $1 AND source = 'garmin' AND source_id = $2)
          OR ((user_id = $1 OR shared_with_public = TRUE) AND lower(name) = lower($3)))
       ORDER BY (user_id = $1 AND source = 'garmin' AND source_id = $2) DESC NULLS LAST,
                (user_id = $1) DESC NULLS LAST, id LIMIT 1`,
      [userId, sourceId, entry.name]
    );
    let id = existing.rows[0]?.id;
    if (!id) {
      const muscles = mapGarminCategoryToMuscles(entry.category);
      const created = await exerciseRepository.createExercise(
        {
          user_id: userId,
          name: entry.name,
          source: 'garmin',
          source_id: sourceId,
          category: mapGarminExerciseCategory(entry.category),
          is_custom: true,
          shared_with_public: false,
          primary_muscles: muscles.primary,
          secondary_muscles: muscles.secondary,
        },
        client
      );
      id = created.id;
    }
    if (!id)
      throw new Error('Garmin catalog import did not return an exercise.');
    await client.query('COMMIT');
    return id;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
