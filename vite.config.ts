import { defineConfig } from "vite-plus";

// Lint, type-check and format settings for the whole workspace, read by
// `vp check`. Each package's own vite.config.ts holds its build.
export default defineConfig({
  lint: {
    plugins: ["typescript", "react"],
    jsPlugins: [
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
      { name: "mitroo", specifier: "./scripts/lint-plugin.mjs" },
    ],
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ["**/coverage", "**/dist", "**/dist-storybook"],
    categories: { correctness: "error" },
    // Recommended by ESLint and typescript-eslint, but outside Oxlint's
    // `correctness` category.
    rules: {
      "no-case-declarations": "error",
      "no-empty": "error",
      "no-fallthrough": "error",
      "no-prototype-builtins": "error",
      "no-regex-spaces": "error",
      "no-unexpected-multiline": "error",
      "no-array-constructor": "error",
      "no-var": "error",
      "prefer-const": "error",
      "prefer-rest-params": "error",
      "prefer-spread": "error",
      "typescript/ban-ts-comment": "error",
      "typescript/no-empty-object-type": "error",
      "typescript/no-explicit-any": "error",
      "typescript/no-namespace": "error",
      "typescript/no-require-imports": "error",
      "typescript/no-unnecessary-type-constraint": "error",
      "typescript/no-unsafe-function-type": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
      // Greek text is spread by letter on purpose, and String() on form and
      // request values is always a string here.
      "typescript/no-misused-spread": "off",
      "typescript/no-base-to-string": "off",
    },
    overrides: [
      {
        // TypeScript itself reports these in .ts files.
        files: ["**/*.{js,mjs}"],
        env: { es2022: true, node: true },
        rules: { "no-undef": "error", "no-redeclare": "error" },
      },
      {
        // node:test runs what test() returns; nothing needs to await it.
        files: ["scripts/*.test.mjs"],
        rules: { "typescript/no-floating-promises": "off" },
      },
      {
        files: ["apps/*/src/**/*.{ts,tsx}"],
        rules: {
          "react/rules-of-hooks": "error",
          "react/exhaustive-deps": "warn",
          "react/static-components": "error",
          "react/use-memo": "error",
          "react/preserve-manual-memoization": "error",
          "react/incompatible-library": "warn",
          "react/immutability": "error",
          "react/globals": "error",
          "react/refs": "error",
          "react/set-state-in-effect": "error",
          "react/set-state-in-render": "error",
          "react/error-boundaries": "error",
          "react/purity": "error",
          "react/unsupported-syntax": "warn",
          "react/only-export-components": [
            "warn",
            { allowConstantExport: true },
          ],
        },
      },
      {
        // shadcn primitives export their variant helpers next to the component.
        files: ["apps/*/src/components/ui/**/*.tsx"],
        rules: { "react/only-export-components": "off" },
      },
      {
        // Over stdio, stdout carries MCP messages and nothing else.
        files: ["apps/*/src/server/**/*.ts"],
        rules: { "no-console": ["error", { allow: ["error"] }] },
      },
      {
        files: ["apps/*/src/server/**/*.ts"],
        excludeFiles: ["**/text.ts", "**/register.ts"],
        rules: { "mitroo/shared-number-format": "error" },
      },
      {
        files: ["packages/*/src/**/*.ts"],
        excludeFiles: ["**/*.test.ts"],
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
    ],
  },
  fmt: {
    printWidth: 80,
    sortPackageJson: false,
    sortTailwindcss: {
      stylesheet: "./apps/mitroo/src/styles.css",
      functions: ["cn", "cva"],
    },
    ignorePatterns: [
      "coverage",
      "dist",
      "dist-storybook",
      "pnpm-lock.yaml",
      // Keeps the shape of ΑΑΔΕ's own page.
      "packages/sources/src/fixtures/*.html",
    ],
  },
});
