// Tailwind classes in `className="..."`: completion, with each class's CSS,
// and the CSS on hover. Tailwind itself (dist/tailwind.js) answers, with
// spidder's theme and the app's accent, so what it offers is what spidder
// makes CSS for.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";

import { findApp, importsSpidder, setting } from "./app.ts";
import {
  classAfter,
  classBefore,
  cssOf,
  offer,
  pick,
  splitVariants,
  themeCss,
  type DesignSystem,
  type Offer,
} from "./classes.ts";

/** How far back to look for the `className=` the cursor is in. */
const LINES_BACK = 30;

interface Loaded {
  /** The CSS Tailwind was given. */
  css: string;
  design: DesignSystem;
  offer: Offer;
}

class ClassItem extends vscode.CompletionItem {
  /** The whole class, with its variants: `hover:bg-red-500`. */
  whole = "";
  /** The CSS theme it was offered for. */
  css = "";
}

export class Tailwind implements vscode.CompletionItemProvider<ClassItem>, vscode.HoverProvider, vscode.Disposable {
  /** By the CSS Tailwind is given, which differs only in the accent. */
  private readonly loaded = new Map<string, Promise<Loaded>>();
  private engine?: (css: string) => Promise<DesignSystem>;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly log: vscode.OutputChannel;
  private failed = false;

  constructor(log: vscode.OutputChannel) {
    this.log = log;
    const python = { language: "python", scheme: "file" };
    this.disposables.push(
      vscode.languages.registerCompletionItemProvider(python, this, '"', "'", " ", ":", "-", "/"),
      vscode.languages.registerHoverProvider(python, this),
    );
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  /** What Tailwind offers for `document`'s app, loading it the first time. */
  async offerFor(document: vscode.TextDocument): Promise<Loaded | undefined> {
    const app = findApp(document.fileName);
    let accent: string | undefined;
    if (app) {
      try {
        accent = setting(fs.readFileSync(path.join(app.root, "pyproject.toml"), "utf8"), "accent");
      } catch {
        // No pyproject.toml now: the default accent.
      }
    }
    const css = themeCss(accent);
    let loaded = this.loaded.get(css);
    if (!loaded) {
      loaded = this.load(css);
      this.loaded.set(css, loaded);
    }
    try {
      return await loaded;
    } catch (error) {
      this.loaded.delete(css);
      if (!this.failed) {
        this.failed = true;
        this.log.appendLine(`Tailwind did not load: ${error instanceof Error ? error.stack : error}`);
      }
      return undefined;
    }
  }

  private async load(css: string): Promise<Loaded> {
    const started = Date.now();
    if (!this.engine) {
      // Bundled on its own (see tailwind-engine.ts): read only when needed.
      const engine = require(path.join(__dirname, "tailwind.js")) as { load(css: string): Promise<DesignSystem> };
      this.engine = engine.load;
    }
    const design = await this.engine(css);
    const loaded = { css, design, offer: offer(design) };
    this.log.appendLine(`Tailwind: ${loaded.offer.classes.length} classes, ready in ${Date.now() - started} ms`);
    return loaded;
  }

  private wanted(document: vscode.TextDocument): boolean {
    return (
      vscode.workspace.getConfiguration("spidder", document.uri).get<boolean>("tailwind", true) &&
      (findApp(document.fileName) !== undefined || importsSpidder(document.getText()))
    );
  }

  /** The class being written at `position`, if it is in a `className` string. */
  private classAt(document: vscode.TextDocument, position: vscode.Position): string | undefined {
    const from = new vscode.Position(Math.max(0, position.line - LINES_BACK), 0);
    return classBefore(document.getText(new vscode.Range(from, position)));
  }

  async provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): Promise<vscode.CompletionList<ClassItem> | undefined> {
    const token = this.classAt(document, position);
    if (token === undefined || !this.wanted(document)) {
      return undefined;
    }
    const loaded = await this.offerFor(document);
    if (!loaded) {
      return undefined;
    }
    const { variants, utility } = splitVariants(token);
    const items: ClassItem[] = [];
    const css = loaded.css;
    const slash = utility.lastIndexOf("/");
    if (slash >= 0) {
      // After a `/`: the modifiers of the class before it, `50` in `bg-red-500/50`.
      const base = loaded.offer.byName.get(utility.slice(0, slash));
      const range = new vscode.Range(position.translate(0, -(utility.length - slash - 1)), position);
      for (const modifier of base?.modifiers ?? []) {
        const item = new ClassItem(modifier, vscode.CompletionItemKind.Constant);
        item.range = range;
        item.whole = `${variants}${base?.name}/${modifier}`;
        item.css = css;
        items.push(item);
      }
      return new vscode.CompletionList(items);
    }
    const range = new vscode.Range(position.translate(0, -utility.length), position);
    const picked = pick(loaded.offer, utility);
    for (const entry of picked.classes) {
      const item = new ClassItem(entry.name, entry.color ? vscode.CompletionItemKind.Color : vscode.CompletionItemKind.Constant);
      item.range = range;
      item.whole = variants + entry.name;
      item.css = css;
      if (entry.color) {
        // VS Code draws a swatch for a Color item whose documentation is a colour.
        item.documentation = entry.color;
      }
      if (entry.name.startsWith("-")) {
        item.sortText = `~${entry.name}`;
      }
      items.push(item);
    }
    for (const variant of picked.variants) {
      const item = new ClassItem(variant, vscode.CompletionItemKind.Keyword);
      item.range = range;
      item.sortText = `~~${variant}`;
      // After `hover:`, go on to the class.
      item.command = { command: "editor.action.triggerSuggest", title: "" };
      items.push(item);
    }
    // Not all of them: ask again as more is typed.
    return new vscode.CompletionList(items, !picked.complete);
  }

  async resolveCompletionItem(item: ClassItem): Promise<ClassItem> {
    if (!item.whole) {
      return item;
    }
    const loaded = await this.loaded.get(item.css)?.catch(() => undefined);
    const css = loaded && cssOf(loaded.design, item.whole);
    if (!css) {
      return item;
    }
    if (item.kind === vscode.CompletionItemKind.Color) {
      // The documentation is the swatch's colour: the CSS goes beside the name.
      item.detail = css.replace(/\s+/g, " ");
    } else {
      item.documentation = new vscode.MarkdownString().appendCodeblock(css, "css");
    }
    return item;
  }

  async provideHover(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | undefined> {
    const before = this.classAt(document, position);
    if (before === undefined || !this.wanted(document)) {
      return undefined;
    }
    const after = classAfter(document.lineAt(position.line).text.slice(position.character));
    const whole = before + after;
    if (!whole) {
      return undefined;
    }
    const loaded = await this.offerFor(document);
    const css = loaded && cssOf(loaded.design, whole);
    if (!css) {
      return undefined;
    }
    return new vscode.Hover(
      new vscode.MarkdownString().appendCodeblock(css, "css"),
      new vscode.Range(position.translate(0, -before.length), position.translate(0, after.length)),
    );
  }
}
