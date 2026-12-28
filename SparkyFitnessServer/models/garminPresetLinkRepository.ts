import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { GarminLinkSession } from '../integrations/garminconnect/garminConnectService.js';

export function buildGarminPresetLinkKey(
  providerId: string,
  guid: string
): string {
  return createHash('sha256')
    .update(JSON.stringify([providerId, guid]))
    .digest('hex');
}

/** A relink must never reuse IDs from a different Garmin account. */
export function garminPresetLinkKey(session: GarminLinkSession): string {
  const pin = session.pinned;
  if (!pin?.externalUserId || !pin.hasVerifiedExternalUserId) {
    throw new Error(
      'Garmin account identity is unavailable. Reconnect Garmin.'
    );
  }
  return buildGarminPresetLinkKey(pin.providerId, pin.externalUserId);
}

export async function readGarminPresetLink(
  client: PoolClient,
  userId: string,
  presetId: string | number,
  key: string
): Promise<string | undefined> {
  const result = await client.query<{
    garmin_link_key: string | null;
    garmin_workout_id: string | null;
  }>(
    'SELECT garmin_link_key, garmin_workout_id FROM workout_presets WHERE id = $1 AND user_id = $2',
    [presetId, userId]
  );
  const row = result.rows[0];
  if (!row) throw new Error('Workout preset not found.');
  if (row.garmin_link_key && row.garmin_link_key !== key) {
    throw Object.assign(
      new Error('This preset is linked to a different Garmin connection.'),
      { status: 409 }
    );
  }
  return row.garmin_workout_id ?? undefined;
}

export async function saveGarminPresetLink(
  client: PoolClient,
  userId: string,
  presetId: string | number,
  key: string,
  workoutId: number | string
): Promise<void> {
  if (!/^[1-9]\d*$/.test(String(workoutId))) {
    throw new Error('Invalid Garmin workout ID.');
  }
  const result = await client.query(
    `UPDATE workout_presets SET garmin_link_key = $3, garmin_workout_id = $4, garmin_pending_name = NULL
      WHERE id = $1 AND user_id = $2
      AND (garmin_link_key IS NULL OR garmin_link_key = $3)
      AND (garmin_workout_id IS NULL OR garmin_workout_id = $4)`,
    [presetId, userId, key, String(workoutId)]
  );
  if (result.rowCount !== 1)
    throw new Error('Garmin workout association changed.');
}

export async function otherGarminPresetWorkoutIds(
  client: PoolClient,
  userId: string,
  presetId: string | number,
  key: string
): Promise<string[]> {
  const result = await client.query<{ garmin_workout_id: string }>(
    `SELECT garmin_workout_id FROM workout_presets
       WHERE user_id = $1 AND garmin_link_key = $2 AND id <> $3
       AND garmin_workout_id IS NOT NULL`,
    [userId, key, presetId]
  );
  return result.rows.map((row) => row.garmin_workout_id);
}

/** Record the initial target before a remote write. A timeout may mean Garmin
 * created it successfully; a renamed retry must not silently create another. */
export async function reserveGarminPresetName(
  client: PoolClient,
  userId: string,
  presetId: string | number,
  key: string,
  name: string
): Promise<void> {
  const result = await client.query(
    `UPDATE workout_presets SET garmin_link_key = $3, garmin_pending_name = $4
      WHERE id = $1 AND user_id = $2 AND garmin_workout_id IS NULL
      AND (garmin_link_key IS NULL OR garmin_link_key = $3)
      AND (garmin_pending_name IS NULL OR garmin_pending_name = $4)`,
    [presetId, userId, key, name]
  );
  if (result.rowCount !== 1) {
    throw Object.assign(
      new Error(
        'Previous Garmin send did not finish. Restore the original preset name and retry.'
      ),
      { status: 409 }
    );
  }
}

/** An import can resolve an exported template only with identity from the
 * Garmin response. Existing session associations are resolved separately. */
export async function findGarminLinkedPreset(
  client: PoolClient,
  userId: string,
  key: string,
  workoutId: number | string
): Promise<{ id: number; user_id: string; exercises: unknown[] } | undefined> {
  const result = await client.query<{
    id: number;
    user_id: string;
    exercises: unknown[];
  }>(
    `SELECT p.id, p.user_id,
       ARRAY(SELECT e.id FROM workout_preset_exercises e WHERE e.workout_preset_id = p.id) AS exercises
     FROM workout_presets p WHERE p.user_id = $1 AND p.garmin_link_key = $2 AND p.garmin_workout_id = $3`,
    [userId, key, String(workoutId)]
  );
  return result.rows[0];
}
