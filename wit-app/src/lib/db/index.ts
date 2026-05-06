import {drizzle} from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

// Supabase pgBouncer (transaction mode) does not support prepared statements.
// `prepare: false` is required for Vercel + Supabase pooler deployments.
// `max: 1` is recommended for serverless to avoid connection exhaustion.
const client = postgres(process.env.DATABASE_URL!, {
  prepare: false,
  max: 1,
});
export const db = drizzle(client, {schema});
