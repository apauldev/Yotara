# Troubleshooting

> Fixes for calendar refresh failures, import problems, sign-in issues, and common error messages.

Category: Self-hosting & troubleshooting
Canonical URL: https://yotara.website/help/troubleshooting

Most issues have a simple cause. Start with the guide for the feature, then check the quick fixes below.

## Calendar feeds

**A feed shows an error or will not connect**

Settings → Calendars shows the last error under each source. Try:

1. Open the calendar URL in a new browser tab. It should download or show an iCalendar (`.ics`) feed — not a calendar webpage or a sign-in page. The feed has to be reachable without signing in.
2. Check you copied the right link. A Google `?cid=` link, a calendar webpage, a local `.ics` file, or an account sign-in URL is not an ICS feed URL.
3. Remember that `webcal://` links are converted to HTTPS automatically, so they work as copied.
4. If you connected through work or school, calendar publishing may be disabled by the administrator.
5. Select **Refresh now** on the source to retry immediately.

If the URL itself is wrong, you cannot view it again in Yotara (it is encrypted and hidden). Remove the source and connect it again with the correct link.

**Events seem out of date**

Enabled feeds refresh about every 15 minutes, with a short delay after startup and backoff for feeds that keep failing. Check that **Enabled** is on, confirm your server can reach the calendar provider, and use **Refresh now** to test.

## Import problems

- **"File exceeds the ... limit"** — CSV imports are capped at 10 MB and 10,000 tasks. Split the file into smaller batches.
- **Nothing parses** — the file must be `.csv`, `text/csv`, or `text/plain`, and it cannot be empty or contain headers with no rows.
- **Too many rows or columns** — a file can have up to 20,000 rows and 100 columns.
- **Unexpected values** — mapping for other apps (Todoist, TickTick, custom CSVs) is experimental; review the warnings in the preview step before confirming.

Files are parsed in your browser first, so a failed parse does not upload anything.

## Sign-in and password problems

- **Local accounts mode:** there is no self-service password reset. Contact the local administrator of the instance and ask them to reset your password via the user management script (`docker compose exec api node apps/api/dist/scripts/manage-user.js reset-password --username <user>` or `LOCAL_ACCOUNTS=true pnpm user:manage reset-password --username <user>`). It also signs out existing sessions and clears lockouts. See [docs/LOCAL-ACCOUNTS.md](https://github.com/apauldev/yotara/blob/main/docs/LOCAL-ACCOUNTS.md).
- **Email mode:** use **Forgot password?** on the sign-in screen. If the reset email never arrives, the server may not have email delivery configured — ask the administrator.
- **Email still unverified:** check **Settings → Account** for the Verified badge and follow the link in your verification email.

## Notifications

- Desktop notifications only work while Yotara is open in that browser. They are not push notifications.
- If the setting reads **Blocked — enable in browser settings**, allow notifications for the site in your browser's site settings.
- Confirm the task has a due date (and a due time if you want an exact-time reminder). See [Reminders and notifications](/help/reminders-and-notifications).

## Exports over 10,000 tasks

The in-app export covers up to 10,000 tasks. For larger datasets, back up the SQLite database directly — see [Self-hosting, backups, and upgrades](/help/self-hosting).

## If something still fails

Yotara shows short messages like "Could not load your tasks right now. Try again." when a request fails. Retry first. If you self-host, check the API logs (`docker compose logs api`) and confirm the API health check responds (`/api/health`). For bugs, open an issue at [github.com/apauldev/yotara/issues](https://github.com/apauldev/yotara/issues).

## Related guides

- [Connecting a calendar feed](/help/calendar-feeds)
- [Import and export](/help/import-and-export)
- [Self-hosting, backups, and upgrades](/help/self-hosting)
