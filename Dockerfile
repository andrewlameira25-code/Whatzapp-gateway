FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY sdk ./sdk

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

VOLUME ["/app/sessions"]

CMD ["node", "src/server.js"]
