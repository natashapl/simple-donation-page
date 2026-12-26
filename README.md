# Simple Donation Page

Simple Donation Page is a lightweight, customizable, open-source donation website built with Astro and TypeScript, with an emphasis on accessibility, performance and donor privacy.

Create a fundraising page or accept ongoing support through your own PayPal or Cash App account. Customize it with a setup tool that runs in your browser on your own computer, then publish it on a static host.

**[Try the live demo](https://natashapl.github.io/simple-donation-page/)** · **[Support this project](#support-this-project)**

The demo shows a fictional fundraiser and does not accept donations.

![The sample fundraiser page with a title, a photo with arrow and dot controls, the start of the story, and a panel showing 1,475 dollars raised of a 6,000 dollar goal above a notice that donations are turned off](docs/images/page.png)

**Already set up?** Go to [Updating your donation page](#updating-your-donation-page).

**On this page:** [Features](#features) · [Engineering highlights](#engineering-highlights) · [Lighthouse results](#lighthouse-results) · [Donation tracking](#donation-tracking) · [**Getting started**](#getting-started) · [**Updating your donation page**](#updating-your-donation-page) · [Documentation](#documentation) · [Project status](#project-status) · [Support this project](#support-this-project)

## Features

- **Two page types:** a fundraiser with a goal and progress bar, or a general support page.
- **Direct payments:** PayPal, Cash App or both, through links to your own accounts.
- **Local setup tool:** change text, photos, appearance and donations without editing most settings by hand.
- **Content:** a story and dated campaign updates you write in the setup tool, with Markdown formatting buttons, a photo carousel, recent donations, contact and social links, and sharing.
- **Appearance:** four color palettes, four font pairings, custom colors, title sizes, and light and dark themes.
- **Donation records:** enter donations and an opening balance, and the page calculates the totals.
- **Optional automatic tracking:** import PayPal, Cash App and GoFundMe email notifications from Gmail into your own Google Sheet.
- **Donor privacy:** donations appear as anonymous unless a donor asks to be named and you approve it.
- **Static hosting:** plain files, with no application server or database to run.

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/images/setup-details.png" width="100%" alt="Setup tool, Website details: fields for the recipient name, page title, page type, website URL, currency and locale"></td>
    <td width="33%" valign="top"><img src="docs/images/setup-photos.png" width="100%" alt="Setup tool, Photos: two photos, each with a description and buttons to reorder or remove it"></td>
    <td width="33%" valign="top"><img src="docs/images/setup-appearance.png" width="100%" alt="Setup tool, Appearance: a choice of four color palettes and four font pairings"></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/setup-contents.png" width="100%" alt="Setup tool, top of the page: a notice naming the folder being edited and a numbered list of the 13 sections"></td>
    <td width="50%" valign="top"><img src="docs/images/setup-updates.png" width="100%" alt="Setup tool, Campaign updates: a list of updates with Edit and Delete buttons, and an editor with title, date and text fields"></td>
  </tr>
</table>

## Engineering highlights

### Performance

- Static HTML with a few small TypeScript scripts and no client-side UI framework. By default, no third-party scripts or payment SDKs.
- Inlined CSS and self-hosted WOFF2 fonts. Only the chosen pairing is published, and only its two main files are preloaded.
- Photos resized to AVIF and WebP, with the main photo loaded first.
- Live totals never delay the donation buttons. Returning visitors see stored totals at once, and first-time visitors see placeholders that hold the layout.
- Size budgets enforced by tests, including 8 KB of compressed JavaScript for a basic page and 12 KB with live totals.

### Accessibility

[WCAG 2.2](https://www.w3.org/TR/WCAG22/) Level AA is the design and testing target.

- Native links, buttons and form controls, with keyboard support and visible focus.
- Donation buttons are ordinary links, so they work without JavaScript.
- A photo carousel with swipe, button and keyboard controls that never plays on its own.
- Reflow at narrow widths and large text, with support for reduced motion and forced colors.
- Contrast-tested palettes, and warnings for hard-to-read custom colors.
- Screen reader announcements for live totals, and a setup form that links each error to its field.

Testing is mostly automated. A manual keyboard and axe DevTools check was done partway through development. Screen reader, zoom and phone testing are still outstanding, so this is not a claim of conformance.

### Privacy and security

- PayPal and Cash App handle payments. The website never sees card or bank details and contacts neither service until a visitor opens its link.
- No analytics or tracking cookies unless you add Google Analytics. The privacy notice then says so, but the page does not ask for cookie consent.
- With automatic tracking, records stay in your private spreadsheet. Visitors' browsers ask Google for a read-only summary, and store totals but never donor names.
- Possible duplicates are held for review, and imported text cannot become a spreadsheet formula.
- A restrictive Content Security Policy, and a setup tool that is local-only and never published.
- Published photos have location data and other metadata removed.

The ignored `private/` folder keeps your files out of Git, but whatever your page displays is public. Hosts, Google and payment services have their own privacy practices. See [publishing and privacy](docs/publishing.md), [tracking permissions](docs/tracked-setup.md#privacy-and-permissions) and [security reports](SECURITY.md).

### Quality assurance

- **Vitest:** settings, money and donation calculations, the spreadsheet script, setup tool security and a scan for real payment details.
- **Playwright and axe-core:** layout, interaction, accessibility, the setup tool and live totals in Chromium, Firefox and WebKit.
- **Lighthouse CI, Prettier, ESLint, type checks** and a production build.

Tests use fictional records and simulated services, and never contact PayPal, Cash App or Google. `npm run verify` runs every check after a [one-time browser install](docs/development.md#testing). GitHub runs the quick checks on pushes to `main` and pull requests; browser and Lighthouse tests are started by hand.

Local run on November 30, 2026: 655 unit tests and 1,103 browser tests passed, 61 browser tests were skipped and none failed.

## Lighthouse results

| November 30, 2026 | Device | Performance | Accessibility | Best Practices | SEO |
|---|---|---:|---:|---:|---:|
| _Target_ | _Desktop_ | _100_ | _100_ | _100_ | _100_ |
| _Target_ | _Mobile_ | _90+_ | _100_ | _100_ | _100_ |
| Local build, manual tracking | Desktop | 100 | 100 | 100 | 100 |
| Local build, manual tracking | Mobile | 99 | 100 | 100 | 100 |
| Local build, automatic tracking | Desktop | 100 | 100 | 100 | 100 |
| Local build, automatic tracking | Mobile | 99 | 100 | 100 | 100 |
| Live demo, manual tracking | Desktop | 100 | 100 | 100 | 100 |
| Live demo, manual tracking | Mobile | 93 | 100 | 100 | 100 |

Medians of three runs of the fictional sample, with analytics off and local tracking responses mocked. Performance varies by run: local figures are from an idle computer. Run straight after the browser tests, the automatic tracking desktop median was 97 and some single runs were lower. Your photos, host, device and network will change results. See the [audit details](docs/development.md#lighthouse-results).

## Technology stack

Astro, TypeScript, CSS, Markdown, Zod and sharp, with Google Sheets and Apps Script for optional tracking. Tests use Vitest, Playwright, axe-core and Lighthouse CI. Versions are in [package.json](package.json).

## Donation tracking

The settings and guides call manual tracking **basic** mode.

| | Manual tracking | Automatic tracking (Google Sheets) |
|---|---|---|
| Where you manage donations | Setup tool | Private Google Sheet |
| Totals | Calculated from your records at build time, or typed | Calculated from the Sheet |
| Email notifications imported | No | Supported PayPal, Cash App and GoFundMe formats |
| After a donation | Build and publish again | No rebuild |
| You need | This project and a web host | Also a Google account that receives the notifications |
| Visitors' browsers request totals | No | From Google |

Automatic tracking cannot confirm that a payment has settled, so compare your records with your payment account histories. The [tracking guide](docs/tracked-setup.md) covers setup, supported formats, limits and troubleshooting.

## Getting started

The setup tool does the editing, but you will use a terminal, and some familiarity with Node.js and web hosting helps.

**You need** [Node.js](https://nodejs.org) 24.16 or newer in the 24 series, or 26.3 or newer (check with `node --version`); PowerShell or a macOS or Linux terminal; a PayPal donation link or Cash App $Cashtag (US dollars, United States), unless you only want a demo; and a static web host with HTTPS.

### 1. Preview the sample

Download the ZIP from the **Code** button and unzip it, or clone with [Git](https://git-scm.com):

```bash
git clone https://github.com/natashapl/simple-donation-page.git
```

In a terminal in the project folder:

```bash
npm ci          # downloads what the project needs
npm run dev     # shows the sample, normally at http://localhost:4321
```

`npm run dev`, `npm run edit`, `npm run setup` and `npm run preview` keep running. Press Ctrl+C to stop one before typing another command in the same window.

### 2. Create your private folder

The fictional sample is in `site/`. Keep your own details in `private/site/`, which Git ignores. Create it once, in PowerShell:

```powershell
New-Item -ItemType Directory -Force private
if (-not (Test-Path private/site)) { Copy-Item -Recurse site private/site }
```

Or on macOS or Linux:

```bash
mkdir -p private && [ -d private/site ] || cp -R site private/site
```

That is all: with `private/site` in place, every command uses it automatically and prints which folder it chose. (To use the sample again on purpose, set `SITE_DIR=site`.)

### 3. Make it yours

```bash
npm run edit
```

Your browser opens your page and the setup tool in two tabs. Check that it says **Editing your own page: private/site**. Replace or remove all fictional text, photos, donations and links. The sample takes no donations: under **Payment methods**, add your PayPal link and set its environment to **Live**, or choose Cash App. Add your website URL if you have one, choose **Save** and stop the tool with Ctrl+C. See the [setup guide](docs/setup.md).

### 4. Preview and publish

Saving changes only the files on your computer. Use **Open your page preview** in the setup tool to check them. When your website URL is set, build the site:

```bash
npm run build       # creates the dist folder
npm run preview     # shows the build, after checking it is of your folder
```

Upload the contents of `dist/` to your web host, and repeat after each change. For GitHub Pages, `npm run deploy` builds and publishes in one step. It needs your copy of the project in a GitHub repository you can push to: follow the [GitHub Pages steps](docs/publishing.md#github-pages) the first time.

**Stuck?** If you see the sample instead of your page, check that `private/site/site.config.json` exists, and that `SITE_DIR` is not set to `site`. If the configuration is not valid, read the lines below the message. For other problems, see [troubleshooting](docs/setup.md#troubleshooting).

## Updating your donation page

Already set up and published? You only need two commands.

```bash
npm run edit      # edit and preview: opens your page and the setup tool in two tabs
npm run deploy    # publish your changes to GitHub Pages
```

1. Run `npm run edit`. Your browser opens your page and the setup tool in two tabs.
2. Add a **campaign update**, change your story, photos or settings, then choose **Save**.
3. Choose **Open your page preview** at the bottom of the setup page to see your saved changes.
4. Open a second terminal in the project folder and run `npm run deploy`. Leave the first one running to keep editing. On another host, run `npm run build` and upload the `dist` folder instead.
5. When you have finished, press Ctrl+C in the first terminal to stop the tool.

Saving never publishes: only step 4 changes your public website. See the [setup guide](docs/setup.md#updating-your-donation-page).

## Commands

| Command | Does |
|---|---|
| `npm run edit` | Opens the setup tool with a live preview of your page beside it |
| `npm run setup` | Opens only the local setup tool |
| `npm run dev` | Starts only the live preview |
| `npm run build` | Creates the finished page in `dist/` |
| `npm run preview` | Shows the last build in `dist/`, if it is of your folder |
| `npm run deploy` | Builds your page and publishes it to GitHub Pages ([guide](docs/publishing.md#github-pages)) |
| `npm test` | Runs the unit tests |
| `npm run verify` | Runs every check ([developer guide](docs/development.md#testing)) |

## Documentation

| Guide | For |
|---|---|
| [Setup guide](docs/setup.md) | Using the setup tool and troubleshooting |
| [Tracking guide](docs/tracked-setup.md) | Automatic tracking with Google Sheets |
| [Publishing and privacy](docs/publishing.md) | What is public, and publishing to DreamHost or GitHub Pages |
| [Settings reference](docs/configuration.md) | Every setting |
| [Developer guide](docs/development.md) | Architecture, testing and extending the code |
| [Site folder](site/README.md) | What goes where in your folder |

See also [contributing](CONTRIBUTING.md), [security reports](SECURITY.md) and [changes](CHANGELOG.md).


## Project status

Version 1.0 is not yet released.

- **Hosting:** the demo and a [personal donation page](https://support.natashasworld.com/) set up for automatic tracking are published on GitHub Pages. DreamHost and other hosts have not been tried.
- **Tracking:** tested against simulated Google services, and its email readers have read one saved PayPal, Cash App and GoFundMe notification each. A small test web app, not the current script, was read by a page in three browser engines. Setup of the current script in a Google account, live inbox imports and reconciliation are not yet recorded as verified.
- **Limits:** imports cover specific English (United States) emails. Record refunds, reversals and recurring payments by hand. Live checkout checks are not recorded.

## About this project

I created Simple Donation Page out of a personal need for a customizable, self-hosted donation website. As the project evolved, I realized that others might benefit from it as well, so I decided to make it freely available as an open-source project.

Throughout development, I collaborated with Claude Code and ChatGPT on implementation, architecture, testing and documentation while guiding the design, user experience and technical requirements.

## Support this project

Simple Donation Page is free and open source. If you find this project useful or would simply like to support me and my continued development of open-source projects, contributions are greatly appreciated.

[Support me](https://support.natashasworld.com/)

Contributions are entirely optional.

## License

[MIT](LICENSE). The fonts in `src/assets/fonts/` keep their own SIL Open Font License, included in each font's folder.
