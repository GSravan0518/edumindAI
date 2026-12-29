import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  FRONTEND_URL: z.string().default('http://localhost:5173'),

  JWT_SECRET: z.string().min(16).default('edumind-dev-secret-key-change-in-prod'),
  JWT_EXPIRES_IN: z.string().default('8h'),

  AI_PROVIDER: z.enum(['gemini', 'openai', 'auto']).default('auto'),
  OPENAI_API_KEY: z.string().optional().default(''),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  AI_BASE_URL: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GROQ_API_KEY: z.string().optional().default(''),

  ACADEMIC_DB_HOST: z.string().default('localhost'),
  ACADEMIC_DB_PORT: z.coerce.number().int().positive().default(5432),
  ACADEMIC_DB_NAME: z.string().default('school_academic_db'),
  ACADEMIC_DB_USER: z.string().default('academic_user'),
  ACADEMIC_DB_PASSWORD: z.string().default('academic_password'),
  ACADEMIC_DB_URL: z.string().optional(),

  FINANCE_DB_HOST: z.string().default('localhost'),
  FINANCE_DB_PORT: z.coerce.number().int().positive().default(3306),
  FINANCE_DB_NAME: z.string().default('school_finance_db'),
  FINANCE_DB_USER: z.string().default('finance_user'),
  FINANCE_DB_PASSWORD: z.string().default('finance_password'),
  FINANCE_DB_URL: z.string().optional(),

  ATTENDANCE_DB_HOST: z.string().default('localhost'),
  ATTENDANCE_DB_PORT: z.coerce.number().int().positive().default(5433),
  ATTENDANCE_DB_NAME: z.string().default('school_attendance_db'),
  ATTENDANCE_DB_USER: z.string().default('attendance_user'),
  ATTENDANCE_DB_PASSWORD: z.string().default('attendance_password'),
  ATTENDANCE_DB_URL: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
