# One Cloud Run service for the whole app: FastAPI serves /api/* and, because
# frontend/dist exists in the image, the built React app for every other path
# (see create_app in backend/prescript/main.py).

# --- Stage 1: build the frontend ---------------------------------------------
FROM node:22-slim AS frontend
WORKDIR /frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# --- Stage 2: backend runtime -------------------------------------------------
FROM python:3.14-slim

COPY --from=ghcr.io/astral-sh/uv:0.10 /uv /bin/uv

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

# Dependencies first, so code-only changes reuse this layer.
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --locked --no-dev --no-install-project

COPY README.md ./
COPY backend ./backend
RUN uv sync --locked --no-dev

COPY --from=frontend /frontend/dist ./frontend/dist

# Run as a non-root user. data/ holds the storage cache; Cloud Run's disk is
# in-memory and wiped on restart, so nothing durable may live there.
RUN useradd --create-home --uid 1000 app && mkdir -p /app/data /app/secrets && chown -R app /app/data /app/secrets
USER app

# Cloud Run sets PORT (8080).
CMD ["sh", "-c", "exec uvicorn prescript.main:app --app-dir backend --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers --forwarded-allow-ips '*'"]
