"""Debug: inspect frame tree of the preview page."""
import sys
import io
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

OUT_DIR = Path(__file__).parent / "screenshots"
BASE_URL = "http://127.0.0.1:8765"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_context(viewport={"width": 1440, "height": 900}).new_page()

    page.goto(f"{BASE_URL}/index.html", wait_until="domcontentloaded")
    page.wait_for_timeout(500)

    # navigate to prototypes
    page.locator(".nav-item[data-page='prototypes']").click()
    page.wait_for_timeout(700)

    # click first prototype card (inside iframe)
    outer = page.frame_locator("#content-frame")
    outer.locator(".prototype-card").first.click()
    page.wait_for_timeout(1500)

    print(f"\nAll frames ({len(page.frames)}):")
    for f in page.frames:
        print(f"  - url={f.url!r}  name={f.name!r}")

    # the outer iframe is #content-frame
    outer_frame = None
    for f in page.frames:
        if "preview.html" in f.url:
            outer_frame = f
            break

    if outer_frame is None:
        print("\n!! preview.html frame not found in frame tree")
    else:
        print(f"\n-- inside preview.html frame --")
        # check for the nested preview iframe
        nested_iframe_el = outer_frame.query_selector("iframe#preview-frame")
        if nested_iframe_el is None:
            print("  !! iframe#preview-frame not found inside preview.html")
        else:
            sandbox_attr = nested_iframe_el.get_attribute("sandbox")
            srcdoc_attr = nested_iframe_el.get_attribute("srcdoc")
            print(f"  iframe#preview-frame found")
            print(f"  sandbox attr: {sandbox_attr!r}")
            print(f"  srcdoc length: {len(srcdoc_attr) if srcdoc_attr else 0}")
            print(f"  srcdoc starts with: {(srcdoc_attr or '')[:120]!r}")

        # find nested frame object
        nested_frame = None
        for f in page.frames:
            if f.parent_frame and "preview.html" in (f.parent_frame.url or ""):
                nested_frame = f
                break

        if nested_frame is None:
            print("\n  !! nested frame object not found")
        else:
            print(f"\n-- inside nested sandbox frame --")
            print(f"  frame url: {nested_frame.url!r}")
            try:
                body_text = nested_frame.inner_text("body")
                print(f"  body text first 300 chars:\n  {body_text[:300]}")
            except Exception as e:
                print(f"  X cannot read body: {e}")

            try:
                btn = nested_frame.query_selector("button[type=submit]")
                if btn:
                    print(f"\n  OK found submit button: text={btn.inner_text()!r}")

                    # check whether the form's submit listener was wired up
                    has_listener = nested_frame.evaluate("""() => {
                        const f = document.getElementById('loginForm');
                        return !!f && !!f.onsubmit || 'submit' in (window.__l || {});
                    }""")
                    print(f"  naive listener probe: {has_listener}")

                    # try dispatching submit event directly
                    nested_frame.evaluate("""() => {
                        const f = document.getElementById('loginForm');
                        if (!f) return 'no form';
                        f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
                        return 'dispatched';
                    }""")
                    page.wait_for_timeout(200)
                    btn_a = nested_frame.query_selector("button[type=submit]")
                    print(f"  after dispatch: text={btn_a.inner_text()!r}")

                    page.wait_for_timeout(900)
                    btn2 = nested_frame.query_selector("button[type=submit]")
                    print(f"  after 1s: text={btn2.inner_text()!r}")
                    print(f"  after 1s bg: {btn2.get_attribute('style')}")

                    # also try direct click via Playwright
                    btn2.click()
                    page.wait_for_timeout(1200)
                    btn3 = nested_frame.query_selector("button[type=submit]")
                    print(f"  after click: text={btn3.inner_text()!r}")
                    print(f"  after click bg: {btn3.get_attribute('style')}")
                else:
                    print("  X submit button not found")
            except Exception as e:
                print(f"  X button interaction failed: {e}")

    # final screenshot
    page.screenshot(path=str(OUT_DIR / "preview-debug.png"), full_page=True)

    browser.close()
