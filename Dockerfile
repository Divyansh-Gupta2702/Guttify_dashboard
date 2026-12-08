# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
ENV DATABASE_URL="file:/app/data/crm.db"
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate \
  && npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/init.sql \
  && ./node_modules/.bin/esbuild prisma/seed.ts --bundle --platform=node --format=cjs --external:@prisma/client --outfile=prisma/seed.cjs \
  && npm run build

FROM base AS runner
RUN apk add --no-cache openssl

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATABASE_URL="file:/app/data/crm.db"
ENV AUTO_DB_PUSH=true
ENV AUTO_DB_SEED=true

RUN mkdir -p /app/data && chown -R node:node /app

COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/server.mjs ./server.mjs
COPY --from=builder --chown=node:node /app/prisma/init.sql ./prisma/init.sql
COPY --from=builder --chown=node:node /app/prisma/seed.cjs ./prisma/seed.cjs
COPY --from=builder --chown=node:node /app/prisma/docker-init.mjs ./prisma/docker-init.mjs
COPY --chown=node:node docker-entrypoint.sh ./docker-entrypoint.sh

RUN sed -i 's/\r$//' /app/docker-entrypoint.sh && chmod +x /app/docker-entrypoint.sh

USER node

VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.mjs", "--prod"]
