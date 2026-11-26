import { z } from 'zod';

export const loginSchema = z.object({
  logeo: z.string().min(3).max(30),
  clave: z.string().min(1).max(100),
});

export const claveSchema = z.object({
  actual: z.string().min(1).max(100),
  nueva: z.string().min(8).max(100),
});

export const recoveryRequestSchema = z.object({
  logeo: z.string().min(3).max(30),
});

export const recoveryCompleteSchema = z.object({
  logeo: z.string().min(3).max(30),
  token: z.string().trim().min(6).max(12),
  nueva: z.string().min(8).max(100),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type ClaveInput = z.infer<typeof claveSchema>;
export type RecoveryRequestInput = z.infer<typeof recoveryRequestSchema>;
export type RecoveryCompleteInput = z.infer<typeof recoveryCompleteSchema>;
