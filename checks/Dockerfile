FROM mcr.microsoft.com/playwright:v1.66.1-noble
ENV HOME=/tmp
WORKDIR /checks
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENTRYPOINT ["npx", "playwright", "test"]
