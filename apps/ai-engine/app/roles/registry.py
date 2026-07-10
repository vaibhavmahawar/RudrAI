"""Role registry (Level 11 §1). Maps a `roleType` to its implementation. Adding a real role in a
later milestone is one entry here + one file — the orchestration loop is untouched."""

from __future__ import annotations

from app.roles.architect import ArchitectRole
from app.roles.backend import BackendRole
from app.roles.base import ROLE_TYPES, Role
from app.roles.frontend import FrontendRole
from app.roles.generic import GenericRole
from app.roles.planner import PlannerRole

# The lean role set: a Planner (dispatcher), an Architect (design brief), and the Builders
# (Frontend owns the app; Backend is added only when a server is truly needed). GenericRole
# remains as a defensive fallback for an unmapped role type.
_ROLES: dict[str, type[Role]] = {
    "PLANNER": PlannerRole,
    "ARCHITECT": ArchitectRole,
    "BACKEND": BackendRole,
    "FRONTEND": FrontendRole,
}


def resolve_role(role_type: str) -> Role:
    """Return the Role for `role_type`; roles without a real implementation use the generic one."""
    rt = role_type.upper()
    if rt not in ROLE_TYPES:
        raise KeyError(f"unknown role type: {role_type}")
    impl = _ROLES.get(rt)
    return impl() if impl else GenericRole(rt)
