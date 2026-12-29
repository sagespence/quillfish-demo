# The live site in one container. On 2026-12-28 Google Cloud Build built it with a site key for Cloud Run.
#
#   docker build --build-arg VITE_TENSORPASS_SITE_KEY=<site key> -t quillfish .
#   docker run -p 3000:3000 -e ALLOWED_ORIGINS=https://<public address> quillfish
#
# The site key is public and is built into the page.
# ALLOWED_ORIGINS must name the public address, or the server refuses the chat's requests with 403. With exactly
# one origin in it, pages asked for at any other address are sent there.
# TRUSTED_PROXY_HOPS says how many entries of X-Forwarded-For, from the right, the host's proxies add. The value
# 1 was tried on Cloud Run, at its run.app address, on 2026-12-28. Anywhere else, leave it unset until confirmed there.

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY index.html vite.config.ts tsconfig.json ./
COPY public ./public
COPY shared ./shared
COPY server ./server
COPY src ./src
ARG VITE_TENSORPASS_SITE_KEY=""
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production BIND_ADDRESS=0.0.0.0 PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY server ./server
COPY shared ./shared
# The server takes its visitor-facing words from the page's own file.
COPY src/chat/words.ts ./src/chat/words.ts
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "server/main.ts"]
