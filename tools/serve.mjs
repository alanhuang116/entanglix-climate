// Static preview server for the exported site (out/), with HTTP Range support so the hero video can seek.
// Usage: node tools/serve.mjs [port] [dir]        ->  http://localhost:8790/
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2] || 8790);
const root = path.resolve(process.argv[3] || path.join(here, "..", "out"));
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon",
  ".mp4": "video/mp4", ".webm": "video/webm", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};

// Close the file when the browser goes away mid-download (a video being scrubbed, a closed tab). An open handle
// would otherwise keep the file locked on Windows, and the next build could not clear out/.
const send = (stream, res) => {
  res.on("close", () => stream.destroy());
  stream.on("error", () => res.destroy());
  stream.pipe(res);
};

http
  .createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (rel.endsWith("/")) rel += "index.html";
    let file = path.join(root, rel);
    if (!file.startsWith(root)) return res.writeHead(403).end();
    if (!fs.existsSync(file) && fs.existsSync(`${file}.html`)) file += ".html";
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end("not found");
    const size = fs.statSync(file).size;
    const head = { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": "no-cache" };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (m) {
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      res.writeHead(206, { ...head, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
      return send(fs.createReadStream(file, { start, end }), res);
    }
    res.writeHead(200, { ...head, "Content-Length": size });
    send(fs.createReadStream(file), res);
  })
  .listen(port, "127.0.0.1", () => console.log(`Serving ${root} at http://localhost:${port}/`));
