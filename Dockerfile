FROM node:22-bookworm-slim

# tzdata: Ortszeit für Zeitplan & Uhr · cifs-utils: SMB-/Samba-Freigaben einbinden
RUN apt-get update \
 && apt-get install -y --no-install-recommends tzdata cifs-utils \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production \
    PORT=8060 \
    DATA_DIR=/data \
    TZ=Europe/Berlin

COPY package.json package-lock.json ./
COPY scripts ./scripts
RUN npm ci --omit=dev \
 && npm cache clean --force \
 && sh scripts/prune-modules.sh node_modules

COPY server.js ./
COPY src ./src
COPY public ./public
COPY docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /data /mnt/network

VOLUME /data
EXPOSE 8060

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8060)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
