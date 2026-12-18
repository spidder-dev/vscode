// `spidder lsp`, for errors as you type, when the project's spidder has it
// (0.14.0 on). With an older spidder, the extension checks when a file is
// opened or saved, as before.
//
// One server for each app, started with the app's own spidder, which sees
// only that app's files, and those of the folders it names in `paths`: a
// folder can hold apps with different spidders. Any other spidder file
// outside an app gets a server for its folder.

import * as path from "node:path";
import * as vscode from "vscode";

import { NotFound, run } from "./command.ts";
import type { Running } from "./language-client.ts";
import { olderThan, spidderVersion } from "./new-app.ts";

/** The first spidder with `spidder lsp`. */
export const LSP_SINCE = "0.14.0";

export class LanguageServers implements vscode.Disposable {
  /** What each server logs: one line per check. */
  readonly output = vscode.window.createOutputChannel("spidder language server");
  /** By folder: whether a server checks its files, once that is known. */
  private readonly routes = new Map<string, Promise<boolean>>();
  private readonly serving = new Set<string>();
  private readonly clients = new Map<string, Running>();
  /** By spidder command. */
  private readonly versions = new Map<string, Promise<string | undefined>>();
  /** One more each time every server is stopped. */
  private generation = 0;

  private readonly log: vscode.OutputChannel;
  private readonly spidderFor: (folder: string) => string;

  constructor(log: vscode.OutputChannel, spidderFor: (folder: string) => string) {
    this.log = log;
    this.spidderFor = spidderFor;
  }

  /**
   * Whether a language server checks the files of `folder` (an app's root,
   * with `app`, else the folder of a file outside any app), and of the
   * folders in `shared`, starting one if its spidder has `spidder lsp`.
   */
  serves(folder: string, app: boolean, shared: string[] = []): Promise<boolean> {
    let route = this.routes.get(folder);
    if (!route) {
      route = this.start(folder, app, shared, this.generation).catch((error) => {
        this.log.appendLine(`${folder}: ${error}`);
        return false;
      });
      this.routes.set(folder, route);
    }
    return route;
  }

  /** Whether a server is checking the files of `folder` now. */
  isServing(folder: string): boolean {
    return this.serving.has(folder);
  }

  /** Stop every server, so the next file opened starts them again. */
  async stopAll(): Promise<void> {
    const clients = [...this.clients.values()];
    this.generation += 1;
    this.routes.clear();
    this.serving.clear();
    this.clients.clear();
    this.versions.clear();
    await Promise.all(clients.map((client) => client.stop().catch(() => undefined)));
  }

  dispose(): void {
    void this.stopAll();
    this.output.dispose();
  }

  private async start(folder: string, app: boolean, shared: string[], generation: number): Promise<boolean> {
    const spidder = this.spidderFor(folder);
    const version = await this.version(spidder, folder);
    if (version === undefined || olderThan(version, LSP_SINCE)) {
      if (version !== undefined) {
        this.log.appendLine(
          `${folder}: spidder ${version} checks when a file is opened or saved; spidder ${LSP_SINCE} or later checks as you type (pip install -U spidder)`,
        );
      }
      return false;
    }
    // VS Code's language client, read only now that a spidder needs it.
    const client = require(path.join(__dirname, "language-client.js")) as typeof import("./language-client.ts");
    let started: Running;
    try {
      started = await client.start(spidder, folder, app, shared, this.output);
    } catch (error) {
      this.log.appendLine(`${folder}: spidder lsp did not start (${error}); checking when a file is opened or saved`);
      return false;
    }
    // Every server was stopped meanwhile, by a change of settings.
    if (generation !== this.generation) {
      await started.stop().catch(() => undefined);
      return false;
    }
    this.clients.set(folder, started);
    this.serving.add(folder);
    this.log.appendLine(`${folder}: spidder ${version} checks as you type (spidder lsp)`);
    return true;
  }

  private version(spidder: string, folder: string): Promise<string | undefined> {
    let version = this.versions.get(spidder);
    if (!version) {
      version = run(spidder, ["--version"], folder, 30_000).then(
        (ran) => (ran.status === 0 ? spidderVersion(ran.stdout) : undefined),
        // Not installed: the check on save says so.
        (error) => (error instanceof NotFound ? undefined : Promise.reject(error)),
      );
      this.versions.set(spidder, version);
    }
    return version;
  }
}
