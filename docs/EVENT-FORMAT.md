# Shared event format

Every scraper turns a public volunteer calendar into listings in this format. The pipeline gathers them into one `events.json` file, and the calendar website reads that file. Programs with no set times use a sister format, described under "Flexible opportunities" at the end of this page.

The format is defined in two JSON Schema files (draft 2020-12). This page explains them in plain words. If this page and the schema disagree, the schema wins; report it as a bug.

| File | What it checks |
|---|---|
| `docs/event.schema.json` | One listing |
| `docs/events-file.schema.json` | The whole `events.json` file |
| `docs/examples/events.sample.json` | A small sample file of made-up events that passes both |

## The events.json file

```json
{ "generated_at": "2026-10-13T06:00:00-04:00", "events": [ ... ] }
```

- `generated_at`: when the pipeline wrote the file, with a UTC offset.
- `events`: every listing. Each `id` appears once. JSON Schema cannot check that, so the pipeline and tests do.

No other top-level fields are allowed.

## One listing

Every field in the first table must be present in every listing, even when its value is unknown. Some groups are optional, so older files still pass: `section` (marked optional in the table), and the tag, open-spots, team, kid-friendly and favorites-id fields in the later tables. Two more groups are added by the pipeline only when it has something to put in them: the map point and machine translations. No other fields are allowed, so nothing extra (above all, nothing about people) can slip in.

| Field | Type | Notes |
|---|---|---|
| id | text | Stable across runs: a hash of `source_id` and the source's own event id |
| org_name | text | As the organization writes it |
| title | text | In the language the organization wrote it |
| start | date-time with offset | For example `2026-10-20T18:00:00-04:00` |
| end | date-time with offset, or null | null when the source gives no end time |
| address | text or null | |
| area | area id | An `id` from the city's settings file, for example `philadelphia` (an example city, as in the sample). Lowercase letters, digits and hyphens. Never a place name typed by the scraper |
| section | section id, or null (optional) | An `id` from the city's section list in its settings file, for example `river-wards` or `west` (example city). Same id rules as `area`. null when unknown. See "Section" below |
| neighborhood_or_town | text or null | A value the source gives always wins. When the source gives none, the pipeline may fill it from the city's ZIP table (see "Section" below) |
| cause | cause id, or null | An id from the city's cause list in its settings file, for example `food` or `parks-and-trees`. Same id rules as `area`. The listing-quality step maps the source's own words ("Hunger", "Food Access") to an id. null when unknown. Each city has its own list, so the schema does not fix the values |
| type | `service`, `training`, `campaign`, `protest_action` | |
| sensitive | true or false | Always true for `protest_action`. Also true for anything immigration-related or flagged sensitive. When unsure, true |
| photos_allowed | true or false | false when the listing says "no photos". Write true when the source says nothing |
| signup_url | web address | The organization's own page for joining. Sign-ups never happen on the hub |
| join_method | `drop_in`, `signup`, `application`, `unknown` | What a volunteer must do before turning up (see below) |
| min_age | whole number or null | Youngest age allowed |
| listing_language | language tag | BCP 47, for example `en` or `es`. The language the organization wrote the listing in |
| spanish_spoken | true, false or `"unknown"` | |
| training_required | true, false or null | |
| clearances_required | true, false or null | Background checks or clearances |
| group_friendly | true, false or null | |
| recurring | true or false | true when the shift repeats on a schedule |
| recurrence_rule | iCalendar RRULE or null | Without the `RRULE:` prefix, for example `FREQ=MONTHLY;BYDAY=3TH` (third Thursday each month). Set only when the source or poster gives the schedule. If it is set, `recurring` must be true |
| source_url | web address | The public page the facts came from |
| source_id | text | Matches the entry in the city's source list |
| last_seen_at | date-time with offset | When the pipeline last saw the listing on its source. Shown as "last checked" |

### Section (optional)

`section` is a broad part of the area, so a card can say where in the city a shift is, for example "River Wards · Kensington".

- The pipeline fills it from the five-digit ZIP code at the end of `address`, using the city's ZIP table in its settings file. The same lookup gives `neighborhood_or_town` only when the source gave none.
- No address, no ZIP code, or a ZIP code not in the table: `section` is null. Never guess.
- Older files may leave it out. New output should always write it (null when unknown).

### Tags: host, faith tradition, activity (optional)

These three fields help people filter: "faith-hosted only", "outdoors", "with animals". They describe the host and the work, never the volunteers. Like `area` and `cause`, each value is an id from the city's settings file, and each city has its own lists, so the schema does not fix the values.

| Field | Type | Notes |
|---|---|---|
| host_type | host type id, or null | Who runs the shift, for example `nonprofit`, `government`, `faith-based`, `school-or-university`, `mutual-aid`, `business-led` |
| faith_tradition | faith tradition id, or null | Only when `host_type` is `faith-based`, for example `christian`, `jewish`, `interfaith`, `other`. null for every other host |
| activity | list of activity ids, or null | Any number, for example `["outdoors", "physical"]`. Each id once. null when unknown, never an empty list |

- Record them from the organization's own pages. Never guess: null is the only way to say "unknown".
- A `business-led` listing tells volunteers plainly that a business organized the day and may count the work and its impact as its own.
- Ids follow the same rules as `area` and `cause`: lowercase letters, digits and hyphens. Whether an id is on the city's list is checked against its settings file, not here.
- Older files may leave all three out. New output should always write them (null when unknown).

### Open spots (optional)

These three fields say whether a shift still has room. They are optional, so files written before they existed still pass.

| Field | Type | Notes |
|---|---|---|
| spots_left | whole number (0 or more) or null | Open spots, as the organization's own page shows them |
| spots_total | whole number (1 or more) or null | Total spots, as the organization's own page shows them |
| full | true or false, default false | true when the organization's own page says the shift is full |

- Take them only from the organization's own page, in the same read that sets `last_seen_at`. `last_seen_at` is the time of the count, so there is no separate "checked at" date. The site shows, for example, "6 spots left as of last night".
- Never estimate. If the page shows no count, write null. Do not fill in a "typical" number.
- Read the count only. Never read or store who signed up (scraper rule 5).
- A full listing stays on the calendar and shows "Full". It must not show open spots: when `full` is true, `spots_left` is 0 or null.
- Sensitive listings may show counts too, by the owner's decision (decision 0008): a kitchen shift for a protest group can still have a limit. Only the current count is kept, with no history of past counts.
- New scraper output should always write all three (`null`, `null`, `false` when the page shows nothing), so a listing has one way to say "no count". Leaving them out is allowed only so older files still pass.

### Volunteer Teams (optional)

Some activities need a team, not one person: for example, a team of three or more buys the groceries and cooks a supper (decision 0020). The site shows these with a **Volunteer Team** tag. This is different from `group_friendly`, which only says groups are welcome.

| Field | Type | Notes |
|---|---|---|
| team_required | true or false, default false | true when the organization asks people to come or sign up as a team |
| team_size | text or null | The team size, in the organization's own words, for example "3 or more" |
| team_task | text or null | What the team does, in the organization's own words, for example "buy the groceries and cook supper for 40" |

- Set `team_required` to true only when the organization says a team is needed. Never guess it from the kind of work.
- `team_size` and `team_task` copy the organization's words. If it does not say, write null.
- All three are optional, so older files still pass. New output should write all three (`false`, `null`, `null` when the page says nothing about teams).
- Flexible opportunities can carry the same three fields.

### Kid friendly (optional)

Parents can look for shifts they can bring children to (decision 0082). One field says whether children can come, and who says so.

| Field | Type | Notes |
|---|---|---|
| kid_friendly | `org`, `assumed`, `teen`, or null | Shown as "Kid friendly", "Kid friendly (our guess)" or "Teen". null: not tagged |

- `org`: the organization says children are welcome, for example "all ages", "families welcome" or "kids with an adult", or its `min_age` is under the city's child age (13 in the example city).
- `teen`: `min_age` is from the child age up to just below the city's adult age (13 to 17 in the example city). The site still shows teen shifts under its Kid friendly filter.
- `assumed`: our guess from the kind of work, such as tree planting, a community garden, a farm, an orchard or a harvest, when the organization says nothing either way. The site adds a note to check with the organization before bringing children. The guess looks for the city's work words in:
  - the title;
  - the description, which is read for this and then dropped: it is never written to the listing, so it is not a field here;
  - the names of the listing's cause and activities;
  - the organization's name, when it clearly says garden, farm or orchard.
- null: adults only, a `min_age` at or above the adult age, or nothing known.
- The organization's own words always win over our guess, either way: if it says adults only, the listing is null even for garden work. When the signs are unclear, write null.
- Never `assumed` on a sensitive listing. The schema checks this. An organization's own statement on a sensitive listing may still show, like any other fact.
- The ages and the words that count come from the city's settings file, so each city sets its own.
- Optional, so older files still pass. New output should always write it (null when not tagged).
- Flexible opportunities can carry the same field.

### Map point (optional)

The site's maps (decision 0035) put each listing on a map. The pipeline, not the scraper, adds the point after it reads the address.

| Field | Type | Notes |
|---|---|---|
| lat | number from -90 to 90 | Latitude, decimal degrees |
| lon | number from -180 to 180 | Longitude, decimal degrees |
| approximate | true or false | true: the point is the center of the listing's area (ZIP code, neighborhood or section), shown as "Approximate area", with no directions. false: the point is the published address |

- All three together, or none. A listing with only some of them fails.
- Left out completely when there is no point, for example no address or an address that did not match. Never null, never 0, and never guessed.
- A sensitive listing gets a point the same way as any other: the meetup place the organization itself published (owner, Q119).
- Flexible opportunities can carry the same three fields.

### Ids for favorites: org_id and series_id (optional)

A volunteer can save a recurring shift or a host organization as a favorite. A favorite is kept as an id, never a name, so each listing carries two more ids. Both are optional so older files still pass; new output always writes them (`null` when there is none).

| Field | Type | Notes |
|---|---|---|
| org_id | `o-` and 16 hex characters, or null | The same organization gets the same id in every listing, every source and every run. null only when the normalized name is empty |
| series_id | `s-` and 16 hex characters, or null | Only on a listing with `recurring: true`: the same id for every date of one repeating shift. null on every other listing |

**Normalizing an organization name** (the same steps the pipeline already uses to match names):

1. Unicode NFKD, then drop the combining marks (accents), then case-fold.
2. Replace `&` with ` and `.
3. Replace every run of characters that are not `a`-`z` or `0`-`9` with one space, and split into words.
4. Drop a first word `the`. Then, while the last word is one of `inc`, `incorporated`, `llc`, `ltd`, `co`, `corp`, `corporation`, `org`, drop it.
5. Join the words with single spaces. For example "The Food Trust, Inc." becomes `food trust`.

**org_id** = `o-` + the first 16 hex characters (lowercase) of SHA-256 over the UTF-8 text `org-id`, the byte 0x1F, and the normalized name. The `org-id` prefix keeps it from matching any other fingerprint made from the same name.

**series_id** = `s-` + the first 16 hex characters of SHA-256 over the UTF-8 text joined by the byte 0x1F:

- when the source gives its own key for the series (for example a repeating event's parent id): `series`, `source_id`, that key;
- otherwise: `series`, `source_id`, the normalized organization name, `recurrence_rule`.

If the listing is recurring but has neither a series key nor a `recurrence_rule`, `series_id` is null: there is no safe way to tell its dates belong together. Never use the title or the date in the recipe; a title can be reworded and the date changes with every shift.

- A sensitive listing gets both ids the same way as any other. What the site does with a favorite of a sensitive listing is decided by the site, not the format.
- Flexible opportunities carry `org_id` too, but never `series_id`.

### place_id: worked out by the site, not in events.json

Published tips from earlier volunteers can be tied to a place, so a tip stays useful week after week. The key for a place is `place_id`. It is **not a field in events.json** or in the opportunities file, and scrapers never write it. The calendar site works it out when it builds, from each listing's `org_id` and `address`, and puts it in the site's `/listings.json`. The account database only checks its shape.

| Field | Type | Notes |
|---|---|---|
| place_id | `p-` and 16 hex characters, or null | The same organization at the same address gets the same id in every listing and every build. null when `org_id` is null or the normalized address is empty |

**Normalizing an address**: the name steps 1, 2, 3 and 5 above, with nothing dropped (no step 4: a first word `the` and the suffixes stay). For example "The Café & Garden, 12 Main St." becomes `the cafe and garden 12 main st`.

**place_id** = `p-` + the first 16 hex characters (lowercase) of SHA-256 over the UTF-8 text `place`, the byte 0x1F, the listing's whole `org_id` (with its `o-`), the byte 0x1F, and the normalized address.

- A sensitive listing gets a `place_id` the same way as any other.
- A flexible opportunity gets one too, when it has an `org_id` and an address.

### Note (optional)

A short note that no tag on the card carries, for example "40-hour training", "Orientation on your first day" or "Email first". The site shows it at the bottom of the card, under More info, and on the listing page.

| Field | Type | Notes |
|---|---|---|
| note | text or null | At most 120 characters, in the listing's language |

- Written by whoever keeps the listings, for hand-entered listings. A scraper never fills it.
- Do not repeat what a tag already says ("Apply first", "Training required", "Background checks required", "Ages 18 and up"). Set the listing's fields for those.
- Optional, so older files still pass. Leave it out or write null when there is none.
- Flexible opportunities can carry it too.

### Machine translations (optional)

On a page in another language, the site shows the organization's own words machine translated, labeled "Translated automatically", with the original one tap away (decision 0036). The pipeline adds them after the run.

```json
"machine_translations": { "es": { "title": "Turno de voluntariado en la cocina", "team_task": "cocinar la cena para 40" } }
```

- Keyed by a language code: two or three lowercase letters, for example `es`.
- Each language holds at least one of `title`, `team_task` and `note`, never empty text. A flexible opportunity may also hold `commitment`.
- Never holds the organization's name, the address or any other field. Those always stay as the organization wrote them.
- Left out (or `{}`) when nothing is translated. The original `title` and `team_task` are never replaced.

### join_method

- `drop_in`: just show up.
- `signup`: reserve a place first; no reply needed.
- `application`: apply and wait for the organization to answer.
- `unknown`: the source does not say. The site shows "check with the organizer".

## When a fact is unknown: never guess

If the source does not say, record that it does not say. Each field has exactly one way to do this:

- `join_method` and `spanish_spoken` use the text `"unknown"`, because the site shows those two to visitors as "unknown" or "check with the organizer". They are never null.
- Every other field that can be unknown uses `null`: `end`, `address`, `section`, `neighborhood_or_town`, `cause`, `host_type`, `faith_tradition`, `activity`, `min_age`, `training_required`, `clearances_required`, `group_friendly`, `team_size`, `team_task`, `kid_friendly`, `recurrence_rule`.
- `photos_allowed` is the one field with a default: true, unless the listing says "no photos".
- `sensitive` has no unknown: when unsure, write true.
- `org_id` and `series_id` use `null` when there is none (see "Ids for favorites").
- `spots_left` and `spots_total` use `null` when the page shows no count; `full` is false unless the page says full. All three may be left out of older files.

## Rules the schema checks

- A `protest_action` listing must have `sensitive: true`.
- A listing with a `recurrence_rule` must have `recurring: true`.
- A listing with a `series_id` must have `recurring: true`; `org_id` and `series_id`, when not null, must have their fixed shape (`o-` or `s-` and 16 lowercase hex characters).
- A listing with `full: true` must have `spots_left` of 0 or null.
- `lat`, `lon` and `approximate` come together or not at all, and `lat` and `lon` are in range.
- `machine_translations` holds only `title`, `team_task` and `note` (plus `commitment` for a flexible opportunity), under language codes.
- `note`, when not null, is 1 to 120 characters.
- Dates must include a UTC offset (`Z` or `-04:00`).
- `area`, and `section`, `cause`, `host_type`, `faith_tradition` and each `activity` when not null, must look like an id: lowercase letters, digits and hyphens. Whether it is on the city's lists is checked against the city's settings file, not here.
- `activity`, when not null, lists at least one id and no id twice.
- A sensitive listing never has `kid_friendly: "assumed"`.

## Nothing city-specific

The format names no city. Area ids, section ids, cause ids, host type, faith tradition and activity ids, the region name and languages come from the settings file each city supplies. Philadelphia appears only as the example: in the sample file and in example values on this page.

## Validating a file

Load both schema files into your validator. The file schema refers to the listing schema by its id, `urn:citywide-volunteers:schema:event`. Turn on format checking so dates and web addresses are checked too.

## What a listing never holds

Scrapers never output names of attendees, counts by name, or sign-up lists. The open-spots fields hold only the numbers the organization itself shows to the public. They store facts and a link back, not the organization's full description or images. Contact email addresses for organizations are not part of this format either; they are not published.

## Flexible opportunities

Some volunteer programs have no set dates or times: you contact the organization and schedule with them. Examples are dog outings from a shelter or open garden help. These are **flexible opportunities**. They do not go in `events.json`, and the calendar's day and time filters never see them. The pipeline writes them to a separate file, `opportunities.json`, and the site shows them on their own page.

| File | What it checks |
|---|---|
| `docs/opportunity.schema.json` | One flexible opportunity |
| `docs/opportunities-file.schema.json` | The whole `opportunities.json` file |
| `docs/examples/opportunities.sample.json` | A small sample file of made-up programs that passes both |

```json
{ "generated_at": "2026-11-05T06:00:00-05:00", "opportunities": [ ... ] }
```

- **Same fields as a listing, without the dates.** An opportunity has these listing fields, with the same meaning and the same rules: `id, org_name, title, address, area, section, neighborhood_or_town, cause, type, sensitive, photos_allowed, signup_url, join_method, min_age, listing_language, spanish_spoken, training_required, clearances_required, group_friendly, source_url, source_id, last_seen_at, host_type, faith_tradition, activity`, and optionally `org_id`, `team_required, team_size, team_task`, `kid_friendly` and the map point `lat, lon, approximate`. The opportunity schema points at the listing schema for each of them, so the two cannot drift apart.
- **No `start`, `end`, `recurring` or `recurrence_rule`.** A schedule is never guessed from opening hours. If an organization publishes real dates, those dates are listings in `events.json` instead.
- **No open-spots fields** (`spots_left`, `spots_total`, `full`).
- **One extra field, `commitment`:** the time the organization asks for, in its own words, for example "2 hours a week for 6 months". `null` when the organization does not say. Never worked out by us.
- **Every field is required**, except the team fields, `kid_friendly`, the map point, `org_id` and `machine_translations`. This is a new file with no older copies, so `section`, `host_type`, `faith_tradition` and `activity` are always written (`null` when not known).
- **`machine_translations`** has the same shape as in a listing, and may also translate `commitment`.
- **Same unknown rules:** `join_method` and `spanish_spoken` use `"unknown"`; every other unknown is `null`. A `protest_action` program must have `sensitive: true`.
- `section` and `neighborhood_or_town` come from the address in the same way as for listings.
- Each `id` appears once in the file. JSON Schema cannot check that, so the pipeline and tests do.

To validate, load three schema files into one validator: the listing schema (`urn:citywide-volunteers:schema:event`), the opportunity schema (`urn:citywide-volunteers:schema:opportunity`) and the file schema. Turn on format checking, as for `events.json`.
