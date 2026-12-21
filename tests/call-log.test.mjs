// The one-line-per-call log used for usage reports (docs/api-call-log.md). Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { makeHandler } from "../backend/src/api.mjs";
import { fakeDb } from "./fake-db.mjs";

const setup = () => {
  const lines = [];
  return { lines, h: makeHandler(fakeDb(), "T", async () => "pw", l => lines.push(l)) };
};

test("call log: route, status and time for each call", async () => {
  const { lines, h } = setup();
  await h({ routeKey: "GET /players" });
  await h({ routeKey: "GET /nowhere" });
  assert.equal(lines.length, 2);
  assert.equal(lines[0].log, "call");
  assert.equal(lines[0].route, "GET /players");
  assert.equal(lines[0].status, 200);
  assert.equal(typeof lines[0].ms, "number");
  assert.deepEqual([lines[1].route, lines[1].status], ["GET /nowhere", 404]);
});

test("call log: the id and table, the scoring change, and polls that found nothing new", async () => {
  const { lines, h } = setup();
  const login = await h({ routeKey: "POST /auth/organiser", body: JSON.stringify({ password: "pw" }) });
  const headers = { authorization: "Bearer " + JSON.parse(login.body).token };
  const t = await h({ routeKey: "POST /tournaments", headers, body: JSON.stringify({ name: "Cup", venue: "Pub", players: ["Al", "Bo", "Cy", "Di"], tables: 2 }) });
  assert.equal(t.statusCode, 201);
  const created = JSON.parse(t.body).tournament;
  await h({ routeKey: "GET /tournaments/{id}", pathParameters: { id: created.id }, queryStringParameters: { since: String(created.ver) } });
  await h({ routeKey: "POST /tournaments/{id}/tables/{n}/play", pathParameters: { id: created.id, n: "1" }, body: JSON.stringify({ op: { t: "undo" }, token: "x" }) });
  const poll = lines.find(l => l.route === "GET /tournaments/{id}");
  assert.deepEqual([poll.id, poll.poll, poll.same], [created.id, true, true]);
  const play = lines.find(l => l.route.endsWith("/play"));
  assert.deepEqual([play.table, play.op], ["1", "undo"]);
});

test("call log: a failing log never changes the answer", async () => {
  const h = makeHandler(fakeDb(), "T", async () => "pw", () => { throw new Error("log down"); });
  assert.equal((await h({ routeKey: "GET /players" })).statusCode, 200);
});
