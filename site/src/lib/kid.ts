// Kid friendly tag and filter (decision 0082; PROJECT.md 2, 4, 5). The site
// only shows what the listing file says: the pipeline decides the value, and
// never guesses on a sensitive listing. Pure functions, so they can be tested
// without a build.
import type { Translator } from "../i18n/index.ts";

/** "org": the organization says children are welcome; "assumed": our guess; "teen": minimum age 13 to 17. */
export type KidFriendly = "org" | "assumed" | "teen";

const VALUES: readonly string[] = ["org", "assumed", "teen"];

/** The listing's value, or null. A missing field (older files) or an unknown value counts as not tagged. */
export function kidValue(e: { kid_friendly?: unknown }): KidFriendly | null {
  const v = e.kid_friendly;
  return typeof v === "string" && VALUES.includes(v) ? (v as KidFriendly) : null;
}

/**
 * The value a series card carries (decision 0066 item 3): the dates' value
 * when every date agrees, otherwise null. A mixed series is not tagged, the
 * plainer choice (decision 0082: "not tagged" when unclear). Every date of
 * the series carries this same value, so the filter and the card agree.
 */
export function seriesKid(members: ReadonlyArray<{ kid_friendly?: unknown }>): KidFriendly | null {
  if (members.length === 0) return null;
  const first = kidValue(members[0]);
  return members.every((m) => kidValue(m) === first) ? first : null;
}

/** The tag's words: "Kid friendly", "Kid friendly (our guess)" or "Teen". */
export function kidLabel(tr: Translator, value: KidFriendly): string {
  return tr.t(`kid.tag_${value}`);
}

/** The card's data attribute, read by the filters in the browser: the value, or "". */
export function kidAttr(value: KidFriendly | null): string {
  return value ?? "";
}

/** True when a card passes the Kid friendly filter: every tagged value, teens included (owner, decision 0082). */
export function kidMatches(attr: string): boolean {
  return VALUES.includes(attr);
}
