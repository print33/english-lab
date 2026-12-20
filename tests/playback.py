"""Run with python tests/playback.py from the repository root (Playwright, Chromium, FFmpeg)."""
import base64
import shutil
import subprocess
from playwright.sync_api import sync_playwright


def video_fixture():
    data = subprocess.check_output([
        "ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
        "color=blue:s=320x180:r=15:d=30", "-c:v", "libvpx", "-f", "webm", "-"
    ])
    return base64.b64encode(data).decode()


def check(page):
    page.set_default_timeout(6000)
    html = f'<video id="v" muted src="data:video/webm;base64,{video_fixture()}"></video>'
    page.route("**/*", lambda route: route.fulfill(content_type="text/html", body=html))
    page.goto("https://example.test/")
    page.evaluate("v.play()")
    page.add_script_tag(path="english-lab.js")
    page.wait_for_selector("#panel:not([inert])")
    page.tap("#gear")
    page.check("#slider")
    page.set_input_files("#ef", dict(
        name="sample.txt", mimeType="text/plain",
        buffer=b"[00:05] first\n[00:06] gap\n[00:12] second\n[00:13] end"
    ))
    page.wait_for_selector("article", state="attached")
    page.tap("#gear")
    page.select_option("#speed", "2")
    page.evaluate("v.pause()")
    page.tap("article p >> nth=2")
    page.wait_for_function("v.currentTime === 12 && v.paused")
    print("hidden slider: direct seek OK")

    page.evaluate("""() => {
        window.calls = 0;
        const play = v.play.bind(v);
        v.play = () => ++calls === 1
            ? Promise.reject(new DOMException('interrupted', 'AbortError')) : play();
    }""")
    page.tap("article input >> nth=0")
    page.wait_for_function("calls===2 && !v.paused && v.playbackRate===2")
    page.wait_for_function("v.currentTime>5.6 && v.currentTime<6")
    page.wait_for_function("v.currentTime>=5 && v.currentTime<5.5")
    assert page.inner_text("#repeat") == "중지"
    print("2x loop after interrupted play OK")

    page.tap("#repeat")
    page.evaluate("v.pause(); window.calls = 0")
    page.tap("#repeat")
    page.wait_for_function("calls===1")
    page.tap("#repeat")
    page.wait_for_timeout(500)
    assert page.evaluate("calls===1 && v.paused")
    print("stop cancels delayed play retry OK")
    page.evaluate("""() => {
        v.pause();
        window.nativeTime = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
        Object.defineProperty(v, 'currentTime', {
            get() { return nativeTime.get.call(v) }, set() {}
        });
        v.onpointermove = () => setTimeout(() => {
            const bar = document.createElement('div');
            bar.className = 'progress-bar__seekable-range';
            bar.setAttribute('aria-valuemax', '30');
            bar.textContent = 'timeline';
            bar.onclick = e => {
                const rect = bar.getBoundingClientRect();
                nativeTime.set.call(v, (e.clientX-rect.left)/rect.width*30)
            };
            document.body.append(bar);
        }, 250);
    }""")
    page.tap("article p >> nth=2")
    page.wait_for_function("Math.abs(v.currentTime - 12)<0.2")
    print("late slider after ignored direct seek OK")


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which("chromium"))
    check(browser.new_page(viewport=dict(width=390, height=800), is_mobile=True, has_touch=True))
    browser.close()
