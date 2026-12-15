// Reading `spidder explain --json`, and the words shown above each
// component and value. Nothing here imports `vscode`.

/** One compiled write: what a value writes on the page, and where. */
export interface Wire {
  target: string;
  /** 1-based; null when the write has no place of its own. */
  line: number | null;
  /** 1-based, in characters. */
  column: number | null;
  /** When it is written, if that is limited: "in each row". */
  context: string | null;
}

/** Something that can change, and its wires. */
export interface Value {
  name: string;
  kind: string;
  detail: string | null;
  line: number | null;
  column: number | null;
  handler_reads: number;
  wires: Wire[];
}

export interface Component {
  name: string;
  line: number;
  column: number;
  values: Value[];
  static_elements: number;
  static_texts: number;
}

export interface Explained {
  version: 1;
  file: string;
  components: Component[];
}

/** The output was not `spidder explain --json`'s. */
export class NotExplained extends Error {}

/** `spidder explain --json`'s output, checked. */
export function parseExplained(stdout: string): Explained {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new NotExplained("not JSON");
  }
  const report = value as Partial<Explained> | null;
  if (typeof report !== "object" || report === null || report.version !== 1 || !Array.isArray(report.components)) {
    throw new NotExplained(`version ${JSON.stringify(report?.version)}`);
  }
  return report as Explained;
}

/** Whether `spidder explain` failed because it does not know `--json`: a spidder older than 0.13.0. */
export function noJsonOption(status: number | null, stderr: string): boolean {
  return status === 2 && /explain takes at most one component file|unknown option/.test(stderr);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Above a component: what in it can change, and what is built once. */
export function componentTitle(component: Component): string {
  const wires = component.values.reduce((sum, value) => sum + value.wires.length, 0);
  const built = component.static_elements + component.static_texts;
  if (component.values.length === 0) {
    return "No live values: built once, never written again";
  }
  const parts = [plural(component.values.length, "live value", "live values"), plural(wires, "wire", "wires")];
  if (built > 0) {
    parts.push(`${plural(built, "node", "nodes")} built once`);
  }
  return parts.join(" · ");
}

/** The longest a value's line gets before what it writes is cut short. */
const LONGEST = 100;

/** Above a value: what it writes when it changes. */
export function valueTitle(value: Value): string {
  if (value.wires.length === 0) {
    if (value.handler_reads > 0) {
      return `${value.name}: not on the page, only event handlers read it`;
    }
    return `${value.name}: ${value.kind === "prop" ? "not used" : "never read"}`;
  }
  // The same target twice, two spans' text, is named once with how many.
  const counts = new Map<string, number>();
  for (const wire of value.wires) {
    counts.set(wire.target, (counts.get(wire.target) ?? 0) + 1);
  }
  const targets = [...counts].map(([target, count]) => (count > 1 ? `${target} ×${count}` : target));
  const head = value.wires.length === 1 ? `${value.name} → ` : `${value.name} → ${value.wires.length} places: `;
  let title = head + targets[0];
  for (let i = 1; i < targets.length; i++) {
    const next = `${title}, ${targets[i]}`;
    if (next.length > LONGEST) {
      return `${title}, …`;
    }
    title = next;
  }
  return title;
}

/** Each wire on a line of its own, for a tooltip. */
export function valueTooltip(value: Value): string {
  const lines = value.wires.map((wire) => {
    const place = wire.line === null ? "" : `, line ${wire.line}`;
    const when = wire.context === null ? "" : ` (${wire.context})`;
    return `→ ${wire.target}${place}${when}`;
  });
  if (value.handler_reads > 0) {
    lines.push(`Read by ${plural(value.handler_reads, "event handler", "event handlers")}, which write nothing by themselves.`);
  }
  lines.push("When it changes, these are written and nothing else: no component runs again.");
  return lines.join("\n");
}

/**
 * Where line `line` (0-based) of the file as explained is now, in a file
 * edited since: the nearest line with the same text, or undefined if there
 * is none within reach.
 */
export function followLine(explained: string[], now: string[], line: number, reach = 200): number | undefined {
  const text = explained[line];
  if (text === undefined) {
    return undefined;
  }
  if (now[line] === text) {
    return line;
  }
  for (let distance = 1; distance <= reach; distance++) {
    if (now[line + distance] === text) {
      return line + distance;
    }
    if (line - distance >= 0 && now[line - distance] === text) {
      return line - distance;
    }
  }
  return undefined;
}
