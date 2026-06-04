import { chat } from "@/lib/ai/deepseek";
import type { IndexResult, KeyFile } from "./indexer";

// ---------------------------------------------------------------------------
// Phased-analysis constants
// ---------------------------------------------------------------------------

/** Max chars of file content per Phase-2 LLM call. */
const PHASE_CHUNK_SIZE = 15_000;

/** Content length above which phased analysis is preferred over single-pass. */
export const PHASED_THRESHOLD = 20_000;

export interface TechStackItem {
  name: string;
  role: string;
}

export interface CoreModule {
  name: string;
  path: string;
  responsibility: string;
}

export interface AnalysisReport {
  overview: string;
  techStack: TechStackItem[];
  directoryStructure: string;
  coreModules: CoreModule[];
  dataFlow: string;
  designPatterns: string[];
  readingGuide: string;
  keyInsights: string[];
}

const SYSTEM_PROMPT = `你是一名资深全栈工程师，擅长快速阅读和理解任意技术栈的项目源码。
你的任务是基于提供的项目文件列表和关键文件内容，生成一份完整的项目分析报告。

要求：
1. 严格基于文件内容进行分析，不得凭空推断
2. 如果某项信息无法从文件中确认，明确标注"无法从源码确认"
3. 输出严格的 JSON 格式，不要有任何额外文字、markdown 代码块包裹或说明`;

export async function analyzeRepo(
  repoUrl: string,
  index: IndexResult,
  onProgress?: (step: string) => void,
): Promise<AnalysisReport> {
  onProgress?.("reading_files");

  const fileListText =
    index.fileList.length > 200
      ? index.fileList.slice(0, 200).join("\n") +
        `\n... 共 ${index.fileList.length} 个文件`
      : index.fileList.join("\n");

  const userContent = `## 项目地址
${repoUrl}

## 文件列表
\`\`\`
${fileListText}
\`\`\`

## 关键文件内容
${index.keyFileContents}

## 请严格输出以下 JSON 格式（不要包裹在代码块中）：
{
  "overview": "项目的一句话介绍（50字以内）",
  "techStack": [{ "name": "技术名", "role": "在项目中的作用" }],
  "directoryStructure": "目录结构说明，解释主要目录的用途（500字以内）",
  "coreModules": [{ "name": "模块名", "path": "文件或目录路径", "responsibility": "职责说明（50字以内）" }],
  "dataFlow": "数据流描述，从入口到输出的完整路径（300字以内）",
  "designPatterns": ["设计模式或架构模式1", "设计模式2"],
  "readingGuide": "建议新成员从哪些文件开始阅读，阅读顺序是什么（200字以内）",
  "keyInsights": ["值得关注的设计决策或技术亮点1", "值得关注的设计决策2"]
}`;

  onProgress?.("ai_analyzing");

  const raw = await chat(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ],
    { temperature: 0.1 },
  );

  // Parse — handle both raw JSON and ```json ... ``` wrapped
  const jsonMatch =
    raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/) ||
    raw.match(/(\{[\s\S]*\})/);
  const jsonStr = jsonMatch ? (jsonMatch[1] ?? jsonMatch[0]) : raw.trim();

  let report: AnalysisReport;
  try {
    report = JSON.parse(jsonStr) as AnalysisReport;
  } catch {
    // Fallback: wrap the raw text into a minimal report
    report = {
      overview: "分析完成（JSON 解析失败，原始内容已保留）",
      techStack: [],
      directoryStructure: raw.slice(0, 500),
      coreModules: [],
      dataFlow: "",
      designPatterns: [],
      readingGuide: "",
      keyInsights: [],
    };
  }

  return report;
}

// ---------------------------------------------------------------------------
// Phased analysis — splits work into 3 focused LLM calls
// ---------------------------------------------------------------------------

export interface PhasedProgress {
  phase: 1 | 2 | 3;
  /** Phase-2 only: 1-based index of the chunk being processed */
  chunkIndex?: number;
  /** Phase-2 only: total number of chunks */
  totalChunks?: number;
}

interface Phase1Result {
  overview: string;
  techStack: TechStackItem[];
  directoryStructure: string;
  designPatterns: string[];
}

interface Phase3Result {
  dataFlow: string;
  readingGuide: string;
  keyInsights: string[];
}

const PHASE1_SYSTEM = `你是一名资深全栈工程师，擅长快速阅读任意技术栈的项目源码。
任务：仅根据项目文件列表和目录树，输出第一阶段的结构化分析结果。
要求：
1. 严格基于文件路径推断，不得凭空捏造
2. 输出严格的 JSON 格式，不要包裹在代码块中，不要附加任何额外说明`;

const PHASE2_SYSTEM = `你是一名资深全栈工程师，擅长快速阅读任意技术栈的项目源码。
任务：根据提供的关键文件内容（部分批次），识别其中的核心模块并输出结构化列表。
要求：
1. 严格基于文件内容，不得凭空推断
2. 输出严格的 JSON 格式，不要包裹在代码块中，不要附加任何额外说明`;

const PHASE3_SYSTEM = `你是一名资深全栈工程师，擅长快速阅读任意技术栈的项目源码。
任务：根据前两阶段已完成的结构分析与模块列表，综合输出数据流、阅读指引和关键洞察。
要求：
1. 严格基于已有分析结果，不得凭空推断
2. 输出严格的 JSON 格式，不要包裹在代码块中，不要附加任何额外说明`;

/** Split an array of KeyFile into groups where total content length ≤ maxChunkSize. */
function chunkKeyFiles(keyFiles: KeyFile[], maxChunkSize: number): KeyFile[][] {
  const chunks: KeyFile[][] = [];
  let current: KeyFile[] = [];
  let currentSize = 0;

  for (const kf of keyFiles) {
    if (current.length > 0 && currentSize + kf.content.length > maxChunkSize) {
      chunks.push(current);
      current = [];
      currentSize = 0;
    }
    current.push(kf);
    currentSize += kf.content.length;
  }

  if (current.length > 0) chunks.push(current);
  return chunks;
}

/** Parse JSON from a raw LLM response, tolerating ```json ... ``` wrappers. */
function parseJson<T>(raw: string): T {
  const jsonMatch =
    raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/) ||
    raw.match(/(\{[\s\S]*\})/);
  const jsonStr = jsonMatch ? (jsonMatch[1] ?? jsonMatch[0]) : raw.trim();
  return JSON.parse(jsonStr) as T;
}

/**
 * Phased alternative to `analyzeRepo`.
 *
 * Splits the analysis into three focused LLM calls so that no single call
 * exceeds ~20 K chars of input, regardless of how large the repo is.
 *
 * Phase 1 — structural overview  (file list + tree, no file content)
 * Phase 2 — module deep-dive     (key files split into ≤15 K-char chunks)
 * Phase 3 — synthesis            (compact JSON from Phase 1+2 as context)
 */
export async function analyzeRepoPhased(
  repoUrl: string,
  index: IndexResult,
  onProgress?: (step: string, meta?: PhasedProgress) => void,
): Promise<AnalysisReport> {
  // ------------------------------------------------------------------
  // Phase 1: Structural overview from file list + tree only
  // ------------------------------------------------------------------
  onProgress?.("phase1_start", { phase: 1 });

  const fileListText =
    index.fileList.length > 200
      ? index.fileList.slice(0, 200).join("\n") +
        `\n... 共 ${index.fileList.length} 个文件`
      : index.fileList.join("\n");

  const phase1User = `## 项目地址
${repoUrl}

## 文件列表
\`\`\`
${fileListText}
\`\`\`

## 目录树
\`\`\`
${index.tree}
\`\`\`

## 请严格输出以下 JSON 格式（不要包裹在代码块中）：
{
  "overview": "项目的一句话介绍（50字以内）",
  "techStack": [{ "name": "技术名", "role": "在项目中的作用" }],
  "directoryStructure": "目录结构说明，解释主要目录的用途（500字以内）",
  "designPatterns": ["设计模式或架构模式1", "设计模式2"]
}`;

  const phase1Raw = await chat(
    [
      { role: "system", content: PHASE1_SYSTEM },
      { role: "user", content: phase1User },
    ],
    { temperature: 0.1 },
  );

  let phase1: Phase1Result;
  try {
    phase1 = parseJson<Phase1Result>(phase1Raw);
  } catch {
    phase1 = {
      overview: "无法从源码确认",
      techStack: [],
      directoryStructure: phase1Raw.slice(0, 500),
      designPatterns: [],
    };
  }

  // ------------------------------------------------------------------
  // Phase 2: Core module extraction — one LLM call per chunk of key files
  // ------------------------------------------------------------------
  const chunks = chunkKeyFiles(index.keyFiles, PHASE_CHUNK_SIZE);
  const totalChunks = chunks.length;
  const allModules: CoreModule[] = [];

  for (let i = 0; i < chunks.length; i++) {
    onProgress?.("phase2_chunk", { phase: 2, chunkIndex: i + 1, totalChunks });

    const chunkContent = chunks[i]!
      .map((kf) => `### ${kf.path}\n\`\`\`\n${kf.content}\n\`\`\``)
      .join("\n\n");

    const phase2User = `## 项目地址
${repoUrl}

## 关键文件内容（批次 ${i + 1}/${totalChunks}）
${chunkContent}

## 请严格输出以下 JSON 格式（不要包裹在代码块中）：
{
  "coreModules": [{ "name": "模块名", "path": "文件或目录路径", "responsibility": "职责说明（50字以内）" }]
}`;

    const phase2Raw = await chat(
      [
        { role: "system", content: PHASE2_SYSTEM },
        { role: "user", content: phase2User },
      ],
      { temperature: 0.1 },
    );

    try {
      const parsed = parseJson<{ coreModules: CoreModule[] }>(phase2Raw);
      if (Array.isArray(parsed.coreModules)) {
        allModules.push(...parsed.coreModules);
      }
    } catch {
      // skip unparseable chunks — partial results still useful
    }
  }

  // ------------------------------------------------------------------
  // Phase 3: Synthesis — data flow, reading guide, key insights
  // ------------------------------------------------------------------
  onProgress?.("phase3_start", { phase: 3 });

  const phase3User = `## 项目地址
${repoUrl}

## 第一阶段分析结果
${JSON.stringify(phase1, null, 2)}

## 识别到的核心模块
${JSON.stringify(allModules, null, 2)}

## 请严格输出以下 JSON 格式（不要包裹在代码块中）：
{
  "dataFlow": "数据流描述，从入口到输出的完整路径（300字以内）",
  "readingGuide": "建议新成员从哪些文件开始阅读，阅读顺序是什么（200字以内）",
  "keyInsights": ["值得关注的设计决策或技术亮点1", "值得关注的设计决策2"]
}`;

  const phase3Raw = await chat(
    [
      { role: "system", content: PHASE3_SYSTEM },
      { role: "user", content: phase3User },
    ],
    { temperature: 0.1 },
  );

  let phase3: Phase3Result;
  try {
    phase3 = parseJson<Phase3Result>(phase3Raw);
  } catch {
    phase3 = {
      dataFlow: "",
      readingGuide: "",
      keyInsights: [],
    };
  }

  onProgress?.("phase_done", { phase: 3 });

  return {
    overview: phase1.overview,
    techStack: phase1.techStack,
    directoryStructure: phase1.directoryStructure,
    designPatterns: phase1.designPatterns,
    coreModules: allModules,
    dataFlow: phase3.dataFlow,
    readingGuide: phase3.readingGuide,
    keyInsights: phase3.keyInsights,
  };
}
