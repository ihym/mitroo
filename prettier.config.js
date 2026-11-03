/** @type {import("prettier").Config} */
export default {
  endOfLine: "lf",
  printWidth: 80,
  proseWrap: "preserve",
  semi: true,
  singleQuote: false,
  tabWidth: 2,
  trailingComma: "all",
  plugins: ["prettier-plugin-tailwindcss"],
  tailwindStylesheet: "./apps/mitroo/src/styles.css",
  tailwindFunctions: ["cn", "cva"],
};
