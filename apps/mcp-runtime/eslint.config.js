import preset from "@rudra/config/eslint";

// Never lint code that the roles generated into project sandboxes (WORKSPACE_ROOT); it is
// untrusted output, not part of this service's source.
export default [...preset, { ignores: [".rudra-workspaces/**"] }];
