/**
 * VisualEditor —— 给 iframe 内的原型注入"点选元素"能力。
 *
 * 设计参考 yu-ai-code-mother 的 visualEditor.ts，但纯 TS class、不依赖任何框架。
 * 父窗口（React）持有此 class 实例，通过 postMessage 与 iframe 内的注入脚本通信。
 *
 * 协议（父 → 子）：
 *   {type: "WIT_ENABLE_EDIT"}   开启编辑模式（注入 hover/click 高亮）
 *   {type: "WIT_DISABLE_EDIT"}  关闭编辑模式（移除高亮、清除选中）
 *   {type: "WIT_CLEAR_SEL"}     仅清除当前选中（保留编辑模式）
 *
 * 协议（子 → 父）：
 *   {type: "WIT_ELEMENT_SELECTED", payload: ElementInfo | null}
 */

export interface ElementInfo {
  tagName: string;
  id: string;
  className: string;
  selector: string;
  textContent: string;
}

interface VisualEditorOptions {
  iframe: HTMLIFrameElement;
  onSelected: (info: ElementInfo | null) => void;
}

export const EDIT_SCRIPT = `
(function() {
  if (window.__WIT_VISUAL_EDITOR__) return;
  window.__WIT_VISUAL_EDITOR__ = true;

  let enabled = false;
  let lastHover = null;
  let selectedEl = null;

  const hoverBox = document.createElement('div');
  hoverBox.style.cssText = 'position:fixed;pointer-events:none;z-index:99998;display:none;transition:all 0.08s;border:2px solid #3b82f6;background:rgba(59,130,246,0.10);border-radius:3px;';
  const selBox = document.createElement('div');
  selBox.style.cssText = 'position:fixed;pointer-events:none;z-index:99999;display:none;transition:all 0.08s;border:2px solid #8b5cf6;background:rgba(139,92,246,0.14);border-radius:3px;';
  const tip = document.createElement('div');
  tip.style.cssText = 'position:fixed;z-index:100000;display:none;pointer-events:none;background:#1e293b;color:#fff;padding:2px 6px;border-radius:3px;font-size:11px;font-family:system-ui,sans-serif;line-height:1.4;white-space:nowrap;';

  function rect(el) {
    const r = el.getBoundingClientRect();
    return {x:r.left, y:r.top, w:r.width, h:r.height};
  }
  function show(box, el) {
    if (!el) { box.style.display='none'; return; }
    const r = rect(el);
    box.style.display='block';
    box.style.left = r.x + 'px';
    box.style.top  = r.y + 'px';
    box.style.width  = r.w + 'px';
    box.style.height = r.h + 'px';
  }
  function buildSelector(el) {
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur !== document.body && depth < 4) {
      let part = cur.tagName.toLowerCase();
      if (cur.id) part += '#' + cur.id;
      else if (cur.className && typeof cur.className === 'string') {
        const cls = cur.className.trim().split(/\\s+/).slice(0,2).join('.');
        if (cls) part += '.' + cls;
      }
      parts.unshift(part);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(' > ');
  }
  function info(el) {
    return {
      tagName: el.tagName,
      id: cur_id(el),
      className: typeof el.className === 'string' ? el.className : '',
      selector: buildSelector(el),
      textContent: (el.textContent || '').trim().slice(0, 120),
    };
  }
  function cur_id(el) { return el.id || ''; }

  function onMove(e) {
    if (!enabled) return;
    const el = e.target;
    if (!el || el === hoverBox || el === selBox || el === tip) return;
    if (!el.tagName) return;
    if (lastHover !== el) {
      lastHover = el;
      show(hoverBox, el);
      tip.style.display = 'block';
      tip.style.left = (e.clientX + 12) + 'px';
      tip.style.top  = (e.clientY + 12) + 'px';
      tip.textContent = buildSelector(el);
    } else {
      tip.style.left = (e.clientX + 12) + 'px';
      tip.style.top  = (e.clientY + 12) + 'px';
    }
  }
  function onClick(e) {
    if (!enabled) return;
    const el = e.target;
    if (!el || el === hoverBox || el === selBox || el === tip) return;
    if (!el.tagName) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation && e.stopImmediatePropagation();
    selectedEl = el;
    show(selBox, el);
    parent.postMessage({type:'WIT_ELEMENT_SELECTED', payload: info(el)}, '*');
  }
  function onKeyDown(e) {
    if (!enabled) return;
    if (e.key === 'Escape' && selectedEl) {
      selectedEl = null;
      selBox.style.display = 'none';
      parent.postMessage({type:'WIT_ELEMENT_SELECTED', payload: null}, '*');
    }
  }

  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown);

  window.addEventListener('message', function(e) {
    // srcDoc iframe 的 location.origin 是 'null'，不能用 e.origin === location.origin 校验。
    // 改用 e.source === window.parent 做身份校验（sandbox="allow-same-origin" 下有效）。
    if (e.source !== window.parent) return;
    const d = e.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'WIT_ENABLE_EDIT') {
      enabled = true;
      document.body.appendChild(hoverBox);
      document.body.appendChild(selBox);
      document.body.appendChild(tip);
    } else if (d.type === 'WIT_DISABLE_EDIT') {
      enabled = false;
      hoverBox.style.display = 'none';
      selBox.style.display = 'none';
      tip.style.display = 'none';
      [hoverBox, selBox, tip].forEach(function(b) {
        if (b.parentElement) b.parentElement.removeChild(b);
      });
      selectedEl = null;
      lastHover = null;
    } else if (d.type === 'WIT_CLEAR_SEL') {
      selectedEl = null;
      selBox.style.display = 'none';
    }
  });

  window.addEventListener('unload', function() {
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown);
  });
})();
`;

export class VisualEditor {
  private iframe: HTMLIFrameElement;
  private onSelected: (info: ElementInfo | null) => void;
  private enabled = false;

  constructor(opts: VisualEditorOptions) {
    this.iframe = opts.iframe;
    this.onSelected = opts.onSelected;
  }

  init() {
    window.addEventListener("message", this.handleMessage);
    this.iframe.addEventListener("load", this.handleIframeLoad);
  }

  destroy() {
    window.removeEventListener("message", this.handleMessage);
    this.iframe.removeEventListener("load", this.handleIframeLoad);
    this.disable();
  }

  enable() {
    this.postMessage({type: "WIT_ENABLE_EDIT"});
    this.enabled = true;
  }

  disable() {
    this.postMessage({type: "WIT_DISABLE_EDIT"});
    this.enabled = false;
    this.onSelected(null);
  }

  toggle(): boolean {
    if (this.enabled) this.disable();
    else this.enable();
    return this.enabled;
  }

  clear() {
    this.postMessage({type: "WIT_CLEAR_SEL"});
    this.onSelected(null);
  }

  isEnabled() {
    return this.enabled;
  }

  private handleIframeLoad = () => {
    // iframe reload 后，如果之前是编辑模式，自动重新 enable
    // （script 已嵌入 srcDoc，reload 时会重新执行）
    if (this.enabled) {
      this.postMessage({type: "WIT_ENABLE_EDIT"});
    }
  };

  private postMessage(msg: unknown) {
    try {
      // srcDoc iframe 的 origin 是 'null'，必须用 '*' 作为 targetOrigin
      this.iframe.contentWindow?.postMessage(msg, "*");
    } catch {
      // iframe 跨域或已卸载，忽略
    }
  }

  private handleMessage = (e: MessageEvent) => {
    // 用 source 而非 origin 校验：srcDoc iframe origin='null' 与父 origin 不等
    if (e.source !== this.iframe.contentWindow) return;
    const data = e.data as {type?: string; payload?: ElementInfo | null};
    if (!data || typeof data !== "object") return;
    if (data.type === "WIT_ELEMENT_SELECTED") {
      this.onSelected(data.payload ?? null);
    }
  };
}
