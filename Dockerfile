# Multi-stage build for VeldLux Studio 2.0 (Unified Web SPA + LiveSync + Streamable HTTP MCP + LibreDWG)
FROM oven/bun:1 AS builder
WORKDIR /app

# Copy workspace manifests first for dependency layer caching
COPY package.json bun.lock ./
COPY packages/core/package.json packages/core/package.json
COPY packages/mcp-server/package.json packages/mcp-server/package.json
COPY apps/web/package.json apps/web/package.json

RUN bun install --frozen-lockfile || bun install

# Copy full workspace sources (and minimal .git refs from .dockerignore for builder SHA resolution only)
COPY package.json CHANGELOG.md ./
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/mcp-server packages/mcp-server
COPY apps/web apps/web
COPY .git .git

ARG SOURCE_COMMIT=unknown
ENV SOURCE_COMMIT=${SOURCE_COMMIT}
ENV VITE_BUILD_SHA=${SOURCE_COMMIT}

RUN bun run --filter @veldlux/core build && bun run --filter @veldlux/mcp-server build && bun run --filter @veldlux/web build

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

# Compile GNU LibreDWG 0.13.3 (`dwg2dxf`) in oven/bun:1-slim so glibc ABI matches runtime 100%
FROM oven/bun:1-slim AS libredwg-builder
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential curl ca-certificates xz-utils && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN curl -fsSL https://ftp.gnu.org/gnu/libredwg/libredwg-0.13.3.tar.xz -o libredwg.tar.xz && \
    tar -xf libredwg.tar.xz && \
    cd libredwg-0.13.3 && \
    CFLAGS="-O0 -g0" ./configure --disable-write --disable-json --disable-bindings --disable-python --disable-shared --enable-static --disable-werror && \
    make -C src -j1 && \
    make -C programs dwg2dxf -j1 && \
    install -m 755 programs/dwg2dxf /usr/local/bin/dwg2dxf && \
    (strip /usr/local/bin/dwg2dxf || true) && \
    /usr/local/bin/dwg2dxf --version

# Final unified Bun runtime on port 8080 (SPA + /mcp Streamable HTTP + /ws LiveSync + /api/cad/dwg-to-dxf)
FROM oven/bun:1-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app
ARG INCLUDE_INTERNAL_SAMPLES=false

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/tsconfig.base.json ./tsconfig.base.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/web/dist ./dist
COPY --from=sample-assets /samples/magic-splash /app/dist/magic-splash
COPY --from=libredwg-builder /usr/local/bin/dwg2dxf /usr/local/bin/dwg2dxf

ENV VELDLUX_BRIDGE_ONLY=1
ENV VELDLUX_HOST=0.0.0.0
ENV VELDLUX_PORT=8080
ENV VELDLUX_STATIC_DIR=/app/dist
ENV VELDLUX_REQUIRE_AUTH=1
ENV INCLUDE_INTERNAL_SAMPLES=${INCLUDE_INTERNAL_SAMPLES}

EXPOSE 8080
CMD ["bun", "run", "packages/mcp-server/src/server.ts"]
