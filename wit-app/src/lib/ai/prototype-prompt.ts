/**
 * 原型生成 prompt（P3）。
 *
 * 设计目标：
 *   - 严格约束输出为单个 HTML 文件（内联 CSS/JS），React 走 CDN + Babel standalone
 *   - 禁止外部 API 调用（fetch/XHR 受 CORS 限制），用 mock 数据
 *   - 源码上限 200KB，超出 worker 拒绝入库
 *   - 严格遵守 srcDoc + sandbox="allow-scripts"（无 allow-same-origin）运行环境约束
 */

export type PrototypeFramework = "html" | "react-standalone";

export interface SelectedElement {
  tagName: string;
  id?: string;
  className?: string;
  selector: string;
  textContent?: string;
}

export interface PrototypePromptOptions {
  description: string;
  framework: PrototypeFramework;
  projectContext?: string;
  /** revise 模式：上一版源码 */
  existingSource?: string;
  /** revise 模式：用户的修改指令 */
  instruction?: string;
  /** revise 模式：用户在 iframe 内选中的目标元素 */
  selectedElement?: SelectedElement | null;
}

/**
 * 返回拼好的 system prompt（chat.completions.create({messages:[{role:'system'}]}))
 * 单独传入，避免污染全局 prompts.ts。
 */
export function buildPrototypeSystemPrompt(opts: PrototypePromptOptions): string {
  const isReact = opts.framework === "react-standalone";
  const hasRevise = !!opts.existingSource;
  return `你是一个资深前端设计师。根据用户描述，生成一份**可交互的高保真原型**。

## 严格输出格式
- **只输出一个完整的 HTML 文件**，从 \`<!DOCTYPE html>\` 开始，到 \`</html>\` 结束
- 不要有任何前后说明、不要 markdown 代码块包裹（即不要使用 \`\`\`html）
- HTML / CSS / JS 全部内联到这一个文件中
- 文件源码大小不超过 200KB

## 技术约束
${
  isReact
    ? `- 使用 React 18（CDN: https://unpkg.com/react@18/umd/react.production.min.js + https://unpkg.com/react-dom@18/umd/react-dom.production.min.js）
- 使用 Babel standalone 转译 JSX（CDN: https://unpkg.com/@babel/standalone/babel.min.js）
- 用户代码放在 \`<script type="text/babel">\` 内
- 不要使用 TypeScript 语法`
    : `- 使用原生 HTML + CSS + JS（不引外部库）
- 不引 CDN 资源（Tailwind / Bootstrap 等都禁止）`
}

## 安全约束（重要）
- **禁止**任何外部 API 调用（fetch / XMLHttpRequest / WebSocket）
- 数据全部用内联 mock（const users = [...]）
- **禁止**访问父窗口（window.parent / document.referrer）—— 原型会在 iframe sandbox 中渲染

## 视觉与交互
- 整体风格：现代、克制、留白充足；用色不超过 3-5 种主色
- 包含至少 3 个可交互元素（按钮 hover / tab 切换 / 表单校验 / 模态框等）
- 中文字体优先使用 system-ui；移动端原型按 375×667 适配
- 简单的入场动画（fade-in / slide-up）
${
  hasRevise
    ? `
## 修改任务（保留结构，最小改动）
- 收到一份已存在的 HTML 源码和一条修改指令
- **输出完整的修改后 HTML**（<!DOCTYPE html> 到 </html>），不要 diff、不要解释
- **只改与指令相关的部分**，其它结构、样式、文案保持不变
- 严格遵守前面的技术约束 / 安全约束（禁外部 API、禁 window.parent）

## 旧版本源码
\`\`\`html
${opts.existingSource}
\`\`\`
`
    : ""
}
## 输入
${opts.projectContext ? `项目基因参考：\n${opts.projectContext}\n` : ""}
${hasRevise ? `原型描述（参考）：${opts.description}` : `原型描述：${opts.description}`}
${opts.selectedElement ? `\n目标元素：${opts.selectedElement.tagName}${opts.selectedElement.id ? `#${opts.selectedElement.id}` : ""}${opts.selectedElement.className ? `.${opts.selectedElement.className.trim().split(/\s+/).slice(0, 2).join(".")}` : ""}${opts.selectedElement.textContent ? `（文案「${opts.selectedElement.textContent.slice(0, 30)}」）` : ""}` : ""}

## 现在开始
${hasRevise ? "根据修改指令输出修改后的完整 HTML 源码：" : "直接输出 HTML 源码："}`;
}

/**
 * 从 LLM 文本响应中提取 HTML 源码：
 *   - 优先剥 ```html ... ``` 包裹
 *   - 否则截取 <!DOCTYPE html> 到 </html> 之间内容
 */
export function extractPrototypeSource(raw: string): string {
  let text = raw.trim();
  const fenceMatch = text.match(/```(?:html)?([\s\S]*?)```/);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }
  const docIdx = text.toLowerCase().indexOf("<!doctype html");
  const htmlIdx = text.toLowerCase().indexOf("<html");
  const startIdx =
    docIdx >= 0 ? docIdx : htmlIdx >= 0 ? htmlIdx : -1;
  if (startIdx > 0) text = text.slice(startIdx);
  const endIdx = text.toLowerCase().lastIndexOf("</html>");
  if (endIdx >= 0) text = text.slice(0, endIdx + "</html>".length);
  return text.trim();
}
