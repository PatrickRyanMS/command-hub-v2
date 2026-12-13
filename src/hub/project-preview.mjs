import { createServer } from "node:http";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function isInside(root, target) {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * Manages safe, loopback-only static HTTP preview servers for enrolled projects (e.g. hub-world).
 * Zero shell execution; strictly confined to each project's realpath root.
 */
export function createProjectPreviewManager() {
  const running = new Map(); // projectId -> { server, url, port, startedAt }

  async function start(project) {
    if (!project?.localPath || !existsSync(project.localPath)) {
      throw new Error(`Project local path does not exist: ${project?.localPath || "(unset)"}`);
    }
    const existing = running.get(project.id);
    if (existing) {
      return { projectId: project.id, running: true, url: existing.url, port: existing.port, startedAt: existing.startedAt };
    }

    const root = realpathSync(resolve(project.localPath));
    const server = createServer((req, res) => {
      if (!["GET", "HEAD"].includes(req.method || "GET")) {
        res.writeHead(405);
        return res.end("Method not allowed");
      }
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      const relPath = decodeURIComponent(reqUrl.pathname === "/" ? "/index.html" : reqUrl.pathname).replace(/^\/+/, "");
      const candidate = resolve(root, relPath);
      if (!isInside(root, candidate) || !existsSync(candidate)) {
        res.writeHead(404);
        return res.end("Not found");
      }
      let realTarget;
      try {
        realTarget = realpathSync(candidate);
        const st = lstatSync(realTarget);
        if (!isInside(root, realTarget) || !st.isFile()) {
          res.writeHead(403);
          return res.end("Forbidden");
        }
      } catch {
        res.writeHead(404);
        return res.end("Not found");
      }
      const ext = extname(realTarget).toLowerCase();
      const content = readFileSync(realTarget);
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
        "Content-Length": content.byteLength,
      });
      res.end(req.method === "HEAD" ? undefined : content);
    });

    await new Promise((res, rej) => {
      server.once("error", rej);
      server.listen(0, "127.0.0.1", res);
    });
    const { port } = server.address();
    const entry = {
      server,
      port,
      url: `http://127.0.0.1:${port}/`,
      startedAt: new Date().toISOString(),
    };
    running.set(project.id, entry);
    return { projectId: project.id, running: true, url: entry.url, port: entry.port, startedAt: entry.startedAt };
  }

  async function stop(projectId) {
    const entry = running.get(projectId);
    running.delete(projectId);
    if (!entry) return { projectId, running: false };
    await new Promise((res) => entry.server.close(res));
    return { projectId, running: false };
  }

  function statusAll() {
    const out = {};
    for (const [id, entry] of running) {
      out[id] = { running: true, url: entry.url, port: entry.port, startedAt: entry.startedAt };
    }
    return out;
  }

  async function stopAll() {
    await Promise.all([...running.keys()].map((id) => stop(id)));
  }

  return { start, stop, statusAll, stopAll };
}
