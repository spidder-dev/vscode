// Tailwind's design system for a theme, made by Tailwind itself. Nothing
// here imports `vscode`; the unit tests load it from node_modules.

import { __unstable__loadDesignSystem } from "tailwindcss";

import type { DesignSystem } from "./classes.ts";

/**
 * The design system for `css` (`@import "tailwindcss";` and a theme), with
 * `index` the text of Tailwind's `index.css`, which the import stands for.
 */
export async function loadDesignSystem(index: string, css: string): Promise<DesignSystem> {
  const design = await __unstable__loadDesignSystem(css, {
    base: "/",
    async loadStylesheet(id) {
      if (id !== "tailwindcss") {
        throw new Error(`spidder's theme imports only tailwindcss, not ${id}`);
      }
      return { path: "/tailwindcss/index.css", base: "/tailwindcss", content: index };
    },
  });
  return design as unknown as DesignSystem;
}
