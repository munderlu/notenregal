# Build native Node-Abhängigkeiten für SQLite/Bcrypt.
FROM node:22-bookworm-slim AS dependencies
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
ENV PYTHON=/usr/bin/python3 \
    npm_config_python=/usr/bin/python3
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
RUN npm ci --omit=dev

# Laufzeit-Image mit den Werkzeugen für die PDF-Seitenbilder.
FROM node:22-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ghostscript poppler-utils \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./package.json
COPY backend ./backend
ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/data/notenregal.db \
    CACHE_PATH=/data/cache
RUN mkdir -p /data/cache && chown -R node:node /data
USER node
EXPOSE 3000
CMD ["node", "backend/src/index.js"]
