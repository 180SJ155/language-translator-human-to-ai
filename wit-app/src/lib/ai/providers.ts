import OpenAI from "openai";

/**
 * 支持的文本 AI 服务商
 * - deepseek : DeepSeek 官方 API
 * - ryc      : RYC 统一网关（qwen3.5-plus / kimi-k2.6 等）
 */
export type TextAIProvider = "deepseek" | "ryc";

/**
 * 支持的视觉 AI 服务商
 * - dashscope : 阿里云 DashScope（qwen-vl-max）
 * - ryc       : RYC 统一网关（kimi-k2.6）
 */
export type VisionAIProvider = "dashscope" | "ryc";

// ── 内部配置读取 ────────────────────────────────────────

function getRycClient(): OpenAI {
  const apiKey = process.env.RYC_API_KEY;
  if (!apiKey) {
    throw new Error("RYC_API_KEY 未配置，请在 .env 中设置该环境变量");
  }
  const baseURL =
    process.env.RYC_BASE_URL ||
    "https://alphc.rycservice.com:13580/rycapi/v1";
  return new OpenAI({apiKey, baseURL});
}

function getDeepSeekClient(): OpenAI {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    throw new Error("DEEPSEEK_API_KEY 未配置，请在 .env 中设置该环境变量");
  }
  return new OpenAI({
    apiKey,
    baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
  });
}

function getDashScopeClient(): OpenAI {
  const apiKey = process.env.DASHSCOPE_API_KEY;
  if (!apiKey) {
    throw new Error("DASHSCOPE_API_KEY 未配置，请在 .env 中设置该环境变量");
  }
  return new OpenAI({
    apiKey,
    baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  });
}

// ── 公开工厂函数 ────────────────────────────────────────

export interface TextClientConfig {
  client: OpenAI;
  model: string;
  provider: TextAIProvider;
}

export interface VisionClientConfig {
  client: OpenAI;
  model: string;
  provider: VisionAIProvider;
}

/**
 * 根据 TEXT_AI_PROVIDER 环境变量返回当前激活的文本模型配置。
 * 默认值：deepseek
 */
export function getTextClient(): TextClientConfig {
  const provider =
    (process.env.TEXT_AI_PROVIDER as TextAIProvider | undefined) ?? "deepseek";

  if (provider === "ryc") {
    return {
      client: getRycClient(),
      model: process.env.RYC_TEXT_MODEL || "qwen3.5-plus",
      provider: "ryc",
    };
  }

  // deepseek（默认）
  return {
    client: getDeepSeekClient(),
    model: process.env.DEEPSEEK_MODEL || "deepseek-chat",
    provider: "deepseek",
  };
}

// ── Embedding 客户端 ─────────────────────────────────

export interface EmbeddingClientConfig {
  client: OpenAI;
  model: string;
}

/**
 * 根据 EMBEDDING_PROVIDER 环境变量返回 embedding 模型配置。
 * 默认使用 DashScope text-embedding-v3（1024 维，中文效果好，成本极低）。
 */
export function getEmbeddingClient(): EmbeddingClientConfig {
  const provider = process.env.EMBEDDING_PROVIDER ?? "dashscope";

  if (provider === "ryc") {
    return {
      client: getRycClient(),
      model: process.env.EMBEDDING_MODEL || "text-embedding-v3",
    };
  }

  if (provider === "deepseek") {
    return {
      client: getDeepSeekClient(),
      model: process.env.EMBEDDING_MODEL || "text-embedding-v3",
    };
  }

  // dashscope (default)
  return {
    client: getDashScopeClient(),
    model: process.env.EMBEDDING_MODEL || "text-embedding-v3",
  };
}

/**
 * 根据 VISION_AI_PROVIDER 环境变量返回当前激活的视觉模型配置。
 * 默认值：dashscope
 */
export function getVisionClient(): VisionClientConfig {
  const provider =
    (process.env.VISION_AI_PROVIDER as VisionAIProvider | undefined) ??
    "dashscope";

  if (provider === "ryc") {
    return {
      client: getRycClient(),
      model: process.env.RYC_VISION_MODEL || "kimi-k2.6",
      provider: "ryc",
    };
  }

  // dashscope（默认）
  return {
    client: getDashScopeClient(),
    model: "qwen-vl-max",
    provider: "dashscope",
  };
}
