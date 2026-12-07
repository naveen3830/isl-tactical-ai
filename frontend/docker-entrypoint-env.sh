#!/bin/sh
set -eu
cat <<EOF > /usr/share/nginx/html/env-config.js
window.__ENV__ = { API_BASE_URL: "${API_BASE_URL:-}" };
EOF
