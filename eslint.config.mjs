import { defineConfig } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import globals from "globals";

export default defineConfig([
  ...nextVitals,
  {
    ignores: [
      "out/**",
      ".next/**",
      "coverage/**",
      "node_modules/**",
      ".wrangler/**",
      ".screenshots/**",
      ".pathlab-local/**",
      ".trae/**",
      ".zcode/**",
      ".workbuddy/**",
      ".uploads/**",
      "public/**",
      "assets/**",
      "docs/**",
      "data/**",
      "migrations/**",
      "work/**",
      "demo/**",
    ],
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    rules: {
      // 静态导出下，首页与 Logo 使用整页刷新来重置工作台状态。
      "@next/next/no-html-link-for-pages": "off",
      // React Compiler 规则尚未纳入迁移范围，暂以经典 Hooks 规则为门禁。
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react-hooks/immutability": "off",
      "react-hooks/preserve-manual-memoization": "off",
      "react-hooks/purity": "off",
    },
  },
]);
