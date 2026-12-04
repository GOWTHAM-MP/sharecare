# ShareCare API

JSON over HTTP. All paths start with `/api`. Authentication is a session cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in production).

**Every non-GET request must send the header `X-Requested-With: sharecare`.** Requests without it get `403`. This blocks cross-site form posts (CSRF) even before the cookie rules apply.

Errors always look like `{ "error": "Human readable message." }` with a fitting status: `400` validation, `401` not logged in, `403` wrong role, `404` not found, `409` conflict, `429` rate limited.

Roles: **donor**, **organization**, **coordinator**.

## Public

| Method | Path | Notes |
|---|---|---|
| GET | `/healthz` | `{ ok, uptime, schema, latestSchema }` for uptime checks |
| GET | `/api/config` | Categories, conditions, org types, feature flags (`moderation`, `requireOrgDocument`, `mailMode`, `demo`) |
| GET | `/api/stats` | Public counters for the home page |
| GET | `/api/items` | Approved, live items. Query: `category`, `q`, `limit` (max 48, default 12), `offset`. Returns `{ items, total }`. Donors appear by first name only |
| GET | `/api/items/:id` | One live item |
| GET | `/api/organizations` | Public directory with verified flag and items received |
| GET | `/api/stories` | Thank-you stories from completed hand overs |

## Accounts

| Method | Path | Body / notes |
|---|---|---|
| POST | `/api/register` | `role`, `name`, `email`, `password` (8+ chars, letter and number), `phone`, `city`. Organisations also send `org_name`, `org_type`, `about`, `document` (data URL of a PDF/JPEG/PNG/WebP, max about 4 MB) |
| POST | `/api/login` | `email`, `password`. Rate limited per IP and per email |
| POST | `/api/logout` | |
| GET | `/api/me` | `{ user }` or `{ user: null }` |
| PATCH | `/api/me` | `name`, `phone`, `city`, `email_notifications` |
| POST | `/api/me/password` | `current`, `next`. Signs out every other device, keeps this one |
| DELETE | `/api/me` | `password`. Anonymises the account and closes open requests. The last coordinator cannot leave |
| POST | `/api/forgot` | `email`. Always answers 200 so it cannot be used to find accounts |
| POST | `/api/reset` | `token`, `password`. Token works once, for one hour, and signs out every session |

## Items (donor)

| Method | Path | Notes |
|---|---|---|
| POST | `/api/items` | `title`, `category`, `quantity`, `condition`, `city`, `description`, `image` (data URL). Starts as `pending` when moderation is on |
| PATCH | `/api/items/:id` | Owner only, and only before anyone has requested it. Goes back to review |
| DELETE | `/api/items/:id` | Owner or coordinator. Not allowed once handed over |
| GET | `/api/my/items` | The donor's items with their requests and moderation state |

## Requests

| Method | Path | Notes |
|---|---|---|
| POST | `/api/requests` | Organisation only. `item_id`, `message`. One request per organisation per item |
| GET | `/api/requests` | Mine (donor or organisation) or all (coordinator, `?status=`) |
| GET | `/api/requests/:id` | Participants and coordinators. Contact details come back only after approval, or to a coordinator |
| POST | `/api/requests/:id/status` | `action`: `approve` (coordinator, organisation must be verified), `reject` (coordinator), `cancel` (organisation), `confirm` (donor, organisation, or coordinator for both). A hand over completes only when both sides confirmed |
| POST | `/api/requests/:id/thanks` | Organisation, once, after completion. Becomes a public story |
| GET / POST | `/api/requests/:id/messages` | Chat between the three parties. `?after=<id>` returns only newer messages. Closed on declined or cancelled requests |

## Notifications

| Method | Path | Notes |
|---|---|---|
| GET | `/api/notifications/summary` | `{ unread, latest, touched }`. Cheap. The app polls this every 6 seconds and refreshes the open page when it changes |
| GET | `/api/notifications` | Latest list with `unread` count |
| POST | `/api/notifications/read` | `{ id }` or `{ all: true }` |

## Coordinator

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/stats` | Counts for the console tiles, including `unverified` and `itemsToReview` |
| GET | `/api/admin/items` | Every item with moderation state |
| POST | `/api/admin/items/:id/moderate` | `decision`: `approve` or `reject` (with a required `note` the donor sees) |
| GET | `/api/admin/organizations` | With contact details and `has_document` |
| POST | `/api/admin/organizations/:id/verify` | `{ verified: true \| false }` |
| GET | `/api/admin/organizations/:id/document` | The uploaded proof. Served with `no-store` and a sandboxing CSP. Never available under `/uploads` |
| GET / POST | `/api/admin/team` | List or add coordinators |

## Rate limits

Overall: 900 requests per minute per client IP. Specific limits (over the limit returns `429`):

| Action | Limit |
|---|---|
| Login | 10 failed attempts per 15 minutes, per IP and email |
| Register | 10 per hour per IP |
| Forgot password | 5 per hour per IP |
| Reset password | 10 per hour per IP |
| Change password / delete account | 5 per 15 minutes per user |
| Post an item | 20 per day per user |
| Send a request | 30 per day per user |
| Chat messages | 40 per minute per user |

Set `TRUST_PROXY=1` behind a reverse proxy so the real client IP is used.
