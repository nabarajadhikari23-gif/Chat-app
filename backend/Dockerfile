# Backend image: Node 20 on Debian (bcrypt has prebuilt binaries for it)
FROM node:20-slim
ENV NODE_ENV=production
WORKDIR /app

# Install only production dependencies (uses package-lock.json for exact versions)
COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# Profile pictures and attachments live here; the node user must be able to write
RUN mkdir -p uploads/avatars uploads/attachments uploads/voices && chown -R node:node uploads

EXPOSE 5000
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
