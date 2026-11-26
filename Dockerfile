# the node version for running MyStream
ARG NODE_VERSION=22-alpine
FROM node:$NODE_VERSION AS base

# Setup pnpm
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"

RUN corepack enable
RUN apk add --no-cache git

# Meta
LABEL Description="MyStream" Vendor="amaytu" Version="1.0.0"

RUN mkdir -p /var/www/mystream
WORKDIR /var/www/mystream

# Setup app
FROM base AS app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml /var/www/mystream
RUN pnpm i --frozen-lockfile

COPY . /var/www/mystream
RUN pnpm build

# Setup server
FROM base AS server

RUN pnpm i express@4

# Finalize
FROM base

COPY http_server.js /var/www/mystream
COPY --from=server /var/www/mystream/node_modules /var/www/mystream/node_modules
COPY --from=app /var/www/mystream/build /var/www/mystream/build

EXPOSE 8080
CMD ["node", "http_server.js"]
