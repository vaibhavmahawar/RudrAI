"""Internal service auth (Level 6 §6, Level 2 §AuthZ).

Every `/internal/models/*` call must carry `X-Internal-Token` matching the shared secret. Health
and readiness probes stay open so orchestrators can check liveness without the secret.
"""

from __future__ import annotations

import hmac

from fastapi import Header, HTTPException, status

from app.core.config import get_settings


async def require_internal_token(x_internal_token: str | None = Header(default=None)) -> None:
    expected = get_settings().internal_token
    if not x_internal_token or not hmac.compare_digest(x_internal_token, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid X-Internal-Token.",
        )
