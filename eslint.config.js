import eslint from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      ".turbo",
      "**/.nitro",
      "**/.output",
      "**/.tanstack",
      "**/coverage",
      "**/dist",
      "**/src/routeTree.gen.ts",
    ],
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
    // shadcn primitives export their variant helpers next to the component,
    // and every TanStack route file exports its Route.
    files: ["apps/*/src/components/ui/**/*.tsx", "apps/*/src/routes/**/*.tsx"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
  {
    files: [
      "*.config.js",
      "apps/*/*.config.ts",
      "apps/*/src/**/*.server.ts",
      "packages/*/src/**/*.ts",
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
  },
);
