import path from "path";
import os from "os";
import fs from "fs/promises";
import simpleGit from "simple-git";

export const REPOS_BASE_DIR = path.join(os.tmpdir(), "wit-repos");

export interface RepoCredentials {
  username: string;
  password: string; // accepts GitLab Personal Access Token or password
}

/**
 * Derive a stable directory name from a repo URL (credentials-free).
 */
function repoDirName(repoUrl: string): string {
  return repoUrl
    .replace(/https?:\/\//i, "")
    .replace(/[^a-zA-Z0-9-_]/g, "_")
    .slice(0, 80);
}

/**
 * Build an authenticated HTTPS URL. The returned URL must never be logged.
 */
function buildAuthUrl(repoUrl: string, credentials?: RepoCredentials): string {
  if (!credentials) return repoUrl;
  const url = new URL(repoUrl);
  url.username = encodeURIComponent(credentials.username);
  url.password = encodeURIComponent(credentials.password);
  return url.toString();
}

/**
 * Clone a repo (shallow, depth=1) or pull latest if already cloned.
 * Credentials are used only in-memory; never persisted to git config or logs.
 * Returns the local directory path and current HEAD commit SHA.
 */
export async function cloneOrUpdate(
  repoUrl: string,
  credentials?: RepoCredentials,
): Promise<{
  commitSha: string;
  repoDir: string;
}> {
  await fs.mkdir(REPOS_BASE_DIR, {recursive: true});

  const slug = repoDirName(repoUrl);
  const repoDir = path.join(REPOS_BASE_DIR, slug);
  const authUrl = buildAuthUrl(repoUrl, credentials);

  let isExisting = false;
  try {
    await fs.access(path.join(repoDir, ".git"));
    isExisting = true;
  } catch {
    // not cloned yet
  }

  if (isExisting) {
    const git = simpleGit(repoDir);
    try {
      // Temporarily set auth URL, pull, then restore clean URL
      if (credentials) {
        await git.remote(["set-url", "origin", authUrl]);
      }
      await git.pull(["--depth", "1"]);
    } catch {
      // Pull might fail for shallow repos; ignore and use current
    } finally {
      // Always restore clean URL so credentials are never stored on disk
      if (credentials) {
        try {
          await git.remote(["set-url", "origin", repoUrl]);
        } catch {
          // ignore
        }
      }
    }
  } else {
    // Fresh clone with auth URL
    const git = simpleGit();
    await git.clone(authUrl, repoDir, ["--depth", "1"]);
    // Immediately restore clean remote URL after clone
    if (credentials) {
      try {
        const clonedGit = simpleGit(repoDir);
        await clonedGit.remote(["set-url", "origin", repoUrl]);
      } catch {
        // ignore
      }
    }
  }

  const git = simpleGit(repoDir);
  const log = await git.log(["-1"]);
  const commitSha = log.latest?.hash ?? "unknown";

  return {commitSha, repoDir};
}

/**
 * Get the latest commit SHA from GitHub API (no clone needed).
 * Useful for cache checking before cloning.
 */
export async function getRemoteCommitSha(
  repoUrl: string,
): Promise<string | null> {
  const match = repoUrl.match(
    /github\.com\/([^/]+)\/([^/]+?)(?:\.git)?(?:\/.*)?$/i,
  );
  if (!match) return null;

  const [, owner, repo] = match;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
    "User-Agent": "wit-app",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/commits/HEAD`,
      {headers},
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {sha?: string};
    return typeof data.sha === "string" ? data.sha : null;
  } catch {
    return null;
  }
}
