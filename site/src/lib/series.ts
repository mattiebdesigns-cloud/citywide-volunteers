// One card for a recurring series (decision 0066 item 3; owner Q275 (a);
// PROJECT.md 2, 4). Worked out when the site builds, from `series_id` only:
// no new data is collected. Pure functions, so they can be tested without a build.
import type { Translator } from "../i18n/index.ts";
import type { Listing, PreparedListing, SiteSettings } from "./types.ts";
import { placeSpoken, placeText, spotsLabel, whenText } from "./words.ts";

type SeriesFields = Pick<Listing, "id" | "series_id" | "recurring">;

/** The series a listing belongs to, or null. A series id counts only on a recurring listing (event format rule). */
export function seriesOf(e: SeriesFields): string | null {
  return e.recurring === true && typeof e.series_id === "string" && e.series_id ? e.series_id : null;
}

/**
 * Every series with two or more dates, each with its dates in the order
 * given (the site's list is soonest first). A series with one date left is
 * an ordinary card.
 */
export function groupSeries<T extends SeriesFields>(listings: readonly T[]): Map<string, T[]> {
  const all = new Map<string, T[]>();
  for (const e of listings) {
    const key = seriesOf(e);
    if (!key) continue;
    const list = all.get(key);
    if (list) list.push(e);
    else all.set(key, [e]);
  }
  for (const [key, list] of all) if (list.length < 2) all.delete(key);
  return all;
}

type PlaceFields = Pick<Listing, "address" | "neighborhood_or_town" | "area">;

/** What makes two dates "the same place": the address, else the neighborhood, else the area. */
export function placeKey(e: PlaceFields): string {
  const pick = e.address?.trim() || e.neighborhood_or_town?.trim() || e.area || "";
  return pick.toLocaleLowerCase("en").replace(/\s+/g, " ");
}

/**
 * How many dates and places the whole series has. Always every date in the
 * file, whatever filters the visitor turns on (owner Q275.4 (a)): the count
 * is written into the page when it builds and the filters never change it.
 */
export function seriesCounts(members: readonly PlaceFields[]): { dates: number; places: number } {
  return { dates: members.length, places: new Set(members.map(placeKey)).size };
}

/** "9 dates, 8 places" */
export function seriesSummary(tr: Translator, counts: { dates: number; places: number }): string {
  return tr.t("series.summary", { dates: tr.plural("series.dates", counts.dates), places: tr.plural("series.places", counts.places) });
}

/** "This shift has 9 dates at 8 places" */
export function seriesHeading(tr: Translator, counts: { dates: number; places: number }): string {
  return tr.t("series.heading", { dates: tr.plural("series.dates", counts.dates), places: tr.plural("series.places", counts.places) });
}

/** One row in a series' list of dates: only what that date's own card already shows. */
export interface SeriesRow {
  id: string;
  when: string;
  datetime: string;
  place: string;
  placeSpoken: string;
  spots?: { label: string; full?: boolean };
}

export function seriesRows(
  tr: Translator,
  members: readonly PreparedListing[],
  settings: Pick<SiteSettings, "sections">,
  builtAt: Date,
): SeriesRow[] {
  return members.map((e) => ({
    id: e.id,
    when: whenText(tr, e),
    datetime: e.start,
    place: placeText(tr, e, settings),
    placeSpoken: placeSpoken(tr, e, settings),
    spots: spotsLabel(tr, e, builtAt),
  }));
}

/** What a card of a series says (design note 3A): "Next: ...", "Next place: ...", "9 dates, 8 places". */
export function seriesCardWords(
  tr: Translator,
  e: PreparedListing,
  members: readonly PreparedListing[],
  settings: Pick<SiteSettings, "sections">,
): { when: string; place: string; placeSpoken: string; seriesLine: string } {
  const spoken = placeSpoken(tr, e, settings);
  return {
    when: tr.t("series.next", { when: whenText(tr, e) }),
    place: tr.t("series.next_place", { place: placeText(tr, e, settings) }),
    placeSpoken: spoken ? tr.t("series.next_place", { place: spoken }) : "",
    seriesLine: seriesSummary(tr, seriesCounts(members)),
  };
}

/** Each listing id in a series of two or more dates, with its series id and every date of the series. */
export function seriesByListing<T extends SeriesFields>(listings: readonly T[]): Map<string, { series: string; members: T[] }> {
  const out = new Map<string, { series: string; members: T[] }>();
  for (const [series, members] of groupSeries(listings)) for (const m of members) out.set(m.id, { series, members });
  return out;
}
