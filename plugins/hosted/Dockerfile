# Build first, from plugins/: npm run build -w hosted. The bundle holds every dependency.
FROM node:24-slim
WORKDIR /app
COPY dist/main.cjs ./
USER node
ENV NODE_ENV=production
CMD ["node", "main.cjs"]
