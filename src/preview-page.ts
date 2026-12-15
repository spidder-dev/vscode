// The preview panel's page, and reading what `spidder dev` prints. Nothing
// here imports `vscode`.

/** The address in `spidder dev`'s first line: `serving app.py at http://127.0.0.1:8000/`. */
export function servingAddress(output: string): string | undefined {
  return /^serving .* at (http:\/\/\S+)$/m.exec(output)?.[1];
}

/** Whether a host name is this machine, which `spidder dev` answers without `--allow-host`. */
export function isLocalHost(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.$/, "");
  return name === "localhost" || name.endsWith(".localhost") || name === "127.0.0.1" || name === "[::1]" || name === "::1";
}

/**
 * The arguments of `spidder dev` for the preview: the app's own, on `port`,
 * answering `host` too when the editor reaches the server by another name
 * (a Codespace's forwarded address).
 */
export function devArgs(args: string[], port: number, host?: string): string[] {
  const all = ["dev", ...args, "--port", String(port)];
  if (host !== undefined && !isLocalHost(host)) {
    all.push("--allow-host", host);
  }
  return all;
}

/** The widths the preview can show the app at. */
export const WIDTHS = [
  { name: "Full", width: undefined },
  { name: "Tablet", width: 768 },
  { name: "Phone", width: 390 },
] as const;

export type PreviewState =
  | { kind: "starting"; title: string }
  | { kind: "running"; title: string; url: string }
  | { kind: "stopped"; title: string; why: string; output: string };

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** The page of the preview panel: the app in a frame, under a bar of buttons. */
export function previewHtml(state: PreviewState, nonce: string): string {
  const frameSource = state.kind === "running" ? new URL(state.url).origin : "'none'";
  const csp = [
    "default-src 'none'",
    `frame-src ${frameSource}`,
    "style-src 'unsafe-inline'",
    `script-src 'nonce-${nonce}'`,
  ].join("; ");
  let body: string;
  if (state.kind === "starting") {
    body = `<p class="note">Starting <code>spidder dev</code>…</p>`;
  } else if (state.kind === "stopped") {
    body = `<div class="note">
      <p>${escape(state.why)}</p>
      ${state.output.trim() ? `<pre>${escape(state.output.trim())}</pre>` : ""}
      <p><button data-send="restart">Start again</button></p>
    </div>`;
  } else {
    const widths = WIDTHS.map(
      (w, i) =>
        `<button class="width${i === 0 ? " on" : ""}" data-width="${w.width ?? ""}" title="${w.width ? `${w.width} pixels wide` : "As wide as the panel"}">${w.name}</button>`,
    ).join("");
    body = `<div class="bar">
      <button id="reload" title="Load the app again">↻ Reload</button>
      <span class="widths">${widths}</span>
      <span class="url" title="spidder dev, run by the preview">${escape(state.url)}</span>
      <button data-send="open" title="Open the app in your browser">Open in browser</button>
    </div>
    <div class="stage"><iframe id="app" src="${escape(state.url)}" title="${escape(state.title)}"></iframe></div>`;
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(state.title)}</title>
<style>
  html, body { height: 100%; margin: 0; padding: 0; }
  body { display: flex; flex-direction: column; background: var(--vscode-editor-background); color: var(--vscode-foreground); font: var(--vscode-font-size) var(--vscode-font-family); }
  .bar { display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-bottom: 1px solid var(--vscode-panel-border, transparent); flex: none; }
  .widths { display: inline-flex; gap: 2px; }
  .url { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--vscode-descriptionForeground); text-align: right; }
  button { font: inherit; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); border: none; border-radius: 2px; padding: 2px 8px; cursor: pointer; }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button.on { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
  button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
  .stage { flex: 1; min-height: 0; display: flex; justify-content: center; background: var(--vscode-sideBar-background, var(--vscode-editor-background)); }
  iframe { width: 100%; height: 100%; border: none; background: white; }
  .stage.narrow iframe { border-left: 1px solid var(--vscode-panel-border); border-right: 1px solid var(--vscode-panel-border); }
  .note { padding: 16px; }
  pre { white-space: pre-wrap; font-family: var(--vscode-editor-font-family); color: var(--vscode-errorForeground); }
</style>
</head>
<body>
${body}
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  for (const button of document.querySelectorAll("[data-send]")) {
    button.addEventListener("click", () => vscode.postMessage({ type: button.dataset.send }));
  }
  const app = document.getElementById("app");
  document.getElementById("reload")?.addEventListener("click", () => { app.src = app.src; });
  for (const button of document.querySelectorAll("button.width")) {
    button.addEventListener("click", () => {
      for (const other of document.querySelectorAll("button.width")) other.classList.toggle("on", other === button);
      const width = button.dataset.width;
      app.style.width = width ? width + "px" : "100%";
      app.parentElement.classList.toggle("narrow", Boolean(width));
    });
  }
</script>
</body>
</html>
`;
}
