// The licences of the packages in a bundle, for the published extension:
// `node tools/notices.mjs <esbuild metafile> <out>`. Each package esbuild
// read from node_modules gets its name, version and licence text.

import fs from "node:fs";
import path from "node:path";

const [metafile, out] = process.argv.slice(2);
const inputs = Object.keys(JSON.parse(fs.readFileSync(metafile, "utf8")).inputs);
const roots = new Set();
for (const input of inputs) {
  const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (match) {
    roots.add(match[1]);
  }
}
const sections = [...roots].sort().map((root) => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const licence = fs.readdirSync(root).find((name) => /^licen[cs]e/i.test(name));
  if (!licence) {
    throw new Error(`${manifest.name} has no licence file`);
  }
  const text = fs.readFileSync(path.join(root, licence), "utf8").trim();
  return `${manifest.name} ${manifest.version} (${manifest.license})\n\n${text}`;
});
fs.writeFileSync(out, `${sections.join(`\n\n${"-".repeat(72)}\n\n`)}\n`);
fs.rmSync(metafile);
