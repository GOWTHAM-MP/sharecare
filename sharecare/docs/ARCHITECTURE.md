# Architecture

ShareCare is a deliberately small system: one Node.js process, one SQLite file, and a browser app built from native ES modules. It has **no runtime dependencies** and **no build step**, which keeps it easy to read, run and audit.

```mermaid
flowchart LR
  B[Browser<br/>ES modules, hash router] -->|JSON + cookie| S[server.js<br/>router, security headers, rate limit]
  S --> R[src/routes/*<br/>auth, items, requests,<br/>orgs, admin, notifications]
  R --> M[src/models.js<br/>shared SQL + visibility rules]
  R --> N[src/notify.js]
  N -->|bell| DB[(SQLite<br/>data/sharecare.db)]
  N -->|email copy| O[outbox table]
  O --> W[mailer worker<br/>SMTP, retries]
  M --> DB
  R --> F[data/uploads<br/>public photos]
  R --> P[data/private<br/>organisation proof]
```

## Request lifecycle

```mermaid
stateDiagram-v2
  [*] --> pending: organisation sends request
  pending --> approved: coordinator approves<br/>(org must be verified)
  pending --> rejected: coordinator declines
  pending --> cancelled: organisation cancels
  approved --> approved: donor or org confirms
  approved --> completed: both confirmed<br/>(or coordinator confirms for both)
  approved --> rejected: coordinator withdraws
  approved --> cancelled: organisation cancels
  completed --> [*]: org may share a thank-you story
```

Items have their own gate before that: a donor's post is `pending`, then `approved` or `rejected` (with a note) by a coordinator. Only approved, available items are public.

## Key decisions

| Decision | Why |
|---|---|
| SQLite via `node:sqlite` | Zero install, one file to back up, WAL mode for concurrent reads. Plenty for a community-scale app. See "Scaling" below |
| Zero npm dependencies | No supply-chain surface, no install step, and the whole stack is readable |
| Versioned migrations (`PRAGMA user_version`) | Old databases upgrade in place. A test builds a release-1 database and upgrades it |
| Contacts hidden until approval | Privacy by default. Enforced in the API (`requestFor`), not just the UI |
| Two-way hand over | A donor claiming "handed over" is not proof. Both sides confirm, or a coordinator settles it |
| Notifications + email outbox | Events write a bell entry and queue an email in the same transaction. A worker sends with retry and backoff, so a mail outage never breaks a request |
| Polling, not WebSockets | One cheap summary call every 6 seconds. Simple to run behind any proxy. Easy to swap for server-sent events later |
| Hash routing | Static hosting friendly, no server routes needed for the UI |

## Security model

- Passwords hashed with scrypt (per-user salt). Sessions are random tokens, **stored hashed**, in an `HttpOnly` `SameSite=Lax` cookie.
- CSRF: every write requires `X-Requested-With: sharecare`, which a cross-site form cannot send.
- Uploads are checked by **magic bytes**, not file extension or declared type. Public photos and private documents live in different folders, and the private one is only reachable through a coordinator-only route.
- Content Security Policy: `script-src 'self'`, no inline scripts. The browser app builds DOM with `textContent`, never `innerHTML` with user data.
- Rate limiting (sliding window) on login, registration, password reset and overall traffic.
- Reset tokens are single-use, expire in an hour, and are stored hashed. Resetting signs out every session.
- Donor privacy: public views show first names only. Deleting an account anonymises it.

## Scaling and what was left out

Honest limits, so nobody is surprised:

- **One process, one SQLite file.** Fine for thousands of users. For several app servers, move to PostgreSQL. The SQL is plain and isolated in `src/`, so this is a contained change, but it was not done here.
- **Photos on local disk.** On a host with ephemeral storage, mount a persistent disk at `DATA_DIR` or swap in object storage.
- **Rate limiter is in memory.** Per process only.
- **Not built:** partial quantity splitting, regional coordinator assignment, email address verification at sign-up, multiple photos per item, a Tamil UI, WebSockets.

## Tests

`npm test` runs three suites against throwaway databases: the full journey through the API (including permissions, moderation, hand over, stories, account deletion and security headers), an in-place upgrade of a release-1 database, and real SMTP traffic against a fake mail server (auth, retries, backoff, skipping demo addresses).
