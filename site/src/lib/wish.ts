// "What shifts do you wish existed?" on the calendar's "No shifts match"
// message (decision 0066 item 6 and its amendments; PROJECT.md 4.1, 13).
// The parts the browser runs, kept pure so tests can check them without a
// browser. The account database's wish function (private repo) holds the
// rules; these match it.
//
// Nothing about the person is sent: only the chosen menu answers, the
// optional typed idea, the page's language and the bot check's token. The only thing
// kept in the browser is a plain "answered this month" mark (wishMonth).

/** The typed idea's limit, counted as characters (Unicode code points), as the server counts. */
export const IDEA_MAX = 300;

/** The questions, in the order the request body names them. */
export const WISH_LISTS = ["days", "times", "sections", "causes", "types", "activities"] as const;
export type WishList = (typeof WISH_LISTS)[number];

/** The days of the week, as the server's list names them. */
export const WISH_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

/**
 * "Listing types" (owner, 2026-11-18, answer D): flexible, dated or team shifts, in the owner's menu order
 * (the wish form's layout, 2026-11-18). Never host types.
 */
export const WISH_TYPES = ["flexible", "dated", "team"] as const;

/**
 * The form's five drop-down menus (owner's layout, 2026-11-18), in the page's order, each with the request
 * list it fills. Activities are not a menu: that list is always sent empty.
 */
export const WISH_MENUS = [
  { menu: "type", list: "types" },
  { menu: "day", list: "days" },
  { menu: "time", list: "times" },
  { menu: "cause", list: "causes" },
  { menu: "location", list: "sections" },
] as const;
export type WishMenu = (typeof WISH_MENUS)[number]["menu"];

/** The menus' answers as the request's lists: one item for a chosen menu, none for "No preference" (""). */
export function menuChoices(chosen: Partial<Record<WishMenu, string>>): Record<WishList, string[]> {
  const lists = Object.fromEntries(WISH_LISTS.map((name) => [name, [] as string[]])) as Record<WishList, string[]>;
  for (const { menu, list } of WISH_MENUS) {
    const value = (chosen[menu] ?? "").trim();
    if (value) lists[list] = [value];
  }
  return lists;
}

/** The request body account-wish accepts: exactly these fields, nothing else. */
export interface WishBody {
  captchaToken: string;
  days: string[];
  times: string[];
  sections: string[];
  causes: string[];
  types: string[];
  activities: string[];
  idea: string;
  language: string;
}

/** The idea's length as the server counts it: characters, after trimming. */
export function ideaLength(idea: string): number {
  return [...idea.trim()].length;
}

export type WishProblem = "empty" | "idea_long" | null;

/** What is wrong before sending, or null: no idea and no menu chosen, or an idea that is too long. */
export function wishProblem(choices: Record<WishList, string[]>, idea: string): WishProblem {
  if (ideaLength(idea) > IDEA_MAX) return "idea_long";
  if (ideaLength(idea) === 0 && WISH_LISTS.every((name) => choices[name].length === 0)) return "empty";
  return null;
}

/** The body to send: each list once per choice, in the page's order; the idea trimmed. */
export function wishBody(choices: Record<WishList, string[]>, idea: string, language: string, captchaToken: string): WishBody {
  const once = (list: string[]) => [...new Set(list)];
  return {
    captchaToken,
    days: once(choices.days),
    times: once(choices.times),
    sections: once(choices.sections),
    causes: once(choices.causes),
    types: once(choices.types),
    activities: once(choices.activities),
    idea: idea.trim(),
    language,
  };
}

/** The request account-wish expects: POST, JSON, the public key as apikey and Bearer, no referrer, no cookies. */
export function wishRequest(endpoint: string, apiKey: string, body: WishBody): { url: string; init: RequestInit } {
  return {
    url: endpoint,
    init: {
      method: "POST",
      headers: { apikey: apiKey, Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    },
  };
}

/** The message to show for a reply: its key under wish.reply in the translation files. */
export type WishReply = "received" | "bot_check" | "idea_long" | "empty" | "failed";

/** Reads account-wish's reply: 202 received; 403 bot_check; 400 idea_long or empty; anything else failed. */
export function wishReply(status: number, body: unknown): WishReply {
  const b = (typeof body === "object" && body !== null ? body : {}) as { status?: unknown; error?: unknown };
  if (status === 202 && b.status === "received") return "received";
  if (status === 403 && b.error === "bot_check") return "bot_check";
  if (status === 400 && (b.error === "idea_long" || b.error === "empty")) return b.error;
  return "failed";
}

/** The "answered this month" mark: the month only, "YYYY-MM", in the person's own time. */
export function wishMonth(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** The browser storage name of that mark. It holds a month and nothing else. */
export const WISH_MARK = "pv-wish-answered";
