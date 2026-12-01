"""Every scraper in the package, by the name a source entry uses in `scraper:`."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime
from types import ModuleType

from pvscrapers.core import ParseResult, ReadNotAllowed, read_refusal
from pvscrapers.fetch import Fetcher
from pvscrapers.scrapers import (
    accordion_event_list,
    apostrophe_events,
    bl_events,
    handson_connect,
    mec_events,
    tec_ical,
)

# A stand-in for pvscrapers.browser.render: (source, fetcher) -> the page as shown.
Render = Callable[[dict, Fetcher], str]

SCRAPERS: dict[str, ModuleType] = {
    tec_ical.NAME: tec_ical,
    accordion_event_list.NAME: accordion_event_list,
    bl_events.NAME: bl_events,
    apostrophe_events.NAME: apostrophe_events,
    mec_events.NAME: mec_events,
    handson_connect.NAME: handson_connect,
}


def get(name: str) -> ModuleType:
    """The scraper module for a source entry's `scraper:` value."""
    try:
        return SCRAPERS[name]
    except KeyError:
        raise KeyError(f"no scraper named {name!r}; known: {', '.join(sorted(SCRAPERS))}") from None


def scrape(
    source: dict,
    fetcher: Fetcher,
    fetched_at: datetime | None = None,
    *,
    render: Render | None = None,
) -> ParseResult:
    """Fetch one source politely, then parse it. Fetch errors are raised, not hidden.

    First, the source's read rules (read_weekdays, read_from, read_until; see
    pvscrapers.core) are checked on the local date of `fetched_at`, so pass a time in
    the city's own zone. When they refuse, nothing is fetched and ReadNotAllowed is
    raised. A RENDERED scraper's page is opened by pvscrapers.browser.render, or by
    `render` when given (recordings and tests: the recorded page as shown).
    """
    scraper = get(source.get("scraper", ""))
    when = fetched_at or datetime.now(UTC)
    if why := read_refusal(source, when):
        raise ReadNotAllowed(why)
    if getattr(scraper, "RENDERED", False):
        if render is None:
            from pvscrapers import browser

            text = browser.render(source, fetcher).text
        else:
            text = render(source, fetcher)
    else:
        text = fetcher.fetch_source(source).text()
    return scraper.parse_with_report(text, source, when)
