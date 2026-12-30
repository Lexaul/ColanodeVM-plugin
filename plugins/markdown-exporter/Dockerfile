FROM node:26.13.1-alpine AS build
WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:26.13.1-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8092

COPY package.json package-lock.json* ./
COPY --from=build /app/dist ./dist

EXPOSE 8092
CMD ["node", "dist/index.js"]
