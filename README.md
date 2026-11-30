# Simple Donation Page

A single web page where people can support you or your fundraiser. You host it yourself. Donations go through your own PayPal account, Cash App account, or both.

**[Try the live demo](https://natashapl.github.io/simple-donation-page/).** It shows a made-up fundraiser and takes no donations.

![The sample fundraiser page: a title, a photo with arrows to see the next one, the story, and a panel showing $1,475 raised of a $6,000 goal](docs/images/page.webp)

- A general support page, or a fundraiser with a goal and progress bar
- Your story, photos (a slider when there are two or more), recent donations, updates and contact links
- Four color palettes, four font pairs, light and dark
- A local setup page, so you do not have to edit files by hand
- Optional automatic tracking: your donation emails are recorded in your own Google Sheet, and your page shows its totals
- Plain files on any web host: no server or database to run, no tracking cookies or analytics

## Two ways to keep your totals

| | Basic | Tracked |
|---|---|---|
| You enter donations | In the setup page | In a Google Sheet; emails are imported |
| Publishing after a donation | Build and upload again | Nothing to do |
| Needs | This project and a web host | The same, and a Google account |
| Visitors' browsers contact | Nobody | Google, for the totals |
| Setup | [Setup guide](docs/setup.md) | Setup guide, then [tracking guide](docs/tracked-setup.md) |

**Status: preparing the first release.** Basic mode works. Tracking is new: it is tested against stand-ins for Google's services, so check your first imports against your payment accounts. The hosting instructions have not been tried on live hosts.

## What you need

- **A computer** with [Node.js](https://nodejs.org) 24.16 or newer in the 24 series, or 26.3 or newer. Node includes `npm`, which runs the commands below. Check your version with `node --version`.
- **A terminal:** PowerShell on Windows, Terminal on macOS or Linux. Open it in this project's folder.
- **A way to be paid:** a PayPal account with a donation link, or a Cash App $Cashtag (US dollars, United States). A demo page needs neither.
- **Somewhere to publish:** any web host that serves ordinary files over HTTPS.

## Quick start

Run these once to see the sample page:

```bash
npm ci          # downloads what the project needs
npm run dev     # then open the address it shows, normally http://localhost:4321
```

Press Ctrl+C to stop.

## Make it yours

Your page is made from one folder. The project comes with a fictional sample in `site/`. Keep your own details in `private/site/`, which Git leaves out.

**1. Create your folder** (only once). In PowerShell:

```powershell
New-Item -ItemType Directory -Force private
if (-not (Test-Path private/site)) { Copy-Item -Recurse site private/site }
```

On macOS or Linux:

```bash
mkdir -p private && [ -d private/site ] || cp -R site private/site
```

**2. Tell the tools to use it.** Do this in **every new terminal window**.

```powershell
$env:SITE_DIR = 'private/site'      # PowerShell
```

```bash
export SITE_DIR=private/site        # macOS, Linux or Git Bash
```

**3. Edit your page.**

```bash
npm run setup
```

Open the address it shows (normally <http://localhost:4330/setup>). Check that it says you are editing `private/site`. The sample has made-up donations and links: replace or remove them. Choose **Save**, then stop the tool with Ctrl+C. [Setup guide](docs/setup.md).

<p>
  <img src="docs/images/setup-details.webp" width="32%" alt="Setup page, Website details: fields for the recipient name, page title, page type, website URL, currency and locale">
  <img src="docs/images/setup-photos.webp" width="32%" alt="Setup page, Photos: two photos, each with a description and buttons to reorder or remove it">
  <img src="docs/images/setup-appearance.webp" width="32%" alt="Setup page, Appearance: a choice of four color palettes and four pairs of fonts">
</p>

**4. Look at it.**

```bash
npm run dev
```

**5. Publish it.**

```bash
npm run build       # creates the dist folder
npm run preview     # check that dist shows your page
```

Upload the contents of `dist/` to your web host. For GitHub Pages, `npm run deploy` builds and publishes in one step instead. [Publishing and privacy](docs/publishing.md) explains both, and what becomes public.

## Commands

| Command | Does |
|---|---|
| `npm run setup` | Opens the local setup page |
| `npm run dev` | Previews your page while you edit |
| `npm run build` | Creates the finished page in `dist/` |
| `npm run preview` | Shows what is in `dist/` |
| `npm run deploy` | Builds your page and publishes it to GitHub Pages ([guide](docs/publishing.md#github-pages)) |
| `npm test` | Runs the unit tests |
| `npm run verify` | Runs every check ([developer guide](docs/development.md#testing)) |

## If something goes wrong

| What you see | What to do |
|---|---|
| The sample page, not yours | Set `SITE_DIR` in this terminal window (step 2) |
| `The site configuration is not valid` | Read the lines below it. Each names a setting and what to change |
| `payment.paypal.donationUrl: Required` | Add your PayPal link, choose Cash App only, or set the PayPal environment to Demo |
| `payment.cashapp.url: Required` | Add your $Cashtag, or choose PayPal only |
| `no file found at …` | A photo or favicon named in your settings is missing. Remove it in the setup page or put the file back |
| `tracking.totalsUrl: Required` | Add your Google Sheet's web app address, or turn tracking off ([tracking guide](docs/tracked-setup.md)) |
| The setup page says the tool was restarted | Copy any unsaved story text, then reload the page |
| Changes do not appear on your website | Run `npm run build` again and upload `dist/` again |
| Commands fail right after installing | Check `node --version`, then run `npm ci` again |

## About this project

I created Simple Donation Page out of a personal need for a customizable, self-hosted donation website. As the project evolved, I realized that others might benefit from it as well, so I decided to make it freely available as an open-source project.

Throughout development, I collaborated with Claude Code and ChatGPT on implementation, architecture, testing and documentation while guiding the design, user experience and technical requirements.

## Support this project

Simple Donation Page is free and open source. If you find this project useful or would simply like to support me and my continued development of open-source projects, contributions are greatly appreciated.

[Support me](https://support.natashasworld.com/)

Contributions are entirely optional.

## License

[MIT](LICENSE). The fonts in `src/assets/fonts/` keep their own SIL Open Font License, included in each font's folder.

## Documentation

See also [contributing](CONTRIBUTING.md), [security reports](SECURITY.md) and [changes](CHANGELOG.md).

| Guide | For |
|---|---|
| [Setup guide](docs/setup.md) | Using the setup page |
| [Tracking guide](docs/tracked-setup.md) | Automatic tracking with Google Sheets |
| [Publishing and privacy](docs/publishing.md) | What is public, private folders, going live on DreamHost or GitHub Pages |
| [Settings reference](docs/configuration.md) | Editing files by hand; every setting |
| [Developer guide](docs/development.md) | How the code works and how to extend it |
| [Site folder](site/README.md) | What goes where in your folder |

