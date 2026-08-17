FROM node:20-alpine

# 재생시간 추출 / 썸네일 생성을 위한 ffmpeg 설치
RUN apk add --no-cache ffmpeg

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY . .

ENV PORT=3000
ENV MEDIA_ROOT=/media
ENV DATA_DIR=/app/data

EXPOSE 3000

CMD ["node", "server.js"]
