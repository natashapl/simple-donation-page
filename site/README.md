# Your site folder

Everything you change to make the page yours lives here. After editing, run `npm run build` (or keep `npm run edit` open to edit and preview).

`npm run setup` opens a local page that loads this folder, saves your settings and story, and adds photos; see [the setup guide](../docs/setup.md). All settings are listed in the [settings reference](../docs/configuration.md). Before it replaces a file it keeps a copy in `.backups/` here, which Git ignores.

The website address (`site.url`) can wait until you have one. Add it before publishing.

| Place | What goes there | What gets published |
|---|---|---|
| `site.config.json` | Settings | Only what the page displays, and with tracking on, your totals address. Unapproved names are left out |
| `content/story.md`, `content/updates/` | Your story and dated updates | The rendered text. Raw HTML, script links and images from other servers are removed |
| `photos/` | All photographs, the avatar and the social sharing image | Resized copies, **without metadata**. Only files you refer to |
| `public/` | The favicon and similar small files | **Every file, exactly as it is** |

## Photographs and privacy

Photos from a phone or camera can carry hidden metadata, including the place where they were taken.

- Put photos in `photos/`. The build makes new, resized copies without that metadata, and never publishes the original file.
- Photos added through `npm run setup` are also stored without metadata.
- **Do not put photos in `public/`.** Files there are copied to your website unchanged, metadata included, even if no page links to them.
- The originals in `photos/` still contain their metadata. If you commit this folder to a Git repository, even a private one, the originals and their metadata go with it. Remove location data first if that matters to you.
- Check what is visible in the picture too, such as house numbers, school logos or other people.

Image paths in `site.config.json` are written relative to this folder, such as `photos/hero.jpg`. `seo.favicon` is the exception: it is relative to `public/`.

## Keeping personal details out of the public template

[Publishing and privacy](../docs/publishing.md) explains what becomes public.

The sample content here is fictional, and its payment setting is `demo`, which accepts no donations.

Your own photos, text and real PayPal donation URL or Cash App link belong only in your personal copy: a private repository, or a folder this project ignores. Never add them to the public template, a demo or test files. That address is visible to anyone who visits your published page, which is expected; it should not appear anywhere else you share the code.

Keep your own copy in the ignored `private/site/`. When it has a `site.config.json`, every command uses it automatically and prints which folder it chose. To use the sample on purpose, or another folder, set `SITE_DIR`:

```powershell
# PowerShell
$env:SITE_DIR = 'site'; npm run dev
```

```bash
# macOS, Linux or Git Bash
SITE_DIR=site npm run dev
```
