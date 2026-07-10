"""Frontend Engineer role (Level 11 §4). Generates UI/components by reading/searching/writing the
project workspace through the `fs` tools in the MCP tool-calling loop (Level 8 §6), grounded in the
Architect's design. A thin `CodingRole`: prompt + tool allowlist."""

from __future__ import annotations

from app.roles.coding import CodingRole


class FrontendRole(CodingRole):
    role_type = "FRONTEND"
    prompt_key = "frontend.build"
    default_title = "Build the UI"
    requires_files = True
    # Must build a real component, not just touch index.css and leave the seed placeholder App.
    requires_substantive_file = True
