// Tailwind classes in `className="..."`: where the cursor is in one, and
// what Tailwind says about them.
//
// Nothing here imports `vscode` or Tailwind itself: Tailwind's design system
// is passed in, so this is tested with plain Node against the real one.

/** What the extension uses of Tailwind's design system (Tailwind 4). */
export interface DesignSystem {
  getClassList(): [string, { modifiers: string[] }][];
  getVariants(): { name: string; values: string[]; hasDash: boolean; isArbitrary: boolean }[];
  candidatesToCss(classes: string[]): (string | null)[];
  theme: { namespace(namespace: string): Map<string | null, string> };
}

/**
 * The Tailwind version spidder builds with (`VERSION` in the compiler's
 * `src/cli/tailwind.rs`). package.json pins `tailwindcss` to the same one,
 * so a class offered here is one spidder makes CSS for.
 */
export const TAILWIND_VERSION = "4.3.5";

/**
 * The theme spidder gives Tailwind: `THEME` in the compiler's
 * `src/cli/tailwind.rs`, as far as it adds classes (the accent colours and
 * spidder.ui's animations). Keep the two the same.
 */
export const SPIDDER_THEME = `@theme {
  --color-accent: oklch(21% 0.006 285.885);
  --color-accent-light: color-mix(in oklab, var(--color-accent) 82%, white);
  --color-accent-strong: color-mix(in oklab, var(--color-accent) 80%, black);
  --color-accent-soft: color-mix(in oklab, var(--color-accent) 7%, white);
  --color-accent-ink: var(--color-accent);
  --color-accent-contrast: white;
  --animate-spidder-dots: spidder-dots 1.2s ease-in-out infinite;
  --animate-spidder-beam: spidder-beam 4s linear infinite;
  --animate-spidder-shimmer: spidder-shimmer 1.8s ease-in-out infinite;
}
`;

/**
 * The CSS for `accent` under `[tool.spidder]`, as spidder reads it: a
 * Tailwind colour name (`blue-600`) or a CSS colour. Anything else spidder
 * refuses (and uses the default), so it gives undefined here.
 */
export function accentCss(value: string): string | undefined {
  const dash = value.indexOf("-");
  const hue = value.slice(0, dash);
  const shade = value.slice(dash + 1);
  if (dash > 0 && /^[a-z]+$/.test(hue) && /^(50|[1-9]00|950)$/.test(shade)) {
    return `var(--color-${value})`;
  }
  return value !== "" && /^[A-Za-z0-9 #%.,()/-]+$/.test(value) ? value : undefined;
}

/** The CSS Tailwind is given for an app whose accent is `accent`. */
export function themeCss(accent: string | undefined): string {
  const css = accent === undefined ? undefined : accentCss(accent);
  return `@import "tailwindcss";\n${SPIDDER_THEME}${css ? `@theme {\n  --color-accent: ${css};\n}\n` : ""}`;
}

/**
 * The class being written at the end of `before`, the text of a file up
 * to the cursor, if the cursor is in a string given to `className=`:
 * `"bg-red-500 hov"` gives `hov`, and a space just typed gives "". The
 * string may be any part of the value: `"a" if on else "b"` and
 * `"a " + extra` count. Outside one, or in the `{}` of an f-string, it is
 * undefined.
 */
export function classBefore(before: string): string | undefined {
  const keyword = /\bclassName\s*=(?!=)\s*/g;
  let start = -1;
  for (let match = keyword.exec(before); match; match = keyword.exec(before)) {
    start = match.index + match[0].length;
  }
  if (start < 0) {
    return undefined;
  }
  let depth = 0;
  // In a string: its quote, whether it is an f-string, and where its text starts.
  let quote = "";
  let fString = false;
  let braces = 0;
  let textStart = 0;
  for (let i = start; i < before.length; i++) {
    const c = before[i];
    if (quote) {
      if (c === "\\") {
        i++;
      } else if (fString && c === "{") {
        if (before[i + 1] === "{" && braces === 0) {
          i++;
        } else {
          braces++;
        }
      } else if (fString && c === "}" && braces > 0) {
        braces--;
      } else if (braces === 0 && before.startsWith(quote, i)) {
        i += quote.length - 1;
        quote = "";
      } else if (braces === 0 && c === "\n" && quote.length === 1) {
        return undefined;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      const prefix = /[A-Za-z]*$/.exec(before.slice(start, i))?.[0] ?? "";
      fString = /f/i.test(prefix);
      quote = before.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      i += quote.length - 1;
      textStart = i + 1;
      braces = 0;
    } else if (c === "#") {
      const end = before.indexOf("\n", i);
      if (end < 0) {
        return undefined;
      }
      i = end;
    } else if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth < 0) {
        return undefined;
      }
    } else if (c === "," && depth === 0) {
      return undefined;
    }
  }
  if (!quote || braces > 0) {
    return undefined;
  }
  return /[^\s{}]*$/.exec(before.slice(textStart))?.[0] ?? "";
}

/** The rest of a class from the cursor on, in `after`: `-500 p-4"` gives `-500`. */
export function classAfter(after: string): string {
  return /^[^\s"'{}]*/.exec(after)?.[0] ?? "";
}

/**
 * A class split into its variants and the utility: `md:hover:bg-red-500`
 * is `md:hover:` and `bg-red-500`. A `:` in brackets (`[&:hover]:`) does
 * not split.
 */
export function splitVariants(token: string): { variants: string; utility: string } {
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === "[" || c === "(") {
      depth++;
    } else if (c === "]" || c === ")") {
      depth = Math.max(0, depth - 1);
    } else if (c === ":" && depth === 0) {
      cut = i + 1;
    }
  }
  return { variants: token.slice(0, cut), utility: token.slice(cut) };
}

/** One class Tailwind offers, and the colour it sets, if it is one. */
export interface ClassName {
  name: string;
  /** What may follow a `/`: `50` in `bg-red-500/50`. */
  modifiers: string[];
  /** The colour as `#rrggbb`, when the class sets a theme colour Tailwind defines as one. */
  color?: string;
}

/** What the completion offers: every class, and every variant as `hover:`. */
export interface Offer {
  classes: ClassName[];
  byName: Map<string, ClassName>;
  variants: string[];
}

export function offer(design: DesignSystem): Offer {
  const colors = design.theme.namespace("--color");
  const hex = new Map<string, string>();
  const resolve = (value: string, seen = 0): string | undefined => {
    const reference = /^var\(--color-([\w.-]+)\)$/.exec(value.trim());
    if (reference) {
      const next = colors.get(reference[1]);
      return next === undefined || seen > 8 ? undefined : resolve(next, seen + 1);
    }
    return toHex(value);
  };
  for (const [key, value] of colors) {
    const color = key === null ? undefined : resolve(value);
    if (key !== null && color) {
      hex.set(key, color);
    }
  }
  const classes: ClassName[] = [];
  const byName = new Map<string, ClassName>();
  for (const [name, { modifiers }] of design.getClassList()) {
    const entry: ClassName = { name, modifiers };
    // `bg-accent-soft` sets the colour `accent-soft`: the longest ending that is one.
    for (let dash = name.indexOf("-", 1); dash > 0; dash = name.indexOf("-", dash + 1)) {
      const color = hex.get(name.slice(dash + 1));
      if (color) {
        entry.color = color;
        break;
      }
    }
    classes.push(entry);
    byName.set(name, entry);
  }
  const variants: string[] = [];
  for (const variant of design.getVariants()) {
    if (variant.values.length > 0) {
      for (const value of variant.values) {
        variants.push(`${variant.name}${variant.hasDash ? "-" : ""}${value}:`);
      }
    } else if (!variant.isArbitrary) {
      variants.push(`${variant.name}:`);
    }
  }
  return { classes, byName, variants };
}

/** How many classes one completion offers; typing more asks again. */
export const LIMIT = 1000;

/**
 * The classes and variants worth offering for `typed`, the start of a
 * utility: those with its letters in order, as VS Code matches them, best
 * first (starting with it, then holding it, then the rest; negative
 * classes after the others), at most
 * `limit` classes. Sending all 24,000 each time takes a third of a second.
 */
export function pick(
  offered: Offer,
  typed: string,
  limit = LIMIT,
): { classes: ClassName[]; variants: string[]; complete: boolean } {
  const want = typed.toLowerCase();
  const rank = (label: string): number => {
    if (label.startsWith(want)) {
      return 0;
    }
    if (label.includes(want)) {
      return 1;
    }
    let at = 0;
    for (const c of label) {
      if (c === want[at]) {
        at++;
        if (at === want.length) {
          return 2;
        }
      }
    }
    return 3;
  };
  // Negative classes (`-mt-4`) after the rest, unless a `-` is typed first.
  const ranked: ClassName[][] = [[], [], [], [], [], []];
  for (const entry of offered.classes) {
    const r = rank(entry.name);
    if (r < 3) {
      ranked[entry.name.startsWith("-") && !want.startsWith("-") ? r + 3 : r].push(entry);
    }
  }
  const all = ranked.flat();
  return {
    classes: all.slice(0, limit),
    variants: offered.variants
      .map((variant) => ({ variant, r: rank(variant) }))
      .filter(({ r }) => r < 3)
      .sort((a, b) => a.r - b.r)
      .map(({ variant }) => variant),
    complete: all.length <= limit,
  };
}

/**
 * The CSS of `token` as Tailwind writes it, with the theme values it uses
 * after it (`--spacing: 0.25rem`), or undefined if it is not a class.
 */
export function cssOf(design: DesignSystem, token: string): string | undefined {
  const [css] = design.candidatesToCss([token]);
  if (!css) {
    return undefined;
  }
  const used = new Map<string, string>();
  for (const [, name] of css.matchAll(/var\(--([\w-]+)/g)) {
    const dash = name.indexOf("-");
    const namespace = dash < 0 ? name : name.slice(0, dash);
    const value = design.theme.namespace(`--${namespace}`).get(dash < 0 ? null : name.slice(dash + 1));
    if (value !== undefined) {
      used.set(name, value);
    }
  }
  const values = [...used].map(([name, value]) => `/* --${name}: ${value} */`);
  return [css.trimEnd(), ...values].join("\n");
}

/** A CSS colour as `#rrggbb`: hex, `rgb()`, or `oklch()` as Tailwind writes its palette. */
export function toHex(css: string): string | undefined {
  const value = css.trim().toLowerCase();
  if (value === "white") {
    return "#ffffff";
  }
  if (value === "black") {
    return "#000000";
  }
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value);
  if (short) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  }
  if (/^#[0-9a-f]{6}$/.test(value)) {
    return value;
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(value);
  if (rgb) {
    return hexOf([1, 2, 3].map((i) => Number(rgb[i]) / 255));
  }
  const oklch = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/.exec(value);
  if (!oklch) {
    return undefined;
  }
  const l = Number(oklch[1]) / (oklch[2] ? 100 : 1);
  const c = Number(oklch[3]);
  const h = (Number(oklch[4]) * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return hexOf(linear.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)));
}

function hexOf(channels: number[]): string {
  const byte = (x: number) =>
    Math.round(Math.min(1, Math.max(0, x)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${channels.map(byte).join("")}`;
}
