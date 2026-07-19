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
 * Branch is appended as a suffix so different branches use separate cache dirs.
 */
function repoDirName(repoUrl: string, branch?: string): string {
  const base = repoUrl
    .replace(/https?:\/\//i, "")
    .replace(/[^a-zA-Z0-9-_]/g, "_")
    .slice(0, 60);
  if (!branch) return base;
  const branchSuffix = branch.replace(/[^a-zA-Z0-9-_]/g, "_").slice(0, 40);
  return `${base}__${branchSuffix}`;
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
 * An optional branch selects a specific branch; omit to use the remote default.
 * Returns the local directory path and current HEAD commit SHA.
 */
export async function cloneOrUpdate(
  repoUrl: string,
  credentials?: RepoCredentials,
  branch?: string,
): Promise<{
  commitSha: string;
  repoDir: string;
}> {
  await fs.mkdir(REPOS_BASE_DIR, {recursive: true});

  const slug = repoDirName(repoUrl, branch);
  const repoDir = path.join(REPOS_BASE_DIR, slug);
  const authUrl = buildAuthUrl(repoUrl, credentials);

  // A valid git repo needs both `.git` and a `HEAD` file. A partial clone
  // (e.g. interrupted by a dev-server restart) can leave an empty `.git/`
  // directory that passes `fs.access` but is rejected by every git command
  // with "fatal: not a git repository". Treat that as "not cloned yet" and
  // re-clone from scratch.
  let isExisting = false;
  try {
    await fs.access(path.join(repoDir, ".git"));
    await fs.access(path.join(repoDir, ".git", "HEAD"));
    isExisting = true;
  } catch {
    isExisting = false;
  }

  // If the cached dir is broken, wipe it before re-cloning so the fresh clone
  // doesn't collide with stale files.
  if (!isExisting) {
    try {
      await fs.rm(repoDir, {recursive: true, force: true});
    } catch {
      // ignore — fresh clone will surface any real FS error
    }
  }

  if (isExisting) {
    const git = simpleGit(repoDir);
    try {
      // Temporarily set auth URL, pull, then restore clean URL
      if (credentials) {
        await git.remote(["set-url", "origin", authUrl]);
      }
      if (branch) {
        await git.fetch(["--depth", "1", "origin", branch]);
        await git.checkout(branch);
      } else {
        await git.pull(["--depth", "1"]);
      }
    } catch (pullErr) {
      // Pull can fail on shallow repos or after history rewrite. Fall back to
      // a fresh clone instead of silently leaving the cache in a broken state.
      try {
        await fs.rm(repoDir, {recursive: true, force: true});
      } catch {
        // ignore — clone will surface any real FS error
      }
      const freshGit = simpleGit();
      const cloneArgs = ["--depth", "1"];
      if (branch) cloneArgs.push("--branch", branch);
      await freshGit.clone(authUrl, repoDir, cloneArgs);
      // re-apply clean remote URL
      if (credentials) {
        try {
          await simpleGit(repoDir).remote(["set-url", "origin", repoUrl]);
        } catch {
          // ignore
        }
      }
      void pullErr;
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
    // Fresh clone with auth URL (credentials embedded in URL, no helper needed)
    const git = simpleGit();
    const cloneArgs = ["--depth", "1"];
    if (branch) cloneArgs.push("--branch", branch);
    await git.clone(authUrl, repoDir, cloneArgs);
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
 * Pass branch to check a specific branch; omit for the default branch.
 */
export async function getRemoteCommitSha(
  repoUrl: string,
  branch?: string,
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

  const ref = branch || "HEAD";
  try {
    const res = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/commits/${ref}`,
      {headers},
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {sha?: string};
    return typeof data.sha === "string" ? data.sha : null;
  } catch {
    return null;
  }
}
