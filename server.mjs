import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number.parseInt(process.env.PORT ?? "3000", 10);

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function jsonResponse(response, statusCode, body) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body, null, 2));
}

function methodAllowed(request, response) {
  if (request.method === "GET" || request.method === "HEAD") {
    return true;
  }

  response.writeHead(405, {
    Allow: "GET, HEAD",
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify({ error: "Method not allowed" }));
  return false;
}

function assertArrayPayload(filename, payload) {
  if (!Array.isArray(payload)) {
    throw new Error(`${filename} must contain a JSON array.`);
  }
}

async function readJsonFile(filename) {
  try {
    const raw = await readFile(join(ROOT_DIR, filename), "utf8");
    const payload = JSON.parse(raw);
    assertArrayPayload(filename, payload);
    return payload;
  } catch (error) {
    throw new Error(
      `Could not load ${filename}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function resolveStaticPath(pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const safePath = normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const absolutePath = resolve(join(ROOT_DIR, safePath));

  if (!absolutePath.startsWith(resolve(ROOT_DIR))) {
    throw Object.assign(new Error("Forbidden"), { statusCode: 403 });
  }

  return absolutePath;
}

async function serveStaticFile(pathname, response) {
  const absolutePath = resolveStaticPath(pathname);
  const extension = extname(absolutePath);
  const contentType = contentTypes[extension] ?? "application/octet-stream";
  const content = await readFile(absolutePath);

  response.writeHead(200, {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });
  response.end(content);
}

async function handleRequest(request, response) {
  try {
    if (!methodAllowed(request, response)) {
      return;
    }

    const url = new URL(request.url ?? "/", `http://${request.headers.host}`);

    if (url.pathname === "/api/health") {
      jsonResponse(response, 200, { ok: true, service: "edubba-clone-module2" });
      return;
    }

    if (url.pathname === "/api/medications") {
      jsonResponse(response, 200, await readJsonFile("medications.json"));
      return;
    }

    if (url.pathname === "/api/diagnoses") {
      jsonResponse(response, 200, await readJsonFile("diagnoses.json"));
      return;
    }

    await serveStaticFile(url.pathname, response);
  } catch (error) {
    if (error?.code === "ENOENT") {
      jsonResponse(response, 404, { error: "Not found" });
      return;
    }

    if (error?.statusCode === 403) {
      jsonResponse(response, 403, { error: "Forbidden" });
      return;
    }

    console.error(error);
    jsonResponse(response, 500, { error: "Internal server error" });
  }
}

const server = createServer((request, response) => {
  void handleRequest(request, response);
});

server.on("error", (error) => {
  console.error(`Server failed: ${error.message}`);
  process.exitCode = 1;
});

server.listen(PORT, () => {
  console.log(`Edubba Module 2 running at http://localhost:${PORT}`);
  console.log("API: /api/medications, /api/diagnoses, /api/health");
});

process.on("SIGINT", () => {
  server.close(() => {
    console.log("\nServer stopped.");
    process.exit(0);
  });
});
