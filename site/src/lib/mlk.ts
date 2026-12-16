// The Martin Luther King Jr. Day of Service page (decision 0041; PROJECT.md 2, 5, 12).
// Which listings it shows and when the home page links to it, from
// src/data/mlk-day.json. Pure, so tests can check it.
import data from "../data/mlk-day.json" with { type: "json" };
import { localParts } from "./time.ts";

export interface MlkDays {
  /** First and last local day of the weekend, YYYY-MM-DD. */
  from: string;
  to: string;
  /** Home page link shown from this day ... */
  promote_from: string;
  /** ... to this day, inclusive. */
  promote_until: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The settings, checked: four dates in order. */
export function mlkDays(file: unknown = data): MlkDays {
  const f = file as Partial<MlkDays>;
  for (const k of ["from", "to", "promote_from", "promote_until"] as const) {
    if (!DAY.test(String(f?.[k]))) throw new Error(`src/data/mlk-day.json: "${k}" must be a date, YYYY-MM-DD`);
  }
  if (f.from! > f.to!) throw new Error('src/data/mlk-day.json: "from" must not be after "to"');
  if (f.promote_from! > f.promote_until!) throw new Error('src/data/mlk-day.json: "promote_from" must not be after "promote_until"');
  return f as MlkDays;
}

/** True when a listing's local start date falls on the weekend (both ends included). */
export function inWeekend(localDate: string, days: Pick<MlkDays, "from" | "to">): boolean {
  return localDate >= days.from && localDate <= days.to;
}

/** Every day of the weekend, for the Day filter. */
export function weekendDays(days: Pick<MlkDays, "from" | "to">): string[] {
  const out: string[] = [];
  for (let d = new Date(`${days.from}T12:00:00Z`); d.toISOString().slice(0, 10) <= days.to; d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/** True when the home page shows its link: the build's local date is in the promotion window. */
export function promoteNow(builtAt: Date, timeZone: string, days: Pick<MlkDays, "promote_from" | "promote_until">): boolean {
  const today = localParts(builtAt.getTime(), timeZone).date;
  return today >= days.promote_from && today <= days.promote_until;
}

/**
 * The weekend's first and last day in words, month and day only ("January 16",
 * "16 de enero"), for the link in the line at the top of a test build (decision 0083).
 */
export function weekendWords(locale: string, days: Pick<MlkDays, "from" | "to">): { from: string; to: string } {
  const words = (d: string) => new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
  return { from: words(days.from), to: words(days.to) };
}

/** Good for groups (the existing group_friendly field), or the listing needs a team. */
export function goodForGroups(e: { group_friendly?: boolean | null; team_required?: boolean }): boolean {
  return e.group_friendly === true || e.team_required === true;
}

/** The main place most projects take sign-ups (optional). */
export interface MlkSignup {
  name: string;
  url: string;
  /** True when people make a free account there before choosing a project. */
  free_account?: boolean;
}

/** One event that needs no sign-up (optional). */
export interface MlkWalkUp {
  /** The event's own name, as the organizer writes it. */
  name: string;
  organizer: string;
  date: string;
  start?: string;
  end?: string;
  place: string;
  url: string;
  /** True when projects fill in the order people arrive. */
  first_come?: boolean;
}

/** Another organizer with posted plans for this year. */
export interface MlkOrganizer {
  name: string;
  from: string;
  to: string;
  start?: string;
  end?: string;
  place: string;
  /** own_site: sign up on the organizer's page; portal: on the signup site, linked from it. */
  join: "own_site" | "portal";
  url: string;
}

export interface MlkWhere {
  signup?: MlkSignup;
  walkUp?: MlkWalkUp;
  organizers: MlkOrganizer[];
}

const TIME = /^\d{2}:\d{2}$/;
const URL_OK = /^https:\/\/\S+$/;

function need(ok: boolean, what: string): void {
  if (!ok) throw new Error(`src/data/mlk-day.json: ${what}`);
}

function checkTimes(o: { start?: string; end?: string }, where: string): void {
  need((o.start === undefined) === (o.end === undefined), `${where}: give both "start" and "end", or neither`);
  if (o.start !== undefined) {
    need(TIME.test(o.start) && TIME.test(o.end!), `${where}: "start" and "end" must be times, HH:MM`);
    need(o.start < o.end!, `${where}: "start" must be before "end"`);
  }
}

/** The "Where to sign up" facts, checked. Every part is optional, so another city can leave it out. */
export function mlkWhere(file: unknown = data): MlkWhere {
  const f = file as { signup?: MlkSignup; walk_up?: MlkWalkUp; organizers?: MlkOrganizer[] };
  if (f.signup !== undefined) {
    need(typeof f.signup.name === "string" && f.signup.name.trim() !== "", 'signup: "name" is needed');
    need(URL_OK.test(String(f.signup.url)), 'signup: "url" must start with https://');
    need(f.signup.free_account === undefined || typeof f.signup.free_account === "boolean", 'signup: "free_account" must be true or false');
  }
  if (f.walk_up !== undefined) {
    const w = f.walk_up;
    need(typeof w.name === "string" && w.name.trim() !== "", 'walk_up: "name" is needed');
    need(typeof w.organizer === "string" && w.organizer.trim() !== "", 'walk_up: "organizer" is needed');
    need(w.first_come === undefined || typeof w.first_come === "boolean", 'walk_up: "first_come" must be true or false');
    need(DAY.test(String(w.date)), 'walk_up: "date" must be a date, YYYY-MM-DD');
    need(typeof w.place === "string" && w.place.trim() !== "", 'walk_up: "place" is needed');
    need(URL_OK.test(String(w.url)), 'walk_up: "url" must start with https://');
    checkTimes(w, "walk_up");
  }
  const organizers = f.organizers ?? [];
  need(Array.isArray(organizers), '"organizers" must be a list');
  organizers.forEach((o, i) => {
    const at = `organizers[${i}]`;
    need(typeof o.name === "string" && o.name.trim() !== "", `${at}: "name" is needed`);
    need(DAY.test(String(o.from)) && DAY.test(String(o.to)), `${at}: "from" and "to" must be dates, YYYY-MM-DD`);
    need(o.from <= o.to, `${at}: "from" must not be after "to"`);
    need(typeof o.place === "string" && o.place.trim() !== "", `${at}: "place" is needed`);
    need(o.join === "own_site" || o.join === "portal", `${at}: "join" must be "own_site" or "portal"`);
    need(o.join !== "portal" || f.signup !== undefined, `${at}: "join": "portal" needs "signup"`);
    need(URL_OK.test(String(o.url)), `${at}: "url" must start with https://`);
    checkTimes(o, at);
  });
  return { signup: f.signup, walkUp: f.walk_up, organizers };
}

/**
 * The instant when a local date and clock time happen in a time zone, so the
 * page can show it with the site's own time format (formatTime).
 */
export function localInstant(date: string, clock: string, timeZone: string): Date {
  const wanted = Date.parse(`${date}T${clock}:00Z`);
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const p = localParts(guess, timeZone);
    const shown = Date.parse(`${p.date}T00:00:00Z`) + p.minutes * 60_000;
    guess += wanted - shown;
  }
  return new Date(guess);
}
