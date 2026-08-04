import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ZodType } from "zod";

import { readServerEnv } from "./src/config/env.ts";
import {
  diagnosisCatalogSchema,
  medicationCatalogSchema,
} from "../../packages/clinical/src/validation/schemas.ts";

const APP_DIR = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = join(APP_DIR, "public");
const DATA_DIR = resolve(APP_DIR, "../../packages/db/data");
const { PORT } = readServerEnv();

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

interface HttpError extends Error {
  code?: string;
  statusCode?: number;
}

function jsonResponse(response: ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body, null, 2));
}

function methodAllowed(request: IncomingMessage, response: ServerResponse): boolean {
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

async function readJsonFile<T>(filename: string, schema: ZodType<T>): Promise<T> {
  try {
    const raw = await readFile(join(DATA_DIR, filename), "utf8");
    return schema.parse(JSON.parse(raw));
  } catch (error) {
    throw new Error(
      `Could not load ${filename}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function resolveStaticPath(pathname: string): string {
  const requested = pathname === "/" ? "index.html" : pathname;
  const safePath = normalize(requested)
    .replace(/^(\.\.[/\\])+/, "")
    .replace(/^[/\\]+/, "");
  const absolutePath = resolve(join(PUBLIC_DIR, safePath));

  if (!absolutePath.startsWith(resolve(PUBLIC_DIR))) {
    throw Object.assign(new Error("Forbidden"), { statusCode: 403 });
  }

  return absolutePath;
}

async function serveStaticFile(
  pathname: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const absolutePath = resolveStaticPath(pathname);
  const extension = extname(absolutePath);
  const contentType = contentTypes[extension] ?? "application/octet-stream";
  const content = await readFile(absolutePath);

  response.writeHead(200, {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });

  response.end(request.method === "HEAD" ? undefined : content);
}

async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
  try {
    if (!methodAllowed(request, response)) {
      return;
    }

    const url = new URL(request.url ?? "/", `http://${request.headers.host}`);

    if (url.pathname === "/api/health") {
      jsonResponse(response, 200, {
        ok: true,
        service: "edubba-clone-module3",
        language: "typescript",
      });
      return;
    }

    if (url.pathname === "/api/medications") {
      jsonResponse(response, 200, await readJsonFile("medications.json", medicationCatalogSchema));
      return;
    }

    if (url.pathname === "/api/diagnoses") {
      jsonResponse(response, 200, await readJsonFile("diagnoses.json", diagnosisCatalogSchema));
      return;
    }

    await serveStaticFile(url.pathname, request, response);
  } catch (error) {
    const httpError = error as HttpError;
    if (httpError.code === "ENOENT") {
      jsonResponse(response, 404, { error: "Not found" });
      return;
    }

    if (httpError.statusCode === 403) {
      jsonResponse(response, 403, { error: "Forbidden" });
      return;
    }

    console.error(error);
    jsonResponse(response, 500, { error: "Internal server error" });
  }
}

export const server = createServer((request, response) => {
  void handleRequest(request, response);
});

server.on("error", (error) => {
  console.error(`Server failed: ${error.message}`);
  process.exitCode = 1;
});

server.listen(PORT, () => {
  console.log(`Edubba TypeScript sprint running at http://localhost:${PORT}`);
  console.log("API: /api/medications, /api/diagnoses, /api/health");
});

process.on("SIGINT", () => {
  server.close(() => {
    console.log("\nServer stopped.");
    process.exit(0);
  });
});
