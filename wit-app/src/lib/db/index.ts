import {drizzle} from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const isServerless = process.env.DATABASE_SERVERLESS === "true";

// Serverless (Supabase pgBouncer) 模式：prepare: false, max: 1
// 长连接（内网 PostgreSQL）模式：标准连接池
const client = postgres(process.env.DATABASE_URL!, {
  prepare: !isServerless,
  max: isServerless ? 1 : 10,
});
export const db = drizzle(client, {schema});
