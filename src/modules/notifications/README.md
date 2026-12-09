# In-app notifications

All notification endpoints require `Authorization: Bearer <access-token>`.
Both **player/user** and **administrator** accounts can access their own
notifications. Administrators must never receive or manage a player's
records; notification rows are always scoped to the authenticated user's ID.
Notifications are created only by trusted backend business workflows; there is
no public create endpoint.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/notifications?page=1&pageSize=20` | List notifications |
| `GET` | `/api/notifications?unreadOnly=true` | List unread notifications |
| `GET` | `/api/notifications/unread-count` | Get unread count |
| `PATCH` | `/api/notifications/:id/read` | Mark one notification as read |
| `PATCH` | `/api/notifications/read-all` | Mark all as read |
| `DELETE` | `/api/notifications/:id` | Delete one notification |

List responses contain `data` and `pagination`. Notification data includes
`id`, `title`, `message`, `type`, optional related-entity fields, `isRead`,
`readAt`, and `createdAt`. A notification not owned by the authenticated user
returns `404`.

Notifications are persisted in-app only; they do not send email, SMS, or push
messages. The bell refreshes its unread count periodically, and opening it
loads recent notifications.

Business events currently create notifications as follows:

- A new registration notifies the tournament's creator/admin.
- A new doubles partner invitation notifies the invited player.
- Payment approval/rejection notifies registration participants. Approval
  confirms the registration; a rejected payment leaves it pending.
- Admin rejection/cancellation of a pending registration notifies its players.
- Match scheduling/rescheduling and match results notify the match participants.
- Tournament publication/updates notify players with pending or confirmed
  registrations.

Each notification is created in the same database transaction as its business
event, so a failed transaction does not leave a notification for an action that
did not complete.
