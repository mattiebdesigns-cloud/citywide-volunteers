// Being found by search engines and AI readers (decision 0079; PROJECT.md 2, 8.1).
// Plain functions so tests can check them without a build.
//
// Which builds are open: every normal build, and a test build that also has
// PV_FINDABLE=1. A plain test build stays hidden, as before (decision 0009).
// Which pages stay out even then: a sensitive listing's own page (8.1), the
// "page not found" page and the contact form's thank-you page.
import type { Listing } from "./types.ts";

/** True when search engines and AI readers may read and list this build. */
export function openToSearch(testBuild: boolean, findable: boolean): boolean {
  return !testBuild || findable;
}

/** One page in the site map: its path, such as /en/about/. */
export interface SitemapInput {
  /** The site's public address with no trailing slash. */
  siteUrl: string;
  languages: string[];
  /** Paths that exist once per language, as functions of the language code. */
  pages: Array<(lang: string) => string>;
  /** Listings with a page of their own. Sensitive ones must already be left out. */
  listingIds: string[];
  listingPath: (lang: string, id: string) => string;
}

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/**
 * sitemap.xml: every page a search engine may list, with full addresses.
 * Each entry names the same page in every language (hreflang), so a search
 * engine shows the Spanish page to Spanish readers.
 */
export function sitemapXml(input: SitemapInput): string {
  const { siteUrl, languages } = input;
  const groups: Array<(lang: string) => string> = [
    ...input.pages,
    ...input.listingIds.map((id) => (lang: string) => input.listingPath(lang, id)),
  ];
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ];
  for (const page of groups) {
    for (const lang of languages) {
      lines.push("  <url>", `    <loc>${xml(siteUrl + page(lang))}</loc>`);
      for (const other of languages) {
        lines.push(`    <xhtml:link rel="alternate" hreflang="${xml(other)}" href="${xml(siteUrl + page(other))}"/>`);
      }
      lines.push("  </url>");
    }
  }
  lines.push("</urlset>", "");
  return lines.join("\n");
}

/**
 * Text for a <script type="application/ld+json"> block. Organizations write
 * the titles and names that go in, so every character that could end the
 * script block or start a tag is written as a JSON escape.
 */
export function jsonLdText(data: unknown): string {
  const escapes: Record<string, string> = { "<": "\\u003c", ">": "\\u003e", "&": "\\u0026" };
  return JSON.stringify(data).replace(/[<>&]/g, (c) => escapes[c]);
}

/** What the home page tells search engines about the site (schema.org WebSite). */
export function websiteData(p: { siteUrl: string; lang: string; name: string; description: string }): object {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: p.name,
    url: `${p.siteUrl}/${p.lang}/`,
    inLanguage: p.lang,
    description: p.description,
    publisher: { "@type": "Organization", name: p.name, url: `${p.siteUrl}/` },
  };
}

/**
 * What a listing page tells search engines about the shift (schema.org
 * Event): only facts the page itself shows. Null when the listing has no
 * street address, because an event entry needs a place.
 */
export function eventData(
  e: Pick<Listing, "start" | "end" | "address" | "org_name">,
  p: { name: string; lang: string; url: string },
): object | null {
  const address = e.address?.trim();
  if (!address) return null;
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: p.name,
    startDate: e.start,
    ...(e.end ? { endDate: e.end } : {}),
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: { "@type": "Place", address },
    organizer: { "@type": "Organization", name: e.org_name },
    inLanguage: p.lang,
    url: p.url,
  };
}
