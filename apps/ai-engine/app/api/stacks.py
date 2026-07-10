"""Target-stack catalogue seam. Token-guarded; stateless. The gateway proxies this to power the
run's stack selector. Adding a preset in `app.prompts.stacks` automatically appears here."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.core.security import require_internal_token
from app.prompts.stacks import list_stacks

router = APIRouter(
    prefix="/internal/stacks",
    tags=["stacks"],
    dependencies=[Depends(require_internal_token)],
)


class StackOut(BaseModel):
    id: str
    label: str
    category: str
    preview: str


class StacksResponse(BaseModel):
    stacks: list[StackOut]


@router.get("", response_model=StacksResponse)
async def get_stacks() -> StacksResponse:
    return StacksResponse(stacks=[StackOut(**s) for s in list_stacks()])
