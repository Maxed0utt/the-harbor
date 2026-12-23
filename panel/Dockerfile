FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY server.js ./
COPY lib ./lib
COPY public ./public
USER node
EXPOSE 8800
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -q --spider http://127.0.0.1:8800/health || exit 1
CMD ["node", "server.js"]
