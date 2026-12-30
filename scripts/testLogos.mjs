// Run after build and migrations against a disposable local *_test database.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import sharp from "sharp";
import { loadEnvironment } from "../dist/config/env.js";
import { initializeDatabasePool, closeDatabasePool } from "../dist/db/pool.js";
import { buildApp } from "../dist/app.js";

const env = loadEnvironment();
assert(
  env.NODE_ENV === "test" &&
    env.DATABASE_NAME.endsWith("_test") &&
    ["127.0.0.1", "localhost"].includes(env.DATABASE_HOST),
);
const pool = initializeDatabasePool(env);
const objects = new Map();
const s3 = createServer(async (req, res) => {
  const path = req.url.split("?")[0];
  if (!req.headers.authorization || !path.startsWith("/logos/organizations/"))
    return res.writeHead(403).end();
  if (req.method === "PUT") {
    const parts = [];
    for await (const part of req) parts.push(part);
    objects.set(path, Buffer.concat(parts));
    return res.writeHead(200).end();
  }
  if (req.method === "DELETE") {
    objects.delete(path);
    return res.writeHead(204).end();
  }
  if (!objects.has(path)) return res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": "image/png" }).end(objects.get(path));
}).listen(0, "127.0.0.1");
await once(s3, "listening");
const api = buildApp({
  ...env,
  STORAGE_ENDPOINT: "http://127.0.0.1:" + s3.address().port,
  STORAGE_BUCKET: "logos",
  STORAGE_REGION: "us-east-1",
  STORAGE_ACCESS_KEY: "test",
  STORAGE_SECRET_KEY: "test",
}).listen(0, "127.0.0.1");
await once(api, "listening");
const base = "http://127.0.0.1:" + api.address().port + "/api/v1";
const route = base + "/organization/logo";
try {
  const res = await fetch(base + "/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Logo Test",
      email: randomUUID() + "@example.test",
      password: randomUUID() + "aA1!",
      fullName: "Test",
    }),
  });
  const { user } = await res.json();
  const headers = {
    cookie: res.headers.get("set-cookie").split(";")[0],
    "X-Membership-Id": user.userId,
  };
  const upload = async (bytes) => {
    const body = new FormData();
    body.append("logo", new Blob([bytes], { type: "image/jpeg" }), "logo.jpg");
    body.append("settings", JSON.stringify({ brandName: "Updated" }));
    return fetch(route, { headers, method: "POST", body });
  };
  const image = await sharp({
    create: { width: 1200, height: 600, channels: 3, background: "#4840ec" },
  })
    .jpeg()
    .toBuffer();
  assert.equal((await fetch(route)).status, 401);
  assert.equal((await upload(Buffer.from("invalid"))).status, 422);
  assert.equal((await upload(Buffer.alloc(5242881))).status, 400);
  assert.equal(objects.size, 0);
  const first = await upload(image);
  assert.equal(first.status, 201);
  const { logoVersion } = await first.json();
  assert.match(logoVersion, /^[a-f0-9-]{36}\.png$/);
  assert(
    objects.has(
      "/logos/organizations/" + user.organizationId + "/logos/" + logoVersion,
    ),
  );
  const [rows] = await pool.execute(
    "SELECT logo_url,brand_name FROM organizations WHERE id=?",
    [user.organizationId],
  );
  assert.equal(rows[0].logo_url, logoVersion);
  assert.equal(rows[0].brand_name, "Updated");
  const get = await fetch(route + "?v=" + logoVersion, { headers });
  assert.equal(get.status, 200);
  const meta = await sharp(Buffer.from(await get.arrayBuffer())).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["png", 512, 256]);
  const switchTo = async (path, data) => {
    const r = await fetch(base + "/auth/" + path, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    headers["X-Membership-Id"] = (await r.json()).user.userId;
  };
  await switchTo("businesses", { name: "Other", fullName: "Test" });
  assert.equal(
    (await fetch(route + "?v=" + logoVersion, { headers })).status,
    404,
  );
  await switchTo("select", { organizationId: user.organizationId });
  assert.equal((await upload(image)).status, 201);
  assert.equal(objects.size, 1);
  assert.equal(
    (await fetch(route + "?v=" + logoVersion, { headers })).status,
    404,
  );
  assert.equal((await fetch(route, { headers, method: "DELETE" })).status, 204);
  assert.equal(objects.size, 0);
  assert.equal((await fetch(route, { headers })).status, 404);
  console.log("Logo integration checks passed");
} finally {
  api.close();
  s3.close();
  s3.closeAllConnections();
  await closeDatabasePool();
}
