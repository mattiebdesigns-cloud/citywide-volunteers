# Calendar site

The Phase 1 calendar: a static website built with Astro. It reads one events file and one city settings file at build time and writes plain HTML to `dist/`. There is no server and no database. Anyone can build it with the sample data in this repo, with no key and no private file.

## Build it

You need Node 22.23.4 or newer to build and test (Astro 7.5 requires it; `npm test` also runs TypeScript directly). Node 24 is recommended; `.nvmrc` names it.

```sh
cd site
npm ci                 # installs exactly what package-lock.json lists
npm run build          # writes dist/ using the sample listings and settings.example.json
```

Look at it on your own computer with `npm run preview`, then open the address it prints.

### Build inputs

All optional. Relative paths are read from the folder you run the command in.

| Setting | What it is | Default |
|---|---|---|
| `PV_EVENTS` | The events file (`docs/EVENT-FORMAT.md`) | `../docs/examples/events.sample.json` |
| `PV_SETTINGS` | The city settings, as JSON | `settings.example.json` |
| `PV_OPPORTUNITIES` | The flexible opportunities file (`docs/opportunities-file.schema.json`, decision 0018). Optional: a file named here must exist; with none, the default sample is used if present, otherwise the Flexible page says there are none yet | `../docs/examples/opportunities.sample.json` |
| `PV_SITE_URL` | The site's public address, for full links and link previews (below) | none |
| `PV_TEST_BUILD` | `1` makes a test build (below) | off |
| `PV_FINDABLE` | `1` lets search engines and AI readers read and list a test build (below). A normal build is always open | off |
| `PV_BASEMAP` | `basemap.json` made by `scripts/cut-basemap.mjs`: the street map under the map pins (decision 0035). Kept outside this repo (OpenStreetMap data, ODbL) | none: pins on a plain background |

Example, with a city's own files:

```sh
PV_EVENTS=/path/to/events.json PV_SETTINGS=/path/to/settings.json PV_SITE_URL=https://example.org npm run build
```

A city keeps its settings in its own private place. If they are in YAML, convert them to JSON first; never commit a real settings file here (`settings.json` is ignored by git).

### Test builds

`npm run build:test` (or `PV_TEST_BUILD=1`) makes a build for trying things out:

- a strip at the top of every page with a striped tape edge (decisions 0009 and 0084): on the days the header links to the MLK Day of Service page it holds a link to that page, and on other days the tape alone;
- `noindex, nofollow` on every page;
- a `robots.txt` that lets in only Facebook's link-preview bot (`facebookexternalhit`) and asks every other crawler to stay out (decision 0014).

A normal build's `robots.txt` is the open one described under "Being found" below.

### Being found by search engines and AI readers (decision 0081)

A normal build is open to search. A test build is hidden, unless it also has `PV_FINDABLE=1`: then it keeps the line at the top and is open to search like a normal build. Use that when a city wants to be found before every feature is live.

An open build:

- has a `robots.txt` that lets in search engines and the readers AI tools use to answer a question, and, when `PV_SITE_URL` is set, names the site map. It keeps two things back:
  - crawlers that only collect text to train AI models are asked to stay out, each by name (`TRAINING_CRAWLERS` in `src/lib/og.ts`), and a `Content-Signal` line says the same (`search=yes, ai-input=yes, ai-train=no`). Some organizations whose listings a city shows ask this on their own sites, so the calendar passes the request on. Review the names with the quarterly re-check;
  - `/listings.json`, the data file for the account pages, because it holds every listing, sensitive ones included;
- has `/sitemap.xml` when `PV_SITE_URL` is set: every page in every language, and every listing page except sensitive ones;
- gives each page its one true address (`rel="canonical"`) and names the same page in every language (`hreflang`, with `x-default` for the default language), when `PV_SITE_URL` is set;
- says what the site is on the home page, and what each shift is on its listing page (name, time, address, organization), in the form search engines read (schema.org `WebSite` and `Event`, as JSON-LD). A listing with no street address gets none.

Pages that stay out of search results even then (`noindex`): **a sensitive listing's own page** (PROJECT.md 8.1), which is also left out of the site map and gets no `Event` block; "page not found"; the contact form's thank-you page. Sensitive listings still appear in the lists on the home, Teams, Flexible and special-day pages, as they do for every visitor. `noindex` asks search engines not to list a page; it does not stop a crawler that is let in from reading it.

**The front door (decision 0088).** The page at the site's bare address (`src/pages/index.astro`) still sends a visitor whose browser runs scripts straight to their language's home page. For readers that run no scripts (some search engines, AI tools, link previews, people with scripts off) it is a real page in the default language: the site's name and what it is, a button per language, a link to each way of finding a shift, the next three shifts, and a short section in each other language. A sensitive listing is never named there. Search engines are still told to list the default language's home page in its place (`canonicalPath` in `src/layouts/Base.astro`), and a hidden build keeps it out of search like every page.

The link preview is unchanged (owner, Q38): no listing's title, date or organization is in any `<meta>` tag, and the `Event` block sits in the page body, not the head. Page titles are "page name - site name" (`site.page_title`); the home page's is `site.home_title`. The code is in `src/lib/findable.ts`.

### Home page filters

The Filters button sits beside the page heading (heading left, button right; on a narrow screen the button wraps under the heading). The panel's first filter, **Kind**, chooses what the list shows: dated shifts (the default), flexible opportunities, or everything that needs a Volunteer Team. Flexible opportunities are in the home page's list too, hidden until Kind asks for them, so the page works without JavaScript as before. Day and time filters do not apply to flexible opportunities: with Kind set to Flexible they hide, with a note. The panel links to the full Flexible and Volunteer Teams pages; the footer links to About, Flexible, Volunteer Teams and the Medicaid hours calculator.

### Search

A search box sits beside the results count on the home, Flexible and Teams pages (on phones, under it). It matches as you type, after a short pause, against each card's title, organization, neighborhood, section, cause and how to join, in the page's language, ignoring case and accents (`src/lib/search.ts`; each card's words are built into `data-search`). It works with Kind and the other filters. The words stay in the page's memory: never sent, never stored, never in the address. Escape or the × button clears it.

### Flexible opportunities

`/en/flexible/` and `/es/flexible/` list programs with no set dates or times, where the volunteer schedules with the organization (decision 0018). They come from `PV_OPPORTUNITIES`, never from the events file, so the calendar does not change. Each card shows a "Flexible" tag, the title (linking to the organization's own page), who hosts it, the part of the city and neighborhood, how to join, the minimum age and the time asked. Filters: part of the city, cause and how to join. There is no detail page. The home page's Kind filter and the footer link here.

### Volunteer Teams

`/en/teams/` and `/es/teams/` list every activity that needs a team, not one person (`team_required` true; decision 0020): dated calendar listings first, then flexible opportunities. Cards show a "Volunteer Team" tag, the team size and task in the organization's own words, who hosts it, the place and how to join. Filters: part of the city, cause and how to join. On the calendar, team listings carry the same tag, the listing page shows the team size and task, and the filter panel has a Volunteer Teams filter (show only, or hide) when any listing needs a team.

### Medicaid hours calculator

`/en/medicaid-hours/` and `/es/medicaid-hours/` add up one month of work (or income), volunteering, a work program and school for Pennsylvania's Medicaid rule (decision 0022). It runs only in the browser: no form, no network request, no storage of any kind (the page leaves out the site's storage scripts), no analytics. Every figure, link and phone number is in `MEDICAID` in `src/lib/medicaid.ts`, with the date they were last checked; check them against Pennsylvania DHS before launch and whenever DHS publishes guidance. The checklist prints on its own and copies as plain text.

### Maps (decision 0035)

The list stays the main view. A "List | Map" switch (hidden without JavaScript) opens a map of what the list shows: on the home page one day at a time (today first, with Previous day, Next day and a date box; every other filter still applies), and on the Flexible and Teams pages every card with a place, with no day. A card with no map point stays in the list, and the map says how many have none.

- **Where pins come from.** Optional `lat`, `lon` and `approximate` on each listing (all three or none; docs/event.schema.json), worked out by the pipeline. `approximate: true` is an area's center: a dashed ring, "Approximate area" in words, and no directions. A listing with a point but no `approximate` is treated as having no point. Sensitive listings are pinned at their published place like every other (owner Q119); the map code never reads `sensitive`.
- **Pins** are real buttons on the map (`src/scripts/map-engine.ts`), named "{title}, {time}", in reading order for Tab. Places close together on screen become a number circle; pressing it zooms in. The first press on a pin shows a flag with the title; the second scrolls to its card in the list and moves focus there (owner, 2026-11-10); Escape closes the flag. While the map is on, cards with an exact address show "Get directions" (a plain link with only the address) with the note that the maps app will see it, and cards at an area's center say "Approximate area". The full map credits are in the site footer on pages with a map; the map keeps a short "© OpenStreetMap" in its corner.
- **Street map as small files.** The build writes every tile of the street map pieces as its own file, `dist/map/tiles/<z>/<x>/<y>.mvt` (gzip bytes; about 7,650 files and 88 MB for Greater Philadelphia to zoom 14, the largest under 300 KB), so the map needs no HTTP range requests: Workers static assets answer a range request with the whole file. The browser asks only for tiles inside the region and unpacks them itself. The pieces are also copied whole, only as downloads for the ODbL notice on `/map-data`.
- **Nothing tracked.** All pins are in the page. The map code, worker, stylesheet, letters, road signs and street map load only from this site; nothing goes in the address or browser storage; "Near me" asks for the location only when tapped and centers at neighborhood level. MapLibre (and its 1 MB of code) loads only when someone first chooses Map.
- **Files.** `public/map/fonts` (Noto Sans, OFL-1.1, fonts only: owner Q122) and `public/map/sprites` (MIT) come from one pinned commit: `node scripts/fetch-map-assets.mjs` (checks SHA-256 against `scripts/map-assets.lock.json`; `--check` re-checks). The street map is cut once from one dated Protomaps build with `node scripts/cut-basemap.mjs --build YYYYMMDD --bbox=w,s,e,n --maxzoom 14 --out <folder outside this repo>`: it plans pieces of at most 25 MiB with dry runs and downloads only with `--download`. Needs `brew install pmtiles`.
- **Credit and notice.** "Map: Protomaps © OpenStreetMap contributors" under every map, linked; `/<lang>/map-data/` names the build, the date, the commands and links each piece (ODbL).

### Light by default, with a Dark mode switch

The site is light for everyone, whatever the device is set to (owner, 2026-11-10). The "Dark mode" button in the footer sets `data-theme="dark"` on `<html>`; the dark colours in `styles/tokens.css` apply only then. The choice is kept in this browser only (`localStorage`, `cvh.theme`): no cookie, nothing in the address, nothing sent. A tiny script in the page head applies it before the first paint, so the page does not flash. The map redraws its street map in the matching colours when the switch is pressed. Pages that use no storage (the Medicaid calculator) show no switch and stay light. `<meta name="color-scheme" content="light dark">` tells browsers we have our own dark colours, so Chrome on Android does not darken the page itself.

### Contact page and form (decision 0046)

`/<lang>/contact/` has three reasons to write, a form, a "Prefer email?" line and the Instagram section. The form is plain HTML that posts to the private contact Worker (`contact_form.action` in `src/data/links.json`) and works without our own script; the Worker sends people to `/<lang>/contact/thanks/` or back with `?error=<code>`, and `src/scripts/contact-form.ts` shows that error's message at the top (focused, in a `role="alert"` box, tied to its field). Cloudflare Turnstile, the spam check, is the site's only script from another site: it loads on the Contact page only, and only when `contact_form.turnstile_site_key` in `links.json` is a real key. While it is `"PLACEHOLDER"`, the page shows no form and loads nothing from outside; each reason keeps the email address. For a test build, `PV_TURNSTILE_SITE_KEY` overrides the key.

### Account links and /listings.json (Phase 2, decision 0033)

All of this is off unless the city's settings have `accounts.url` (for us `https://my.phillyvolunteers.org`); empty or missing, nothing below exists in the build. With it set:

- **`/listings.json`**: every listing the calendar shows, dated and flexible, sensitive ones included, with exactly seventeen fields and nothing about any person: `id, title, org_name, org_id, series_id, place_id, start, start_time, end, area, sensitive, flexible, listing_language, cause, activities, team_required, min_age`. `org_id` and `series_id` are copied from the events file (null when there is none; `series_id` is always null on a flexible entry). `place_id` is not in the events file: the build works it out from `org_id` and the address (`src/lib/ids.ts`, recipe in `docs/EVENT-FORMAT.md`), null when either is missing. `start_time` is the start's local time of day, `HH:MM` in the settings' time zone, null on a flexible entry. `cause` (a cause id from the settings, or null), `activities` (a list of activity ids from the settings, `[]` when none; the event format calls it `activity`) and `team_required` (true for a Team Shift) are the same facts the listing's card and page show; the account pages' Your Recommended Shifts sorts by them (decision 0064). `min_age` is the listing's own minimum age in whole years, the age its page shows as "Ages {age} and up", always written and null when the organization states none; the account pages use it for teen profiles (decision 0065 point D). `sensitive` is `isSensitive()` from `src/lib/prepare.ts`, the same value the page's note uses; never an organization's history. An id the account pages cannot use (`^[a-z0-9][a-z0-9-]{0,79}$`) is left out and gets no account links. At most 20,000 listings and 5 MB, or the build stops. The CORS header for the account pages and `Referrer-Policy: no-referrer` are set by the deploy, not by this site (the private repo's upload check refuses a `_headers` file from the build).
- **Listing pages**: "Log this shift" (`<accounts.url>/log/#listing=<id>`, `/es/log/` from Spanish pages), on a sensitive listing an icon and a one-line note about what is kept after 30 days, and "Report a safety concern" (`/report/#listing=<id>`). The id goes after `#`, which browsers never send to a server.
- **Flexible Shift cards**: "Log this shift", each link named with its card's title for screen readers.
- **☆ links** on cards, listing pages and beside a host's name: to Your Recommended Shifts (`<accounts.url>/recommended/#add=series:<series_id>`, `#offer=host:<org_id>`, `#add=host:<org_id>` or `#add=flexible:<id>`; decision 0064, which replaces the old `/favorites/` page). Only the id, after `#`.
- **"I plan to go"** (decision 0066 item 4) next to the ☆ on every dated listing's page and on every Flexible Shift card (a flexible opportunity's only page of ours): `<accounts.url>/recommended/#plan=<id>` (`/es/recommended/` from Spanish pages). The same link for one-time, recurring, flexible and sensitive listings; the account page decides what it does (all dates of a series, a date for a flexible one, device-only for a sensitive one). Only the id, after `#`, no referrer.
- **Footer**: "Weekly email" (`<accounts.url>/weekly/`).
- **Every page**: `<meta name="referrer" content="no-referrer">`.

### The wish form on "No shifts match" (Phase 2, decision 0066 item 6)

"What shifts do you want more of or wish existed?" sits, always open, under the "No shifts match" message on the home, Flexible, Teams and MLK Day pages. It shows only when all four settings are set: `accounts.url`, `accounts.public_api_url`, `accounts.public_api_key` and `accounts.bot_check_site_key` (the Cloudflare Turnstile site key, public by design). With any one empty there is no form and no outside script, and the message works as before.

- **Choices**, all from the settings: day (Monday to Sunday), time of day (`time_of_day` keys), area (the `sections` of live areas), cause (every cause, civic action included), kind of shift (dated, flexible, team; never host types) and what the work is like (`activities`). Every question can be left blank. An optional typed idea, up to 300 characters counted as characters, read only by our team and never shown publicly.
- **The layout** (owner, 2026-11-18) matches the account site's form: the typed idea first, with the city's example above it (`wish_list.idea_example.<lang>`; empty shows a plain default), then five optional drop-down menus, one choice each: type, day, time, cause and location (sections of live areas). Activities are not asked. Sending needs the idea or at least one menu.
- **The bot check** (Turnstile) loads only when the person first focuses something in the form: no outside script before that. `src/scripts/wish-form.ts` adds it.
- **Sending**: `POST <accounts.public_api_url>/functions/v1/account-wish` with JSON `{captchaToken, days, times, sections, causes, types, activities, idea, language}` (each chosen menu as a one-item list; `activities` always empty), the public key as `apikey` and `Bearer`, no cookies and no referrer (`src/lib/wish.ts`). Replies: 202 received; 403 bot check; 400 idea too long, nothing chosen, or refused.
- **Kept in the browser**: only the month of the last answer (`pv-wish-answered`, such as `2026-11`), so the form can say "You can answer again next month." Nothing else.

### About page

`/en/about/` and `/es/about/` (decision 0025): nine sections, each with one of pv-design's drawings (`src/components/ui/aboutArt.ts`), linked from the header and footer. The listing, organization and neighborhood counts come from this build's data (`src/lib/about.ts`). If `aboutArt.ts` lacks a drawing, the build stops; if the file is missing, only test builds (`PV_TEST_BUILD=1`) draw placeholders. It prints as a handout, one section never split across pages.

### Share panel

Every card (dated, flexible, team) and the listing page has a share icon (decision 0027). It opens one panel per page (`components/SharePanel.astro`, a native dialog): Text message, WhatsApp, Facebook, X, Bluesky, Email, Copy link and Instagram. Each is a plain address built in the browser (`src/lib/share.ts`); no outside script, SDK or image loads, and nothing is sent to us. A flexible card shares the organization's page, which is where the card links. Email subjects never hold the listing's title (PROJECT.md 8.1). Instagram draws a 1080 × 1920 picture of the card on the device (`scripts/share-picture.ts`) and opens the device's share sheet, or saves the picture where that is not possible.

### Link previews

When someone shares a link on Facebook or a similar site, the post shows a picture, a title and a short description (decision 0014). Every page carries these tags (`og:*` and `twitter:card`) in its own language. The home page uses the site's name and `og.description`. A listing page uses exactly the home page's preview; only `og:url` points at the listing. No listing's title, date, organization or picture ever goes into a preview (owner, Q38). The pictures are `public/og/en.png` and `public/og/es.png`, 1200 × 630 px.

**Set `PV_SITE_URL` for previews to show a picture.** Facebook needs a full web address for the picture and the page. Without `PV_SITE_URL`, the build leaves out `og:image` and `og:url`, and a shared link shows text only.

## Checks

```sh
npm test               # logic (time of day, filters, campaign switch, open spots, calendar file) and built pages (link previews, robots.txt, what search engines are told, place line)
npm run check          # TypeScript and Astro type check
npm run check:licences # every npm package has an allowed licence (MIT, Apache-2.0, BSD, ISC, PSF-2.0, Python-2.0, BlueOak-1.0.0, CC0-1.0)
npm run check:strings  # after a build: any interface text missing from src/i18n/
```

## How it is put together

| Folder | What is in it | Who looks after it |
|---|---|---|
| `src/pages/` | Front door (sends people to their language; a real page for readers that run no scripts), home page, listing pages, 404, robots.txt, sitemap.xml | calendar site |
| `src/layouts/`, `src/components/*.astro` | Page frame, header, language switch, filter panel | calendar site |
| `src/lib/` | Reading the inputs, time zones, filters, the calendar file, listing words | calendar site |
| `src/scripts/` | Browser code: filters, heart, share, add to calendar | calendar site |
| `src/components/ui/`, `src/styles/` | Look and feel: cards, buttons, pills, drawings, colours | design |
| `src/i18n/` | Every word, in English and Spanish | languages |

Rules the code follows:

- **Every word comes from `src/i18n/`.** Organization names and titles are shown as the organization wrote them, marked with their language.
- **Filters run in the browser.** There is no form to submit, so filter choices never reach a server. They are kept for the open tab only.
- **Saved shifts (the heart) stay on the device** (`localStorage`). Nothing is sent anywhere.
- **"Add to my calendar" is made in the browser** from text already in the page, so no request records who saved which shift.
- **Report a problem** opens the visitor's email app, addressed to `site.contact_email`. The subject names the listing's id, never its title.
- **Campaign listings exist only when `features.campaigns` is true.** With it false, no campaign listing, filter choice or label is in the build.
- **Areas appear in the area filter only when the settings mark them `live`**, and only when there are two or more.
- **Where a shift is (decision 0013).** A card shows the section and neighborhood, such as "River Wards · Kensington"; only one known shows that one; neither shows the area name. Section names come from `sections` in the settings, like area names; with no `sections`, none are shown. The listing page lists address, neighborhood, section and area, skipping empty or repeated ones.
- **Open spots** show only when the organization's page gave them: "Full", or "6 spots left as of last night". Nothing is estimated.
- **No outside scripts, fonts or images.**

## Two packages replaced by empty stand-ins

We use Astro 7 because it has the security fixes. Astro 7 brings two packages whose licences this project does not allow, so each is replaced by an empty stand-in in `vendor/`, through `overrides` in `package.json`:

| Package | Licence | Why we can do without it |
|---|---|---|
| `sharp` (image library) | LGPL | The site processes no images; `astro.config.mjs` uses the pass-through image service. |
| `lightningcss` (CSS tool inside Vite) | MPL-2.0 | `astro.config.mjs` tells Vite to handle CSS with PostCSS and not to minify it. The CSS ships unminified (about 16 KB before compression). |

If anything ever calls a stand-in, the build stops with an error naming the setting to keep (for lightningcss: `lightningcss.bundleAsync was called, but lightningcss is not installed ... Keep vite.css.transformer 'postcss' ...`). `npm test` checks that the stand-ins are installed and that the settings are in place.

## Three packages held at patched versions

Astro lists `svgo`, an SVG clean-up tool, as a dependency. The newest svgo (4.1.0) still asks for versions of `css-select`, `css-what` and `domutils` that have known security advisories (December 2026), and no fixed release exists in the version lines it asks for. `overrides` in `package.json` therefore holds each at its fixed release:

| Package | svgo 4.1.0 would bring | Held at | Advisories fixed from |
|---|---|---|---|
| `css-select` | 6.0.0 | 7.0.0 | the first release that takes the fixed `css-what` and `domutils` |
| `css-what` | 7.0.0 | 8.1.0 | 8.1.0 |
| `domutils` | 3.2.2 | 4.1.2 | 4.1.0 (every release up to 4.0.2 is affected) |

The site never runs this code: Astro loads svgo only when a site switches SVG clean-up on in its settings, and this one does not. The CI step `npm audit --audit-level=high` reads the lock file all the same, so the old versions failed it.

Take these three lines out once svgo itself asks for fixed versions: remove them, run `npm install --package-lock-only --ignore-scripts`, and keep the change only if `npm audit` stays clean. Before switching SVG clean-up on, check svgo's output with these versions; svgo's authors have not tested the pairing.
