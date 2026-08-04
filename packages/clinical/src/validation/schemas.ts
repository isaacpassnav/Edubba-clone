import { z } from "zod";

import type { DiagnosisNode } from "../types/clinical.ts";

export const adverseEffectSchema = z.object({
  description: z.string().min(1),
  classification: z.string().min(1),
});

export const medicationSourceSchema = z.object({
  project: z.string().min(1),
  file: z.string().min(1),
  importedFromMedex: z.boolean(),
});

export const medicationSchema = z.object({
  id: z.string().min(1),
  medDrugId: z.string().min(1),
  genericName: z.string().min(1),
  sourceNameEn: z.string().nullable().optional(),
  brandNames: z.array(z.string()).default([]),
  atcCode: z.string().nullable().optional(),
  rxnormId: z.string().nullable().optional(),
  digemidId: z.string().nullable().optional(),
  ndcCode: z.string().nullable().optional(),
  drugClass: z.string().nullable().optional(),
  routeOfAdministration: z.array(z.string()).default([]),
  indications: z.array(z.string()).default([]),
  contraindications: z.array(z.string()).default([]),
  adverseEffects: z.array(adverseEffectSchema).default([]),
  mechanism: z.string().nullable().optional(),
  posology: z.string().nullable().optional(),
  interactionsText: z.string().nullable().optional(),
  pregnancyCategory: z.string().nullable().optional(),
  lactationSafety: z.string().nullable().optional(),
  therapeuticMarginNarrow: z.boolean().default(false),
  isEssentialWho: z.boolean().default(false),
  relatedInteractions: z.array(z.string()).default([]),
  version: z.number().int().positive().default(1),
  source: medicationSourceSchema.optional(),
});

export const medicationCatalogSchema = z.array(medicationSchema).length(5);

export type Medication = z.infer<typeof medicationSchema>;

export const diagnosisNodeSchema: z.ZodType<DiagnosisNode> = z.lazy(() =>
  z.object({
    code: z.string().min(1),
    title: z.string().min(1),
    children: z.array(diagnosisNodeSchema).optional(),
  }),
);

export const diagnosisCatalogSchema = z.array(diagnosisNodeSchema);

export const serverEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PUBLIC_API_MODE: z.string().default("local-json"),
  PUBLIC_APP_NAME: z.string().default("Edubba Clone"),
  NEXT_PUBLIC_API_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  SUPABASE_ANON_KEY: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  ICD_CLIENT_ID: z.string().optional(),
  ICD_CLIENT_SECRET: z.string().optional(),
  SENSITIVE_DATA_KEY: z.string().optional(),
  UPTIMEROBOT_HEALTHCHECK_SECRET: z.string().optional(),
});
