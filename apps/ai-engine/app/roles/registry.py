"""Role registry (Level 11 §1). Maps a `roleType` to its implementation. Adding a real role in a
later milestone is one entry here + one file — the orchestration loop is untouched."""

from __future__ import annotations

from app.roles.architect import ArchitectRole
from app.roles.backend import BackendRole
from app.roles.base import ROLE_TYPES, Role
from app.roles.devops import DevOpsRole
from app.roles.docs import DocsRole
from app.roles.frontend import FrontendRole
from app.roles.generic import GenericRole
from app.roles.planner import PlannerRole
from app.roles.qa import QARole
from app.roles.security import SecurityRole

# All eight roles are real as of M21 (M14 Planner, M15 Architect, M16 Backend, M17 Frontend,
# M18 QA, M19 Security, M20 Docs, M21 DevOps). GenericRole remains only as a defensive fallback
# for an unmapped role type.
_ROLES: dict[str, type[Role]] = {
    "PLANNER": PlannerRole,
    "ARCHITECT": ArchitectRole,
    "BACKEND": BackendRole,
    "FRONTEND": FrontendRole,
    "QA": QARole,
    "SECURITY": SecurityRole,
    "DOCS": DocsRole,
    "DEVOPS": DevOpsRole,
}


def resolve_role(role_type: str) -> Role:
    """Return the Role for `role_type`; roles without a real implementation use the generic one."""
    rt = role_type.upper()
    if rt not in ROLE_TYPES:
        raise KeyError(f"unknown role type: {role_type}")
    impl = _ROLES.get(rt)
    return impl() if impl else GenericRole(rt)
