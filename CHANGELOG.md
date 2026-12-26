# Changes

## Unreleased

- **Campaign updates** in the setup tool: list, add, edit, delete and show or hide, saved with the rest of the form. New updates are named from their date and title and never overwrite one another. Updates written by hand keep working and keep any extra lines at the top. Deleted and replaced updates are backed up.
- **Site folder chosen automatically:** your `private/site` is used whenever it has a configuration, with an error rather than the sample if it is incomplete. `SITE_DIR` still overrides. The setup tool and every command say which folder they use.
- **`npm run edit`** starts the setup tool and a live preview of your page together, with a link from the setup page. `npm run setup` and `npm run dev` still work alone.
- `npm run preview` now refuses a build made from a different site folder, and warns about one older than your files.
- Fixed: the development preview did not refresh after the title or date of an existing update changed.
- The setup page's contents are a numbered list, and a **Back to top** button appears once they scroll out of view.
- Unsaved changes are easier to notice: a note in the story and campaign updates, and a **Save changes** bar at the bottom of the window while the real Save is out of view.
- `npm run edit` opens your page and the setup tool in two browser tabs, and the setup page's **Publish your website** part now gives the steps, names the folder `npm run deploy` publishes, and warns about unsaved changes. Publishing itself is still only `npm run deploy`, which you can run from a second terminal while `npm run edit` keeps running.
- Documentation: "Updating your donation page" in the README and the setup guide.

## 1.0 (not yet released)

- A single donation page, for general support or a fundraiser with a goal, published as plain files.
- PayPal, Cash App or both, through ordinary links.
- A local setup page: text, photos, appearance and donation records.
- Basic mode: totals calculated from your donation records.
- Tracked mode: donation emails recorded in your own Google Sheet, with read-only public totals.
