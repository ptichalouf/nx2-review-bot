#!/bin/sh
set -e

# The token comes from a file on a read-only mount, so it is not in the environment
# of the process and does not show up in `docker inspect`.
if [ -f "$ENV_TOKEN_FILE" ]; then
  GH_TOKEN="$(cat "$ENV_TOKEN_FILE")"
  export GH_TOKEN
  echo "[entrypoint] token loaded from $ENV_TOKEN_FILE"
else
  echo "[entrypoint] no token file at $ENV_TOKEN_FILE, GH_TOKEN stays as given"
fi

cd "$BOT_DIR"
exec "$@"
