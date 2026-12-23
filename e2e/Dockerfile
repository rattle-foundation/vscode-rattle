# A VS Code that runs on a virtual screen, for e2e/run.ts. Build: docker build -t vscode-rattle-e2e e2e
FROM node:20-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb xauth xdotool imagemagick python3 xz-utils ca-certificates \
      libgtk-3-0 libnss3 libgbm1 libasound2 libxss1 libxtst6 libatk-bridge2.0-0 libdrm2 libxkbcommon0 libsecret-1-0 \
    && rm -rf /var/lib/apt/lists/*
RUN useradd -m u1
USER u1
WORKDIR /home/u1
