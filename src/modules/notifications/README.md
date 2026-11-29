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

The initial business-event integration creates in-app notifications for the
registration participants when an administrator approves or rejects their
payment. Notification creation shares the payment-review transaction, so the
payment decision and its notifications succeed or fail together.
