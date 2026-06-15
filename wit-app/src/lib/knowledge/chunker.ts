/**
 * Smart text chunking service for knowledge base vectorization.
 * Supports different strategies per content type.
 */

export interface TextChunk {
  text: string;
  index: number;
}

const DEFAULT_CHUNK_SIZE = 800;
const DEFAULT_OVERLAP = 200;
const MIN_CHUNK_SIZE = 100;

/**
 * Split text into overlapping chunks using a sliding window.
 * Used as fallback and post-processing for all strategies.
 */
function slidingWindowChunk(
  text: string,
  chunkSize = DEFAULT_CHUNK_SIZE,
  overlap = DEFAULT_OVERLAP,
): string[] {
  if (text.length <= chunkSize) return [text];

  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + chunkSize, text.length);
    chunks.push(text.slice(start, end));
    if (end >= text.length) break;
    start += chunkSize - overlap;
  }
  return chunks;
}

/**
 * Split Markdown text by headings, preserving heading hierarchy as context prefix.
 */
function chunkMarkdown(text: string): string[] {
  const lines = text.split("\n");
  const sections: {heading: string; content: string}[] = [];
  let currentHeading = "";
  let currentContent: string[] = [];

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,4})\s+(.+)/);
    if (headingMatch) {
      if (currentContent.length > 0) {
        sections.push({
          heading: currentHeading,
          content: currentContent.join("\n").trim(),
        });
      }
      currentHeading = line;
      currentContent = [];
    } else {
      currentContent.push(line);
    }
  }
  if (currentContent.length > 0) {
    sections.push({
      heading: currentHeading,
      content: currentContent.join("\n").trim(),
    });
  }

  const results: string[] = [];
  for (const section of sections) {
    if (!section.content) continue;
    const fullText = section.heading
      ? `${section.heading}\n${section.content}`
      : section.content;

    if (fullText.length > DEFAULT_CHUNK_SIZE) {
      const subChunks = slidingWindowChunk(fullText);
      for (const sub of subChunks) {
        if (section.heading && !sub.startsWith(section.heading)) {
          results.push(`${section.heading}\n${sub}`);
        } else {
          results.push(sub);
        }
      }
    } else {
      results.push(fullText);
    }
  }

  return results;
}

/**
 * Split plain text by paragraphs, merging short ones.
 */
function chunkParagraphs(text: string): string[] {
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim().length > 0);

  const merged: string[] = [];
  let buffer = "";

  for (const para of paragraphs) {
    if (buffer.length + para.length + 2 > DEFAULT_CHUNK_SIZE) {
      if (buffer) merged.push(buffer.trim());
      buffer = para;
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  if (buffer) merged.push(buffer.trim());

  const results: string[] = [];
  for (const chunk of merged) {
    if (chunk.length > DEFAULT_CHUNK_SIZE) {
      results.push(...slidingWindowChunk(chunk));
    } else {
      results.push(chunk);
    }
  }

  return results;
}

/**
 * Split code text by function/class boundaries.
 */
function chunkCode(text: string): string[] {
  const blocks: string[] = [];
  const lines = text.split("\n");
  let current: string[] = [];

  for (const line of lines) {
    const isBoundary =
      /^(export\s+)?(async\s+)?function\s/.test(line) ||
      /^(export\s+)?(abstract\s+)?class\s/.test(line) ||
      /^(export\s+)?const\s+\w+\s*=\s*(async\s+)?\(/.test(line) ||
      /^(export\s+)?interface\s/.test(line) ||
      /^(export\s+)?type\s+\w+\s*=/.test(line) ||
      /^def\s/.test(line) ||
      /^class\s/.test(line);

    if (isBoundary && current.length > 0) {
      blocks.push(current.join("\n"));
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0) {
    blocks.push(current.join("\n"));
  }

  const results: string[] = [];
  for (const block of blocks) {
    if (block.length > DEFAULT_CHUNK_SIZE) {
      results.push(...slidingWindowChunk(block));
    } else if (block.trim().length >= MIN_CHUNK_SIZE) {
      results.push(block);
    }
  }

  return results;
}

export type ContentType =
  | "markdown"
  | "code"
  | "plain"
  | "spreadsheet"
  | "image_analysis";

/**
 * Detect content type from file name or MIME type.
 */
export function detectContentType(
  fileName?: string,
  mimeType?: string,
): ContentType {
  const ext = fileName?.split(".").pop()?.toLowerCase() ?? "";
  if (["md", "markdown"].includes(ext) || mimeType === "text/markdown") {
    return "markdown";
  }
  if (
    [
      "ts", "tsx", "js", "jsx", "py", "go", "rs", "java", "rb", "php",
      "vue", "svelte", "prisma", "sql", "css", "scss",
    ].includes(ext)
  ) {
    return "code";
  }
  if (["xlsx", "xls", "csv"].includes(ext)) {
    return "spreadsheet";
  }
  if (
    mimeType?.startsWith("image/") ||
    ["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(ext)
  ) {
    return "image_analysis";
  }
  if (["docx", "doc", "pdf", "html", "htm"].includes(ext)) {
    return "markdown";
  }
  return "plain";
}

/**
 * Main entry: chunk text content into indexable pieces.
 * Returns an array of TextChunk with sequential indices.
 */
export function chunkText(
  text: string,
  contentType: ContentType = "plain",
): TextChunk[] {
  if (!text || text.trim().length < MIN_CHUNK_SIZE) {
    if (text && text.trim().length > 0) {
      return [{text: text.trim(), index: 0}];
    }
    return [];
  }

  let rawChunks: string[];
  switch (contentType) {
    case "markdown":
      rawChunks = chunkMarkdown(text);
      break;
    case "code":
      rawChunks = chunkCode(text);
      break;
    case "image_analysis":
      rawChunks = [text.trim()];
      break;
    case "spreadsheet":
      rawChunks = chunkParagraphs(text);
      break;
    case "plain":
    default:
      rawChunks = chunkParagraphs(text);
      break;
  }

  // Merge tiny trailing chunks with previous
  const finalChunks: string[] = [];
  for (const chunk of rawChunks) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    if (
      trimmed.length < MIN_CHUNK_SIZE &&
      finalChunks.length > 0
    ) {
      const last = finalChunks[finalChunks.length - 1]!;
      if (last.length + trimmed.length + 2 <= DEFAULT_CHUNK_SIZE * 1.2) {
        finalChunks[finalChunks.length - 1] = `${last}\n\n${trimmed}`;
        continue;
      }
    }
    finalChunks.push(trimmed);
  }

  return finalChunks.map((text, index) => ({text, index}));
}
