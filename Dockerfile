# syntax=docker/dockerfile:1

# ---- deps: install node_modules from the lockfile ----
FROM node:24-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
# npm silently skips optional packages it fails to download, including the
# native compiler `next build` needs. Check it loads, so a bad install isn't cached.
RUN for i in 1 2 3; do \
      npm ci && node -e "require('@next/swc-linux-' + process.arch + '-musl')" && exit 0; \
      sleep 5; \
    done; exit 1

# ---- build: compile the standalone Next.js server ----
FROM node:24-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---- run: minimal image with only what the server needs ----
FROM node:24-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

COPY --from=build --chown=nextjs:nodejs /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
