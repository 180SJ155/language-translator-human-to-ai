import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY!,
  baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
});

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";

/**
 * Call DeepSeek chat completion (non-streaming).
 */
export async function chat(
  messages: ChatMessage[],
  options?: {temperature?: number},
) {
  const temperature = MODEL.includes("reasoner")
    ? undefined
    : (options?.temperature ?? 0.3);

  // ========== DEBUG LOGGING (START) ==========
  console.log("================ DEEPSEEK API REQUEST ================");
  console.log("Model:", MODEL);
  console.log(JSON.stringify(messages, null, 2));
  console.log("======================================================");
  // ========== DEBUG LOGGING (END) ==========

  const response = await client.chat.completions.create(
    temperature !== undefined
      ? {model: MODEL, messages, temperature, stream: false}
      : {model: MODEL, messages, stream: false},
  );

  const rawContent = response.choices[0]?.message?.content ?? "";

  // ========== DEBUG LOGGING (START) ==========
  console.log("================ DEEPSEEK API RESPONSE ===============");
  console.log(rawContent);
  console.log("======================================================");
  // ========== DEBUG LOGGING (END) ==========

  return rawContent;
}

/**
 * Call DeepSeek chat completion with streaming.
 * Returns a ReadableStream of SSE-formatted chunks.
 */
export function chatStream(
  messages: ChatMessage[],
  options?: {temperature?: number},
) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const temperature = MODEL.includes("reasoner")
          ? undefined
          : (options?.temperature ?? 0.3);
        const response = await client.chat.completions.create(
          temperature !== undefined
            ? {model: MODEL, messages, temperature, stream: true}
            : {model: MODEL, messages, stream: true},
        );

        for await (const chunk of response) {
          const content = chunk.choices[0]?.delta?.content;
          if (content) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({content})}\n\n`),
            );
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (error) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({error: String(error)})}\n\n`),
        );
        controller.close();
      }
    },
  });

  return stream;
}

export default client;
