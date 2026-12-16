// Link previews (decision 0014) and robots.txt (decision 0009 as changed by 0014).
// Plain functions so tests can check them without a build.
import type { Translator } from "../i18n/index.ts";
import type { SiteSettings } from "./types.ts";

/** One <meta> tag. Open Graph tags use `property`, Twitter tags use `name`. */
export interface MetaTag {
  attr: "property" | "name";
  key: string;
  content: string;
}

export interface PreviewInput {
  /** The page's language. */
  lang: string;
  /** Every language the site offers. */
  languages: string[];
  siteName: string;
  /** Preview title. Home-style pages use the site name. */
  title: string;
  description: string;
  imageAlt: string;
  /** The page's own path, such as /en/ or /es/listing/abc/. */
  path: string;
  /** The site's public address with no trailing slash, or "" when not set. */
  siteUrl: string;
}

/** Facebook's locale codes: language plus country. The calendar is a US site. */
export function ogLocale(lang: string): string {
  return `${lang}_US`;
}

/**
 * The name `{city}` stands for in the og.* text: the area the city's sections
 * belong to ("Philadelphia"), not the region ("Greater Philadelphia").
 * Falls back to the first live area, then to the region.
 */
export function cityName(tr: Translator, settings: SiteSettings): string {
  const areaId = settings.sections?.[0]?.area ?? settings.areas.find((a) => a.live)?.id;
  return tr.areaName(areaId) || tr.setting(settings.site.region);
}

/**
 * Open Graph and Twitter tags for one page. Without a site address, og:url and
 * og:image are left out: Facebook needs full web addresses, and a relative one
 * would not work.
 */
export function previewTags(p: PreviewInput): MetaTag[] {
  const og = (key: string, content: string): MetaTag => ({ attr: "property", key, content });
  const tags: MetaTag[] = [
    og("og:type", "website"),
    og("og:site_name", p.siteName),
    og("og:title", p.title),
    og("og:description", p.description),
  ];
  if (p.siteUrl) tags.push(og("og:url", p.siteUrl + p.path));
  tags.push(og("og:locale", ogLocale(p.lang)));
  for (const other of p.languages) if (other !== p.lang) tags.push(og("og:locale:alternate", ogLocale(other)));
  if (p.siteUrl) {
    tags.push(
      og("og:image", `${p.siteUrl}/og/${p.lang}.png`),
      og("og:image:width", "1200"),
      og("og:image:height", "630"),
      og("og:image:alt", p.imageAlt),
    );
  }
  tags.push({ attr: "name", key: "twitter:card", content: "summary_large_image" });
  return tags;
}

/**
 * robots.txt. A test build lets in only Facebook's link-preview bot, so shared
 * links show a picture; every other crawler stays out (decision 0014). A
 * normal build lets everyone in, and so does a test build that is open to
 * search (PV_FINDABLE=1, decision 0081). An open build with a site address
 * also says where the site map is.
 */
/**
 * Crawlers that only collect text to train AI models. An open build asks them to
 * stay out, because some organizations on the calendar ask the same on their own
 * sites (decision 0081). The list is every training-only name those
 * organizations' own robots.txt files turn away, read 2026-12-15; review it with
 * the quarterly re-check. Search engines and the readers AI tools use to answer a
 * question are not on this list. Names those files also turn away, left out:
 *   Baiduspider, PetalBot: search engines.
 *   SemrushBot-SWA, atlassian-bot: fetch a page when a person asks their tool to.
 *   AwarioSmartBot, AwarioRssBot, magpie-crawler: brand-mention monitoring, not training.
 *   BorderxBot, CitibotSiteCrawler, FishBot, KimiBot, NavuBot, QualifiedBot, WARDBot:
 *   their makers do not say what they collect for; add one once it is shown to train.
 */
export const TRAINING_CRAWLERS = [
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
] as const;

export function robotsTxt(testBuild: boolean, open: { findable?: boolean; siteUrl?: string } = {}): string {
  if (testBuild && !open.findable) return "User-agent: facebookexternalhit\nAllow: /\n\nUser-agent: *\nDisallow: /\n";
  // Everyone else is welcome. Content-Signal says the same in words crawlers read:
  // search and AI answers yes, AI training no. The listings data file is for the
  // account pages, not for search: it holds every listing, sensitive ones included,
  // so crawlers are asked to leave it alone. Disallow comes before Allow for
  // crawlers that stop at the first rule that matches.
  const everyone = "User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nDisallow: /listings.json\nAllow: /\n";
  const training = TRAINING_CRAWLERS.map((name) => `\nUser-agent: ${name}\nDisallow: /\n`).join("");
  return everyone + training + (open.siteUrl ? `\nSitemap: ${open.siteUrl}/sitemap.xml\n` : "");
}
