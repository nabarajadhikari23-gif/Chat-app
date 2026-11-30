# One image that runs everything: builds the React app, then the Node server serves it.
# Used for single-service hosting (Render, Railway, Fly.io...). For the 3-container setup, use docker-compose.yml instead.

# ---- Stage 1: build the frontend ----
FROM node:20-slim AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
# Empty = the page and the API share one address
ARG VITE_API_URL=""
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

# ---- Stage 2: backend + built frontend ----
FROM node:20-slim
ENV NODE_ENV=production
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./
RUN mkdir -p uploads/avatars uploads/attachments uploads/voices && chown -R node:node uploads
COPY --from=web /web/dist ./public
USER node
EXPOSE 5000
CMD ["node", "server.js"]
