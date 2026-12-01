FROM node:26-alpine3.24 AS build

WORKDIR /app
COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build:vite
RUN cp -r src dist/Web/src \
	&& cp -r shared dist/Web/shared \
	&& cp public/api.js dist/Web/api.js \
	&& cp Config.js dist/Web/Config.js \
	&& cp version.json dist/Web/version.json

RUN npm prune --omit=dev \
	&& cp -r node_modules dist/Web/node_modules

FROM node:26-alpine3.24

WORKDIR /app
COPY --from=build --chown=node:node /app/package*.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/scripts/npc-navigation-index.mjs ./scripts/npc-navigation-index.mjs
COPY --from=build --chown=node:node /app/vite.config.js ./vite.config.js
COPY --from=build --chown=node:node /app/vite ./vite
COPY --from=build --chown=node:node /app/Config.js ./Config.js

COPY entrypoint.sh /usr/local/bin/renewal-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/renewal-entrypoint \
	&& chmod 0555 /usr/local/bin/renewal-entrypoint

EXPOSE 3000
USER node
ENTRYPOINT ["renewal-entrypoint"]
CMD ["npm", "run", "preview", "--", "--host", "0.0.0.0", "--port", "3000"]
