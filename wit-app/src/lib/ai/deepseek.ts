import {getTextClient} from "./providers";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Call the active text AI chat completion (non-streaming).
 * The provider and model are resolved from environment variables:
 *   TEXT_AI_PROVIDER=deepseek|ryc
 */
export async function chat(
  messages: ChatMessage[],
  options?: {temperature?: number},
) {
  const {client, model, provider} = getTextClient();

  // reasoner 系列模型不支持 temperature 参数
  const isReasoner =
    model.includes("reasoner") || model.includes("thinking");
  const temperature = isReasoner
    ? undefined
    : (options?.temperature ?? 0.3);

  // ========== DEBUG LOGGING (START) ==========
  console.log("================ TEXT AI REQUEST ================");
  console.log("Provider:", provider, "| Model:", model);
  console.log(JSON.stringify(messages, null, 2));
  console.log("=================================================");
  // ========== DEBUG LOGGING (END) ==========

  const rawResponse = await client.chat.completions.create(
    temperature !== undefined
      ? {model, messages, temperature, stream: false}
      : {model, messages, stream: false},
  );

  // Some OpenAI-compatible providers (e.g. RYC) return the entire response
  // body as a JSON *string* rather than a parsed object, bypassing the SDK's
  // built-in parser. Normalise here before accessing `.choices`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const response: any =
    typeof rawResponse === "string"
      ? (() => {
          try {
            return JSON.parse(rawResponse as string);
          } catch {
            return rawResponse;
          }
        })()
      : rawResponse;

  if (!response.choices || response.choices.length === 0) {
    console.error(
      "================ TEXT AI UNEXPECTED RESPONSE ================",
    );
    console.error(JSON.stringify(response, null, 2));
    console.error("=============================================================");
    throw new Error(
      `AI provider returned no choices. Raw response: ${JSON.stringify(response)}`,
    );
  }

  const rawContent: string = response.choices[0]?.message?.content ?? "";

  // ========== DEBUG LOGGING (START) ==========
  console.log("================ TEXT AI RESPONSE ===============");
  console.log(rawContent);
  console.log("=================================================");
  // ========== DEBUG LOGGING (END) ==========

  return rawContent;
}

/**
 * Call the active text AI chat completion with streaming.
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
        const {client, model} = getTextClient();
        const isReasoner =
          model.includes("reasoner") || model.includes("thinking");
        const temperature = isReasoner
          ? undefined
          : (options?.temperature ?? 0.3);

        const response = await client.chat.completions.create(
          temperature !== undefined
            ? {model, messages, temperature, stream: true}
            : {model, messages, stream: true},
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
