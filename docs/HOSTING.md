# Putting MeetHalfway online

Nothing is online yet. The site is one small Node program with no packages to install.

## What the host must offer

- **Node 24 or newer**, or Docker (a `Dockerfile` is included)
- **A permanent disk.** Rooms and accounts are in one SQLite file. Without a permanent disk, every restart deletes them.
- **One running copy only.** Live updates and request limits are kept in memory, so don't scale to two copies.
- **HTTPS.** Without it, phones block "Use current location".

## Settings

| Name | Set it to | Why |
|---|---|---|
| `HOST` | `0.0.0.0` | Lets the host reach the program. The Dockerfile sets this. |
| `PORT` | Usually set by the host | 8080 in Docker, 5173 otherwise |
| `DATA_DIR` | The permanent disk's folder, such as `/data` | Where rooms are saved |
| `TRUST_PROXY` | The number of proxies in front, usually `1` | Tells visitors apart. Too low: everyone shares one request limit. Too high: visitors can dodge the limits. |
| `CONTACT` | An email address | Shown to everyone on the Contact, Privacy and Terms pages |
| `OWNER` | Your name or your company | Shown on the Privacy page as who runs the site |
| `HOSTED_IN` | Where the server is, such as `Mumbai, India` | Shown on the Privacy page |
| `PUBLIC_URL` | The site's address, such as `https://example.com` | Needed for Google sign-in only |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From Google | Optional. Adds Google sign-in. See [LOGIN.md](LOGIN.md). Keep the secret private. |

Start command: `node backend/server.cjs`. Health check: `/healthz`, which answers `ok`.

## Before opening it to people

1. Read `/privacy` and `/terms` and agree with every line. A lawyer has not checked them. Ask one about India's data protection law, above all the rules for users under 18.
2. Set `CONTACT`, `OWNER` and `HOSTED_IN`. The program prints a warning when it starts if one is missing.
3. Open the `http://` address. It should jump to `https://`. If it doesn't, check `TRUST_PROXY`.
4. Create a room, restart the site, and check the room is still there.
5. Join the room from a phone on mobile data.
6. If you add backups or access logs, say so on the privacy page: deleted rooms and accounts stay in old backups.
7. Connect an email service, so people can confirm their address and reset a forgotten password. This is not built yet.
8. Create an account, save a place, log out, log in again, then delete the account.
