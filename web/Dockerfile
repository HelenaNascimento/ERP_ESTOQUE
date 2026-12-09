FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
# API_HOST: nome do serviço da API no docker compose (ou 127.0.0.1 com rede "host")
ENV API_HOST=api API_PORT=3000 NGINX_PORT=80
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
