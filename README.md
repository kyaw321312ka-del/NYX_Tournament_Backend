# NYX Tournament Backend

## Local Docker development

The root `docker-compose.yml` and `Dockerfile` run the API, MariaDB, Redis, and
phpMyAdmin locally. If you do not already have a root `.env`, copy
`.env.example` to `.env` and configure the local Docker passwords and required
API settings. Keep `DATABASE_URL` for your local API setup and set
`DOCKER_DATABASE_URL` to the Compose hostname `db`. Run these commands from the
repository root:

```powershell
docker compose up --build -d
```

Open <http://localhost:3000> for the API and <http://localhost:8080> for
phpMyAdmin. Redis is available at `redis://127.0.0.1:6379` from Windows and
`redis://redis:6379` from other Compose containers. Check its health with
`docker compose exec redis redis-cli ping`. Log in to phpMyAdmin with
`DOCKER_MYSQL_USER` and `DOCKER_MYSQL_PASSWORD` from `.env`. To stop the
services without deleting the database, Redis data, or uploaded files, run
`docker compose down`. The named volumes persist until explicitly removed; do
not use this development setup for production.

## GitHub Actions deployment

The workflow in `.github/workflows/ci-cd.yml` runs `npm ci`, generates the
Prisma Client, and runs the test suite for pull requests and pushes to `main`.
After CI succeeds on a push to `main`, it deploys over SSH to the cPanel
application at `/home/magwkdjx/repositories/NYX_Tournament_Backend`. A manual
workflow run deploys only when run against `main`.

The deployment reuses these repository Actions secrets:

- `NAMECHEAP_HOST`
- `NAMECHEAP_USER`
- `NAMECHEAP_PORT`
- `NAMECHEAP_SSH_KEY`
- `NAMECHEAP_KNOWN_HOSTS`

`NAMECHEAP_KNOWN_HOSTS` must contain the verified ED25519 SSH host key in
`known_hosts` format for the exact host and port. For a non-default port, the
host field must be `[host]:port`. Verify the key fingerprint with Namecheap
before saving it as a secret; do not disable strict host-key checking.

The host must have the application repository checked out with an `origin`
remote that can fetch `main`. Its production `.env` must already be configured
in the application root, including `DATABASE_URL`; deployment loads the value
from that file for its preflight check without printing it. Configure the cPanel
application with `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from
the Upstash database details. The application uses Upstash REST over HTTPS in
production; do not configure the TCP `REDIS_URL` there. Keep the REST token
private. Configure the cPanel application to use Node.js 24; deployment activates
`/home/magwkdjx/nodevenv/repositories/NYX_Tournament_Backend/24/bin/activate`.
Redis is an optional cache: REST requests and native Redis commands have a
3-second timeout, and the server waits no more than 3 seconds for its initial
Redis check before starting without the cache. Tournament listing falls back to
MySQL when cache reads or writes fail.
The workflow runs `npm install --include=dev --no-audit --no-fund`, verifies
the cPanel `node_modules` symlink remains intact, then runs `prisma generate`
and `prisma migrate deploy` before restarting Passenger via `tmp/restart.txt`.
Production migrations must be committed to the repository;
`prisma migrate dev` is never run by CI/CD.

## Age groups

For local development, seed the shared tournament age groups U10 through U20
with:

```powershell
npm run seed:age-groups
```

This creates the groups in the format `U10` through `U20`, with maximum ages
10 through 20. The seeder is repeatable and refuses `NODE_ENV=production`.

## Full tournament test data

For local development only, first apply the committed migrations with
`npx prisma migrate deploy`, then run `npm run seed:full-tournament`. This
creates 35 synthetic player accounts (`nyx.seed.player.NN@example.test`), a
published Men's Singles tournament, paid and confirmed registrations, test
payment proof, and a published 64-position single-elimination draw. The draw
has 29 first-round byes; match results are left unplayed. The seed can be rerun
without creating duplicate players, registrations, payments, or draws.

Set these values in a local, untracked `.env` before running the seeder:

```env
NODE_ENV=development
SEED_TEST_DATA=true
ADMIN_EMAIL=existing-admin@example.com
TEST_USERS_PASSWORD=a-local-test-password-at-least-12-characters
```

The seeder refuses to run when `NODE_ENV=production` and requires the explicit
`SEED_TEST_DATA=true` opt-in. Keep this pointed at a development database, and
never commit the test password or seed these accounts on a public production
server. All generated players share `TEST_USERS_PASSWORD`.

## Frontend CORS

The API allows frontend requests from `http://localhost:5173`,
`http://127.0.0.1:5173`, `https://nyxtournament.com`, and
`https://www.nyxtournament.com` by default. Add any additional frontend origins
with `CORS_ORIGINS` in `.env` as a comma-separated list; configured values are
added to the built-in origins:

```env
CORS_ORIGINS=https://frontend.example.com
```

Include only trusted frontend origins. Requests without an `Origin` header,
such as Bruno or server-to-server requests, are also accepted. Cookie
credentials are not enabled; bearer-token authorization is supported. CORS
preflight allows `Content-Type`, `Authorization`, and `Idempotency-Key` request
headers.

## Prometheus API metrics

The API exposes Prometheus metrics at `GET /metrics`. The endpoint requires
`Authorization: Bearer <METRICS_TOKEN>` and returns `401` if the token is
missing or invalid. Generate a unique token locally and set `METRICS_TOKEN` in
the API environment (for local development, add it to the untracked `.env`);
configure the same value in the Prometheus scrape configuration. Never commit
the token. Generate one with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Send it to Prometheus over HTTPS using a protected secret file; do not put the
token in a checked-in scrape configuration.

Metrics include `nyx_http_requests_total`,
`nyx_http_request_duration_seconds`, and process metrics prefixed with `nyx_`.
HTTP metrics use method, Express route template, and status-code labels.
Successful static-file responses and `/metrics` scrapes are not counted.
Unmatched requests use the shared `unmatched` route label rather than their raw
URL.

Example PromQL queries:

```promql
topk(10, sum by (method, route) (increase(nyx_http_requests_total[24h])))
```

```promql
histogram_quantile(
  0.95,
  sum by (le, method, route) (
    rate(nyx_http_request_duration_seconds_bucket[5m])
  )
)
```

```promql
sum by (route) (
  increase(nyx_http_requests_total{status_code=~"5.."}[1h])
)
```

Authentication routes are available under both `/api/auth` and `/auth` for
compatibility with existing frontend clients. Other API modules remain under
`/api`.

## Admin player counts

`GET /api/admin/users?page=1&pageSize=20` includes paginated player rows,
pagination metadata, and global `statusCounts` for `total`, `pending`, `active`,
and `rejected`. Pending counts include players with no identity-document record
or a verification status other than approved or rejected.

## Verified player profiles

`GET /api/players/verified?page=1&pageSize=12` returns paginated profile
summaries for approved players only. Results are cached for five minutes; profile
and verification changes invalidate the verified-player cache.

## Account updates and logout

New registrations must include `birthday` as a date-only `YYYY-MM-DD` value.
The date cannot be in the future. Existing accounts without a birthday can
continue using the API and add it through the profile update endpoint.

Authenticated users can update their profile with `PATCH /api/users/me`.
Load the signed-in account profile with `GET /api/users/me`; it returns the
current user's profile, selected categories, and identity-document upload
status. Both endpoints require the user's bearer token.
Supported fields are `name`, `gender`, `birthday`, `phno`, `categoryIds`, `email`,
`password`, `profileImage`, `frontIdImg`, and `backIdImg`. Send JSON for
text-only changes; use `multipart/form-data` when uploading images. In Bruno,
set `categoryIds` to the JSON text `[1,2]` and provide image fields as files.
Do not manually set the multipart `Content-Type` header. The profile image is
limited to 5 MB; each identity document is limited to 10 MB.

Example JSON update:

```http
PATCH /api/users/me
Authorization: Bearer <access-token>
Content-Type: application/json
```

```json
{
  "name": "New Name",
  "gender": "female",
  "birthday": "1995-08-12",
  "phno": "+959123456789"
}
```

To upload all profile fields together in Bruno, choose **Body → Multipart
Form**, add the text fields `name`, `gender`, `phno`, `password`,
`currentPassword`, and `categoryIds` as needed, then attach files using
`profileImage`, `frontIdImg`, and `backIdImg`. Get category IDs from
`GET /api/auth/categories`. Changing a password or requesting an email change
requires `currentPassword`. Changing the password invalidates existing access
tokens, so sign in again afterward.

Email changes take effect only after the new address is verified:

```json
{
  "email": "new-address@example.com",
  "currentPassword": "current-password"
}
```

After the API sends a code to the new address, submit it to
`POST /api/users/me/email/verify` as `{"otp":"123456"}`.
The code expires after 10 minutes and allows up to five attempts.

Forgot-password requests use `POST /api/auth/forgot-password` with
`{"email":"player@example.com"}`. If the account exists and is verified, a
six-digit code is emailed and expires after five minutes. Verify it using
`POST /api/auth/verify-reset-otp` with the email and OTP to receive a
short-lived, single-use `resetToken`. Submit that token with `newPassword` to
`POST /api/auth/reset-password`. The password is hashed and existing access
tokens are invalidated; the user must sign in again. Responses to reset
requests do not reveal whether an email address is registered.

Logout with `POST /api/auth/logout` and the current bearer token. The API
revokes that access token immediately; the client should also remove its
stored bearer token.

## In-app notifications

Authenticated player and administrator accounts can list and manage their own
notifications at
`/api/notifications`. The API supports unread counts, marking one or all as
read, and deleting a notification; users can access only their own records.
Notifications are produced by backend registration, invitation, payment,
match, and tournament events, rather than client-created requests. See the
[notification API documentation](./src/modules/notifications/README.md).

## Idempotent registration and payment requests

The following mutation requests require an `Idempotency-Key` header:

- `POST /api/registrations`
- `POST /api/registrations/partner-invitations/:id/accept`
- `POST /api/registrations/:registrationId/payments`
- `PATCH /api/admin/payments/:id/verify`
- `PATCH /api/admin/payments/:id/reject`

In Bruno, add a unique key for each new user action, for example:

```http
Idempotency-Key: {{registration_attempt_key}}
```

Use the same key when retrying an unchanged request after a timeout. The
server returns the original successful result instead of repeating the
operation. Generate a new key for a new action or changed request. A key is
scoped to the authenticated user, retained for 24 hours, and cannot be reused
for a different method, path, body, or payment-proof image. Reusing it with
different request content returns `409 Conflict`. Payment confirmation is
currently the administrator's `verify` action; this API does not expose a
payment-provider webhook endpoint.

## Public match results and manual schedules

The public `GET /api/tournament-categories/:categoryId/draw` endpoint returns
the published category draw, including match status, recorded game results,
and any manually assigned `scheduledAt` date/time and `location`. The frontend
uses this response on `/matches` to show match results and schedules; the
public bracket uses the same draw data.

Admins manually schedule or reschedule eligible matches using
`POST` or `PUT /api/admin/draws/:drawId/matches/:matchId/schedule`. Schedule
history is available at
`GET /api/admin/draws/:drawId/matches/:matchId/schedule-history`. Scheduling
rules, request examples, and known conflict-checking limitations are documented
in the [tournament draws guide](./src/modules/draws/README.md).
