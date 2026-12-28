FROM mcr.microsoft.com/playwright:v1.66.1-noble
ENV HOME=/tmp
WORKDIR /film
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENTRYPOINT ["node", "render.mjs"]
