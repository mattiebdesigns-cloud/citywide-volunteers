// Kid friendly tag and filter (decision 0082; PROJECT.md 2, 4, 5).
// Run from site/: npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { astroBuild, buildFolder, removeFolder } from "./build-helper.ts";
import { createI18n } from "../src/i18n/index.ts";
import {
  EMPTY_FILTERS,
  EMPTY_FLEXIBLE_FILTERS,
  activeCount,
  flexibleActiveCount,
  flexibleMatches,
  matches,
  type CardFacts,
} from "../src/lib/filter-logic.ts";
import { kidAttr, kidMatches, kidValue, seriesKid } from "../src/lib/kid.ts";
import { cardNotes, pageNotes } from "../src/lib/words.ts";
import type { EventsFile, Listing, OpportunitiesFile, SiteSettings } from "../src/lib/types.ts";

const site = fileURLToPath(new URL("..", import.meta.url));
const settings: SiteSettings = JSON.parse(readFileSync(join(site, "settings.example.json"), "utf8"));
const sample: EventsFile = JSON.parse(readFileSync(join(site, "../docs/examples/events.sample.json"), "utf8"));
const oppSample: OpportunitiesFile = JSON.parse(readFileSync(join(site, "../docs/examples/opportunities.sample.json"), "utf8"));
const languageFiles = Object.fromEntries(
  ["en", "es"].map((code) => [code, JSON.parse(readFileSync(join(site, `src/i18n/${code}.json`), "utf8"))]),
);
const i18n = createI18n(settings, languageFiles);
const en = i18n.translator("en");

// ---- The value ----

test("kid_friendly: a missing field, null or an unknown value is not tagged", () => {
  assert.equal(kidValue({}), null, "older files leave the field out");
  assert.equal(kidValue({ kid_friendly: null }), null);
  for (const bad of ["", "yes", "ORG", true, 1]) assert.equal(kidValue({ kid_friendly: bad }), null, String(bad));
  for (const v of ["org", "assumed", "teen"]) assert.equal(kidValue({ kid_friendly: v }), v);
  assert.equal(kidAttr(null), "");
  assert.equal(kidAttr("teen"), "teen");
});

test("a series is tagged only when every date agrees; mixed is not tagged", () => {
  assert.equal(seriesKid([{ kid_friendly: "org" }, { kid_friendly: "org" }]), "org");
  assert.equal(seriesKid([{ kid_friendly: "teen" }, { kid_friendly: "teen" }, { kid_friendly: "teen" }]), "teen");
  assert.equal(seriesKid([{ kid_friendly: "org" }, { kid_friendly: null }]), null);
  assert.equal(seriesKid([{ kid_friendly: "org" }, {}]), null, "a date without the field breaks agreement");
  assert.equal(seriesKid([{ kid_friendly: "org" }, { kid_friendly: "assumed" }]), null, "org and our guess differ");
  assert.equal(seriesKid([{}, { kid_friendly: null }]), null);
  assert.equal(seriesKid([]), null);
});

// ---- Card pills and listing-page notes ----

const blank = {
  join_method: "signup",
  min_age: null,
  training_required: null,
  clearances_required: null,
  group_friendly: null,
  spanish_spoken: "unknown",
  team_required: false,
} as const;

test("card: one 'who' pill with the welcome icon for each value, after the minimum age; none when not tagged", () => {
  for (const lang of ["en", "es"]) {
    const tr = i18n.translator(lang);
    for (const v of ["org", "assumed", "teen"] as const) {
      const n = cardNotes(tr, { ...blank, kid_friendly: v });
      assert.deepEqual(n, [{ kind: "who", icon: "welcome", label: tr.t(`kid.tag_${v}`) }], `${lang} ${v}`);
    }
    const withAge = cardNotes(tr, { ...blank, min_age: 14, kid_friendly: "teen" });
    assert.deepEqual(withAge.map((x) => x.icon), ["age", "welcome"]);
  }
  assert.deepEqual(cardNotes(en, blank), [], "field missing");
  assert.deepEqual(cardNotes(en, { ...blank, kid_friendly: null }), []);
  assert.equal(en.t("kid.tag_org"), "Kid friendly");
  assert.equal(en.t("kid.tag_assumed"), "Kid friendly (our guess)");
  assert.equal(en.t("kid.tag_teen"), "Teen");
});

test("listing page: the tag is under 'Who can come'; only our guess carries the 'check with the organization' line", () => {
  for (const lang of ["en", "es"]) {
    const tr = i18n.translator(lang);
    const assumed = pageNotes(tr, { ...blank, kid_friendly: "assumed" }).who.find((n) => n.key === "kid");
    assert.deepEqual(assumed, { key: "kid", icon: "welcome", label: tr.t("kid.tag_assumed"), hint: tr.t("kid.assumed_note") });
    for (const v of ["org", "teen"] as const) {
      const n = pageNotes(tr, { ...blank, kid_friendly: v }).who.find((x) => x.key === "kid");
      assert.equal(n?.label, tr.t(`kid.tag_${v}`));
      assert.equal(n?.hint, undefined, `${v}: no guess note`);
    }
    // An application moves the age into its list; the tag stays under "Who can come".
    const app = pageNotes(tr, { ...blank, join_method: "application", min_age: 16, kid_friendly: "teen" });
    assert.ok(app.who.some((n) => n.key === "kid"));
  }
  assert.equal(pageNotes(en, blank).who.find((n) => n.key === "kid"), undefined, "field missing");
});

// ---- Filter ----

const card: CardFacts = {
  id: "x",
  date: "2026-10-24",
  weekday: 6,
  time: "morning",
  area: "a",
  cause: "food",
  type: "service",
  join: "drop_in",
  training: "false",
  spanish: "unknown",
  host: "",
  faith: "",
  activities: [],
  team: "false",
  kind: "dated",
};
const none = new Set<string>();

test("Kid friendly filter: org, our guess and teen match; untagged and missing do not; off shows everything", () => {
  assert.equal(kidMatches("org") && kidMatches("assumed") && kidMatches("teen"), true);
  assert.equal(kidMatches("") || kidMatches("null") || kidMatches("yes"), false);
  const on = { ...EMPTY_FILTERS, kid: true };
  for (const v of ["org", "assumed", "teen"]) assert.equal(matches({ ...card, kid: v }, on, "2026-10-20", none), true, v);
  assert.equal(matches({ ...card, kid: "" }, on, "2026-10-20", none), false);
  assert.equal(matches(card, on, "2026-10-20", none), false, "a page without data-kid");
  assert.equal(matches(card, EMPTY_FILTERS, "2026-10-20", none), true, "off");
  assert.equal(matches({ ...card, kind: "flexible", kid: "teen" }, { ...on, kind: "flexible" }, "2026-10-20", none), true);
  assert.equal(activeCount(on), 2, "counts as one filter, after Kind");

  const f = { section: "", cause: "", join: "" };
  const flexOn = { ...EMPTY_FLEXIBLE_FILTERS, kid: "only" };
  for (const v of ["org", "assumed", "teen"]) assert.equal(flexibleMatches({ ...f, kid: v }, flexOn), true, v);
  assert.equal(flexibleMatches({ ...f, kid: "" }, flexOn), false);
  assert.equal(flexibleMatches(f, flexOn), false, "field missing");
  assert.equal(flexibleMatches(f, EMPTY_FLEXIBLE_FILTERS), true);
  assert.equal(flexibleActiveCount(flexOn), 1);
});

// ---- A real build ----

const shift = (iso: string) => iso.replace(/^20(\d\d)/, (_, yy) => `21${yy}`);
const weekLater = (iso: string, weeks: number) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 7 * weeks)).toISOString().slice(0, 10) + iso.slice(10);
};

const orgSeriesFirst = "3f9a1c0e7b2d4a6f"; // series of 2, both "org"
const orgSeriesSecond = "3f9a1c0e7b2d4b01";
const assumedId = "8c21e5d94f0a7b33";
const teenId = "b74d0e2a19c6f851";
const sensitiveId = "e05f6a3b8d1c2e97"; // field left out, as in older files
const mixedFirst = "5a8e2c71d4b09f36"; // series of 2: "org" then null
const mixedSecond = "5a8e2c71d4b09f37";
const teenOpp = "sample-garden-open-volunteering";

function inputs(dir: string): { PV_EVENTS: string; PV_OPPORTUNITIES: string } {
  const file = structuredClone(sample);
  const byId = (id: string) => file.events.find((e) => e.id === id)!;
  const later = (base: Listing, id: string, kid: Listing["kid_friendly"]): Listing => ({
    ...structuredClone(base),
    id,
    start: weekLater(base.start, 1),
    end: base.end && weekLater(base.end, 1),
    kid_friendly: kid,
  });
  const org = byId(orgSeriesFirst);
  Object.assign(org, { recurring: true, series_id: "kid-org", kid_friendly: "org" });
  byId(assumedId).kid_friendly = "assumed";
  byId(teenId).kid_friendly = "teen";
  delete byId(sensitiveId).kid_friendly;
  const mixed = byId(mixedFirst);
  Object.assign(mixed, { recurring: true, series_id: "kid-mixed", kid_friendly: "org" });
  file.events.push(later(org, orgSeriesSecond, "org"), later(mixed, mixedSecond, null));
  for (const e of file.events) {
    e.start = shift(e.start);
    if (e.end) e.end = shift(e.end);
  }
  const opps = structuredClone(oppSample);
  opps.opportunities.find((o) => o.id === teenOpp)!.kid_friendly = "teen";
  const events = join(dir, "events.json");
  const opportunities = join(dir, "opportunities.json");
  writeFileSync(events, JSON.stringify(file));
  writeFileSync(opportunities, JSON.stringify(opps));
  return { PV_EVENTS: events, PV_OPPORTUNITIES: opportunities };
}

const li = (html: string, id: string) => {
  const at = html.indexOf(`<li data-id="${id}"`);
  assert.ok(at >= 0, `card ${id}`);
  const next = html.indexOf('<li data-id="', at + 10);
  return html.slice(at, next > 0 ? next : html.indexOf("</ul>", at));
};
const decode = (s: string) =>
  s.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const text = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
/** The words of each "who" pill on a card. */
const whoPills = (card: string) =>
  [...card.matchAll(/<span class="pill pill--who[^"]*"[^>]*>([\s\S]*?)<\/span>\s*(?=<span class="pill|<\/)/g)].map((m) => text(m[1]));
/** The card's data-kid value; an attribute with no value (Astro writes "" that way) reads as "". */
const kidAttrOf = (card: string) => {
  const m = card.match(/^<li[^>]*\sdata-kid(?:="([^"]*)")?[\s>]/);
  return m ? (m[1] ?? "") : undefined;
};

test("built pages: Kid friendly pills, series agreement, listing-page note and the filter on every list page", () => {
  const dir = buildFolder();
  try {
    const out = astroBuild(dir, inputs(dir));
    const read = (p: string) => readFileSync(join(out, p), "utf8");
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const tags = ["org", "assumed", "teen"].map((v) => tr.t(`kid.tag_${v}`));
      const home = read(`${lang}/index.html`);

      // The filter: one on/off choice with its hint.
      assert.equal((home.match(/data-filter-toggle="kid"/g) ?? []).length, 1, `${lang}: one Kid friendly choice`);
      assert.ok(text(home).includes(tr.t("kid.filter_hint")));

      // Each value's pill, in the "who" group, and the card's data for the filter.
      const cases: Array<[string, string, string | null]> = [
        [orgSeriesFirst, "org", "kid.tag_org"],
        [orgSeriesSecond, "org", "kid.tag_org"],
        [assumedId, "assumed", "kid.tag_assumed"],
        [teenId, "teen", "kid.tag_teen"],
        [sensitiveId, "", null],
        [mixedFirst, "", null],
        [mixedSecond, "", null],
      ];
      for (const [id, attr, key] of cases) {
        const c = li(home, id);
        assert.equal(kidAttrOf(c), attr, `${lang} ${id}: data-kid`);
        const pills = whoPills(c);
        if (key) assert.ok(pills.includes(tr.t(key)), `${lang} ${id}: ${key} pill in ${JSON.stringify(pills)}`);
        else assert.ok(!pills.some((p) => tags.includes(p)), `${lang} ${id}: no kid pill in ${JSON.stringify(pills)}`);
      }

      // Listing pages: our guess carries the note; teen does not; a mixed series' own date shows its own value.
      const who = (page: string) => page.slice(page.indexOf('data-note-group="who"'), page.indexOf("</section>", page.indexOf('data-note-group="who"')));
      const assumedPage = who(read(`${lang}/listing/${assumedId}/index.html`));
      assert.ok(text(assumedPage).includes(tr.t("kid.tag_assumed")) && text(assumedPage).includes(tr.t("kid.assumed_note")), `${lang}: guess note`);
      const teenPage = who(read(`${lang}/listing/${teenId}/index.html`));
      assert.ok(text(teenPage).includes(tr.t("kid.tag_teen")) && !text(teenPage).includes(tr.t("kid.assumed_note")), `${lang}: teen`);
      assert.ok(text(who(read(`${lang}/listing/${mixedFirst}/index.html`))).includes(tr.t("kid.tag_org")), `${lang}: a date's own page`);
      const sensitivePage = read(`${lang}/listing/${sensitiveId}/index.html`);
      assert.ok(!tags.some((t) => text(sensitivePage).includes(t)), `${lang}: missing field, no tag`);

      // Flexible page: the filter and the teen pill on the opportunity.
      const flex = read(`${lang}/flexible/index.html`);
      assert.equal((flex.match(/data-filter-toggle="kid"/g) ?? []).length, 1, `${lang}: Flexible filter`);
      const opp = li(flex, teenOpp);
      assert.equal(kidAttrOf(opp), "teen");
      assert.ok(whoPills(opp).includes(tr.t("kid.tag_teen")), `${lang}: teen pill on the Flexible card`);
    }
  } finally {
    removeFolder(dir);
  }
});
