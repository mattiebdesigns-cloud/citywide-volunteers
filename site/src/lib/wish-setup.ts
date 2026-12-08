// Whether the calendar shows the wish form, and its choices, worked out at
// build time from the city's settings (decision 0066 item 6; PROJECT.md 4.1,
// 13). Nothing is city-specific here (rule 14): the address, the keys, the
// times of day, the sections, the causes and the idea box's example
// (wish_list.idea_example) all come from the settings.
//
// The form shows only when all four are set: accounts.url,
// accounts.public_api_url, accounts.public_api_key and
// accounts.bot_check_site_key. With any one empty there is no form, no outside
// script, and the "No shifts match" message works as before.
import { publicApi } from "./public-notes.ts";
import { liveAreas } from "./prepare.ts";
import { WISH_DAYS, WISH_TYPES } from "./wish.ts";
import type { LocalizedText } from "../i18n/index.ts";
import type { SiteSettings } from "./types.ts";

/** A Cloudflare Turnstile site key: public by design, letters, digits, "_" and "-". */
const SITE_KEY = /^[0-9A-Za-z_-]{8,100}$/;
/** The server's choice id shape (account-wish CHOICE). An id of another shape is left out. */
const CHOICE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface WishSetup {
  /** <public_api_url>/functions/v1/account-wish */
  endpoint: string;
  /** The public (anon or publishable) key; publicApi() refuses any other. */
  apiKey: string;
  /** The bot check's public site key. */
  siteKey: string;
  days: string[];
  /** The time_of_day keys, in the settings' order. */
  times: string[];
  /** The sections of live areas, in the settings' order. */
  sections: Array<{ id: string; name: LocalizedText }>;
  /** Every cause, civic-action included (owner answer 10). */
  causes: string[];
  /** Flexible, dated, team: the owner's menu order. */
  types: string[];
}

/** The bot check's site key from the settings, or "" when empty. A malformed one stops the build. */
export function botCheckSiteKey(settings: Pick<SiteSettings, "accounts">): string {
  const key = String(settings.accounts?.bot_check_site_key ?? "").trim();
  if (key && !SITE_KEY.test(key)) throw new Error("settings accounts.bot_check_site_key must be a Cloudflare Turnstile site key, or empty");
  return key;
}

/** The form's setup, or null when any of the four settings is empty. */
export function wishSetup(settings: SiteSettings): WishSetup | null {
  const api = publicApi(settings);
  const siteKey = botCheckSiteKey(settings);
  if (!api || !siteKey) return null;
  const live = new Set(liveAreas(settings));
  const ok = (id: string) => CHOICE.test(id);
  return {
    endpoint: `${api.url}/functions/v1/account-wish`,
    apiKey: api.key,
    siteKey,
    days: [...WISH_DAYS],
    times: Object.keys(settings.time_of_day).filter(ok),
    sections: (settings.sections ?? []).filter((s) => live.has(s.area) && ok(s.id)).map((s) => ({ id: s.id, name: s.name })),
    causes: settings.causes.filter(ok),
    types: [...WISH_TYPES],
  };
}

/**
 * The city's example above the idea box, in a language (wish_list.idea_example.<lang>; owner's layout,
 * 2026-11-18; rule 14), or "" when the city left it empty: the page then shows wish.example_default.
 * Never another language's example.
 */
export function wishExample(settings: Pick<SiteSettings, "wish_list">, lang: string): string {
  const value = settings.wish_list?.idea_example?.[lang];
  return typeof value === "string" ? value.trim() : "";
}
