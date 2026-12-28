import { z } from 'zod';

const catalogVersionSchema = z.string().regex(/^[a-f0-9]{64}$/);

export const garminExerciseEntrySchema = z.object({
  name: z.string(),
  category: z.string(),
  exercise: z.string(),
});

export const garminExerciseMatchSchema = z.object({
  name: z.string(),
  status: z.enum([
    'exact',
    'normalized',
    'generic',
    'ambiguous',
    'approximate',
    'unmatched',
  ]),
  match: garminExerciseEntrySchema.nullable(),
});

export const garminExerciseMatchesRequestSchema = z.object({
  names: z.array(z.string().min(1).max(200)).max(100),
});

export const garminExerciseMatchesResponseSchema = z.object({
  catalog_version: catalogVersionSchema,
  matches: z.array(garminExerciseMatchSchema).max(100),
});

export const garminExerciseCatalogResponseSchema = z.object({
  catalog_version: catalogVersionSchema,
  exercises: z.array(garminExerciseEntrySchema),
});

export type GarminExerciseMatch = z.infer<typeof garminExerciseMatchSchema>;
export type GarminExerciseMatchesResponse = z.infer<
  typeof garminExerciseMatchesResponseSchema
>;
