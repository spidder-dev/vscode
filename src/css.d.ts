// esbuild bundles a .css file as its text (`--loader:.css=text`).
declare module "*.css" {
  const text: string;
  export default text;
}
