-- Keep the association separate from the user's saved exercise data.
ALTER TABLE public.workout_presets
  ADD COLUMN IF NOT EXISTS garmin_link_key text,
  ADD COLUMN IF NOT EXISTS garmin_workout_id text,
  ADD COLUMN IF NOT EXISTS garmin_pending_name text;
CREATE UNIQUE INDEX IF NOT EXISTS workout_presets_garmin_link_unique
  ON public.workout_presets (user_id, garmin_link_key, garmin_workout_id)
  WHERE garmin_link_key IS NOT NULL AND garmin_workout_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS workout_presets_garmin_pending_unique
  ON public.workout_presets (user_id, garmin_link_key, garmin_pending_name)
  WHERE garmin_link_key IS NOT NULL AND garmin_pending_name IS NOT NULL;
