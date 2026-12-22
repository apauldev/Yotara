# Connecting a calendar feed

> Show read-only events from Google, Apple, Outlook, Fastmail, or any ICS feed next to your tasks.

Category: Plan ahead
Canonical URL: https://yotara.website/help/calendar-feeds

Yotara can show events from an external calendar next to your tasks. Calendar feeds are **read-only**: events come from your calendar and are never edited from Yotara; tasks remain yours to complete.

## Connect a calendar

1. Copy the calendar's secret **ICS** link (instructions below).
2. Open **Settings → Calendars**.
3. Paste the link into **Calendar URL**, give it an optional name and color, then choose **Connect calendar**.

You can connect more than one calendar. Each source row shows its name, host, how many events were found, when it last synced, and an error message if the last refresh failed.

### Is the URL private?

The URL is a secret: it usually contains a token that grants access to your calendar. Yotara encrypts it at rest, never shows it again after saving, and never returns it from the API or writes it to logs. Only connect a calendar you are comfortable sharing with your Yotara account.

## Where to find an ICS link

### Google Calendar

1. Open Google Calendar on the web and select **Settings**.
2. Under **Settings for my calendars**, choose your calendar.
3. Open **Integrate calendar**.
4. Copy **Secret address in iCal format** and paste it into Yotara.

The secret address grants access to this feed, so keep it private. If you cannot find it, your work or school administrator may have disabled it. [Google's setup guide](https://support.google.com/calendar/answer/37648)

### Outlook.com or Microsoft 365

1. Open Outlook on the web, switch to **Calendar**, then open **Settings**.
2. Go to **Calendar → Shared calendars**.
3. Under **Publish a calendar**, choose your calendar and the detail level, then select **Publish**.
4. Copy the **ICS** link (not the HTML link) and paste it into Yotara.

A published link can be viewed by anyone who has it. Your organization may disable calendar publishing. [Microsoft's setup guide](https://support.microsoft.com/en-us/outlook/share-your-calendar-in-outlook-on-the-web)

### Apple iCloud Calendar

1. In Calendar on iPhone, iPad, or Mac, open the calendar list.
2. Tap or click the info button beside the iCloud calendar you want to share.
3. Turn on **Public Calendar**, then choose **Share Link**.
4. Paste the link into Yotara as copied. Links starting with `webcal://` are converted to HTTPS automatically.

A public calendar link can be opened by anyone who has it. Turn off Public Calendar when you no longer need the feed. [Apple's setup guide](https://support.apple.com/en-gb/guide/icloud/mm6b1a9479/icloud)

### Fastmail

1. Open **Settings → Calendars**.
2. Select the calendar to edit and find its **Publish** section.
3. Enable **Full event details**, save, then copy the public calendar URL.
4. Paste that URL into Yotara.

The public URL can be viewed by anyone who has it. Fastmail's free/busy link does not include event details. [Fastmail's setup guide](https://www.fastmail.help/hc/en-us/articles/360060590793-Calendar-sharing-via-public-URL)

### Another calendar app

Look in the calendar's sharing or publishing settings for an **ICS** or **iCalendar** address, then copy the full web address. HTTPS links work directly and `webcal://` links are converted to HTTPS automatically. The feed must be reachable without signing in.

A calendar webpage, a Google `?cid=` link, a local `.ics` file, or an account sign-in URL is not an ICS feed URL.

## Keeping feeds fresh

- Yotara refreshes enabled feeds about every 15 minutes. It waits briefly after startup and backs off when a feed keeps failing.
- In **Settings → Calendars** you can toggle **Enabled**, choose **Refresh now**, or remove a source.
- Events appear on the **Calendar** page alongside dated tasks. If you have not connected a calendar, the **Calendar** page simply shows your dated tasks on their own.

## Related guides

- [Troubleshooting](/help/troubleshooting)
- [Reminders and notifications](/help/reminders-and-notifications)
- [Self-hosting, backups, and upgrades](/help/self-hosting)
