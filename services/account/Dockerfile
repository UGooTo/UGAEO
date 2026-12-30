FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
# 在 monorepo 外构建时请改用 pnpm deploy；本文件供独立镜像部署参考
RUN npm install --omit=dev
COPY src ./src
COPY tsconfig.json ./
RUN npm install --no-save tsx
EXPOSE 8787
CMD ["npx", "tsx", "src/server.ts"]
