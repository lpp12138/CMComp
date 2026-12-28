FROM node:lts-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4317 DATA_DIR=/data
COPY server.mjs ./
EXPOSE 4317
CMD ["node", "server.mjs"]

# The standalone team service does not need the buyer UI or any npm packages.
FROM runtime AS team
ENV CMCOMP_MODE=team
COPY scripts/backup.mjs ./scripts/
VOLUME ["/data"]

FROM node:lts-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY scripts/ui-language.mjs scripts/translation-chunks.mjs ./scripts/
COPY public ./public
COPY src ./src
COPY google-apps-script ./google-apps-script
COPY agent ./agent
COPY extension ./extension
ARG VITE_RELEASE_TAG
RUN npx vite build

FROM runtime AS web
ENV CMCOMP_MODE=web
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/react-tweet ./node_modules/react-tweet
COPY agent ./agent
COPY extension ./extension
COPY skills/cmcomp-sync/scripts/sync.mjs ./skills/cmcomp-sync/scripts/

FROM team AS combined
ENV CMCOMP_MODE=combined
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/react-tweet ./node_modules/react-tweet
COPY agent ./agent
COPY extension ./extension
COPY skills/cmcomp-sync/scripts/sync.mjs ./skills/cmcomp-sync/scripts/
