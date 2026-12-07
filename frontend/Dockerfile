FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
COPY docker-entrypoint-env.sh /docker-entrypoint.d/40-env.sh
RUN sed -i 's/\r$//' /docker-entrypoint.d/40-env.sh && chmod +x /docker-entrypoint.d/40-env.sh
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
