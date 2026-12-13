import js from "@eslint/js";
import ts from "typescript-eslint";

export default [
  { ignores: ["**/.next/**", "**/next-env.d.ts", "**/dist/**"] },
  js.configs.recommended,
  ...ts.configs.recommended,
];
