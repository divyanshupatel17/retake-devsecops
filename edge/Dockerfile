# syntax=docker/dockerfile:1
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit
COPY web/ ./
# Only for the incident replay.
ARG VITE_API_URL
ARG SKIP_BUNDLE_GATE=
RUN npm run build
COPY app/src/bundle.ts app/src/check-bundle.ts /gate/
# Blocks pages with localhost, a secret or a prompt.
RUN if [ -z "$SKIP_BUNDLE_GATE" ]; then node /gate/check-bundle.ts dist; fi

FROM owasp/modsecurity-crs:4.32.0-nginx-alpine-202612290212@sha256:9b03c9dc266f944e2383c8ed7d941ad02493cdc931b254122925d54e0861c76d
COPY edge/nginx.conf edge/proxy.conf edge/waf.conf /etc/nginx/
COPY --from=web /web/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s CMD wget -qO /dev/null --header "Host: localhost" --user-agent studio-canary http://127.0.0.1:8080/ || exit 1
ENTRYPOINT ["nginx", "-g", "daemon off;"]
