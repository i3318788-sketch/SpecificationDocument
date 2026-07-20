# syntax=docker/dockerfile:1
#
# Frontend: static Vite build served by nginx. Multi-stage genuinely pays
# off here — the build stage's node_modules and source are ~10x the size of
# the final static dist/ output, and none of it needs to ship.

# ---- Base stage: deps + source, no build yet ----
# Split out from the build stage below so docker-compose.override.yml's dev
# service can target this stage directly (`target: base`) and run the Vite
# dev server against a bind-mounted source tree — without paying for a full
# `npm run build` it's never going to use.
FROM node:20-bookworm-slim AS base
WORKDIR /app

COPY package*.json ./
# --ignore-scripts: the root package.json's postinstall runs
# `cd server && npm install` — needed for local bare-metal dev (frontend +
# backend live side by side), but irrelevant and wasteful inside this image,
# which only ever builds and serves the frontend.
RUN npm ci --ignore-scripts

COPY . .

# ---- Build stage ----
FROM base AS build

# Vite inlines import.meta.env.VITE_* into the built JS at build time, not
# runtime — an env var set on the running container would have zero effect.
# Empty string (the default) means "same origin, relative /health and
# /convert" — nginx.conf reverse-proxies those two paths to the backend
# service over the Docker network, so the browser never needs to know the
# backend's address at all. Only override this if the frontend is deployed
# somewhere that does NOT front the backend behind this same nginx (e.g.
# frontend and backend on separate hosts).
ARG VITE_CONVERT_API_URL=""
ENV VITE_CONVERT_API_URL=$VITE_CONVERT_API_URL

RUN npm run build

# ---- Runtime stage ----
FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
