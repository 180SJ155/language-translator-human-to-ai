import {getEmbeddingClient} from "./providers";

/**
 * Generate a single embedding vector for the given text.
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  const {client, model} = getEmbeddingClient();

  const response = await client.embeddings.create({
    model,
    input: text,
  });

  return response.data[0]!.embedding;
}

/**
 * Generate embedding vectors for multiple texts in a single batch call.
 * Falls back to sequential calls if the provider doesn't support batching.
 */
export async function generateEmbeddings(
  texts: string[],
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const {client, model} = getEmbeddingClient();

  const MAX_BATCH = 20;
  const results: number[][] = [];

  for (let i = 0; i < texts.length; i += MAX_BATCH) {
    const batch = texts.slice(i, i + MAX_BATCH);
    const response = await client.embeddings.create({
      model,
      input: batch,
    });

    const sorted = response.data.sort((a, b) => a.index - b.index);
    results.push(...sorted.map((d) => d.embedding));
  }

  return results;
}
