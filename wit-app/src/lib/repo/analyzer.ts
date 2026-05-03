import { chat } from "@/lib/ai/deepseek";
import type { IndexResult } from "./indexer";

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
