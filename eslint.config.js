import eslint from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [".turbo", "**/coverage", "**/dist", "**/dist-storybook"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["apps/*/src/**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
    },
  },
  {
    // shadcn primitives export their variant helpers next to the component.
    files: ["apps/*/src/components/ui/**/*.tsx"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
  {
    files: [
      "*.config.js",
      "apps/*/*.config.ts",
      "apps/*/src/server/**/*.ts",
      "apps/*/scripts/**/*.ts",
      "packages/*/src/**/*.ts",
      "scripts/*.mjs",
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
  },
  {
    // Over stdio, stdout carries MCP messages and nothing else.
    files: ["apps/*/src/server/**/*.ts"],
    rules: { "no-console": ["error", { allow: ["error"] }] },
  },
  {
    files: ["apps/*/src/server/**/*.ts"],
    ignores: ["**/text.ts", "**/register.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "NewExpression[callee.object.name='Intl'][callee.property.name='NumberFormat']",
          message:
            "Use euros() from ./text, so every tool writes amounts alike.",
        },
      ],
    },
  },
  {
    files: ["packages/*/src/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-console": "error",
      "no-restricted-globals": [
        "error",
        {
          name: "process",
          message:
            "A package takes its settings as options; the application reads the environment.",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "**/apps/**"],
              message:
                "A package holds typed clients only: no files, databases or application code.",
            },
          ],
        },
      ],
    },
  },
);
