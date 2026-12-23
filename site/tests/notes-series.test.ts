// Listing notes in three colour groups and one card for a recurring series
// (decision 0066 items 3 and 5; owner Q275: 1 (a), 2 (a), 3 (a), 4 (a);
// PROJECT.md 2, 4, 5). Run from site/: npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { astroBuild, buildFolder, removeFolder } from "./build-helper.ts";
import { createI18n } from "../src/i18n/index.ts";
import { foldSeries } from "../src/lib/filter-logic.ts";
import { groupSeries, placeKey, seriesCounts, seriesOf, seriesSummary } from "../src/lib/series.ts";
import { cardNotes, cardStart, pageNotes } from "../src/lib/words.ts";
import type { EventsFile, SiteSettings } from "../src/lib/types.ts";

const site = fileURLToPath(new URL("..", import.meta.url));
const settings: SiteSettings = JSON.parse(readFileSync(join(site, "settings.example.json"), "utf8"));
const sample: EventsFile = JSON.parse(readFileSync(join(site, "../docs/examples/events.sample.json"), "utf8"));
const languageFiles = Object.fromEntries(
  ["en", "es"].map((code) => [code, JSON.parse(readFileSync(join(site, `src/i18n/${code}.json`), "utf8"))]),
);
const i18n = createI18n(settings, languageFiles);
const en = i18n.translator("en");

// ---- The card's two-state box (owner, 2026-12-23) ----

test("the card's box says 'Prep first' for an application, required training or background checks, or an unknown way to join; 'Just sign up' otherwise", () => {
  const es = i18n.translator("es");
  const plain = { training_required: null, clearances_required: null } as const;
  for (const join_method of ["drop_in", "signup"] as const) {
    assert.deepEqual(cardStart(en, { ...plain, join_method }), { state: "go", label: "Just sign up" });
    assert.deepEqual(cardStart(en, { join_method, training_required: false, clearances_required: false }), { state: "go", label: "Just sign up" });
    assert.equal(cardStart(en, { ...plain, join_method, training_required: true }).state, "prep");
    assert.equal(cardStart(en, { ...plain, join_method, clearances_required: true }).state, "prep");
  }
  assert.deepEqual(cardStart(en, { ...plain, join_method: "application" }), { state: "prep", label: "Prep first" });
  assert.equal(cardStart(en, { ...plain, join_method: "unknown" }).state, "prep", "the organizer has to be asked first");
  assert.deepEqual(cardStart(es, { ...plain, join_method: "signup" }), { state: "go", label: "Solo inscribirse" });
  assert.deepEqual(cardStart(es, { ...plain, join_method: "application" }), { state: "prep", label: "Prepararse antes" });
});

// ---- Series: plain functions ----

test("a series id counts only on a recurring listing; a series of one date is an ordinary card", () => {
  assert.equal(seriesOf({ id: "a", series_id: "s", recurring: true }), "s");
  assert.equal(seriesOf({ id: "a", series_id: "s", recurring: false }), null);
  assert.equal(seriesOf({ id: "a", series_id: null, recurring: true }), null);
  assert.equal(seriesOf({ id: "a", series_id: "", recurring: true }), null);
  const g = groupSeries([
    { id: "1", series_id: "s", recurring: true },
    { id: "2", series_id: "t", recurring: true },
    { id: "3", series_id: "s", recurring: true },
    { id: "4", series_id: null, recurring: false },
  ]);
  assert.deepEqual([...g.keys()], ["s"]);
  assert.deepEqual(g.get("s")!.map((e) => e.id), ["1", "3"], "dates keep the list's order");
});

test("places: the address, else the neighborhood, else the area; case and spaces do not make a new place", () => {
  const a = { address: "100 Example St", neighborhood_or_town: "X", area: "y" };
  const b = { address: " 100  example st ", neighborhood_or_town: "Z", area: "y" };
  const c = { address: null, neighborhood_or_town: "Kensington", area: "y" };
  const d = { address: null, neighborhood_or_town: null, area: "y" };
  assert.equal(placeKey(a), placeKey(b));
  assert.equal(placeKey(c), "kensington");
  assert.equal(placeKey(d), "y");
  assert.deepEqual(seriesCounts([a, b, c, d]), { dates: 4, places: 3 });
});

test("'3 dates, 2 places' and its singular, in both languages", () => {
  assert.equal(seriesSummary(en, { dates: 3, places: 2 }), "3 dates, 2 places");
  assert.equal(seriesSummary(en, { dates: 2, places: 1 }), "2 dates, 1 place");
  assert.equal(seriesSummary(i18n.translator("es"), { dates: 3, places: 1 }), "3 fechas, 1 lugar");
});

test("folding: of each series only the first date that passed stays; other cards unchanged; the map keeps every date", () => {
  const items = [
    { series: "s", visible: false },
    { series: "", visible: true },
    { series: "s", visible: true },
    { series: "s", visible: true },
    { series: "t", visible: true },
    { series: "", visible: false },
  ];
  assert.deepEqual(foldSeries(items), [false, true, true, false, true, false]);
  assert.deepEqual(foldSeries(items, true), items.map((i) => i.visible));
  assert.deepEqual(foldSeries([]), []);
});

// ---- Notes: plain functions ----

const blank = {
  join_method: "signup",
  min_age: null,
  training_required: null,
  clearances_required: null,
  group_friendly: null,
  spanish_spoken: "unknown",
  team_required: false,
} as const;

test("card notes: Before you go first, then the minimum age; unknown shows nothing", () => {
  assert.deepEqual(cardNotes(en, blank), []);
  assert.deepEqual(cardNotes(en, { ...blank, training_required: false, clearances_required: false }), []);
  const n = cardNotes(en, { ...blank, min_age: 16, training_required: true, clearances_required: true });
  assert.deepEqual(
    n.map((x) => [x.kind, x.icon]),
    [
      ["before", "training"],
      ["before", "idcheck"],
      ["who", "age"],
    ],
  );
  assert.equal(n[2].label, en.t("listing.min_age", { age: "16" }));
});

test("page notes: an application lists what it involves under its first line; the age then is not said twice", () => {
  const p = pageNotes(en, { ...blank, join_method: "application", min_age: 18, training_required: true, clearances_required: true });
  assert.equal(p.before.length, 1);
  assert.equal(p.before[0].label, en.t("filters.join.application"));
  assert.deepEqual(p.before[0].needs, [
    en.t("listing.requires_application"),
    en.t("listing.requires_clearances"),
    en.t("listing.requires_training"),
    en.t("listing.min_age", { age: "18" }),
  ]);
  assert.ok(!p.who.some((n) => n.key === "age"));
});

test("page notes: other listings split into Before you go and Who can come; a Volunteer Team never says Good for groups", () => {
  const p = pageNotes(en, { ...blank, min_age: 14, training_required: false, clearances_required: true, group_friendly: true, spanish_spoken: true });
  assert.deepEqual(p.before.map((n) => n.key), ["clearances"]);
  assert.deepEqual(p.who.map((n) => n.key), ["age", "groups", "spanish", "no_training"]);
  const team = pageNotes(en, { ...blank, group_friendly: true, team_required: true });
  assert.ok(!team.who.some((n) => n.key === "groups"));
  assert.deepEqual(pageNotes(en, blank), { before: [], who: [] });
});

// ---- A real build ----

const shift = (iso: string) => iso.replace(/^20(\d\d)/, (_, yy) => `21${yy}`);
/** The same wall-clock time and offset, some weeks later (the sample's dates are mid-October, so no clock change). */
const weekLater = (iso: string, weeks: number) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 7 * weeks)).toISOString().slice(0, 10) + iso.slice(10);
};

const SERIES = "series-test-1";
const firstId = "3f9a1c0e7b2d4a6f";
const secondId = "3f9a1c0e7b2d4a70";
const thirdId = "3f9a1c0e7b2d4a71";
const appId = "b74d0e2a19c6f851";

function seriesEvents(dir: string): string {
  const file = structuredClone(sample);
  const base = file.events.find((e) => e.id === firstId)!;
  base.recurring = true;
  base.series_id = SERIES;
  const second = { ...structuredClone(base), id: secondId, start: weekLater(base.start, 1), end: base.end && weekLater(base.end, 1) };
  const third = {
    ...structuredClone(base),
    id: thirdId,
    start: weekLater(base.start, 2),
    end: base.end && weekLater(base.end, 2),
    address: "200 Other Street",
  };
  file.events.push(second, third);
  for (const e of file.events) {
    e.start = shift(e.start);
    if (e.end) e.end = shift(e.end);
  }
  const path = join(dir, "events.json");
  writeFileSync(path, JSON.stringify(file));
  return path;
}

/** One list item of a list page, up to the next one. */
const li = (html: string, id: string) => {
  const at = html.indexOf(`<li data-id="${id}"`);
  assert.ok(at >= 0, `card ${id}`);
  const next = html.indexOf('<li data-id="', at + 10);
  return html.slice(at, next > 0 ? next : html.indexOf("</ul>", at));
};
const decode = (s: string) =>
  s.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const text = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

test("built pages: one card per series with its dates closed until tapped; note pills on cards; three note groups on listing pages", () => {
  const dir = buildFolder();
  try {
    const out = astroBuild(dir, { PV_EVENTS: seriesEvents(dir) });
    const read = (p: string) => readFileSync(join(out, p), "utf8");
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const home = read(`${lang}/index.html`);

      // Series card: the first date shows, the others wait hidden for the filters.
      const first = li(home, firstId);
      assert.match(first, new RegExp(`^<li data-id="${firstId}" data-series="${SERIES}"(?![^>]*hidden)`));
      assert.match(li(home, secondId), /^<li[^>]* hidden/);
      assert.match(li(home, thirdId), /^<li[^>]* hidden/);
      assert.ok(text(first).includes(seriesSummary(tr, { dates: 3, places: 2 })), `${lang}: 3 dates, 2 places`);
      assert.ok(first.includes('class="card__line series-line'), `${lang}: series line on the card`);
      // The dates: a closed <details> (owner Q275.3 (a)), one link per date to its own page.
      assert.match(first, /<details class="disclosure disclosure--attached[^"]*"(?![^>]*\bopen\b)/);
      assert.equal((first.match(/data-series-row=/g) ?? []).length, 3);
      for (const id of [firstId, secondId, thirdId]) assert.ok(first.includes(`/listing/${id}`), `${lang}: link to ${id}`);
      assert.ok(!li(home, secondId).includes("data-series-dates"), "the list of dates is in the page once");
      // The count before any script runs counts the series once.
      assert.ok(home.includes(tr.plural("results.count", sample.events.length)), `${lang}: count is every listing, the series once`);

      // Note pills after How to join (owner Q275.2 (a)).
      const app = li(home, appId);
      for (const k of ["listing.training_required", "listing.clearances_required"]) {
        assert.ok(app.includes(`pill--before`) && text(app).includes(tr.t(k)), `${lang}: ${k} pill`);
      }
      assert.ok(app.includes("pill--who") && text(app).includes(tr.t("listing.min_age", { age: tr.formatNumber(18) })), `${lang}: age pill`);
      const join = app.indexOf("pill--join");
      assert.ok(join >= 0 && join < app.indexOf("pill--before"), "notes come after How to join");

      // Listing page of a later date: the series heading and "(this date)", not a link to itself.
      const page = read(`${lang}/listing/${secondId}/index.html`);
      assert.ok(text(page).includes(tr.t("series.heading", { dates: tr.plural("series.dates", 3), places: tr.plural("series.places", 2) })));
      assert.match(page, /date-row--current[^>]*data-series-row="3f9a1c0e7b2d4a70"[\s\S]*?aria-current="page"/);
      const current = page.slice(page.indexOf("date-row--current"), page.indexOf("</li>", page.indexOf("date-row--current")));
      assert.ok(!current.includes("<a "), "the date you are on is not a link");
      assert.ok(text(current).includes(tr.t("series.this_date")));
      assert.ok(!text(page).includes(tr.t("listing.recurring")), "the series list replaces the 'Repeats' tag");

      // Listing page notes in groups: application needs under "Apply", in order.
      const ap = read(`${lang}/listing/${appId}/index.html`);
      assert.ok(ap.includes('data-note-group="before"'));
      assert.ok(text(ap).includes(tr.t("notes.before.heading")));
      const needs = ap.slice(ap.indexOf("note-item__needs"), ap.indexOf("</ul>", ap.indexOf("note-item__needs")));
      const order = ["listing.requires_application", "listing.requires_clearances", "listing.requires_training"].map((k) => text(needs).indexOf(tr.t(k)));
      assert.ok(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), `${lang}: needs in order ${order}`);
      // The base listing: training not needed and age 14 under "Who can come".
      const base = read(`${lang}/listing/${firstId}/index.html`);
      const who = base.slice(base.indexOf('data-note-group="who"'), base.indexOf("</section>", base.indexOf('data-note-group="who"')));
      assert.ok(text(who).includes(tr.t("notes.who.heading")) && text(who).includes(tr.t("listing.no_training")));
      assert.ok(!base.includes('data-note-group="before"'), "no empty group");
    }
  } finally {
    removeFolder(dir);
  }
});
