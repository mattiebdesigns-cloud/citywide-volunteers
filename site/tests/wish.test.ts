// "What shifts do you wish existed?" on the calendar's "No shifts match"
// message (decision 0066 item 6 and its amendments; PROJECT.md 4.1, 13).
// The request must match the account database's wish function (private repo):
// its fields, its limits and its replies.
// Run from site/: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { astroBuild, buildFolder, removeFolder } from "./build-helper.ts";
import { IDEA_MAX, WISH_DAYS, WISH_LISTS, WISH_MENUS, ideaLength, menuChoices, wishBody, wishMonth, wishProblem, wishReply, wishRequest } from "../src/lib/wish.ts";
import { botCheckSiteKey, wishExample, wishSetup } from "../src/lib/wish-setup.ts";
import type { SiteSettings } from "../src/lib/types.ts";

const site = fileURLToPath(new URL("..", import.meta.url));
const settings: SiteSettings = JSON.parse(readFileSync(join(site, "settings.example.json"), "utf8"));
const en = JSON.parse(readFileSync(join(site, "src/i18n/en.json"), "utf8"));

// A made-up public key in the anon shape (a JWT whose role is "anon"); never a real one.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const ANON = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role: "anon", iss: "test" })}.c2lnbmF0dXJl`;
// Port 9 on this computer: nothing answers, so the build's tips read fails at once and shows none.
const API = "http://127.0.0.1:9";
const SITE_KEY = "1x00000000000000000000AA"; // Cloudflare's published always-pass test site key
const ON = { url: "https://my.example.org", public_api_url: API, public_api_key: ANON, bot_check_site_key: SITE_KEY };
const withAccounts = (accounts: Record<string, string>): SiteSettings => ({ ...structuredClone(settings), accounts });

// The server's field list, copied from the account database's wish function: the body must use exactly these.
const SERVER_FIELDS = ["captchaToken", "days", "times", "sections", "causes", "types", "activities", "idea", "language"];
const none = () => Object.fromEntries(WISH_LISTS.map((n) => [n, [] as string[]])) as Record<(typeof WISH_LISTS)[number], string[]>;

test("form setup: only when accounts.url, public_api_url, public_api_key and bot_check_site_key are all set", () => {
  assert.ok(wishSetup(withAccounts(ON)));
  for (const empty of Object.keys(ON)) {
    assert.equal(wishSetup(withAccounts({ ...ON, [empty]: "" })), null, `${empty} empty: no form`);
    assert.equal(wishSetup(withAccounts({ ...ON, [empty]: "  " })), null, `${empty} blank: no form`);
  }
  assert.equal(wishSetup(settings), null, "the public example settings: no form");
  // A malformed site key stops the build; so does a service key (publicApi()).
  assert.throws(() => botCheckSiteKey({ accounts: { bot_check_site_key: "<script>" } }), /bot_check_site_key/);
  const service = `${b64({ alg: "HS256" })}.${b64({ role: "service_role" })}.c2ln`;
  assert.throws(() => wishSetup(withAccounts({ ...ON, public_api_key: service })), /public_api_key/);
});

test("form setup: the endpoint, and choices from the settings (sections of live areas only; every cause; flexible, dated, team; no activities)", () => {
  const s = withAccounts(ON);
  s.sections = [...(s.sections ?? []), { id: "main-line", area: "pa-suburbs", name: { en: "Main Line", es: "Main Line" } }];
  const w = wishSetup(s)!;
  assert.equal(w.endpoint, `${API}/functions/v1/account-wish`);
  assert.equal(w.apiKey, ANON);
  assert.equal(w.siteKey, SITE_KEY);
  assert.deepEqual(w.days, ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);
  assert.deepEqual(w.times, Object.keys(settings.time_of_day));
  const live = new Set(settings.areas.filter((a) => a.live).map((a) => a.id));
  assert.deepEqual(
    w.sections.map((x) => x.id),
    settings.sections!.filter((x) => live.has(x.area)).map((x) => x.id),
  );
  assert.ok(!w.sections.some((x) => x.id === "main-line"), "a section of an area that is not live is left out");
  assert.deepEqual(w.causes, settings.causes);
  assert.ok(w.causes.includes("civic-action"), "civic action stays in (owner answer 10)");
  assert.deepEqual(w.types, ["flexible", "dated", "team"], "the owner's menu order");
  assert.ok(!("activities" in w), "activities are not a menu (owner's layout, 2026-11-18)");
  // Never host types or faith traditions (decision 0066 item 6; owner answer D).
  const all = [...w.days, ...w.times, ...w.sections.map((x) => x.id), ...w.causes, ...w.types];
  for (const id of [...(settings.host_types ?? []), ...(settings.faith_traditions ?? [])]) assert.ok(!all.includes(id), id);
});

test("request body: exactly the server's fields; each choice once; the idea trimmed; the page's language", () => {
  const choices = { ...none(), days: ["saturday", "saturday"], times: ["evening"], sections: ["north"], causes: ["civic-action"], types: ["team"], activities: ["kitchen"] };
  const body = wishBody(choices, "  More evening food shifts  ", "es", "tok");
  assert.deepEqual(Object.keys(body).sort(), [...SERVER_FIELDS].sort());
  assert.deepEqual(body, {
    captchaToken: "tok",
    days: ["saturday"],
    times: ["evening"],
    sections: ["north"],
    causes: ["civic-action"],
    types: ["team"],
    activities: ["kitchen"],
    idea: "More evening food shifts",
    language: "es",
  });
  // The request: POST JSON to the endpoint, the public key as apikey and Bearer, no cookies, no referrer.
  const { url, init } = wishRequest(`${API}/functions/v1/account-wish`, ANON, body);
  assert.equal(url, `${API}/functions/v1/account-wish`);
  assert.equal(init.method, "POST");
  assert.deepEqual(init.headers, { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" });
  assert.equal(init.credentials, "omit");
  assert.equal(init.referrerPolicy, "no-referrer");
  assert.deepEqual(JSON.parse(String(init.body)), body);
  // Under the server's 8,000-byte limit with every menu chosen and a full idea.
  const w = wishSetup(withAccounts(ON))!;
  const full = wishBody(
    menuChoices({ type: w.types[0], day: w.days[0], time: w.times[0], cause: w.causes[0], location: w.sections[0].id }),
    "é".repeat(IDEA_MAX),
    "es",
    "x".repeat(2048),
  );
  assert.ok(new TextEncoder().encode(JSON.stringify(full)).length < 8000);
});

test("menus: one choice each, sent as a one-item list in the server's fields; activities always empty", () => {
  assert.deepEqual(WISH_MENUS.map((m) => m.menu), ["type", "day", "time", "cause", "location"], "the owner's order");
  assert.deepEqual(menuChoices({}), none(), "nothing chosen: every list empty");
  assert.deepEqual(menuChoices({ type: "", day: "  " }), none(), "No preference sends nothing");
  // Time and location both chosen: both go, so the server still counts the pair.
  assert.deepEqual(menuChoices({ type: "team", day: "saturday", time: "evening", cause: "food", location: "north" }), {
    ...none(),
    types: ["team"],
    days: ["saturday"],
    times: ["evening"],
    causes: ["food"],
    sections: ["north"],
  });
  const body = wishBody(menuChoices({ time: "morning" }), "", "en", "tok");
  assert.deepEqual(body.times, ["morning"]);
  assert.deepEqual(body.activities, []);
  assert.equal(wishProblem(menuChoices({ cause: "food" }), ""), null, "a menu alone can be sent");
  assert.equal(wishProblem(menuChoices({}), "an idea"), null, "an idea alone can be sent");
  assert.equal(wishProblem(menuChoices({}), ""), "empty");
  assert.equal(en.wish.reply.empty, "Describe a shift, or choose from at least one menu.");
});

test("the idea box's example: the city's own, per language, or empty (the page then shows the plain default)", () => {
  assert.equal(wishExample(settings, "en"), "", "the public example settings name no city");
  const s = { wish_list: { idea_example: { en: "  weekend morning park cleanup in NE ", es: "" } } };
  assert.equal(wishExample(s, "en"), "weekend morning park cleanup in NE");
  assert.equal(wishExample(s, "es"), "", "never another language's example");
  assert.equal(wishExample({ wish_list: { idea_example: { en: null } } }, "en"), "");
  assert.equal(wishExample({}, "en"), "");
  assert.equal(en.wish.example_default, "weekend morning park cleanup");
});

test("before sending: nothing chosen and no idea is 'empty'; the idea counts characters, as the server does, up to 300", () => {
  assert.equal(IDEA_MAX, 300);
  assert.equal(wishProblem(none(), ""), "empty");
  assert.equal(wishProblem(none(), "   "), "empty");
  assert.equal(wishProblem({ ...none(), causes: ["food"] }, ""), null);
  assert.equal(wishProblem(none(), "an idea"), null);
  // 300 emoji are 600 UTF-16 units but 300 characters: allowed. 301 are not.
  assert.equal(ideaLength("🌳".repeat(300)), 300);
  assert.equal(wishProblem(none(), "🌳".repeat(300)), null);
  assert.equal(wishProblem(none(), "🌳".repeat(301)), "idea_long");
  assert.equal(wishProblem(none(), ` ${"a".repeat(300)} `), null, "spaces around the idea do not count");
});

test("replies: 202 received; 403 bot_check; 400 idea_long or empty; anything else failed", () => {
  assert.equal(wishReply(202, { status: "received" }), "received");
  assert.equal(wishReply(403, { error: "bot_check" }), "bot_check");
  assert.equal(wishReply(400, { error: "idea_long" }), "idea_long");
  assert.equal(wishReply(400, { error: "empty" }), "empty");
  assert.equal(wishReply(400, { error: "refused" }), "failed");
  assert.equal(wishReply(403, { error: "origin" }), "failed");
  assert.equal(wishReply(500, null), "failed");
  assert.equal(wishReply(200, { status: "received" }), "failed");
  // Every reply has its words in the translation file.
  for (const key of ["received", "bot_check", "idea_long", "empty", "failed"]) assert.ok(en.wish.reply[key], key);
});

test("the browser keeps only the month answered", () => {
  assert.equal(wishMonth(new Date(2026, 10, 18, 23, 59)), "2026-11");
  assert.equal(wishMonth(new Date(2027, 0, 1)), "2027-01");
});

// ---- Built pages: the form, on and off ----

function htmlFiles(out: string): string[] {
  const found: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".html")) found.push(p);
    }
  };
  walk(out);
  return found;
}

test("built pages: the form under 'No shifts match' on the home, Flexible, Teams and MLK Day pages, always open, in the owner's order; Turnstile only on focus; off with one setting empty", () => {
  const dir = buildFolder();
  try {
    const path = join(dir, "settings.json");
    const on = withAccounts(ON);
    on.wish_list = { idea_example: { en: "weekend morning park cleanup in NE", es: "" } };
    writeFileSync(path, JSON.stringify(on));
    const out = astroBuild(dir, { PV_SETTINGS: path });
    const w = wishSetup(on)!;
    const plain = (html: string) => html.replaceAll("&#39;", "'");
    let checked = 0;
    for (const lang of ["en", "es"]) {
      for (const page of ["index.html", "flexible/index.html", "teams/index.html", "mlk-day/index.html"]) {
        const html = readFileSync(join(out, lang, page), "utf8");
        // The MLK Day page has "No shifts match" only when it has shifts to filter (the sample has none).
        if (page.startsWith("mlk-day") && !html.includes('id="results-none"')) {
          assert.ok(!html.includes("data-wish"), `${lang} ${page}: no message, no form`);
          continue;
        }
        checked += 1;
        const none = html.slice(html.indexOf('id="results-none"'));
        const box = none.slice(0, none.indexOf("</section>"));
        assert.match(box, /<section class="wish[^"]*"[^>]*aria-labelledby="wish-heading"[^>]*data-wish/, `${lang} ${page}: the form is inside "No shifts match"`);
        assert.ok(box.includes(`data-endpoint="${API}/functions/v1/account-wish"`), `${lang} ${page}: endpoint`);
        assert.ok(box.includes(`data-sitekey="${SITE_KEY}"`) && box.includes(`data-lang="${lang}"`), `${lang} ${page}: site key, language`);
        assert.doesNotMatch(box, /<details|<summary/, `${lang} ${page}: no closed box; the form always shows`);
        assert.match(box, /<h2 id="wish-heading"[^>]*>/);
        // The owner's order: idea (label, example, hint, its message line), menus line, five menus, privacy, safety, bot check, message line, Send.
        const order = [
          'id="wish-heading"', '<label for="wish-idea"', 'id="wish-idea-example"', 'id="wish-idea-hint"', '<textarea id="wish-idea"',
          'id="wish-idea-error"', ...WISH_MENUS.map((m) => `<select id="wish-${m.menu}"`), 'data-wish-bot', 'id="wish-problem"', "data-wish-send",
        ];
        const at = order.map((needle) => box.indexOf(needle));
        at.forEach((i, n) => assert.ok(i >= 0, `${lang} ${page}: ${order[n]}`));
        assert.deepEqual([...at].sort((a, b) => a - b), at, `${lang} ${page}: in the owner's order`);
        assert.match(box, /<textarea id="wish-idea" name="idea"[^>]*aria-describedby="wish-idea-example wish-idea-hint wish-idea-error"/);
        // "Too long" has its own line right under the idea box, hidden until needed.
        assert.match(box, /<\/textarea>\s*<p id="wish-idea-error" class="field__error"[^>]*hidden/, `${lang} ${page}: idea error line under the box`);
        assert.doesNotMatch(box, /data-reply-idea_long/, `${lang} ${page}: "too long" is not a status-line reply`);
        // Send is tied to the form's message line, which is read out.
        assert.match(box, /<p id="wish-problem"[^>]*role="alert"/);
        assert.match(box, /<button[^>]*type="submit"[^>]*aria-describedby="wish-problem"|<button[^>]*aria-describedby="wish-problem"[^>]*type="submit"/);
        assert.match(box, /role="status"/);
        // Five menus, each with its own label, "No preference" first, values exactly from the settings; no activities, no checkboxes.
        const values = (menu: string) => {
          const sel = box.slice(box.indexOf(`<select id="wish-${menu}"`), box.indexOf("</select>", box.indexOf(`<select id="wish-${menu}"`)));
          return [...sel.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
        };
        for (const m of WISH_MENUS) assert.match(box, new RegExp(`<label for="wish-${m.menu}"[ >]`), `${lang} ${page}: ${m.menu} label`);
        assert.deepEqual(values("type"), ["", "flexible", "dated", "team"]);
        assert.deepEqual(values("day"), ["", ...WISH_DAYS]);
        assert.deepEqual(values("time"), ["", ...w.times]);
        assert.deepEqual(values("cause"), ["", ...w.causes]);
        assert.deepEqual(values("location"), ["", ...w.sections.map((x) => x.id)]);
        assert.equal((box.match(/<select/g) ?? []).length, 5);
        assert.doesNotMatch(box, /type="checkbox"|name="activities"/, `${lang} ${page}: no tick boxes, no activities`);
        if (lang === "en") {
          for (const key of ["heading", "idea_label", "menus_intro", "no_choice", "type_label", "day_label", "time_label", "cause_label", "location_label", "kept", "safety", "bot_check_note"]) {
            assert.ok(plain(box).includes(en.wish[key]), `en: wish.${key}`);
          }
          // The city's example, from the settings.
          assert.ok(box.includes("For example: weekend morning park cleanup in NE"), "the city's example");
        } else {
          // Spanish left empty: the plain default, never the English example.
          assert.doesNotMatch(box, /in NE/, `${lang}: never another language's example`);
        }
        // No outside script in the page itself: Turnstile is added only on focus.
        assert.doesNotMatch(html, /<script[^>]*src="https:\/\/challenges\.cloudflare\.com/, `${lang} ${page}: no Turnstile tag`);
      }
    }

    assert.ok(checked >= 6, `pages with the form checked: ${checked}`);
    // Only pages with a "No shifts match" message carry the form, and each at most once.
    for (const p of htmlFiles(out)) {
      const html = readFileSync(p, "utf8");
      const forms = (html.match(/<form class="wish__form"/g) ?? []).length;
      assert.ok(forms <= (html.includes('id="results-none"') ? 1 : 0), `form count in ${p.slice(out.length)}`);
    }

    // The same build with the bot check key empty: no form anywhere, nothing from Cloudflare.
    const dir2 = buildFolder();
    try {
      const path2 = join(dir2, "settings.json");
      writeFileSync(path2, JSON.stringify(withAccounts({ ...ON, bot_check_site_key: "" })));
      const out2 = astroBuild(dir2, { PV_SETTINGS: path2 });
      for (const p of htmlFiles(out2)) {
        const html = readFileSync(p, "utf8");
        assert.ok(!html.includes("data-wish"), `no form in ${p.slice(out2.length)}`);
        if (!p.includes("/contact/")) assert.ok(!html.includes("challenges.cloudflare.com"), `no Turnstile in ${p.slice(out2.length)}`);
      }
      // "No shifts match" still works as before.
      assert.match(readFileSync(join(out2, "en", "index.html"), "utf8"), /id="results-none"[\s\S]*?data-none-main/);
    } finally {
      removeFolder(dir2);
    }
  } finally {
    removeFolder(dir);
  }
});
