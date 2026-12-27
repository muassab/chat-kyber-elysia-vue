FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN bun install --frozen-lockfile
COPY apps/api apps/api
COPY apps/web apps/web
RUN bun run --filter web build

FROM oven/bun:1.5.0
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN bun install --frozen-lockfile --production
COPY apps/api/src apps/api/src
COPY --from=build /app/apps/web/dist /app/public
ENV PORT=8080 STATIC_DIR=/app/public
EXPOSE 8080
CMD ["bun", "run", "apps/api/src/index.ts"]
