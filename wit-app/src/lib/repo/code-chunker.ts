/**
 * 源码符号级切块器。
 *
 * 优先使用 web-tree-sitter 按语法节点（函数/类/方法/接口/类型等）切块，
 * 这样每个 chunk 都是一个语义完整的符号，便于向量检索精准定位；
 * 当某语言无语法、tree-sitter 初始化失败或解析异常时，回退到基于正则/行的粗切块。
 *
 * 设计要点：
 * - Parser / Language 全部惰性初始化并缓存（wasm 加载较重）。
 * - 单 chunk 超过 MAX_CHUNK_CHARS 时按滑动窗口二次切分，仍保留符号名。
 * - 未被任何符号覆盖的顶层区域（import / 顶层常量 / 配置）按“块”兜底收集，避免遗漏。
 */

import path from "path";
import {createRequire} from "module";

export interface SymbolChunk {
  symbolName: string | null;
  /** function | class | method | interface | type | block */
  symbolKind: string;
  /** 1-based 起始行 */
  startLine: number;
  /** 1-based 结束行 */
  endLine: number;
  text: string;
}

const MAX_CHUNK_CHARS = 2400;
const MIN_CHUNK_CHARS = 40;
const MAX_FILE_BYTES = 200_000;

// 扩展名 → tree-sitter-wasms 语法文件名（不含 .wasm）
const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  go: "go",
  rs: "rust",
  java: "java",
  rb: "ruby",
  php: "php",
  cs: "c_sharp",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  c: "c",
  h: "c",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  scala: "scala",
  lua: "lua",
  vue: "vue",
  css: "css",
  scss: "css",
};

/** 判定为“定义节点”的类型（跨语言并集）。命中即作为一个符号 chunk。 */
const DEFINITION_TYPES = new Set([
  // JS / TS
  "function_declaration",
  "generator_function_declaration",
  "method_definition",
  "class_declaration",
  "abstract_class_declaration",
  "interface_declaration",
  "type_alias_declaration",
  "enum_declaration",
  "lexical_declaration",
  "variable_declaration",
  "public_field_definition",
  // Python
  "function_definition",
  "class_definition",
  "decorated_definition",
  // Go
  "type_declaration",
  "method_declaration",
  // Rust
  "function_item",
  "struct_item",
  "enum_item",
  "trait_item",
  "impl_item",
  "mod_item",
  // Java / C# / C++
  "class_specifier",
  "struct_specifier",
  "constructor_declaration",
]);

/** 容器类型：内部方法值得单独成块（当整体过大时）。 */
const CONTAINER_TYPES = new Set([
  "class_declaration",
  "abstract_class_declaration",
  "class_definition",
  "class_specifier",
  "impl_item",
  "trait_item",
]);

const SYMBOL_KIND_BY_TYPE: Record<string, string> = {
  function_declaration: "function",
  generator_function_declaration: "function",
  function_definition: "function",
  function_item: "function",
  arrow_function: "function",
  method_definition: "method",
  method_declaration: "method",
  constructor_declaration: "method",
  class_declaration: "class",
  abstract_class_declaration: "class",
  class_definition: "class",
  class_specifier: "class",
  struct_item: "class",
  struct_specifier: "class",
  impl_item: "class",
  trait_item: "interface",
  interface_declaration: "interface",
  type_alias_declaration: "type",
  type_declaration: "type",
  enum_declaration: "type",
  enum_item: "type",
  mod_item: "module",
  lexical_declaration: "const",
  variable_declaration: "const",
  public_field_definition: "field",
};

// ── tree-sitter 惰性初始化 ──────────────────────────────

type TS = typeof import("web-tree-sitter");
let tsModulePromise: Promise<TS | null> | null = null;
const languageCache = new Map<string, unknown>();
let parserSingleton: unknown = null;
let treeSitterBroken = false;

function resolvePaths(): {webTsDir: string; wasmsOutDir: string} | null {
  try {
    const req = createRequire(import.meta.url);
    const webTsDir = path.dirname(req.resolve("web-tree-sitter"));
    const wasmsOutDir = path.join(
      path.dirname(req.resolve("tree-sitter-wasms/package.json")),
      "out",
    );
    return {webTsDir, wasmsOutDir};
  } catch {
    return null;
  }
}

async function getTreeSitter(): Promise<TS | null> {
  if (treeSitterBroken) return null;
  if (!tsModulePromise) {
    tsModulePromise = (async () => {
      const paths = resolvePaths();
      if (!paths) {
        treeSitterBroken = true;
        return null;
      }
      try {
        const mod = (await import("web-tree-sitter")) as TS;
        await mod.Parser.init({
          locateFile: (name: string) => path.join(paths.webTsDir, name),
        });
        return mod;
      } catch (err) {
        console.warn("[code-chunker] tree-sitter init failed, using fallback:", err);
        treeSitterBroken = true;
        return null;
      }
    })();
  }
  return tsModulePromise;
}

async function loadLanguage(langName: string): Promise<unknown | null> {
  if (languageCache.has(langName)) return languageCache.get(langName)!;
  const ts = await getTreeSitter();
  if (!ts) return null;
  const paths = resolvePaths();
  if (!paths) return null;
  try {
    const wasmPath = path.join(paths.wasmsOutDir, `tree-sitter-${langName}.wasm`);
    const lang = await ts.Language.load(wasmPath);
    languageCache.set(langName, lang);
    return lang;
  } catch (err) {
    console.warn(`[code-chunker] load grammar "${langName}" failed:`, err);
    languageCache.set(langName, null);
    return null;
  }
}

export function detectLanguage(filePath: string): string | null {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  return LANGUAGE_BY_EXT[ext] ?? null;
}

// ── 公共入口 ────────────────────────────────────────────

/**
 * 把单个源文件切成符号级 chunk。tree-sitter 不可用时回退到行级切块。
 */
export async function chunkSourceFile(
  filePath: string,
  content: string,
): Promise<SymbolChunk[]> {
  if (!content || content.length > MAX_FILE_BYTES) {
    return content ? fallbackChunk(content) : [];
  }

  const langName = detectLanguage(filePath);
  if (langName) {
    try {
      const viaTs = await chunkWithTreeSitter(content, langName);
      if (viaTs && viaTs.length > 0) return viaTs;
    } catch (err) {
      console.warn(`[code-chunker] parse failed for ${filePath}:`, err);
    }
  }
  return fallbackChunk(content);
}

// ── tree-sitter 切块 ────────────────────────────────────

async function chunkWithTreeSitter(
  content: string,
  langName: string,
): Promise<SymbolChunk[] | null> {
  const ts = await getTreeSitter();
  if (!ts) return null;
  const lang = await loadLanguage(langName);
  if (!lang) return null;

  const parser = getParser(ts);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (parser as any).setLanguage(lang);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tree = (parser as any).parse(content);
  if (!tree) return null;

  const lines = content.split("\n");
  const chunks: SymbolChunk[] = [];
  const covered: Array<[number, number]> = []; // 已覆盖行区间（1-based, inclusive）

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const root = tree.rootNode as any;
  const topLevel = root.namedChildren ?? [];

  for (const node of topLevel) {
    collectFromNode(node, lines, chunks, covered);
  }

  // 兜底：收集未被覆盖的顶层区域（import / 顶层常量等）
  addUncoveredBlocks(lines, covered, chunks);

  // 按起始行排序，过滤过短块
  return chunks
    .filter((c) => c.text.trim().length >= MIN_CHUNK_CHARS)
    .sort((a, b) => a.startLine - b.startLine);
}

function getParser(ts: TS): unknown {
  if (!parserSingleton) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    parserSingleton = new (ts as any).Parser();
  }
  return parserSingleton;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function collectFromNode(
  node: any,
  lines: string[],
  chunks: SymbolChunk[],
  covered: Array<[number, number]>,
): void {
  let target = node;
  const type = node.type as string;

  // 展开 export / 装饰器包装，取内部真正的声明
  if (type === "export_statement" || type === "decorated_definition") {
    const inner = (node.namedChildren ?? []).find((c: any) =>
      DEFINITION_TYPES.has(c.type),
    );
    if (inner) target = inner;
  }

  const tType = target.type as string;
  if (!DEFINITION_TYPES.has(tType)) return;

  const startLine = node.startPosition.row + 1;
  const endLine = node.endPosition.row + 1;
  const text = node.text as string;
  const symbolName = extractSymbolName(target);
  const symbolKind = SYMBOL_KIND_BY_TYPE[tType] ?? "block";

  // 大容器（类/impl）：拆出方法 + 头部签名，避免超大块与检索噪声
  if (CONTAINER_TYPES.has(tType) && text.length > MAX_CHUNK_CHARS) {
    const body = target.childForFieldName?.("body") ?? findChildByType(target, "class_body");
    const methods: any[] = body
      ? (body.namedChildren ?? []).filter((c: any) =>
          ["method_definition", "method_declaration", "function_item", "public_field_definition", "constructor_declaration"].includes(
            c.type,
          ),
        )
      : [];

    // 头部签名（class 声明行 → body 起始）
    const headerEnd = body ? body.startPosition.row + 1 : startLine;
    pushChunk(chunks, lines, covered, {
      symbolName,
      symbolKind: "class",
      startLine,
      endLine: headerEnd,
    });

    for (const m of methods) {
      pushChunk(chunks, lines, covered, {
        symbolName: `${symbolName ?? ""}.${extractSymbolName(m) ?? "?"}`.replace(/^\./, ""),
        symbolKind: SYMBOL_KIND_BY_TYPE[m.type] ?? "method",
        startLine: m.startPosition.row + 1,
        endLine: m.endPosition.row + 1,
      });
    }
    return;
  }

  pushChunk(chunks, lines, covered, {symbolName, symbolKind, startLine, endLine});
}

function extractSymbolName(node: any): string | null {
  const named = node.childForFieldName?.("name");
  if (named?.text) return named.text as string;
  // lexical_declaration / variable_declaration：钻进 declarator 取 name
  const declarator = findChildByType(node, "variable_declarator");
  if (declarator) {
    const n = declarator.childForFieldName?.("name");
    if (n?.text) return n.text as string;
  }
  // 兜底：找最先出现的 identifier 类节点
  const id = findChildByType(
    node,
    "identifier",
    "type_identifier",
    "property_identifier",
    "field_identifier",
  );
  return id?.text ?? null;
}

function findChildByType(node: any, ...types: string[]): any | null {
  for (const c of node.namedChildren ?? []) {
    if (types.includes(c.type)) return c;
  }
  // 再下探一层
  for (const c of node.namedChildren ?? []) {
    for (const g of c.namedChildren ?? []) {
      if (types.includes(g.type)) return g;
    }
  }
  return null;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function pushChunk(
  chunks: SymbolChunk[],
  lines: string[],
  covered: Array<[number, number]>,
  meta: {symbolName: string | null; symbolKind: string; startLine: number; endLine: number},
): void {
  const {symbolName, symbolKind, startLine, endLine} = meta;
  covered.push([startLine, endLine]);
  const text = lines.slice(startLine - 1, endLine).join("\n");
  if (text.length <= MAX_CHUNK_CHARS) {
    chunks.push({symbolName, symbolKind, startLine, endLine, text});
    return;
  }
  // 过大：滑动窗口二次切分，行号按比例估算
  const subs = slidingWindow(text, MAX_CHUNK_CHARS, 200);
  const totalLines = endLine - startLine + 1;
  let acc = 0;
  for (const sub of subs) {
    const approxStart = startLine + Math.floor((acc / text.length) * totalLines);
    acc += sub.length;
    const approxEnd = startLine + Math.floor((acc / text.length) * totalLines);
    chunks.push({
      symbolName,
      symbolKind,
      startLine: approxStart,
      endLine: Math.min(endLine, approxEnd),
      text: sub,
    });
  }
}

function addUncoveredBlocks(
  lines: string[],
  covered: Array<[number, number]>,
  chunks: SymbolChunk[],
): void {
  const total = lines.length;
  const isCovered = new Array<boolean>(total + 2).fill(false);
  for (const [s, e] of covered) {
    for (let i = s; i <= e && i <= total; i++) isCovered[i] = true;
  }

  let blockStart = -1;
  for (let i = 1; i <= total; i++) {
    if (!isCovered[i] && lines[i - 1].trim().length > 0) {
      if (blockStart === -1) blockStart = i;
    } else if (blockStart !== -1) {
      emitBlock(lines, blockStart, i - 1, chunks);
      blockStart = -1;
    }
  }
  if (blockStart !== -1) emitBlock(lines, blockStart, total, chunks);
}

function emitBlock(
  lines: string[],
  startLine: number,
  endLine: number,
  chunks: SymbolChunk[],
): void {
  const text = lines.slice(startLine - 1, endLine).join("\n");
  if (text.trim().length < MIN_CHUNK_CHARS) return;
  if (text.length <= MAX_CHUNK_CHARS) {
    chunks.push({symbolName: null, symbolKind: "block", startLine, endLine, text});
    return;
  }
  const subs = slidingWindow(text, MAX_CHUNK_CHARS, 150);
  const totalLines = endLine - startLine + 1;
  let acc = 0;
  for (const sub of subs) {
    const approxStart = startLine + Math.floor((acc / text.length) * totalLines);
    acc += sub.length;
    const approxEnd = startLine + Math.floor((acc / text.length) * totalLines);
    chunks.push({
      symbolName: null,
      symbolKind: "block",
      startLine: approxStart,
      endLine: Math.min(endLine, approxEnd),
      text: sub,
    });
  }
}

// ── 正则/行级兜底 ───────────────────────────────────────

const BOUNDARY_RE =
  /^(export\s+)?(default\s+)?(public\s+|private\s+|protected\s+|static\s+|async\s+|abstract\s+)*(function|class|interface|type|enum|struct|trait|impl|def|fn|func|const|let|var)\b/;

function fallbackChunk(content: string): SymbolChunk[] {
  const lines = content.split("\n");
  const chunks: SymbolChunk[] = [];
  let start = 0; // 0-based

  for (let i = 0; i < lines.length; i++) {
    if (BOUNDARY_RE.test(lines[i]) && i > start) {
      addFallbackBlock(lines, start, i - 1, chunks);
      start = i;
    }
  }
  addFallbackBlock(lines, start, lines.length - 1, chunks);

  return chunks.filter((c) => c.text.trim().length >= MIN_CHUNK_CHARS);
}

function addFallbackBlock(
  lines: string[],
  start: number,
  end: number,
  chunks: SymbolChunk[],
): void {
  const text = lines.slice(start, end + 1).join("\n");
  if (text.trim().length < MIN_CHUNK_CHARS) return;
  const symbolName = guessNameFromLine(lines[start] ?? "");
  if (text.length <= MAX_CHUNK_CHARS) {
    chunks.push({
      symbolName,
      symbolKind: "block",
      startLine: start + 1,
      endLine: end + 1,
      text,
    });
    return;
  }
  const subs = slidingWindow(text, MAX_CHUNK_CHARS, 150);
  const totalLines = end - start + 1;
  let acc = 0;
  for (const sub of subs) {
    const approxStart = start + 1 + Math.floor((acc / text.length) * totalLines);
    acc += sub.length;
    const approxEnd = start + 1 + Math.floor((acc / text.length) * totalLines);
    chunks.push({
      symbolName,
      symbolKind: "block",
      startLine: approxStart,
      endLine: Math.min(end + 1, approxEnd),
      text: sub,
    });
  }
}

function guessNameFromLine(line: string): string | null {
  const m = line.match(
    /\b(?:function|class|interface|type|enum|struct|trait|def|fn|func|const|let|var)\s+([A-Za-z_$][\w$]*)/,
  );
  return m?.[1] ?? null;
}

function slidingWindow(text: string, size: number, overlap: number): string[] {
  if (text.length <= size) return [text];
  const out: string[] = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + size, text.length);
    out.push(text.slice(start, end));
    if (end >= text.length) break;
    start += size - overlap;
  }
  return out;
}
