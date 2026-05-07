FROM oven/bun:1 AS builder
WORKDIR /app

COPY package.json bun.lockb ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun build index.ts --compile --outfile server

# ──────────────────────────────────────────────────────────────────────────────

FROM debian:bookworm-slim
WORKDIR /app

COPY --from=builder /app/server ./server
COPY --from=builder /app/public ./public
COPY --from=builder /app/openapi.yaml ./openapi.yaml

RUN mkdir -p /data && chown nobody:nogroup /data

EXPOSE 3000
ENV PORT=3000
ENV DB_PATH=/data/laser.db
# Override at runtime: -e ADMIN_TOKEN=your-secret
ENV ADMIN_TOKEN=admin-secret

USER nobody
VOLUME ["/data"]

CMD ["./server"]
