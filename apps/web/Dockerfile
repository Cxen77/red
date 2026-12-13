# syntax=docker/dockerfile:1.7
FROM oven/bun:1.4.2 AS builder
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/cli/package.json apps/cli/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
COPY packages/tsconfig/package.json packages/tsconfig/
RUN bun install --frozen-lockfile --filter "@hotfix/web" --filter "@hotfix/shared"
COPY packages/shared ./packages/shared
COPY packages/tsconfig ./packages/tsconfig
COPY apps/web ./apps/web
# /api/* is proxied to the API. Rewrites are resolved at build time for standalone output.
ARG API_INTERNAL_URL=http://api:4000
# "true" only when building the shared hosted instance: hosted copy, legal pages and pricing.
ARG NEXT_PUBLIC_HOSTED=false
# Hosted builds only: the support address the terms, privacy and refund pages give.
ARG NEXT_PUBLIC_CONTACT_EMAIL=
# Hosted builds only: product analytics. Ignored unless NEXT_PUBLIC_HOSTED=true; leave empty
# when self-hosting and nothing is sent anywhere.
ARG NEXT_PUBLIC_POSTHOG_KEY=
ARG NEXT_PUBLIC_POSTHOG_HOST=
ENV API_INTERNAL_URL=$API_INTERNAL_URL NEXT_PUBLIC_HOSTED=$NEXT_PUBLIC_HOSTED NEXT_PUBLIC_CONTACT_EMAIL=$NEXT_PUBLIC_CONTACT_EMAIL NEXT_PUBLIC_POSTHOG_KEY=$NEXT_PUBLIC_POSTHOG_KEY NEXT_PUBLIC_POSTHOG_HOST=$NEXT_PUBLIC_POSTHOG_HOST NEXT_TELEMETRY_DISABLED=1
# public/ may be empty, and git does not keep empty folders.
RUN mkdir -p apps/web/public && cd apps/web && bun run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=builder --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
