"""Playwright validation for wit-app-enhancement prototype.

Strategy: the prototype is an iframe-based SPA. The sidebar lives in the parent
(index.html); pages are loaded into #content-frame. Editor pages (agent-editor,
mcp-editor, preview) are not directly in the sidebar — they are reached via
card clicks inside the listing pages. We:
  1) Visit each sidebar nav item.
  2) For listing pages (agents/mcps/prototypes), click the first card to drill
     into the editor / preview, and screenshot that too.
  3) Verify the sandbox iframe inside the preview page actually renders content.
"""
import os
import sys
import io
from pathlib import Path
from playwright.sync_api import sync_playwright

# Force UTF-8 so check marks and CJK don't blow up on GBK console
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

OUT_DIR = Path(__file__).parent / "screenshots"
OUT_DIR.mkdir(exist_ok=True)
BASE_URL = "http://127.0.0.1:8765"

# Sidebar nav items (only those that exist in the sidebar)
SIDEBAR_PAGES = [
    ("home", "首页概览"),
    ("chat", "AI 对话"),
    ("metrics", "AI 产出度量"),
    ("agents", "Agent 管理"),
    ("skills", "Skill 市场"),
    ("mcps", "MCP 连接"),
    ("prototypes", "原型库"),
    ("projects", "项目大盘"),
]

# Drill-down pages (not in sidebar; reached by clicking a card inside parent)
DRILL_DOWN = [
    ("agents", ".agent-card", "agent-editor", "Agent 编辑器"),
    ("mcps", ".mcp-card", "mcp-editor", "MCP 编辑器"),
    ("prototypes", ".prototype-card", "preview", "原型预览"),
]


def click_nav(page, code: str) -> bool:
    nav = page.locator(f".nav-item[data-page='{code}']")
    if nav.count() == 0:
        return False
    nav.first.click()
    page.wait_for_timeout(700)
    return True


def main():
    results = {}
    console_msgs = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()

        page.on("console", lambda m: console_msgs.append(f"[{m.type}] {m.text}") if m.type in ("error", "warning") else None)

        print(f"\nLoading {BASE_URL}/index.html ...")
        page.goto(f"{BASE_URL}/index.html", wait_until="domcontentloaded")
        page.wait_for_timeout(900)
        page.screenshot(path=str(OUT_DIR / "00-initial.png"), full_page=True)
        results["initial_load"] = True

        # Sidebar pages
        for code, label in SIDEBAR_PAGES:
            ok = click_nav(page, code)
            if not ok:
                print(f"  X {label}: nav not found")
                results[code] = False
                continue
            page.screenshot(path=str(OUT_DIR / f"01-{code}.png"), full_page=True)
            print(f"  OK {label}")
            results[code] = True

        # Drill-down pages
        for parent_code, card_sel, child_code, child_label in DRILL_DOWN:
            print(f"\n-- drill into {child_label} via {parent_code} --")
            click_nav(page, parent_code)
            page.wait_for_timeout(500)

            frame = page.frame_locator("#content-frame")
            card = frame.locator(card_sel).first
            if card.count() == 0:
                print(f"  X no card found with {card_sel}")
                results[child_code] = False
                continue
            try:
                card.click()
                page.wait_for_timeout(1100)
                page.screenshot(path=str(OUT_DIR / f"02-{child_code}.png"), full_page=True)
                print(f"  OK {child_label}")
                results[child_code] = True
            except Exception as e:
                print(f"  X click failed: {e}")
                results[child_code] = False

        # Verify sandbox iframe renders login demo
        print("\n-- verify preview sandbox iframe content --")
        click_nav(page, "prototypes")
        page.wait_for_timeout(500)
        frame = page.frame_locator("#content-frame")
        proto_card = frame.locator(".prototype-card").first
        if proto_card.count() > 0:
            try:
                proto_card.click()
                page.wait_for_timeout(1200)
            except Exception:
                pass

        # Walk into nested iframe
        try:
            # find the actual nested frame object via frames tree
            preview_frame = None
            for f in page.frames:
                if "preview.html" in (f.url or ""):
                    preview_frame = f
                    break

            nested_frame = None
            if preview_frame:
                for f in page.frames:
                    if f.parent_frame is preview_frame or (
                        f.parent_frame and "preview.html" in (f.parent_frame.url or "")
                    ):
                        nested_frame = f
                        break

            if nested_frame is None:
                raise RuntimeError("nested sandbox frame not found")

            btn = nested_frame.query_selector("button[type=submit]")
            if btn is None:
                raise RuntimeError("submit button not found in sandbox iframe")

            txt0 = btn.inner_text().strip()
            print(f"  OK sandbox iframe rendered login button: '{txt0}'")
            results["preview_sandbox_render"] = True

            # dispatch submit event (requestSubmit/click on disabled btn won't work
            # after first click — dispatch works on the form)
            nested_frame.evaluate("""() => {
                const f = document.getElementById('loginForm');
                f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            }""")
            page.wait_for_timeout(200)
            page.wait_for_timeout(1000)
            btn2 = nested_frame.query_selector("button[type=submit]")
            txt_after = btn2.inner_text().strip()
            style = btn2.get_attribute("style") or ""
            print(f"  after submit: text='{txt_after}'  style='{style}'")
            page.screenshot(path=str(OUT_DIR / "03-preview-after-login-submit.png"), full_page=True)
            results["preview_sandbox_interactive"] = ("成功" in txt_after or "✓" in txt_after) and ("16, 185, 129" in style or "16,185,129" in style)
        except Exception as e:
            print(f"  X sandbox verification failed: {e}")
            results["preview_sandbox_render"] = False
            results["preview_sandbox_interactive"] = False

        # chat interactions: skill pill + tool_call collapse + switch
        print("\n-- verify chat page interactions --")
        click_nav(page, "chat")
        page.wait_for_timeout(700)
        chat_frame = page.frame_locator("#content-frame")

        # toggle a skill switch in right panel
        switch = chat_frame.locator(".switch").first
        if switch.count() > 0:
            try:
                initial_class = switch.get_attribute("class") or ""
                switch.click()
                page.wait_for_timeout(300)
                after_class = switch.get_attribute("class") or ""
                toggled = ("on" in initial_class) != ("on" in after_class)
                print(f"  OK skill switch toggled: {toggled}")
                results["chat_skill_switch"] = toggled
            except Exception as e:
                print(f"  X switch toggle failed: {e}")
                results["chat_skill_switch"] = False
        else:
            print(f"  -- no switch in chat frame")
            results["chat_skill_switch"] = False

        # click tool_call header to collapse/expand
        tool_head = chat_frame.locator(".tool-call-header, [class*='cursor-pointer']").first
        if tool_head.count() > 0:
            print(f"  OK chat tool-call header present")
            results["chat_tool_call_present"] = True
        else:
            results["chat_tool_call_present"] = False

        # final summary
        print("\n" + "=" * 60)
        print("PAGE RENDER REPORT")
        print("=" * 60)
        for k, v in results.items():
            mark = "OK" if v else "FAIL"
            print(f"  [{mark}] {k}")

        if console_msgs:
            print(f"\nCONSOLE OUTPUT ({len(console_msgs)} items):")
            for line in console_msgs[:30]:
                print(f"  {line}")
        else:
            print("\nNo console errors/warnings.")

        browser.close()

    failed = [k for k, v in results.items() if not v]
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
