# Image für den Build der Seite (cloudbuild.yaml, #129): Node, yarn und die
# node_modules aus package.json/yarn.lock, vorinstalliert unter /opt/deps.
# Der Build verlinkt sie, wenn yarn.lock gleich ist (astro.config.mjs braucht
# dafür vite.resolve.preserveSymlinks), sonst installiert er wie bisher.
# Gebaut vom Trigger seite-image-main (cloudbuild-image.yaml), von Hand im
# Repo-Wurzelverzeichnis:
#   docker build -f docker/seite/Dockerfile .
# Volle Version, damit Dependabot auch Patches bringt (und damit einen neuen Bau).
FROM node:24.22.3-slim

WORKDIR /opt/deps
COPY package.json yarn.lock ./
RUN (command -v yarn >/dev/null || npm install -g yarn@1) \
 && yarn install --frozen-lockfile --non-interactive && yarn cache clean
