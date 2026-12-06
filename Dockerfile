FROM node:20-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ENV VITE_API_URL=
RUN npm run build

FROM nginx:alpine
# POS di bawah /kasir/ (vite base). Disalin ke subfolder supaya jalurnya
# sama dengan URL-nya.
COPY --from=builder /app/dist /usr/share/nginx/html/kasir
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-shared.conf /etc/nginx/snippets/tbk-shared.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
