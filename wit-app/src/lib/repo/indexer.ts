import path from "path";
import fs from "fs/promises";
import fg from "fast-glob";

const IGNORE_PATTERNS = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/.next/**",
  "**/__pycache__/**",
  "**/*.min.js",
  "**/*.min.css",
  "**/pnpm-lock.yaml",
  "**/yarn.lock",
  "**/package-lock.json",
  "**/*.png",
  "**/*.jpg",
  "**/*.jpeg",
  "**/*.gif",
  "**/*.svg",
  "**/*.ico",
  "**/*.woff",
  "**/*.woff2",
  "**/*.ttf",
  "**/*.eot",
  "**/*.zip",
  "**/*.tar.gz",
  "**/*.map",
];

const KEY_FILE_NAMES = new Set([
  "README.md",
  "README.mdx",
  "README.rst",
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "composer.json",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  ".env.example",
  "tsconfig.json",
  "vite.config.ts",
  "vite.config.js",
  "next.config.ts",
  "next.config.js",
  "tailwind.config.ts",
  "tailwind.config.js",
]);

// Extra entry files to read for specific tech stacks
const KEY_FILE_PATTERNS = [
  /^src\/index\.(ts|tsx|js|jsx)$/,
  /^src\/main\.(ts|tsx|js|jsx|py)$/,
  /^src\/app\.(ts|tsx|js|jsx)$/,
  /^app\/(layout|page)\.(ts|tsx)$/,
  /^src\/app\/(layout|page)\.(ts|tsx)$/,
  /^main\.py$/,
  /^app\.py$/,
];

export interface KeyFile {
  path: string;
  /** Already-truncated snippet, max 8 K chars */
  content: string;
}

export interface IndexResult {
  /** Flat list of all repo files (relative paths, forward slashes) */
  fileList: string[];
  /** Human-readable tree string */
  tree: string;
  /** Concatenated content of key files, capped at 50K chars (kept for backward compat) */
  keyFileContents: string;
  /** Structured key-file entries for chunked / phased analysis */
  keyFiles: KeyFile[];
}

export async function indexRepo(repoDir: string): Promise<IndexResult> {
  const rawFiles = await fg("**/*", {
    cwd: repoDir,
    ignore: IGNORE_PATTERNS,
    onlyFiles: true,
    followSymbolicLinks: false,
  });

  // Normalize to forward slashes and sort
  const fileList = rawFiles.map((f) => f.replace(/\\/g, "/")).sort();

  // Build compact tree (directory lines + file lines)
  const tree = buildTree(fileList);

  // Identify key files
  const keyFiles = fileList.filter((f) => {
    const base = path.basename(f);
    if (KEY_FILE_NAMES.has(base)) return true;
    return KEY_FILE_PATTERNS.some((re) => re.test(f));
  });

  // Read key files (cap: 8K per file, 50K total)
  const MAX_TOTAL = 50_000;
  const MAX_PER_FILE = 8_000;
  let total = 0;
  const parts: string[] = [];
  const keyFileEntries: KeyFile[] = [];

  for (const file of keyFiles) {
    if (total >= MAX_TOTAL) break;
    try {
      const raw = await fs.readFile(path.join(repoDir, file), "utf-8");
      const content = raw.slice(0, MAX_PER_FILE);
      const snippet =
        content.length < raw.length
          ? content + "\n... (truncated)"
          : content;
      parts.push(`### ${file}\n\`\`\`\n${snippet}\n\`\`\``);
      keyFileEntries.push({ path: file, content: snippet });
      total += snippet.length;
    } catch {
      // skip unreadable files
    }
  }

  return {
    fileList,
    tree,
    keyFileContents: parts.join("\n\n"),
    keyFiles: keyFileEntries,
  };
}

function buildTree(files: string[]): string {
  const MAX_FILES = 300;
  const limited = files.length > MAX_FILES ? files.slice(0, MAX_FILES) : files;

  // Collect all directory paths
  const dirs = new Set<string>();
  for (const f of limited) {
    const segments = f.split("/");
    for (let i = 1; i < segments.length; i++) {
      dirs.add(segments.slice(0, i).join("/"));
    }
  }

  // Merge and sort directories + files
  const entries: { p: string; isDir: boolean }[] = [
    ...Array.from(dirs).map((p) => ({ p, isDir: true })),
    ...limited.map((p) => ({ p, isDir: false })),
  ].sort((a, b) => a.p.localeCompare(b.p));

  const lines: string[] = [];
  for (const { p, isDir } of entries) {
    const depth = p.split("/").length - 1;
    const indent = "  ".repeat(depth);
    const name = path.basename(p);
    lines.push(`${indent}${isDir ? `${name}/` : name}`);
  }

  if (files.length > MAX_FILES) {
    lines.push(`... (${files.length - MAX_FILES} more files not shown)`);
  }

  return lines.join("\n");
}
