// sitemap.xml (decision 0079): the list of pages search engines may show.
// Made only when the build is open to search and knows its public address
// (PV_SITE_URL); otherwise there is no such file. A sensitive listing's own
// page is never in it (PROJECT.md 8.1), nor "page not found" or the contact
// form's thank-you page. The text comes from src/lib/findable.ts.
import type { APIRoute } from "astro";
import { sitemapXml } from "../lib/findable.ts";
import { isSensitive } from "../lib/prepare.ts";
import { paths, siteData } from "../lib/site.ts";

export function getStaticPaths() {
  const { openToSearch, siteUrl } = siteData();
  return openToSearch && siteUrl ? [{ params: { map: "sitemap" } }] : [];
}

export const GET: APIRoute = () => {
  const { i18n, listings, siteUrl } = siteData();
  const body = sitemapXml({
    siteUrl,
    languages: i18n.languages,
    pages: [paths.home, paths.flexible, paths.teams, paths.mlk, paths.medicaid, paths.about, paths.progress, paths.mapData, paths.contact],
    listingIds: listings.filter((e) => !isSensitive(e)).map((e) => e.id),
    listingPath: paths.listing,
  });
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
