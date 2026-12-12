# Container image for hosts that build from a Dockerfile (Railway, Koyeb, Fly.io, ...).
# One container serves the API, Socket.IO and the built React app from the same origin.
# Configure it with environment variables (see server/.env.example); the host sets PORT.

FROM node:22-slim AS build
WORKDIR /app
# Install with dev dependencies (Vite builds the client), using the lockfile only.
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --include=dev --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-slim
ENV NODE_ENV=production \
    SERVE_CLIENT=true \
    CLIENT_DIST=/app/client/dist
COPY --from=build /app /app
# Run from server/ so it finds its own files; never as root.
WORKDIR /app/server
USER node
EXPOSE 4000
CMD ["node", "src/server.js"]
