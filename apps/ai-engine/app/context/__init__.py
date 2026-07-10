"""Context construction (Level 8 §4). Assembles structural graph context (and, later, semantic
memory) for a role step within a budget. Roles stay pure — the agents/step handler builds context
and passes it in as data — so context assembly is unit-testable against a fake GraphStore."""
