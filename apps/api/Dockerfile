# syntax=docker/dockerfile:1.7
# Hotfix API + worker. Bun runs TypeScript directly, so there is no build step.
FROM oven/bun:1.4.2 AS base
WORKDIR /app
ENV NODE_ENV=production

FROM base AS deps
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/cli/package.json apps/cli/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
COPY packages/tsconfig/package.json packages/tsconfig/
RUN bun install --production --frozen-lockfile --filter "@hotfix/api" --filter "@hotfix/db" --filter "@hotfix/shared"

FROM base AS runner
# Docker CLI for SANDBOX_RUNNER=docker. It does nothing unless the host's Docker socket is
# mounted in (docker-compose.sandbox.yml).
COPY --from=docker:27.5.1-cli /usr/local/bin/docker /usr/local/bin/docker
# Manifests + installed node_modules (root and per-workspace symlinks), then sources on top.
COPY --chown=bun:bun --from=deps /app ./
COPY --chown=bun:bun packages ./packages
COPY --chown=bun:bun apps/api ./apps/api
COPY --chown=bun:bun apps/api/docker-entrypoint.sh /usr/local/bin/hotfix-entrypoint
USER bun
RUN chmod +x /usr/local/bin/hotfix-entrypoint && cd packages/db && bun --bun x prisma generate
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD bun -e "fetch('http://localhost:'+(process.env.API_PORT||process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["hotfix-entrypoint"]
CMD ["api"]
