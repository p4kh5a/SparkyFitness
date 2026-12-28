-- An export-only override; the local workout's numeric rest times are unchanged.
ALTER TABLE public.workout_preset_exercises
  ADD COLUMN IF NOT EXISTS garmin_rest_mode text;

ALTER TABLE public.workout_preset_exercises
  DROP CONSTRAINT IF EXISTS workout_preset_exercises_garmin_rest_mode_check;

ALTER TABLE public.workout_preset_exercises
  ADD CONSTRAINT workout_preset_exercises_garmin_rest_mode_check
  CHECK (garmin_rest_mode IS NULL OR garmin_rest_mode IN ('manual', 'off'));
