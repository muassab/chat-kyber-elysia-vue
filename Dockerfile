FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN bun install --frozen-lockfile
COPY apps/api apps/api
COPY apps/web apps/web
RUN bun run --filter web build
RUN bun compile --trim apps/api/src/index.ts --outfile /app/server

FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app
COPY --from=build --chown=nonroot:nonroot /app/server /app/server
COPY --from=build --chown=nonroot:nonroot /app/apps/web/dist /app/public
ENV PORT=8080 STATIC_DIR=/app/public
EXPOSE 8080
CMD ["/app/server"]
