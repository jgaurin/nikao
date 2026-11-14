# syntax=docker/dockerfile:1

# ── 1. Construction de l'interface ───────────────────────────────────────────
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY shared ./shared
COPY scripts ./scripts
COPY web ./web
RUN npm run build

# ── 2. Image finale : le serveur, ses dépendances et l'interface construite ───
FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY shared ./shared
COPY server/src ./server/src
COPY server/drizzle ./server/drizzle
COPY --from=build /app/web/dist ./web/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
# Node exécute directement le TypeScript du serveur : pas d'étape de compilation.
CMD ["node", "server/src/main.ts"]
