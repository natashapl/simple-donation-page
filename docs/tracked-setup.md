# Automatic donation tracking with Google Sheets

Automatic tracking lets you keep your fundraising totals up to date without manually updating and republishing your website every time you receive a donation.

Google Apps Script reads supported donation notifications from Gmail, records donations in your private Google spreadsheet, and makes your public fundraising figures available to your website.

```text
Gmail → Google Apps Script → Google Sheets → Donation website
```

All you need is a Google account that receives your donation notifications. You don't need a separate database, application server or programming experience. Your website can still be hosted on an ordinary static web host.

> **Before relying on automatic tracking:** The script has been tested using simulated Google services, and a test web app has successfully returned data to a separate website in three browser engines. Compare your first imports with your payment account histories to make sure your donations are being recorded correctly.

## Contents

- [Before you start](#before-you-start)
- [1. Create a spreadsheet](#1-create-a-spreadsheet)
- [2. Add the tracking script](#2-add-the-tracking-script)
- [3. Set up the spreadsheet and authorize the script](#3-set-up-the-spreadsheet-and-authorize-the-script)
- [4. Configure your tracking settings](#4-configure-your-tracking-settings)
- [5. Transfer existing donations](#5-transfer-existing-donations)
- [6. Test and enable email imports](#6-test-and-enable-email-imports)
- [7. Deploy the tracking web app](#7-deploy-the-tracking-web-app)
- [8. Connect your website](#8-connect-your-website)
- [Managing donations](#managing-donations)
- [Reviewing potential duplicates](#reviewing-potential-duplicates)
- [Emails that need attention](#emails-that-need-attention)
- [Supported donation notifications](#supported-donation-notifications)
- [Privacy and permissions](#privacy-and-permissions)
- [Service limits](#service-limits)
- [Backing up your records](#backing-up-your-records)
- [Updating the script](#updating-the-script)
- [Turning off automatic tracking](#turning-off-automatic-tracking)
- [Troubleshooting](#troubleshooting)

## Before you start

- [Set up your donation website](setup.md) first. Automatic tracking is optional, and your website works without it.
- Use the Google account that receives your PayPal, Cash App or GoFundMe notifications. If notifications arrive at another email address, configure automatic forwarding to Gmail and add the original recipient address in your tracking settings. Do not forward individual messages using the Forward button; the importer requires the original notification to arrive unchanged.
- The importer currently supports specific English (United States) notification formats. See [Supported donation notifications](#supported-donation-notifications) for details.
- Have your existing donation records and payment account histories available so you can verify your totals during setup.

## 1. Create a spreadsheet

1. Go to [Google Sheets](https://sheets.google.com) and select **Blank spreadsheet**.
2. Give your spreadsheet a name, such as `Donation records`.
3. In the Google Sheets menu bar at the top of the page, select **File → Settings** and set the **Time zone** to your local time zone. This is used for donation dates.

Keep this spreadsheet private. It will contain donor information and transaction records. You do not need to share it publicly or use Google's Publish to web feature.

## 2. Add the tracking script

1. In the Google Sheets menu bar, select **Extensions → Apps Script**. The Apps Script editor opens in a separate browser tab. Keep your spreadsheet open; you will return to it during setup.
2. Click **Untitled project** at the top of the editor and rename it, for example, `Donation tracking`.
3. Open `Code.gs` in the editor and remove its existing contents. Copy the entire contents of [apps-script/Code.gs](../apps-script/Code.gs) from this project, paste them into the editor, and save.
4. In the Apps Script editor, click the gear icon to open **Project Settings**, then enable **Show "appsscript.json" manifest file in editor**.
5. Return to the code editor using the `< >` icon in the Apps Script sidebar. Open `appsscript.json`, replace its contents with those from [apps-script/appsscript.json](../apps-script/appsscript.json), and save.

## 3. Set up the spreadsheet and authorize the script

1. Return to your Google Sheets browser tab and reload the page. After a moment, a new **Donation page** menu should appear in the menu bar at the top, next to **Help**.
2. From the Google Sheets menu bar, select **Donation page → Set up or repair**.
3. Review the permissions Google requests. Grant all of the permissions required by the script. If Google presents a list of checkboxes, select all after confirming they match the expected permissions below.

| Permission | Why it is needed |
|---|---|
| Read your email | Find donation notifications. The script does not send, modify or delete emails. |
| View and edit this spreadsheet | Record donations and calculate fundraising totals. |
| Run on a schedule | Check for new donation notifications every 15 minutes. |

### Google's unverified app warning

Google may display a warning that the app has not been verified. This is expected when authorizing your own copy of the script, which has not gone through Google's app verification process.

Confirm that the project name matches the one you created and that you recognize and trust the code you installed. Select **Advanced**, then follow the link to continue to your project. If you do not recognize the project or its source, stop before granting access.

After authorization, five new worksheet tabs should appear at the bottom of your spreadsheet: **Status**, **Donations**, **Settings**, **Needs attention** and **Transfer**. If setup does not finish automatically, select **Donation page → Set up or repair** again from the Google Sheets menu bar.

Throughout this guide, **Donation page** refers to the custom menu at the top of Google Sheets. **Status**, **Donations**, **Settings**, **Needs attention** and **Transfer** refer to the worksheet tabs at the bottom.

You can run **Set up or repair** again whenever needed. It is designed to add missing components without replacing existing records.

## 4. Configure your tracking settings

At the bottom of your spreadsheet, select the **Settings** worksheet tab. Column A lists the settings, column B (**Your value**) is where you enter or select your preferences, and column C (**What it means**) explains each setting.

Leave all three **Import ... emails** settings set to `No` for now. You'll enable them in step 6, after transferring any existing donations.

| Setting | What to enter |
|---|---|
| Currency | The currency code used by your website, such as `USD`. |
| Opening balance runs through | Optional. The last date covered by donations included in your opening balance. |
| Opening balance amount | The total amount already raised through that date. |
| Opening balance number of donations | Optional. Leave blank if the number of donations included in the balance is unknown. This hides the public donation count. |
| Count donations from | The earliest date from which notification emails should be imported. Use your opening balance date or an earlier date, as appropriate. |
| GoFundMe campaign address | Your campaign URL, if you use GoFundMe. Only notifications for that campaign are imported. |
| New imports | **Wait for my review** (default) or **Count automatically**. |
| Other addresses of yours that receive notifications | Any other email addresses where you receive donation notifications that are forwarded to this Gmail account. |
| Send the number of donations to your page | `Yes` to publish the donation count, or `No` to hide it. |
| Recent donations to send to your page | The number of recent donations to publish, from 0 to 20. |
| Send donor names to your page | Leave at `No` unless you want to publish donor names that have been explicitly approved. |

An opening balance represents money you've already raised without having to record each historical donation individually.

If you plan to transfer existing records in step 5, leave all three opening balance settings empty. The transfer fills them in for you and will not proceed if they already contain values.

## 5. Transfer existing donations

If you have not recorded any donations in the website setup utility, skip to step 6.

1. In a terminal on your computer, run `npm run setup` from the donation website project folder and open the website setup page at the address shown.
2. Make sure your fundraising figures use individual donation records and calculated totals. If you previously entered totals manually, select **Switch to calculated totals** first.
3. Under **Automatic donation tracking**, select **Copy donation records**. The setup page displays the number of records and their total.
4. Switch back to your Google spreadsheet. Select the **Transfer** worksheet tab at the bottom, click cell **A3**, and paste the copied data.
5. From the Google Sheets menu bar at the top, select **Donation page → Bring in earlier records**.
6. Review the proposed totals and compare them with your existing website. If they match, select **Yes** to confirm the transfer.

The transfer is intended to run once, into an empty donation ledger. It will not merge with or replace existing records. If potential duplicates are identified during transfer, the records retain their existing contribution to your website's total. Review those rows afterward.

Your original records remain in your website configuration but are not displayed or used for fundraising totals while automatic tracking is enabled.

Return to the **Settings** worksheet tab and set **Count donations from** in the **Your value** column to your opening balance date or the date of your newest transferred record, as appropriate. This limits the import of older notifications. Notifications matching previously transferred donations are flagged as potential duplicates rather than added to the total again.

## 6. Test and enable email imports

Before connecting your website to automatic tracking, check that the script correctly identifies your donation notifications.

1. In the **Settings** worksheet tab at the bottom of your spreadsheet, set the import options in the **Your value** column to `Yes` for each service you use:
   - Import PayPal emails
   - Import Cash App emails
   - Import GoFundMe emails
2. From the Google Sheets menu bar at the top, select **Donation page → Preview recent emails**. The preview displays recent supported notifications with their dates and amounts, without donor names or changes to your records.
3. Compare the preview with your transaction history on each payment or fundraising platform you enabled.
4. Once you are satisfied with the results, select **Donation page → Import everything since the start date** from the same menu.
5. Open the **Donations** worksheet tab at the bottom of your spreadsheet. If you selected **Wait for my review**, imported donations appear with a **Waiting** status. After verifying each donation, change its **Status** to **Counted**.
6. Open the **Needs attention** worksheet tab to check for notifications that could not be processed or need further attention.
7. Open the **Status** worksheet tab to review your fundraising totals and import status.

Automatic imports run every 15 minutes. Google sends a notification if a scheduled run fails.

## 7. Deploy the tracking web app

A Google Apps Script web app provides a public URL your website can use to retrieve fundraising totals and other approved public donation information. Your spreadsheet itself remains private.

1. Switch to your Apps Script browser tab (or reopen it from the Google Sheets menu bar using **Extensions → Apps Script**). In the Apps Script editor, select **Deploy → New deployment**.
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Configure the deployment as follows:
   - **New description:** Donation Tracking Script
   - **Execute as:** Me
   - **Who has access:** Anyone (not Anyone with Google account)
4. Select **Deploy** and copy the **Web app URL**. The URL ends in `/exec`.
5. Open the URL in a private or incognito browser window. You should see JSON data without being asked to sign in. For a fundraiser using US dollars, the response begins with `{"currency":"USD"`. Check that it contains only the expected public information, including donor names only where you have approved their publication.

For an additional check, open a terminal in the project folder on your computer and run:

```bash
npm run check:totals -- "PASTE-YOUR-ADDRESS"
```

Replace `PASTE-YOUR-ADDRESS` with your web app URL. Each check should report `PASS`.

### Why these deployment settings are required

**Anyone** allows visitors to retrieve public fundraising figures without signing in to Google. **Me** allows the web app to run under your account.

The public endpoint is designed to return only a prepared summary of approved public data. It does not provide visitors with access to Gmail, the private spreadsheet, import operations or editing functions. Because the web app executes under your account, install only code you trust and verify its public response before connecting it to your website.

## 8. Connect your website

1. In a terminal, run `npm run setup` from the donation website project folder and open the website setup page at the address shown.
2. In the website setup page, locate **Automatic donation tracking**, paste your web app URL into **Google Apps Script web app URL** and turn on **Enable automatic tracking**.
3. Confirm that your page type, currency and fundraising goal are correct, then save.
4. In your terminal, run `npm run build` from the project folder and upload the generated `dist` folder to your web host. See [Publishing](publishing.md) for instructions.
5. Open your published website and compare its fundraising figures with the **Status** tab in your spreadsheet.

Once tracking is enabled, you do not need to rebuild or republish your website when donations change. Rebuild only when you change your website's configuration or content.

## Managing donations

In Google Sheets, open the **Donations** worksheet tab at the bottom to review and manage individual contributions. Each row represents one donation.

Columns with green headings are editable. Columns with grey headings are managed by the script and display a warning if you try to edit them.

Fundraising totals are recalculated a few seconds after a change. Visitors receive the updated figures the next time they open your website, provided the tracking service is available.

| To do this | Follow these steps |
|---|---|
| Record a cash donation, check or bank transfer | On the next empty row, enter the **Date** and **Amount**, then set **Status** to **Counted**. |
| Approve an imported donation | Verify its details and change **Status** to **Counted**. |
| Exclude a donation | Set **Status** to **Excluded**. Do not delete imported rows. |
| Correct an amount or date | Edit the corresponding field. |
| Record a refund | Enter the refunded amount under **Refunded**. This updates your fundraising records; you must issue the actual refund through the original payment provider. |
| Display a donation already included in your opening balance | Set **Status** to **In opening balance**. It can appear in the recent donations list without increasing the total. If it is refunded, reduce the opening balance accordingly. |
| Record that a donation has been checked against your payment account | Set **Basis** to **Reconciled**. |
| Publish a donor's name | With the donor's permission, enter their preferred **Public name**, set **Show name** to `Yes`, set **Send donor names to your page** to `Yes` in the spreadsheet's **Settings** tab. Donor recognition must also be enabled in your website configuration. |
| Withdraw public donor recognition | Clear **Show name**. The name is removed from the public data after the summary is updated. |
| Record a payment received in another currency | Enter the amount received in your configured currency, then set **Status** to **Counted**. |

Only complete, valid records contribute to your fundraising total. Check **In your totals** to see whether a donation is counted. If it is not, **What to check** explains why.

You can sort and filter the spreadsheet, but do not rename its column headings. The script uses them to identify fields.

## Reviewing potential duplicates

The importer checks for donations that may have already been recorded. Potential duplicates are held for review rather than automatically counted or deleted.

A donation may be flagged when:

- Its date falls within the period covered by your opening balance. For email notifications, this includes the following day.
- An imported donation and a manually recorded donation have the same amount within two days of each other, regardless of which was recorded first.
- Two manual entries have the same date, amount and donor name.
- Two GoFundMe notifications have the same donor name and amount within one day.
- Two records have the same transaction number.

In the **Donations** worksheet tab, the reason appears in the **What to check** column.

If you've verified that the record represents a separate donation, select **Yes** under **Checked: not a repeat**. If it is a duplicate, set its **Status** to **Excluded** or **In opening balance**, whichever applies. A record may be flagged again if a new potential match is found later.

Reprocessing the same email or date range does not add the same imported record again. If you delete an imported row, its original notification will not be imported again, which is why excluding records is preferable to deleting them.

Always compare unusually large amounts or unfamiliar transactions with your payment account history. An email notification is not independent confirmation that funds have settled in your account.

## Emails that need attention

Open the **Needs attention** worksheet tab at the bottom of your spreadsheet to see notifications that the script could not record. This can happen when a provider changes its email format, Gmail cannot authenticate the sender, or the message was addressed to an email address not listed in your settings.

These notifications do not contribute to your fundraising total.

Check the transaction against your payment account. If the donation is genuine, record it manually and set **Done** to `Yes`. If a later version of the importer supports that notification format, it can record the notification and mark it as handled. Review any potential duplicate that results.

The importer cannot detect a notification that was never sent or reliably recognize an entirely new subject line. Compare your fundraising records with your payment account histories at least once a month.

## Supported donation notifications

The importer currently supports the following observed English-language notification formats.

| Source | Notification | Notes |
|---|---|---|
| PayPal | `Notification of Donation Received` from `service@paypal.com` | Donation notifications. These emails do not identify a specific donation button or campaign, so review unrelated donations if you use the account for more than one purpose. |
| Cash App | `Payment received` from `cash@square.com` | English, US dollars. In automatic mode, a payment is counted only if its note includes `donation` or `donate`. Notifications from `cash.app` addresses are reported for attention rather than counted. |
| GoFundMe | A subject such as `Jane donated $25` from `support@messages.gofundme.com` | English. Only notifications matching your configured campaign are imported. |

Notifications must pass Gmail sender authentication checks (DKIM and DMARC). Messages in Spam and Trash are ignored.

Notification formats for refunds, reversals and recurring payments have not yet been confirmed. Record these manually and reconcile them against your payment account history.

Donors who want their names displayed publicly can include `Display my name publicly as ...` in their payment note, where supported. Their request appears under **Name requested**. It will not be published until you enter the approved display name in **Public name**, set **Show name** to `Yes`, set **Send donor names to your page** to `Yes` in the spreadsheet's **Settings** tab, and turn on **Enable donor recognition** in the website setup page.

## Privacy and permissions

- **Your spreadsheet:** Contains donor names, amounts, dates, transaction numbers and your administrative notes. The importer does not store full email messages or donor email addresses. Keep the spreadsheet private; people you share it with can access the records their permissions allow.
- **Your web app URL:** Returns public fundraising information, including the amount raised, optional donation count and up to 20 recent donations with amounts, dates and approved display names. It does not return private donor or transaction records. The URL is part of your public website and is accessible to anyone.
- **Website visitors:** When a visitor opens your page, their browser requests the fundraising summary from Google without sending cookies with that request. Google receives network and browser information such as their IP address. Your website's privacy notice explains this.
- **Browser storage:** The website retains the last known fundraising totals locally for use when the tracking service is unavailable. It does not persist donor names in this cache.
- **Gmail access:** The script uses read-only access to locate supported notifications. It does not send, modify or delete emails or publish their full contents.

You can revoke the script's permissions at any time through your [Google account permissions](https://myaccount.google.com/permissions).

## Service limits

Google Apps Script has [usage limits](https://developers.google.com/apps-script/guides/services/quotas). For consumer accounts, these include 30 simultaneous executions per user, 90 minutes of scheduled trigger runtime per day and 50,000 stored-property read/write operations per day. Google may change these limits.

Usage will depend on the number of notifications you receive, website traffic and how often the script runs. A busy fundraiser may reach these limits.

While the totals load, returning visitors see the totals their browser saw last, and first-time visitors see plain placeholder shapes. If Google is unavailable or a quota is exceeded, your website keeps displaying the last known totals for returning visitors when available. Otherwise, it displays a message that fundraising totals are temporarily unavailable. **Donation buttons continue to work independently of automatic tracking.**

In initial tests using sample data, responses generally arrived within one or two seconds, although some took longer. Actual response times may vary. Your website indicates when no successful tracking check has occurred for two hours.

## Backing up your records

Back up your donation records periodically, especially before making significant changes to the spreadsheet or updating the script.

- From the Google Sheets menu bar, select **File → Make a copy** to create a separate Google spreadsheet, or **File → Download → Microsoft Excel** to download all worksheet tabs.
- From the same menu bar, select **File → Version history** to review or restore an earlier version.
- Keep backups private because they contain donor information.

A copy of the spreadsheet includes its bound script but not the original scheduled trigger or web app deployment. Do not enable imports on both copies at the same time.

## Updating the script

1. From the Google Sheets menu bar, select **Extensions → Apps Script** to open the script editor. Replace the contents of `Code.gs` with the updated project file. Update `appsscript.json` as well if it has changed, then save.
2. Switch back to your spreadsheet browser tab. From the Google Sheets menu bar, select **Donation page → Set up or repair**.
3. Switch back to the Apps Script editor and select **Deploy → Manage deployments**. Edit your existing web app deployment, select **New version**, and click **Deploy**.

Updating the existing deployment preserves its URL, so you do not need to change your website configuration. If you skip step 3, your public web app continues running the previously deployed version of the script.

## Turning off automatic tracking

If you no longer want to use automatic tracking:

1. From the Google Sheets menu bar, select **Donation page → Turn off automatic imports**.
2. On your computer, run `npm run setup` from the project folder and open the website setup page. Disable **Enable automatic tracking**, and enter your current fundraising figures under **Donations so far**. Save, build and republish your website before archiving the web app if your website is live.
3. From the Google Sheets menu bar, select **Extensions → Apps Script**. In the Apps Script editor, select **Deploy → Manage deployments** and archive the web app deployment.
4. Revoke the script's access through your [Google account permissions](https://myaccount.google.com/permissions).
5. Keep the private spreadsheet for your records or delete it when you no longer need it.

## Troubleshooting

| Problem | What to check |
|---|---|
| The **Donation page** menu is missing from the Google Sheets menu bar | Reload the spreadsheet and confirm that the script was saved in the Apps Script editor. |
| Google reports that authorization is required or a permission is missing | From the Google Sheets menu bar, select **Donation page → Set up or repair** and grant the required permissions after verifying the project and permissions. |
| No donations have been imported | Confirm that the appropriate email sources are enabled, the start date is correct, and the notifications reach your Gmail account. Check the **Status** and **Needs attention** worksheet tabs for errors. |
| **Needs attention** says a message was addressed to someone else | If the address belongs to you, add it to **Other addresses of yours that receive notifications** in the spreadsheet's **Settings** tab. |
| The web app URL opens a Google sign-in page | In the Apps Script editor, open **Deploy → Manage deployments** and check that the web app deployment has **Who has access** set to **Anyone**, then redeploy if necessary. |
| The web app returns `{"error":"not-ready"}` | From the Google Sheets menu bar, select **Donation page → Update page totals now**. |
| Your website says totals are unavailable | Open the web app URL in a private browser window. Confirm that the URL in your website configuration is correct and that the website and spreadsheet use the same currency. |
| Your website displays outdated totals | Check the **Status** tab for a failed or overdue import. |
| The script reports a missing column | From the Google Sheets menu bar, select **Donation page → Set up or repair**. |