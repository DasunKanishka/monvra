FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/config/package.json ./packages/config/package.json
COPY packages/domain/package.json ./packages/domain/package.json
COPY packages/infra-db/package.json ./packages/infra-db/package.json
COPY packages/infra-files/package.json ./packages/infra-files/package.json
RUN --mount=type=cache,id=monvra-pnpm,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store
COPY . .
# The image has no Git checkout, so the web build is told which commit it is.
# A modified copy must also say where its own source is published.
ARG MONVRA_SOURCE_COMMIT
ARG MONVRA_SOURCE_URL
RUN --mount=type=cache,id=monvra-pnpm,target=/pnpm-store \
    pnpm -r --if-present build \
 && mkdir -p /licenses \
 && cp apps/web/node_modules/@fontsource/inter/LICENSE /licenses/inter-LICENSE \
 && cp apps/web/node_modules/@fontsource/playfair-display/LICENSE /licenses/playfair-display-LICENSE \
 && cp apps/web/node_modules/@fontsource/source-code-pro/LICENSE /licenses/source-code-pro-LICENSE \
 && cp apps/api/assets/licenses/PostgreSQL-COPYRIGHT.txt /licenses/postgresql-COPYRIGHT \
 && test -s apps/web/dist/third-party-notices.txt \
 && CI=true pnpm install --prod --offline --frozen-lockfile --store-dir /pnpm-store \
 && test -e apps/api/node_modules/pg/package.json

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    MONVRA_WEB_DIR=/app/apps/web/dist \
    MONVRA_BACKUP_DIR=/var/lib/monvra/backups
RUN apk add --no-cache libpq krb5-libs libldap libedit zstd-libs lz4-libs \
 && mkdir -p /var/lib/monvra/backups \
 && chown node:node /var/lib/monvra/backups
COPY --from=postgres:16-alpine /usr/local/bin/pg_dump /usr/local/bin/pg_restore /usr/local/bin/psql /usr/local/bin/
COPY --from=postgres:16-alpine /usr/local/lib/libpq.so* /usr/local/lib/
RUN pg_dump --version && pg_restore --version && psql --version
COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/LICENSE /app/NOTICE ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/assets ./apps/api/assets
COPY --from=build /app/packages/domain/package.json ./packages/domain/package.json
COPY --from=build /app/packages/domain/dist ./packages/domain/dist
COPY --from=build /app/packages/infra-db/package.json ./packages/infra-db/package.json
COPY --from=build /app/packages/infra-db/node_modules ./packages/infra-db/node_modules
COPY --from=build /app/packages/infra-db/dist ./packages/infra-db/dist
COPY --from=build /app/packages/infra-files/package.json ./packages/infra-files/package.json
COPY --from=build /app/packages/infra-files/dist ./packages/infra-files/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /licenses ./licenses
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "apps/api/dist/node.js"]
