FROM node:22-alpine

# The bot reads its GitHub token from a file, not from an environment variable, so the
# token never sits in the container's environment (which `docker inspect` shows).
#   ENV_TOKEN_FILE=/run/secrets/gh_token
#   GH_TOKEN is set from it at start.
ENV NODE_ENV=production \
    BOT_DIR=/app \
    ENV_TOKEN_FILE=/run/secrets/gh_token \
    LLM_THINKING=0 \
    LLM_MAX_TOKENS=4096 \
    POLL_SECONDS=300 \
    DRY_RUN=1

WORKDIR /app

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "src/index.js"]
