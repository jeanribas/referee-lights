# syntax=docker/dockerfile:1
FROM node:22-alpine AS builder
WORKDIR /app
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build

FROM node:22-alpine AS runner
ENV NODE_ENV=production
# Envs da nuvem: sala renova só com voto ou com os 3 árbitros conectados;
# log compacto por requisição com IP em hash.
ENV ROOM_IDLE_POLICY=votes
ENV REQUEST_LOG=compact
# Rastreio público (/track/page, /track/click) só aceita a origem do site.
ENV TRACK_ALLOWED_ORIGINS=https://refereelights.app
# Assist Stats: host e site (o token de serviço fica nas envs do Dokploy, nunca aqui).
ENV STATS_API_URL=https://stats.assist.com.br
ENV STATS_SITE_ID=refereelights
# Histórico técnico das salas (arquivo próprio no volume de dados).
ENV ROOM_LOG=on
WORKDIR /app
COPY --from=builder /app/package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
EXPOSE 3333
CMD ["node", "dist/index.js"]
