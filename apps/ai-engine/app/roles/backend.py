"""Backend Engineer role (Level 11 §4). The first tool-using role: implements the requirement by
reading/searching/writing the project workspace through the `fs` tools (M10) in the MCP tool-calling
loop (Level 8 §6), grounded in the Architect's design (M15) and structural graph context (M13).
Behaviour lives in `CodingRole`; this class supplies the prompt + tool allowlist."""

from __future__ import annotations

from app.roles.coding import CodingRole


class BackendRole(CodingRole):
    role_type = "BACKEND"
    prompt_key = "backend.implement"
    default_title = "Implement the backend"
    requires_files = True
