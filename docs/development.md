# Developer guide

How the code fits together and how to extend it.

## Stack

Astro (static output), strict TypeScript, plain CSS, Zod, sharp, Markdown. Browser code is small vanilla scripts. Tests use Vitest, Playwright with axe, and Lighthouse CI. Versions are pinned in `package.json`; `.nvmrc` names the Node version.

There is **no server, database or API to run**. Both kinds of page are plain files. A tracked page asks one address, a Google Apps Script web app belonging to the owner, for its totals.

## Two programs

| | Public page | Setup tool |
|---|---|---|
| Start | `npm run dev` / `build` | `npm run setup` (or `npm run edit`, which starts both) |
| Config | `astro.config.ts` | `astro.setup.config.ts` |
| Source | `src/` (`pages/`, `components/`) | `src/setup/` |
| Output | Static files in `dist/` | Runs locally only; cannot be built |

They share `src/core/`. The setup tool can write files, so it is a separate Astro project: nothing in it can end up in the published site.

## How the public page is built

```
site folder ── integrations/site.ts ── virtual:site ── pages/index.astro ── dist/
                 │  parse + validate                      │
                 └─ core/config/{load,schema}             └─ core/view.ts, components/
```

1. `astro.config.ts` asks `chooseSite()` (`integrations/site-dir.ts`) which folder to use, then calls `loadSite()` for it. Invalid settings or missing files stop here with readable errors.
2. `siteIntegration()` generates the `virtual:site` module. It imports **only the files the configuration names**, so other files are never published. It leaves `tracking` out of the exported config, and exports the totals address only for a tracked page. Types are in `src/env.d.ts`.
3. `core/view.ts` turns settings into exactly what is displayed (formatted money, progress, donor names). Anything it does not return is not rendered.
4. `pages/index.astro` assembles the components. `layouts/Layout.astro` adds metadata, theme and font tags.

`virtual:site` exists only at build time. Its contents reach visitors only through what components render, so **do not pass the config object to a client script**.

## Map

| Path | Contents |
|---|---|
| `src/core/config/schema.ts` | Every setting, its limits and default |
| `src/core/config/load.ts` | Parsing, error paths, advisory warnings |
| `src/core/config/edit.ts` | Changing one setting without losing others; address tidying; secret detection |
| `src/core/view.ts`, `money.ts`, `progress.ts`, `text.ts` | Display values; money as integer minor units |
| `src/core/donations.ts` | Basic mode donation records: totals, order and warnings; used by the build and the setup page |
| `src/core/figures.ts` | Words and numbers of the totals, shared by the build and the browser |
| `src/core/live.ts` | What a tracked page accepts, keeps and says |
| `src/core/config/transfer.ts` | The text that carries records to the spreadsheet |
| `src/core/appearance/` | Palettes, contrast, typography, title sizes, hover colors, theme CSS and head script |
| `src/core/story/format.ts` | Text editing behind the story buttons |
| `src/integrations/tracked.ts` | Adds the live totals script and its security policy to tracked builds only |
| `src/integrations/hosting.ts` | Writes `.nojekyll`, for GitHub Pages |
| `apps-script/` | Tracking in Google: sources in `src/`, and the built `Code.gs` an owner pastes |
| `src/core/strings.ts` | All text on the public page |
| `src/integrations/` | Site loading, font declarations, Markdown safety |
| `src/components/` | Page sections. `PhotoSlider.astro` is used for two or more photos |
| `src/client/` | Public browser scripts: theme, sharing, slider, live totals (tracked only) |
| `src/styles/global.css` | All public styles |
| `src/assets/fonts/` | Self-hosted WOFF2 files, licences and `manifest.json` |
| `src/setup/` | The setup tool (below) |
| `scripts/` | Test sites and servers, audit and demonstration builds, script build, `check-totals.ts` |
| `scripts/deploy.ts` | `npm run deploy`: builds the owner's page and replaces the `gh-pages` branch with it, through a temporary Git index. It refuses the sample and any branch that does not hold a published page |
| `tests/` | `unit/`, `browser/`, `fixtures/` (all fictional) |
| `site/` | Fictional sample. `private/` and `references/` are ignored by Git |

`src/core/` must not import Astro or any hosting platform: it runs in the build, in the browser and in tests.

## Donation figures in basic mode

`donations` (records) and `manual` (typed) are alternatives; the schema refuses both, so one source decides the totals. `calculate()` in `core/donations.ts` is the only place records are added up. `toCalculatedTotals()` in `core/config/edit.ts` is the only conversion, run from the setup page's button: typed figures become the opening balance and every entry is marked as included, so no figure changes. Never convert automatically.

A browser gives no value for a date it cannot read, so `badDates()` in `setup/client.ts` reports those separately.

## Title sizes, hover colors and form errors

- `appearance/title.ts` holds the four title sizes. Keep both ends in `rem` and the largest at most 2.5 times the smallest, so enlarged text still enlarges the title.
- `appearance/hover.ts` derives button hover colors from the final theme colors, custom ones included. They are not settings. Unit tests check that each change is visible and keeps text at 4.5:1.
- In the setup form, `report()` records which settings failed a deliberate check; `revalidate()` shows only those while editing. A list that adds, removes or moves entries must call `reindexed()` **before** storing the change, so messages stay with their entries.

## Live totals (tracked mode)

`components/LiveProgress.astro` builds the panel with a place for every figure; `client/live.ts` fills it from the totals address, once for each visit, without cookies or a referrer. The request starts in the page’s head (`earlyRequestScript()` in `integrations/tracked.ts`) and the script takes up that same promise, asking itself only if the head could not. The inline script’s hash is in the security policy; it runs before the policy’s `<meta>` element, and its address is fixed at build time.

- Everything received is checked by `readSummary()`, which carries on only the expected fields, and is set as text, never HTML.
- Only totals are kept in `localStorage`, under the totals address. **Never store names or the list of donations**: a withdrawn name must not come back.
- The page's own settings can hide more than was sent (names, count, how many donations), never show more.
- States (`data-state`): `loading` (nothing stored: still shapes), `cached` (stored totals shown while asking), `ready`, `stale` and `unavailable`. Show shapes only in `loading`.
- Nothing in the panel may move when figures arrive: until then each line holds unseen text of a likely length (`data-reserve`), which also sizes its shape; the number of donations has a line of its own, and the status has its lines reserved. Donation links never depend on the request.
- Screen readers: the figures are `aria-hidden` until real, the area is `aria-busy` until the answer, and the status says that totals are loading, then that they loaded or why not. Do not move focus.
- The status shows only the date of the totals; the exact time is in its `<time>` element. A stale total is shown with date and time.
- The security policy allows connections to the totals address and `script.googleusercontent.com`, where Google redirects. A basic page may connect nowhere else.
- The tracked page's JavaScript must stay within 12 KB compressed.
- Tests answer the request themselves. **Tests never contact Google.**

## Tracking in Google (`apps-script/`)

```
Gmail ── Parsers ── Ledger (rules) ── Sheet (tabs) ── Public (doGet) ── page
                     Importer ──┘        Menu (setup, triggers, bringing records in)
```

| File in `apps-script/src/` | Holds |
|---|---|
| `Parsers.gs` | Reading and sender checks. No Google service |
| `Ledger.gs` | Records, totals, possible repeats, import decisions, publication filtering. No Google service |
| `Sheet.gs` | Tab layout, reading and writing. Columns and settings are found by title |
| `Importer.gs` | Gmail, cursors, retries |
| `Public.gs` | `doGet`, the stored public answer and its cache |
| `Menu.gs` | What the owner runs, triggers, the one-time transfer |

- After any change run `npm run build:script`. `Code.gs` is what owners paste; a test fails if it is stale. Never edit it directly.
- The files share one scope: use `function` and `var` at the top level, and end private functions with `_` so Google's run menu hides them.
- Rules: status is the owner's intent. `evaluate_()` judges every row afresh each time and never deletes. A possible repeat holds the later row until **Checked: not a repeat**; "Checked against" remembers what was shown, so something new holds it again.
- Imports write the row, then the log. A rerun recognises both, so an interrupted run is simply repeated.
- Text from outside passes `safeText_()`, so a cell can never become a formula.
- `doGet` reads only the stored public answer and takes no input. **Never add `doPost`, parameters, or any spreadsheet or Gmail call to it.** Anything new that visitors may see must be added field by field in `publicTotals_()` and `answer_()`.
- One script project holds both the public answer and Gmail access, to keep setup to one paste and one deployment. The boundary is the code above; a second project would need its own deployment and a way to receive totals, which means a write address open to the internet.
- A web app runs the version last deployed. Owners must deploy a new version after updating.

Tests run `Code.gs` in `node:vm` against `tests/unit/fake-google.ts`, a stand-in spreadsheet and services, with made-up emails from `tests/unit/apps-script-helpers.ts`. **Never copy text from a real email into a fixture.** Raise `PARSER_VERSION` when reading rules change. Check a deployed web app from outside with `npm run check:totals -- <address>`.

## The setup tool

```
pages/setup/index.astro   the form (HTML)
client.ts                 holds the config object; fills and reads the form
  lists.ts                repeated entries (donations, social links)
  photos.ts, story.ts     photo and story editing
  campaign-updates.ts     the list and editor for campaign updates
api.ts                    requests to the local server
server/handler.ts         routes: state, thumbnail, save, photos
server/security.ts        which requests are allowed
server/files.ts           all file reading and writing
server/updates.ts         reading, checking, naming and writing an update's text
```

The raw config object is the source of truth. Editing a field writes **only that setting**, so unknown settings survive. `core/config` validates in the browser and again on the server before writing.

### Rules to keep

- Accept only loopback connections addressed to `localhost` or a loopback address.
- Require the per-start key, a matching origin and, for changes, a content type that other sites cannot send without permission. No CORS, no framing.
- Write targets are fixed in `server/files.ts`. **Never write to a path taken from a request.** The one exception to a fixed name is an update's file name, which must pass `isUpdateName()` and stay inside `content/updates/`.
- Never run it with `--host`, build it, or add publishing actions.
- Save only changed files, back each one up first, replace atomically and report conflicts.

These are covered by `tests/unit/setup-server.test.ts`. Keep the tests with any change.

## Extending

### Add a setting

1. **Schema:** add it to `core/config/schema.ts` with a default or `.optional()`, and a message a beginner understands.
2. **Advice** (optional): add a warning in `advice()` in `load.ts`.
3. **Display:** compute the value in `core/view.ts` if it needs logic, render it in a component, and put any words in `strings.ts`. A file setting also needs adding to `siteModule()` and `missingFiles()` in `integrations/site.ts`.
4. **Setup page:** add a field in `src/setup/pages/setup/index.astro`. The `path` connects it; no script is needed.
   ```astro
   <Field path="site.name" label="Site name" help="Shown in social previews." />
   <Checkbox path="sections.share" label="Show the share button" />
   ```
   `kind="number"` stores a number. For a value that is tidied when complete, add a `kind` in `Field.astro`, `read()` and `CONVERTED` in `client.ts`.
5. **A list of entries:** add an `<ol>` and a button to the page, then a `listEditor()` call in `client.ts` naming its columns.
6. **Help:** `<Help topic="my-topic" label="Help with my topic" />` needs a heading in `docs/setup.md` that produces the anchor `my-topic`. `guide="tracking"` or `guide="publishing"` opens those guides instead, which the tool shows through `src/setup/Guide.astro`. A test checks the links.
7. **Document** it in [configuration.md](configuration.md).
8. **Test:** `tests/unit/config.test.ts` and `view.test.ts`; add it to a fixture in `tests/fixtures/sites.ts` for browser tests.

### Add a page section

Create a component in `src/components/` and use it in `pages/index.astro`. Direct children of `.layout` are placed by grid areas in `global.css` (`.hero`, `.panel`, `.content`, `.recent`): put new content inside `.content`, or give a new child its own area. Render nothing, not an empty container, when there is no data. If the section stores anything or contacts another server, update the privacy text in `Footer.astro` and `strings.ts`.

### Add a way to pay

This is a scope change: agree it in the specification first. Providers are two explicit cases, not a plug-in system.

1. `schema.ts`: add it to `Provider` and `PAYMENT_METHODS`, with a settings object and its checks in the `superRefine`.
2. `view.ts`: give its address to `donationAction()`.
3. `strings.ts`: add the same keys under `providers` (`paymentNote` is `null` when there is nothing to ask of donors). Make no claim you cannot support from the provider's own terms.
4. `load.ts`: add warnings.
5. Setup page: add a radio to `METHODS`, a field group, and show it in `adjust()` in `client.ts`.
6. Tests: a fixture, `donation.spec.ts` (stub the provider's address) and the privacy scan.

The button's icon is `components/ExternalIcon.astro`.

### Add a color palette

Add the id to `PALETTE_IDS` and an entry with `light` and `dark` to `PALETTES` in `core/appearance/palettes.ts`. The schema and setup page pick it up. Contrast tests run on every palette. Update the table in [configuration.md](configuration.md).

### Add a font pair

1. Put WOFF2 files and the licence in `src/assets/fonts/<font-id>/`.
2. Describe them in `manifest.json`. **List the upright Latin file first**: it is the one preloaded.
3. Add the pair to `TYPOGRAPHY_IDS` and `TYPOGRAPHY` in `typography.ts`.
4. For the setup page sample, add an `@font-face` named `setup-<font-id>` in `src/setup/setup.css`.
5. Update the expected family count in `tests/unit/fonts.test.ts`, then check sizes and layout.

### Add a browser script

Put it in `src/client/`, and import it with a `<script>` **inside** the component's root element. Controls that need it get the class `needs-js`, and the page must still work without it. Update the script count and size limit in `tests/browser/output.spec.ts`.

### Allow an external resource

The content security policy in `astro.config.ts` starts from `default-src 'none'`. A new font, image host, frame or request is blocked until a directive allows it. The project's rules are no third-party scripts and nothing from a payment company before the donor opens the link, so treat this as a scope change. The one approved exception is Google Tag Manager, when `analytics.googleTagManagerId` is set (`integrations/analytics.ts`). It keeps `'unsafe-inline'` and `'unsafe-eval'` out of the policy, so custom HTML tags and custom JavaScript variables in a container do not run. Tests answer Google's addresses themselves.

### Add a setup server action

Add a route in `server/handler.ts` that calls `check()` first, with `null` for reading or the exact content type for changes. Put file work in `server/files.ts` with a fixed destination, run changes through `inTurn()`, and add tests for refused requests.

## Decisions to keep

- A donation button is a plain link opening its provider in a new tab: PayPal, Cash App or both. No payment script, SDK or popup. The new tab is told by the icon, the `title` and hidden text in the link (`strings.newTab`), not by a visible sentence.
- Text for screen readers only takes the `sr-only` class (`styles/global.css`), on the public page and the setup page. Do not use it on anything that can take focus.
- Money is integer minor units; amounts enter as strings.
- All CSS is inline, from one set of sources. Only the chosen pair's upright Latin fonts are preloaded.
- WCAG 2.2 AA: native elements first, visible focus, 320px reflow, works without JavaScript.
- Nothing moves by itself.
- No real PayPal button ID, Cash App name or personal data in committed files. Fictional ones start with `FICTIONAL` or `EXAMPLE`.
- New dependencies need a demonstrated need.

## Which site folder, preview and edit

`chooseSite()` in `src/integrations/site-dir.ts` is the only place that picks the folder. `astro.config.ts` and `astro.setup.config.ts` use it, and `npm run edit` passes its answer to both servers through `SITE_DIR`.

1. `SITE_DIR` when set (`site` is the sample, `private/site` your own page, anything else is custom).
2. `private/site` when it holds `site.config.json`.
3. An error when `private/site` exists without one: never the sample.
4. Otherwise `site`.

CI and a fresh clone have no `private/`, so they get the sample. The demonstration build (`scripts/build-demo.ts`), the test sites and the audit sites all pass `SITE_DIR` themselves. `scripts/deploy.ts` keeps its own stricter rule: `SITE_DIR` or `private/site`, never the sample, and it names the folder to the build explicitly. Do not make any workflow depend on the default when it needs a particular site.

- **`npm run edit`** (`scripts/edit.ts`) finds a free port for each server from 4330 and 4321 upwards, starts the setup tool and a development server on the same folder, tells the setup tool the preview address (`SETUP_PREVIEW_URL`), and stops both on Ctrl+C or when either stops. It is outside the setup tool on purpose: the tool never starts processes, builds or publishes.
- **`npm run preview`** (`scripts/preview.ts`) shows `dist/` only if the last build recorded the same site folder. Each build writes `.astro/build-info.json` (outside `dist/`, so nothing about your folders is published). A build of another site, or none, is refused; a build older than your files gets a warning.
- **Development refresh:** `siteIntegration()` invalidates the `virtual:site` module when a file in `content/` is added or removed, and when an update changes, because the title and date are read into that module. `tests/browser/preview-refresh.spec.ts` checks this in a browser.

### Campaign updates in the setup tool

Updates are the individual Markdown files in `content/updates/`. They stay the source of truth: there is no index or database.

- The page sends new updates (no name) and changed ones (a name and the version read) with the ordinary save request, with `deletions` for removals. `planUpdates()` in `server/files.ts` turns them into the same conflict-checked, backed-up, atomic writes as the story. Backups of updates are prefixed `update-`, so they never push out the story's.
- The file name is the identity. It is chosen once (`newName()`: date and title slug, then `-2`, `-3`), compared without regard to letter case, and never changed by an edit. Requests may only name `*.md` files without folders or a leading dot (`isUpdateName()`).
- `updateFile()` rewrites only the title and date lines, and only when they changed. Other lines at the top, and the file's line endings, are kept. Files whose title or date cannot be read are listed with a problem and can be repaired.
- Validation (`checkUpdate()`) runs again on the server. A new empty entry is never reported before the owner chooses Done or Save.

## Environment variables

| Variable | Used by | Meaning |
|---|---|---|
| `SITE_DIR` | dev, build, preview, setup, edit | Site folder. Always wins. Without it: `private/site` when it has a `site.config.json`, an error when `private/site` exists without one, otherwise `site` (see below) |
| `SETUP_PREVIEW_URL` | setup | Where a preview runs, so the setup page can link it. Set by `npm run edit` |
| `EDIT_NO_BROWSER`, `EDIT_STOP_ON_STDIN_CLOSE` | edit | Do not open a browser; stop when standard input closes (for tests and wrappers) |
| `BROWSER` | edit | A command to open the two addresses with, instead of the system's default opener |
| `OUT_DIR` | build | Output folder (default `dist`). On Windows, same drive as the project |
| `ASTRO_TELEMETRY_DISABLED` | Astro | Set to `1` to turn off Astro's telemetry |
| `SETUP_CACHE_DIR` | setup | Separate cache, for tests running several servers |

## Testing

First time only: `npx playwright install chromium firefox webkit`. Lighthouse also needs Chrome.

| Command | Runs |
|---|---|
| `npm run format:check`, `npm run lint`, `npm run check` | Prettier, ESLint, types |
| `npm test` | Unit tests |
| `npm run test:browser` | Builds fictional sites, then Playwright in three engines |
| `npm run lighthouse` | Mobile and desktop audits of the sample as a basic and a tracked page, with made-up links and totals. Targets: desktop 100 in all four; mobile performance 90 or higher, the rest 100 |
| `npm run verify` | All of the above and a build |

Every test names its site folder with `SITE_DIR`. `npm run verify` also runs `npm run build` with no `SITE_DIR`, which builds your `private/site` when you have one and the sample in CI. Set `SITE_DIR=site` to build the sample on purpose.

- `tests/fixtures/sites.ts` defines the test sites; `scripts/build-test-sites.ts` writes them to the ignored `.test-sites/`.
- Ports: 4400, 4405 and 4406 (built sites; the last is the tracked one), 4407 and 4408 (audit of the tracked page and its totals), 4401 (setup page), 4420 upwards (setup servers that save, one per worker).
- `tests/browser/fixtures.ts` blocks every request leaving the test ports and fails a test on page errors. **Tests must never contact PayPal, Cash App or Google.**
- **Tests must never write to the real `site/` folder.**
- To run one file: `npm run test:sites`, then `npx playwright test slider`.
- On failure, see `npx playwright show-report` and `.test-sites/logs/`.

### Test setup servers answer on both loopback addresses

On Windows, `localhost` makes the dev server listen on `::1` only. Firefox tries `127.0.0.1` first, so its connections were refused before it tried `::1`; in some full runs a test then failed with `NS_ERROR_CONNECTION_REFUSED`. This did not depend on startup: the server was ready and serving other tests. The built-site server had the same failure until it listened on both addresses, and none since. `scripts/serve-setup-tests.ts` now does the same for the setup servers, passing the second loopback address on, and readiness waits for both. No retries or timeouts were added. `npm run setup` itself is unchanged and still listens on one loopback address.

The failure could not be reproduced on demand, so the cause rests on Firefox's network log (each connection refused on `127.0.0.1`, then retried) and on where failures did and did not occur.

Separately, Firefox tabs have crashed during accessibility scans of the setup page. Those scans are skipped in Firefox where noted and run in the other two engines.

### Lighthouse results

Measured November 30, 2026 with Lighthouse 13.6.0 and Chrome 158 on Windows 11, Node 26.13.1. Each figure is the median of three runs. Local builds are the fictional sample with both payment buttons, analytics off and, when tracked, totals mocked on the same computer. The live demo is the published basic page, which was one style change behind the audited local code.

| Page | Device | Performance, runs | FCP | LCP | TBT | CLS | Page weight |
|---|---|---|---:|---:|---:|---:|---:|
| Basic, local | Mobile | 99, 99, 99 | 0.60 s | 1.58 s | 123 ms | 0 | 108 KB |
| Basic, local | Desktop | 100, 100, 100 | 0.21 s | 0.35 s | 0 ms | 0 | 108 KB |
| Tracked, local | Mobile | 99, 99, 99 | 0.64 s | 1.58 s | 101 ms | 0 | 111 KB |
| Tracked, local | Desktop | 100, 100, 100 | 0.21 s | 0.36 s | 0 ms | 0 | 111 KB |
| Live demo | Mobile | 93, 96, 83 | 0.90 s | 1.53 s | 310 ms | 0 | 106 KB |
| Live demo | Desktop | 100, 100, 100 | 0.25 s | 0.32 s | 0 ms | 0 | 106 KB |

Accessibility, best practices and SEO were 100 in every run. Compressed JavaScript was 1.2 KB on the basic page and 3.8 KB on the tracked one. The sample's illustrations are far smaller than typical photographs.

The local rows are a repeat with the computer otherwise idle. In the `npm run verify` run just before it, which audits straight after the browser tests, performance was:

| Page | Mobile runs | Desktop runs |
|---|---|---|
| Basic | 99, 99, 73 | 100, 87, 100 |
| Tracked | 99, 99, 99 | 87, 100, 97 |

Every score below 99 in that set came with high total blocking time. The audits warn about performance without failing, so read the scores and not only the exit code. Not measured: Google Analytics, GTmetrix, field Core Web Vitals or the real tracking service.

### Checks on GitHub

`.github/workflows/ci.yml` has two jobs:

| Job | Runs | When |
|---|---|---|
| Quick checks | Format, lint, types, unit tests and a build | Every push to `main`, and pull requests |
| Browser and performance tests | Playwright and Lighthouse | Only when started by hand: **Actions**, **CI**, **Run workflow** |

Run the second before a release, or run `npm run verify` on your computer. A passing quick check says nothing about the browser or performance tests.

## Windows notes

Programs that read or watch files (sync tools, scanners, running dev servers) can briefly lock them. The setup tool retries replacements and reads photos into memory for this reason.
