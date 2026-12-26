// Serves the built ./out on localhost the way the live host does: clean addresses
// (/en/quote is out/en/quote.html), the redirects in vercel.json, and 404.html with status 404.
// It is strict on purpose: /en/quote/ or /en/quote.html is a 404 here, so links must use the clean form.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "out");
if (!existsSync(join(out, "404.html"))) {
  console.error("No built site in ./out. Run `npm run build` first.");
  process.exit(1);
}
const { redirects = [] } = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));

const types = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
};

function findFile(path) {
  if (path.endsWith("/") || path.endsWith(".html")) return;
  return [join(out, path), join(out, `${path}.html`)].find(
    (file) => file.startsWith(out + sep) && statSync(file, { throwIfNoEntry: false })?.isFile(),
  );
}

createServer((req, res) => {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return res.writeHead(400).end();
  }
  const redirect = redirects.find((r) => r.source === path);
  if (redirect) {
    return res.writeHead(redirect.permanent ? 308 : 307, { Location: redirect.destination }).end();
  }
  const file = findFile(path);
  const body = file ?? join(out, "404.html");
  res.writeHead(file ? 200 : 404, { "Content-Type": types[extname(body)] ?? "application/octet-stream" });
  res.end(readFileSync(body));
}).listen(Number(process.env.PORT), "127.0.0.1");
