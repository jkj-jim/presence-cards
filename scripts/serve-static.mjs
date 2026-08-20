/**
 * 本地预览 `npm run build:static` 的产物，并按 Surge.sh 的方式解析路径：
 * 精确文件 → `<path>.html` → `<path>/index.html` → 404.html。
 * 只用于验证静态导出，不参与生产部署。
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import process from "node:process";

const ROOT = path.resolve(process.cwd(), "dist/client");
const PORT = Number(process.env.PORT ?? 4173);

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".rsc": "text/x-component; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

async function resolveFile(pathname) {
  const clean = decodeURIComponent(pathname).replace(/\/+$/, "");
  const relative = clean === "" ? "index.html" : clean.replace(/^\/+/, "");
  const candidates =
    relative === "index.html"
      ? ["index.html"]
      : [relative, `${relative}.html`, path.join(relative, "index.html")];

  for (const candidate of candidates) {
    const filePath = path.join(ROOT, candidate);
    if (!filePath.startsWith(ROOT)) continue;
    try {
      const stats = await stat(filePath);
      if (stats.isFile()) return filePath;
    } catch {
      continue;
    }
  }

  return null;
}

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", `http://localhost:${PORT}`);
  const matched = await resolveFile(pathname);
  const filePath = matched ?? (await resolveFile("/404.html"));

  if (!filePath) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  response.writeHead(matched ? 200 : 404, {
    "content-type":
      MIME_TYPES[path.extname(filePath)] ?? "application/octet-stream",
  });
  createReadStream(filePath).pipe(response);
});

server.listen(PORT, () => {
  console.log(`静态预览: http://localhost:${PORT}/`);
});
