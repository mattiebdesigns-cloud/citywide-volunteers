"""Scraper `handson_connect`: the project search results of a volunteer portal
that runs on HandsOn Connect (Points of Light's volunteer platform).

The search page builds its results with JavaScript, so this scraper is
RENDERED: `pvscrapers.scrapers.scrape` opens the page in a headless browser
(`pvscrapers.browser`, every request under the polite fetcher's rules) and
hands the page as shown to `parse_with_report`. The parse step itself never
touches the network.

Each result card gives a project's title and link, the organizer's name, the
date, the start time (sometimes with an end time), the length, and a place
line with a ZIP code. The page's markup is not fixed in code: the source entry
names the class of each part (below), so a change on the portal is a settings
change, re-checked against a fresh recording.

What it takes: title, organizer name, date, start time, length (or end time),
ZIP code, and the link to the project's own page on the portal. The listing's
`org_name` is the source's own `org_name` (the portal's owner), the title is
"<project title> · <organizer>", and the sign-up link is the project's page on
the portal, so every sign-up goes through the portal.

What it never takes: descriptions, images, street addresses, contact names,
email addresses, phone numbers, spots or volunteer counts, or anything about
who signed up. Only the parts named below are read.

Source entry options (besides those in `pvscrapers.core`):
    timezone          required: the cards show local times with no zone
    card_class        required: class of one result card
    title_class       required: class of the title; its first link is the project page
    date_class        required: class of the date ("January 18, 2027", "1/18/2027")
    time_class        class of the time ("9:00 AM", "9:00 AM - 12:00 PM"); may be the
                      same as date_class. Default: date_class
    duration_class    class of the length ("3 hours", "1 hour 30 minutes"). Optional
    organizer_class   class of the organizer's name. Optional
    location_class    class of the place line holding the ZIP code. Optional
    drop_organizers   list of names. A project whose organizer contains one of them
                      (case-insensitive) is dropped and reported: the organizer's own
                      page is the source for its projects.

Events it drops, each reported with a reason: no title; no link, or a link off the
portal's own site; no readable date or start time; outside the source's date window
(require_dates_from, require_dates_to); the source's title rules; an organizer in
drop_organizers; the same project twice.
"""

from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pvscrapers import html
from pvscrapers.core import Dropped, ParseResult, SourceDefaults, SourceError

NAME = "handson_connect"
RENDERED = True  # read through pvscrapers.browser, not Fetcher.fetch

_CLASS = re.compile(r"^[A-Za-z_][A-Za-z0-9_-]*$")
_MONTHS = {
    name: number
    for number, names in enumerate(
        [
            ("january", "jan"),
            ("february", "feb"),
            ("march", "mar"),
            ("april", "apr"),
            ("may",),
            ("june", "jun"),
            ("july", "jul"),
            ("august", "aug"),
            ("september", "sep", "sept"),
            ("october", "oct"),
            ("november", "nov"),
            ("december", "dec"),
        ],
        start=1,
    )
    for name in names
}
_WORD_DATE = re.compile(r"\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b")
_NUMBER_DATE = re.compile(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b")
_ISO_DATE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
_TIME = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*([AaPp])\.?\s*[Mm]\.?(?![A-Za-z])")
_HOURS = re.compile(r"(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b", re.IGNORECASE)
_MINUTES = re.compile(r"(\d+)\s*(?:minutes?|mins?)\b", re.IGNORECASE)
_ZIP = re.compile(r"\b(\d{5})(?:-\d{4})?\b")


def parse(page_text: str, source: dict, fetched_at: datetime) -> list[dict]:
    """Listings from one rendered page. No network. See parse_with_report."""
    return parse_with_report(page_text, source, fetched_at).events


def _class(source: dict, key: str, *, required: bool) -> str | None:
    value = source.get(key)
    if value is None and not required:
        return None
    if not (isinstance(value, str) and _CLASS.match(value)):
        raise SourceError(f"source entry {source.get('id', '?')!r}: {key} must be one class name")
    return value


def _zone(source: dict) -> ZoneInfo:
    name = source.get("timezone")
    if isinstance(name, str) and name.strip():
        try:
            return ZoneInfo(name)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    raise SourceError(f"source entry {source.get('id', '?')!r}: timezone must be an IANA zone")


def _organizer_rules(source: dict) -> tuple[str, ...]:
    names = source.get("drop_organizers") or []
    if not isinstance(names, list) or not all(isinstance(n, str) and n.strip() for n in names):
        raise SourceError(
            f"source entry {source.get('id', '?')!r}: drop_organizers must be a list of names"
        )
    return tuple(" ".join(n.split()).casefold() for n in names)


def parse_with_report(page_text: str, source: dict, fetched_at: datetime) -> ParseResult:
    """Listings from one rendered search page, plus every dropped project and why.

    Raises core.SourceError for a bad source entry (a broken scraper to report).
    """
    if fetched_at.tzinfo is None:
        raise ValueError("fetched_at needs a time zone")
    defaults = SourceDefaults.from_source(source)
    zone = _zone(source)
    card_cls = _class(source, "card_class", required=True)
    title_cls = _class(source, "title_class", required=True)
    date_cls = _class(source, "date_class", required=True)
    time_cls = _class(source, "time_class", required=False) or date_cls
    length_cls = _class(source, "duration_class", required=False)
    organizer_cls = _class(source, "organizer_class", required=False)
    place_cls = _class(source, "location_class", required=False)
    skip_organizers = _organizer_rules(source)
    page_url = source["url"]
    site = _origin(page_url)

    result = ParseResult()
    seen: set[str] = set()
    for card in html.parse(page_text).find_all(cls=card_cls):
        title_node = card.find(cls=title_cls)
        title = title_node.text() if title_node else ""
        organizer = _part(card, organizer_cls)
        when_text = _part(card, date_cls)
        day = _read_date(when_text)
        start_text = day.isoformat() if day else (when_text or None)

        def drop(reason: str, title: str = title, start: str | None = start_text) -> None:
            result.dropped.append(Dropped(title=title or "(no title)", start=start, reason=reason))

        if not title:
            drop("no title")
            continue
        link = _link(title_node, page_url) or _link(card, page_url)
        if link is None:
            drop("no link to the project's own page")
            continue
        if _origin(link) != site:
            drop("the project link is not on the portal's own site")
            continue
        if day is None:
            drop("no readable date")
            continue
        times = _read_times(_part(card, time_cls))
        if not times:
            drop("no start time on the card")
            continue
        start_at = datetime.combine(day, times[0], tzinfo=zone)
        start_text = start_at.isoformat()
        if why := defaults.date_filter(start_at):
            drop(why, start=start_text)
            continue
        if why := defaults.title_filter(title):
            drop(why, start=start_text)
            continue
        plain_organizer = " ".join(organizer.split()).casefold()
        if plain_organizer and any(name in plain_organizer for name in skip_organizers):
            drop("organizer has its own source (drop_organizers)", start=start_text)
            continue
        if link in seen:
            drop("the same project appears twice on the page", start=start_text)
            continue
        seen.add(link)

        length = _read_length(_part(card, length_cls))
        if length is not None:
            end_at = start_at + length
        elif len(times) > 1:
            end_at = datetime.combine(day, times[1], tzinfo=zone)
            end_at = end_at if end_at > start_at else None
        else:
            end_at = None
        place = _ZIP.search(_part(card, place_cls))
        listing_title = f"{title} · {organizer}" if organizer else title
        result.events.append(
            defaults.listing(
                own_id=_own_id(link),
                title=listing_title,
                start=start_at,
                end=end_at,
                address=place.group(1) if place else None,
                link=link,
                fetched_at=fetched_at,
            )
        )
    return result


def _own_id(link: str) -> str:
    """The project's own id: its page's path and query on the portal."""
    parts = urlsplit(link)
    return parts.path + (f"?{parts.query}" if parts.query else "")


def _origin(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme.lower()}://{parts.netloc.lower()}"


def _part(card: html.Node, cls: str | None) -> str:
    if cls is None:
        return ""
    found = card.find(cls=cls)
    return found.text() if found else ""


def _link(node: html.Node | None, page_url: str) -> str | None:
    if node is None:
        return None
    anchor = node if node.tag == "a" else node.find("a")
    href = (anchor.attrs.get("href") or "").strip() if anchor else ""
    if not href or href.startswith("#") or href.lower().startswith(("javascript:", "mailto:")):
        return None
    full = urljoin(page_url, href)
    return full if urlsplit(full).scheme in ("http", "https") else None


def _read_date(text: str) -> date | None:
    try:
        if m := _WORD_DATE.search(text):
            month = _MONTHS.get(m.group(1).lower())
            if month:
                return date(int(m.group(3)), month, int(m.group(2)))
        if m := _NUMBER_DATE.search(text):
            return date(int(m.group(3)), int(m.group(1)), int(m.group(2)))
        if m := _ISO_DATE.search(text):
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None
    return None


def _read_times(text: str) -> list[time]:
    found = []
    for m in _TIME.finditer(text):
        hour, minute = int(m.group(1)), int(m.group(2) or 0)
        if not (1 <= hour <= 12 and minute < 60):
            continue
        hour = hour % 12 + (12 if m.group(3).lower() == "p" else 0)
        found.append(time(hour, minute))
    return found


def _read_length(text: str) -> timedelta | None:
    hours = _HOURS.search(text)
    minutes = _MINUTES.search(text)
    if not hours and not minutes:
        return None
    total = timedelta(
        hours=float(hours.group(1)) if hours else 0, minutes=int(minutes.group(1)) if minutes else 0
    )
    return total if timedelta(0) < total <= timedelta(hours=24) else None
