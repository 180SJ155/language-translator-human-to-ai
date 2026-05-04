import OpenAI from "openai";

// ── 错误类型 ────────────────────────────────────────────

/**
 * 视觉分析错误类型：
 * - "config"   : API Key / 鉴权 / 配额相关，说明配置有问题
 * - "network"  : 网络超时或连接中断
 * - "model"    : 模型侧返回错误（如输入格式不对）
 * - "system"   : 代码逻辑错误或未预期异常
 */
export type VisionErrorKind = "config" | "network" | "model" | "system";

export class VisionError extends Error {
  readonly kind: VisionErrorKind;
  readonly statusCode?: number;
  readonly rawMessage?: string;

  constructor(
    kind: VisionErrorKind,
    message: string,
    options?: {statusCode?: number; rawMessage?: string; cause?: unknown},
  ) {
    super(message);
    this.name = "VisionError";
    this.kind = kind;
    this.statusCode = options?.statusCode;
    this.rawMessage = options?.rawMessage;
    if (options?.cause) {
      this.cause = options.cause;
    }
  }

  /** 用于 API 响应中返回的结构化错误信息 */
  toJSON() {
    return {
      error: this.message,
      kind: this.kind,
      ...(this.statusCode != null && {statusCode: this.statusCode}),
      ...(this.rawMessage && {rawMessage: this.rawMessage}),
    };
  }
}

// ── DashScope 客户端 ────────────────────────────────────

function createDashScopeClient() {
  const apiKey = process.env.DASHSCOPE_API_KEY;
  if (!apiKey) {
    throw new VisionError(
      "config",
      "DASHSCOPE_API_KEY 未配置，请在 .env 中设置该环境变量",
    );
  }
  return new OpenAI({
    apiKey,
    baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  });
}

// ── 核心分析函数 ────────────────────────────────────────

export interface VisionAnalysisResult {
  description: string;
  /** 是否成功 */
  ok: true;
}

/**
 * 调用 Qwen-VL-Max 对图片 URL 进行视觉分析。
 *
 * @param imageUrl  图片的公开访问 URL（Supabase Storage 公开链接）
 * @param context   可选的提示上下文，告知 AI 图片用途
 * @throws VisionError  区分配置错误 / 网络错误 / 模型错误 / 系统错误
 */
export async function analyzeImage(
  imageUrl: string,
  context?: string,
): Promise<VisionAnalysisResult> {
  let client: OpenAI;
  try {
    client = createDashScopeClient();
  } catch (e) {
    // re-throw config error directly
    throw e;
  }

  const systemPrompt = `你是一个专业的 UI/UX 需求解析助手。
用户会给你提供产品需求相关的截图（原型图、参考图、流程图等），请你：
1. 识别图片类型（原型图 / 参考设计图 / 流程图 / 表格 / 其他）
2. 详细描述图片中的界面元素、布局结构、交互逻辑
3. 提取对产品需求理解有帮助的关键信息点
4. 如有文字内容，完整转录

返回格式为 JSON：
{
  "imageType": "图片类型",
  "elements": ["识别到的关键元素列表"],
  "layoutDescription": "布局和结构描述",
  "keyInsights": ["对需求理解有用的关键点"],
  "rawText": "图片中的文字内容（如有）",
  "summary": "一段综合性的描述（100字以内）"
}`;

  const userContent: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
    {
      type: "image_url",
      image_url: {url: imageUrl, detail: "high"},
    },
    {
      type: "text",
      text: context
        ? `请分析这张图片，背景信息：${context}`
        : "请分析这张图片的内容和结构。",
    },
  ];

  try {
    const response = await client.chat.completions.create({
      model: "qwen-vl-max",
      messages: [
        {role: "system", content: systemPrompt},
        {role: "user", content: userContent},
      ],
      max_tokens: 1500,
    });

    const raw = response.choices[0]?.message?.content ?? "";
    if (!raw) {
      throw new VisionError("model", "模型返回了空响应", {rawMessage: raw});
    }

    // 尝试解析 JSON，降级为纯文本描述
    let description: string;
    try {
      const jsonMatch =
        raw.match(/```json\s*([\s\S]*?)\s*```/) || raw.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(
        jsonMatch ? (jsonMatch[1] ?? jsonMatch[0]) : raw,
      );
      description = parsed.summary
        ? `${parsed.summary}\n\n**元素识别**：${(parsed.elements as string[])?.join("、") ?? ""}\n\n**布局描述**：${parsed.layoutDescription ?? ""}\n\n**关键信息**：${(parsed.keyInsights as string[])?.join("；") ?? ""}`
        : raw;
    } catch {
      // JSON 解析失败时直接使用原始文本
      description = raw;
    }

    return {ok: true, description};
  } catch (err) {
    if (err instanceof VisionError) throw err;

    // OpenAI SDK 抛出的 APIError
    if (err instanceof OpenAI.APIError) {
      const status = err.status;
      const rawMsg = err.message;

      if (status === 401 || status === 403) {
        throw new VisionError(
          "config",
          "Qwen-VL 鉴权失败：DASHSCOPE_API_KEY 无效或已过期，请检查配置",
          {statusCode: status, rawMessage: rawMsg},
        );
      }
      if (status === 429) {
        throw new VisionError(
          "config",
          "Qwen-VL 请求超出配额限制，请检查 DashScope 账户余额或调用频率",
          {statusCode: status, rawMessage: rawMsg},
        );
      }
      if (status === 400) {
        throw new VisionError(
          "model",
          `Qwen-VL 拒绝了请求参数（HTTP 400）：${rawMsg}`,
          {statusCode: status, rawMessage: rawMsg},
        );
      }
      if (status != null && status >= 500) {
        throw new VisionError(
          "model",
          `Qwen-VL 服务端错误（HTTP ${status}），请稍后重试`,
          {statusCode: status, rawMessage: rawMsg},
        );
      }
      // 网络层错误（无 status）
      throw new VisionError("network", `调用 Qwen-VL 时网络错误：${rawMsg}`, {
        rawMessage: rawMsg,
        cause: err,
      });
    }

    // 其他未知错误（代码 bug、类型错误等）
    const msg = err instanceof Error ? err.message : String(err);
    throw new VisionError("system", `视觉分析模块内部错误：${msg}`, {
      cause: err,
    });
  }
}

/** 判断 MIME 类型是否为图片 */
export function isImageMimeType(mimeType: string): boolean {
  return /^image\/(jpeg|jpg|png|gif|webp|bmp|tiff)$/i.test(mimeType);
}
