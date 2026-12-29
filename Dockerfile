FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
COPY supabase ./supabase
ENV HOST=0.0.0.0
ENV PORT=8791
EXPOSE 8791
CMD ["node", "src/server.js"]
