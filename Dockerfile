FROM oven/bun:1-slim AS base
WORKDIR /app

# Copy dependency specifications
COPY package.json bun.lock ./

# Install dependencies (production only)
RUN bun install --production

# Copy server code
COPY server ./server

# Expose default port
ENV PORT=3001
EXPOSE 3001

# Run the Elysia server
CMD ["bun", "run", "server/src/index.ts"]

