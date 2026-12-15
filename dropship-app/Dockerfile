# Container image for hosts other than Render's native Node runtime
# (render.yaml does not use this file). Needs DATABASE_URL (PostgreSQL) at
# runtime: `npm run docker-start` runs `prisma generate && prisma migrate deploy`
# before starting the server.
FROM node:22-alpine
RUN apk add --no-cache openssl

EXPOSE 3000

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json* ./

# Dev dependencies (vite, typescript) are needed for the build, then pruned.
RUN npm ci --include=dev && npm cache clean --force

COPY . .

RUN npx prisma generate && npm run build && npm prune --omit=dev

CMD ["npm", "run", "docker-start"]
