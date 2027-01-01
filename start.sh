#!/bin/bash
MODE=${APP_MODE:-dev}

if [ "$MODE" = "production" ]; then
  echo "=== Building for production ==="
  npm run build
  echo "=== Starting production server ==="
  NODE_ENV=production node dist/index.js
else
  echo "=== Starting development server ==="
  npm run dev
fi
