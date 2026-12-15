import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { test } from "node:test";

import {
  accentCss,
  classAfter,
  classBefore,
  cssOf,
  offer,
  pick,
  splitVariants,
  TAILWIND_VERSION,
  themeCss,
  toHex,
} from "../../src/classes.ts";
import { loadDesignSystem } from "../../src/tailwind-load.ts";

const require = createRequire(import.meta.url);
const tailwind = path.dirname(require.resolve("tailwindcss/package.json"));
const design = (accent?: string) =>
  loadDesignSystem(fs.readFileSync(path.join(tailwind, "index.css"), "utf8"), themeCss(accent));

test("a class is completed only in a string given to className", () => {
  assert.equal(classBefore('div(className="'), "");
  assert.equal(classBefore('div(className="flex gap-2 bg-re'), "bg-re");
  assert.equal(classBefore("div(className='p-4 "), "");
  assert.equal(classBefore('div("hi", className = "md:hover:bg-'), "md:hover:bg-");
  assert.equal(classBefore('Button("Save", className="bg-emerald-600 rounded-'), "rounded-");
  // Any string of the value: either side of a conditional, or one added on.
  assert.equal(classBefore('p(className="text-sm" if small else "text-'), "text-");
  assert.equal(classBefore('p(className="px-4 " + ("font-bold" if on else "font-'), "font-");
  assert.equal(classBefore('p(\n    "hi",\n    className=(\n        "grid "\n        "gap-'), "gap-");
  // An f-string: in its text, not in its braces.
  assert.equal(classBefore('p(className=f"p-4 {extra} m-'), "m-");
  assert.equal(classBefore('p(className=f"p-4 {extra'), undefined);
  assert.equal(classBefore('p(className="""\n    grid gap-'), "gap-");
  // Not in one.
  assert.equal(classBefore('p("bg-'), undefined);
  assert.equal(classBefore('p(className="p-4", title="bg-'), undefined);
  assert.equal(classBefore('p(className="p-4"), span("bg-'), undefined);
  assert.equal(classBefore('p(className="p-4")\n    label = "bg-'), undefined);
  assert.equal(classBefore('p(className=name, title="'), undefined);
  assert.equal(classBefore('p(className="p-4" # a comment "'), undefined);
  assert.equal(classBefore('p(className="p-4 \\" bg-'), "bg-");
  assert.equal(classBefore('if className == "p-'), undefined);
});

test("the rest of a class runs to a space or the end of the string", () => {
  assert.equal(classAfter('-500 p-4"'), "-500");
  assert.equal(classAfter('"'), "");
  assert.equal(classAfter("x{y}"), "x");
});

test("variants are split off a class, but not at a colon in brackets", () => {
  assert.deepEqual(splitVariants("md:hover:bg-red-500"), { variants: "md:hover:", utility: "bg-red-500" });
  assert.deepEqual(splitVariants("bg-"), { variants: "", utility: "bg-" });
  assert.deepEqual(splitVariants("[&:hover]:bg-"), { variants: "[&:hover]:", utility: "bg-" });
  assert.deepEqual(splitVariants("bg-[url(a:b)]"), { variants: "", utility: "bg-[url(a:b)]" });
});

test("the accent is read as spidder reads it", () => {
  assert.equal(accentCss("blue-600"), "var(--color-blue-600)");
  assert.equal(accentCss("#2563eb"), "#2563eb");
  assert.equal(accentCss("oklch(55% 0.2 260)"), "oklch(55% 0.2 260)");
  assert.equal(accentCss("red; } body { x"), undefined);
  assert.equal(accentCss(""), undefined);
  assert.match(themeCss("blue-600"), /--color-accent: var\(--color-blue-600\);\n\}\n$/);
  assert.doesNotMatch(themeCss("red; }"), /red; }/);
});

test("colours become hex for the swatch", () => {
  // Tailwind 4's own hex for red-500 and blue-600.
  assert.equal(toHex("oklch(63.7% 0.237 25.331)"), "#fb2c36");
  assert.equal(toHex("oklch(54.6% 0.245 262.881)"), "#155dfc");
  assert.equal(toHex("#abc"), "#aabbcc");
  assert.equal(toHex("rgb(37 99 235)"), "#2563eb");
  assert.equal(toHex("white"), "#ffffff");
  assert.equal(toHex("color-mix(in oklab, red 50%, white)"), undefined);
});

test("Tailwind offers its classes and spidder's, with their colours and variants", async () => {
  assert.equal(require("tailwindcss/package.json").version, TAILWIND_VERSION);
  const offered = offer(await design());
  assert.ok(offered.classes.length > 20_000, `${offered.classes.length} classes`);
  assert.equal(offered.byName.get("bg-red-500")?.color, "#fb2c36");
  assert.ok(offered.byName.get("bg-red-500")?.modifiers.includes("50"));
  assert.equal(offered.byName.get("px-4")?.color, undefined);
  // spidder's theme: the accent, near-black by default, and spidder.ui's animations.
  assert.equal(offered.byName.get("text-accent")?.color, "#18181b");
  assert.ok(offered.byName.has("bg-accent-soft"));
  assert.ok(offered.byName.has("animate-spidder-dots"));
  for (const variant of ["hover:", "md:", "dark:", "group-hover:", "max-md:", "@sm:", "aria-checked:"]) {
    assert.ok(offered.variants.includes(variant), variant);
  }
  // The app's accent.
  assert.equal(offer(await design("blue-600")).byName.get("bg-accent")?.color, "#155dfc");
});

test("a class's CSS comes with the theme values it uses", async () => {
  const system = await design();
  assert.equal(cssOf(system, "px-4"), ".px-4 {\n  padding-inline: calc(var(--spacing) * 4);\n}\n/* --spacing: 0.25rem */");
  assert.match(cssOf(system, "md:hover:bg-red-500/50") ?? "", /@media \(width >= 48rem\)[\s\S]*color-mix\(in oklab, var\(--color-red-500\) 50%/);
  assert.match(cssOf(system, "md:hover:bg-red-500/50") ?? "", /\/\* --color-red-500: oklch\(63.7% 0.237 25.331\) \*\//);
  assert.equal(cssOf(system, "not-a-class"), undefined);
});

test("a completion offers the best matches first, and at most a thousand", async () => {
  const offered = offer(await design());
  const all = pick(offered, "");
  assert.equal(all.classes.length, 1000);
  assert.equal(all.complete, false);
  assert.equal(all.variants.length, offered.variants.length);
  assert.ok(!all.classes.some((entry) => entry.name.startsWith("-")), "no negative classes first");
  assert.ok(pick(offered, "-m").classes[0].name.startsWith("-m"));
  const red = pick(offered, "bg-re");
  assert.equal(red.classes[0].name.startsWith("bg-re"), true);
  assert.ok(red.classes.some((entry) => entry.name === "bg-red-500"));
  // Letters in order match too, after those that hold what was typed.
  const loose = pick(offered, "bgr5", 1_000_000);
  assert.ok(loose.classes.some((entry) => entry.name === "bg-red-500"));
  assert.ok(loose.complete);
  assert.deepEqual(pick(offered, "hov").variants.slice(0, 1), ["hover:"]);
  assert.deepEqual(pick(offered, "zzzz"), { classes: [], variants: [], complete: true });
});
