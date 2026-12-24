FROM node:24-bookworm

WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

COPY index.html tsconfig.json ./
COPY api ./api
COPY app ./app
COPY components ./components
COPY lib ./lib
COPY public ./public
COPY server ./server
COPY scripts ./scripts
RUN npm run build && node --input-type=module -e "await import('./server/app.ts')" && mkdir -p .local/photos && chown -R node:node .local

ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["node", "server/index.ts", "--hostname", "0.0.0.0"]
