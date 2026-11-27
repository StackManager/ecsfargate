#!/bin/sh
set -eu

API_BASE_URL_ESCAPED=$(printf '%s' "${API_BASE_URL:-http://localhost:3000}" | sed "s/'/\\\\'/g")
APP_ENV_ESCAPED=$(printf '%s' "${APP_ENV:-prod}" | sed "s/'/\\\\'/g")

cat <<EOF > /usr/share/nginx/html/config.js
window.__APP_CONFIG__ = {
  apiBaseUrl: '${API_BASE_URL_ESCAPED}',
  appEnv: '${APP_ENV_ESCAPED}'
};
EOF
