import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * Shared flat ESLint config for all TypeScript packages/apps.
 * Consume in a package's eslint.config.js:
 *   import preset from "@rudra/config/eslint";
 *   export default preset;
 */
export default tseslint.config(
  {
    ignores: ["dist/**", "node_modules/**", "**/generated/**"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-console": "warn",
    },
  },
);
