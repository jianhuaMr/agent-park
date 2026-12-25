# The window tests on a screen nobody sees (scripts/lab/e2e-docker.mjs): what CI's Linux runners have.
FROM node:22-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
    xvfb xauth dbus procps fonts-liberation fonts-noto-cjk \
    libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6 libnotify4 libsecret-1-0 libgl1 libegl1 \
  && rm -rf /var/lib/apt/lists/*
USER node
RUN mkdir /home/node/park
WORKDIR /home/node/park
COPY --chown=node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && node node_modules/electron/install.js
