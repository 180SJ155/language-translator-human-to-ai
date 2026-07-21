import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

const witUrl = config.wit.baseUrl;

function apiUrl(p: string): string {
  return `${witUrl}${p}`;
}

export interface FetchedPrototype {
  id: string;
  title: string;
  version: number;
  framework: string;
  /** 相对于 workDir 的路径，例如 `.wit/prototypes/abc.html` */
  filePath: string;
}

interface PrototypeSource {
  id: string;
  title: string;
  framework: string;
  version: number;
  status: string;
  source: string;
  previewToken: string;
}

/**
 * 把任务关联的原型 source 拉到本地 workDir/.wit/prototypes/{id}.html，
 * 让 Cursor/Claude Code agent 通过 `cat` 按需阅读（不塞进 prompt）。
 *
 * - 不存在 prototypeIds 时直接返回空数组（不阻塞 loop）
 * - 单个失败不中断整体，记录 warn 后跳过（loop 仍能跑，只是少了某条参考）
 * - 自动给 workDir/.gitignore 加 `.wit/` 条目，避免提交 AI 临时参考
 */
export async function preparePrototypes(
  prototypeIds: string[],
  workDir: string,
): Promise<FetchedPrototype[]> {
  if (!prototypeIds || prototypeIds.length === 0) return [];

  const dir = path.join(workDir, ".wit", "prototypes");
  await fs.mkdir(dir, { recursive: true });
  await ensureGitignoreWit(workDir);

  const result: FetchedPrototype[] = [];
  for (const id of prototypeIds) {
    try {
      const proto = await fetchPrototype(id);
      if (!proto) continue;
      const fileName = `${id}.html`;
      const abs = path.join(dir, fileName);
      await fs.writeFile(abs, proto.source ?? "", "utf8");
      result.push({
        id: proto.id,
        title: proto.title,
        version: proto.version,
        framework: proto.framework,
        filePath: `.wit/prototypes/${fileName}`,
      });
      console.log(
        `[prototype-fetcher] 拉取 ${proto.title} v${proto.version} → ${abs} (${proto.source?.length ?? 0} chars)`,
      );
    } catch (err) {
      console.warn(
        `[prototype-fetcher] 拉取原型 ${id} 失败，跳过: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
  return result;
}

async function fetchPrototype(id: string): Promise<PrototypeSource | null> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.wit.token) headers.Authorization = `Bearer ${config.wit.token}`;

  const resp = await fetch(apiUrl(`/api/scheduler/prototypes/${id}`), { headers });
  if (!resp.ok) {
    throw new Error(`WIT API ${resp.status} ${resp.statusText}`);
  }
  return (await resp.json()) as PrototypeSource;
}

/**
 * 给 workDir/.gitignore 追加 `.wit/` 条目（幂等：已存在则不写）。
 *
 * 不存在 .gitignore 时创建一个最小文件（不假设仓库根目录）。
 */
async function ensureGitignoreWit(workDir: string): Promise<void> {
  const gitignorePath = path.join(workDir, ".gitignore");
  const target = ".wit/";
  try {
    const raw = await fs.readFile(gitignorePath, "utf8");
    const lines = raw.split(/\r?\n/);
    if (lines.some((l) => l.trim() === target)) return;
    const next = raw.endsWith("\n") ? `${raw}${target}\n` : `${raw}\n${target}\n`;
    await fs.writeFile(gitignorePath, next, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      await fs.writeFile(gitignorePath, `${target}\n`, "utf8");
    } else {
      throw err;
    }
  }
}
