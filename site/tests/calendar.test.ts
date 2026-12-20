// "Add to my calendar" with reminders (PROJECT.md 2, 8.1; decision 0066 item 1,
// owner 2026-11-18; sensitive links: owner Q288, 2026-12-11), and the share
// panel's invite line (PROJECT.md 2, 5; decision 0066 item 2).
// Run from site/: npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { astroBuild, buildFolder, removeFolder } from "./build-helper.ts";
import { buildIcs, googleCalendarUrl, linkText, minutesOf, outlookWebUrl, reminderMinutes, triggerFor, withoutPastReminders } from "../src/lib/ics.ts";
import { isSensitive } from "../src/lib/prepare.ts";
import type { EventsFile } from "../src/lib/types.ts";

const site = fileURLToPath(new URL("..", import.meta.url));
const sample: EventsFile = JSON.parse(readFileSync(join(site, "../docs/examples/events.sample.json"), "utf8"));
const en = JSON.parse(readFileSync(join(site, "src/i18n/en.json"), "utf8"));
const es = JSON.parse(readFileSync(join(site, "src/i18n/es.json"), "utf8"));
const NY = "America/New_York";
const text = { summary: "Volunteer shift", reminder: "Reminder: volunteer shift", timeZone: NY, location: "100 Example Street", description: "Real title\nHosted by X" };
const at = (ics: string) => [...ics.matchAll(/TRIGGER:([^\r]+)\r\n/g)].map((m) => m[1]);

// ---- Reminder times ----

test("reminders: 2 hours first, then 1 day before", () => {
  assert.deepEqual(reminderMinutes("2026-10-20T18:00:00-04:00", NY), [120, 1440]);
  assert.deepEqual(reminderMinutes("2026-10-24T09:00:00-04:00", NY), [120, 1440], "9 a.m. is not early");
});

test("a shift starting before 9 a.m.: the second reminder is 8 p.m. the evening before", () => {
  assert.deepEqual(reminderMinutes("2026-10-24T07:00:00-04:00", NY), [120, 11 * 60]);
  assert.deepEqual(reminderMinutes("2026-10-24T08:30:00-04:00", NY), [120, 12 * 60 + 30]);
  assert.deepEqual(reminderMinutes("2026-10-24T00:30:00-04:00", NY), [120, 4 * 60 + 30], "just after midnight");
  // Clocks go back on 2026-11-01 at 2 a.m.: 8 p.m. on Oct 31 (EDT) to 7 a.m. Nov 1 (EST) is 12 real hours.
  assert.deepEqual(reminderMinutes("2026-11-01T07:00:00-05:00", NY), [120, 12 * 60]);
  // Clocks go forward on 2027-03-14: 8 p.m. Mar 13 (EST) to 7 a.m. Mar 14 (EDT) is 10 real hours.
  assert.deepEqual(reminderMinutes("2027-03-14T07:00:00-04:00", NY), [120, 10 * 60]);
});

test("reminder lengths are written as lengths of time, which every calendar reads", () => {
  assert.equal(triggerFor(120), "-PT2H");
  assert.equal(triggerFor(1440), "-P1D");
  assert.equal(triggerFor(750), "-PT12H30M");
  assert.equal(triggerFor(45), "-PT45M");
  for (const m of [120, 1440, 750, 45, 660]) assert.equal(minutesOf(triggerFor(m)), m);
  assert.equal(minutesOf("-P"), null);
  assert.equal(minutesOf("20261020T220000Z"), null);
});

// ---- The file ----

test("the file: plain title, two reminders with the same words, 2 hours first", () => {
  const e = sample.events[0];
  const ics = buildIcs(e, text);
  assert.match(ics, /\r\nSUMMARY:Volunteer shift\r\n/);
  assert.ok(!ics.includes(`SUMMARY:${e.title}`), "never the listing's title");
  assert.deepEqual(at(ics), ["-PT2H", "-P1D"]);
  assert.equal((ics.match(/BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Reminder: volunteer shift\r\nTRIGGER:/g) ?? []).length, 2);
  // Inside the event, after its details.
  assert.ok(ics.indexOf("BEGIN:VALARM") > ics.indexOf("URL:") && ics.indexOf("END:VALARM") < ics.indexOf("END:VEVENT"));
  // The address stays (owner, 2026-11-18).
  assert.match(ics, /\r\nLOCATION:100 Example Street\r\n/);
});

test("reminders whose time has passed are left out when the file is saved", () => {
  const ics = buildIcs(sample.events[0], text); // starts 2026-10-20 22:00 UTC
  const start = Date.parse("2026-10-20T22:00:00Z");
  assert.deepEqual(at(withoutPastReminders(ics, start - 3 * 24 * 3600_000)), ["-PT2H", "-P1D"], "days ahead: both");
  assert.deepEqual(at(withoutPastReminders(ics, start - 5 * 3600_000)), ["-PT2H"], "added on the day: no '1 day before'");
  assert.deepEqual(at(withoutPastReminders(ics, start - 3600_000)), [], "within 2 hours: none");
  const kept = withoutPastReminders(ics, start - 5 * 3600_000);
  assert.match(kept, /END:VEVENT\r\nEND:VCALENDAR\r\n$/, "the file stays whole");
  assert.ok(kept.includes("SUMMARY:Volunteer shift"));
});

test("with no reminder words, no reminders (older callers)", () => {
  assert.ok(!buildIcs(sample.events[0], { location: "x", description: "y" }).includes("VALARM"));
});

// ---- The links ----

test("Google Calendar link: Google's documented form, plain title, no end invented", () => {
  const e = sample.events[0];
  const url = new URL(googleCalendarUrl(e, text));
  assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/r/eventedit");
  assert.equal(url.searchParams.get("action"), "TEMPLATE");
  assert.equal(url.searchParams.get("text"), "Volunteer shift");
  assert.equal(url.searchParams.get("dates"), "20261020T220000Z/20261021T003000Z");
  assert.equal(url.searchParams.get("details"), text.description);
  assert.equal(url.searchParams.get("location"), text.location);
  const noEnd = new URL(googleCalendarUrl({ start: e.start, end: null }, text));
  assert.equal(noEnd.searchParams.get("dates"), "20261020T220000Z/20261020T220000Z");
});

test("Outlook.com link: plain title, start and end in UTC, no end when the listing has none", () => {
  const e = sample.events[0];
  const url = new URL(outlookWebUrl(e, text));
  assert.equal(url.origin + url.pathname, "https://outlook.live.com/calendar/0/action/compose");
  assert.equal(url.searchParams.get("rru"), "addevent");
  assert.equal(url.searchParams.get("subject"), "Volunteer shift");
  assert.equal(url.searchParams.get("startdt"), "2026-10-20T22:00:00Z");
  assert.equal(url.searchParams.get("enddt"), "2026-10-21T00:30:00Z");
  assert.equal(url.searchParams.get("body"), text.description);
  assert.equal(new URL(outlookWebUrl({ start: e.start, end: null }, text)).searchParams.get("enddt"), null);
  assert.ok(!url.href.includes("+"), "spaces as %20, which Outlook reads");
});

// ---- Sensitive listings: the links carry only "Volunteer shift", the times and the address (owner Q288, 2026-12-11) ----

test("sensitive listing: Google and Outlook links carry only the plain title, times and address; the file keeps the full details", () => {
  const e = { ...sample.events.find((x) => isSensitive(x))!, start: "2026-10-20T18:00:00-04:00", end: "2026-10-20T20:30:00-04:00" };
  for (const [code, tr] of [["en", en], ["es", es]] as const) {
    const full = {
      summary: tr.listing.calendar_entry_title,
      reminder: tr.listing.calendar_reminder,
      timeZone: NY,
      location: "100 Example Street",
      description: [e.title, `Hosted by ${e.org_name}`, `Sign up: ${e.signup_url}`, "Bring water and a folding chair"].join("\n"),
    };
    const words = linkText(full, isSensitive(e));
    const google = new URL(googleCalendarUrl(e, words));
    const outlook = new URL(outlookWebUrl(e, words));
    assert.deepEqual([...google.searchParams.keys()], ["action", "text", "dates", "location"], `${code}: Google gets nothing else`);
    assert.equal(google.searchParams.get("text"), tr.listing.calendar_entry_title);
    assert.equal(google.searchParams.get("dates"), "20261020T220000Z/20261021T003000Z");
    assert.equal(google.searchParams.get("location"), "100 Example Street");
    assert.deepEqual([...outlook.searchParams.keys()], ["rru", "subject", "startdt", "enddt", "location"], `${code}: Outlook gets nothing else`);
    assert.equal(outlook.searchParams.get("subject"), tr.listing.calendar_entry_title);
    assert.equal(outlook.searchParams.get("startdt"), "2026-10-20T22:00:00Z");
    assert.equal(outlook.searchParams.get("enddt"), "2026-10-21T00:30:00Z");
    assert.equal(outlook.searchParams.get("location"), "100 Example Street");
    for (const href of [decodeURIComponent(google.href), decodeURIComponent(outlook.href)]) {
      for (const secret of [e.title, e.org_name, e.signup_url, e.id, "Bring water"]) {
        assert.ok(!href.includes(secret), `${code}: the link leaves out ${secret}`);
      }
    }
    // The file for the same listing keeps the full details.
    const ics = buildIcs(e, full).replace(/\r\n /g, "").replace(/\\,/g, ",");
    for (const kept of [e.title, e.org_name, e.signup_url, "Bring water"]) assert.ok(ics.includes(kept), `${code}: the file keeps ${kept}`);
  }
});

test("any other listing: the links carry the full details, unchanged", () => {
  const e = sample.events.find((x) => !isSensitive(x))!;
  assert.equal(linkText(text, isSensitive(e)), text);
  assert.equal(new URL(googleCalendarUrl(e, linkText(text, false))).searchParams.get("details"), text.description);
  assert.equal(new URL(outlookWebUrl(e, linkText(text, false))).searchParams.get("body"), text.description);
});

test("Escape closes the list from the button too (accessibility gate)", () => {
  const script = readFileSync(join(site, "src/scripts/actions.ts"), "utf8");
  assert.match(script, /toggle\.addEventListener\("keydown", closeOnEscape\)/);
  assert.match(script, /list\.addEventListener\("keydown", closeOnEscape\)/);
});

// ---- Built pages ----

const shift = (iso: string) => iso.replace(/^20(\d\d)/, (_, yy) => `21${yy}`);
const decode = (s: string) =>
  s.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&#13;/g, "\r").replace(/&#10;/g, "\n");

test("built pages: same calendar title and reminders on a sensitive listing as on any other, its links carry no details; invite line on every page with cards", () => {
  const dir = buildFolder();
  try {
    const file = structuredClone(sample);
    for (const e of file.events) {
      e.start = shift(e.start);
      if (e.end) e.end = shift(e.end);
    }
    const events = join(dir, "events.json");
    writeFileSync(events, JSON.stringify(file));
    const out = astroBuild(dir, { PV_EVENTS: events });
    const read = (p: string) => decode(readFileSync(join(out, p), "utf8"));
    const sensitive = file.events.find((e) => e.sensitive === true || e.type === "protest_action")!;
    const plain = file.events.find((e) => e.sensitive !== true && e.type !== "protest_action")!;
    for (const [code, tr] of [["en", en], ["es", es]] as const) {
      const shape = (id: string) => {
        const page = read(`${code}/listing/${id}/index.html`);
        const ics = page.match(/data-ics="([^"]*)"/)![1].replace(/\r\n /g, "");
        const google = new URL(page.match(/href="(https:\/\/calendar\.google\.com[^"]*)"/)![1]);
        const outlook = new URL(page.match(/href="(https:\/\/outlook\.live\.com[^"]*)"/)![1]);
        // The two links never send a referrer, and nothing loads from either host.
        assert.match(page, /href="https:\/\/calendar\.google\.com[^"]*" target="_blank" rel="noopener noreferrer"/);
        assert.doesNotMatch(page, /<script[^>]+src="https:\/\/(calendar\.google|outlook\.live)/);
        assert.ok(page.includes(tr.listing.calendar_file) && page.includes(tr.listing.calendar_lock_screen_tip));
        assert.match(page, /aria-expanded="false" aria-controls="calendar-choices"/);
        // Tab order matches the screen: button, then Save and Share, then the list (accessibility gate).
        const order = ["data-calendar-toggle", "data-save-id", "data-share-url", 'id="calendar-choices"'].map((m) => page.indexOf(m));
        assert.ok(order.every((n, i) => n > 0 && (i === 0 || n > order[i - 1])), `${code}: order ${order}`);
        // Share panel: the invite line right under its heading, sensitive or not (decision 0066 item 2).
        assert.match(page, new RegExp(`id="share-heading"[^>]*>[^<]*</h2>[\\s\\S]*?</div>\\s*<p class="share-panel__invite"[^>]*>${tr.share.invite.replace(/[?¿]/g, "\\$&")}</p>`), `${code}: invite under the heading`);
        const choices = page.slice(page.indexOf('id="calendar-choices"'));
        const links = {
          googleKeys: [...google.searchParams.keys()],
          outlookKeys: [...outlook.searchParams.keys()],
          hrefs: decodeURIComponent(google.href) + " " + decodeURIComponent(outlook.href),
          ics,
          notes: [...choices.slice(0, choices.indexOf("</div>")).matchAll(/<p [^>]*class="cal__note[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1]),
        };
        const entry = {
          summary: /\r?\nSUMMARY:([^\r\n]*)/.exec(ics)![1],
          reminders: [...ics.matchAll(/DESCRIPTION:([^\r\n]*)\r?\nTRIGGER:/g)].map((m) => m[1]),
          google: google.searchParams.get("text"),
          outlook: outlook.searchParams.get("subject"),
        };
        return { entry, ...entry, ...links };
      };
      const s = shape(sensitive.id);
      const p = shape(plain.id);
      assert.equal(s.summary, tr.listing.calendar_entry_title, `${code}: plain title`);
      assert.deepEqual(s.entry, { ...p.entry, reminders: s.entry.reminders }, `${code}: a sensitive listing's entry title looks like any other`);
      assert.equal(s.reminders.length, 2);
      assert.ok(s.reminders.every((r) => r === tr.listing.calendar_reminder.replace(/,/g, "\\,")));
      assert.deepEqual(s.reminders, p.reminders);
      assert.equal(s.google, tr.listing.calendar_entry_title);
      assert.equal(s.outlook, tr.listing.calendar_entry_title);
      // Sensitive: the links carry only the plain title, the times and the address; the file keeps
      // everything. Other listings: the links carry the full notes. No note on either (owner Q288).
      assert.deepEqual(s.googleKeys, ["action", "text", "dates", "location"]);
      assert.deepEqual(s.outlookKeys, ["rru", "subject", "startdt", "enddt", "location"]);
      for (const secret of [sensitive.title, sensitive.org_name, sensitive.signup_url, sensitive.id]) {
        assert.ok(!s.hrefs.includes(secret), `${code}: the sensitive links leave out ${secret}`);
      }
      // The file keeps the full details (the title is checked on /en/; /es/ may show a translated one).
      for (const kept of [sensitive.org_name, sensitive.signup_url, ...(code === "en" ? [sensitive.title] : [])]) {
        assert.ok(s.ics.replace(/\\,/g, ",").includes(kept), `${code}: the file keeps ${kept}`);
      }
      assert.ok(p.googleKeys.includes("details") && p.outlookKeys.includes("body"));
      for (const kept of [plain.org_name, plain.signup_url]) assert.ok(p.hrefs.includes(kept), `${code}: the plain links keep ${kept}`);
      assert.deepEqual(s.notes, p.notes, `${code}: the same notes under the links on both`);
      assert.deepEqual(p.notes, [tr.listing.calendar_link_reminder, tr.listing.calendar_lock_screen_tip], `${code}: no added note`);
      // The home page's share panel carries the line too; flexible cards get no calendar choices.
      assert.ok(read(`${code}/index.html`).includes(tr.share.invite), `${code}: invite on the home page`);
      const flexible = read(`${code}/flexible/index.html`);
      assert.ok(flexible.includes(tr.share.invite), `${code}: invite on the flexible page`);
      assert.doesNotMatch(flexible, /data-calendar-toggle|data-ics=|calendar\.google\.com|outlook\.live\.com/);
    }
  } finally {
    removeFolder(dir);
  }
});
