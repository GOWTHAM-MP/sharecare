# ShareCare

**Old things. New hope.** ShareCare is a full-stack web app that connects people who have spare bags, books, bottles and clothes with verified orphanages, schools and care homes that need them. A coordinator reviews every post and every request, and contact details stay private until a match is approved.

![Node](https://img.shields.io/badge/node-%E2%89%A522.13-3c873a) ![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-7c5cff) ![Database](https://img.shields.io/badge/database-SQLite-0b1f3a) ![Tests](https://img.shields.io/badge/tests-15%20passing-10b981) ![License](https://img.shields.io/badge/license-MIT-blue)

![ShareCare home page](docs/screenshots/home.jpg)

## Why this project

Giving things away should be easy, safe and trusted. Most donation groups run on chat messages, where nobody can tell who is genuine and phone numbers are public. ShareCare puts a human coordinator in the middle:

1. A **donor** posts an item with a photo. A coordinator checks the post.
2. A verified **organisation** requests it with a short message.
3. The **coordinator** approves the best match. Only then do donor and organisation see each other's contact details and open a chat.
4. **Both sides confirm** the hand over. The organisation can then share a thank-you story.

## Features

**For donors:** post items with photos, edit or remove until requested, follow every request in a clear request box, confirm hand over, notifications in the app and by email.

**For organisations:** register with proof of registration, browse and request items, track each request from review to hand over, chat after approval, share thank-you stories.

**For coordinators:** a control panel with live counts, a post review queue (approve or ask for changes with a note), organisation verification with a private document viewer, request approval, team management.

**Platform**
- Notification bell with unread count, and automatic refresh of the open page when something changes
- Two-way hand over confirmation (donor and organisation), coordinator can settle for both
- Email through any SMTP server, with a retrying outbox. Without SMTP, links are printed to the console
- Forgot and reset password by email link
- Profile page: edit details, change password, email preferences, delete account
- Public thank-you stories and organisation directory
- Pagination, search, category filters, accessible dialogs with focus trapping, skip link, keyboard friendly, reduced-motion support
- Responsive design, Open Graph and Twitter cards, web manifest, health endpoint, graceful shutdown

<table>
<tr>
<td><img src="docs/screenshots/donor-notifications.jpg" alt="Donor dashboard with notification bell"></td>
<td><img src="docs/screenshots/console.jpg" alt="Coordinator console"></td>
</tr>
<tr>
<td><img src="docs/screenshots/request.jpg" alt="Request page with chat and two-way hand over"></td>
<td><img src="docs/screenshots/console-review.jpg" alt="Post review queue"></td>
</tr>
</table>

<img src="docs/screenshots/mobile.jpg" alt="Mobile layout" width="260">

## Quick start

Needs **Node.js 22.13 or newer**. There is nothing to install.

```bash
git clone https://github.com/GOWTHAM-MP/sharecare.git sharecare-repo
cd sharecare-repo/sharecare
npm start

Open <http://localhost:3000>. A demo database is created on first run.

| Role | Email | Password |
|---|---|---|
| Donor | `arun@sharecare.demo` | `Demo@1234` |
| Organisation | `anbuillam@sharecare.demo` | `Demo@1234` |
| Coordinator | `coordinator@sharecare.demo` | `Coordinator@123` |

The login window also has one-click demo buttons. To try the full journey: log in as the organisation and request an item, switch to the coordinator and approve it, then confirm the hand over from both sides.

Other commands: `npm run dev` (auto restart), `npm test`, `npm run reset` (wipe local data).

## Configuration

Everything is an environment variable (or a `.env` file). See [`.env.example`](.env.example). The ones that matter for a real deployment:

| Variable | Purpose |
|---|---|
| `NODE_ENV=production` | Secure cookies, HSTS, JSON logs |
| `BASE_URL` | Public address, used in email links |
| `DATA_DIR` | Where the database and uploads live. Use a persistent disk |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | First coordinator. **Change the default password** |
| `SEED_DEMO=0` | Skip demo data |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Real email |
| `TRUST_PROXY=1` | When behind a reverse proxy |

## Deploy

A `Dockerfile` and a `render.yaml` are included.

```bash
docker build -t sharecare .
docker run -p 3000:3000 -v sharecare-data:/data \
  -e BASE_URL=https://your.domain -e ADMIN_PASSWORD='choose-a-strong-one' sharecare
```

Health check: `GET /healthz`.

## Tech

| Layer | Choice |
|---|---|
| Server | Node.js `http`, a small custom router, no framework |
| Database | SQLite through `node:sqlite`, versioned migrations |
| Frontend | Vanilla JavaScript ES modules, hash router, no build step |
| Auth | scrypt password hashes, hashed session tokens in an `HttpOnly` cookie |
| Email | Hand-written SMTP client (TLS, STARTTLS, AUTH LOGIN) with an outbox and retries |
| Tests | `node:test` end to end, a migration test and a fake SMTP server |
| CI | GitHub Actions: tests and Docker build |

No runtime dependencies. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for diagrams and decisions, and [docs/API.md](docs/API.md) for every endpoint.

## Security

CSRF header on all writes, strict Content Security Policy, scrypt hashing, hashed session and reset tokens, magic-byte upload validation, private storage for organisation documents, rate limits, first-name-only public views, contact details hidden until approval. Details in the architecture doc.

## Tests

```bash
npm test
```

Covers the whole journey (posting, moderation, requests, approval, chat, two-way hand over, stories), roles and permissions, sign-up with documents, password reset, account deletion, rate limits and security headers, upgrading an old database in place, and real SMTP delivery with retries.

## Known limits and roadmap

Built to be honest about scope:

- Single server with SQLite. Moving to PostgreSQL is the natural next step for multiple servers.
- Photos are stored on local disk. Object storage would suit a hosted setup.
- Not yet built: partial quantity splitting, regional coordinators, email verification at sign-up, several photos per item, a Tamil interface, real-time WebSockets (polling is used).

## Author

Built by **Gowtham**, final-year B.E. Computer Science and Engineering student, as a project to showcase full-stack engineering. Feedback and ideas are welcome.

## License

MIT
