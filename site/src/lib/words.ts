// The words shown for one listing, in one language. Every word comes from the
// translation files (PROJECT.md 5); organization text goes in as placeholders.
import { searchText } from "./search.ts";
import type { Translator } from "../i18n/index.ts";
import { spotsStatus } from "./prepare.ts";
import type { PreparedListing, SiteSettings } from "./types.ts";
import type { IconName } from "../components/ui/icons.ts";
import { kidLabel, kidValue } from "./kid.ts";

export function timeText(tr: Translator, e: PreparedListing): string {
  const start = tr.formatTime(e.start);
  return e.end ? tr.t("listing.time_range", { start, end: tr.formatTime(e.end) }) : tr.t("listing.starts_at", { start });
}

/** "Tuesday, October 20, 2026, 6:00 PM to 8:30 PM" */
export function whenText(tr: Translator, e: PreparedListing): string {
  return tr.t("listing.date_time", { date: tr.formatDate(e.start), time: timeText(tr, e) });
}

/**
 * A section's name in this language, from `sections` in the settings file
 * (decision 0013), the same way area names work. Empty for null, an unknown
 * id, or settings with no `sections`, so the page can leave it out.
 */
export function sectionName(
  tr: Translator,
  settings: Pick<SiteSettings, "sections">,
  id: string | null | undefined,
): string {
  const section = id ? settings.sections?.find((s) => s.id === id) : undefined;
  return section ? tr.setting(section.name) : "";
}

/** The place fields shared by listings and flexible opportunities. */
type Place = Pick<PreparedListing, "section" | "neighborhood_or_town" | "area">;

/** Section and neighborhood, when both are known and differ; otherwise null. */
function placePair(tr: Translator, e: Place, settings: Pick<SiteSettings, "sections">) {
  const section = sectionName(tr, settings, e.section);
  const neighborhood = e.neighborhood_or_town?.trim() ?? "";
  return section && neighborhood && !sameName(section, neighborhood) ? { section, neighborhood } : null;
}

/**
 * The card's place line (decision 0013): "River Wards · Kensington"
 * (listing.place_pair). Only one of section and neighborhood known: that one.
 * Neither: the area's name, as before. The neighborhood is a proper name and
 * is never translated.
 */
export function placeText(tr: Translator, e: Place, settings: Pick<SiteSettings, "sections">): string {
  const pair = placePair(tr, e, settings);
  if (pair) return tr.t("listing.place_pair", pair);
  return sectionName(tr, settings, e.section) || e.neighborhood_or_town?.trim() || tr.areaName(e.area);
}

/**
 * What a screen reader says for the place line when it is a pair: "River
 * Wards, Kensington" (listing.place_pair_spoken), since the dot between them
 * is read out or skipped. Empty when the line is one name, which reads fine.
 */
export function placeSpoken(tr: Translator, e: Place, settings: Pick<SiteSettings, "sections">): string {
  const pair = placePair(tr, e, settings);
  return pair ? tr.t("listing.place_pair_spoken", pair) : "";
}

/** The detail page's place lines: address, neighborhood, section, area; empties and repeats left out. */
export function whereLines(tr: Translator, e: PreparedListing, settings: Pick<SiteSettings, "sections">): string[] {
  const lines: string[] = [];
  for (const line of [e.address, e.neighborhood_or_town, sectionName(tr, settings, e.section), tr.areaName(e.area)]) {
    const text = line?.trim();
    if (text && !lines.some((l) => sameName(l, text))) lines.push(text);
  }
  return lines;
}

function sameName(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;
}

export function joinLabel(tr: Translator, e: PreparedListing): string {
  return tr.t(`filters.join.${e.join_method}`);
}

/** Listing type words, except for plain service shifts, which need no label. */
export function typeLabel(tr: Translator, e: PreparedListing): string | undefined {
  return e.type === "service" ? undefined : tr.t(`filters.type.${e.type}`);
}

export function businessLabel(tr: Translator, e: PreparedListing): string | undefined {
  return e.host_type === "business-led" ? tr.listName("host_types", "business-led") || undefined : undefined;
}

/** "Full", "6 spots left as of Monday", or nothing (decisions 0008, 0011). */
export function spotsLabel(
  tr: Translator,
  e: PreparedListing,
  builtAt: Date,
): { label: string; full?: boolean } | undefined {
  const status = spotsStatus(e, builtAt);
  if (!status) return undefined;
  if (status.kind === "full") return { label: tr.t("listing.full"), full: true };
  return status.withinWeek
    ? { label: tr.plural("listing.spots_left", status.count, { day: tr.formatWeekday(e.last_seen_at) }) }
    : { label: tr.plural("listing.spots_left_on", status.count, { date: tr.formatDate(e.last_seen_at) }) };
}

/** One short fact line on a card; `{name}` in the template is where `value` goes. */
export type CardFact = { template: string; name: string; value: string; lang?: string };

/**
 * Splits a translated sentence around one placeholder, so the page can put
 * the value in its own element, e.g. an organization's name marked with its
 * own language: "Hosted by {org}" gives ["Hosted by ", ""]. If the
 * placeholder is missing, the value goes at the end.
 */
export function splitAround(text: string, name: string): [string, string] {
  const mark = `{${name}}`;
  const at = text.indexOf(mark);
  return at === -1 ? [`${text} `, ""] : [text.slice(0, at), text.slice(at + mark.length)];
}

/**
 * What a card is searched by, in the page's language (owner, 2026-11-08):
 * title, organization, neighborhood, section, cause and how to join.
 */
export function cardSearchText(
  tr: Translator,
  e: Place & Pick<PreparedListing, "title" | "org_name" | "cause" | "join_method" | "machine_translations">,
  settings: Pick<SiteSettings, "sections">,
): string {
  return searchText([
    e.title,
    // The machine translation shown on this page's cards, too (decision 0036).
    e.machine_translations?.[tr.lang]?.title,
    e.org_name,
    e.neighborhood_or_town,
    sectionName(tr, settings, e.section),
    tr.causeName(e.cause),
    tr.t(`filters.join.${e.join_method}`),
  ]);
}

// ---- Listing notes in colour groups (decision 0066 item 5; owner Q275 (a)) ----

type NoteFields = Pick<
  PreparedListing,
  "join_method" | "min_age" | "training_required" | "clearances_required" | "group_friendly" | "spanish_spoken" | "team_required"
> &
  Partial<Pick<PreparedListing, "kid_friendly">>;

/** One note pill on a card: "before" (Before you go) or "who" (the minimum age). Icon names are pv-design's (icons.ts). */
export type CardNote = { kind: "before" | "who"; icon: "training" | "idcheck" | "age" | "welcome"; label: string };

/**
 * The note pills on a card (owner Q275.2 (a)): the "Before you go" notes and
 * the minimum age, the facts that can stop someone from going. Shown after
 * How to join on dated, Flexible and Team cards alike. Only what the
 * organization's page says: unknown (null) shows nothing. Last, the Kid
 * friendly tag (decision 0082), also in the "who" group; a series card passes
 * its series' value in `kid_friendly` (lib/kid.ts seriesKid).
 */
export function cardNotes(
  tr: Translator,
  e: Pick<NoteFields, "min_age" | "training_required" | "clearances_required" | "kid_friendly">,
): CardNote[] {
  const out: CardNote[] = [];
  if (e.training_required === true) out.push({ kind: "before", icon: "training", label: tr.t("listing.training_required") });
  if (e.clearances_required === true) out.push({ kind: "before", icon: "idcheck", label: tr.t("listing.clearances_required") });
  if (e.min_age !== null && e.min_age !== undefined) {
    out.push({ kind: "who", icon: "age", label: tr.t("listing.min_age", { age: tr.formatNumber(e.min_age) }) });
  }
  const kid = kidValue(e);
  if (kid) out.push({ kind: "who", icon: "welcome", label: kidLabel(tr, kid) });
  return out;
}

/** The card's two-state box: "go" (Just sign up) or "prep" (Prep first). */
export type CardStart = { state: "go" | "prep"; label: string };

/**
 * The box at the bottom left of a card (owner, 2026-12-23, mock-ups v14 to
 * v19): "Prep first" when something comes before the first shift (an
 * application, required training, required background checks, or a listing
 * whose way to join is not known, so the organizer has to be asked first);
 * "Just sign up" otherwise. A minimum age or a short note is not a step.
 * The pills under "More info" still say which it is.
 */
export function cardStart(
  tr: Translator,
  e: Pick<NoteFields, "join_method" | "training_required" | "clearances_required">,
): CardStart {
  const prep =
    e.join_method === "application" || e.join_method === "unknown" || e.training_required === true || e.clearances_required === true;
  return prep ? { state: "prep", label: tr.t("listing.start_prep") } : { state: "go", label: tr.t("listing.start_go") };
}

/** One note on a listing page; `needs` is the asterisk list under "Apply on host's site". */
export type PageNote = { key: string; icon: IconName; label: string; hint?: string; needs?: string[] };

/**
 * The listing page's "Before you go" and "Who can come" groups (design note
 * 2026-11-17, Option A; owner Q275.1 (a)). "Please note" depends on the
 * page's own facts (time note, address, business-led) and is put together there.
 * An application lists what it involves under its first line (owner,
 * 2026-11-18); the minimum age then moves there, so it is not said twice.
 */
export function pageNotes(tr: Translator, e: NoteFields): { before: PageNote[]; who: PageNote[] } {
  const before: PageNote[] = [];
  const who: PageNote[] = [];
  const age = e.min_age !== null && e.min_age !== undefined ? tr.t("listing.min_age", { age: tr.formatNumber(e.min_age) }) : "";
  if (e.join_method === "application") {
    const needs = [tr.t("listing.requires_application")];
    if (e.clearances_required === true) needs.push(tr.t("listing.requires_clearances"));
    if (e.training_required === true) needs.push(tr.t("listing.requires_training"));
    if (age) needs.push(age);
    before.push({ key: "application", icon: "apply", label: tr.t("filters.join.application"), needs });
  } else {
    if (e.training_required === true) before.push({ key: "training", icon: "training", label: tr.t("listing.training_required") });
    if (e.clearances_required === true) before.push({ key: "clearances", icon: "idcheck", label: tr.t("listing.clearances_required") });
    if (age) who.push({ key: "age", icon: "age", label: age });
  }
  // Kid friendly (decision 0082): our guess carries a line saying to check with the organization.
  const kid = kidValue(e);
  if (kid) who.push({ key: "kid", icon: "welcome", label: kidLabel(tr, kid), hint: kid === "assumed" ? tr.t("kid.assumed_note") : undefined });
  // A listing that needs a Volunteer Team never also says "Good for groups" (owner, 2026-11-08).
  if (e.group_friendly === true && !e.team_required) who.push({ key: "groups", icon: "team", label: tr.t("listing.group_friendly") });
  if (e.spanish_spoken === true) who.push({ key: "spanish", icon: "globe", label: tr.t("listing.spanish_spoken") });
  if (e.training_required === false) who.push({ key: "no_training", icon: "check", label: tr.t("listing.no_training") });
  return { before, who };
}
