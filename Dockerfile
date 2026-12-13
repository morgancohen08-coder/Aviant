# The scoring worker (packages/server). Build from the repository root:
#   docker build -t aviant-worker .
# Run with DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and optionally
# FR24_API_TOKEN as environment variables (never baked into the image).
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY scripts ./scripts
COPY supabase/migrations ./supabase/migrations
# The app workspace is listed in package.json; only its manifest is needed for npm.
COPY apps/mobile/package.json ./apps/mobile/package.json
RUN npm ci --workspace @airspace/core --workspace @airspace/server --include-workspace-root --ignore-scripts --include=dev \
  && npm cache clean --force
USER node
CMD ["npx", "tsx", "packages/server/src/worker.ts"]
