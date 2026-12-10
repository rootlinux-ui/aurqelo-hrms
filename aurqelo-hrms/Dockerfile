FROM node:22-alpine AS web
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client ./
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production DATA_DIR=/data
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/src ./src
COPY --from=web /app/client/dist /app/client/dist
RUN mkdir /data && chown node /data
USER node
EXPOSE 10000
CMD ["node", "src/index.js"]
