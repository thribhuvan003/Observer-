# The browser in this image is the one Playwright 1.66 expects.
FROM mcr.microsoft.com/playwright:v1.66.1-noble
ENV HOME=/tmp PATH=/venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv \
  && rm -rf /var/lib/apt/lists/* && python3 -m venv /venv
COPY requirements.lock ./
RUN pip install --no-cache-dir --require-hashes -r requirements.lock
