import simpleGit, { SimpleGit } from "simple-git";
import path from "path";
import fs from "fs";
import { config } from "./config.js";

export async function ensureRepo(
  targetDir: string,
  repoUrl?: string | null,
): Promise<void> {
  if (fs.existsSync(targetDir)) return;

  if (!repoUrl) {
    throw new Error(`目录不存在且无 repoUrl，无法自动克隆: ${targetDir}`);
  }

  console.log(`[git] 目录不存在，自动克隆: ${repoUrl} → ${targetDir}`);
  await simpleGit().clone(repoUrl, targetDir);
  console.log(`[git] 克隆完成`);
}

export async function checkoutNewBranch(
  repoDir: string,
  branchName: string,
): Promise<void> {
  const git: SimpleGit = simpleGit(repoDir);

  const branches = await git.branchLocal();
  if (branches.all.includes(branchName)) {
    await git.checkout(branchName);
  } else {
    await git.checkoutLocalBranch(branchName);
  }
}

export async function commitAll(
  repoDir: string,
  message: string,
): Promise<string> {
  const git: SimpleGit = simpleGit(repoDir);

  await git.add("-A");

  const status = await git.status();
  if (status.staged.length === 0 && status.files.length === 0) {
    return "";
  }

  const result = await git.commit(message);
  return result.commit || "";
}

export async function getDiff(
  repoDir: string,
  branchName: string,
): Promise<string> {
  const git: SimpleGit = simpleGit(repoDir);

  const defaultBranch = await getDefaultBranch(git);
  const diff = await git.diff([`${defaultBranch}...${branchName}`]);
  return diff;
}

export async function pushBranch(
  repoDir: string,
  branchName: string,
): Promise<void> {
  if (!config.git.autoPush) return;

  const git: SimpleGit = simpleGit(repoDir);
  await git.push("origin", branchName, ["--set-upstream"]);
}

export async function createWorktree(
  repoDir: string,
  branchName: string,
): Promise<string> {
  const git: SimpleGit = simpleGit(repoDir);
  const worktreePath = path.join(repoDir, ".git", "worktrees-wit", branchName.replace(/\//g, "-"));

  try {
    await git.raw(["worktree", "add", worktreePath, "-b", branchName]);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("already exists")) {
      await git.raw(["worktree", "add", worktreePath, branchName]);
    } else {
      throw e;
    }
  }

  return worktreePath;
}

export async function removeWorktree(
  repoDir: string,
  worktreePath: string,
): Promise<void> {
  const git: SimpleGit = simpleGit(repoDir);
  try {
    await git.raw(["worktree", "remove", worktreePath, "--force"]);
  } catch {
    // Ignore cleanup errors
  }
}

async function getDefaultBranch(git: SimpleGit): Promise<string> {
  try {
    const result = await git.raw(["symbolic-ref", "refs/remotes/origin/HEAD"]);
    return result.trim().replace("refs/remotes/origin/", "");
  } catch {
    const branches = await git.branchLocal();
    if (branches.all.includes("main")) return "main";
    if (branches.all.includes("master")) return "master";
    return branches.current;
  }
}

/**
 * 从 repoUrl 推导本地目录名（取 URL 最后一段，去掉 .git 后缀）
 * 例如 http://sc.ztftx.cn/gitlab/NM/vsp/ruoyi-base-ui.git → ruoyi-base-ui
 * 兜底用 projectName
 */
export function resolveProjectDir(
  projectName: string,
  repoUrl?: string | null,
): string {
  if (repoUrl) {
    const dirName = repoUrl
      .replace(/\.git$/i, "")
      .split(/[/\\]/)
      .filter(Boolean)
      .pop();
    if (dirName) {
      return path.join(config.workspace.root, dirName);
    }
  }
  return path.join(config.workspace.root, projectName);
}
