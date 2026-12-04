FROM node:24-bookworm-slim

ENV NODE_ENV=development
WORKDIR /app

RUN chown node:node /app
COPY --chown=node:node package.json package-lock.json ./
USER node
RUN npm ci

USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
USER node

COPY --chown=node:node prisma ./prisma
COPY --chown=node:node prisma.config.ts ./
RUN DATABASE_URL="mysql://nyx_app:local-only-password@db:3306/nyx_tournament" npx prisma generate

COPY --chown=node:node src ./src
RUN mkdir -p /app/uploads

EXPOSE 3000

CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]
