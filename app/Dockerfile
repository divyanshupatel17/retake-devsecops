# syntax=docker/dockerfile:1
# One image for api, worker, ops and migrate.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS deps
WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY app/package.json ./
COPY app/assets ./assets
COPY app/src ./src
COPY db /db
# npm is not needed at runtime and caused 22 of 25 high findings.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn* \
  && apk upgrade --no-cache busybox busybox-binsh ssl_client
RUN mkdir -p /media/uploads /media/results && chown -R node:node /media
USER node
CMD ["node", "src/api.ts"]
