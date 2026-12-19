# =============================================================================
# Accounts (codename Gracechurch) container image. Plain Node.js; nothing else.
# =============================================================================
# Small official Node.js image (Alpine Linux).
FROM node:22-alpine
# Run the app from /app.
WORKDIR /app
# Copy the application code (see .dockerignore for what's left out).
COPY app/ /app/
# The list of people and the apps' keys.
RUN mkdir -p /data
# The pages and the API for the other apps.
EXPOSE 8094
# Ask the app whether it's healthy every 30 seconds.
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8094/health || exit 1
# Start the server.
CMD ["node", "server.js"]
