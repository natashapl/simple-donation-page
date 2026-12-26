# Setup guide

## Updating your donation page

Already set up and published? Routine changes need two commands.

1. In a terminal in the project folder, run `npm run edit`. Your browser opens two tabs: your page, and the setup tool, which is the tab you land on.
2. Change what you like: write a [campaign update](#campaign-updates), edit your story, swap photos or adjust settings. Choose **Save**.
3. Switch to the tab with your page to check the result. It shows your saved changes. (If you closed it, choose **Open your page preview** near the bottom of the setup page.)
4. To publish, open a second terminal in the project folder and run `npm run deploy` for GitHub Pages. For another host, run `npm run build` and upload the files in `dist` ([publishing guide](publishing.md)). Leave the first terminal running, so you can keep editing; it is safe to deploy while `npm run edit` is running.
5. When you have finished, press Ctrl+C in the first terminal to stop both.

Saving never publishes. Only step 4 changes your public website.

The top of the setup page says which folder you are editing, such as **Editing your own page: private/site**. If it says **the fictional sample**, you are not editing your own page: see [Keeping personal files private](#keeping-personal-files-private).

The rest of this guide is the first-time setup and a reference for each part of the form.

## Before you start

**Using your own details?** The project's `site` folder holds fictional sample content. If your copy of the code is, or might become, public, work in the `private/site` folder instead: see [Keeping personal files private](#keeping-personal-files-private) first.

Run `npm run edit` to use the setup tool with a preview of your page beside it. It opens your page and the setup tool in two browser tabs. If you only want the setup tool, run `npm run setup` and open the address it shows (normally <http://localhost:4330/setup>).

The page loads your current configuration, story and photos. Change what you like, then choose **Save** at the bottom. The files on your computer change only when you save. The one exception is a photo you add, which is copied into your folder straight away.

- The tool runs only on your computer and sends nothing anywhere else.
- Before replacing a file, it puts a copy in the `.backups` folder inside your site folder. The newest ten copies of each file are kept.
- If a file was changed somewhere else after you opened the page, it asks before replacing it.
- Settings the page does not show are kept exactly. These are the donation button's label, the share button, the footer credit and search settings (see `docs/configuration.md`).
- It never asks for passwords or other secrets, and will not save a file that appears to contain one.

When you have finished, stop the tool by pressing Ctrl+C in the terminal. (`npm run edit` stops its preview too.)

## Finding your way

The numbered links under **On this page** jump to each part of the form. Once you scroll past them, a **Back to top** button appears in the bottom corner and takes you to the top of the page.

Nothing is written to your files until you save. Your story and campaign updates show **Unsaved changes** when you edit them, and a **Save changes** bar stays at the bottom of the window while anything is unsaved and the real **Save** button is out of view. It does the same as **Save**.

Under **Configuration** you can **Import an existing configuration** from another file, or **Reset to defaults**. Neither changes your files until you save.

Nothing is flagged while you are filling in a new entry. When you choose **Save**, **Validate settings** or **Download configuration**, or import a file, the page lists what needs attention and takes you to that list; each item links to its field. Messages disappear as you correct the fields. Entries you add afterwards are checked the next time you save.

## Website details

- **Recipient name** and **page title** appear at the top of the page.
- **Page type:** a fundraiser can show a goal and progress; a general support page does not.
- **Currency** is a three-letter code such as `USD`. The page uses one currency.
- **Locale** controls how money and dates are written, such as `en-US`.

### Website URL

The URL is **optional while you do not have one**. Leave it blank and carry on.

Add it before you publish, in either way:

- run `npm run setup` again, enter it under **Website URL** and save; or
- open `site.config.json` and add `"url"` under `"site"`:

```json
"site": { "url": "https://example.org/" }
```

If `"site"` already has other settings, add only the `"url"` line inside it.

Without a website URL, the page has no preferred address for search engines and no social sharing image, and sharing uses whatever address the visitor is on. It must also be published at the top of a domain (`https://example.org/`), not in a folder (`https://example.org/give/`). With the URL set, a folder works.

## Your story

Type in the story box. **Leave a blank line between paragraphs.**

The buttons add Markdown symbols, which become formatting on your page:

| Button | Adds | Becomes |
|---|---|---|
| Heading | `## Our story` | A heading |
| Bold | `**word**` | **word** |
| Italic | `_word_` | _word_ |
| List | `- item` | A bulleted list |
| Link | `[words](https://example.org)` | A link |

Select some text and choose a button; choose it again to remove the formatting. Ctrl+B and Ctrl+I (Command on a Mac) work too, and Undo works as usual. Text pasted from a word processor keeps its paragraphs, but not its colors, fonts or other formatting.

The story is saved in `content/story.md`. You can also edit that file in any text editor. Reload the setup page afterwards.

## Campaign updates

Post news for your supporters. Your page shows updates newest first, under the story.


- Choose **Add update**, then enter a **title**, a **date** and the **text**. The date starts as today. The text has the same formatting buttons and shortcuts as your story. Choose **Done**.
- Choose **Edit** or **Delete** beside an update. Deleting asks you to confirm first.
- **Nothing is written until you choose Save**, like everything else on the page. Until then the list marks each update **New**, **Changed** or **Will be deleted**. **Undo delete** takes a deletion back. The browser warns you before you leave with unsaved changes.
- If you leave a title, date or text empty, **Done** and **Save** tell you which and take you to it. What you typed stays.
- A deleted or replaced update is copied to the `.backups` folder first, so it can be recovered. If an update was changed somewhere else after you opened the page, you are asked before it is replaced.
- **Show campaign updates on my page** turns the whole section on or off. Turning it off keeps your updates.

Each update is one file in `content/updates/`. The tool names a new file from its date and title, such as `2026-12-25-christmas-day-update.md`, and adds `-2`, `-3` and so on when another update has the same date and title. A file keeps its name when you edit it, so editing never makes a copy. You never need to open these files.

### Writing updates by hand (optional)

Updates you made yourself before this tool had the section work as they are, with no conversion. A file starts with a title and date, then the text:

```markdown
---
title: Christmas Day update
date: 2026-12-25
---

Thank you to everyone who has supported us.
```

Lines at the top that the tool does not know, such as an author, are kept when you edit the update there. A file whose title or date cannot be read is listed as needing attention; edit it to correct it, or delete it. If you change files in an editor while the setup page is open, reload the page.

## Photos

Choose **Add photos to your page** and select one or more files. Describe each photo for people who cannot see it, then save.

- With **one** photo, it appears at the top of your page. With **two or more**, that area becomes an image carousel: visitors swipe, use the arrow buttons or use the keyboard. It never moves by itself.
- The first photo is the **main photo**, shown first. Use **Move up**, **Move down** or **Set as main photo** to change the order.
- Photos are trimmed to a wide frame (about 17 wide by 10 tall), keeping the middle. Wide, landscape photos work best; check how upright phone photos look in your preview.
- **Remove from page** keeps the file in your folder. To show it again, select it under **Choose an existing photo**, which starts at **None**, then choose **Add to page**.
- You can also choose a **Profile photo**, shown beside your name, and a **Social sharing image**, shown when your page is shared. Describe the profile photo only if it shows more than the person named beside it.
- Photos added here are saved **without location data** or other image metadata, under names such as `photo-1.jpg`. Photos you copy into the folder yourself keep their details, although your published page never includes them.
- Use JPEG, PNG, WebP or AVIF, up to 25 MB each. iPhone **HEIC** files are not supported: export or save them as JPEG first.
- A main photo at least 1600 pixels wide looks sharpest.

Check what is visible in a photo too, such as house numbers, school logos or other people.

## Fundraising goal

Enter the **Fundraising target** without currency symbols or commas, such as `2500` or `2500.50`. **Show the remaining amount** adds how much is still needed.

## Donations so far

You enter each donation once, and your page adds them up. After each change, save and publish again.

### Opening balance

Money received before your donation records. Skip it if you will record every donation.

- **Opening balance runs through:** the last day the balance covers. Required with a balance.
- **Opening balance amount:** the total up to that day.
- **Donation count in the opening balance** (optional). Leave it blank if unknown; your page then hides the donation count.

### Donation records

Choose **Add donation record**. New records appear at the top. The first ten are shown; older ones are under **Earlier donation records**.

- **Amount** and **date** are required. The **name** is optional.
- **Already included in the opening balance:** tick this for a donation that your opening balance already counts. It can appear in your recent list, but is not added again. It needs no date.
- To correct a refunded or mistaken donation, edit or remove it. For money inside the opening balance, lower the balance.

### Calculated totals

Under the list you see what your page will say:

- **Amount raised:** the opening balance plus every donation not ticked as included in it.
- **Donation count:** counted the same way.
- **Includes donations through:** the latest date among the opening balance and the donations added to it.

Your recent list shows donations newest first. How many it shows is set under **Display options** and never changes your totals.

When you save, the page lists anything worth a second look under **Review before publishing**, such as a date in the future, a donation dated inside the opening balance but not ticked, or two entries that may be the same donation. These do not stop you saving. A date that does not exist, such as 30 February, does.

### If you typed your totals before

A file with typed figures (**Amount raised so far**, **Figures as of** and a recent list) keeps working as it is. There the list is for display only: it is not added to your amount.

To change over, choose **Switch to calculated totals**:

1. Your typed amount, number and date become the opening balance.
2. Every donation in your list is marked as included in it, so nothing is added twice.
3. A table shows the figures before and after. The amount and number do not change.
4. **Nothing is saved until you choose Save.** To go back, reload the page without saving. A saved change also keeps a copy of your old file in `.backups`.

If your list and your typed total disagree, switching keeps your typed total. Check your records and correct the opening balance if needed. Switching asks for **Figures as of** first if it is empty.

**Names and privacy:** add a name only if the donor asked to be recognized. Names appear only when **Enable donor recognition** is on under Display options; otherwise every donation shows as "Anonymous". A name you type is saved in your settings file even when it is not shown. Where the money came from is never recorded.

Show only real donations and accurate amounts.

## Payment methods

Under **Accepted payment methods**, choose **PayPal**, **Cash App**, or **PayPal and Cash App**. With both, PayPal is the main button and Cash App sits under it. Each button is an ordinary link that opens PayPal or Cash App in a new tab (a phone may open the app instead), and nothing contacts them until a visitor chooses one. An address you are not offering stays in your settings file but is not published.

Anyone visiting your published page can see your address. Keep it out of any copy of the code that you share publicly. Your website never sees card or bank details, and the page does not detect payments: you enter them under **Donations so far**, or use [automatic donation tracking](#automatic-donation-tracking).

### PayPal

1. In your PayPal account, get the donation link for your Donate button or donation page.
2. Open the link in your browser and check that it shows your name or organization. Close it without paying.
3. Paste it into **PayPal donation URL** exactly as it is. Do not shorten it or add anything to it.

Under **PayPal environment**, **Live** accepts real payments, **Sandbox** is for test payments with PayPal test accounts, and **Demo** accepts no payments. The address must use `https://` on `paypal.com` for Live, or `sandbox.paypal.com` for Sandbox.

Which payment methods a donor sees is decided by PayPal and depends on the account, donor and country.

### Cash App

1. Find your $Cashtag in Cash App.
2. Type it **with the `$`** into **Cash App $Cashtag or payment URL**, such as `$yourcashtag`. It becomes `https://cash.app/$yourcashtag`.
3. Open that address in your browser and check that it shows **your** name. A wrong letter could send money to someone else. Close it without paying.

Under the Cash App button, your page asks: *Please include “Donation” in your payment note.* This helps you tell donations from personal payments. Donors can write something else, so still check each payment.

Before choosing Cash App:

- It takes **US dollars**, and its terms for payment links limit senders to adults living in the United States. Set your currency to `USD`.
- **Check that Cash App's terms allow the way you plan to use it**, especially for fundraising. This project cannot decide that for you. See <https://cash.app/legal>.
- There is no demo or test setting for Cash App. For a page that takes no donations, choose PayPal and **Demo**. With **both**, choosing **Demo** removes both buttons.

## Contact and social links

Both appear in your website's footer and are publicly visible.

- **Contact link:** type an email address, such as `you@example.org`, or the address of a contact page. An email address is saved as `mailto:you@example.org`. Anyone can see it, so use one you are happy to publish. A live page without one builds, with a reminder.
- **Social links:** choose **Add social link** for up to ten, each with a **Name** (such as "Instagram") and a **URL**. `https://` is added if you leave it off.

## Display options

Choose what your page shows. (Showing or hiding campaign updates is under [Campaign updates](#campaign-updates).) Donations are anonymous unless **Enable donor recognition** is on, the donor asks to be recognized, and you add the approved name under Donations so far.

**Show donation count** is on to begin with. Turn it off to show the amount without saying how many donations make it up. No figure changes, the count is left out of your published page, and your records keep it. Visitors can still count the entries in your recent list; turn off **Show recent donations** too if that matters.

## Appearance

Choose a color palette, typography, a **Default theme** and whether to **Allow visitors to switch themes**. Custom colors are optional; the tool warns about colors that are hard to read.

### Page title size

Choose **Small**, **Default**, **Large** or **Extra large**. The preview shows your title in your chosen fonts. The title also adjusts to each visitor's screen, so it looks smaller on a phone. Check long titles in your preview.

## Automatic donation tracking

Optional. Your donation emails are recorded in your own Google Sheet, and your page shows the Sheet's totals without being rebuilt. First follow the [automatic tracking guide](tracked-setup.md) to set up the Sheet, then come back here:

1. If you entered donation records here, choose **Copy donation records** and follow the guide to transfer them. Do this once, into an empty donation ledger. The Sheet shows the totals before adding anything.
2. Paste the web app URL from your tracking script into **Google Apps Script web app URL**.
3. Turn on **Enable automatic tracking**, save, build and publish.

While tracking is on, **Donations so far** is replaced by a note: manage your donations in Google Sheets. Your records stay in your configuration file, and turning tracking off shows them again. Which emails count, and whether names or the donation count are sent to your page, are chosen in the Sheet.

## Analytics

Optional. To count visits with Google Analytics, enter your **Google Tag Manager container ID**, which starts with `GTM-`. Leave it blank for no analytics.

Google shows the ID in its installation instructions, in Google Analytics or [Google Tag Manager](https://tagmanager.google.com/): it follows `gtm.js?id=` in the code. An ID that starts with `G-` does not go here.

Save, build and publish your website. You do not need to paste any code: the website adds Google's snippet near the top of the page, and its privacy notice says that Google Analytics is used and sets cookies. Then visit your page and look for the visit in your Analytics **Realtime** report. If it does not appear, check in Tag Manager that your container has your Analytics tag and that your changes are published.

- Only Google Tag Manager and Google Analytics are allowed to load. Other tags in your container, such as custom HTML or another company's tracking pixel, are blocked.
- This website does not ask visitors to accept cookies. Some places, such as the EU and UK, require that before analytics cookies are set. If your visitors include people there, check what applies to you before turning this on.
- `npm run dev` does not load analytics. `npm run preview` and your published website do, so visits there are counted.
- In your reports, a press of a donation button appears as an outbound link click when **Enhanced measurement** is on in your Analytics data stream. It does not show that a donation was made.

## Preview and publish

Saving does not automatically update your published website.

- **Preview while you edit:** run `npm run edit`. It starts the setup tool and a live preview of your page, and the setup page links to the preview. The preview refreshes by itself when you save, and when you change a file in an editor. Changing your settings file in an editor restarts the preview, and some browsers (Firefox in our tests) then need a manual reload. It is a development preview, so it is slower than your published page.
- **Preview on its own:** `npm run dev` starts only the preview, at the address it displays.
- **Preview the finished build:** run `npm run build`, then `npm run preview`. This shows exactly what would be published, from the last build. It does not update as you edit, and it refuses to show a build made from a different site folder than the one you are using.
- **Publish:** `npm run deploy` for GitHub Pages, or upload the files in the `dist` folder after `npm run build`. See the [publishing guide](publishing.md).

### Keeping personal files private

If you share this project's code publicly, keep your own settings and photos out of it. Use the `private/site` folder, which Git ignores:

1. Copy the whole `site` folder to `private/site`. Skip this if you already have that folder.
2. Run `npm run edit`, `npm run setup`, `npm run dev` or `npm run build` as usual.

Once `private/site` has a `site.config.json`, every command uses it automatically. You do not set anything in each terminal window. Each command prints the folder it chose, and the setup page names it at the top.

- If `private/site` exists but its `site.config.json` is missing, the commands stop with a message. They never fall back to the sample.
- To work on the fictional sample on purpose, set `SITE_DIR=site` for that command. To use another folder, set `SITE_DIR` to it. `SITE_DIR` always wins. In PowerShell, run `$env:SITE_DIR = 'site'`, and clear it with `Remove-Item Env:SITE_DIR`; on macOS or Linux, put `SITE_DIR=site` in front of the command.
- `npm run deploy` publishes only your own folder, and refuses the sample.
- "Private" means Git leaves the folder out. What you publish is still visible to visitors.
- Git does not back this folder up. Keep your own copy.

`docs/publishing.md` explains what becomes public when you publish.

## Troubleshooting

| What you see | What to do |
|---|---|
| The sample page, not yours | You have no `private/site/site.config.json`, or `SITE_DIR=site` is set. See [Keeping personal files private](#keeping-personal-files-private) |
| `Your personal folder … exists but has no site.config.json` | Restore your `site.config.json` in `private/site`, or start again from the sample with `SITE_DIR=private/site` |
| `npm run preview` says the build is from another site, or there is no build | Run `npm run build`, then `npm run preview` |
| `npm run edit` shows other port numbers than usual | Another program is using the usual ones. Use the addresses it prints |
| `The site configuration is not valid` | Read the lines below it. Each names a setting and what to change |
| `payment.paypal.donationUrl: Required` | Add your PayPal link, choose Cash App only, or set the PayPal environment to Demo |
| `payment.cashapp.url: Required` | Add your $Cashtag, or choose PayPal only |
| `no file found at …` | A photo or favicon named in your settings is missing. Remove it in the setup page or put the file back |
| `tracking.totalsUrl: Required` | Add your Google Sheet's web app address, or turn tracking off ([tracking guide](tracked-setup.md)) |
| The setup page says the tool was restarted | Copy any unsaved story text, then reload the page |
| Changes do not appear on your website | Run `npm run build` again and upload `dist/` again, or run `npm run deploy` again for GitHub Pages |
| Commands fail right after installing | Check `node --version`, then run `npm ci` again |

For problems with automatic tracking, see the [tracking guide](tracked-setup.md#troubleshooting).
