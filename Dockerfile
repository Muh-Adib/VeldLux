# Multi-stage build for VeldLux Studio 2.0 (static Vite SPA + Magic Splash assets)
FROM oven/bun:1 AS builder
WORKDIR /app

# Copy workspace manifests first for dependency layer caching
COPY package.json bun.lock ./
COPY packages/core/package.json packages/core/package.json
COPY packages/mcp-server/package.json packages/mcp-server/package.json
COPY apps/web/package.json apps/web/package.json

RUN bun install --frozen-lockfile || bun install

# Copy full workspace sources
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/mcp-server packages/mcp-server
COPY apps/web apps/web

ARG SOURCE_COMMIT=unknown
ENV SOURCE_COMMIT=${SOURCE_COMMIT}

RUN bun run --filter @veldlux/core build && bun run --filter @veldlux/web build

# Stage optional internal sample fixtures ONLY when explicitly enabled
FROM oven/bun:1 AS sample-assets
ARG INCLUDE_INTERNAL_SAMPLES=false
COPY data/magic-splash/WAHANA_1.fbx /tmp/magic-splash/WAHANA_1.fbx
COPY data/magic-splash/assets /tmp/magic-splash/assets
RUN mkdir -p /samples/magic-splash && \
    if [ "$INCLUDE_INTERNAL_SAMPLES" = "true" ]; then \
      cp /tmp/magic-splash/WAHANA_1.fbx /samples/magic-splash/WAHANA_1.fbx && \
      cp -r /tmp/magic-splash/assets /samples/magic-splash/assets; \
    fi

# Final nginx runtime stage on port 8080 (unauthenticated staging preview)
FROM nginx:alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
COPY --from=sample-assets /samples/magic-splash /usr/share/nginx/html/magic-splash

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
