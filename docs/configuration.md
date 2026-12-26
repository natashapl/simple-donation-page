# Settings reference

All settings are in `site.config.json` in your site folder. The [setup page](setup.md) edits most of them. This page is for editing by hand and for anything the setup page does not show.

The source of truth is [`src/core/config/schema.ts`](../src/core/config/schema.ts).

## Rules

- The file is JSON: double quotes, commas between entries, no comments.
- Only `page.title`, `recipient.name` and the address of your chosen way to pay are required. A PayPal demo page needs no address.
- **Amounts are text** in plain digits: `"2500"` or `"2500.50"`. No commas or symbols.
- Dates are `YYYY-MM-DD`.
- File paths are relative to your site folder, with forward slashes: `photos/hero.jpg`.
- Web addresses start with `https://`. (`http://` works only for your own computer.)
- An unknown setting produces a warning and is ignored. The setup tool keeps it.
- Settings whose names look like secrets (such as `apiKey` or `password`) cannot be saved by the setup tool. Never put secrets in this file.
- A mistake stops the build with the setting's name and what to change.

## Smallest working file

```json
{
  "page": { "title": "Support my work" },
  "recipient": { "name": "Alex Rivera" },
  "payment": { "paypal": { "environment": "demo" } }
}
```

## All settings

"Setup page" says whether the setup page can edit it.

### General

| Setting | Default | Meaning and limits | Setup page |
|---|---|---|---|
| `mode` | `"basic"` | `"tracked"` shows the totals from your Google Sheet ([below](#automatic-donation-tracking)) | Yes |
| `site.url` | none | Public address, without `?` or `#`. See below | Yes |
| `site.name` | none | Site name for social previews, up to 100 characters | No |
| `site.language` | `"en"` | Language of your content, such as `en-GB`. Interface text stays English | No |
| `site.locale` | `"en-US"` | How money and dates are written | Yes |
| `site.currency` | `"USD"` | ISO 4217 code. One currency per page | Yes |
| `page.type` | `"general"` | `"general"` or `"fundraiser"` | Yes |
| `page.title` | **required** | Up to 200 characters | Yes |

Without `site.url` there is no canonical address or social picture, sharing uses the visitor's address, and the page must be published at the top of a domain.

### Recipient and photos

| Setting | Default | Meaning and limits | Setup page |
|---|---|---|---|
| `recipient.name` | **required** | Up to 100 characters | Yes |
| `recipient.avatar.src` | none | Profile photo, shown beside the name. Without it, initials are shown | Yes |
| `recipient.avatar.alt` | `""` | Leave empty if the photo only identifies the named person | Yes |
| `photos` | `[]` | Up to 12 of `{ "src", "alt" }`. `alt` is required | Yes |

One photo is shown at the top of the page. Two or more become a slider there, in the order listed. Photos are cropped to a 1.7:1 frame around the center.

Formats: JPEG, PNG, WebP, AVIF.

### Fundraising figures

| Setting | Default | Meaning and limits | Setup page |
|---|---|---|---|
| `goal.amount` | none | Greater than zero. Fundraisers only | Yes |
| `goal.showRemaining` | `true` | Show the remaining amount | Yes |

The figures come from **one** of two places, never both:

- `donations`: records, from which the page works out the totals (recommended).
- `manual`: totals you type, and a list that is only displayed.

A file with both does not build. The setup page switches `manual` to `donations` only when you ask.

#### Donation records

| Setting | Default | Meaning and limits | Setup page |
|---|---|---|---|
| `donations.openingBalance.date` | none | Money up to this day is in the balance. Required with a balance | Yes |
| `donations.openingBalance.amount` | none | Zero or more | Yes |
| `donations.openingBalance.count` | none | Whole number. Without it, a balance holding money hides the number of donations | Yes |
| `donations.records` | `[]` | Entries of `{ "amount", "date", "name", "inOpeningBalance" }`. `amount` is required, and `date` unless `inOpeningBalance` is `true` | Yes |

```json
"donations": {
  "openingBalance": { "amount": "400.00", "count": 5, "date": "2026-10-31" },
  "records": [
    { "amount": "25.00", "date": "2026-11-03", "name": "Jordan Lee" },
    { "amount": "30.00", "date": "2026-10-15", "inOpeningBalance": true }
  ]
}
```

This page shows $425.00 raised from 6 donations, includes donations through November 3, 2026, and lists both records.

- Amount raised: the opening amount plus each record that is not in the opening balance.
- The recent list holds every record, newest date first (same date: file order), undated ones last.
- Warnings, which do not stop a build: dates in the future or before 2000; a counted record dated on or before the opening date; an included record dated after it; entries that may be one donation.

#### Typed figures

| Setting | Default | Meaning and limits | Setup page |
|---|---|---|---|
| `manual.raised` | none | Amount raised so far. Fundraisers only | Yes |
| `manual.donationCount` | none | Whole number | Yes |
| `manual.asOf` | none | Date of the figures, shown as “Figures as of” | Yes |
| `manual.recentDonations` | `[]` | Entries of `{ "amount", "name", "date" }`; only `amount` is required. Shown in the order listed, and not added to `raised` | Yes |

```json
"manual": {
  "raised": "475",
  "donationCount": 6,
  "asOf": "2026-11-20",
  "recentDonations": [
    { "amount": "50", "name": "Jordan Lee", "date": "2026-11-19" },
    { "amount": "20" }
  ]
}
```

### Payments

A page offers PayPal, Cash App or both, named by `payment.method`. Only the settings of what it offers are checked and published.

| Setting | Default | Meaning and limits | Setup page |
|---|---|---|---|
| `payment.method` | `"paypal"` | `"paypal"`, `"cashapp"` or `"both"` (PayPal first) | Yes |
| `payment.paypal.environment` | `"production"` | `"production"`, `"sandbox"` or `"demo"`. `demo` removes every payment button | Yes |
| `payment.paypal.donationUrl` | **required** for PayPal unless demo | `https://` on `paypal.com` (production) or `sandbox.paypal.com` (sandbox), no spaces. Published exactly as written | Yes |
| `payment.paypal.buttonLabel` | see below | Button text with PayPal, up to 60 characters | No |
| `payment.cashapp.url` | **required** for Cash App | `https://cash.app/$yourcashtag`: nothing after the name. 1 to 20 letters, digits, `_` or `-`, at least one letter | Yes |
| `payment.cashapp.buttonLabel` | see below | Button text with Cash App | No |

```json
"payment": {
  "method": "cashapp",
  "cashapp": { "url": "https://cash.app/$yourcashtag" }
}
```

With one way to pay, a button reads **Make a donation** unless you write your own text. With both, they read **Donate with PayPal** and **Donate with Cash App**; your own text is used only if it names its service, so that visitors can tell the buttons apart.

Cash App is for US dollars; another `site.currency` produces a warning.

A page with Cash App also asks donors to include “Donation” in the payment note. The sentence is not a setting; it is `providers.cashapp.paymentNote` in [`strings.ts`](../src/core/strings.ts). Automatic tracking looks for that word, so keep it if you reword the sentence.

### Display options

| Setting | Default | Meaning | Setup page |
|---|---|---|---|
| `sections.updates` | `true` | Show campaign updates (the dated update files). Hiding keeps the files | Yes, under Campaign updates |
| `sections.recentDonations` | `true` | Show recent donations | Yes |
| `sections.donationCount` | `true` | Show the donation count with a fundraiser's totals. When `false` the count is not published | Yes |
| `sections.recentCount` | `5` | How many, 1 to 20 | Yes |
| `sections.recognition` | `false` | Donor recognition: show the donor names you have entered | Yes |
| `sections.share` | `true` | Share button | No |
| `sections.attribution` | `false` | Footer credit line | No |

### Links

| Setting | Default | Meaning and limits | Setup page |
|---|---|---|---|
| `links.contact` | none | `https://…` or `mailto:you@example.org`. Recommended for a live page | Yes |
| `links.social` | `[]` | Up to 10 of `{ "label", "url" }` | Yes |

### Search and social previews

| Setting | Default | Meaning and limits | Setup page |
|---|---|---|---|
| `seo.title` | page title | Browser tab and search title, up to 120 characters | No |
| `seo.description` | title and name | Up to 320 characters | No |
| `seo.image` | none | Social sharing image, about 1200 × 630. Needs `site.url` | Yes |
| `seo.imageAlt` | none | Its description. Change it when you change the image | Yes |
| `seo.favicon` | none | Browser tab icon (`svg`, `png`, `ico`), **relative to `public/`** | No |
| `seo.noindex` | `false` | Ask search engines not to list the page | No |

### Appearance

| Setting | Default | Choices | Setup page |
|---|---|---|---|
| `appearance.palette` | `"botanical"` | `botanical`, `teal`, `navy`, `terracotta` | Yes |
| `appearance.typography` | `"newsreader-jakarta"` | `newsreader-jakarta`, `fraunces-dm`, `playfair-inter`, `lora-manrope` | Yes |
| `appearance.titleSize` | `"default"` | `"small"`, `"default"`, `"large"` or `"extra-large"`. The title grows with the screen between a smallest and largest size | Yes |
| `appearance.theme` | `"system"` | `system`, `light`, `dark` | Yes |
| `appearance.themeToggle` | `true` | Visitor's light and dark button | Yes |
| `appearance.colorOverrides.light`, `.dark` | `{}` | Any color below as `#RRGGBB` | Yes |

Color names: `background`, `surface`, `surfaceAlt`, `text`, `mutedText`, `divider`, `border`, `accent`, `accentText`, `onAccent`, `focus`, `progressTrack`, `progressFill`, `success`, `danger`.

If you change `accent`, then `accentText`, `focus` and `progressFill` follow it unless you set them. `progressTrack` follows `surfaceAlt`. The build warns about low contrast; fix those warnings, because they make text or controls hard to see.

### Automatic donation tracking

| Setting | Default | Meaning | Setup page |
|---|---|---|---|
| `mode` | `"basic"` | `"tracked"` takes the figures from your Google Sheet | Yes |
| `tracking.totalsUrl` | none | The Apps Script web app address: `https://script.google.com/.../exec`. Required when tracked. Published only on a tracked page | Yes |

```json
"mode": "tracked",
"tracking": { "totalsUrl": "https://script.google.com/macros/s/EXAMPLE/exec" }
```

In tracked mode, `manual` and `donations` are kept but not shown. `page.type`, `goal`, `site.currency` and `sections` still apply: the Sheet chooses what is sent, and the page may show less of it. The Sheet's currency must match `site.currency`, or the page shows no totals. Everything about imports and donor names is set in the Sheet: see the [tracking guide](tracked-setup.md).

### Analytics

| Setting | Default | Meaning and limits | Setup page |
|---|---|---|---|
| `analytics.googleTagManagerId` | none | A Google Tag Manager container ID, `GTM-…`. When set, the page loads the container from the top of its head, the security policy allows Google Tag Manager and Google Analytics, and the privacy notice says so. Left out, nothing from Google is loaded or allowed for analytics | Yes |

## Story and updates

The story is `content/story.md`, written in [Markdown](https://commonmark.org/help/).

Updates are one file each in `content/updates/`, shown newest first when `sections.updates` is on. The setup tool's **Campaign updates** section adds, edits and deletes them for you, naming new files `YYYY-MM-DD-title.md`; you only need this format to write one by hand. Each starts with a title and date. Other lines at the top are allowed and are kept by the setup tool:

```markdown
---
title: The lumber has arrived
date: 2026-11-18
---

Volunteers start building on Saturday.
```

For safety, raw HTML is removed, links other than web and email addresses are disabled, and images must be files in your folder (for example `![Raised beds](../photos/beds.jpg)`; from an update, `../../photos/beds.jpg`). Headings are adjusted so they fit under the page's own.
