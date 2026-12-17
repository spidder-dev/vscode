// The preview panel: the app, running under `spidder dev`, in a panel beside
// the code. The panel runs a server of its own, on a free port, so a
// `spidder dev` in a terminal is left alone; closing the panel stops it.

import { spawn, type ChildProcess } from "node:child_process";
import * as crypto from "node:crypto";
import * as net from "node:net";
import * as path from "node:path";
import * as vscode from "vscode";

import { devArgs, previewHtml, servingAddress, type PreviewState } from "./preview-page.ts";

/** What to serve: the folder to run in and the file to name, if any. */
export interface Target {
  cwd: string;
  args: string[];
}

/** How long `spidder dev` has to say where it serves. */
const START_TIMEOUT = 30_000;

/** The output kept to show if the server stops. */
const KEPT = 8_000;

interface Server {
  target: Target;
  process: ChildProcess;
  /** Where the editor reaches it: the server's own address, or a forwarded one. */
  url?: string;
  output: string;
  stopping: boolean;
}

export class Preview implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private server?: Server;
  private state?: PreviewState;
  private readonly log: vscode.OutputChannel;
  private readonly spidderFor: (folder: string) => string;
  private readonly started = new vscode.EventEmitter<PreviewState>();
  /** Fires each time the panel's state changes; for the tests. */
  readonly onDidChangeState = this.started.event;

  constructor(log: vscode.OutputChannel, spidderFor: (folder: string) => string) {
    this.log = log;
    this.spidderFor = spidderFor;
  }

  /** What the panel shows now, if it is open; for the tests. */
  get current(): (PreviewState & { cwd: string; args: string[]; pid?: number; output: string }) | undefined {
    if (!this.panel || !this.state || !this.server) {
      return undefined;
    }
    const { target, process } = this.server;
    const { output } = this.server;
    return { ...this.state, cwd: target.cwd, args: process.spawnargs.slice(1), pid: process.pid, output };
  }

  dispose(): void {
    this.stop();
    this.panel?.dispose();
    this.started.dispose();
  }

  /** `spidder: Open preview`: show `target`, starting its server if it is not the one running. */
  async open(target: Target): Promise<void> {
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel(
        "spidder.preview",
        "Preview",
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        { enableScripts: true, retainContextWhenHidden: true },
      );
      this.panel.iconPath = vscode.Uri.file(path.join(__dirname, "..", "images", "icon.png"));
      this.panel.onDidDispose(() => {
        this.panel = undefined;
        this.stop();
      });
      this.panel.webview.onDidReceiveMessage((message: { type?: string }) => this.received(message));
    } else {
      this.panel.reveal(undefined, true);
    }
    const same = this.server && !this.server.stopping && sameTarget(this.server.target, target);
    if (!same) {
      await this.start(target);
    }
  }

  private received(message: { type?: string }): void {
    if (message.type === "open" && this.server?.url) {
      vscode.env.openExternal(vscode.Uri.parse(this.server.url));
    } else if (message.type === "restart" && this.server) {
      this.start(this.server.target);
    }
  }

  private show(state: PreviewState): void {
    this.state = state;
    if (this.panel) {
      this.panel.title = state.title;
      this.panel.webview.html = previewHtml(state, crypto.randomBytes(16).toString("base64"));
    }
    this.started.fire(state);
  }

  private async start(target: Target): Promise<void> {
    this.stop();
    const title = `Preview: ${target.args[0] ?? path.basename(target.cwd)}`;
    this.show({ kind: "starting", title });
    const port = await freePort();
    // In a Codespace the editor reaches the server through a forwarded
    // address, which spidder dev answers only when told its name.
    const external = await vscode.env.asExternalUri(vscode.Uri.parse(`http://127.0.0.1:${port}/`));
    const host = external.authority.replace(/:\d+$/, "");
    const spidder = this.spidderFor(target.cwd);
    const args = devArgs(target.args, port, host);
    this.log.appendLine(`preview: ${spidder} ${args.join(" ")} (in ${target.cwd})`);
    const child = spawn(spidder, args, { cwd: target.cwd, windowsHide: true });
    const server: Server = { target, process: child, output: "", stopping: false };
    this.server = server;
    const timer = setTimeout(() => {
      if (!server.url && this.server === server) {
        this.stopped(server, "spidder dev did not start within 30 seconds.");
      }
    }, START_TIMEOUT);
    const keep = (chunk: Buffer) => {
      const text = chunk.toString();
      this.log.append(text);
      server.output = (server.output + text).slice(-KEPT);
      if (!server.url && servingAddress(server.output) && this.server === server) {
        clearTimeout(timer);
        server.url = external.toString(true);
        this.show({ kind: "running", title, url: server.url });
      }
    };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      const why =
        error.code === "ENOENT" || error.code === "EACCES"
          ? `Could not run \`${spidder}\`. Install spidder in your project's environment: \`pip install -U spidder\`, or set spidder.path.`
          : `Could not run \`${spidder}\`: ${error.message}`;
      this.stopped(server, why);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (!server.stopping) {
        this.stopped(server, `spidder dev stopped (exit status ${code ?? "none"}).`);
      }
    });
  }

  private stopped(server: Server, why: string): void {
    if (this.server !== server || server.stopping) {
      return;
    }
    server.stopping = true;
    server.process.kill();
    this.show({ kind: "stopped", title: this.state?.title ?? "Preview", why, output: server.output });
  }

  /** Stop the server, if one runs. */
  private stop(): void {
    const server = this.server;
    if (server && !server.stopping) {
      server.stopping = true;
      server.process.kill();
      this.log.appendLine("preview: stopped spidder dev");
    }
  }
}

function sameTarget(a: Target, b: Target): boolean {
  return a.cwd === b.cwd && a.args.join("\0") === b.args.join("\0");
}

/** A port nothing listens on now. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}
