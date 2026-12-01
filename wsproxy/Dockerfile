FROM node:26-trixie-slim

WORKDIR /opt/wsproxy

COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
	&& npm cache clean --force \
	&& chown -R node:node /opt/wsproxy

COPY --chown=node:node server.js ./server.js

ENV PATH="/opt/wsproxy/node_modules/.bin:${PATH}"

EXPOSE 5999

USER node
