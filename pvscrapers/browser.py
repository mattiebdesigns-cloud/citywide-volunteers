"""Read a page that builds itself with JavaScript, in a headless browser, politely.

Some volunteer portals send an almost empty page and fill it in the browser
with JavaScript, so `Fetcher.fetch` sees nothing to read. `render` opens such a
page in a headless Chromium (through Playwright, Apache-2.0, an optional extra:
`uv sync --extra browser`) and
returns the page as the browser shows it, for a scraper's `parse_with_report`.
The browser is either the Google Chrome already installed on the computer
(`channel="chrome"`, `--chrome` on the command line: nothing is downloaded) or
Playwright's own Chromium (`uv run playwright install --only-shell chromium`).

The fetcher's promises still hold for every request the browser makes:

- robots.txt is read first, through `Fetcher`, before the browser starts, and
  every request is checked against it (`Fetcher.permit`); a disallowed request
  is refused, never sent.
- The browser sends our bot's User-Agent (`Fetcher.user_agent`) and no other.
- One request at a time to a site, with the same wait between requests as the
  fetcher keeps (the site's Crawl-delay, the source's `crawl_delay_seconds`,
  never under 1 second). So a page that loads many files takes minutes.
- Only the page's own site is asked, plus any site the source entry names in
  `browser_hosts`. Requests to every other site are refused.
- Images, video, sound, fonts and style sheets are never asked for: a scraper
  reads text and links only.
- A site that turns the bot away (HTTP 401, 403, 429, or a bot-check page) is
  asked for nothing more, and `Blocked` is raised.
- The fence covers the whole browser, not one page: every page, popup and
  worker. The fence sends each allowed request itself with redirects off; a
  redirect is passed on only when its target clears the same checks.
- Popups are closed at once (and `window.open` does nothing), WebSockets are
  never opened, and WebRTC and WebTransport are switched off, so nothing goes
  around the fence.
- Chromium runs with its sandbox on, always. If it cannot start that way, the
  read fails and is reported; it is never retried without the sandbox.
- No sign-in, no form, no click, no cookie kept: the page is opened once in a
  fresh private browser, read, and closed.

Source entry options read here (besides `url` and `crawl_delay_seconds`):
    browser_hosts            list of other sites (https://host) the page may load
                             scripts or data from. Default: none.
    wait_for_class           class name of an element the page shows once its
                             results are in; the browser waits for it. Default:
                             wait until the page stops loading.
    browser_timeout_seconds  how long the whole page may take (default 900,
                             because of the waits between requests).
    browser                  "chrome": use the Google Chrome installed on the
                             computer (nothing downloaded). Left out: Playwright's
                             own Chromium.

A source's first read, by hand, saving the page as shown (see `main`):

    python -m pvscrapers.browser --source ENTRY.json --settings site.yml --out DIR
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urljoin, urlsplit

from pvscrapers.fetch import Blocked, DisallowedByRobots, Fetcher, FetchError

SKIPPED_TYPES = frozenset({"image", "media", "font", "stylesheet"})
REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})
# How Chromium starts: headless, its sandbox on (never off), WebRTC unable to open
# direct connections that would go around the request fence.
LAUNCH_OPTIONS = {
    "headless": True,
    "chromium_sandbox": True,
    "args": [
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    ],
}
# Run in every page before its own scripts: no popups, no WebRTC, no WebTransport.
PAGE_LOCKS = """
window.open = () => null;
for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel",
                    "RTCSessionDescription", "RTCIceCandidate", "WebTransport"]) {
  try { Object.defineProperty(window, name, {value: undefined, configurable: false}); }
  catch (e) {}
}
"""
DEFAULT_TIMEOUT_SECONDS = 900
_CLASS = re.compile(r"^[A-Za-z_][A-Za-z0-9_-]*$")


class BrowserMissing(RuntimeError):
    """Playwright or its Chromium is not installed on this computer."""


def origin(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme.lower()}://{parts.netloc.lower()}"


@dataclass
class RenderedPage:
    url: str  # where the page ended up after any redirect
    status: int
    text: str
    refused: list[str] = field(default_factory=list)  # "reason: address", for the report


@dataclass
class RequestGate:
    """Decides, one request at a time, whether the browser may send it.

    Kept apart from Playwright so it can be tested with no browser at all.
    """

    fetcher: Fetcher
    page_url: str
    extra_delay_seconds: float = 0.0
    other_hosts: tuple[str, ...] = ()
    refused: list[str] = field(default_factory=list)
    blocked: Blocked | None = None
    _cleared_page: bool = False

    def __post_init__(self) -> None:
        self._allowed = {origin(self.page_url), *(origin(h) for h in self.other_hosts)}

    def open_page(self) -> None:
        """Clear the page itself before the browser starts: robots.txt first."""
        self.fetcher.permit(self.page_url, extra_delay_seconds=self.extra_delay_seconds)
        self._cleared_page = True

    def allow(self, url: str, resource_type: str) -> bool:
        """True to send this request; False (with the reason kept) to refuse it."""
        if resource_type in SKIPPED_TYPES:
            return False  # never needed; not worth a line in the report
        if origin(url) not in self._allowed:
            self.refused.append(f"another site, not in browser_hosts: {origin(url)}")
            return False
        if self._cleared_page and url == self.page_url and resource_type == "document":
            self._cleared_page = False  # cleared once, in open_page
            return True
        try:
            self.fetcher.permit(url, extra_delay_seconds=self.extra_delay_seconds)
        except Blocked as error:
            self.blocked = self.blocked or error
            self.refused.append(f"site turned the bot away: {origin(url)}")
            return False
        except DisallowedByRobots:
            self.refused.append(f"robots.txt disallows: {url}")
            return False
        except FetchError as error:
            self.refused.append(f"{error.reason}: {url}")
            return False
        return True

    def allow_redirect(self, url: str) -> bool:
        """True when a redirect may go on to `url`: the same site rule and the polite
        fetcher's checks (robots.txt, waits, blocked sites) as any other request."""
        if not self.allow(url, "redirect"):
            self.refused.append(f"a redirect, stopped: {url}")
            return False
        return True

    def answered(
        self, url: str, status: int, headers: dict[str, str] | None = None, body: bytes = b""
    ) -> None:
        """Pass each answer's status to the fetcher; remember a site that refused us."""
        if origin(url) not in self._allowed:
            return
        try:
            self.fetcher.note_status(url, status, headers, body)
        except Blocked as error:
            self.blocked = self.blocked or error


def _options(source: dict) -> tuple[tuple[str, ...], str | None, float, float]:
    sid = source.get("id", "?")
    hosts = source.get("browser_hosts") or []
    if not isinstance(hosts, list) or not all(
        isinstance(h, str) and urlsplit(h).scheme == "https" and urlsplit(h).netloc for h in hosts
    ):
        raise ValueError(f"source {sid!r}: browser_hosts must list https:// site addresses")
    wait_for = source.get("wait_for_class")
    if wait_for is not None and not (isinstance(wait_for, str) and _CLASS.match(wait_for)):
        raise ValueError(f"source {sid!r}: wait_for_class must be one class name")
    timeout = source.get("browser_timeout_seconds", DEFAULT_TIMEOUT_SECONDS)
    if isinstance(timeout, bool) or not isinstance(timeout, (int, float)) or timeout <= 0:
        raise ValueError(f"source {sid!r}: browser_timeout_seconds must be a number above 0")
    delay = source.get("crawl_delay_seconds") or 0
    if isinstance(delay, bool) or not isinstance(delay, (int, float)) or delay < 0:
        raise ValueError(f"source {sid!r}: crawl_delay_seconds must be >= 0")
    return tuple(hosts), wait_for, float(timeout), float(delay)


CHANNELS = ("chrome",)


def _not_started(channel: str | None, error: Exception) -> str:
    """Why the browser did not start, in words, never suggesting a Chrome download."""
    text = str(error)
    missing = "is not found" in text or "Executable doesn't exist" in text
    if channel == "chrome":
        if missing:
            return "Google Chrome is not installed on this computer"
        what = "Google Chrome"
    else:
        if missing:
            return (
                "Playwright's Chromium is not installed: "
                "uv run playwright install --only-shell chromium"
            )
        what = "Chromium"
    return (
        f"{what} could not start with its sandbox on ({type(error).__name__}); "
        "it is never started without it"
    )


def render(
    source: dict,
    fetcher: Fetcher,
    *,
    channel: str | None = None,
    playwright: Callable[[], Any] | None = None,
) -> RenderedPage:
    """Open the source's `url` in a headless browser under the fetcher's rules and
    return the page as shown. Raises Blocked, DisallowedByRobots, FetchError, or
    BrowserMissing. `playwright` is for tests (a stand-in for sync_playwright).

    `channel="chrome"` (or the source entry's `browser: chrome`) starts the Google
    Chrome already installed on the computer, with a fresh throwaway profile (never
    the person's own profile, cookies or sign-ins), so no browser is downloaded.
    Left out, Playwright's own Chromium is used (`uv run playwright install
    --only-shell chromium`). The sandbox is on either way."""
    channel = channel or source.get("browser")
    if channel is not None and channel not in CHANNELS:
        raise ValueError(
            f"source {source.get('id', '?')!r}: browser must be one of "
            f"{', '.join(CHANNELS)}, or left out"
        )
    hosts, wait_for, timeout, delay = _options(source)
    url = source["url"]
    gate = RequestGate(fetcher, url, delay, hosts)
    gate.open_page()  # robots.txt first, before any browser starts

    if playwright is None:
        try:
            from playwright.sync_api import sync_playwright as playwright
        except ImportError:
            raise BrowserMissing("Playwright is not installed: uv sync --extra browser") from None

    millis = timeout * 1000
    with playwright() as p:
        try:
            # The sandbox is always on; there is no fallback without it (security gate).
            chosen = {"channel": channel} if channel else {}
            browser = p.chromium.launch(**LAUNCH_OPTIONS, **chosen)
        except Exception as error:  # noqa: BLE001 - Playwright's own error types vary
            raise BrowserMissing(_not_started(channel, error)) from None
        try:
            context = browser.new_context(
                user_agent=fetcher.user_agent,
                service_workers="block",
                accept_downloads=False,
            )
            context.set_default_timeout(millis)
            context.add_init_script(PAGE_LOCKS)

            def route(route_, request) -> None:
                """Every request of every page and worker in this browser. Allowed ones
                are sent from here with redirects off; a redirect goes back to the
                browser only when its target clears the same checks."""
                if not gate.allow(request.url, request.resource_type):
                    route_.abort()
                    return
                try:
                    answer = route_.fetch(max_redirects=0, timeout=millis)
                except Exception:  # noqa: BLE001 - a failed request is simply not answered
                    route_.abort()
                    return
                gate.answered(request.url, answer.status, answer.headers)
                location = answer.headers.get("location")
                redirect = answer.status in REDIRECT_STATUSES and location
                if redirect and not gate.allow_redirect(urljoin(request.url, location)):
                    route_.abort()
                    return
                route_.fulfill(response=answer)

            def no_socket(socket) -> None:
                gate.refused.append(f"a WebSocket, never opened: {origin(socket.url)}")
                socket.close()

            context.route("**/*", route)
            context.route_web_socket(re.compile(".*"), no_socket)
            page = context.new_page()

            def popup(other) -> None:
                if other is not page:
                    gate.refused.append("a popup window, closed at once")
                    other.close()

            context.on("page", popup)
            response = page.goto(url, wait_until="load", timeout=millis)
            if wait_for:
                page.wait_for_selector(f".{wait_for}", timeout=millis)
            else:
                page.wait_for_load_state("networkidle", timeout=millis)
            text = page.content()
            final = page.url
            status = response.status if response is not None else 0
            headers = response.headers if response is not None else {}
        finally:
            browser.close()

    if gate.blocked is not None:
        raise gate.blocked
    if origin(final) != origin(url):
        raise FetchError(final, "the page moved to another site; not read")
    rules = fetcher.robots_rules(final)
    if rules is not None and not rules.allowed(final):
        raise DisallowedByRobots(final, "robots.txt disallows the address the page moved to")
    fetcher.note_status(final, status, headers, text.encode("utf-8"))
    if status != 200:
        raise FetchError(final, f"HTTP {status}")
    return RenderedPage(url=final, status=status, text=text, refused=gate.refused)


# -- command line: read one rendered source by hand, and save the page --------------

EXIT_OK, EXIT_FAILED, EXIT_USAGE, EXIT_DISALLOWED, EXIT_BLOCKED, EXIT_NOT_TODAY = 0, 1, 2, 3, 4, 5


def main(argv: list[str] | None = None) -> int:
    """python -m pvscrapers.browser --source ENTRY.json --settings site.yml --out DIR

    Opens one source's page in the headless browser, under the same rules as a
    scheduled run (its read days first, then robots.txt, our bot, the waits), and
    saves the page as shown to DIR/page.html, with DIR/page.html.fetch.json beside
    it: the proof of how it was read (no contact address). Used for a source's
    first read, so its class names can be set from the real page. Waits and blocked
    sites carry over between commands through the fetch command's state file; run
    one command at a time. Exit codes: 0 saved; 1 failed; 2 usage; 3 robots.txt
    disallows; 4 the site turned the bot away; 5 not a read day (nothing fetched).
    """
    import argparse
    import json
    import sys
    import time
    from datetime import UTC, datetime
    from pathlib import Path
    from zoneinfo import ZoneInfo

    from pvscrapers.core import read_refusal
    from pvscrapers.fetch import (
        Response,
        _contact_from_settings,
        _read_state,
        _write_state,
        default_state_file,
        fetch_record,
    )

    parser = argparse.ArgumentParser(prog="python -m pvscrapers.browser")
    parser.add_argument("--source", type=Path, required=True, help="one source entry, as JSON")
    parser.add_argument("--settings", type=Path, required=True, help="the city's site.yml")
    parser.add_argument("--out", type=Path, required=True, help="folder for page.html")
    parser.add_argument("--state", type=Path, default=None)
    parser.add_argument(
        "--chrome",
        action="store_true",
        help="use the Google Chrome installed on this computer (fresh throwaway profile; "
        "nothing downloaded) instead of Playwright's own Chromium; the source entry's "
        "`browser: chrome` does the same",
    )
    args = parser.parse_args(argv)
    err = sys.stderr
    try:
        source = json.loads(args.source.read_text(encoding="utf-8"))
        zone = ZoneInfo(source["timezone"])
        fetcher = Fetcher(
            contact_email=_contact_from_settings(args.settings),
            clock=time.time,
            wall_clock=lambda: datetime.now(UTC),
        )
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"Stopped: {error}", file=err)
        return EXIT_USAGE
    if why := read_refusal(source, datetime.now(zone)):
        print(f"NOT TODAY: {why}. Nothing was fetched.", file=err)
        return EXIT_NOT_TODAY

    state_path = args.state or default_state_file()
    saved = _read_state(state_path)
    fetcher.carry_over(saved)
    print(f"User-Agent: {fetcher.user_agent}", file=err)
    try:
        page = render(source, fetcher, channel="chrome" if args.chrome else None)
    except DisallowedByRobots as error:
        print(f"REFUSED: robots.txt disallows {error.url}. Nothing was fetched.", file=err)
        return EXIT_DISALLOWED
    except Blocked as error:
        print(f"BLOCKED: {error.url}: {error.reason}. Ask this site for nothing more.", file=err)
        return EXIT_BLOCKED
    except (FetchError, BrowserMissing, ValueError) as error:
        print(f"FAILED: {error}", file=err)
        return EXIT_FAILED
    finally:
        _write_state(state_path, {**saved, **fetcher.last_requests()}, time.time())

    args.out.mkdir(parents=True, exist_ok=True)
    out = args.out / "page.html"
    out.write_text(page.text, encoding="utf-8")
    delay = float(source.get("crawl_delay_seconds") or 0)
    record = fetch_record(fetcher, source["url"], Response(page.url, page.status, {}, b""), delay)
    chrome = args.chrome or source.get("browser") == "chrome"
    kind = "installed Google Chrome" if chrome else "Playwright's Chromium"
    record.update(how=f"python -m pvscrapers.browser (headless {kind})", refused=page.refused)
    (args.out / "page.html.fetch.json").write_text(json.dumps(record, indent=2) + "\n")
    print(f"HTTP {page.status}: saved {out} ({len(page.refused)} requests refused)", file=err)
    return EXIT_OK


if __name__ == "__main__":
    raise SystemExit(main())
