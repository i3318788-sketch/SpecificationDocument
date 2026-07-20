# syntax=docker/dockerfile:1
#
# Split into a shared `base` (system deps + LibreOffice — the expensive,
# rarely-changing part) and two branches off it: `deps-dev` (full npm
# install, including nodemon, targeted only by docker-compose.override.yml
# for local hot-reload) and `prod` (--omit=dev, non-root, the default/last
# stage — what a plain `docker build .` or compose build with no --target
# produces). This isn't about image size (LibreOffice dominates either way)
# — it's so the dev container has nodemon available without polluting the
# production image with dev-only tooling.
FROM node:20-bookworm-slim AS base

# libreoffice-writer + libreoffice-impress cover exactly what this server
# converts (.doc -> .docx, .ppt -> .pptx). The full `libreoffice` metapackage
# also pulls in Calc, Draw, Base, Math and a much larger dependency tree that
# never gets used here.
#
# fonts-liberation: metric-compatible substitutes for Arial/Times New Roman/
# Courier New, so converted documents keep their original line breaks and
# page layout instead of silently reflowing with a fallback font.
# fonts-dejavu-core: broader glyph coverage for documents with non-Latin text.
RUN apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-writer \
      libreoffice-impress \
      fonts-liberation \
      fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

# Fail the build here, loudly, rather than have the first real conversion
# request 500 with "binary not found" — this is exactly what
# resolveSofficePath()'s bare "soffice" fallback in index.js relies on.
RUN command -v soffice

WORKDIR /app

# Copy the manifest first so `npm ci` is cached across rebuilds that only
# touch index.js, not dependencies.
COPY package*.json ./

# ---- Dev stage: full deps (incl. nodemon), targeted by the compose override ----
FROM base AS deps-dev
RUN npm ci
COPY . .
# Runs as root — fine for a local dev container bind-mounting host source,
# and it sidesteps UID-mismatch permission friction with the bind mount.
# Never used for the image that actually ships.
CMD ["npx", "nodemon", "--legacy-watch", "index.js"]

# ---- Production stage (default target) ----
FROM base AS prod
RUN npm ci --omit=dev
COPY . .

# LibreOffice writes a per-user profile directory (~/.config/libreoffice) on
# first launch. Running as root has no issue with that, but a non-root user
# needs a real, writable HOME or headless conversion fails on the very first
# request with a permissions error — hence creating one explicitly rather
# than relying on whatever HOME the base image happens to default to.
RUN useradd --create-home --home-dir /home/specbot --shell /usr/sbin/nologin specbot \
    && chown -R specbot:specbot /app
USER specbot
ENV HOME=/home/specbot

ENV PORT=3001
EXPOSE 3001

CMD ["node", "index.js"]
