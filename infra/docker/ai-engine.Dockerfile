# ai-engine (FastAPI) production image (Milestone 28). Uses uv for a reproducible install from
# uv.lock, then runs uvicorn. Build context is the repo root.
FROM python:3.12-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Pinned uv from the official distroless image.
COPY --from=ghcr.io/astral-sh/uv:0.5 /uv /usr/local/bin/uv

WORKDIR /app

# Install dependencies only (cached until the lock/manifest change). The app itself is run from
# source (WORKDIR is importable as the `app` package), so the project package is not installed.
COPY apps/ai-engine/pyproject.toml apps/ai-engine/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# App source.
COPY apps/ai-engine/app ./app

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
