// The entry of dist/tailwind.js: Tailwind, bundled on its own so that it is
// read only when a className is first completed, not when VS Code starts.

import index from "tailwindcss/index.css";

import type { DesignSystem } from "./classes.ts";
import { loadDesignSystem } from "./tailwind-load.ts";

export function load(css: string): Promise<DesignSystem> {
  return loadDesignSystem(index, css);
}
