FROM node:24-bookworm-slim

LABEL org.opencontainers.image.source="https://github.com/AP-Dro1d/Morphe-Mcp" \
      org.opencontainers.image.description="Morphe MCP Server for GitHub and Morphe patch releases" \
      org.opencontainers.image.licenses="MIT"

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git gh \
 && rm -rf /var/lib/apt/lists/* \
 && install -d -m 0700 -o node -g node /home/node/.github-paced-mcp

WORKDIR /app
COPY package.json LICENSE server.mjs ./
COPY src/*.mjs src/actions.json ./src/
USER node
ENTRYPOINT ["node", "/app/server.mjs"]
CMD ["--github-token"]
