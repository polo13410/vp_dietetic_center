# ─── Base ─────────────────────────────────────────────────────────────────────
FROM node:26-alpine AS base
# Node 25+ no longer bundles corepack
RUN npm install -g pnpm@12.30.1
WORKDIR /app

# ─── Dependencies ─────────────────────────────────────────────────────────────
FROM base AS deps
COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml ./
COPY apps/frontend/package.json ./apps/frontend/
COPY packages/types/package.json ./packages/types/
COPY packages/config/package.json ./packages/config/
RUN pnpm install --frozen-lockfile --ignore-scripts

# ─── Development ──────────────────────────────────────────────────────────────
FROM base AS development
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/frontend/node_modules ./apps/frontend/node_modules
COPY . .
WORKDIR /app/apps/frontend
EXPOSE 5173
CMD ["pnpm", "run", "dev", "--host"]

# ─── Builder ──────────────────────────────────────────────────────────────────
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/frontend/node_modules ./apps/frontend/node_modules
COPY . .

ARG VITE_GOOGLE_CLIENT_ID
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID

WORKDIR /app/apps/frontend
RUN pnpm build

# ─── Production (Nginx) ───────────────────────────────────────────────────────
FROM nginx:1.30-alpine AS production

# Copier le build
COPY --from=builder /app/apps/frontend/dist /usr/share/nginx/html

# Nginx config, filled in at startup: API_URL (address of the API service, set by Terraform)
# and the DNS resolvers of the container (NGINX_LOCAL_RESOLVERS)
COPY apps/frontend/nginx.conf /etc/nginx/templates/default.conf.template
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:80/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
