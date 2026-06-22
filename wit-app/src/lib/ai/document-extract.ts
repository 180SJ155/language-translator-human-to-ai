/**
 * document-extract.ts
 *
 * 服务端文档文本提取工具。
 * 对外暴露：
 *   - isDocumentMimeType(mimeType, fileName): boolean
 *   - extractDocumentText(buffer, mimeType, fileName): Promise<string>
 *
 * 支持格式：
 *   - Word   .docx  → mammoth
 *   - PDF    .pdf   → pdf-parse
 *   - Excel  .xlsx/.xls → xlsx (SheetJS)，每 Sheet 截取前 100 行
 *   - PowerPoint .pptx → jszip 解压后提取 ppt/slides/slideN.xml 的 <a:t> 文本节点
 *   - HTML   .html/.htm → node-html-parser，剥离标签取纯文本
 *   - Markdown .md  → 直接读取原始文本（已是纯文本）
 */

import mammoth from "mammoth";
import {PDFParse as pdfParse} from "pdf-parse";
import * as XLSX from "xlsx";
import {parse as parseHtml} from "node-html-parser";
import JSZip from "jszip";

// ── 类型判断 ─────────────────────────────────────────────

/** 支持文本提取的文件扩展名 */
const DOCUMENT_EXTENSIONS = new Set([
  "docx",
  "pdf",
  "xlsx",
  "xls",
  "pptx",
  "html",
  "htm",
  "md",
  "markdown",
]);

/** 支持文本提取的 MIME 类型（部分浏览器可能上报不准，故同时检查扩展名） */
const DOCUMENT_MIME_TYPES = new Set([
  // Word
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  // PDF
  "application/pdf",
  // Excel
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  // PowerPoint
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  // HTML
  "text/html",
  // Markdown（浏览器常报 text/plain 或 text/markdown）
  "text/markdown",
  "text/x-markdown",
]);

/**
 * 判断文件是否为「文档类」（需要文本提取而非视觉解析）。
 * 同时检查 MIME 类型和文件扩展名，以防浏览器上报不准。
 */
export function isDocumentMimeType(
  mimeType: string,
  fileName: string,
): boolean {
  if (DOCUMENT_MIME_TYPES.has(mimeType.toLowerCase())) return true;
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return DOCUMENT_EXTENSIONS.has(ext);
}

// ── 各格式提取器 ─────────────────────────────────────────

/** 每个 Excel Sheet 截取的最大行数 */
const EXCEL_MAX_ROWS_PER_SHEET = 100;

/** Word .docx 提取 */
async function extractDocx(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({buffer});
  return result.value.trim();
}

/** PDF 提取 */
async function extractPdf(buffer: Buffer): Promise<string> {
  const parser = new pdfParse({data: buffer});
  try {
    const data = await parser.getText();
    return data.text.trim();
  } finally {
    await parser.destroy();
  }
}

/** Excel .xlsx/.xls 提取，每 Sheet 取前 EXCEL_MAX_ROWS_PER_SHEET 行 */
function extractExcel(buffer: Buffer): string {
  const workbook = XLSX.read(buffer, {type: "buffer"});
  const parts: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    // 转为二维数组
    const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: "",
    });

    const limited = rows.slice(0, EXCEL_MAX_ROWS_PER_SHEET);
    const csvLines = limited
      .map((row) => (row as (string | number | boolean)[]).join("\t"))
      .join("\n");

    const truncated = rows.length > EXCEL_MAX_ROWS_PER_SHEET;
    parts.push(
      `[Sheet: ${sheetName}]${truncated ? `（仅展示前 ${EXCEL_MAX_ROWS_PER_SHEET} 行，共 ${rows.length} 行）` : ""}\n${csvLines}`,
    );
  }

  return parts.join("\n\n");
}

/** 解码 XML 实体 */
function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/** PowerPoint .pptx 提取：解压后读 ppt/slides/slideN.xml 的 <a:t> 文本节点 */
async function extractPptx(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)![1], 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)![1], 10);
      return na - nb;
    });

  const parts: string[] = [];
  for (const name of slideNames) {
    const xml = await zip.files[name].async("string");
    const matches = xml.match(/<a:t>([^<]*)<\/a:t>/g) ?? [];
    const slideText = matches
      .map((m) => decodeXmlEntities(m.replace(/<\/?a:t>/g, "")))
      .join("");
    if (slideText.trim()) parts.push(slideText);
  }

  return parts.join("\n\n").trim();
}

/** HTML 提取：剥离标签，保留文本结构 */
function extractHtml(buffer: Buffer): string {
  const html = buffer.toString("utf-8");
  const root = parseHtml(html);

  // 移除 script / style / noscript 节点，减少噪音
  root.querySelectorAll("script, style, noscript").forEach((el) => el.remove());

  return root.innerText.replace(/\n{3,}/g, "\n\n").trim();
}

/** Markdown / 纯文本：直接返回原始内容 */
function extractMarkdown(buffer: Buffer): string {
  return buffer.toString("utf-8").trim();
}

// ── 主入口 ───────────────────────────────────────────────

/**
 * 根据 MIME 类型和文件名，提取文件的纯文本内容。
 * 调用前请先用 isDocumentMimeType() 确认类型。
 *
 * @throws Error  当格式不支持或提取失败时抛出
 */
export async function extractDocumentText(
  arrayBuffer: ArrayBuffer,
  mimeType: string,
  fileName: string,
): Promise<string> {
  const buffer = Buffer.from(arrayBuffer);
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  const mime = mimeType.toLowerCase();

  // Word
  if (
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mime === "application/msword" ||
    ext === "docx"
  ) {
    return extractDocx(buffer);
  }

  // PDF
  if (mime === "application/pdf" || ext === "pdf") {
    return extractPdf(buffer);
  }

  // Excel
  if (
    mime ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mime === "application/vnd.ms-excel" ||
    ext === "xlsx" ||
    ext === "xls"
  ) {
    return extractExcel(buffer);
  }

  // PowerPoint
  if (
    mime ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    ext === "pptx"
  ) {
    return extractPptx(buffer);
  }

  // HTML
  if (mime === "text/html" || ext === "html" || ext === "htm") {
    return extractHtml(buffer);
  }

  // Markdown（浏览器可能上报 text/plain，所以用扩展名兜底）
  if (
    mime === "text/markdown" ||
    mime === "text/x-markdown" ||
    ext === "md" ||
    ext === "markdown"
  ) {
    return extractMarkdown(buffer);
  }

  throw new Error(`不支持的文档格式：${mimeType}（${fileName}）`);
}
