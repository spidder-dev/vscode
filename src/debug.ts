// `spidder: Debug app`: the app in a browser under VS Code's JavaScript
// debugger, so a breakpoint on a line of its Python stops there. A
// `spidder dev` of its own serves the app, with source maps, on a free port,
// so one in a terminal is left alone; it stops when the debugging does.

import { spawn, type ChildProcess } from "node:child_process";
import * as path from "node:path";
import * as vscode from "vscode";

import { run } from "./command.ts";
import { olderThan, spidderVersion } from "./new-app.ts";
import { devArgs, servingAddress } from "./preview-page.ts";
import { freePort, type Target } from "./preview.ts";

/** How long `spidder dev` has to say where it serves. */
const START_TIMEOUT = 30_000;

/** The output kept to show if the server stops. */
const KEPT = 8_000;

/**
 * The first spidder whose source maps send a breakpoint in a lambda, a
 * computed value or a lifetime function to where it runs.
 */
export const BREAKPOINTS_SINCE = "0.15.0";

/** The key, in a debug session's configuration, naming the server it started. */
const SERVER = "spidderServer";

interface Server {
  process: ChildProcess;
  url: string;
  /** The session debugging it, once it has started. */
  session?: vscode.DebugSession;
  output: string;
  stopping: boolean;
}

export class Debugging implements vscode.Disposable {
  private readonly servers = new Map<string, Server>();
  private readonly listeners: vscode.Disposable[];
  private readonly log: vscode.OutputChannel;
  private readonly spidderFor: (folder: string) => string;
  private made = 0;

  constructor(log: vscode.OutputChannel, spidderFor: (folder: string) => string) {
    this.log = log;
    this.spidderFor = spidderFor;
    this.listeners = [
      vscode.debug.onDidStartDebugSession((session) => {
        const server = this.servers.get(session.configuration[SERVER]);
        if (server && !server.session) {
          server.session = session;
        }
      }),
      vscode.debug.onDidTerminateDebugSession((session) => {
        const id = session.configuration[SERVER];
        if (this.servers.get(id)?.session === session) {
          this.stop(id);
        }
      }),
    ];
  }

  /** The servers running now, with their addresses; for the tests. */
  get running(): { pid?: number; url: string }[] {
    return [...this.servers.values()].map((server) => ({ pid: server.process.pid, url: server.url }));
  }

  dispose(): void {
    for (const id of [...this.servers.keys()]) {
      this.stop(id);
    }
    for (const listener of this.listeners) {
      listener.dispose();
    }
  }

  /**
   * Serve `target` and open it in a browser under the debugger. `served` is
   * the folder the server serves at `/`, where the debugger finds the
   * Python files the source maps name.
   */
  async start(target: Target, served: string): Promise<boolean> {
    const name = target.args[0] ?? path.basename(target.cwd);
    const spidder = this.spidderFor(target.cwd);
    // An older spidder still debugs; say what it does not do.
    const version = await run(spidder, ["--version"], target.cwd, 30_000).then(
      (ran) => (ran.status === 0 ? spidderVersion(ran.stdout) : undefined),
      () => undefined,
    );
    if (version !== undefined && olderThan(version, BREAKPOINTS_SINCE)) {
      const note = `spidder ${version}: a breakpoint in a lambda, a computed value or on_mount stops when the page is built, not when it runs. spidder ${BREAKPOINTS_SINCE} or later stops where it runs (pip install -U spidder).`;
      this.log.appendLine(`debug: ${note}`);
      vscode.window.showInformationMessage(`spidder: ${note}`);
    }
    const args = devArgs(target.args, await freePort());
    this.log.appendLine(`debug: ${spidder} ${args.join(" ")} (in ${target.cwd})`);
    const child = spawn(spidder, args, { cwd: target.cwd, windowsHide: true });
    const started = await serving(child, (text) => this.log.append(text));
    if ("why" in started) {
      child.kill();
      const why = started.why.replace("{spidder}", spidder);
      this.log.appendLine(`debug: ${why}`);
      vscode.window.showErrorMessage(`spidder: ${why}`, "Show output").then((choice) => {
        if (choice) {
          this.log.show(true);
        }
      });
      return false;
    }

    const id = String(++this.made);
    const server: Server = { process: child, url: started.url, output: started.output, stopping: false };
    this.servers.set(id, server);
    const keep = (chunk: Buffer) => {
      const text = chunk.toString();
      this.log.append(text);
      server.output = (server.output + text).slice(-KEPT);
    };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    child.on("exit", (code) => {
      if (server.stopping) {
        return;
      }
      this.servers.delete(id);
      this.log.appendLine(`debug: spidder dev stopped (exit status ${code ?? "none"})`);
      vscode.window.showWarningMessage(`spidder: the app's server stopped (exit status ${code ?? "none"}), so the debugging did.`);
      if (server.session) {
        vscode.debug.stopDebugging(server.session);
      }
    });

    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(target.cwd));
    const launched = await vscode.debug.startDebugging(folder, {
      type: "chrome",
      request: "launch",
      name: `spidder: ${name}`,
      url: started.url,
      webRoot: served,
      // How long to wait for the browser to open the app: a first start,
      // with a new profile, can take more than the debugger's 10 seconds,
      // and on a slow machine more than 30 (timed on GitHub's runners).
      timeout: 60_000,
      [SERVER]: id,
    });
    if (!launched) {
      this.stop(id);
    }
    return launched;
  }

  private stop(id: string): void {
    const server = this.servers.get(id);
    if (!server) {
      return;
    }
    this.servers.delete(id);
    server.stopping = true;
    server.process.kill();
    this.log.appendLine("debug: stopped spidder dev");
  }
}

/** Wait for `child`, a `spidder dev`, to say where it serves, or to fail. */
function serving(
  child: ChildProcess,
  log: (text: string) => void,
): Promise<{ url: string; output: string } | { why: string }> {
  return new Promise((resolve) => {
    let output = "";
    const done = (result: { url: string; output: string } | { why: string }) => {
      clearTimeout(timer);
      child.stdout?.off("data", keep);
      child.stderr?.off("data", keep);
      child.off("error", failed);
      child.off("exit", exited);
      resolve(result);
    };
    const keep = (chunk: Buffer) => {
      const text = chunk.toString();
      log(text);
      output = (output + text).slice(-KEPT);
      const url = servingAddress(output);
      if (url) {
        done({ url, output });
      }
    };
    const failed = (error: NodeJS.ErrnoException) =>
      done({
        why:
          error.code === "ENOENT" || error.code === "EACCES"
            ? "Could not run `{spidder}`. Install spidder in your project's environment: `pip install -U spidder`, or set spidder.path."
            : `Could not run \`{spidder}\`: ${error.message}`,
      });
    const exited = (code: number | null) =>
      done({ why: `spidder dev stopped before it served the app (exit status ${code ?? "none"}). See the output for why.` });
    const timer = setTimeout(() => done({ why: "spidder dev did not start within 30 seconds." }), START_TIMEOUT);
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    child.on("error", failed);
    child.on("exit", exited);
  });
}
