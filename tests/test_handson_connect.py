"""The rendered-portal reader, the read-day rules and the browser's request gate
(PROJECT.md section 4, rules 1, 2 and 5).

Everything here is invented: no real portal, organization or city. Only the last
test opens a real headless browser, against a small web server on this computer,
and it is skipped where Playwright's Chromium is not installed.
"""

from __future__ import annotations

import json
import threading
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import ClassVar
from zoneinfo import ZoneInfo

import pytest

from pvscrapers import browser, scrapers
from pvscrapers.core import ReadNotAllowed, SourceError, read_refusal
from pvscrapers.fetch import Blocked, DisallowedByRobots, Fetcher, Response
from pvscrapers.scrapers import handson_connect

CONTACT = "bot-contact@example.org"
ZONE = ZoneInfo("America/Chicago")
PORTAL = "https://portal.example.org"
SEARCH = f"{PORTAL}/s/search?location=Springfield"

SOURCE = {
    "id": "example-portal",
    "org_name": "Example Service Network",
    "scraper": "handson_connect",
    "url": SEARCH,
    "area": "example-area",
    "listing_language": "en",
    "default_type": "service",
    "default_join_method": "signup",
    "sensitive": False,
    "timezone": "America/Chicago",
    "card_class": "card",
    "title_class": "title",
    "organizer_class": "org",
    "date_class": "date",
    "time_class": "time",
    "duration_class": "length",
    "location_class": "place",
}

CARD_WITH_PEOPLE = """
<div class="card">
  <h3 class="title"><a href="/s/opportunity/1">Sort Books</a></h3>
  <div class="org">Example Library Friends</div>
  <div class="date">January 18, 2027</div>
  <div class="time">9:00 AM</div>
  <div class="length">2 hours</div>
  <div class="place">100 Example Street, Springfield, ST 12345</div>
  <div class="contact">Contact: Pat Example, pat@example.org, 555-0100</div>
  <div class="volunteers">Signed up: Sam Sample, Alex Placeholder. 8 of 20 spots filled</div>
  <div class="description">A long description that must never be copied.</div>
</div>
"""


def _thursday() -> datetime:
    return datetime(2026, 12, 3, 9, 0, tzinfo=ZONE)


# -- what the reader takes ------------------------------------------------------


def test_takes_only_the_named_facts_and_nothing_about_people():
    events = handson_connect.parse(CARD_WITH_PEOPLE, SOURCE, _thursday())
    assert len(events) == 1
    event = events[0]
    assert event["title"] == "Sort Books · Example Library Friends"
    assert event["org_name"] == "Example Service Network"  # the portal's owner is named
    assert event["signup_url"] == f"{PORTAL}/s/opportunity/1"  # sign-up goes through the portal
    assert event["source_url"] == f"{PORTAL}/s/opportunity/1"
    assert event["start"] == "2027-01-18T09:00:00-06:00"
    assert event["end"] == "2027-01-18T11:00:00-06:00"
    assert event["address"] == "12345"  # the ZIP code only, never the street
    assert event["spots_left"] is None and event["spots_total"] is None
    text = json.dumps(events)
    for never in ("Pat", "pat@", "555", "Sam", "Alex", "Signed up", "8 of 20", "Example Street"):
        assert never not in text, never
    assert "description" not in text.lower()


def test_missing_class_setting_is_a_source_error():
    source = {k: v for k, v in SOURCE.items() if k != "card_class"}
    with pytest.raises(SourceError):
        handson_connect.parse(CARD_WITH_PEOPLE, source, _thursday())


def test_needs_a_time_zone():
    source = {**SOURCE, "timezone": "Not/AZone"}
    with pytest.raises(SourceError):
        handson_connect.parse(CARD_WITH_PEOPLE, source, _thursday())


@pytest.mark.parametrize(
    ("text", "hours", "minutes"),
    [("9:00 AM", 9, 0), ("12:30 pm", 12, 30), ("12 AM", 0, 0), ("7p.m.", 19, 0)],
)
def test_reads_times(text, hours, minutes):
    found = handson_connect._read_times(text)
    assert (found[0].hour, found[0].minute) == (hours, minutes)


def test_a_length_over_a_day_is_not_trusted():
    assert handson_connect._read_length("30 hours") is None


# -- when a source may be read ----------------------------------------------------


READS = {"id": "x", "read_weekdays": ["Monday", "thursday"], "read_from": "2026-12-03"}


def test_read_allowed_on_a_listed_day():
    assert read_refusal(READS, _thursday()) is None
    assert read_refusal(READS, datetime(2026, 12, 7, 6, tzinfo=ZONE)) is None  # Monday


def test_read_refused_on_other_days():
    why = read_refusal({**READS, "read_from": None}, datetime(2026, 12, 1, 9, tzinfo=ZONE))
    assert why and "tuesday" in why


def test_the_local_date_decides_the_day():
    # 02:00 UTC on Friday is still Thursday evening in the city's zone.
    late = datetime(2026, 12, 4, 2, 0, tzinfo=UTC).astimezone(ZONE)
    assert read_refusal(READS, late) is None


def test_read_from_and_read_until():
    window = {"id": "x", "read_from": "2026-12-03", "read_until": "2027-01-18"}
    assert read_refusal(window, datetime(2026, 12, 2, tzinfo=ZONE))
    assert read_refusal(window, datetime(2027, 1, 18, 23, tzinfo=ZONE)) is None
    after = read_refusal(window, datetime(2027, 1, 19, tzinfo=ZONE))
    assert after and "read_until" in after


@pytest.mark.parametrize(
    "bad",
    [{"read_weekdays": ["funday"]}, {"read_weekdays": []}, {"read_until": "18 January 2027"}],
)
def test_bad_read_settings_are_source_errors(bad):
    with pytest.raises(SourceError):
        read_refusal({"id": "x", **bad}, _thursday())


def test_no_read_rules_means_any_day():
    assert read_refusal({"id": "x"}, datetime(2026, 12, 1, tzinfo=ZONE)) is None


class NoNetwork:
    def __call__(self, *args, **kwargs):
        raise AssertionError("nothing may be fetched on a day the source is not read")


def test_scrape_fetches_nothing_on_a_day_not_allowed():
    fetcher = Fetcher(CONTACT, transport=NoNetwork())
    source = {**SOURCE, "read_weekdays": ["monday", "thursday"]}

    def render(_source, _fetcher):
        raise AssertionError("no browser on a day the source is not read")

    with pytest.raises(ReadNotAllowed):
        scrapers.scrape(source, fetcher, datetime(2026, 12, 1, 9, tzinfo=ZONE), render=render)


def test_scrape_uses_the_rendered_page_on_an_allowed_day():
    fetcher = Fetcher(CONTACT, transport=NoNetwork())
    source = {**SOURCE, "read_weekdays": ["thursday"]}
    result = scrapers.scrape(source, fetcher, _thursday(), render=lambda _s, _f: CARD_WITH_PEOPLE)
    assert [e["title"] for e in result.events] == ["Sort Books · Example Library Friends"]


# -- the browser's request gate (no browser) ----------------------------------------


class FakeSite:
    def __init__(self, pages):
        self.pages = pages
        self.urls: list[str] = []

    def __call__(self, url, headers, timeout, max_bytes):
        self.urls.append(url)
        status, body = self.pages.get(url, (404, b""))
        return Response(url=url, status=status, headers={}, body=body)


class FakeClock:
    def __init__(self):
        self.now = 0.0
        self.waits: list[float] = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.waits.append(round(seconds, 3))
        self.now += seconds


def _gate(robots: str = "User-agent: *\nDisallow: /private\nCrawl-delay: 5\n"):
    site = FakeSite({f"{PORTAL}/robots.txt": (200, robots.encode())})
    clock = FakeClock()
    fetcher = Fetcher(CONTACT, transport=site, clock=clock, sleep=clock.sleep)
    gate = browser.RequestGate(fetcher, SEARCH, 10.0, ("https://cdn.example.org",))
    return gate, site, clock


def test_gate_reads_robots_first_then_clears_the_page_once():
    gate, site, clock = _gate()
    gate.open_page()
    assert site.urls == [f"{PORTAL}/robots.txt"]  # the browser itself sends the page
    assert gate.allow(SEARCH, "document")  # already cleared: no second wait
    assert clock.waits == [10.0]  # only the gap after reading robots.txt


def test_gate_waits_between_requests_to_one_site():
    gate, _site, clock = _gate()
    gate.open_page()
    gate.allow(SEARCH, "document")
    assert gate.allow(f"{PORTAL}/data.json", "xhr")
    assert clock.waits == [10.0, 10.0]  # the longest of Crawl-delay 5 and the source's 10


def test_gate_refuses_other_sites_skipped_types_and_robots():
    gate, _site, _clock = _gate()
    gate.open_page()
    assert not gate.allow("https://tracker.example.com/t.js", "script")
    assert not gate.allow(f"{PORTAL}/logo.png", "image")
    assert not gate.allow(f"{PORTAL}/private/list.json", "xhr")
    assert any("another site" in r for r in gate.refused)
    assert any("robots.txt disallows" in r for r in gate.refused)


def test_gate_allows_a_named_other_site_under_its_own_robots():
    gate, site, _clock = _gate()
    gate.open_page()
    assert gate.allow("https://cdn.example.org/app.js", "script")
    assert "https://cdn.example.org/robots.txt" in site.urls


def test_a_refusal_stops_every_later_request_to_that_site():
    gate, _site, _clock = _gate()
    gate.open_page()
    gate.answered(f"{PORTAL}/data.json", 429)
    assert isinstance(gate.blocked, Blocked)
    assert not gate.allow(f"{PORTAL}/more.json", "xhr")


def test_permit_obeys_robots():
    site = FakeSite({f"{PORTAL}/robots.txt": (200, b"User-agent: *\nDisallow: /\n")})
    fetcher = Fetcher(CONTACT, transport=site, clock=FakeClock(), sleep=lambda _s: None)
    with pytest.raises(DisallowedByRobots):
        fetcher.permit(SEARCH)


@pytest.mark.parametrize(
    "bad",
    [
        {"browser_hosts": ["http://cdn.example.org"]},
        {"wait_for_class": "two classes"},
        {"browser_timeout_seconds": 0},
    ],
)
def test_bad_browser_settings(bad):
    with pytest.raises(ValueError):
        browser.render({**SOURCE, **bad}, Fetcher(CONTACT, transport=NoNetwork()))


# -- a real headless browser, against this computer only ------------------------------


def _browser_ready(channel: str | None) -> bool:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return False
    try:
        with sync_playwright() as p:
            p.chromium.launch(
                **browser.LAUNCH_OPTIONS, **({"channel": channel} if channel else {})
            ).close()
    except Exception:  # noqa: BLE001 - not installed or cannot start here
        return False
    return True


BROWSERS = [
    pytest.param(
        channel,
        marks=pytest.mark.skipif(not _browser_ready(channel), reason=f"{name} is not installed"),
        id=name,
    )
    for channel, name in [(None, "playwright-chromium"), ("chrome", "installed-chrome")]
]


PAGE = """<!DOCTYPE html><html><head><title>Search</title></head><body>
<h1>Projects</h1><div id="results">Loading...</div>
<img src="/logo.png">
<script src="OTHER/tracker.js"></script>
<script>
fetch('/private/people.json').catch(() => {});
fetch('/hop-away').catch(() => {});
fetch('/hop-home').catch(() => {});
fetch('/hop-private').catch(() => {});
try { new WebSocket('OTHER_WS/socket'); } catch (e) {}
try { window.open('OTHER/popup-open'); } catch (e) {}
try {
  const a = document.createElement('a');
  a.href = 'OTHER/popup-link'; a.target = '_blank'; document.body.appendChild(a); a.click();
} catch (e) {}
fetch('/rtc?' + typeof RTCPeerConnection).catch(() => {});
fetch('/rtc?wt-' + typeof WebTransport).catch(() => {});
fetch('/api/results.json').then(r => r.json()).then(items => {
  setTimeout(() => {
    document.getElementById('results').innerHTML = items.map(i =>
      '<div class="card"><h3 class="title"><a href="/s/opportunity/' + i.id + '">' + i.title +
      '</a></h3><div class="date">January 18, 2027</div><div class="time">9:00 AM</div></div>'
    ).join('');
  }, 1500);
});
</script></body></html>"""


def _server(handler) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


class _Other(BaseHTTPRequestHandler):
    """A second site (another host name). It must receive nothing at all."""

    seen: ClassVar[list[str]] = []

    def do_GET(self):
        self.seen.append(self.path)
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write(b"x")

    def log_message(self, *args):
        pass


class _Handler(BaseHTTPRequestHandler):
    seen: ClassVar[list[tuple[str, str]]] = []
    other = ""  # the second site's address, set by the test
    page = b""

    def do_GET(self):
        self.seen.append((self.path, self.headers.get("User-Agent", "")))
        path = self.path.split("?")[0]
        hops = {
            "/hop-away": f"{self.other}/redirect-target",
            "/hop-home": "/landing",
            "/hop-private": "/private/people.json",  # same site, but robots.txt disallows it
        }
        if path in hops:
            self.send_response(302)
            self.send_header("Location", hops[path])
            self.end_headers()
            return
        bodies = {
            "/robots.txt": (b"User-agent: *\nDisallow: /private\n", "text/plain"),
            "/s/search": (self.page, "text/html"),
            "/api/results.json": (b'[{"id": "7", "title": "Pack Lunches"}]', "application/json"),
            "/landing": (b"ok", "text/plain"),
            "/rtc": (b"ok", "text/plain"),
        }
        body, kind = bodies.get(path, (b"missing", "text/plain"))
        self.send_response(200 if body != b"missing" else 404)
        self.send_header("Content-Type", kind)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


@pytest.mark.parametrize("channel", BROWSERS)
def test_real_browser_renders_politely(channel):
    _Handler.seen, _Other.seen = [], []
    other = _server(_Other)
    other_site = f"http://localhost:{other.server_port}"  # another host name: another site
    _Handler.other = other_site
    _Handler.page = (
        PAGE.replace("OTHER_WS", f"ws://localhost:{other.server_port}")
        .replace("OTHER", other_site)
        .encode()
    )
    server = _server(_Handler)
    try:
        base = f"http://127.0.0.1:{server.server_port}"
        source = {**SOURCE, "url": f"{base}/s/search", "wait_for_class": "card"}
        fetcher = Fetcher(CONTACT)
        page = browser.render(source, fetcher, channel=channel)
    finally:
        server.shutdown()
        other.shutdown()
    paths = [p for p, _ in _Handler.seen]
    assert paths[0] == "/robots.txt"  # robots.txt before anything else
    assert "/private/people.json" not in paths  # robots.txt obeyed, redirects included
    assert any("a redirect, stopped" in r and "/private/" in r for r in page.refused)
    assert "/logo.png" not in paths  # images never asked for
    assert "/landing" in paths  # a redirect within the site still works
    assert "/rtc?undefined" in paths  # WebRTC is gone from the page
    assert "/rtc?wt-undefined" in paths  # and WebTransport
    assert all(agent == fetcher.user_agent for _, agent in _Handler.seen)
    # Redirect, popups (window.open and a target=_blank link), WebSocket, script: nothing.
    assert _Other.seen == []
    assert any("a redirect, stopped" in r for r in page.refused)
    assert any("WebSocket" in r for r in page.refused)
    assert any("popup window, closed" in r for r in page.refused)
    events = handson_connect.parse(page.text, source, _thursday())
    assert [e["title"] for e in events] == ["Pack Lunches"]
    assert events[0]["signup_url"] == f"{base}/s/opportunity/7"


class _NoStart:
    """A stand-in for sync_playwright that records how Chromium was asked to start."""

    asked: ClassVar[list[dict]] = []

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    @property
    def chromium(self):
        return self

    def launch(self, **options):
        self.asked.append(options)
        raise RuntimeError("sandbox could not start")


def test_chromium_always_starts_with_its_sandbox_and_never_without():
    _NoStart.asked = []
    site = FakeSite({f"{PORTAL}/robots.txt": (404, b"")})
    fetcher = Fetcher(CONTACT, transport=site, clock=FakeClock(), sleep=lambda _s: None)
    with pytest.raises(browser.BrowserMissing, match="sandbox"):
        browser.render(SOURCE, fetcher, playwright=_NoStart)
    assert len(_NoStart.asked) == 1  # no second try
    options = _NoStart.asked[0]
    assert options["chromium_sandbox"] is True and options["headless"] is True
    assert not any("sandbox" in arg for arg in options.get("args", []))  # no --no-sandbox
    assert any("webrtc-ip-handling-policy=disable_non_proxied_udp" in a for a in options["args"])
    assert "channel" not in options


def test_installed_chrome_starts_with_its_sandbox_too():
    _NoStart.asked = []
    site = FakeSite({f"{PORTAL}/robots.txt": (404, b"")})
    fetcher = Fetcher(CONTACT, transport=site, clock=FakeClock(), sleep=lambda _s: None)
    with pytest.raises(browser.BrowserMissing):
        browser.render(SOURCE, fetcher, channel="chrome", playwright=_NoStart)
    assert _NoStart.asked == [{**browser.LAUNCH_OPTIONS, "channel": "chrome"}]


def test_only_known_channels():
    with pytest.raises(ValueError):
        browser.render(SOURCE, Fetcher(CONTACT, transport=NoNetwork()), channel="firefox")


def test_first_read_command_fetches_nothing_outside_the_read_dates(tmp_path, monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError("nothing may be fetched")

    monkeypatch.setattr(browser, "render", refuse)
    entry = tmp_path / "entry.json"
    entry.write_text(json.dumps({**SOURCE, "read_until": "2000-01-01"}))
    settings = tmp_path / "site.json"
    settings.write_text(json.dumps({"site": {"contact_email": CONTACT}}))
    code = browser.main(
        ["--source", str(entry), "--settings", str(settings), "--out", str(tmp_path / "out")]
    )
    assert code == browser.EXIT_NOT_TODAY
    assert not (tmp_path / "out").exists()


def test_the_source_entry_can_choose_the_installed_chrome():
    _NoStart.asked = []
    site = FakeSite({f"{PORTAL}/robots.txt": (404, b"")})
    fetcher = Fetcher(CONTACT, transport=site, clock=FakeClock(), sleep=lambda _s: None)
    with pytest.raises(browser.BrowserMissing):
        browser.render({**SOURCE, "browser": "chrome"}, fetcher, playwright=_NoStart)
    assert _NoStart.asked == [{**browser.LAUNCH_OPTIONS, "channel": "chrome"}]


def test_unknown_browser_setting_is_refused():
    with pytest.raises(ValueError, match="browser"):
        browser.render({**SOURCE, "browser": "firefox"}, Fetcher(CONTACT, transport=NoNetwork()))


@pytest.mark.parametrize(
    ("channel", "error", "expected"),
    [
        ("chrome", "Chromium distribution 'chrome' is not found at /x", "Google Chrome is not"),
        (None, "Executable doesn't exist at /y", "--only-shell chromium"),
        ("chrome", "sandbox failed", "never started without it"),
    ],
)
def test_browser_missing_says_what_is_missing(channel, error, expected):
    message = browser._not_started(channel, RuntimeError(error))
    assert expected in message
    assert "install chrome" not in message  # never point to a Chrome download
