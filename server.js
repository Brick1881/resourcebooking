const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const PUBLIC_DIR = path.join(__dirname, "public");
const DEFAULT_DATA_FILE = path.join(__dirname, "data", "resources.json");
const ADMIN_KEY = process.env.ADMIN_KEY || "veo-oil20261214";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function normalizeSlug(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function validateHolder(holder) {
  if (!holder || typeof holder !== "object") {
    throw new Error("Name and phone number are required.");
  }

  const name = String(holder.name || "").trim();
  const phone = String(holder.phone || "").trim();
  const deviceId = String(holder.deviceId || "").trim();

  if (!name || !phone || !deviceId) {
    throw new Error("Name, phone number and device ID are required.");
  }

  return { name, phone, deviceId };
}

function seedData() {
  const now = new Date().toISOString();
  return {
    resources: [
      {
        id: crypto.randomUUID(),
        name: "Club camera",
        slug: "camera",
        type: "camera",
        createdAt: now,
        currentHolder: null,
        history: [],
      },
    ],
  };
}

class ResourceStore {
  constructor(dataFile = DEFAULT_DATA_FILE) {
    this.dataFile = dataFile;
    this.data = null;
    this.queue = Promise.resolve();
  }

  async init() {
    await fs.mkdir(path.dirname(this.dataFile), { recursive: true });

    try {
      const contents = await fs.readFile(this.dataFile, "utf8");
      this.data = JSON.parse(contents);
      if (!Array.isArray(this.data.resources)) {
        throw new Error("Invalid resource data.");
      }
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
      this.data = seedData();
      await this._write();
    }
  }

  async _write() {
    const temporaryFile = `${this.dataFile}.${process.pid}.tmp`;
    await fs.writeFile(temporaryFile, `${JSON.stringify(this.data, null, 2)}\n`, "utf8");
    await fs.rename(temporaryFile, this.dataFile);
  }

  _mutate(operation) {
    const run = this.queue.then(async () => {
      const result = operation(this.data);
      await this._write();
      return result;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  listResources() {
    return this.data.resources
      .map(({ history, ...resource }) => ({
        ...resource,
        lastEventAt: history[0]?.at || null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  getResource(slug) {
    return this.data.resources.find((resource) => resource.slug === slug) || null;
  }

  createResource({ name, slug, type }) {
    const cleanName = String(name || "").trim();
    const cleanSlug = normalizeSlug(slug);
    const cleanType = type === "camera" ? "camera" : "resource";

    if (!cleanName || !cleanSlug) {
      throw new Error("A resource name and URL slug are required.");
    }

    return this._mutate((data) => {
      if (data.resources.some((resource) => resource.slug === cleanSlug)) {
        throw new Error("That URL slug is already in use.");
      }

      const resource = {
        id: crypto.randomUUID(),
        name: cleanName,
        slug: cleanSlug,
        type: cleanType,
        createdAt: new Date().toISOString(),
        currentHolder: null,
        history: [],
      };
      data.resources.push(resource);
      return resource;
    });
  }

  deleteResource(slug) {
    return this._mutate((data) => {
      const index = data.resources.findIndex((resource) => resource.slug === slug);
      if (index === -1) {
        throw new Error("Resource not found.");
      }

      return data.resources.splice(index, 1)[0];
    });
  }

  recordEvent(slug, action, holderInput) {
    const holder = validateHolder(holderInput);

    if (!["checkout", "takeover", "return"].includes(action)) {
      throw new Error("Unknown resource action.");
    }

    return this._mutate((data) => {
      const resource = data.resources.find((item) => item.slug === slug);
      if (!resource) {
        throw new Error("Resource not found.");
      }

      if (action === "checkout" && resource.currentHolder) {
        throw new Error("This resource is already in possession.");
      }
      if (action !== "checkout" && !resource.currentHolder) {
        throw new Error("This resource is already available.");
      }

      const previousHolder = resource.currentHolder;
      const event = {
        id: crypto.randomUUID(),
        action,
        at: new Date().toISOString(),
        holder,
        previousHolder: action === "takeover" || action === "return"
          ? previousHolder
          : null,
      };

      resource.history.unshift(event);
      resource.history = resource.history.slice(0, 500);
      resource.currentHolder = action === "return" ? null : holder;
      return resource;
    });
  }
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 20_000) {
      throw new Error("Request is too large.");
    }
  }

  try {
    return JSON.parse(body || "{}");
  } catch {
    throw new Error("Request body must be valid JSON.");
  }
}

function compareSecret(value, expected) {
  const provided = Buffer.from(String(value || ""));
  const actual = Buffer.from(expected);
  return provided.length === actual.length && crypto.timingSafeEqual(provided, actual);
}

function resourceUrl(resource) {
  return resource.type === "camera"
    ? `/camera/${resource.slug}`
    : `/resource/${resource.slug}`;
}

function createApp(store, adminKey = ADMIN_KEY) {
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    const pathname = decodeURIComponent(url.pathname);

    try {
      if (request.method === "GET" && pathname === "/api/resources") {
        return sendJson(response, 200, { resources: store.listResources() });
      }

      const resourceMatch = pathname.match(/^\/api\/resources\/([a-z0-9-]+)$/);
      if (request.method === "GET" && resourceMatch) {
        const resource = store.getResource(resourceMatch[1]);
        if (!resource) {
          return sendJson(response, 404, { error: "Resource not found." });
        }
        return sendJson(response, 200, { resource });
      }

      const eventMatch = pathname.match(/^\/api\/resources\/([a-z0-9-]+)\/events$/);
      if (request.method === "POST" && eventMatch) {
        const body = await readJson(request);
        const resource = await store.recordEvent(eventMatch[1], body.action, body.holder);
        return sendJson(response, 200, { resource });
      }

      if (request.method === "POST" && pathname === "/api/admin/resources") {
        const authorization = request.headers.authorization || "";
        const providedKey = authorization.startsWith("Bearer ")
          ? authorization.slice(7)
          : "";

        if (!compareSecret(providedKey, adminKey)) {
          return sendJson(response, 401, { error: "Invalid admin key." });
        }

        const body = await readJson(request);
        const resource = await store.createResource(body);
        return sendJson(response, 201, {
          resource,
          url: resourceUrl(resource),
        });
      }

      const adminResourceMatch = pathname.match(/^\/api\/admin\/resources\/([a-z0-9-]+)$/);
      if (request.method === "DELETE" && adminResourceMatch) {
        const authorization = request.headers.authorization || "";
        const providedKey = authorization.startsWith("Bearer ")
          ? authorization.slice(7)
          : "";

        if (!compareSecret(providedKey, adminKey)) {
          return sendJson(response, 401, { error: "Invalid admin key." });
        }

        const resource = await store.deleteResource(adminResourceMatch[1]);
        return sendJson(response, 200, { resource });
      }

      const resourcePage = pathname.match(/^\/(?:camera|resource)\/([a-z0-9-]+)$/);
      if (request.method === "GET" && resourcePage) {
        const resource = store.getResource(resourcePage[1]);
        if (!resource) {
          return serveFile(response, "404.html", 404);
        }
        return serveFile(response, "resource.html");
      }

      if (request.method === "GET" && pathname === "/admin") {
        return serveFile(response, "admin.html");
      }

      if (request.method === "GET" && pathname === "/") {
        return serveFile(response, "index.html");
      }

      const staticMatch = pathname.match(/^\/(?:public\/)?(styles\.css|app\.js|admin\.html)$/);
      if (request.method === "GET" && staticMatch) {
        return serveFile(response, staticMatch[1]);
      }

      return serveFile(response, "404.html", 404);
    } catch (error) {
      const status = error.message === "Resource not found." ? 404 : 400;
      sendJson(response, status, { error: error.message });
    }
  });

  return server;
}

async function serveFile(response, fileName, status = 200) {
  const filePath = fileName === "index.html"
    ? path.join(__dirname, fileName)
    : path.join(PUBLIC_DIR, fileName);
  const extension = path.extname(filePath);

  try {
    const contents = await fs.readFile(filePath);
    response.writeHead(status, {
      "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    response.end(contents);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found.");
  }
}

async function start() {
  const store = new ResourceStore();
  await store.init();
  const server = createApp(store);
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, "0.0.0.0", () => {
    console.log(`Øygarden IL resource tracker listening on port ${port}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { ResourceStore, createApp, normalizeSlug, seedData };
