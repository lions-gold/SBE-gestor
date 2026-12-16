# Multi-stage production Dockerfile for Smith Solutions E-Commerce (Vite SPA + Express API)
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

RUN addgroup -g 1001 -S nodejs && adduser -S saasuser -u 1001 -G nodejs

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder --chown=saasuser:nodejs /app/dist ./dist
COPY --from=builder --chown=saasuser:nodejs /app/lib ./lib
COPY --from=builder --chown=saasuser:nodejs /app/server.ts ./server.ts
COPY --from=builder --chown=saasuser:nodejs /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=saasuser:nodejs /app/firebase-applet-config.json ./firebase-applet-config.json

USER saasuser
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
