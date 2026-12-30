// Run after build and migrations against a disposable *_test database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { buildApp } from "../dist/app.js";
import { loadEnvironment } from "../dist/config/env.js";
import { initializeDatabasePool, closeDatabasePool } from "../dist/db/pool.js";

const env = loadEnvironment();
assert(
  env.NODE_ENV === "test" &&
    env.DATABASE_NAME.endsWith("_test") &&
    ["127.0.0.1", "localhost"].includes(env.DATABASE_HOST),
);
initializeDatabasePool(env);
const server = buildApp(env).listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
function client() {
  let cookie = "";
  return async (
    path,
    data,
    status = 200,
    method = data ? "POST" : "GET",
    headers = {},
  ) => {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/v1" + path,
      {
        method,
        headers: { cookie, "Content-Type": "application/json", ...headers },
        body: JSON.stringify(data),
      },
    );
    cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    const body = await res.json().catch(() => null);
    assert.equal(
      res.status,
      status,
      path + " returned " + res.status + " " + JSON.stringify(body?.error),
    );
    return body;
  };
}
const suffix = randomUUID() + "@example.test";
const password = "Test!9" + randomUUID();
const admin = client(),
  other = client(),
  staff = client();
const account = {
  email: "a" + suffix,
  password,
  fullName: "Ana",
  name: "Clínica Uno",
};
try {
  if (process.env.TEST_LEGACY === "1") {
    const legacy = await client()("/auth/login", {
      email: env.BOOTSTRAP_ADMIN_EMAIL,
      password: env.BOOTSTRAP_ADMIN_PASSWORD,
    });
    assert.equal(legacy.user.organizationSlug, env.BOOTSTRAP_ORGANIZATION_SLUG);
  }
  const { user: first } = await admin("/auth/register", account);
  assert.equal(first.selectionRequired, false);
  const { user: second } = await admin("/auth/businesses", {
    name: "Clínica Dos",
    fullName: "Ana",
  });
  assert.notEqual(first.organizationId, second.organizationId);
  await admin("/users", undefined, 409, "GET", {
    "X-Membership-Id": first.userId,
  });
  await admin("/auth/logout", {}, 204);
  await admin("/auth/login", { email: account.email, password: "wrong" }, 401);
  const { user } = await admin("/auth/login", {
    email: account.email.toUpperCase(),
    password,
  });
  assert.equal(user.selectionRequired, true);
  await admin("/users", undefined, 403);
  assert.equal((await admin("/auth/businesses")).businesses.length, 2);
  await admin("/auth/select", { organizationId: first.organizationId });
  assert.equal((await admin("/auth/me")).user.userId, first.userId);
  const { user: third } = await other("/auth/register", {
    ...account,
    email: "b" + suffix,
    name: "Otra",
  });
  await admin("/auth/select", { organizationId: third.organizationId }, 403);
  const professional = {
    fullName: "B",
    role: "professional",
    email: third.email,
  };
  await admin("/users", professional, 409);
  const { code } = await other("/auth/link-code", {});
  const linked = await admin("/users", { ...professional, code }, 201);
  assert.equal(linked.temporaryPassword, null);
  await admin("/users", { ...professional, code }, 400);
  const member = (
    await other("/auth/select", { organizationId: first.organizationId })
  ).user;
  assert.equal(member.professionalId, linked.professionalId);
  assert.equal(member.role, "professional");
  await other("/users", undefined, 403);
  assert(
    (await admin("/professionals")).professionals.some(
      (p) => p.userEmail === third.email,
    ),
  );
  await admin(
    "/users/" + member.userId,
    { fullName: "B", password },
    400,
    "PATCH",
  );
  await admin(
    "/users/" + member.userId + "/status",
    { status: "inactive" },
    204,
    "PATCH",
  );
  await other("/auth/me", undefined, 401);
  assert.equal(
    (await other("/auth/login", { email: third.email, password })).user
      .organizationId,
    third.organizationId,
  );
  const email = "c" + suffix;
  const created = await admin(
    "/users",
    { fullName: "C", role: "staff", email },
    201,
  );
  assert(
    (await staff("/auth/login", { email, password: created.temporaryPassword }))
      .user.mustChangePassword,
  );
  await staff("/auth/businesses", undefined, 403);
  await staff("/auth/change-password", { password }, 204);
  await staff(
    "/auth/login",
    { email, password: created.temporaryPassword },
    401,
  );
  assert.equal(
    (await staff("/auth/login", { email, password })).user.role,
    "staff",
  );
  console.log("Account integration checks passed");
} finally {
  server.close();
  await closeDatabasePool();
}
