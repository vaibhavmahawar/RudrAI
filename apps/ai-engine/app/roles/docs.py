"""Documentation role (Level 11 §4). Generates READMEs/ADRs/module docs from the requirement, prior
outputs, and graph context by writing files through the `fs` tools in the MCP tool-calling loop
(Level 8 §6). A thin `CodingRole`: prompt + tool allowlist."""

from __future__ import annotations

from app.roles.coding import CodingRole


class DocsRole(CodingRole):
    role_type = "DOCS"
    prompt_key = "docs.write"
    default_title = "Write the documentation"
