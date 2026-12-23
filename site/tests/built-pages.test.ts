// Built pages: link-preview tags and robots.txt (decision 0014; decision 0009;
// PROJECT.md 8.1), what search engines are told (decision 0081), and the card
// place line for screen readers (decision 0013).
// Run from site/: npm test. The build tests build the site into a temporary
// folder from the sample listings, moved into the future so they never expire.
import { test } from "node:test";
import assert from "node:assert/strict";
import { astroBuild, buildFolder, removeFolder } from "./build-helper.ts";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createI18n } from "../src/i18n/index.ts";
import { cityName, previewTags, robotsTxt, TRAINING_CRAWLERS, type MetaTag } from "../src/lib/og.ts";
import { eventData, jsonLdText, openToSearch, sitemapXml } from "../src/lib/findable.ts";
import { mlkDays, mlkWhere, weekendWords } from "../src/lib/mlk.ts";
import type { EventsFile, OpportunitiesFile, SiteSettings } from "../src/lib/types.ts";

const site = fileURLToPath(new URL("..", import.meta.url));
const settings: SiteSettings = JSON.parse(readFileSync(join(site, "settings.example.json"), "utf8"));
const sample: EventsFile = JSON.parse(readFileSync(join(site, "../docs/examples/events.sample.json"), "utf8"));
const languageFiles = Object.fromEntries(
  ["en", "es"].map((code) => [code, JSON.parse(readFileSync(join(site, `src/i18n/${code}.json`), "utf8"))]),
);
const i18n = createI18n(settings, languageFiles);
const URL_ = "https://volunteer.cedarwater.net";

const get = (tags: MetaTag[], key: string) => tags.filter((m) => m.key === key).map((m) => m.content);

// ---- Plain functions ----

test("{city} is the city's main area, not the region", () => {
  assert.equal(cityName(i18n.translator("en"), settings), "Philadelphia");
  assert.equal(cityName(i18n.translator("es"), settings), "Filadelfia");
});

test("tags with a site address: full addresses, picture in the page's language", () => {
  const tags = previewTags({
    lang: "es",
    languages: ["en", "es"],
    siteName: "Site",
    title: "Site",
    description: "D",
    imageAlt: "Alt",
    path: "/es/",
    siteUrl: URL_,
  });
  assert.deepEqual(get(tags, "og:url"), [`${URL_}/es/`]);
  assert.deepEqual(get(tags, "og:image"), [`${URL_}/og/es.png`]);
  assert.deepEqual(get(tags, "og:image:width"), ["1200"]);
  assert.deepEqual(get(tags, "og:image:height"), ["630"]);
  assert.deepEqual(get(tags, "og:image:alt"), ["Alt"]);
  assert.deepEqual(get(tags, "og:locale"), ["es_US"]);
  assert.deepEqual(get(tags, "og:locale:alternate"), ["en_US"]);
  assert.deepEqual(get(tags, "twitter:card"), ["summary_large_image"]);
  assert.ok(tags.every((m) => !m.content.includes("undefined")));
});

test("no site address: og:url and og:image are left out, the rest stays", () => {
  const tags = previewTags({
    lang: "en",
    languages: ["en", "es"],
    siteName: "Site",
    title: "T",
    description: "D",
    imageAlt: "Alt",
    path: "/en/",
    siteUrl: "",
  });
  const keys = tags.map((m) => m.key);
  for (const gone of ["og:url", "og:image", "og:image:width", "og:image:height", "og:image:alt"]) {
    assert.ok(!keys.includes(gone), gone);
  }
  for (const kept of ["og:type", "og:site_name", "og:title", "og:description", "og:locale", "twitter:card"]) {
    assert.ok(keys.includes(kept), kept);
  }
});

// What an open build's robots.txt says before any site map line (decision 0081).
const OPEN_ROBOTS =
  "User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nDisallow: /listings.json\nAllow: /\n" +
  [
    "Amazonbot",
    "anthropic-ai",
    "Applebot-Extended",
    "Bytespider",
    "CCBot",
    "Claude-Web",
    "ClaudeBot",
    "cohere-ai",
    "Cotoyogi",
    "Diffbot",
    "Google-CloudVertexBot",
    "Google-Extended",
    "GoogleOther",
    "GPTBot",
    "ICC-Crawler",
    "meta-externalagent",
    "MistralAI-Training",
    "omgili",
    "TikTokSpider",
  ]
    .map((name) => `\nUser-agent: ${name}\nDisallow: /\n`)
    .join("");

test("robots.txt: a test build lets in only Facebook's preview bot; a normal build is open", () => {
  assert.equal(robotsTxt(false), OPEN_ROBOTS);
  const test = robotsTxt(true);
  assert.equal(test, "User-agent: facebookexternalhit\nAllow: /\n\nUser-agent: *\nDisallow: /\n");
  // Exactly one Allow, and it is in Facebook's group.
  assert.equal(test.match(/Allow: \//g)?.length, 1);
  assert.match(test, /User-agent: \*\nDisallow: \/\n$/);
  // A site address changes nothing while the test build is hidden.
  assert.equal(robotsTxt(true, { siteUrl: URL_ }), test);
});

// ---- Open to search (decision 0081) ----

test("which builds are open to search: normal builds, and test builds with the findable switch", () => {
  assert.equal(openToSearch(false, false), true);
  assert.equal(openToSearch(false, true), true);
  assert.equal(openToSearch(true, false), false);
  assert.equal(openToSearch(true, true), true);
});

test("robots.txt: an open build lets every crawler in and names the site map when it knows its address", () => {
  assert.equal(robotsTxt(true, { findable: true }), OPEN_ROBOTS);
  const open = `${OPEN_ROBOTS}\nSitemap: ${URL_}/sitemap.xml\n`;
  assert.equal(robotsTxt(true, { findable: true, siteUrl: URL_ }), open);
  assert.equal(robotsTxt(false, { siteUrl: URL_ }), open);
  // Everyone's group: nothing is kept from them but the listings data file, and that
  // rule comes before "Allow: /" for crawlers that stop at the first match.
  const [everyone, ...named] = open.split("\n\n").filter((g) => g.startsWith("User-agent:"));
  assert.deepEqual(everyone.split("\n"), [
    "User-agent: *",
    "Content-Signal: search=yes, ai-input=yes, ai-train=no",
    "Disallow: /listings.json",
    "Allow: /",
  ]);
  // Crawlers that only collect text to train AI models are asked to stay out, each by name.
  assert.deepEqual(named, TRAINING_CRAWLERS.map((name) => `User-agent: ${name}\nDisallow: /`));
  // Search engines and the readers AI tools use to answer a question are never on that list.
  for (const reader of ["Googlebot", "Bingbot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Baiduspider", "PetalBot"]) {
    assert.ok(!(TRAINING_CRAWLERS as readonly string[]).includes(reader), reader);
  }
});

test("sitemap.xml: one entry per page and language, each naming every language; odd characters are escaped", () => {
  const text = sitemapXml({
    siteUrl: URL_,
    languages: ["en", "es"],
    pages: [(lang) => `/${lang}/`],
    listingIds: ["a-1", "b&2"],
    listingPath: (lang, id) => `/${lang}/listing/${id}/`,
  });
  assert.match(text, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset /);
  assert.equal(text.match(/<url>/g)?.length, 6);
  for (const loc of [`${URL_}/en/`, `${URL_}/es/`, `${URL_}/en/listing/a-1/`, `${URL_}/es/listing/b&amp;2/`]) {
    assert.ok(text.includes(`<loc>${loc}</loc>`), loc);
  }
  assert.ok(text.includes(`<xhtml:link rel="alternate" hreflang="es" href="${URL_}/es/listing/a-1/"/>`));
  assert.ok(!text.includes("b&2"));
});

test("search facts: text that could end the script block is escaped; a listing with no address gets none", () => {
  const text = jsonLdText({ name: "</script><script>alert(1)</script> & more" });
  assert.ok(!text.includes("<") && !text.includes(">") && !text.includes("&"));
  assert.deepEqual(JSON.parse(text), { name: "</script><script>alert(1)</script> & more" });
  const e = { start: "2126-01-05T18:00:00-05:00", end: null, address: " 100 Example Street ", org_name: "Example Org" };
  const facts = eventData(e, { name: "Shift", lang: "en", url: `${URL_}/en/listing/x/` }) as Record<string, unknown>;
  assert.equal(facts["@type"], "Event");
  assert.equal(facts.startDate, e.start);
  assert.ok(!("endDate" in facts));
  assert.deepEqual(facts.location, { "@type": "Place", address: "100 Example Street" });
  assert.equal(eventData({ ...e, address: null }, { name: "Shift", lang: "en", url: "u" }), null);
  assert.equal(eventData({ ...e, address: "  " }, { name: "Shift", lang: "en", url: "u" }), null);
});

// ---- Real builds ----

/** Moves a time 100 years ahead, so the build never drops the listing as past. */
const shift = (iso: string) => iso.replace(/^20(\d\d)/, (_, yy) => `21${yy}`);

/** The sample listings, moved 100 years ahead. */
function futureEvents(dir: string, edit?: (file: EventsFile) => void): string {
  const file = structuredClone(sample);
  edit?.(file);
  for (const e of file.events) {
    e.start = shift(e.start);
    if (e.end) e.end = shift(e.end);
  }
  const path = join(dir, "events.json");
  writeFileSync(path, JSON.stringify(file));
  return path;
}

function build(env: Record<string, string>, edit?: (file: EventsFile) => void): { out: string; read: (p: string) => string; done: () => void } {
  const dir = buildFolder();
  try {
    const out = astroBuild(dir, { PV_EVENTS: futureEvents(dir, edit), ...env });
    return { out, read: (p) => readFileSync(join(out, p), "utf8"), done: () => removeFolder(dir) };
  } catch (err) {
    removeFolder(dir);
    throw err;
  }
}

const decode = (s: string) =>
  s.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Preview tags in a built page, as [key, content] pairs. */
function tagsIn(html: string): [string, string][] {
  const head = html.slice(0, html.indexOf("</head>"));
  return [...head.matchAll(/<meta (?:property|name)="((?:og|twitter):[^"]+)" content="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]);
}
const one = (tags: [string, string][], key: string) => {
  const found = tags.filter(([k]) => k === key).map(([, v]) => v);
  assert.equal(found.length, 1, `${key} once`);
  return found[0];
};

const sensitive = sample.events.find((e) => e.sensitive === true || e.type === "protest_action");
const plain = sample.events.find((e) => e.sensitive !== true && e.type !== "protest_action" && e.address);

/** The part of a page before </head>, with entities turned back into characters. */
const headOf = (html: string) => decode(html.slice(0, html.indexOf("</head>")));
/** Every structured-data block (JSON-LD) in a page, read back as objects. */
const factsIn = (html: string): Record<string, unknown>[] =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
/** What a listing's page says about it: none of these may sit in a meta tag (owner, Q38). */
function detailsOf(listing: (typeof sample.events)[number], tr: ReturnType<typeof i18n.translator>): string[] {
  return [
    listing.title,
    listing.org_name,
    listing.start,
    shift(listing.start),
    tr.formatDate(shift(listing.start)),
    listing.address,
    listing.neighborhood_or_town,
    listing.signup_url,
  ].filter((d): d is string => typeof d === "string" && d.length > 0);
}

test("test build with a site address: home, listing, sensitive listing, root, 404 and robots.txt", () => {
  const b = build({ PV_TEST_BUILD: "1", PV_SITE_URL: URL_ });
  try {
    // Home, in each language.
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/index.html`);
      const tags = tagsIn(html);
      assert.equal(one(tags, "og:title"), tr.setting(settings.site.name));
      assert.equal(one(tags, "og:description"), tr.t("og.description", { city: cityName(tr, settings) }));
      assert.equal(one(tags, "og:url"), `${URL_}/${lang}/`);
      assert.equal(one(tags, "og:image"), `${URL_}/og/${lang}.png`);
      assert.equal(one(tags, "og:image:alt"), tr.t("og.image_alt", { city: cityName(tr, settings) }));
      assert.equal(one(tags, "og:locale"), `${lang}_US`);
      assert.equal(one(tags, "twitter:card"), "summary_large_image");
      assert.match(html, /<meta name="robots" content="noindex, nofollow"/);
    }

    // Listing pages, plain and sensitive (decision 0014, owner Q38): the same
    // preview as the home page in that language, apart from og:url. No
    // title, date, organization or other listing detail in any meta tag.
    const en = i18n.translator("en");
    assert.ok(plain, "the sample has a plain listing");
    assert.ok(sensitive, "the sample has a sensitive listing");
    for (const listing of [plain, sensitive]) {
      for (const lang of ["en", "es"]) {
        const tr = i18n.translator(lang);
        const html = b.read(`${lang}/listing/${listing.id}/index.html`);
        const tags = tagsIn(html);
        const home = tagsIn(b.read(`${lang}/index.html`));
        const notUrl = (t: [string, string][]) => t.filter(([k]) => k !== "og:url");
        assert.deepEqual(notUrl(tags), notUrl(home), `${lang} ${listing.id}: same as home`);
        assert.equal(one(tags, "og:url"), `${URL_}/${lang}/listing/${listing.id}/`);
        // og:title is always there, so Facebook never falls back to <title>.
        assert.equal(one(tags, "og:title"), tr.setting(settings.site.name));
        assert.match(html, /<meta name="robots" content="noindex, nofollow"/);

        const details = detailsOf(listing, tr);
        const head = headOf(html);
        // A hidden build tells search engines nothing else (decision 0081).
        assert.doesNotMatch(html, /rel="canonical"|application\/ld\+json/);
        const metas = [...head.matchAll(/<meta [^>]*>/g)].map((m) => m[0]).filter((m) => !m.includes('property="og:url"'));
        for (const meta of metas) {
          for (const d of details) assert.ok(!meta.includes(d), `${lang} ${listing.id}: "${d}" is not in ${meta}`);
        }
      }
    }

    // Front door and 404: home-style, in English.
    for (const page of ["index.html", "404.html"]) {
      const tags = tagsIn(b.read(page));
      assert.equal(one(tags, "og:title"), en.setting(settings.site.name), page);
      assert.equal(one(tags, "og:description"), en.t("og.description", { city: "Philadelphia" }), page);
      assert.equal(one(tags, "og:locale"), "en_US", page);
      assert.equal(one(tags, "og:image"), `${URL_}/og/en.png`, page);
      assert.equal(one(tags, "og:url"), `${URL_}/`, page);
    }
    // The front door is a real page now (decision 0088), and a hidden build still keeps it out of search.
    assert.match(b.read("index.html"), /<meta name="robots" content="noindex, nofollow"/);
    assert.doesNotMatch(b.read("index.html"), /rel="canonical"|application\/ld\+json/);

    assert.equal(b.read("robots.txt"), robotsTxt(true));
    // Hidden from search: no site map, and nothing on the home page for search engines.
    assert.ok(!existsSync(join(b.out, "sitemap.xml")), "no sitemap.xml in a hidden test build");
    assert.doesNotMatch(b.read("en/index.html"), /rel="canonical"|application\/ld\+json/);
  } finally {
    b.done();
  }
});

test("test build open to search (decision 0081): every crawler in, site map, true addresses; sensitive listings stay out", () => {
  // Two kinds of sensitive listing, both with an address, so that only "sensitive" can be
  // what keeps their facts out: the sample's own (a protest), and an ordinary shift that
  // someone flagged (PROJECT.md 8.1).
  const flagged = sample.events.find((e) => e !== plain && e.sensitive !== true && e.type !== "protest_action" && e.address);
  const b = build({ PV_TEST_BUILD: "1", PV_FINDABLE: "1", PV_SITE_URL: URL_ }, (file) => {
    file.events.find((e) => e.id === sensitive!.id)!.address = "100 Example St";
    file.events.find((e) => e.id === flagged!.id)!.sensitive = true;
  });
  try {
    assert.ok(plain, "the sample has a plain listing with an address");
    assert.ok(sensitive, "the sample has a sensitive listing");
    assert.ok(flagged, "the sample has a second plain listing with an address");
    assert.equal(b.read("robots.txt"), `${OPEN_ROBOTS}\nSitemap: ${URL_}/sitemap.xml\n`);

    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const name = tr.setting(settings.site.name);

      // Home: listed, with its true address, every language, and what the site is.
      const home = b.read(`${lang}/index.html`);
      assert.doesNotMatch(home, /noindex/, `${lang} home`);
      assert.ok(home.includes(`<link rel="canonical" href="${URL_}/${lang}/"`), `${lang} home canonical`);
      assert.ok(home.includes(`<link rel="alternate" hreflang="x-default" href="${URL_}/en/"`), `${lang} home x-default`);
      assert.ok(headOf(home).includes(`<title>${tr.t("site.home_title")}</title>`), `${lang} home title`);
      const site = factsIn(home);
      assert.equal(site.length, 1, `${lang} home: one block of search facts`);
      assert.equal(site[0]["@type"], "WebSite");
      assert.equal(site[0].name, name);
      assert.equal(site[0].url, `${URL_}/${lang}/`);
      // Still a test version: the strip at the top stays (the owner asked to be found, not to drop it).
      assert.match(home, /<div class="test-banner[^"]*"/, `${lang} home keeps the strip at the top`);

      // A plain listing: listed, with the facts search engines read for events.
      const page = b.read(`${lang}/listing/${plain.id}/index.html`);
      assert.doesNotMatch(page, /noindex/, `${lang} plain listing`);
      assert.ok(page.includes(`<link rel="canonical" href="${URL_}/${lang}/listing/${plain.id}/"`));
      assert.ok(headOf(page).includes(`<title>${tr.t("site.page_title", { title: plain.title })}</title>`), `${lang} listing title`);
      const facts = factsIn(page);
      assert.equal(facts.length, 1);
      assert.equal(facts[0]["@type"], "Event");
      // The organization's own title, in both languages (decision 0036).
      assert.equal(facts[0].name, plain.title);
      assert.equal(facts[0].startDate, shift(plain.start));
      assert.deepEqual(facts[0].location, { "@type": "Place", address: plain.address });
      assert.deepEqual(facts[0].organizer, { "@type": "Organization", name: plain.org_name });
      assert.equal(facts[0].url, `${URL_}/${lang}/listing/${plain.id}/`);
      // The facts sit in the page body. The head, where link previews are read, still holds no listing detail (owner, Q38).
      assert.ok(page.indexOf("application/ld+json") > page.indexOf("</head>"), "search facts are after the head");
      const metas = [...headOf(page).matchAll(/<meta [^>]*>/g)].map((m) => m[0]).filter((m) => !m.includes('property="og:url"'));
      for (const meta of metas) {
        for (const d of detailsOf(plain, tr)) assert.ok(!meta.includes(d), `${lang} ${plain.id}: "${d}" is not in ${meta}`);
      }
      assert.deepEqual(
        tagsIn(page).filter(([k]) => k !== "og:url"),
        tagsIn(home).filter(([k]) => k !== "og:url"),
        `${lang}: the listing's link preview is still the home page's`,
      );

      // A sensitive listing's own page: out of search, no true address, no search facts (PROJECT.md 8.1).
      for (const hidden of [sensitive, flagged]) {
        const quiet = b.read(`${lang}/listing/${hidden.id}/index.html`);
        assert.match(quiet, /<meta name="robots" content="noindex"\s*\/?>/, `${lang} sensitive listing ${hidden.id}`);
        assert.doesNotMatch(quiet, /rel="canonical"|application\/ld\+json/, `${lang} sensitive listing ${hidden.id}`);
      }

      // The thank-you page is no use in search results.
      assert.match(b.read(`${lang}/contact/thanks/index.html`), /<meta name="robots" content="noindex"\s*\/?>/);
      // Teams and Flexible describe themselves.
      assert.ok(headOf(b.read(`${lang}/teams/index.html`)).includes(`<meta name="description" content="${tr.t("teams.intro")}"`));
      assert.ok(headOf(b.read(`${lang}/flexible/index.html`)).includes(`<meta name="description" content="${tr.t("flexible.intro")}"`));
    }

    // The front door sends people on, so it names the default language's home page as the page to list
    // (it is a real page for readers that run no scripts: decision 0088, tested at the end of this file).
    const root = b.read("index.html");
    assert.doesNotMatch(root, /noindex/);
    assert.ok(root.includes(`<link rel="canonical" href="${URL_}/en/"`));
    assert.ok(root.includes(`<link rel="alternate" hreflang="es" href="${URL_}/es/"`));
    assert.match(b.read("404.html"), /<meta name="robots" content="noindex"\s*\/?>/);
    assert.doesNotMatch(b.read("404.html"), /rel="canonical"/);

    // The site map: every language's pages and plain listings; never a sensitive listing, 404 or thank-you page.
    const map = b.read("sitemap.xml");
    for (const lang of ["en", "es"]) {
      for (const path of [`/${lang}/`, `/${lang}/teams/`, `/${lang}/flexible/`, `/${lang}/about/`, `/${lang}/listing/${plain.id}/`]) {
        assert.ok(map.includes(`<loc>${URL_}${path}</loc>`), path);
      }
    }
    assert.ok(!map.includes(sensitive.id), "no sensitive listing in the site map");
    assert.ok(!map.includes(flagged.id), "no flagged listing in the site map");
    assert.ok(!map.includes("/thanks/"), "no thank-you page in the site map");
    // Every address in it is a page this build made.
    for (const [, loc] of map.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      assert.ok(existsSync(join(b.out, loc.slice(URL_.length + 1), "index.html")), loc);
    }
  } finally {
    b.done();
  }
});

test("normal build with no site address: no og:url or og:image anywhere; robots.txt lets everyone in", () => {
  const b = build({});
  try {
    for (const page of ["index.html", "404.html", "en/index.html", "es/index.html", `en/listing/${plain!.id}/index.html`]) {
      const tags = tagsIn(b.read(page));
      const keys = tags.map(([k]) => k);
      assert.ok(keys.includes("og:title"), page);
      assert.ok(!keys.some((k) => k === "og:url" || k.startsWith("og:image")), page);
      // "Page not found" is the one page here that never belongs in search results (decision 0081).
      if (page === "404.html") assert.match(b.read(page), /<meta name="robots" content="noindex"\s*\/?>/, page);
      else assert.doesNotMatch(b.read(page), /noindex/, page);
      // Without a site address there is no full address to give, so no true address, search facts or site map.
      assert.doesNotMatch(b.read(page), /rel="canonical"|application\/ld\+json/, page);
    }
    assert.ok(!existsSync(join(b.out, "sitemap.xml")), "no sitemap.xml without a site address");
    assert.doesNotMatch(b.read(`en/listing/${sensitive!.id}/index.html`), /noindex, nofollow/);
    assert.match(b.read(`en/listing/${sensitive!.id}/index.html`), /<meta name="robots" content="noindex"\s*\/?>/);
    assert.equal(b.read("robots.txt"), OPEN_ROBOTS);
  } finally {
    b.done();
  }
});

test("card place line: screen readers hear the comma form; the dotted form is hidden from them", () => {
  const b = build({});
  try {
    const pair = sample.events.find((e) => e.section === "river-wards" && e.neighborhood_or_town === "Kensington");
    assert.ok(pair, "the sample has a River Wards, Kensington listing");
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/index.html`);
      const card = html.slice(html.indexOf(`/${lang}/listing/${pair.id}/`));
      const line = card.slice(0, card.indexOf("</p>", card.indexOf("Kensington")) + 4);
      const vars = { section: "River Wards", neighborhood: "Kensington" };
      const shown = tr.t("listing.place_pair", vars);
      const spoken = tr.t("listing.place_pair_spoken", vars);
      assert.equal(spoken, "River Wards, Kensington");
      assert.match(line, new RegExp(`<span aria-hidden="true"[^>]*>${shown}</span>`));
      assert.match(line, new RegExp(`<span class="sr-only"[^>]*>${spoken}</span>`));
    }
  } finally {
    b.done();
  }
});

test("cards show the hosting organization as it writes it, marked with the listing's language", () => {
  const LONG = "Schuylkill Center for Environmental Education";
  const longId = sample.events[0].id;
  const b = build({}, (file) => {
    file.events[0].org_name = LONG;
  });
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/index.html`);
      // Every card, sensitive ones too, has the line, right under the title.
      for (const e of sample.events) {
        const start = html.indexOf(`data-listing-id="${e.id}"`);
        assert.ok(start > 0, `${lang}: card ${e.id}`);
        const card = html.slice(start, html.indexOf("</article>", start));
        const org = e.id === longId ? LONG : e.org_name;
        const [before, after] = tr.t("listing.hosted_by").split("{org}");
        const line = card.match(/<p class="card__line card__host[^"]*"[^>]*>([\s\S]*?)<\/p>/);
        assert.ok(line, `${lang} ${e.id}: host line`);
        // What a screen reader says: "Hosted by <name>". The two dots are for the eye only (owner, 2026-12-23).
        const spoken = line[1].replace(/<span aria-hidden="true"[^>]*>[^<]*<\/span>/g, "");
        assert.equal(decode(spoken.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim(), `${before}${org}${after}`.trim());
        // What the eye sees: the name between two dots, with "Hosted by" kept for screen readers.
        const seen = line[1].replace(/<span class="sr-only"[^>]*>[^<]*<\/span>/g, "");
        assert.equal(decode(seen.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim(), `• ${org} •`);
        // The name carries the listing's own language, like the title.
        assert.match(line[1], new RegExp(`<span lang="${e.listing_language}"[^>]*>${org.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</span>`));
        // Under the title and before the time and place lines.
        assert.ok(card.indexOf("card__title") < card.indexOf("card__host"));
        assert.ok(card.indexOf("card__host") < card.indexOf('name="clock"') || card.indexOf("card__host") < card.indexOf("<time"));
        // Not part of the link's name: the link holds the title only.
        const link = card.match(/<a class="card__link"[^>]*>([\s\S]*?)<\/a>/);
        assert.ok(link && !link[1].includes(org), `${lang} ${e.id}: link name is the title only`);
      }
    }
    // Long names wrap: the host line may break anywhere and is never clipped to one line.
    const css = readFileSync(new URL("../src/components/ui/ListingCard.astro", import.meta.url), "utf8");
    const rule = css.match(/\.card__host(?:,\s*\.card__fact)?\s*\{([^}]*)\}/);
    assert.ok(rule, "card__host has a style rule");
    assert.match(rule[1], /overflow-wrap:\s*anywhere/);
    assert.doesNotMatch(rule[1], /nowrap|ellipsis|line-clamp/);
  } finally {
    b.done();
  }
});

// ---- Flexible opportunities page (decision 0018) ----

const oppSample: OpportunitiesFile = JSON.parse(
  readFileSync(join(site, "../docs/examples/opportunities.sample.json"), "utf8"),
);

/** Writes an opportunities file to its own temporary folder; returns [path, clean-up]. */
function oppFile(file: OpportunitiesFile): [string, () => void] {
  const dir = mkdtempSync(join(tmpdir(), "pv-opp-"));
  const path = join(dir, "opportunities.json");
  writeFileSync(path, JSON.stringify(file));
  return [path, () => rmSync(dir, { recursive: true, force: true })];
}

/** The <li> for one opportunity on a built Flexible page. */
function oppCard(html: string, id: string): string {
  const start = html.indexOf(`<li data-id="${id}"`);
  assert.ok(start > 0, `card ${id}`);
  return html.slice(start, html.indexOf("</li>", start));
}
const text = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

test("Flexible page from the public sample: each card's tag, title, host, place, join, age and time asked", () => {
  const b = build({ PV_SITE_URL: URL_ });
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/flexible/index.html`);
      assert.match(html, new RegExp(`<h1[^>]*>${tr.t("flexible.title")}</h1>`));
      assert.match(html, /id="filters-toggle"/, "the Filters button is there");
      assert.ok(html.includes(tr.plural("flexible.count", oppSample.opportunities.length)));
      for (const o of oppSample.opportunities) {
        const card = oppCard(html, o.id);
        const words = text(card);
        assert.ok(words.includes(tr.t("flexible.tag")), "Flexible tag");
        // Title links out to the organization's page, in the listing's language, title only.
        const link = card.match(/<a class="card__link" href="([^"]+)" lang="([^"]+)" rel="noopener"[^>]*>([\s\S]*?)<\/a>/);
        assert.ok(link, `${o.id}: title link`);
        assert.equal(link[1], o.signup_url);
        // Screen readers hear that it opens the organization's site, not just sighted users.
        assert.match(card, /<a class="card__link"[^>]*aria-describedby="external-note"/);
        assert.equal(link[2], o.listing_language);
        assert.equal(text(link[3]), o.title);
        assert.ok(card.includes(`<span lang="${o.listing_language}"`) && words.includes(o.org_name), "Hosted by, marked");
        assert.ok(words.includes(tr.t(`filters.join.${o.join_method}`)), "how to join");
        if (o.min_age !== null) assert.ok(words.includes(tr.t("listing.min_age", { age: o.min_age })), "minimum age");
        if (o.commitment) {
          assert.ok(card.includes(`<span lang="${o.listing_language}"`), "commitment marked with its language");
          assert.ok(words.includes(tr.t("flexible.commitment", { commitment: o.commitment })), "time asked");
        } else {
          assert.ok(!words.includes(tr.t("flexible.commitment", { commitment: "" }).trim()), "no empty time-asked line");
        }
        // No date or time on a flexible card and no heart; it has a share icon (decision 0027).
        assert.doesNotMatch(card, /<time|icon-clock|data-save-id/);
        assert.match(card, /data-share-url=/);
      }
      const note = html.match(/<p id="external-note"[^>]*>([^<]*)<\/p>/);
      assert.ok(note, "the note the links point at is on the page, once");
      assert.equal(html.split('id="external-note"').length, 2);
      assert.equal(decode(note[1]), tr.t("listing.external_note"));
      // Section and neighborhood: the dotted line hidden, the comma form spoken.
      const shelter = oppCard(html, "sample-shelter-dog-outings");
      const vars = { section: tr.setting(settings.sections!.find((s) => s.id === "river-wards")!.name), neighborhood: "Fishtown" };
      assert.ok(shelter.includes(`<span aria-hidden="true"`) && shelter.includes(tr.t("listing.place_pair", vars)));
      assert.match(shelter, new RegExp(`<span class="sr-only"[^>]*>${tr.t("listing.place_pair_spoken", vars)}</span>`));
      // Previews are the site's own, like every page (Q38).
      const tags = tagsIn(html);
      assert.equal(one(tags, "og:title"), tr.setting(settings.site.name));
      assert.equal(one(tags, "og:url"), `${URL_}/${lang}/flexible/`);
      // The home page links here.
      assert.ok(b.read(`${lang}/index.html`).includes(`href="/${lang}/flexible/"`));
    }
  } finally {
    b.done();
  }
});

test("Flexible filters: part of the city, cause and how to join, only with choices that exist", () => {
  const file = structuredClone(oppSample);
  file.opportunities[1].section = "west";
  const [path, done] = oppFile(file);
  const b = build({ PV_OPPORTUNITIES: path });
  try {
    const html = b.read("en/flexible/index.html");
    const panel = html.slice(html.indexOf('id="filter-panel"'), html.indexOf("</section>", html.indexOf('id="filter-panel"')));
    const options = (name: string) =>
      [...(panel.match(new RegExp(`data-filter="${name}"[\\s\\S]*?</select>`))?.[0] ?? "").matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
    // In the settings' order, only those some opportunity uses.
    const used = (list: string[], values: Array<string | null | undefined>) => list.filter((id) => values.includes(id));
    assert.deepEqual(options("section"), ["", ...used(settings.sections!.map((s) => s.id), file.opportunities.map((o) => o.section))]);
    assert.ok(options("section").includes("west"));
    assert.deepEqual(options("cause"), ["", ...used(settings.causes, file.opportunities.map((o) => o.cause))]);
    assert.deepEqual(options("join"), ["", "drop_in", "signup", "application", "unknown"]);
    assert.doesNotMatch(panel, /data-filter="(day|time|area|type|host)"/);
    assert.match(html, /data-section="west"/);
  } finally {
    b.done();
    done();
  }
});

test("Flexible page with no opportunities: a plain message, no filters", () => {
  const [path, done] = oppFile({ generated_at: "2026-11-05T06:00:00-05:00", opportunities: [] });
  const b = build({ PV_OPPORTUNITIES: path });
  try {
    for (const lang of ["en", "es"]) {
      const html = b.read(`${lang}/flexible/index.html`);
      assert.ok(text(html).includes(i18n.translator(lang).t("flexible.none")));
      assert.doesNotMatch(html, /id="filters-toggle"|id="filter-panel"|<li data-id=/);
    }
  } finally {
    b.done();
    done();
  }
});

test("Flexible page: campaigns switched off leave no campaign opportunity in the build", () => {
  const file = structuredClone(oppSample);
  file.opportunities[0].type = "campaign";
  const [path, done] = oppFile(file);
  const settingsPath = join(path, "..", "settings.json");
  writeFileSync(settingsPath, JSON.stringify({ ...settings, features: { ...settings.features, campaigns: false } }));
  const b = build({ PV_OPPORTUNITIES: path, PV_SETTINGS: settingsPath });
  try {
    const html = b.read("en/flexible/index.html");
    assert.ok(!html.includes(file.opportunities[0].id) && !html.includes(file.opportunities[0].title));
    assert.ok(html.includes(file.opportunities[1].id));
  } finally {
    b.done();
    done();
  }
});

test("cards: the band shows the title, organization, time and area; 'More info' opens the address, the dates line and the pills (owner, 2026-12-23)", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/index.html`);
      for (const e of sample.events) {
        const start = html.indexOf(`data-listing-id="${e.id}"`);
        const card = html.slice(start, html.indexOf("</article>", start));
        // One closed <details> per card: it works without scripts, with a finger, the keyboard and a screen reader.
        assert.equal((card.match(/<details class="card__more"/g) ?? []).length, 1, `${lang} ${e.id}: one More info`);
        assert.doesNotMatch(card, /<details class="card__more"[^>]*\bopen\b/, `${lang} ${e.id}: closed at first`);
        const at = card.indexOf('<details class="card__more"');
        const top = card.slice(0, at);
        const more = card.slice(at, card.indexOf("</details>", at));
        // The button: the words for the eye, and "More info about <title>" for screen readers.
        const summary = more.slice(more.indexOf("<summary"), more.indexOf("</summary>"));
        assert.match(summary, new RegExp(`<span aria-hidden="true"[^>]*>${tr.t("listing.more_info")}</span>`));
        const [mb, ma] = tr.t("listing.more_info_spoken").split("{title}");
        const spoken = summary.match(/<span class="sr-only"[^>]*>([\s\S]*?)<\/span>\s*<\/span>/);
        assert.ok(spoken, `${lang} ${e.id}: spoken name`);
        assert.ok(decode(spoken[1].replace(/<[^>]+>/g, "")).startsWith(mb) && decode(spoken[1].replace(/<[^>]+>/g, "")).endsWith(ma));
        // Above the button: title, organization, time, area. No pills and no address there.
        assert.ok(top.includes("card__title") && top.includes("card__host") && top.includes("<time"), `${lang} ${e.id}: basics above`);
        assert.ok(!top.includes('class="pill') && !top.includes("card__pills"), `${lang} ${e.id}: no pills above the button`);
        assert.ok(!top.includes("card__address"), `${lang} ${e.id}: no address above the button`);
        // Under the button: how to join, always; the street address when the listing has one.
        assert.ok(more.includes("pill--join"), `${lang} ${e.id}: join pill under More info`);
        const address = (e.address ?? "").trim();
        if (address) {
          const line = more.match(/<p class="card__line card__address"[^>]*>([\s\S]*?)<\/p>/);
          assert.ok(line, `${lang} ${e.id}: address line`);
          assert.equal(decode(line[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim(), address);
        } else {
          assert.ok(!more.includes("card__address"), `${lang} ${e.id}: no empty address line`);
        }
      }
    }
    const css = readFileSync(new URL("../src/components/ui/ListingCard.astro", import.meta.url), "utf8");
    // The button sits over the card's link and is 48 px tall to tap; a series' list of dates waits until it is open.
    const summary = css.match(/\.card__more-summary\s*\{([^}]*)\}/);
    assert.ok(summary && /z-index:\s*2/.test(summary[1]) && /min-height:\s*var\(--tap\)/.test(summary[1]));
    assert.match(css, /li:has\(\.card__more:not\(\[open\]\)\) > \.series-dates\)\s*\{\s*display:\s*none/);
    // No "Next:" in front of a series card's date and place any more.
    for (const lang of ["en", "es"]) {
      const keys = JSON.parse(readFileSync(new URL(`../src/i18n/${lang}.json`, import.meta.url), "utf8"));
      assert.ok(!("next" in keys.series) && !("next_place" in keys.series), `${lang}: no Next labels`);
    }
  } finally {
    b.done();
  }
});

test("cards: a two-state box, 'Just sign up' or 'Prep first', sits on the More info row and is the button's height (owner, 2026-12-23)", () => {
  const b = build({});
  try {
    const seen = new Set<string>();
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/index.html`);
      for (const e of sample.events) {
        const start = html.indexOf(`data-listing-id="${e.id}"`);
        const card = html.slice(start, html.indexOf("</article>", start));
        const prep =
          e.join_method === "application" || e.join_method === "unknown" || e.training_required === true || e.clearances_required === true;
        const box = card.match(/<p class="card__start card__start--(go|prep)"[^>]*>([\s\S]*?)<\/p>/);
        assert.ok(box, `${lang} ${e.id}: the box`);
        assert.equal((card.match(/class="card__start /g) ?? []).length, 1, `${lang} ${e.id}: one box`);
        assert.equal(box[1], prep ? "prep" : "go", `${lang} ${e.id}: state`);
        // The words say the state; the dot is hidden from screen readers.
        assert.equal(decode(box[2].replace(/<[^>]+>/g, "")).trim(), tr.t(prep ? "listing.start_prep" : "listing.start_go"));
        assert.match(box[2], /<span class="card__start-dot"[^>]*aria-hidden="true"/);
        // In the same wrapper as More info, before it, and outside the part that opens.
        const foot = card.indexOf('<div class="card__foot"');
        assert.ok(foot !== -1 && foot < card.indexOf(box[0]) && card.indexOf(box[0]) < card.indexOf('<details class="card__more"'), `${lang} ${e.id}: order`);
        seen.add(box[1]);
      }
    }
    assert.deepEqual([...seen].sort(), ["go", "prep"], "the sample shows both states");
    const css = readFileSync(new URL("../src/components/ui/ListingCard.astro", import.meta.url), "utf8");
    const rule = (name: string) => (css.match(new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`)) ?? ["", ""])[1];
    // Same height as the More info button (36 px), centred on the same 48 px row, 2 points in from the edge.
    assert.match(rule("card__start-box"), /(?<![\w-])height:\s*2\.25rem/);
    assert.match(rule("card__more-button"), /(?<![\w-])height:\s*2\.25rem/);
    assert.match(rule("card__start"), /(?<![\w-])height:\s*var\(--tap\)/);
    assert.match(rule("card__start"), /inset-inline-start:\s*2pt/);
    assert.match(rule("card__start"), /align-items:\s*center/);
  } finally {
    b.done();
  }
});

test("cards and listing pages: a listing's short note is the last line under More info and the last line of 'Before you go' (owner, 2026-12-23)", () => {
  const noted = sample.events.find((e) => typeof e.note === "string" && e.note.trim() !== "");
  assert.ok(noted, "the sample has a listing with a note");
  const plain = sample.events.find((e) => !e.note && !e.sensitive);
  assert.ok(plain, "the sample has a listing without a note");
  const b = build({}, (file) => {
    const e = file.events.find((x) => x.id === noted.id)!;
    e.machine_translations = { es: { note: "Escriba primero a la coordinación" } };
  });
  try {
    for (const lang of ["en", "es"]) {
      const html = b.read(`${lang}/index.html`);
      const cardOf = (id: string) => {
        const start = html.indexOf(`data-listing-id="${id}"`);
        return html.slice(start, html.indexOf("</article>", start));
      };
      const card = cardOf(noted.id);
      const more = card.slice(card.indexOf('<details class="card__more"'), card.indexOf("</details>"));
      const line = more.match(/<p class="card__line card__note"[^>]*>([\s\S]*?)<\/p>/);
      assert.ok(line, `${lang}: note line under More info`);
      const want: string = lang === "es" ? "Escriba primero a la coordinación" : noted.note!;
      assert.equal(decode(line[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim(), want);
      // Marked with its own language: the page's for a translation, the listing's otherwise.
      assert.match(line[1], new RegExp(`<span lang="${lang === "es" ? "es" : noted.listing_language}"`));
      // After the pills: the bottom of the card. Never above the button.
      assert.ok(more.indexOf("card__pills") < more.indexOf("card__note"), `${lang}: after the pills`);
      assert.ok(!card.slice(0, card.indexOf('<details class="card__more"')).includes("card__note"));
      assert.ok(!cardOf(plain.id).includes("card__note"), `${lang}: no empty note line`);
      // The listing page says it too, as the last line of "Before you go".
      const page = b.read(`${lang}/listing/${noted.id}/index.html`);
      const group = page.slice(page.indexOf('data-note-group="before"'));
      assert.ok(page.includes('data-note-group="before"') && group.slice(0, group.indexOf("</section>")).includes(want), `${lang}: note on the listing page`);
      // It is the group's last line, after the notes the tags give.
      const items = group.slice(0, group.indexOf("</section>")).split('<li class="note-item');
      assert.ok(items[items.length - 1].startsWith(" listing__note"), `${lang}: the note is the last line`);
      assert.ok(!b.read(`${lang}/listing/${plain.id}/index.html`).includes("listing__note"));
    }
    // The Spanish listing page keeps the original words one tap away, like a translated title.
    assert.ok(b.read(`es/listing/${noted.id}/index.html`).includes(noted.note!), "the original note is on the Spanish page");
  } finally {
    b.done();
  }
});

test("Flexible page: a named opportunities file that is missing stops the build plainly", () => {
  assert.throws(
    () => build({ PV_OPPORTUNITIES: join(tmpdir(), "pv-no-such-folder", "opportunities.json") }),
    (err: Error & { stderr?: Buffer }) => /Cannot read the opportunities file/.test(String(err.stderr ?? err.message)),
  );
});

test("Flexible cards: long names and long time-asked text wrap; nothing is cut off", () => {
  const css = readFileSync(new URL("../src/components/ui/ListingCard.astro", import.meta.url), "utf8");
  const rule = css.match(/\.card__host,\s*\.card__fact\s*\{([^}]*)\}/);
  assert.ok(rule, "host and fact lines share the wrapping rule");
  assert.match(rule[1], /overflow-wrap:\s*anywhere/);
  assert.doesNotMatch(rule[1], /nowrap|ellipsis|line-clamp/);
});

test("Flexible, Teams and home cards: background-check and training lines show when required (owner Q81)", () => {
  const file = structuredClone(oppSample);
  const team = file.opportunities.find((o) => o.team_required === true)!;
  const plain = file.opportunities.find((o) => o !== team)!;
  for (const o of file.opportunities) {
    o.clearances_required = false;
    o.training_required = false;
  }
  team.clearances_required = true;
  team.training_required = true;
  plain.clearances_required = true;
  const [path, done] = oppFile(file);
  // A dated Volunteer Team listing too, for the Teams page.
  let datedId = "";
  const b = build({ PV_OPPORTUNITIES: path }, (events) => {
    const d = events.events.find((e) => e.team_required === true)!;
    d.clearances_required = true;
    d.training_required = false;
    datedId = d.id;
  });
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const checks = tr.t("listing.clearances_required");
      const training = tr.t("listing.training_required");
      const flexible = b.read(`${lang}/flexible/index.html`);
      const home = b.read(`${lang}/index.html`);
      for (const html of [flexible, home]) {
        assert.ok(text(oppCard(html, plain.id)).includes(checks), `${plain.id}: background checks`);
        assert.ok(!text(oppCard(html, plain.id)).includes(training), `${plain.id}: no training line when not required`);
        assert.ok(text(oppCard(html, team.id)).includes(checks) && text(oppCard(html, team.id)).includes(training));
        for (const o of file.opportunities.filter((x) => x !== plain && x !== team)) {
          assert.ok(!text(oppCard(html, o.id)).includes(checks), `${o.id}: no background-check line when not required`);
        }
      }
      const teams = b.read(`${lang}/teams/index.html`);
      assert.ok(text(oppCard(teams, team.id)).includes(checks) && text(oppCard(teams, team.id)).includes(training));
      assert.ok(text(oppCard(teams, datedId)).includes(checks), "dated team card: background checks");
      assert.ok(!text(oppCard(teams, datedId)).includes(training), "dated team card: no training line");
    }
  } finally {
    b.done();
    done();
  }
});

// ---- Volunteer Teams (decision 0020) ----

test("Volunteer Teams page: dated and arranged team activities, each with the tag, size, task, host, place and join", () => {
  const b = build({ PV_SITE_URL: URL_ });
  try {
    const dated = sample.events.filter((e) => e.team_required === true);
    const arranged = oppSample.opportunities.filter((o) => o.team_required === true);
    assert.ok(dated.length > 0 && arranged.length > 0, "the samples have both kinds");
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/teams/index.html`);
      assert.match(html, new RegExp(`<h1[^>]*>${tr.t("teams.title")}</h1>`));
      assert.ok(html.includes(tr.plural("teams.count", dated.length + arranged.length)));
      assert.match(html, /id="filters-toggle"/);
      assert.match(html, /data-storage-key="cvh\.filters\.teams"/);
      // Dated ones first.
      assert.ok(html.indexOf(`data-id="${dated[0].id}"`) < html.indexOf(`data-id="${arranged[0].id}"`));
      for (const item of [...dated, ...arranged]) {
        const card = oppCard(html, item.id);
        const words = text(card);
        assert.ok(words.includes(tr.t("teams.tag")), "Volunteer Team tag");
        assert.ok(words.includes(tr.t("teams.size", { size: item.team_size! })), "team size");
        assert.ok(words.includes(tr.t("teams.task", { task: item.team_task! })), "team task");
        // Size and task are the organization's own words, marked with its language.
        const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        for (const value of [item.team_size!, item.team_task!]) {
          assert.match(card, new RegExp(`<span lang="${item.listing_language}"[^>]*>${esc(value)}</span>`), value);
        }
        assert.ok(words.includes(item.org_name), "host");
        assert.ok(words.includes(tr.t(`filters.join.${item.join_method}`)), "how to join");
        if (item.section) assert.ok(card.includes('class="sr-only"'), "spoken place line");
      }
      // A dated one links to our listing page and shows its time; an arranged one links out.
      const d = oppCard(html, dated[0].id);
      assert.match(d, new RegExp(`href="/${lang}/listing/${dated[0].id}/"`));
      assert.match(d, /<time /);
      const a = oppCard(html, arranged[0].id);
      assert.match(a, new RegExp(`href="${arranged[0].signup_url}"[^>]*rel="noopener"[^>]*aria-describedby="external-note"`));
      assert.ok(text(a).includes(tr.t("flexible.tag")));
      // Site-only previews, own address.
      assert.equal(one(tagsIn(html), "og:url"), `${URL_}/${lang}/teams/`);
      assert.equal(one(tagsIn(html), "og:title"), tr.setting(settings.site.name));
      // Linked from the home page.
      assert.ok(b.read(`${lang}/index.html`).includes(`href="/${lang}/teams/"`));
    }
  } finally {
    b.done();
  }
});

test("calendar: Volunteer Team tag on cards and listing pages", () => {
  const b = build({});
  try {
    const team = sample.events.find((e) => e.team_required === true)!;
    const other = sample.events.find((e) => e.team_required !== true)!;
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const home = b.read(`${lang}/index.html`);
      const card = (id: string) => home.slice(home.indexOf(`<li data-id="${id}"`), home.indexOf("</li>", home.indexOf(`<li data-id="${id}"`)));
      assert.match(card(team.id), /data-team="true"/);
      assert.ok(text(card(team.id)).includes(tr.t("teams.tag")));
      assert.match(card(other.id), /data-team="false"/);
      assert.ok(!text(card(other.id)).includes(tr.t("teams.tag")));
      // Only the page's own content: the header links to "Volunteer Teams" on every page.
      const mainOf = (html: string) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));
      const page = text(mainOf(b.read(`${lang}/listing/${team.id}/index.html`)));
      assert.ok(page.includes(tr.t("teams.tag")));
      assert.ok(page.includes(tr.t("teams.size", { size: team.team_size! })));
      assert.ok(page.includes(tr.t("teams.task", { task: team.team_task! })));
      assert.ok(!text(mainOf(b.read(`${lang}/listing/${other.id}/index.html`))).includes(tr.t("teams.tag")));
    }
  } finally {
    b.done();
  }
});

test("home page: Kind filter, flexible cards in the list (hidden until chosen), By Date, Flexible and Team row under the heading", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const home = b.read(`${lang}/index.html`);
      const main = home.slice(home.indexOf("<main"), home.indexOf("</main>"));
      // The By Date · Flexible Shifts · Team Shifts row (tested in the header test); no calculator link at the top.
      const top = main.slice(0, main.indexOf('id="listing-list"'));
      const outsidePanel = top.replace(/<section id="filter-panel"[\s\S]*?<\/section>/, "");
      assert.ok(!outsidePanel.includes(`href="/${lang}/medicaid-hours/"`), `${lang}: no calculator link at the top`);
      // Kind comes first in the panel, with the three choices and the two page links.
      const panel = home.slice(home.indexOf('id="filter-panel"'), home.indexOf("</section>", home.indexOf('id="filter-panel"')));
      assert.ok(panel.indexOf('id="filter-kind"') < panel.indexOf('id="filter-day"'));
      const kind = panel.slice(panel.indexOf('id="filter-kind"'), panel.indexOf("</select>", panel.indexOf('id="filter-kind"')));
      assert.deepEqual([...kind.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)/g)].map((m) => [m[1], decode(m[2])]), [
        ["", tr.t("filters.kind.dated")],
        ["flexible", tr.t("filters.kind.flexible")],
        ["teams", tr.t("filters.kind.teams")],
      ]);
      // The panel links to the Flexible and Teams pages are gone (owner, 2026-11-10); those links sit under the Filters button.
      assert.ok(!panel.includes(`href="/${lang}/flexible/"`) && !panel.includes(`href="/${lang}/teams/"`));
      // Owner, 2026-11-10: "Shift" with By Date, Flexible, Teams.
      if (lang === "en") assert.deepEqual([tr.t("filters.kind.label"), tr.t("filters.kind.dated"), tr.t("filters.kind.flexible"), tr.t("filters.kind.teams")], ["Shift", "By Date", "Flexible", "Teams"]);
      assert.doesNotMatch(panel, /id="filter-team"/, "the old team filter is folded into Kind");
      // Day and time are marked so the script can switch them off for flexible items.
      assert.equal([...panel.matchAll(/data-dated-only/g)].length, 3);
      // Every flexible opportunity is in the list, hidden until Kind asks for it, with the Flexible card style.
      for (const o of oppSample.opportunities) {
        const li = home.slice(home.indexOf(`<li data-id="${o.id}"`), home.indexOf("</li>", home.indexOf(`<li data-id="${o.id}"`)));
        assert.match(li, /data-kind="flexible"/);
        assert.match(li, /\shidden[\s>]/);
        assert.match(li, /aria-describedby="external-note"/);
        assert.ok(text(li).includes(tr.t("flexible.tag")));
      }
      assert.match(home, /<p id="external-note"[^>]*hidden/);
      // Empty-state words for each kind are on the page for the script.
      for (const [attr, key] of [
        ["data-empty-flexible", "flexible.none"],
        ["data-empty-teams", "teams.none"],
        ["data-empty-dated", "results.empty"],
      ]) {
        assert.ok(home.includes(`${attr}="${tr.t(key).replace(/'/g, "&#39;")}"`) || decode(home).includes(`${attr}="${tr.t(key)}"`), `${lang} ${attr}`);
      }
    }
  } finally {
    b.done();
  }
});

test("header as before (1715dec): logo, About, languages; footer: calculator, Dark mode switch, sources; By Date · Flexible · Team row (owner, 2026-11-10)", () => {
  const b = build({});
  const t = build({ PV_TEST_BUILD: "1" });
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const calc = tr.t("medicaid.link_with_date", { date: new Intl.DateTimeFormat(lang, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date("2027-01-01T12:00:00Z")) });
      for (const page of ["index.html", "flexible/index.html", "teams/index.html", "about/index.html"]) {
        const html = b.read(`${lang}/${page}`);
        const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
        // Logo, then About, then the language switch; no other page links up here.
        assert.ok(header.indexOf("site-header__name") < header.indexOf("site-header__about"), page);
        assert.ok(header.indexOf("site-header__about") < header.indexOf("lang-switch"), page);
        const beforeLanguages = header.slice(0, header.indexOf("lang-switch"));
        // About, and Progress directly under it (owner, 2026-11-10).
        // MLK Day of Service under Progress while its window is open (decision 0041; owner, 2026-11-10).
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
        const mlkOpen = today >= "2026-11-10" && today <= "2027-01-18";
        assert.deepEqual(
          [...beforeLanguages.matchAll(/<a[^>]*href="(\/[a-z]{2}\/[^"]*)"/g)].map((m) => m[1]),
          [`/${lang}/`, `/${lang}/about/`, `/${lang}/progress/`, ...(mlkOpen ? [`/${lang}/mlk-day/`] : []), `/${lang}/contact/`],
          page,
        );
        // Two columns while the MLK link shows, one row of three after (owner, 2026-11-13); the nav keeps its name.
        assert.match(header, new RegExp(`<nav class="site-header__pages"[^>]*aria-label="${tr.t("site.pages_nav")}"[^>]*>\\s*<ul data-rows="${mlkOpen ? 2 : 1}"`), page);
        assert.ok(decode(header).includes(`>${tr.t("contact.nav")}</a>`), `${lang} ${page}: header Contact link`);
        // Footer: the calculator link with its date, the Dark mode switch (hidden until its script runs), the sources line.
        const footer = html.slice(html.indexOf("<footer"), html.indexOf("</footer>"));
        assert.ok(text(footer).includes(calc), `${lang} ${page}: calculator link`);
        assert.match(footer, new RegExp(`<button type="button" class="theme-switch[^"]*" aria-pressed="false" data-theme-toggle hidden[^>]*>[\\s\\S]*?${tr.t("site.theme_dark")}`));
        assert.ok(text(footer).includes(tr.t("site.footer_sources")), page);
      }
      // A test build: the footer is back (calculator and switch), without the sources line. The strip at the
      // top holds no words of its own, no sources line and no sign (owner, 2026-12-23; decision 0084).
      const home = t.read(`${lang}/index.html`);
      const tf = home.slice(home.indexOf("<footer"), home.indexOf("</footer>"));
      assert.ok(home.includes("<footer") && text(tf).includes(calc));
      assert.ok(!text(tf).includes(tr.t("site.footer_sources")));
      const banner = home.match(/<div class="test-banner[^"]*"[^>]*>([\s\S]*?)<\/div>/)![1];
      assert.ok(!text(banner).includes(tr.t("site.footer_sources")), `${lang}: no sources line in the strip`);
      assert.ok(!banner.includes("🚧") && !banner.includes("test-banner__icon"), `${lang}: no construction sign in the strip`);
      // The line's own link to the MLK Day of Service page, on the days the header links to it
      // (owner, 2026-12-15; decision 0083). The skip link stays the first stop for the Tab key.
      const mlkWin = mlkDays();
      const builtOn = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
      const bannerLink = banner.match(/<a\b([^>]*class="test-banner__link[^"]*"[^>]*)>([\s\S]*?)<\/a>/);
      assert.equal(bannerLink !== null, builtOn >= mlkWin.promote_from && builtOn <= mlkWin.promote_until, `${lang}: the line's MLK link shows only in its window`);
      if (bannerLink) {
        assert.ok(bannerLink[1].includes(`href="/${lang}/mlk-day/"`), `${lang}: the line links to the MLK page`);
        assert.equal(text(bannerLink[2]), tr.t("mlk.banner", weekendWords(tr.lang, mlkWin)), `${lang}: the link's words`);
        assert.doesNotMatch(text(bannerLink[2]), /mlk\.banner|[{}]/, `${lang}: no missing string or empty date`);
        assert.equal(text(banner), text(bannerLink[2]), `${lang}: the strip holds the MLK link and nothing else`);
        assert.match(home, /<div class="test-banner[^"]*"[^>]*role="note"/, `${lang}: the strip with the link is a note`);
      } else {
        // Outside the link's dates only the striped tape shows: no words, hidden from screen readers.
        assert.equal(text(banner), "", `${lang}: the strip is empty outside the MLK dates`);
        assert.match(home, /<div class="test-banner[^"]*test-banner--tape[^"]*"[^>]*aria-hidden="true"/, `${lang}: the tape alone is decoration`);
      }
      assert.ok(home.indexOf('class="skip-link') !== -1 && home.indexOf('class="skip-link') < home.indexOf('class="test-banner'), `${lang}: skip link before the line`);
      // By Date · Flexible Shifts · Team Shifts under the heading; the page you are on is not a link.
      for (const [page, current] of [["index.html", "home.dated_link"], ["flexible/index.html", "home.flexible_link"], ["teams/index.html", "home.teams_link"]]) {
        const html = b.read(`${lang}/${page}`);
        const row = html.slice(html.indexOf('<ul class="page-tabs'), html.indexOf("</ul>", html.indexOf('<ul class="page-tabs')));
        assert.ok(html.indexOf('class="page-tabs') > html.indexOf('id="results-heading"'), "under the heading");
        assert.deepEqual([...row.matchAll(/>([^<>]+)<\/(?:a|span)>/g)].map((m) => decode(m[1])), [tr.t("home.dated_link"), tr.t("home.flexible_link"), tr.t("home.teams_link")]);
        assert.match(row, new RegExp(`<span class="page-tabs__current"[^>]*aria-current="page"[^>]*>${tr.t(current)}</span>`), `${lang} ${page}`);
        assert.equal((row.match(/<a /g) ?? []).length, 2, `${lang} ${page}: two links, the current one is not`);
      }
    }
  } finally {
    b.done();
    t.done();
  }
});

test("header Menu button: the page links fold behind it, the language switch stays in view (owner, 2026-11-29)", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      // Every page built on the layout, the Medicaid calculator (no storage scripts) included.
      for (const page of ["index.html", "flexible/index.html", "about/index.html", "progress/index.html", "contact/index.html", "medicaid-hours/index.html"]) {
        const html = b.read(`${lang}/${page}`);
        const where = `${lang} ${page}`;
        const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
        // One real button: closed, names the links it opens, hidden until a script shows it
        // (so without JavaScript the links show as before).
        const buttons = [...header.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]);
        assert.equal(buttons.length, 1, `${where}: one button in the header`);
        const tag = buttons[0].slice(0, buttons[0].indexOf(">") + 1);
        for (const attr of [/type="button"/, /data-site-menu-button/, /aria-expanded="false"/, /aria-controls="site-menu"/, /\shidden[\s>]/]) {
          assert.match(tag, attr, `${where}: ${attr}`);
        }
        // Its name is the word "Menu" in the page's language; the three-line icon is decorative.
        assert.equal(text(buttons[0]), tr.t("site.menu"), where);
        assert.match(buttons[0], /<svg[^>]*aria-hidden="true"[^>]*>\s*<use href="#icon-menu"/, where);
        assert.ok(html.includes('id="icon-menu"'), `${where}: the icon is in the page's sprite`);
        // The links it opens come right after it, in the nav it names.
        assert.match(header, new RegExp(`<nav class="site-header__pages" id="site-menu"[^>]*aria-label="${tr.t("site.pages_nav")}"`), where);
        assert.ok(header.indexOf("data-site-menu-button") < header.indexOf('id="site-menu"'), `${where}: button, then links`);
        // Folded away before the first paint by the small script right after the menu.
        const fold = header.search(/setAttribute\(\s*"data-site-menu",\s*"closed"\s*\)/);
        assert.ok(fold > header.indexOf("</nav>") && fold < header.indexOf("lang-switch"), `${where}: inline script after the menu`);
        // The language switch stays outside the menu, always in view.
        const menu = header.slice(header.indexOf("data-site-menu"), header.indexOf("</nav>", header.indexOf('id="site-menu"')));
        assert.doesNotMatch(menu, /lang-switch/, `${where}: languages outside the menu`);
        assert.match(header, /<nav class="lang-switch"/, `${where}: languages in the header`);
      }
    }
  } finally {
    b.done();
  }
});

test("header Menu script: Escape, a tap outside and tabbing away close it; it stores and sends nothing", () => {
  const script = readFileSync(join(site, "src/scripts/site-menu.ts"), "utf8");
  const code = script.replace(/\/\/.*$/gm, "");
  assert.match(code, /aria-expanded/);
  assert.match(code, /"Escape"/);
  assert.match(code, /"pointerdown"/);
  assert.match(code, /"focusout"/);
  assert.match(code, /button\.focus\(\)/, "Escape from inside the menu puts focus back on the button");
  // The Medicaid page runs this script too (decision 0022).
  for (const banned of ["localStorage", "sessionStorage", "indexedDB", "cookie", "fetch", "sendBeacon", "XMLHttpRequest", "location", "pushState", "replaceState"]) {
    assert.ok(!script.includes(banned), banned);
  }
});

test("Volunteer Teams: with none, a plain message and no filters; no team filter on the calendar either", () => {
  const [path, done] = oppFile({ generated_at: "2026-11-05T06:00:00-05:00", opportunities: [] });
  const b = build({ PV_OPPORTUNITIES: path }, (file) => {
    for (const e of file.events) e.team_required = false;
  });
  try {
    for (const lang of ["en", "es"]) {
      const html = b.read(`${lang}/teams/index.html`);
      assert.ok(text(html).includes(i18n.translator(lang).t("teams.none")));
      assert.doesNotMatch(html, /id="filters-toggle"|id="filter-panel"|<li data-id=/);
    }
  } finally {
    b.done();
    done();
  }
});

test("Volunteer Teams words never say 'group' (decision 0020)", () => {
  for (const [lang, word] of [["en", /group/i], ["es", /grupo/i]] as const) {
    const all = JSON.parse(readFileSync(join(site, `src/i18n/${lang}.json`), "utf8"));
    for (const value of [...Object.values(all.teams), ...Object.values(all.filters.kind)].flatMap((v) => (typeof v === "string" ? [v] : Object.values(v as object)))) {
      assert.doesNotMatch(String(value), word, `${lang}: ${value}`);
    }
  }
});

test("a Volunteer Team listing never also says 'Good for groups'; other listings still can (owner, 2026-11-08)", () => {
  const team = sample.events.find((e) => e.team_required === true)!;
  const plainId = sample.events.find((e) => e.team_required !== true)!.id;
  const b = build({}, (file) => {
    // Both say group_friendly, so only team_required makes the difference.
    for (const e of file.events) if (e.id === team.id || e.id === plainId) e.group_friendly = true;
  });
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const groups = tr.t("listing.group_friendly");
      assert.ok(!text(b.read(`${lang}/listing/${team.id}/index.html`)).includes(groups), `${lang}: team listing page`);
      assert.ok(text(b.read(`${lang}/listing/${plainId}/index.html`)).includes(groups), `${lang}: other listing page still shows it`);
      // Cards on the home page and the Teams page never show it.
      assert.ok(!text(b.read(`${lang}/index.html`)).includes(groups), `${lang}: home cards`);
      assert.ok(!text(b.read(`${lang}/teams/index.html`)).includes(groups), `${lang}: Teams page`);
    }
  } finally {
    b.done();
  }
});

// ---- About page (decision 0025) ----

test("About page: ten sections in order (Your account only with accounts on), each with its drawing, heading and words", () => {
  const b = build({ PV_SITE_URL: URL_ });
  try {
    const order = ["shifts", "near-you", "ways-to-join", "everyone", "private", "more", "rewards", "why", "support", "contact"];
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/about/index.html`);
      const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
      assert.deepEqual([...main.matchAll(/class="about-art" data-art="([^"]+)"/g)].map((m) => m[1]), order);
      assert.doesNotMatch(main, /data-placeholder/, "the real drawings, not placeholders");
      for (const m of main.matchAll(/<div class="about-art"[^>]*>/g)) assert.match(m[0], /aria-hidden="true"/);
      assert.equal([...main.matchAll(/<svg/g)].length, 10);
      // "Ways to join" reuses the onboarding's drawing for that screen (decision 0066 amendment, 2026-11-18).
      assert.match(main, /<div class="about-art" data-art="ways-to-join"[^>]*>\s*<svg[^>]*data-art="set-time"/);
      const h2 = [...main.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => decode(m[1]));
      assert.deepEqual(h2, [
        tr.t("about_page.shifts.heading"),
        tr.t("about_page.near_you.heading"),
        tr.t("about_page.ways.heading"),
        tr.t("about_page.everyone.heading"),
        tr.t("about_page.private.heading"),
        tr.t("about_page.more.heading"),
        tr.t("about_page.rewards.heading"),
        tr.t("about_page.why.heading"),
        tr.t("about_page.support.heading"),
        tr.t("about_page.contact.heading"),
      ]);
      // No totals file in this build (PV_STATS not set): the "to date" line is left out.
      assert.doesNotMatch(main, /about__numbers/);
      // Links to the calendar, the three other pages and the contact address.
      for (const href of [`/${lang}/`, `/${lang}/flexible/`, `/${lang}/teams/`, `/${lang}/medicaid-hours/`, `mailto:${settings.site.contact_email}`]) {
        assert.ok(main.includes(`href="${href}"`), `${lang}: link ${href}`);
      }
      // The new bullets: the calculator link with the rule's year from its settings, and the City line.
      assert.match(main, new RegExp(`<a href="/${lang}/medicaid-hours/"[^>]*>[^<]*2027`));
      // The owner's filter line and the three ways to join, as a list (2026-11-18).
      assert.ok(text(main).includes(tr.t("about_page.near_you.filters")));
      if (lang === "en") assert.equal(tr.t("about_page.near_you.filters"), "You can always filter shifts by cause, date, time of day and location.");
      const ways = main.slice(main.indexOf("data-about-ways"), main.indexOf("</section>", main.indexOf("data-about-ways")));
      assert.deepEqual(
        [...ways.matchAll(/<li[^>]*>([^<]*)<\/li>/g)].map((m) => decode(m[1])),
        ["show_up", "sign_up", "apply"].map((k) => tr.t(`about_page.ways.${k}`)),
      );
      // Accounts are off in this build: no "Your account" section.
      assert.doesNotMatch(main, /data-about-account|about-account/);
      for (const key of ["why.one_place", "why.spanish", "support.sponsors"]) {
        assert.ok(text(main).includes(tr.t(`about_page.${key}`)), key);
      }
      // The city's name comes from the settings (the area the sections belong to).
      const office = tr.t("about_page.support.office", { city: cityName(tr, settings) });
      assert.ok(text(main).includes(office), office);
      if (lang === "en") assert.ok(office.startsWith("The City of Philadelphia: please share your volunteer programs"));
      // The header links here from every page (owner, 2026-11-10: page links moved from the footer).
      for (const page of [`${lang}/index.html`, `${lang}/flexible/index.html`, `${lang}/medicaid-hours/index.html`]) {
        const p = b.read(page);
        assert.ok(p.slice(0, p.indexOf("<main")).includes(`href="/${lang}/about/"`), `header link on ${page}`);
      }
      // Previews are the site's own (Q38); the handout line names the page's address.
      const tags = tagsIn(html);
      assert.equal(one(tags, "og:title"), tr.setting(settings.site.name));
      assert.equal(one(tags, "og:image"), `${URL_}/og/${lang}.png`);
      assert.equal(one(tags, "og:url"), `${URL_}/${lang}/about/`);
      assert.ok(text(main).includes(`${URL_}/${lang}/about/`));
    }
  } finally {
    b.done();
  }
});

test("MLK Day page: only the weekend's listings, same cards and sensitive rules as the calendar, day and group filters; empty state (decision 0041)", () => {
  // Sample listings around the weekend (Philadelphia time): Friday and Tuesday are left out.
  const base = sample.events.find((e) => !(e.sensitive === true || e.type === "protest_action"))!;
  const sens = sample.events.find((e) => e.sensitive === true || e.type === "protest_action")!;
  const at = (id: string, start: string, extra: Partial<typeof base> = {}) => ({ ...structuredClone(base), id, start, end: null, ...extra });
  const weekend = [
    at("mlk-fri", "2027-01-15T10:00:00-05:00"),
    at("mlk-sat", "2027-01-16T10:00:00-05:00", { group_friendly: true, team_required: false }),
    { ...structuredClone(sens), id: "mlk-sun-sensitive", start: "2027-01-17T13:00:00-05:00", end: null },
    at("mlk-mon", "2027-01-18T09:00:00-05:00", { group_friendly: false, team_required: true, team_size: "6 to 10 people", team_task: "Sort food" }),
    at("mlk-tue", "2027-01-19T09:00:00-05:00"),
  ];
  // Written here rather than through build()'s helper, which moves every date 100 years ahead.
  const mlkDir = mkdtempSync(join(tmpdir(), "pv-mlk-"));
  const mlkEvents = join(mlkDir, "events.json");
  writeFileSync(mlkEvents, JSON.stringify({ generated_at: sample.generated_at, events: weekend }));
  const b = build({ PV_EVENTS: mlkEvents });
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/mlk-day/index.html`);
      const ids = [...html.matchAll(/<li[^>]*data-id="([^"]+)"/g)].map((m) => m[1]);
      assert.deepEqual(ids, ["mlk-sat", "mlk-sun-sensitive", "mlk-mon"], `${lang}: only Saturday to Monday`);
      assert.match(html, new RegExp(`<h1[^>]*>${tr.t("mlk.title")}</h1>`));
      const intro = lang === "en" ? "January 16 to January 18, 2027" : "del 16 de enero al 18 de enero de 2027";
      assert.ok(decode(html).includes(intro), `${lang}: ${intro}`);
      assert.doesNotMatch(html, /data-mlk-empty/);
      // Day filter: the three days; group filter: any, or only shifts good for groups.
      const panel = html.slice(html.indexOf('id="filter-panel"'), html.indexOf("</section>", html.indexOf('id="filter-panel"')));
      assert.deepEqual([...panel.matchAll(/<select id="filter-day"[\s\S]*?<\/select>/g)].map((m) => [...m[0].matchAll(/value="([^"]*)"/g)].map((v) => v[1]))[0], ["", "2027-01-16", "2027-01-17", "2027-01-18"]);
      assert.match(panel, new RegExp(`<label for="filter-group"[^>]*>${tr.t("listing.group_friendly")}</label>`));
      assert.ok(decode(panel).includes(tr.t("mlk.group_only")));
      const li = (id: string) => html.match(new RegExp(`<li[^>]*data-id="${id}"[^>]*>`))![0];
      assert.match(li("mlk-sat"), /data-group="true"/);
      assert.match(li("mlk-mon"), /data-group="true"/, "a team shift is good for groups");
      assert.match(li("mlk-sun-sensitive"), /data-date="2027-01-17"/);
      // The sensitive listing's card is the calendar's own card, word for word.
      const card = (page: string, id: string) => { const h = b.read(page); const i = h.indexOf(`data-id="${id}"`); return h.slice(h.indexOf("<article", i), h.indexOf("</article>", i)); };
      assert.equal(card(`${lang}/mlk-day/index.html`, "mlk-sun-sensitive"), card(`${lang}/index.html`, "mlk-sun-sensitive"));
    }
  } finally {
    b.done();
    rmSync(mlkDir, { recursive: true, force: true });
  }
  // With no listings that weekend: a plain line, no filters.
  const empty = build({});
  try {
    for (const lang of ["en", "es"]) {
      const html = empty.read(`${lang}/mlk-day/index.html`);
      const tr = i18n.translator(lang);
      const line = html.match(/<p id="mlk-none"[^>]*>([\s\S]*?)<\/p>/)![1];
      assert.equal(decode(line.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim(), tr.t("mlk.empty", { team_shifts: tr.t("mlk.team_link") }));
      assert.match(line, new RegExp(`<a href="/${lang}/teams/"[^>]*>${tr.t("mlk.team_link")}</a>`), `${lang}: Team Shifts link`);
      assert.doesNotMatch(html, /id="filter-panel"/);
      // "Where to sign up" (owner, 2026-12-01): from src/data/mlk-day.json, in both languages, shown
      // with or without listings; every sign-up link goes out to the organizer's or signup site's own page.
      const where = mlkWhere();
      const part = html.match(/<section[^>]*data-mlk-where[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? "";
      assert.ok(part, `${lang}: Where to sign up part`);
      const text = decode(part.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ");
      assert.ok(text.includes(tr.t("mlk.where.heading")));
      // Names and places from the data file carry the city's default language on other-language pages.
      const nameLang = lang === i18n.defaultLanguage ? "" : ` lang="${i18n.defaultLanguage}"`;
      if (where.signup) {
        assert.ok(text.includes(tr.t("mlk.where.signup", { name: where.signup.name })), `${lang}: names the signup site`);
        assert.ok(part.includes(`href="${where.signup.url}"`), `${lang}: links to the signup site`);
        assert.match(part, new RegExp(`<span${nameLang}(?: data-astro-cid-\\w+)?>${where.signup.name}</span>`), `${lang}: signup site name tagged`);
        assert.equal(text.includes(tr.t("mlk.where.free_account")), where.signup.free_account === true, `${lang}: free-account line only when the file says so`);
      }
      if (where.walkUp) {
        assert.ok(text.includes(tr.t("mlk.where.walk_up")));
        assert.ok(part.includes(`href="${where.walkUp.url}"`));
        assert.equal(text.includes(tr.t("mlk.where.first_come")), where.walkUp.first_come === true);
      }
      for (const o of where.organizers) assert.match(part, new RegExp(`<p${nameLang}(?: data-astro-cid-\\w+)?>${o.place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</p>`), `${lang}: ${o.name}'s place tagged`);
      assert.equal((part.match(/data-mlk-organizer/g) ?? []).length, where.organizers.length);
      for (const o of where.organizers) assert.ok(part.includes(`href="${o.url}"`), `${lang}: ${o.name} links to its own page`);
      assert.doesNotMatch(part, /mlk\.where\./, `${lang}: no missing strings`);
      // The header links here, under Progress, only in the window (decided when the site is built);
      // the long home-page line is gone (owner, 2026-11-10).
      const home = empty.read(`${lang}/index.html`);
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
      const header = home.slice(home.indexOf("<header"), home.indexOf("</header>"));
      assert.equal(header.includes(`href="/${lang}/mlk-day/"`), today >= "2026-11-10" && today <= "2027-01-18", `${lang}: header link only in its window`);
      assert.doesNotMatch(home, /data-mlk-link/, "no long line on the home page");
      if (header.includes(`href="/${lang}/mlk-day/"`)) {
        assert.ok(decode(header).includes(`>${i18n.translator(lang).t("mlk.nav")}</a>`));
        assert.match(html.slice(html.indexOf("<header"), html.indexOf("</header>")), new RegExp(`href="/${lang}/mlk-day/" aria-current="page"`), "current on its own page");
      }
    }
  } finally {
    empty.done();
  }
});

test("Progress page: phases top to bottom from the data file, live totals, what's new; linked under About (owner, 2026-11-10)", () => {
  const data = JSON.parse(readFileSync(join(site, "src/data/progress.json"), "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "pv-progress-"));
  const stats = join(dir, "listings-ledger.json");
  writeFileSync(stats, JSON.stringify({ version: 4, note: "NOTE-NEVER-SHOWN", totals: { shifts: 459, cards: 59, organizations: 86, neighborhoods: 35 } }));
  const b = build({ PV_STATS: stats, PV_SITE_URL: URL_ });
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/progress/index.html`);
      const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
      assert.match(main, new RegExp(`<h1[^>]*>${tr.t("progress.title")}</h1>`));
      // The phases: an ordered list, in the data file's order, each with its number, name, line and status word.
      const list = main.slice(main.indexOf("data-progress-phases"), main.indexOf("</ol>"));
      const items = [...list.matchAll(/<li[^>]*data-status="([a-z]+)"[^>]*>([\s\S]*?)<\/li>/g)];
      assert.equal(items.length, data.phases.length);
      items.forEach((m, i) => {
        const p = data.phases[i];
        assert.equal(m[1], p.status);
        const words = text(m[2]);
        const heading = tr.t("progress.phase_heading", { number: p.number, name: tr.t(`progress.phases.${p.id}.name`) });
        assert.match(m[2], /<h3[^>]*>/, `${lang} ${p.id}: heading`);
        for (const w of [heading, tr.t(`progress.phases.${p.id}.line`), tr.t(`progress.status.${p.status}`)]) assert.ok(words.includes(w), `${lang} ${p.id}: ${w}`);
        // The percentage is in words as well as the bar; phases with none show no bar.
        if (p.percent === null) assert.doesNotMatch(m[2], /phase__bar/);
        else assert.ok(words.includes(tr.t("progress.percent", { percent: tr.formatNumber(p.percent) })), `${lang} ${p.id} percent`);
      });
      // No figure typed into the page: the page source holds no percentages or statuses.
      // Each phase shows its start in words beside its heading; "Open development" sits under the h1.
      const starts = [...list.matchAll(/<p class="phase__start"[^>]*data-phase-start[^>]*>([^<]*)<\/p>/g)].map((m) => decode(m[1]));
      assert.equal(starts.length, data.phases.length);
      for (const st of starts) assert.doesNotMatch(st, /\d\s*[–—-]\s*\d/, `${lang}: no dash in "${st}"`);
      if (lang === "en") assert.deepEqual([starts[0], starts.at(-1)], ["Started October 11, 2026.", tr.t("progress.no_date")]);
      assert.ok(main.indexOf("<h1") < main.indexOf("progress__kicker"), `${lang}: Open development under the heading`);
      // The timeline: every entry from the data file, in order, each with a date in words and a state word.
      const tl = main.slice(main.indexOf("data-progress-timeline"), main.indexOf("</ol>", main.indexOf("data-progress-timeline")));
      const entries = [...tl.matchAll(/<li[^>]*data-state="([a-z]+)"[^>]*>([\s\S]*?)<\/li>/g)];
      assert.equal(entries.length, data.timeline.length, `${lang}: timeline entries`);
      entries.forEach((m, i) => {
        const e = data.timeline[i];
        if (e.when === null) {
          assert.equal(m[1], "unscheduled", `${lang} ${e.id}: no date is "Not scheduled"`);
          assert.ok(!text(m[2]).includes(tr.t("progress.timeline_state.estimate")), `${lang} ${e.id}: never "Estimated"`);
        } else if (e.estimate) assert.equal(m[1], "estimate", `${lang} ${e.id} marked estimated`);
        const words = text(m[2]);
        assert.ok(words.includes(tr.t(`progress.timeline_state.${m[1]}`)), `${lang} ${e.id}: state in words`);
        assert.doesNotMatch(words, /\d\s*[–—-]\s*\d/, `${lang} ${e.id}: no dash`);
        assert.doesNotMatch(words, /\{[a-z_]+\}/, `${lang} ${e.id}: no raw placeholder`);
      });
      assert.ok(main.indexOf(tr.t("progress.timeline_heading")) > 0);
      // Open source: the code address from the data file; "reach out" to the contact address from the settings.
      const links = JSON.parse(readFileSync(join(site, "src/data/links.json"), "utf8"));
      assert.match(main, new RegExp(`<a href="${links.code_url}"[^>]*>${tr.t("site.footer_code_link")}</a>`));
      assert.match(main, new RegExp(`<a href="mailto:${settings.site.contact_email}"[^>]*>${tr.t("progress.reach_out_link")}</a>`));
      // Live totals from the running totals file, as on the About page.
      assert.ok(text(main).includes(tr.t("about_page.shifts.numbers_to_date", {
        opportunities: tr.plural("about_page.shifts.listings", 518),
        organizations: tr.plural("about_page.shifts.organizations", 86),
        neighborhoods: tr.plural("about_page.shifts.neighborhoods", 35),
      })));
      assert.ok(!html.includes("NOTE-NEVER-SHOWN"), "the totals file's note never shows");
      // What's new: dated, from the data file; names and addresses from the settings.
      const news = text(main.slice(main.indexOf("data-progress-news")));
      assert.ok(news.includes(settings.site.contact_email), "contact address from the settings");
      // The web address from the settings (site.domain, else the contact address's domain), never the upload host.
      assert.ok(news.includes(settings.site.contact_email.split("@")[1]), "web address from the settings");
      assert.ok(!news.includes(new URL(URL_).host), "not the host this build is uploaded to");
      assert.doesNotMatch(news, /\{[a-z_]+\}/, "no raw placeholder");
      // Date ranges are in words from the translation, never a dash (accessibility gate).
      assert.ok(news.includes(tr.t("progress.date_range", { from: "", to: "" }).trim().split(" ")[0]), `${lang}: range words`);
      assert.doesNotMatch(news, /\d\s*[–—-]\s*\d/, `${lang}: no dash between dates`);
      assert.ok(text(main).includes(tr.t("progress.percent_note")), `${lang}: the percentages note`);
      // The header links here, under About, and marks it current on this page.
      const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
      assert.match(header, new RegExp(`href="/${lang}/progress/"[^>]*aria-current="page"|aria-current="page"[^>]*href="/${lang}/progress/"`));
      assert.ok(header.indexOf(`/${lang}/about/`) < header.indexOf(`/${lang}/progress/`));
      // No script on the page beyond the site's own.
      assert.doesNotMatch(main, /<script/);
    }
  } finally {
    b.done();
    rmSync(dir, { recursive: true, force: true });
  }
  const source = readFileSync(join(site, "src/pages/[lang]/progress/index.astro"), "utf8");
  const markup = source.slice(0, source.indexOf("<style>")).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(markup, /\b(95|15|100)\b|"(done|building|next|later)"/, "statuses and percentages come only from the data file");
});

test("links to other sites carry rel=noopener noreferrer: Instagram, the code, the Medicaid help links, the map credits (licence gate)", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      for (const page of ["index.html", "about/index.html", "progress/index.html", "medicaid-hours/index.html", "map-data/index.html", "flexible/index.html", "teams/index.html"]) {
        const html = b.read(`${lang}/${page}`);
        // Every link that leaves the site, except mailto/tel and the organizations' own sign-up links on cards.
        for (const m of html.matchAll(/<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>/g)) {
          if (/class="[^"]*(card__|btn)/.test(m[0])) continue; // listing cards and sign-up buttons keep their own rules
          if (/data-share|share-panel/.test(m[0])) continue;
          assert.match(m[0], /rel="[^"]*noopener[^"]*noreferrer|rel="[^"]*noreferrer[^"]*noopener/, `${lang} ${page}: ${m[1]}`);
        }
      }
    }
  } finally {
    b.done();
  }
});

test("Contact page: the form right under the heading, Instagram with the photo rule; linked from every footer; with a real key, the one form and nothing else to type in (owner, 2026-11-12 and 2026-11-13; decision 0046)", () => {
  const links = JSON.parse(readFileSync(join(site, "src/data/links.json"), "utf8"));
  // An injected test key, so this test does not depend on the value in links.json.
  const b = build({ PV_TURNSTILE_SITE_KEY: "0x4AAAAAAATestKey123" });
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/contact/index.html`);
      const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
      assert.match(main, new RegExp(`<h1[^>]*>${tr.t("contact.title")}</h1>`));
      // Owner, 2026-11-13: nothing between "Contact us" and the form but the (hidden) error region;
      // no reasons list, no subheading. One h1; the menu keeps its label for screen readers.
      assert.equal((main.match(/<h1\b/g) ?? []).length, 1, "one h1");
      const between = main.slice(main.indexOf("</h1>") + 5, main.indexOf("<form"));
      assert.equal(text(between.replace(/<div id="contact-error"[^>]*><\/div>/, "")).trim(), "", `${lang}: the form starts right under the heading`);
      assert.doesNotMatch(main, /data-contact-line|<h2[^>]*>\s*[^<]*<\/h2>\s*<form/, `${lang}: no reasons, no subheading`);
      assert.match(main, new RegExp(`<label for="contact-kind"[^>]*>${tr.t("contact.form.kind")}</label>`), `${lang}: the menu's label`);
      // With the form, the address shows once, under "Prefer email?"; no "Email us:" line.
      assert.equal((main.match(/href="mailto:/g) ?? []).length, 1, `${lang}: the address once`);
      assert.doesNotMatch(main, /data-contact-email/);
      const ig = main.slice(main.indexOf("data-contact-instagram"));
      assert.match(ig, new RegExp(`<a href="${links.instagram.url}"[^>]*rel="noopener noreferrer"[^>]*>${links.instagram.handle}</a>`));
      // Owner wording (2026-11-12): the age line first, in both languages.
      assert.ok(decode(text(ig)).includes(tr.t("contact.instagram", { handle: links.instagram.handle })), `${lang}: age line`);
      assert.match(tr.t("contact.instagram"), lang === "en" ? /18 or older/ : /18/);
      // Owner, 2026-11-13: a lead-in, then the tips as a real numbered list, in this order.
      for (const key of ["contact.tips.lead", "contact.tips.consent", "contact.tips.children", "contact.tips.risk"]) {
        assert.notEqual(tr.t(key), key, `${lang}: ${key} is in the translation files`);
      }
      assert.ok(ig.indexOf("data-contact-tips") > ig.indexOf(links.instagram.handle), `${lang}: the age line comes before the tips`);
      assert.match(ig, /<p id="contact-tips"[^>]*>[^<]+<\/p>\s*<ol[^>]*aria-labelledby="contact-tips"/);
      assert.equal(decode(text(ig.match(/<p id="contact-tips"[^>]*>([^<]*)<\/p>/)![1])), tr.t("contact.tips.lead"));
      if (lang === "en") assert.match(tr.t("contact.tips.lead"), /Instagram/, "Instagram spelled out");
      const tips = [...ig.match(/<ol[^>]*data-contact-tips[^>]*>([\s\S]*?)<\/ol>/)![1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => decode(text(m[1])));
      assert.deepEqual(tips, ["contact.tips.consent", "contact.tips.children", "contact.tips.risk"].map((k) => tr.t(k)), `${lang}: tips in order`);
      // The protests/immigration wording, and owner Q157: any event where being seen could put someone at risk; if in doubt, don't tag.
      assert.match(tr.t("contact.tips.risk"), lang === "en" ? /protests.*immigration/ : /protesta.*inmigra/i);
      assert.match(tr.t("contact.tips.risk"), lang === "en" ? /could put someone at risk/ : /riesgo/);
      assert.match(tr.t("contact.tips.risk"), lang === "en" ? /If in doubt, don't tag us\.$/ : /dudas, no nos etiquete\.$/);
      if (lang === "es") assert.match(tr.t("contact.tips.risk"), /acciones colectivas/);
      if (lang === "es") assert.match(tr.t("contact.tips.children"), /las personas a las que el grupo atiende/);
      assert.doesNotMatch(tr.t("contact.instagram"), /featured|destac/i, "no promise of reposting");
      // The Contact form is the only form, and every field is inside it.
      assert.equal((main.match(/<form\b/g) ?? []).length, 1, "one form");
      assert.doesNotMatch(main.replace(/<form\b[\s\S]*?<\/form>/, ""), /<form|<input|<textarea|<select/, "no field outside the form");
      // The footer links here on every page.
      for (const page of ["index.html", "about/index.html", "progress/index.html", "medicaid-hours/index.html"]) {
        const p = b.read(`${lang}/${page}`);
        assert.ok(p.slice(p.indexOf("<footer")).includes(`href="/${lang}/contact/"`), `${lang} ${page}: footer Contact link`);
      }
      // About and Progress keep a direct email path (removal requests).
      assert.ok(b.read(`${lang}/about/index.html`).includes(`href="mailto:${settings.site.contact_email}"`));
    }
  } finally {
    b.done();
  }
});

test("Contact form (decision 0046): fields match the Worker's contract; Turnstile only on the Contact page, only with a real key; thanks page", () => {
  const TURNSTILE = "https://challenges.cloudflare.com/turnstile/v0/api.js";
  const allPages = (out: string) => {
    const found: string[] = [];
    const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".html")) found.push(p); } };
    walk(out);
    return found;
  };
  // With the placeholder key (injected, whatever links.json holds): no form, no outside script, the email links stay.
  const plain = build({ PV_TURNSTILE_SITE_KEY: "PLACEHOLDER" });
  try {
    for (const p of allPages(plain.out)) assert.ok(!readFileSync(p, "utf8").includes("challenges.cloudflare.com"), `no Turnstile in ${p}`);
    for (const lang of ["en", "es"]) {
      const html = plain.read(`${lang}/contact/index.html`);
      assert.doesNotMatch(html, /<form/);
      // No form: only "Email us:" and the address, right under the heading (owner, 2026-11-13).
      const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
      const email = main.match(/<p[^>]*data-contact-email[^>]*>([\s\S]*?)<\/p>/)!;
      assert.match(email[1], new RegExp(`<a[^>]*href="mailto:${settings.site.contact_email}"[^>]*>${settings.site.contact_email}</a>`), `${lang}: the address`);
      const tr = i18n.translator(lang);
      assert.notEqual(tr.t("contact.email_us"), "contact.email_us", `${lang}: "Email us" is in the translation files`);
      assert.equal(decode(text(email[1])).trim(), tr.t("contact.email_us", { email: settings.site.contact_email }));
      assert.equal(text(main.slice(main.indexOf("</h1>") + 5, main.lastIndexOf("<p", main.indexOf("data-contact-email")))), "", `${lang}: right under the heading`);
      assert.doesNotMatch(main, /data-contact-line|data-contact-form/);
      assert.ok(plain.read(`${lang}/contact/thanks/index.html`).includes(i18n.translator(lang).t("contact.thanks.body")), `${lang}: thanks page`);
    }
  } finally {
    plain.done();
  }
  // Every form word is a real translation, not a missing key shown as its own name.
  for (const lang of ["en", "es"]) {
    const tr = i18n.translator(lang);
    for (const key of ["contact.form.kind", "contact.form.send", "contact.form.required", "contact.error.turnstile", "contact.thanks.title", "contact.thanks.body"]) {
      assert.notEqual(tr.t(key), key, `${lang}: ${key} is in the translation files`);
    }
  }
  // With a real site key (test value): the form, as the Worker expects it.
  const b = build({ PV_TURNSTILE_SITE_KEY: "0x4AAAAAAATestKey123" });
  try {
    for (const p of allPages(b.out)) {
      const has = readFileSync(p, "utf8").includes(TURNSTILE);
      assert.equal(has, /\/contact\/index\.html$/.test(p), `Turnstile only on the Contact page: ${p.slice(b.out.length)}`);
    }
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/contact/index.html`);
      const head = html.slice(0, html.indexOf("</head>"));
      assert.ok(head.includes(`<script src="${TURNSTILE}" async defer></script>`), "the script is in the head");
      const form = html.match(/<form[^>]*>[\s\S]*?<\/form>/)![0];
      assert.match(form, /<form[^>]*method="post"/);
      assert.match(form, /action="https:\/\/contact\.phillyvolunteers\.org\/"/);
      // Field names and limits from the contact worker README (private repo).
      const names = [...form.matchAll(/\sname="([^"]+)"/g)].map((m) => m[1]).sort();
      assert.deepEqual(names, ["email", "kind", "lang", "message", "name", "website"]);
      assert.deepEqual([...form.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), ["listing-fix", "add-org", "press", "other", "build-city"], "menu order (owner, 2026-11-13: Build this for my city last)");
      assert.match(form, new RegExp(`<input type="hidden" name="lang" value="${lang}"`));
      assert.match(form, /<input[^>]*name="name"[^>]*maxlength="100"/);
      assert.match(form, /<input[^>]*name="email"[^>]*type="email"[^>]*maxlength="254"[^>]*required/);
      assert.match(form, /<textarea[^>]*name="message"[^>]*maxlength="4000"[^>]*required/);
      assert.match(form, /<div class="contact__hp"[^>]*aria-hidden="true"[^>]*>[\s\S]*?<input[^>]*name="website"[^>]*tabindex="-1"[^>]*autocomplete="off"/);
      assert.match(form, new RegExp(`<div class="cf-turnstile" data-sitekey="0x4AAAAAAATestKey123" data-language="${lang}"`));
      // Every visible field has a label; required is said in words.
      for (const id of ["contact-kind", "contact-name", "contact-email", "contact-message"]) assert.match(form, new RegExp(`<label for="${id}"`), id);
      assert.equal((decode(form).match(new RegExp(tr.t("contact.form.required").replace(/[()]/g, "\\$&"), "g")) ?? []).length, 2);
      // Decision 0046 amendment: who reads the message and how long it is kept, just before Send,
      // and read with the button.
      const kept = form.match(/<p id="contact-kept"[^>]*>([\s\S]*?)<\/p>\s*<button([^>]*)>/)!;
      assert.notEqual(tr.t("contact.form.retention"), "contact.form.retention", `${lang}: the line is in the translation files`);
      assert.equal(decode(kept[1]).trim(), tr.t("contact.form.retention"));
      assert.match(kept[2], /type="submit"[^>]*aria-describedby="contact-kept"/);
      // The error region holds every Worker error code's message, ready for scripts/contact-form.ts.
      const err = html.match(/<div id="contact-error"[^>]*>/)![0];
      for (const code of ["kind", "name", "email", "message", "turnstile", "too-large", "bad-request", "config", "send", "method"]) assert.match(err, new RegExp(`data-error-${code}="`), code);
      assert.match(err, /role="alert"/);
      // The email address stays on the page, once, as "Prefer email?".
      assert.match(html, new RegExp(`<p class="contact__prefer"[^>]*>[\\s\\S]*?href="mailto:${settings.site.contact_email}"`));
    }
  } finally {
    b.done();
  }
  // The error script only reads the address.
  const script = readFileSync(join(site, "src/scripts/contact-form.ts"), "utf8").replace(/\/\/.*$/gm, "");
  for (const banned of ["pushState", "replaceState", "location.href", "location.hash =", "localStorage", "sessionStorage", "fetch(", "sendBeacon", "cookie"]) assert.ok(!script.includes(banned), banned);
});

test("footer: a plain Instagram link on every page, from the links file; nothing loads from Instagram (owner, 2026-11-12)", () => {
  const links = JSON.parse(readFileSync(join(site, "src/data/links.json"), "utf8"));
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      for (const page of ["index.html", "flexible/index.html", "teams/index.html", "about/index.html", "progress/index.html", "mlk-day/index.html", "medicaid-hours/index.html", "map-data/index.html"]) {
        const html = b.read(`${lang}/${page}`);
        const footer = html.slice(html.indexOf("<footer"), html.indexOf("</footer>"));
        assert.match(footer, new RegExp(`<a class="site-footer__link"[^>]*href="${links.instagram.url}"[^>]*>${tr.t("site.instagram", { handle: links.instagram.handle })}</a>`), `${lang} ${page}`);
        // Only a link: no embed, script, font or picture from Instagram anywhere on the page.
        assert.doesNotMatch(html.replace(links.instagram.url, ""), /instagram\.com|cdninstagram|fbcdn/i, `${lang} ${page}`);
      }
    }
  } finally {
    b.done();
  }
  // The page code never types the address.
  for (const f of ["src/components/SiteFooter.astro"]) assert.doesNotMatch(readFileSync(join(site, f), "utf8"), /instagram\.com/);
});

test("About page: the 'Open source, built by one person so far' box is gone (owner, 2026-12-15; decision 0083); Progress still links the code", () => {
  const data = JSON.parse(readFileSync(join(site, "src/data/links.json"), "utf8"));
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/about/index.html`);
      const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
      assert.doesNotMatch(main, /data-about-open|about__open|about_page\.open/, `${lang}: no box`);
      assert.ok(!main.includes(data.code_url), `${lang}: no code link in the page's own text`);
      // The first section now follows the lead paragraph directly.
      assert.match(main, /<p class="about__lead"[^>]*>[\s\S]*?<\/p>\s*<section class="about__section"[^>]*aria-labelledby="about-shifts"/, lang);
      // The code is still one tap away on the Progress page.
      const progress = b.read(`${lang}/progress/index.html`);
      assert.match(progress, new RegExp(`<a href="${data.code_url}"[^>]*>${tr.t("site.footer_code_link")}</a>`), `${lang}: Progress links the code`);
    }
  } finally {
    b.done();
  }
});

test("About page says Spanish titles are translated by Anthropic's Claude, and links 'write to us' to the site's address (owner Q139); Back link at the top", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const html = b.read(`${lang}/about/index.html`);
      const p = html.match(/<p class="about__translation"[^>]*data-about-translation[^>]*>([\s\S]*?)<\/p>/)![1];
      const expected = tr.t("about_page.everyone.translation", { write_to_us: tr.t("about_page.everyone.write_to_us") });
      assert.equal(decode(p.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim(), expected, lang);
      assert.match(text(p), /Anthropic/);
      assert.match(text(p), /Claude/);
      // The link uses the contact address already on the page, from the settings.
      assert.match(p, new RegExp(`<a href="mailto:${settings.site.contact_email}"[^>]*>${tr.t("about_page.everyone.write_to_us")}</a>`));
      // "Back to all shifts" at the top, to this language's home page (owner, 2026-11-10).
      const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
      assert.match(main.slice(0, main.indexOf("<h1")), new RegExp(`<a class="tap-link"[^>]*href="/${lang}/"[^>]*>${tr.t("listing.back")}</a>`));
      // In the section about who the site is for, after the languages line.
      const section = html.slice(html.indexOf('aria-labelledby="about-everyone"'));
      assert.ok(section.indexOf(tr.t("about_page.everyone.languages")) < section.indexOf("data-about-translation"));
      assert.ok(section.indexOf("data-about-translation") < section.indexOf("</section>"));
    }
  } finally {
    b.done();
  }
});

test("About page 'to date' line from the running totals file (PV_STATS): numbers only, never the file's note", () => {
  const dir = mkdtempSync(join(tmpdir(), "pv-stats-"));
  const stats = join(dir, "listings-ledger.json");
  const note = "Tracking began 2026-11-09, a private note that must never reach the page.";
  writeFileSync(stats, JSON.stringify({ version: 4, tracking_began: "2026-11-09", note, totals: { shifts: 459, cards: 59, organizations: 86, neighborhoods: 35 } }));
  const b = build({ PV_STATS: stats });
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const main = text(b.read(`${lang}/about/index.html`));
      const expected = tr.t("about_page.shifts.numbers_to_date", {
        opportunities: tr.plural("about_page.shifts.listings", 518), // 459 shifts + 59 cards
        organizations: tr.plural("about_page.shifts.organizations", 86),
        neighborhoods: tr.plural("about_page.shifts.neighborhoods", 35),
      });
      assert.ok(main.includes(expected), `${lang}: ${expected}`);
      if (lang === "en") assert.ok(main.includes("To date, the calendar has listed 518 volunteer opportunities from 86 organizations in 35 neighborhoods."));
      for (const page of ["about/index.html", "index.html"]) assert.ok(!b.read(`${lang}/${page}`).includes("Tracking began"), "the note never shows");
    }
  } finally {
    b.done();
  }
  // A named file that is missing, or a total that is not a whole number, stops the build.
  writeFileSync(stats, JSON.stringify({ version: 4, totals: { shifts: 1, cards: "many", organizations: 1, neighborhoods: 1 } }));
  assert.throws(() => build({ PV_STATS: stats }), (err: { stderr?: Buffer }) => /totals\.cards/.test(String(err.stderr ?? err)));
  assert.throws(() => build({ PV_STATS: join(dir, "missing.json") }));
  rmSync(dir, { recursive: true, force: true });
});

test("About page words: plain, no typed-in numbers, no 'just' or 'simply', prints section by section", () => {
  const walk = (o: unknown): string[] =>
    typeof o === "string" ? [o] : Object.values(o as Record<string, unknown>).flatMap(walk);
  for (const lang of ["en", "es"]) {
    const about = JSON.parse(readFileSync(join(site, `src/i18n/${lang}.json`), "utf8")).about_page;
    for (const w of walk(about)) {
      const rule = w === about.account.sensitive ? w.replaceAll("30", "") : w;
      assert.doesNotMatch(rule, /\d/, `${lang}: no numbers typed into the words: ${w}`);
      const label = lang === "en" && w === about.ways.show_up ? w.replace(/^Just show up:/, "") : w;
      if (lang === "en") assert.doesNotMatch(label, /\b(just|simply|obviously)\b/i, w);
    }
  }
  const page = readFileSync(join(site, "src/pages/[lang]/about/index.astro"), "utf8");
  const print = page.slice(page.indexOf("@media print"));
  assert.match(print, /\.about__section\s*\{[^}]*break-inside: avoid/);
  assert.match(print, /body > \*:not\(main\)/);
});

test("the link to the page you are on is marked aria-current=page in the header", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      const current = (page: string) =>
        [...b.read(page).matchAll(/<a[^>]*aria-current="page"[^>]*href="([^"]+)"|<a[^>]*href="([^"]+)"[^>]*aria-current="page"/g)]
          .map((m) => m[1] ?? m[2])
          .filter((href) => !href.startsWith("/" + (lang === "en" ? "es" : "en") + "/")); // language switch marks its own
      assert.deepEqual(current(`${lang}/about/index.html`), [`/${lang}/about/`]);
      assert.deepEqual(current(`${lang}/teams/index.html`), [], "no header link to Teams any more");
      assert.deepEqual(current(`${lang}/medicaid-hours/index.html`), [`/${lang}/medicaid-hours/`]);
      assert.deepEqual(current(`${lang}/index.html`), [`/${lang}/`]);
      assert.deepEqual(current(`${lang}/flexible/index.html`), [], "no header link to Flexible any more");
      assert.deepEqual(current(`${lang}/listing/${sample.events[0].id}/index.html`), []);
    }
  } finally {
    b.done();
  }
});

test("the 'rewards are coming' line is gone from every page (owner, 2026-11-08)", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      for (const page of [`${lang}/index.html`, `${lang}/about/index.html`, `${lang}/flexible/index.html`, `${lang}/listing/${sample.events[0].id}/index.html`]) {
        const html = b.read(page);
        assert.doesNotMatch(html, /rewards-coming|rewards_coming/, page);
        assert.ok(!html.includes(lang === "en" ? "Rewards for volunteering are coming" : "Las recompensas por hacer voluntariado llegan pronto"), page);
      }
    }
  } finally {
    b.done();
  }
});

test("Filters button sits beside the page heading, not in the site header (owner, 2026-11-08)", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      for (const page of [`${lang}/index.html`, `${lang}/flexible/index.html`, `${lang}/teams/index.html`]) {
        const html = b.read(page);
        const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
        assert.doesNotMatch(header, /filters-toggle/, `${page}: not in the header`);
        const box = html.slice(html.indexOf('<div class="results-heading"'), html.indexOf("</button>", html.indexOf('<div class="results-heading"')));
        assert.match(box, /<h1 id="results-heading"/, `${page}: a real h1`);
        assert.ok(box.indexOf("<h1") < box.indexOf('id="filters-toggle"'), `${page}: heading first, then the button`);
        // Same name as before: "Filters" (plus the spoken count when filters are on).
        assert.match(box, new RegExp(`id="filters-toggle"[\\s\\S]*${i18n.translator(lang).t("filters.open")}`));
      }
    }
  } finally {
    b.done();
  }
});

test("Kind note is a polite live region that is always on the page; Apply follows the kind (accessibility gate)", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const home = b.read(`${lang}/index.html`);
      const note = home.match(/<p id="kind-note"[^>]*>([^<]*)<\/p>/);
      assert.ok(note, `${lang}: the note is on the page`);
      assert.match(note[0], /role="status"/);
      assert.doesNotMatch(note[0], /\shidden[\s>=]/, "never hidden");
      assert.equal(note[1].trim(), "", "empty until a kind needs a note");
      assert.match(home, /id="filter-kind"[^>]*aria-describedby="kind-note"/);
      const apply = home.match(/<button[^>]*data-filters-apply[^>]*>/)![0];
      for (const [attr, key] of [["data-label-dated", "filters.apply"], ["data-label-flexible", "flexible.apply"], ["data-label-teams", "teams.apply"]]) {
        assert.ok(decode(apply).includes(`${attr}="${tr.t(key)}"`), `${lang}: ${attr}`);
      }
    }
    // The script never hides the note; it only changes its words.
    const script = readFileSync(join(site, "src/scripts/filters.ts"), "utf8");
    assert.doesNotMatch(script, /kindNote\.hidden/);
  } finally {
    b.done();
  }
});

// ---- Share panel (decision 0027) ----

test("share: an icon on every card and the listing page, one panel per page, nothing from outside", () => {
  const b = build({});
  try {
    const sensitive = sample.events.find((e) => e.sensitive === true || e.type === "protest_action")!;
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      const pages = [`${lang}/index.html`, `${lang}/flexible/index.html`, `${lang}/teams/index.html`, `${lang}/listing/${sensitive.id}/index.html`];
      for (const page of pages) {
        const html = b.read(page);
        const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
        // Every card has a share icon; the listing page has its Share button.
        const cards = [...main.matchAll(/<article class="card/g)].length;
        const shares = [...main.matchAll(/<button[^>]*data-share-url="([^"]+)"[^>]*>/g)];
        assert.ok(shares.length >= Math.max(cards, 1), `${page}: ${shares.length} share buttons for ${cards} cards`);
        for (const m of shares) {
          for (const attr of ["data-share-title", "data-share-when", "data-share-host", "aria-haspopup=\"dialog\""]) assert.ok(m[0].includes(attr), `${page}: ${attr}`);
        }
        // One panel, labelled, with the eight choices and a status line.
        const dialog = html.slice(html.indexOf('<dialog id="share-panel"'), html.indexOf("</dialog>") + 9);
        assert.match(dialog, /aria-labelledby="share-heading"/);
        assert.ok(dialog.includes(tr.t("share.heading")));
        const targets = [...dialog.matchAll(/data-share-target="([^"]+)"/g)].map((x) => x[1]);
        assert.deepEqual(targets, ["sms", "whatsapp", "facebook", "x", "bluesky", "email"]);
        assert.match(dialog, /data-share-copy/);
        assert.match(dialog, /data-share-picture[^>]*aria-describedby="share-picture-hint"/);
        assert.match(dialog, /role="status"/);
        for (const key of ["sms", "whatsapp", "facebook", "x", "bluesky", "email", "copy", "instagram", "close"]) assert.ok(decode(dialog).includes(tr.t(`share.${key}`)), key);
        // Web links open in a new tab, say so, and pass nothing back.
        for (const a of dialog.matchAll(/<a[^>]*data-share-target="(whatsapp|facebook|x|bluesky)"[^>]*>[\s\S]*?<\/a>/g)) {
          assert.match(a[0], /target="_blank"/);
          assert.match(a[0], /rel="noopener noreferrer"/);
          assert.ok(decode(a[0]).includes(tr.t("share.new_tab")));
        }
        // No outside script, image or font: only our own files.
        assert.doesNotMatch(html, /<script[^>]*src="https?:/);
        assert.doesNotMatch(html, /<img[^>]*src="https?:/);
        assert.doesNotMatch(html, /<link[^>]*href="https?:\/\/(?!volunteer)[^"]*"[^>]*rel="(stylesheet|preload)"/);
      }
      // A flexible card shares the organization's page, which is where it links.
      const flex = b.read(`${lang}/flexible/index.html`);
      for (const o of oppSample.opportunities) {
        const li = flex.slice(flex.indexOf(`<li data-id="${o.id}"`), flex.indexOf("</li>", flex.indexOf(`<li data-id="${o.id}"`)));
        assert.ok(li.includes(`data-share-url="${o.signup_url}"`), `${lang}: ${o.id} shares its own link`);
        assert.ok(li.includes(`data-share-when="${tr.t("flexible.tag")}"`), "Flexible instead of a date");
      }
      // A sensitive listing gets the same panel and the same share button (owner).
      const page = b.read(`${lang}/listing/${sensitive.id}/index.html`);
      assert.match(page, new RegExp(`data-share-url="/${lang}/listing/${sensitive.id}/"`));
    }
  } finally {
    b.done();
  }
});

test("share scripts send nothing anywhere and store nothing", () => {
  for (const file of ["src/scripts/share-panel.ts", "src/scripts/share-picture.ts", "src/lib/share.ts"]) {
    const code = readFileSync(join(site, file), "utf8").replace(/\/\/.*$/gm, "");
    for (const banned of ["fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "localStorage", "sessionStorage", "indexedDB", "document.cookie", "new Image(", "@font-face", "import("]) {
      assert.ok(!code.includes(banned), `${file}: no ${banned}`);
    }
  }
});

test("the saved share picture has a neutral file name, never the title (owner, Q75)", () => {
  const script = readFileSync(join(site, "src/scripts/share-panel.ts"), "utf8");
  const nameLine = script.split("\n").find((l) => l.includes("const name ="))!;
  assert.ok(nameLine, "the file name is set in one place");
  assert.doesNotMatch(nameLine, /shareTitle|title/i);
  assert.match(script, /link\.download = name;/);
  assert.match(script, /new File\(\[blob\], name,/);
  const b = build({});
  try {
    for (const [lang, expected] of [["en", "volunteer-opportunity.png"], ["es", "oportunidad-de-voluntariado.png"]]) {
      const html = b.read(`${lang}/index.html`);
      const words = JSON.parse(decode(html.match(/<dialog id="share-panel"[^>]*data-words="([^"]*)"/)![1]));
      assert.equal(words.fileName, expected);
      // No listing's title, written as a file name would write it, is in the name.
      const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      for (const e of sample.events) assert.ok(!words.fileName.includes(slug(e.title)), e.title);
    }
  } finally {
    b.done();
  }
});

// ---- Search (owner, 2026-11-08) ----

test("count, then List | Map, then the search box in the page, on home, Flexible and Teams; every card has its search words in the page's language", () => {
  const b = build({});
  try {
    for (const lang of ["en", "es"]) {
      const tr = i18n.translator(lang);
      for (const [page, label] of [
        [`${lang}/index.html`, "search.label_dated"],
        [`${lang}/flexible/index.html`, "search.label_flexible"],
        [`${lang}/teams/index.html`, "search.label_teams"],
      ]) {
        const html = b.read(page);
        const bar = html.slice(html.indexOf('<div class="results__bar"'), html.indexOf('id="results-none"'));
        // Page order: the count, then the List | Map switch, then the search box (owner, 2026-11-10). On screen the
        // count is the search box's placeholder and the switch sits at the end of its row (owner, 2026-11-30, trial).
        const line = bar.slice(0, bar.indexOf("</div>", bar.indexOf("data-map-switch")) + 6);
        assert.ok(line.indexOf('id="results-count"') < line.indexOf("data-map-switch"), `${page}: count, then the switch`);
        assert.ok(!line.includes('id="results-search"'), `${page}: search not on the count line`);
        assert.ok(bar.indexOf("data-map-switch") < bar.indexOf('id="results-search"'), `${page}: switch, then search`);
        assert.ok(bar.indexOf('id="results-search"') < bar.indexOf("data-map-root"), `${page}: search above the map`);
        const input = bar.match(/<input[^>]*id="results-search"[^>]*>/)![0];
        assert.match(input, /type="search"/);
        assert.match(input, /autocomplete="off"/);
        assert.doesNotMatch(input, /\sname=/, "no name: nothing to submit");
        assert.match(bar, new RegExp(`<label[^>]*for="results-search"[^>]*>${tr.t(label)}</label>`));
        assert.match(bar, /<div class="search"[^>]*data-search[^>]*hidden/, "hidden until the script runs");
        assert.ok(decode(bar).includes(tr.t("search.clear")), "the clear button has a name");
        assert.doesNotMatch(html, /<form/);
      }
      // Each card's search words: title, organization, neighborhood, cause, how to join, in this language.
      const home = b.read(`${lang}/index.html`);
      const e = sample.events[0];
      const li = home.match(new RegExp(`<li data-id="${e.id}"[^>]*>`))![0];
      const words = decode(li.match(/data-search="([^"]*)"/)![1]);
      const norm = (x: string) => x.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
      for (const part of [e.title, e.org_name, e.neighborhood_or_town!, tr.causeName(e.cause), tr.t(`filters.join.${e.join_method}`)]) {
        assert.ok(words.includes(norm(part)), `${lang}: ${part}`);
      }
      assert.ok(decode(home).includes(`data-search-none="${tr.t("search.none")}"`));
    }
  } finally {
    b.done();
  }
});

test("search script sends nothing, stores nothing, never changes the address", () => {
  for (const file of ["src/scripts/search.ts", "src/lib/search.ts"]) {
    const code = readFileSync(join(site, file), "utf8").replace(/\/\/.*$/gm, "");
    for (const banned of ["fetch(", "XMLHttpRequest", "sendBeacon", "localStorage", "sessionStorage", "indexedDB", "cookie", "pushState", "replaceState", "location"]) {
      assert.ok(!code.includes(banned), `${file}: no ${banned}`);
    }
  }
  // The filter scripts store only the filters, never the search words.
  for (const file of ["src/scripts/filters.ts", "src/scripts/flexible-filters.ts"]) {
    const code = readFileSync(join(site, file), "utf8");
    for (const call of code.matchAll(/writeFilters\(([^)]*)\)/g)) assert.doesNotMatch(call[1], /search|query/, `${file}: ${call[0]}`);
  }
});

// ---- The front door (decision 0088) ----

test("front door (decision 0088): a real page for readers that run no scripts; visitors with scripts are still sent on", () => {
  // The soonest plain shift is flagged sensitive (PROJECT.md 8.1), so "never named on the front door" is
  // tested on the listing that would otherwise come first.
  const byStart = (a: { start: string }, c: { start: string }) => Date.parse(a.start) - Date.parse(c.start);
  const plainOnes = sample.events.filter((e) => e.sensitive !== true && e.type !== "protest_action").sort(byStart);
  const flagged = plainOnes[0];
  const expected = plainOnes.slice(1, 4);
  assert.ok(expected.length >= 1, "the sample has plain listings left to show");
  const b = build({ PV_TEST_BUILD: "1", PV_FINDABLE: "1", PV_SITE_URL: URL_ }, (file) => {
    file.events.find((e) => e.id === flagged.id)!.sensitive = true;
  });
  try {
    const en = i18n.translator("en");
    const es = i18n.translator("es");
    const root = b.read("index.html");
    const head = root.slice(0, root.indexOf("</head>"));

    // People whose browser runs scripts go straight to their language, as before; the saved choice is read
    // in the browser only. Search engines are still pointed to the default language's home page (decision 0081).
    assert.match(head, /location\.replace\(/);
    assert.ok(head.includes("cvh.language"), "the saved language choice is still read");
    assert.ok(head.includes(`<link rel="canonical" href="${URL_}/en/"`));
    assert.doesNotMatch(root, /noindex/);

    // The site's own frame: skip link first, the strip, the header with its language switch, the footer.
    assert.match(root, /<html[^>]*lang="en"/);
    assert.ok(root.indexOf('class="skip-link') !== -1 && root.indexOf('class="skip-link') < root.indexOf('class="test-banner'));
    assert.ok(root.includes('class="site-header"') && root.includes("<footer"));

    const main = root.slice(root.indexOf("<main"), root.indexOf("</main>"));
    const words = text(main);
    assert.doesNotMatch(words, /front_door\.|[{}]/, "no missing string and no empty placeholder");
    assert.equal(main.match(/<h1\b/g)?.length, 1, "one main heading");
    assert.equal(text(main.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)![1]), en.setting(settings.site.name));
    for (const key of ["site.tagline", "site.description", "front_door.ways_heading", "front_door.next_heading", "site.footer_sources"]) {
      assert.ok(words.includes(en.t(key)), key);
    }

    /** Links inside the page's main part that go to one address. */
    const links = (href: string) =>
      [...main.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].filter((m) => m[1].includes(`href="${href}"`)).map((m) => ({ attrs: m[1], words: text(m[2]) }));

    // One button per language, each in its own language; a click remembers the choice like the language switch.
    assert.ok(links("/en/").some((a) => a.words === en.t("filters.heading") && a.attrs.includes('data-store-lang="en"')), "English button");
    const spanishButton = es.t("front_door.other_language_button", { action: es.t("filters.heading"), language: i18n.languageName("es") });
    assert.equal(spanishButton, "Buscar un turno (Español)");
    assert.ok(
      links("/es/").some((a) => a.words === spanishButton && a.attrs.includes('lang="es"') && a.attrs.includes('data-store-lang="es"')),
      "Spanish button, marked as Spanish",
    );

    // Each way of finding a shift: a link with the site's own name for it, and a plain line under it.
    for (const [href, label, note] of [
      ["/en/", "home.dated_link", "front_door.ways.dated"],
      ["/en/#map", "map.view_map", "front_door.ways.map"],
      ["/en/flexible/", "home.flexible_link", "front_door.ways.flexible"],
      ["/en/teams/", "home.teams_link", "front_door.ways.teams"],
    ]) {
      assert.ok(links(href).some((a) => a.words === en.t(label)), `${href}: ${label}`);
      assert.ok(words.includes(en.t(note)), note);
    }
    // The MLK Day of Service page, only on the days the header links to it.
    const mlkWin = mlkDays();
    const builtOn = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const mlkOpen = builtOn >= mlkWin.promote_from && builtOn <= mlkWin.promote_until;
    assert.equal(links("/en/mlk-day/").some((a) => a.words === en.t("mlk.nav")), mlkOpen, "the MLK link shows only in its window");
    assert.equal(words.includes(en.t("front_door.ways.mlk", weekendWords("en", mlkWin))), mlkOpen);

    // The count is the home page's own count.
    const home = b.read("en/index.html");
    const count = Number(text(home.match(/<p[^>]*id="results-count"[^>]*>([\s\S]*?)<\/p>/)![1]).match(/\d+/)![0]);
    assert.ok(count >= expected.length);
    assert.ok(words.includes(en.plural("front_door.count", count)), "the count line");
    assert.ok(links("/en/").some((a) => a.words === en.plural("front_door.see_all", count)), "the link to every shift");

    // The next shifts, soonest first, each with its organization, its day and time and its place.
    const next = [...main.matchAll(/<a\b[^>]*href="\/en\/listing\/([^"/]+)\/"[^>]*>/g)].map((m) => m[1]);
    assert.deepEqual(next, expected.map((e) => e.id));
    assert.equal(main.match(/<time\b/g)?.length, expected.length);
    for (const e of expected) {
      const link = links(`/en/listing/${e.id}/`)[0];
      assert.equal(link.words, e.title);
      // A title in the organization's own language is marked with that language.
      assert.ok(link.attrs.includes(`lang="${e.listing_language}"`), `${e.id}: title language`);
      assert.ok(words.includes(e.org_name), `${e.id}: organization`);
      assert.ok(main.includes(`<time datetime="${shift(e.start)}"`), `${e.id}: start time`);
    }
    // A sensitive listing is on the home page's list but is never named here.
    for (const hiddenOne of [flagged, sensitive!]) {
      assert.ok(home.includes(`/en/listing/${hiddenOne.id}/`), `${hiddenOne.id} is on the home page`);
      assert.ok(!main.includes(hiddenOne.id), `${hiddenOne.id} is not on the front door`);
    }

    // The other language's own section, in that language.
    const other = main.match(/<section\b([^>]*class="front-door__other[^"]*"[^>]*)>([\s\S]*?)<\/section>/);
    assert.ok(other, "a section for Spanish");
    assert.ok(other[1].includes('lang="es"'));
    for (const key of ["front_door.in_language", "site.tagline", "site.description"]) assert.ok(text(other[2]).includes(es.t(key)), key);
    assert.ok(/<a\b[^>]*href="\/es\/"/.test(other[2]) && text(other[2]).includes(es.t("filters.heading")));
  } finally {
    b.done();
  }
});
