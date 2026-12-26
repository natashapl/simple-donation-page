# Publishing and privacy

## Two different questions

**"Is it in my code?"** Git and any repository you push to.
**"Can visitors see it?"** Your published website.

A file can be left out of your code and still be public on your website. That is expected for your photos and story.

## What is where

| Folder | Holds | In Git? | On your website? |
|---|---|---|---|
| `site/` | The fictional sample | Yes | Only if you build it |
| `private/site/` | Your own details | **No** | What the page displays, if you build it |
| `dist/` | The last build | No | Yes: this is what you upload |
| `.backups/` inside a site folder | Earlier versions saved by the setup tool | No | No |

Git leaves out `private/` because of a line in `.gitignore`. To confirm it:

```bash
git status --short --ignored
```

`private/` should be marked `!!`, which means ignored.

## What visitors can see

Everything the page displays:

- your name, page title and story
- your photos and updates
- your PayPal donation address or $Cashtag (only the one you chose)
- your contact and social links
- the amount raised, goal, donation count (unless you hide it) and the date the figures cover
- listed recent donations (amount and date, and a name only when donor recognition is on)
- **every file in your site folder's `public/` folder**, exactly as it is

Not published:

- with tracking off, the totals address you keep in your settings
- the address of the way to pay you did not choose
- donor names while donor recognition is off, and donations beyond the number you show
- your opening balance on its own, and which donations it includes (the page shows only the totals)
- anything in your tracking spreadsheet except the totals you allow
- original photo files, and photos your settings do not use
- location data and other hidden details in photos (the build makes new copies without them)

With analytics on, the page also holds your Google Tag Manager container ID, and Google receives information about each visit. See [analytics](setup.md#analytics).

With automatic tracking on, the page also holds your totals address, and visitors' browsers ask it for the totals. The [tracking guide](tracked-setup.md#privacy-and-permissions) says what it gives out.

Check what is **visible** in your photos, such as house numbers, school logos or children's faces. Removing hidden data does not change the picture.

## Using your private folder

Keep your own details in `private/site`. Once it has a `site.config.json`, `npm run edit`, `npm run setup`, `npm run dev`, `npm run build`, `npm run preview` and `npm run deploy` all use it, with nothing to set in each terminal window. Each command prints the folder it chose.

- If `private/site` exists but has lost its `site.config.json`, the commands stop with a message. They do not show the sample instead.
- A fresh copy of the project, with no `private/site`, uses the sample. A sample build is a demo that takes no donations.
- `SITE_DIR` always wins, for the rare time you want another folder, or the sample (`SITE_DIR=site`).

**Back it up.** Git does not keep a copy of `private/`. Copy it somewhere safe from time to time. If your project folder is synced by a cloud service, `private/` is synced with it.

## Publishing

Basic and tracked pages are both ordinary files: HTML, pictures and fonts. Any web host that serves files over HTTPS can publish them. Nothing has to run on the host.

> The GitHub Pages steps below have been used to publish live pages. The DreamHost steps have not yet been tried.
> For GitHub Pages, `npm run deploy` does the building and uploading.

### Build your page

1. Check that the command shows your own folder, as above.
2. Add your website URL: run `npm run setup`, or set `site.url` in your configuration file. Include the folder if the page will not be at the top of the domain, such as `https://example.org/give/`.
3. Run `npm run build`. Read any warnings.
4. Run `npm run preview` and open the address. It shows the build you just made, and refuses one made from a different folder. **Check that it is your page**, not the sample, and that the donation buttons open **your own** PayPal or Cash App page. Close them without paying.

Your page is now in the `dist` folder. Build and upload again after every change to your settings or text. With tracking on, new donations need no rebuild.

### DreamHost

1. In the DreamHost panel, add your address (for example `give.example.org`) as a website with hosting, following [Adding a subdomain](https://help.dreamhost.com/hc/en-us/articles/215457827-Adding-a-subdomain). Note the folder it creates.
2. Make sure the site has an HTTPS certificate (DreamHost offers a free one in the panel). A new address and certificate can take some hours to work.
3. Upload **everything inside** `dist/` into that folder, with an SFTP program such as FileZilla or the panel's file manager. The folder should then hold `index.html` and an `_astro` folder. Remove any placeholder `index` page DreamHost put there.
4. Open `https://your-address/` and check it on a computer and a phone.

To update, run `npm run build` and upload the new contents over the old.

### GitHub Pages

GitHub [permits donation buttons and crowdfunding links](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features), but not sites mainly for business or commerce.

One command builds your page and publishes it to a branch named `gh-pages` in your copy of this project:

```bash
npm run deploy
```

It uses `private/site`, or the folder `SITE_DIR` names, and refuses the sample. Only the built page is sent: not your settings file, not your original photos, not anything else in `private/`. Your own branch and files are left as they are.

**You need** your copy of this project in a GitHub repository that you can push to. A public repository works on a free account. A private one needs a paid plan, such as GitHub Pro. **The website is public either way.**

**The first time:**

1. Add your website URL (`npm run setup`, or `site.url`): your own domain, such as `https://give.example.org/`, or `https://yourusername.github.io/your-repository/`. Include the final folder in the second.
2. Check your page with `npm run edit`. Then run `npm run deploy`.
3. In the repository on GitHub: **Settings**, **Pages**. Choose **Deploy from a branch**, then **gh-pages** and **/ (root)**.
4. With your own domain:
   - Check that **Custom domain** shows it, or type it and save. The command adds the `CNAME` file that tells GitHub which domain to use.
   - Where your domain's DNS is managed, add a CNAME record for it pointing to `yourusername.github.io`, without the repository name. Add it after GitHub knows the domain, or verify the domain first (below). See [GitHub's guide](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site).
   - Recommended: in your **account** settings, under **Pages**, [verify your domain](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages), so that nobody else can claim it.
5. Turn on **Enforce HTTPS** when GitHub offers it. This can take up to a day.

**To update**, after changing your settings, text, campaign updates or photos (`npm run edit`, then **Save**), run `npm run deploy` again. With tracking on, new donations need nothing.

Each deployment replaces the branch, which keeps only the latest version. GitHub may keep older files for a while, so treat anything you have published as public. If the branch holds something this command would not have published, it stops and leaves it alone.

A repository has one Pages website. Do not run the **Demonstration** workflow in the repository that holds your own page: it is for publishing the sample.

### Other hosts

Upload the contents of `dist/`. Hosts that build from your code cannot see `private/`, so they would publish the sample page; upload the built folder instead.

## Before you go live

- [ ] The build uses your folder
- [ ] No sample text, donations, amounts or links remain
- [ ] The chosen way to pay is right, and its link shows your name. For PayPal, the environment is **Live**
- [ ] Its terms allow the way you plan to use it
- [ ] A contact link is set
- [ ] The amount raised, number of donations and date shown match your records
- [ ] The warnings under **Review before publishing** in the setup page have been looked at
- [ ] Every donor name shown was asked for
- [ ] Photo descriptions and the social sharing image description match the images
- [ ] The payment and privacy text under the button and in the footer is true for your account
- [ ] With tracking: `npm run check:totals` passes, and the totals match your Sheet and payment accounts
- [ ] The page works with a keyboard and on a phone

## Taking something back

Removing something and publishing again changes your website, but search engines, social previews and visitors may keep copies. If a file reached a public Git repository, treat it as public.
