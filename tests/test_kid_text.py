"""The description passed on as `kid_text`, read and never kept (decision 0082, amended
2026-12-16; PROJECT.md section 4 rule 2).

A scraper that already reads an event's description hands it to the listing-quality
step in ParseResult.kid_text, keyed by listing id, for the Kid friendly guess only.
It is never a field of a listing, so it can never reach a listings file, a fixture's
expected.json or the event schema. Every page and description here is invented.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

from guards import event_schema
from pvscrapers import core
from pvscrapers.scrapers import bl_events, mec_events, tec_ical

ROOT = Path(__file__).resolve().parent.parent
FETCHED = datetime(2026, 11, 2, 15, 0, tzinfo=UTC)
MARK = "Invented words: families and children welcome at the planting"


def _source(scraper: str, **extra) -> dict:
    entry = {
        "id": "invented-group",
        "org_name": "Invented Group",
        "scraper": scraper,
        "url": "https://group.example.org/events/",
        "area": "test-area",
        "listing_language": "en",
        "default_type": "service",
        "sensitive": False,
        "timezone": "America/Chicago",
    }
    entry.update(extra)
    return entry


def _feed(description: str | None) -> str:
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "X-WR-TIMEZONE:America/Chicago",
        "BEGIN:VEVENT",
        "UID:invented-1",
        "SUMMARY:Tree planting",
        "DTSTART:20261110T150000Z",
        "DTEND:20261110T180000Z",
        "URL:https://group.example.org/events/tree-planting/",
    ]
    if description is not None:
        lines.append(f"DESCRIPTION:{description}")
    lines += ["END:VEVENT", "END:VCALENDAR", ""]
    return "\r\n".join(lines)


def _assert_never_in_listings(result: core.ParseResult) -> None:
    assert all("kid_text" not in event for event in result.events)
    data = {"generated_at": FETCHED.isoformat(), "events": result.events}
    assert not event_schema.schema_errors(event_schema.file_validator(ROOT), data)
    assert MARK not in json.dumps(result.events)


# ------------------------------------------------------------------ the helper


def test_plain_text_tags_removed_spaces_collapsed():
    raw = "<p>Bring&nbsp;gloves.</p>\n\n<ul><li>Families   welcome</li></ul>"
    assert core.kid_text_from(raw) == "Bring gloves. Families welcome"
    assert core.kid_text_from("  one\n\ttwo  ") == "one two"


def test_cut_to_the_limit():
    text = core.kid_text_from("a" * (core.KID_TEXT_LIMIT + 500))
    assert text is not None and len(text) == core.KID_TEXT_LIMIT == 2000


def test_empty_gives_none():
    assert core.kid_text_from(None) is None
    assert core.kid_text_from("   \n") is None
    assert core.kid_text_from("<p> </p>") is None


# ------------------------------------------------------------------ tec_ical


def test_tec_ical_passes_the_description_as_kid_text():
    feed = _feed(MARK.replace(",", "\\,") + "\\n<b>Ages 8 and up.</b>")
    result = tec_ical.parse_with_report(feed, _source("tec_ical"), FETCHED)
    [event] = result.events
    assert result.kid_text == {event["id"]: f"{MARK} Ages 8 and up."}
    _assert_never_in_listings(result)
    assert MARK not in json.dumps(tec_ical.parse(feed, _source("tec_ical"), FETCHED))


def test_tec_ical_no_description_no_kid_text():
    result = tec_ical.parse_with_report(_feed(None), _source("tec_ical"), FETCHED)
    assert len(result.events) == 1 and result.kid_text == {}


def test_sensitive_listing_gets_no_kid_text():
    feed = _feed(MARK)
    for source in (_source("tec_ical", sensitive=True), _source("tec_ical", sensitive=None)):
        source = {k: v for k, v in source.items() if v is not None}
        result = tec_ical.parse_with_report(feed, source, FETCHED)
        assert len(result.events) == 1 and result.events[0]["sensitive"] is True
        assert result.kid_text == {}


def test_dropped_event_gets_no_kid_text():
    feed = _feed(MARK)
    result = tec_ical.parse_with_report(
        feed, _source("tec_ical", drop_titles=["planting"]), FETCHED
    )
    assert result.events == [] and result.kid_text == {}
    assert MARK not in json.dumps([vars(d) for d in result.dropped])


# ------------------------------------------------------------------ mec_events


def _mec_page(description: str) -> str:
    return (
        '<div class="mec-wrap"><article class="mec-event-article mec-toggle-202611-1">'
        '<h3 class="mec-event-title"><a href="https://group.example.org/e/1/">Orchard work day'
        '</a></h3><span class="mec-start-date-label">Tue, Nov 10</span>'
        '<span class="mec-start-time">10:00 am</span> - <span class="mec-end-time">12:00 pm'
        f'</span><div class="mec-event-description"><p>{description}</p></div>'
        "</article></div>"
    )


def test_mec_events_passes_the_description_as_kid_text():
    result = mec_events.parse_with_report(_mec_page(MARK), _source("mec_events"), FETCHED)
    [event] = result.events
    assert result.kid_text == {event["id"]: MARK}
    _assert_never_in_listings(result)


def test_mec_events_priced_event_dropped_with_no_kid_text():
    result = mec_events.parse_with_report(
        _mec_page(MARK + " Fee $5."), _source("mec_events"), FETCHED
    )
    assert result.events == [] and result.kid_text == {}


# ------------------------------------------------------------------ bl_events


def _bl_page(description: str) -> str:
    link = "https://group.example.org/bl_events/planting/?eDate=20261107"
    return (
        '<article class="the-event"><div class="date-desc">Saturday, November 7</div>'
        '<div class="time-desc">9:00 am - 12:00 pm</div>'
        f'<h2><a href="{link}">Community planting</a></h2>'
        f'<div class="desc"><p>{description}</p></div>'
        '<span class="the-location">Invented Park</span></article>'
    )


def test_bl_events_passes_the_teaser_as_kid_text():
    result = bl_events.parse_with_report(_bl_page(MARK), _source("bl_events"), FETCHED)
    [event] = result.events
    assert result.kid_text == {event["id"]: MARK}
    _assert_never_in_listings(result)


# ------------------------------------------------------------------ scrapers that read none


def test_parse_never_returns_kid_text():
    """parse() (the listings only) never carries it, for any page above."""
    for module, page in (
        (tec_ical, _feed(MARK)),
        (mec_events, _mec_page(MARK)),
        (bl_events, _bl_page(MARK)),
    ):
        events = module.parse(page, _source(module.NAME), FETCHED)
        assert events and MARK not in json.dumps(events)
