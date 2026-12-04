# Local Docker setup

This Compose stack runs the NYX API and MariaDB 11.4 for local development. It
is not a production deployment configuration. MariaDB is used because the
project's Prisma adapter and committed migrations include MariaDB-compatible
DDL. Its explicit Compose project name keeps it separate from other Compose
projects on the same machine.

## Requirements

- Docker Desktop with the Linux container engine running
- Docker Compose v2

## Configure and start

From the backend repository root, add the Docker-only values from
`docker/.env.example` to the existing root `.env`. Do this once, and do not
replace existing API settings or its `DATABASE_URL`:

```powershell
Get-Content docker\.env.example | Add-Content .env
```

Replace the example Docker passwords with local-only values. Keep
`DOCKER_DATABASE_URL` pointed at the Compose service hostname `db`; `localhost`
from inside the API container means the API container itself, not MariaDB. If
you change `DOCKER_MYSQL_PASSWORD`, update the password in `DOCKER_DATABASE_URL`
too; use a URL-safe password (letters, numbers, and hyphens). Compose overrides
the API's existing `DATABASE_URL` with `DOCKER_DATABASE_URL` inside the
container, leaving the root `.env` value unchanged for local development.

Build and start the API, database, and phpMyAdmin:

```powershell
docker compose --env-file .env -f docker\docker-compose.yml up --build -d
```

The API waits for MariaDB to become healthy, applies committed Prisma migrations,
then starts on <http://localhost:3000>. The database is exposed on host port
`3307` by default so it does not conflict with a local database server. Change
`DOCKER_MYSQL_FORWARD_PORT`, `DOCKER_API_FORWARD_PORT`, or
`DOCKER_PHPMYADMIN_FORWARD_PORT` in the root `.env` if those host ports are
already in use. phpMyAdmin is available at <http://localhost:8080> and is bound
to the local machine only. Log in using `DOCKER_MYSQL_USER` (currently
`nyx_app`) and `DOCKER_MYSQL_PASSWORD` from the root `.env` to manage the
`nyx_tournament` database. Use the app credentials, not `root`;
`DOCKER_MYSQL_ROOT_PASSWORD` is a separate credential and is not needed for
normal database monitoring.

To create the initial administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD`
in the root `.env` (the password must be 12-72 bytes), then run:

```powershell
docker compose --env-file .env -f docker\docker-compose.yml exec api npm run seed:admin
```

The admin seeder is safe to rerun for an existing administrator; it does not
change that account's password.

Check service health and follow logs:

```powershell
docker compose --env-file .env -f docker\docker-compose.yml ps
docker compose --env-file .env -f docker\docker-compose.yml logs -f api
```

Stop the services without deleting data:

```powershell
docker compose --env-file .env -f docker\docker-compose.yml down
```

MariaDB data and uploaded files are stored in named Docker volumes and survive
container replacement and `down`. To intentionally remove the local database
and uploads too, use `down --volumes`; this permanently deletes that data.

## Connect a local frontend

Configure the frontend's `.env.local` with:

```env
VITE_API_BASE_URL=http://localhost:3000/api
```

The backend allows the local Vite origins `http://localhost:5173` and
`http://127.0.0.1:5173` by default.
