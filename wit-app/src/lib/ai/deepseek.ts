import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY!,
  baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
});

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Call DeepSeek chat completion (non-streaming).
 */
export async function chat(
  messages: ChatMessage[],
  options?: {temperature?: number},
) {
  const response = await client.chat.completions.create({
    model: "deepseek-reasoner",
    messages,
    temperature: options?.temperature ?? 0.3,
  });
  return response.choices[0]?.message?.content ?? "";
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
        const response = await client.chat.completions.create({
          model: "deepseek-reasoner",
          messages,
          temperature: options?.temperature ?? 0.3,
          stream: true,
        });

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
