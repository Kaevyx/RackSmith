# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
COPY next.config.ts tsconfig.json next-env.d.ts proxy.ts ./
COPY app ./app
COPY lib ./lib
COPY scripts/collect-licenses.mjs ./scripts/collect-licenses.mjs
ENV DOCKER_BUILD=1
RUN npm run build && node scripts/collect-licenses.mjs

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 DATA_DIR=/data
RUN groupadd --gid 1001 homelab && useradd --uid 1001 --gid homelab --create-home homelab && mkdir /data && chown homelab:homelab /data
COPY --from=build --chown=homelab:homelab /app/.next/standalone ./
COPY --from=build --chown=homelab:homelab /app/.next/static ./.next/static
COPY --chown=homelab:homelab scripts/container-entrypoint.mjs scripts/health-worker.mjs scripts/database-collector.mjs scripts/local-docker-registration.mjs ./scripts/
COPY --chown=homelab:homelab lib/*.mjs ./lib/
COPY --chown=homelab:homelab LICENSE ./LICENSE
COPY --from=build --chown=homelab:homelab /app/THIRD_PARTY_NOTICES.txt ./THIRD_PARTY_NOTICES.txt
USER homelab
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["node", "scripts/container-entrypoint.mjs"]
CMD ["start"]
