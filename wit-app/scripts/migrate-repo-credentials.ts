import postgres from "postgres";
import {config} from "dotenv";
import {resolve} from "path";

config({path: resolve(process.cwd(), ".env.local")});

async function run() {
  const sql = postgres(process.env.DATABASE_URL!);
  try {
    await sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS repo_url text`;
    await sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS repo_username text`;
    await sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS repo_token_encrypted text`;
    console.log(
      "Migration OK: added repo_url, repo_username, repo_token_encrypted",
    );
  } catch (e) {
    console.error("Migration failed:", e);
    process.exit(1);
  } finally {
    await sql.end();
  }
}

run();
