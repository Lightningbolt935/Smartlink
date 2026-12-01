FROM node:24-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .
RUN npm run build

ENV PORT=3001
ENV SMARTLINK_DB_PATH=/app/data/smartlinks.db

EXPOSE 3001

CMD ["node", "server/index.js", "--prod"]
