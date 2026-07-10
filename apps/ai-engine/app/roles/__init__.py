"""Engineering Roles (Level 11). Each role subclasses `base.Role`; the registry maps a `roleType`
to its implementation. Roles describe *who does what* — the sequencing/hand-off loop lives in the
gateway's run state machine, which calls one role per step through `POST /internal/agents/step`."""
