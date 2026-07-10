"""Fix-It Engineer role (self-healing preview loop). Invoked when a run's generated app fails to
start: given the captured startup error + logs, it reads the failing files and edits the workspace
so the app boots. Same tool-calling machinery as the other coding roles — it only differs by prompt
and by skipping graph context (the error + code are the context that matters)."""

from __future__ import annotations

from app.roles.coding import CodingRole


class FixerRole(CodingRole):
    role_type = "FIXER"
    prompt_key = "fixer.repair"
    default_title = "Fix startup errors"
    requires_files = True
    # The stack trace + failing files are the context; a structural graph adds noise, not signal.
    needs_graph = False
