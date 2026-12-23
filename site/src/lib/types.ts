// Shapes of the two build inputs (PROJECT.md sections 1, 3 and 4).
// The listing format is docs/EVENT-FORMAT.md; the settings are the city's
// settings file (config/site.yml in the private repo, converted to JSON).
import type { I18nSettings, LocalizedText } from "../i18n/index.ts";
import type { MachineTranslations } from "../i18n/listing-text.ts";

export type JoinMethod = "drop_in" | "signup" | "application" | "unknown";
export type ListingType = "service" | "training" | "campaign" | "protest_action";
export type TimeOfDay = "morning" | "afternoon" | "evening" | "overnight";

export interface Listing {
  id: string;
  org_name: string;
  /** Stable id of the organization, for favorites (decision 0060). Optional; null when unknown. */
  org_id?: string | null;
  /** Stable id of a recurring listing's series, for favorites (decision 0060). Only when recurring. */
  series_id?: string | null;
  title: string;
  start: string;
  end: string | null;
  address: string | null;
  area: string;
  /** Section id from settings `sections` (decision 0013); null or missing when unknown. */
  section?: string | null;
  neighborhood_or_town: string | null;
  cause: string | null;
  type: ListingType;
  sensitive: boolean;
  photos_allowed: boolean;
  signup_url: string;
  join_method: JoinMethod;
  min_age: number | null;
  listing_language: string;
  spanish_spoken: boolean | "unknown";
  training_required: boolean | null;
  clearances_required: boolean | null;
  group_friendly: boolean | null;
  recurring: boolean;
  recurrence_rule: string | null;
  source_url: string;
  source_id: string;
  last_seen_at: string;
  host_type?: string | null;
  faith_tradition?: string | null;
  activity?: string[] | null;
  /** Needs a team, not one person (decision 0020). Optional in older files; false when left out. */
  team_required?: boolean;
  /** Team size in the organization's own words, or null. */
  team_size?: string | null;
  /** What the team does, in the organization's own words, or null. */
  team_task?: string | null;
  /** A short note no tag carries, such as "40-hour training" (owner, 2026-12-23). Optional; null when none. */
  note?: string | null;
  spots_left?: number | null;
  spots_total?: number | null;
  full?: boolean;
  /**
   * The map point (decision 0035), worked out once by the pipeline from the
   * listing's own address. Optional: a listing without one stays off the map
   * and the map counts it as "no map location".
   */
  lat?: number | null;
  lon?: number | null;
  /** True when the point is a neighborhood's or park's center, not a street address (decision 0013). */
  approximate?: boolean;
  /**
   * Machine translations of the organization's own text, by language code
   * (decision 0036). Optional; shown through site/src/i18n/listing-text.ts.
   */
  machine_translations?: MachineTranslations | null;
  /**
   * Kid friendly tag (decision 0082): "org" the organization says children are
   * welcome, "assumed" our guess from the kind of work, "teen" minimum age 13
   * to 17, null not tagged. Optional: older files leave it out, read as null.
   */
  kid_friendly?: "org" | "assumed" | "teen" | null;
}

/**
 * A flexible opportunity (decision 0018): a program with no set dates or
 * times; the volunteer schedules with the organization. The listing fields
 * that need no date, plus `commitment`. Format: docs/opportunities-file.schema.json.
 */
export interface Opportunity
  extends Pick<
    Listing,
    | "id"
    | "org_name"
    | "org_id"
    | "title"
    | "address"
    | "area"
    | "section"
    | "neighborhood_or_town"
    | "cause"
    | "type"
    | "sensitive"
    | "photos_allowed"
    | "signup_url"
    | "join_method"
    | "min_age"
    | "listing_language"
    | "spanish_spoken"
    | "training_required"
    | "clearances_required"
    | "group_friendly"
    | "source_url"
    | "source_id"
    | "last_seen_at"
    | "host_type"
    | "faith_tradition"
    | "activity"
    | "team_required"
    | "team_size"
    | "team_task"
    | "note"
    | "lat"
    | "lon"
    | "approximate"
    | "machine_translations"
    | "kid_friendly"
  > {
  /** The time asked, in the organization's own words, or null. */
  commitment: string | null;
}

export interface OpportunitiesFile {
  generated_at: string;
  opportunities: Opportunity[];
}

export interface EventsFile {
  generated_at: string;
  events: Listing[];
}

export interface SiteSettings extends I18nSettings {
  site: {
    name: LocalizedText;
    region: LocalizedText;
    timezone: string;
    contact_email: string;
    [key: string]: unknown;
  };
  areas: Array<{ id: string; name: LocalizedText; live?: boolean }>;
  /** Broad parts of an area, such as River Wards (decision 0013). Missing: no section names are shown. */
  sections?: Array<{ id: string; area: string; name: LocalizedText }>;
  time_of_day: Record<TimeOfDay, string>;
  causes: string[];
  host_types?: string[];
  faith_traditions?: string[];
  activities?: string[];
  features: { campaigns: boolean; [key: string]: unknown };
  /**
   * The private account pages (decision 0033), such as https://my.phillyvolunteers.org.
   * Empty or missing: no account links, no sensitive-listing note, no /listings.json.
   */
  accounts?: {
    url?: string;
    /**
     * The account database's public address and its public (anon or publishable) key, for
     * reading published tips and volunteer time notes at build time (decisions 0062, 0063).
     * Never a service key: the build refuses one. Empty or missing: no tips, no notes.
     */
    public_api_url?: string;
    public_api_key?: string;
    /**
     * The bot check's (Cloudflare Turnstile) public site key, for the wish form on the
     * "No shifts match" message (decision 0066 item 6). Empty or missing: no form.
     */
    bot_check_site_key?: string;
    [key: string]: unknown;
  };
  /**
   * The wish form (decision 0066 item 6). idea_example: the example above the idea box, per
   * language (owner's layout, 2026-11-18). Empty or missing: the plain default from the
   * translation files.
   */
  wish_list?: {
    idea_example?: Record<string, string | null> | null;
    [key: string]: unknown;
  };
}

/** A listing plus facts worked out once at build time, in the city's time zone. */
export interface PreparedListing extends Listing {
  /** Local date of the start, YYYY-MM-DD. */
  localDate: string;
  /** Local weekday of the start, 0 = Sunday. */
  weekday: number;
  timeOfDay: TimeOfDay;
  /** True when the end falls on a later local date than the start. */
  endsNextDay: boolean;
  /** When the listing is over: end, or start when there is no end (milliseconds). */
  overAt: number;
}
