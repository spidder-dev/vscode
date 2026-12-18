// The entry of dist/language-client.js: VS Code's language client, bundled
// on its own so that it is read only when a project's spidder has
// `spidder lsp`, not each time VS Code starts.

import * as vscode from "vscode";
import {
  LanguageClient,
  RevealOutputChannelOn,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from "vscode-languageclient/node";

/** A running `spidder lsp`. */
export interface Running {
  stop(): Promise<void>;
}

/**
 * Start `spidder lsp` with `spidder`, for the Python files of `folder`: all
 * of them, below it too, with `app`, else only those in it; and all those
 * in `shared`, the folders outside an app that it imports from.
 */
export async function start(
  spidder: string,
  folder: string,
  app: boolean,
  shared: string[],
  output: vscode.OutputChannel,
): Promise<Running> {
  const server: ServerOptions = {
    command: spidder,
    args: ["lsp"],
    transport: TransportKind.stdio,
    options: { cwd: folder },
  };
  // The client hands each pattern to `vscode.languages.match`, which takes
  // a RelativePattern; its type says only a string, and a string glob would
  // read `[` or `{` in a folder's name as a pattern.
  const files = (where: string, glob: string) => ({
    scheme: "file",
    language: "python",
    pattern: new vscode.RelativePattern(vscode.Uri.file(where), glob) as unknown as string,
  });
  const client: LanguageClientOptions = {
    documentSelector: [files(folder, app ? "**/*.py" : "*.py"), ...shared.map((where) => files(where, "**/*.py"))],
    diagnosticCollectionName: "spidder",
    outputChannel: output,
    revealOutputChannelOn: RevealOutputChannelOn.Never,
  };
  const started = new LanguageClient("spidder", "spidder", server, client);
  try {
    await started.start();
  } catch (error) {
    await started.stop().catch(() => undefined);
    throw error;
  }
  return { stop: () => started.stop() };
}
