// "Add to my calendar" for one listing (PROJECT.md 2; decision 0066 item 1).
// RFC 5545.
//
// The file is made at build time and handed to the browser inside the page.
// The browser saves it with no request to our server, so nobody, including
// us, learns who added which shift to their calendar (PROJECT.md 2, 8.1).
// The Google Calendar and Outlook.com choices are plain links: nothing goes
// anywhere until the person taps one, and then only from their browser to
// that calendar, never to us. On a sensitive listing the two links carry only
// "Volunteer shift", the times and the address; the full details go only in
// the file (PROJECT.md 8.1; owner Q288, 2026-12-11). See linkText().
//
// Every entry has the same plain title ("Volunteer shift") and the same
// reminder words, on every listing, sensitive or not: calendars show the
// entry's title on a lock screen, not the reminder's words, so the real title
// goes in the notes (decision 0066, owner 2026-11-18).
import { addDays, localParts } from "./time.ts";
import type { Listing } from "./types.ts";

export interface IcsText {
  /** The notes: the real title, the organization, how to join and the sign-up link, in the page's language. */
  description: string;
  /** Where, as shown on the page. */
  location: string;
  /** The entry's title: the same plain words on every listing ("listing.calendar_entry_title"); the organization's own title when left out (tests only). */
  summary?: string;
  /** The reminder words, the same on every listing ("listing.calendar_reminder"). With no words, no reminders. */
  reminder?: string;
  /** The city's time zone (settings site.timezone), for the "evening before" reminder. Needed with `reminder`. */
  timeZone?: string;
}

/** Reminders: 2 hours before, then 1 day before, or 8 p.m. the evening before for a shift starting before 9 a.m. */
export const REMINDER_FIRST_MINUTES = 120;
export const EARLY_START_BEFORE_MINUTES = 9 * 60;
export const EVENING_BEFORE_AT_MINUTES = 20 * 60;
const DAY_MINUTES = 24 * 60;

/**
 * Minutes before the start for each reminder, in file order. The 2-hour one
 * comes first: Outlook keeps only the first reminder in a file (Microsoft
 * MS-STANOICAL V0068) and, by another Microsoft article, the shorter one, so
 * both rules give Outlook users the 2-hour reminder.
 */
export function reminderMinutes(start: string, timeZone: string): number[] {
  const startMs = new Date(start).getTime();
  const local = localParts(startMs, timeZone);
  if (local.minutes >= EARLY_START_BEFORE_MINUTES) return [REMINDER_FIRST_MINUTES, DAY_MINUTES];
  // 8 p.m. on the local date before: start from the wall-clock guess, then
  // correct by what the clock really reads there (a daylight-saving change overnight).
  const target = addDays(local.date, -1);
  let at = startMs - (local.minutes + DAY_MINUTES - EVENING_BEFORE_AT_MINUTES) * 60_000;
  for (let i = 0; i < 2; i++) {
    const seen = localParts(at, timeZone);
    const wall = seen.minutes + (seen.date === target ? 0 : seen.date < target ? -DAY_MINUTES : DAY_MINUTES);
    const off = wall - EVENING_BEFORE_AT_MINUTES;
    if (off === 0) break;
    at -= off * 60_000;
  }
  return [REMINDER_FIRST_MINUTES, Math.round((startMs - at) / 60_000)];
}

/** 120 to "-PT2H", 1440 to "-P1D", 750 to "-PT12H30M". A length of time, which Outlook needs (V0070). */
export function triggerFor(minutes: number): string {
  if (minutes % DAY_MINUTES === 0) return `-P${minutes / DAY_MINUTES}D`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `-PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}`;
}

/** "-PT2H" to 120 minutes; null when not one of ours. */
export function minutesOf(trigger: string): number | null {
  const match = /^-P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(trigger);
  if (!match || trigger === "-P" || trigger === "-PT") return null;
  return Number(match[1] ?? 0) * DAY_MINUTES + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

/**
 * Leaves out every reminder whose time has already passed (decision 0066):
 * run in the browser at the moment of the tap, so a shift added on the day
 * does not ring at once for "1 day before".
 */
export function withoutPastReminders(ics: string, now: number): string {
  const start = /\r\nDTSTART:(\d{8}T\d{6}Z)\r\n/.exec(ics)?.[1];
  if (!start) return ics;
  const startMs = Date.parse(`${start.slice(0, 4)}-${start.slice(4, 6)}-${start.slice(6, 11)}:${start.slice(11, 13)}:${start.slice(13, 15)}Z`);
  return ics.replace(/BEGIN:VALARM\r\n[\s\S]*?END:VALARM\r\n/g, (block) => {
    const minutes = minutesOf(/TRIGGER:([^\r]+)\r\n/.exec(block)?.[1] ?? "");
    return minutes !== null && startMs - minutes * 60_000 > now ? block : "";
  });
}

/** Escapes a text value: backslash, semicolon, comma and line breaks. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Folds a content line at 75 bytes, as the standard asks. Never splits a character. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (bytes + size > limit) {
      out.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join("\r\n ");
}

/** 2026-10-20T18:00:00-04:00 to 20261020T220000Z */
export function utcStamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function buildIcs(e: Pick<Listing, "id" | "title" | "start" | "end" | "signup_url" | "last_seen_at">, text: IcsText): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Citywide Volunteers//Calendar site//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}@citywide-volunteers`,
    `DTSTAMP:${utcStamp(e.last_seen_at)}`,
    `DTSTART:${utcStamp(e.start)}`,
    ...(e.end ? [`DTEND:${utcStamp(e.end)}`] : []),
    `SUMMARY:${escapeText(text.summary ?? e.title)}`,
    ...(text.location ? [`LOCATION:${escapeText(text.location)}`] : []),
    `DESCRIPTION:${escapeText(text.description)}`,
    `URL:${e.signup_url}`,
    ...(text.reminder && text.timeZone
      ? reminderMinutes(e.start, text.timeZone).flatMap((minutes) => [
          "BEGIN:VALARM",
          "ACTION:DISPLAY",
          `DESCRIPTION:${escapeText(text.reminder!)}`,
          `TRIGGER:${triggerFor(minutes)}`,
          "END:VALARM",
        ])
      : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** 2026-10-20T18:00:00-04:00 to 2026-10-20T22:00:00Z */
function isoUtc(iso: string): string {
  return new Date(iso).toISOString().replace(/\.\d{3}Z$/, "Z");
}

type LinkListing = Pick<Listing, "start" | "end">;
type LinkText = Pick<IcsText, "description" | "location"> & { summary: string };

/**
 * What the Google Calendar and Outlook.com links carry (PROJECT.md 8.1; owner
 * Q288, 2026-12-11). A sensitive listing: the plain title and the address
 * only, with no notes, so no real title, organization, sign-up link or
 * listing id goes to Google or Microsoft; the times are added by the link
 * itself. Any other listing: the full text, as the file has it. `sensitive`
 * is isSensitive() from the listing data at build time, never guessed in the
 * browser. No note is shown either way.
 */
export function linkText(text: LinkText, sensitive: boolean): LinkText {
  return sensitive ? { summary: text.summary, location: text.location, description: "" } : text;
}

/**
 * Google Calendar's own "new event" form, filled in (the link Google shows in
 * its Calendar API guide "Invite users to an event"). It carries no reminder:
 * the person's own default applies. With no end time the end is the start;
 * we never invent one.
 */
export function googleCalendarUrl(e: LinkListing, text: LinkText): string {
  const dates = `${utcStamp(e.start)}/${utcStamp(e.end ?? e.start)}`;
  const q = [
    "action=TEMPLATE",
    `text=${encodeURIComponent(text.summary)}`,
    `dates=${encodeURIComponent(dates)}`,
    ...(text.description ? [`details=${encodeURIComponent(text.description)}`] : []),
    ...(text.location ? [`location=${encodeURIComponent(text.location)}`] : []),
  ];
  return `https://calendar.google.com/calendar/r/eventedit?${q.join("&")}`;
}

/**
 * Outlook.com's "new event" form, filled in. Microsoft does not document this
 * link (owner accepted it, decision 0066); if it ever fails, Outlook opens an
 * empty new event. No reminder: the person's own default applies.
 */
export function outlookWebUrl(e: LinkListing, text: LinkText): string {
  const q = [
    "rru=addevent",
    `subject=${encodeURIComponent(text.summary)}`,
    `startdt=${encodeURIComponent(isoUtc(e.start))}`,
    ...(e.end ? [`enddt=${encodeURIComponent(isoUtc(e.end))}`] : []),
    ...(text.description ? [`body=${encodeURIComponent(text.description)}`] : []),
    ...(text.location ? [`location=${encodeURIComponent(text.location)}`] : []),
  ];
  return `https://outlook.live.com/calendar/0/action/compose?${q.join("&")}`;
}
