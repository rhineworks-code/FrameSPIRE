FROM node:22-alpine

# tzdata: korrekte Ortszeit für Zeitplan & Uhr · su-exec: Rechte für /data setzen, dann als "node" laufen
RUN apk add --no-cache tzdata su-exec

WORKDIR /app
ENV NODE_ENV=production \
    PORT=8060 \
    DATA_DIR=/data \
    TZ=Europe/Berlin

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js ./
COPY src ./src
COPY public ./public
COPY docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /data && chown node:node /data

VOLUME /data
EXPOSE 8060

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
