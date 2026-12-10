// robots.txt (decision 0009, changed by 0014 and 0079). A test build
// (PV_TEST_BUILD=1) lets in only Facebook's link-preview bot; every other
// crawler stays out. A normal build, or a test build with PV_FINDABLE=1, lets
// them all in and names the site map. The text comes from src/lib/og.ts.
import type { APIRoute } from "astro";
import { robotsTxt } from "../lib/og.ts";
import { siteData } from "../lib/site.ts";

export const GET: APIRoute = () => {
  const { testBuild, findable, siteUrl } = siteData();
  return new Response(robotsTxt(testBuild, { findable, siteUrl }), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
