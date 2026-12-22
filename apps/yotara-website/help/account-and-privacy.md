# Account, sign-in, and privacy

> Manage your password and account, understand hosted vs self-hosted sign-in, and what stays private.

Category: Data & account
Canonical URL: https://yotara.website/help/account-and-privacy

Yotara can run as a hosted beta at `beta.yotara.website` or on your own server. In both cases your tasks live in that instance's SQLite database.

## Account and sign-in

How you sign in depends on how the instance is set up:

- **Email mode** — sign in with your email and password. New accounts verify their email address first, and **Forgot password?** sends a reset link by email. **Settings → Account** shows whether your email is **Verified** or **Unverified**.
- **Local accounts mode** — sign in with a username and password created by the server administrator. There is no email delivery; **Settings → Account** labels the account **Server account**, and password resets are handled by the administrator (see below).

In **Settings → Account** you can:

- Add or change a **profile photo**. Photos are cropped and resized in your browser; initials show when no photo is set.
- **Change password** — passwords must be 8–128 characters and include an uppercase letter, a lowercase letter, a number, and a symbol.
- **Log out** of the account.
- **Delete account** — permanently removes the account and all of its data. This cannot be undone.

## Password resets

- **Email mode:** choose **Forgot password?** on the sign-in screen and follow the emailed link. If email is not configured on that server, ask the administrator.
- **Local accounts mode:** there is no self-service reset. Contact the local administrator of the instance and ask them to reset your password using the user management script (for example `docker compose exec api node apps/api/dist/scripts/manage-user.js reset-password --username <user>` or `LOCAL_ACCOUNTS=true pnpm user:manage reset-password --username <user>`), which also signs out existing sessions and clears login lockouts. Commands are documented in [docs/LOCAL-ACCOUNTS.md](https://github.com/apauldev/yotara/blob/main/docs/LOCAL-ACCOUNTS.md).

## Privacy

- On the hosted beta your data lives on the hosted instance; when you self-host, it stays in your own database and backups.
- Calendar feed URLs are treated like passwords: encrypted at rest and never returned by the API or written to logs. See [Connecting a calendar feed](/help/calendar-feeds).
- The marketing site at `yotara.website` uses no cookies and no cross-site tracking, only cookieless analytics. Its [privacy page](https://yotara.website/privacy/) has the details.

## Related guides

- [Self-hosting, backups, and upgrades](/help/self-hosting)
- [Themes, Simple Mode, and daily prompts](/help/personalize)
- [Troubleshooting](/help/troubleshooting)
