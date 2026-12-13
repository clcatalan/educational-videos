// Run only with PHASE1_TEST_DATABASE_URL set to the normal local backend role.
// All test writes are contained in a rollback-only transaction; sequences can advance.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const { Client } = require("pg");
const { parse } = require("pg-connection-string");

test("Phase 1 endpoints on the isolated local test database", async () => {
  const url = process.env.PHASE1_TEST_DATABASE_URL;
  if (!url) throw new Error("Set PHASE1_TEST_DATABASE_URL explicitly to the local test database");
  const config = parse(url);
  if (config.database !== "tmr_phase1_test" ||
      !["localhost", "127.0.0.1", "::1"].includes(config.host) ||
      config.user !== "sc3020_tester") {
    throw new Error("Refusing: connection must use sc3020_tester and local tmr_phase1_test");
  }
  config.connectionTimeoutMillis = 5000;
  const client = new Client(config);
  let server;
  let inTransaction = false;
  let faultAfterDelete = false;
  try {
    await client.connect();
    const identity = await client.query("SELECT current_database() AS db, current_user AS role, host(inet_server_addr()) AS address");
    assert.equal(identity.rows[0].db, "tmr_phase1_test");
    assert.equal(identity.rows[0].role, "sc3020_tester");
    assert.ok(["127.0.0.1", "::1"].includes(identity.rows[0].address), "server must be loopback");
    await client.query("BEGIN");
    inTransaction = true;
    const admin = (await client.query("SELECT id FROM users WHERE is_admin = true ORDER BY id LIMIT 1")).rows[0];
    assert.ok(admin, "an existing admin is required");
    const ids = (await client.query("SELECT id FROM lectures ORDER BY id LIMIT 5")).rows.map(r => r.id);
    assert.equal(ids.length, 5, "five existing lectures are required");
    const username = "phase1_test_" + crypto.randomBytes(12).toString("hex");
    const inserted = await client.query("INSERT INTO users (username, study_group) VALUES ($1, 'TMR') RETURNING id", [username]);
    const id = inserted.rows[0].id;

    // The application uses BEGIN/COMMIT for assignment replacement. Savepoints
    // keep that behavior within this test's outer, always-rolled-back transaction.
    const db = {
      query: (sql, params) => client.query(sql, params),
      getClient: async () => ({
        query: async (sql, params) => {
          if (sql === "BEGIN") return client.query("SAVEPOINT assignment_test");
          if (sql === "COMMIT") return client.query("RELEASE SAVEPOINT assignment_test");
          if (sql === "ROLLBACK") {
            await client.query("ROLLBACK TO SAVEPOINT assignment_test");
            return client.query("RELEASE SAVEPOINT assignment_test");
          }
          if (faultAfterDelete && /^INSERT INTO participant_study_lectures/i.test(sql.trim())) {
            faultAfterDelete = false;
            throw new Error("injected assignment insert failure");
          }
          return client.query(sql, params);
        },
        release: () => {}
      })
    };
    const dbPath = require.resolve("../db");
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
    const app = express();
    app.use(express.json());
    app.use("/api/admin", require("../routes/admin"));
    app.use("/api/auth", require("../routes/auth"));
    app.use("/api/users", require("../routes/users"));
    server = await new Promise(resolve => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    async function call(method, path, body, user = admin.id) {
      const headers = { "content-type": "application/json" };
      if (user !== null) headers["x-user-id"] = String(user);
      const response = await fetch(base + path, { method, headers, ...(body === undefined ? {} : {body: JSON.stringify(body)}) });
      return { status: response.status, body: await response.json() };
    }
    const study = `/api/admin/users/${id}/study`;
    const lectures = `/api/admin/users/${id}/study-lectures`;
    let result = await call("POST", "/api/auth/register", { username: username + "_registered" });
    assert.equal(result.status, 201);
    assert.equal(result.body.user.studyStartDate, null);
    assert.equal(result.body.user.studyStatus, "not_configured");
    result = await call("POST", "/api/auth/login", { username });
    assert.equal(result.status, 200);
    assert.equal(result.body.user.studyGroup, "TMR");
    assert.equal(result.body.user.studyStartDate, null);
    result = await call("PATCH", study, { studyStartDate: "2026-01-01", studyTimezone: "Asia/Singapore" });
    assert.equal(result.status, 200);
    assert.equal(result.body.user.studyGroup, "TMR");
    assert.equal(result.body.user.studyStartDate, "2026-01-01");
    assert.equal(result.body.user.studyTimezone, "Asia/Singapore");
    result = await call("POST", "/api/auth/login", { username });
    assert.equal(result.body.user.studyStartDate, "2026-01-01");
    result = await call("PUT", `/api/users/${id}/preferences`, {preferredIds: []});
    assert.equal(result.status, 200);
    assert.equal(result.body.user.studyStartDate, "2026-01-01");
    for (const group of ["CONTROL", "ADAPTIVE_TMR", "STANDARD_TMR"]) {
      result = await call("PATCH", study, {studyGroup: group, studyTimezone: "UTC"});
      assert.equal(result.status, 200);
      assert.equal(result.body.user.studyGroup, group);
      assert.equal(result.body.user.studyTimezone, "UTC");
    }
    for (const body of [{studyGroup:"TMR"}, {studyGroup:"invalid"}, {studyStartDate:"2026-02-30"}, {studyTimezone:"bad/timezone"}]) {
      assert.equal((await call("PATCH", study, body)).status, 400);
    }
    assert.equal((await call("PATCH", study, {studyGroup:"CONTROL"}, null)).status, 401);
    assert.equal((await call("PATCH", study, {studyGroup:"CONTROL"}, id)).status, 403);
    assert.equal((await call("PUT", lectures, {lectureIds: ids})).status, 200);
    const readOrder = async () => (await call("GET", lectures)).body.map(x => x.lectureId);
    assert.deepEqual(await readOrder(), ids);
    for (const bad of [ids.slice(0,4), [ids[0],ids[0],...ids.slice(2)], [0,...ids.slice(1)], [2147483647,...ids.slice(1)]]) {
      assert.equal((await call("PUT", lectures, {lectureIds: bad})).status, 400);
      assert.deepEqual(await readOrder(), ids);
    }
    faultAfterDelete = true;
    assert.equal((await call("PUT", lectures, {lectureIds: [...ids].reverse()})).status, 500);
    assert.deepEqual(await readOrder(), ids, "failed replacement must roll back deletion");
    assert.equal((await call("PUT", lectures, {lectureIds: [...ids].reverse()})).status, 200);
    assert.deepEqual(await readOrder(), [...ids].reverse());
    result = await call("PATCH", study, {studyStartDate: null});
    assert.equal(result.body.user.studyStatus, "not_configured");
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (inTransaction) await client.query("ROLLBACK").catch(() => {});
    await client.end().catch(() => {});
  }
});