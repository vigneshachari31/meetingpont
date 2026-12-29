FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/data TZ=Asia/Kolkata
WORKDIR /app
COPY package.json ./
COPY frontend frontend
COPY backend backend
COPY shared shared
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8080
CMD ["node", "backend/server.cjs"]
