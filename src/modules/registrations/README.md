# Tournament registrations

Player registration and invitation endpoints require a bearer access token
and the authenticated account must have the `user`/player role. Administrators
are blocked from these player-only actions with `403 Forbidden`. Admin
registration management endpoints require an administrator bearer token.

## Singles

Category eligibility is determined by the category code: `MS` is one male
player, `WS` one female player, `MD` two male players, `WD` two female players,
and `XD` one male and one female player. Both accounts must be email-verified.
New account registration accepts `male` or `female`; legacy gender values other
than those are not eligible for these categories.

`POST /api/registrations` creates a pending singles registration for the
authenticated user:

```json
{
  "tournamentCategoryId": 5
}
```

Doubles and mixed-doubles registrations must use partner invitations instead
of being submitted directly.

## Admin registration history

Administrators can list registrations with pagination and an optional status
filter using `GET /api/admin/registrations?page=1&pageSize=20&status=all`.
Supported statuses are `all`, `pending`, `confirmed`, `rejected`, `cancelled`,
and `waitlisted`. The response includes registration status, participants,
tournament/category details, and pagination metadata.

Admins can reject or cancel a pending registration with
`PATCH /api/admin/registrations/:id/status`:

```json
{
  "status": "rejected",
  "reason": "Incomplete payment"
}
```

`status` must be `rejected` or `cancelled`; `reason` is optional (up to 500
characters). Only pending registrations without a submitted or paid payment
can be changed. All registered players receive an in-app notification.

## Partner invitations

- `POST /api/registrations/partner-invitations` sends an invitation by email.
- `GET /api/registrations/partner-invitations/received?page=1&pageSize=20&status=all`
  lists received invitation history for the authenticated player.
- `GET /api/registrations/partner-invitations/sent?page=1&pageSize=20&status=all`
  lists sent invitation history for the authenticated player.
  Both history endpoints support `status=all|pending|accepted|declined|expired|cancelled`;
  `all` is the default.
- `GET /api/admin/tournament-categories/:categoryId/partner-invitations?page=1&pageSize=20&status=all`
  lists invitation history for one category (admin only), with the same status
  filter and pagination. Expired pending invitations are marked expired when
  histories are requested.
- `POST /api/registrations/partner-invitations/:id/accept` accepts an
  invitation and creates a pending registration containing both players.
- `POST /api/registrations/partner-invitations/:id/decline` declines an
  invitation (invited player only).
- `POST /api/registrations/partner-invitations/:id/cancel` cancels an
  invitation (inviter only).

Invitation request:

```json
{
  "tournamentCategoryId": 5,
  "partnerEmail": "partner@example.com"
}
```

Both accounts must exist and have verified email addresses. Invitations expire
after 48 hours. The tournament must be published, the category open, and
neither player may already be registered or have another pending partner
invitation in the category.

Invitations use the existing `tournament_partner_invitations` table. Category
row locking serializes registration attempts. A player may have at most one
pending or confirmed registration per category; rejected and cancelled
registrations do not block re-entry. A composite foreign key ensures each
registration member's category matches its registration.

For local Bruno testing, configure `ADMIN_EMAIL` for an existing admin account
and run `npm run seed:registration-tournament`. This creates or reuses the
published `NYX Registration Test Open 2027` tournament with open singles,
doubles, and mixed-doubles categories, and prints their IDs.

Apply the database migration with `npx prisma migrate deploy`.

To audit existing duplicate active memberships, run:

```sql
SELECT registration.tournamentCategoryId, member.user_id, COUNT(*) AS registrations
FROM tournament_registration_members AS member
JOIN tournament_registrations AS registration
  ON registration.id = member.registration_id
JOIN tournament_registration_statuses AS status
  ON status.id = registration.statusId
WHERE status.name IN ('pending', 'confirmed')
GROUP BY registration.tournamentCategoryId, member.user_id
HAVING COUNT(*) > 1;
```

Existing registration history is preserved. New registration and invitation
acceptance requests check pending/confirmed registrations while holding a lock
on the category row, so concurrent requests cannot claim the same category
place.

## Manual payment verification

Apply the payment migration with `npx prisma migrate deploy`. A registration
creator submits a transfer screenshot to `POST
/api/registrations/:registrationId/payments` as `multipart/form-data`. Include
the selected `paymentMethodId` as a text field, the image in the `proof` file
field, and optionally provide a `transactionReference` text field. First fetch
available destinations from `GET /api/payment-methods`; the player must select
an active method. JPEG, PNG, and WebP files up to 10 MB are accepted. The API
snapshots the category entry fee in MMK and the selected destination details;
uploaded proofs are stored outside the public uploads directory.

Only an administrator can review submitted payments:

- `GET /api/admin/payments/pending?page=1&pageSize=20` lists payments awaiting
  review.
- `GET /api/admin/payments?page=1&pageSize=20&status=all` lists payment
  history. Supported statuses are `all`, `submitted`, `paid`, and `rejected`.
- `GET /api/admin/payments/:id/proof` serves the private screenshot to
  administrators.
- `GET /api/payments/:id/proof` serves the screenshot to the player who created
  the payment's registration.
- `PATCH /api/admin/payments/:id/verify` marks the payment `paid` and its
  registration `confirmed`.
- `PATCH /api/admin/payments/:id/reject` rejects a payment and requires a JSON
  body such as `{"rejectionReason":"The transfer amount does not match."}`.

Players can view their payment history with
`GET /api/payments/my?page=1&pageSize=20`.

Rejected payments remain in the history and the registration stays pending, so
its creator can submit another screenshot. Only one payment can be awaiting
verification or paid for a registration at a time. Review and registration
status changes are committed transactionally. A screenshot is evidence only;
administrators must verify the transfer against bank or wallet records.

## Payment methods

Authenticated players can list active transfer destinations with
`GET /api/payment-methods`. Admins can manage payment accounts using
`/api/admin/payment-methods`:

- `POST /api/admin/payment-methods` creates a method with `paymentMethodName`,
  `accountName`, and `accountNumber`. Optionally attach a QR image using the
  `qrImage` multipart file field.
- `GET /api/admin/payment-methods` lists all methods, including inactive ones.
- `GET /api/admin/payment-methods/:id` retrieves one method.
- `PATCH /api/admin/payment-methods/:id` updates supplied account details and
  can replace its QR image using the `qrImage` multipart file field.
- `PATCH /api/admin/payment-methods/:id/status` activates or deactivates an
  account with `{"isActive":false}`.

  To upload a QR image from the device, send `multipart/form-data` to the create
  or update endpoint. Include `paymentMethodName`, `accountName`, and
  `accountNumber` as text fields when creating; updates need only the fields
  being changed. Attach the image as `qrImage` (JPEG, PNG, or WebP, up to 5 MB).
  The response includes `qrImageUrl`, which players receive from
  `GET /api/payment-methods` and can display next to the transfer details. The
  image URL is publicly served under `/uploads/payment-method-qrs/`. Existing
  JSON requests without an image remain supported. Replacing an image removes
  the previous stored file after the method update succeeds.

Payment methods are never deleted. Payments retain a snapshot of the method
name and recipient account details used at submission time, even if the
administrator later edits or deactivates that method.
