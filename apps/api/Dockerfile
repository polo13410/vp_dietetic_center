# ─── Base ─────────────────────────────────────────────────────────────────────
FROM node:26-alpine AS base
# Node 25+ no longer bundles corepack
RUN npm install -g pnpm@12.30.1
WORKDIR /app

# ─── Dependencies ─────────────────────────────────────────────────────────────
FROM base AS deps
COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/types/package.json ./packages/types/
COPY packages/config/package.json ./packages/config/
RUN pnpm install --frozen-lockfile --ignore-scripts

# ─── Development ──────────────────────────────────────────────────────────────
FROM base AS development
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY . .
WORKDIR /app/apps/api
RUN pnpm prisma generate
EXPOSE 3000
CMD ["pnpm", "run", "dev"]

# ─── Builder ──────────────────────────────────────────────────────────────────
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY . .
WORKDIR /app/apps/api
RUN pnpm prisma generate
RUN pnpm build

# ─── Production ───────────────────────────────────────────────────────────────
FROM node:26-alpine AS production
# Node 25+ no longer bundles corepack
RUN npm install -g pnpm@12.30.1
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
# The practice's time zone: "today", day boundaries and dates in emails follow Paris time
ENV TZ=Europe/Paris

# Réutiliser l'installation workspace déjà résolue par le builder
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
# Prisma 7 reads the database URL from it: the migrate job runs `npx prisma migrate deploy`
COPY --from=builder /app/apps/api/prisma.config.ts ./apps/api/prisma.config.ts
WORKDIR /app/apps/api

# Utilisateur non-root
RUN addgroup -g 1001 -S nodejs && adduser -S nestjs -u 1001
USER nestjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/v1/health || exit 1

CMD ["node", "dist/main"]
