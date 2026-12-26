// The project's own lint rules, loaded by the root vite.config.ts.

import { definePlugin, defineRule } from "vite-plus/lint/plugins";

export const sharedNumberFormat = defineRule({
  meta: {
    messages: {
      shared: "Use euros() from ./text, so every tool writes amounts alike.",
    },
  },
  create(context) {
    return {
      NewExpression(node) {
        const { callee } = node;
        if (
          callee.type === "MemberExpression" &&
          callee.object.name === "Intl" &&
          callee.property.name === "NumberFormat"
        ) {
          context.report({ node, messageId: "shared" });
        }
      },
    };
  },
});

export default definePlugin({
  meta: { name: "mitroo" },
  rules: { "shared-number-format": sharedNumberFormat },
});
