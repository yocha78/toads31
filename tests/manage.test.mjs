// Organiser management: deleting saved games, and editing, restarting and deleting tournaments. Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { makeHandler } from "../backend/src/api.mjs";
import { fakeDb } from "./fake-db.mjs";
const T = createRequire(import.meta.url)("../app/js/rules.js");

const PASSWORD = "toad in the hole", PIN = "4321";
const setup = () => {
  const db = fakeDb();
  return { db, h: makeHandler(db, "T", async () => PASSWORD) };
};
const call = async (h, routeKey, { body, id, n, token, query } = {}) => {
  const r = await h({
    routeKey, pathParameters: id ? { id, ...(n != null ? { n: String(n) } : {}) } : undefined, queryStringParameters: query,
    headers: token ? { authorization: "Bearer " + token } : {}, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.statusCode, body: JSON.parse(r.body) };
};
const orgToken = async h => (await call(h, "POST /auth/organiser", { body: { password: PASSWORD } })).body.token;
let k = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++k).padStart(12, "0")}`;

// The ops a scoring phone sends for one whole game on match (ri, mi), where `winner` scores as much as
// they can and the other player scores 0. Applied to the phone's own copy first, like the app does.
function gameOps(tour, table, ri, mi, winner) {
  const m = T.matchOf(tour, ri, mi), gameId = uuid(), ops = [];
  const push = op => { const r = T.applyOp(tour, table, op); assert.ok(r.ok, JSON.stringify(r)); ops.push(op); return r; };
  push({ t: "start", ri, mi, gameId, order: [m.a, m.b] });
  for (;;) {
    const g = m.game, p = g.cur, left = g.rem[p], c = T.coinsFor(g.hist.length, left);
    const s = g.gp[p] === winner ? Math.min(2 * c, left) : 0;
    const ask = s === left ? T.finishChoices(s, c) : [];
    const r = push({ t: "turn", ri, mi, gameId, expect: g.hist.length, id: uuid(), s, used: ask.length ? ask.at(-1) : undefined });
    if (r.finished) return ops;
  }
}
async function create(h, body = {}) {
  return call(h, "POST /tournaments", { token: await orgToken(h), body: { name: "Friday cup", venue: "Dover Castle", players: ["Al", "Bo", "Cy", "Di"], tables: 2, pin: PIN, ...body } });
}
const play = async (h, t, n, token, ops) => {
  for (const op of ops) assert.equal((await call(h, "POST /tournaments/{id}/tables/{n}/play", { id: t.id, n, body: { token, op } })).status, 200);
};
// A solo game, saved through POST /games
async function soloGame(h, name) {
  const g = T.newG([name]);
  while (!g.rem.includes(0)) { const c = T.coinsFor(g.hist.length, g.rem[0]), s = Math.min(2 * c, g.rem[0]); const r = T.playTurn(g, s); if (r.ask) T.playTurn(g, s, r.ask.at(-1)); }
  const rec = T.gameRecord(g, { id: uuid(), mode: "single", finished: Date.now() });
  assert.equal((await call(h, "POST /games", { body: rec })).status, 201);
  return rec.id;
}
const played = async (h, p) => (await call(h, "GET /players/{id}/stats", { id: p.id })).body.totals.played;

test("the organiser deletes one game, a player's games, or every game", async () => {
  const { h, db } = setup(), org = await orgToken(h);
  const al = (await call(h, "POST /players", { body: { name: "Al" } })).body.player;
  const bo = (await call(h, "POST /players", { body: { name: "Bo" } })).body.player;
  const a1 = await soloGame(h, "Al"); await soloGame(h, "Al"); await soloGame(h, "Bo");
  assert.equal(await played(h, al), 2);

  assert.equal((await call(h, "DELETE /games/{id}", { id: a1 })).status, 401);
  assert.equal((await call(h, "DELETE /games/{id}", { id: a1, token: org })).status, 200);
  assert.equal((await call(h, "DELETE /games/{id}", { id: a1, token: org })).status, 404);
  assert.equal(await played(h, al), 1);
  assert.equal((await call(h, "GET /games/{id}", { id: a1 })).status, 404);
  assert.equal([...db.rows.keys()].filter(k => k.startsWith(`GAME#${a1}`)).length, 0, "its turns go too");

  assert.deepEqual((await call(h, "DELETE /players/{id}/games", { id: al.id, token: org })).body, { deleted: 1 });
  assert.equal(await played(h, al), 0);
  assert.equal(await played(h, bo), 1);

  assert.equal((await call(h, "DELETE /games", { token: org })).status, 400, "needs ?confirm=all");
  assert.deepEqual((await call(h, "DELETE /games", { token: org, query: { confirm: "all" } })).body, { deleted: 1 });
  assert.equal(await played(h, bo), 0);
  assert.deepEqual((await call(h, "GET /games")).body.games, []);
  assert.equal((await call(h, "GET /players")).body.players.length, 2, "players stay");
});

test("edit a tournament: name, venue, a player's name, and the number of tables", async () => {
  const { h } = setup(), org = await orgToken(h);
  const t = (await create(h)).body.tournament;
  const tok0 = (await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: t.id, n: 0, body: { pin: PIN } })).body.token;
  await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: t.id, n: 1, body: { pin: PIN } });
  const edit = body => call(h, "PATCH /tournaments/{id}", { id: t.id, token: org, body });
  assert.equal((await call(h, "PATCH /tournaments/{id}", { id: t.id, body: { name: "x" } })).status, 401);
  assert.equal((await edit({ name: "" })).status, 400);
  assert.equal((await edit({ name: "Saturday cup", venue: "The Bell", pin: "9999" })).status, 200, "an old phone's PIN is ignored");
  let v = (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament;
  assert.deepEqual([v.name, v.venue], ["Saturday cup", "The Bell"]);
  assert.equal((await call(h, "GET /tournaments")).body.tournaments[0].name, "Saturday cup");

  // Al is really Alan; a game in progress keeps going under the new name
  const p = structuredClone(v.tour), m = T.matchOf(p, 0, 0), gid = uuid();
  await play(h, t, 0, tok0, [{ t: "start", ri: 0, mi: 0, gameId: gid, order: ["Al", "Bo"] }]);
  assert.equal((await edit({ fixName: { from: "Al", to: "bo" } })).status, 409);
  assert.equal((await edit({ fixName: { from: "Zed", to: "Zak" } })).status, 404);
  assert.equal((await edit({ rename: { from: "Al", to: "Alan" } })).status, 409, "no replacing during a game");
  assert.equal((await edit({ fixName: { from: "Al", to: "Alan" } })).status, 200);
  v = (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament;
  assert.deepEqual(T.matchOf(v.tour, 0, 0).game.gp, ["Alan", "Bo"]);
  assert.equal(T.matchOf(v.tour, 0, 0).a, "Alan");
  assert.ok(m);

  // Down to one table: refused while table 2 has a game going, fine once it is free
  const t1 = (await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: t.id, n: 1, body: { pin: "9999", takeover: true } })).body.token;
  await play(h, t, 1, t1, [{ t: "start", ri: 0, mi: 1, gameId: uuid(), order: ["Cy", "Di"] }]);
  assert.equal((await edit({ tables: 1 })).status, 409);
});

test("restart a tournament: back to the draw, claims gone, its games leave the stats", async () => {
  const { h } = setup(), org = await orgToken(h);
  const al = (await call(h, "POST /players", { body: { name: "Al" } })).body.player;
  const t = (await create(h)).body.tournament;
  const tok = (await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: t.id, n: 0, body: { pin: PIN } })).body.token;
  await play(h, t, 0, tok, gameOps(structuredClone(t.tour), 0, 0, 0, "Al"));
  await soloGame(h, "Al");
  assert.equal(await played(h, al), 2);
  assert.equal((await call(h, "POST /tournaments/{id}/end", { id: t.id, token: org })).status, 200);

  assert.equal((await call(h, "POST /tournaments/{id}/restart", { id: t.id })).status, 401);
  const r = await call(h, "POST /tournaments/{id}/restart", { id: t.id, token: org, body: {} });
  assert.equal(r.status, 200);
  assert.equal(r.body.gamesDeleted, 1);
  assert.equal(await played(h, al), 1, "the solo game stays");
  const v = (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament;
  assert.equal(v.status, "live");
  assert.deepEqual(v.claims, {});
  assert.deepEqual([T.matchOf(v.tour, 0, 0).a, T.matchOf(v.tour, 0, 0).wa, T.matchOf(v.tour, 0, 0).game], ["Al", 0, null]);
  // the old claim no longer scores
  const stale = await call(h, "POST /tournaments/{id}/tables/{n}/play", { id: t.id, n: 0, body: { token: tok, op: { t: "start", ri: 0, mi: 0, gameId: uuid(), order: ["Al", "Bo"] } } });
  assert.equal(stale.status, 403);
});

test("the management list shows every tournament; delete can take its games too", async () => {
  const { h } = setup(), org = await orgToken(h);
  const al = (await call(h, "POST /players", { body: { name: "Al" } })).body.player;
  const a = (await create(h, { name: "Cup A" })).body.tournament, b = (await create(h, { name: "Cup B", players: ["Al", "Bo", "Cy"] })).body.tournament;
  const list = (await call(h, "GET /tournaments", { query: { all: "1" } })).body.tournaments;
  assert.deepEqual(list.map(x => [x.name, x.status, x.players, x.played]).sort(), [["Cup A", "live", 4, 0], ["Cup B", "live", 3, 0]]);
  const tok = (await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: a.id, n: 0, body: { pin: PIN } })).body.token;
  await play(h, a, 0, tok, gameOps(structuredClone(a.tour), 0, 0, 0, "Al"));
  assert.equal(await played(h, al), 1);
  assert.deepEqual((await call(h, "DELETE /tournaments/{id}", { id: a.id, token: org, query: { games: "delete" } })).body, { deleted: true, gamesDeleted: 1 });
  assert.equal(await played(h, al), 0);
  assert.deepEqual((await call(h, "DELETE /tournaments/{id}", { id: b.id, token: org })).body, { deleted: true, gamesDeleted: 0 });
  assert.deepEqual((await call(h, "GET /tournaments", { query: { all: "1" } })).body.tournaments, []);
});

test("tables: the organiser names them, takes one out before its match starts, and puts it back", async () => {
  const { h } = setup(), org = await orgToken(h);
  const t = (await create(h, { players: ["Al", "Bo", "Cy", "Di", "Ed", "Fi"], tables: 3 })).body.tournament;
  const edit = body => call(h, "PATCH /tournaments/{id}", { id: t.id, token: org, body });
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;

  assert.equal((await call(h, "PATCH /tournaments/{id}", { id: t.id, body: { tableNames: { 0: "x" } } })).status, 401);
  assert.equal((await edit({ tableNames: { 0: "<b>" } })).status, 400);
  assert.equal((await edit({ tableNames: { 0: "y".repeat(21) } })).status, 400);
  assert.equal((await edit({ tableNames: { 0: "By the bar", 2: "Garden" } })).status, 200);
  let v = await tour();
  assert.deepEqual([0, 1, 2].map(k => T.tableName(v, k)), ["By the bar", "Table 2", "Garden"]);
  assert.equal((await edit({ tableNames: { 2: "" } })).status, 200, "empty goes back to the default");
  assert.equal(T.tableName(await tour(), 2), "Table 3");

  // Table 1 has a game going, so it stays; table 2's match hasn't started, so it can go
  const tok0 = (await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: t.id, n: 0, body: { pin: PIN } })).body.token;
  const m0 = T.allMatches(v).find(({ m }) => m.table === 0);
  await play(h, t, 0, tok0, [{ t: "start", ri: m0.ri, mi: m0.mi, gameId: uuid(), order: [m0.m.a, m0.m.b] }]);
  assert.equal((await edit({ removeTable: 0 })).status, 409);
  assert.equal((await edit({ removeTable: 7 })).status, 404);
  await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: t.id, n: 1, body: { pin: PIN } });
  assert.equal((await edit({ removeTable: 1 })).status, 200);
  v = await tour();
  assert.deepEqual(v.off, [1]);
  assert.ok(!T.allMatches(v).some(({ m }) => m.table === 1), "nothing is sent to a table that was taken out");
  assert.equal((await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: t.id, n: 1, body: { pin: PIN } })).status, 404);
  assert.equal((await edit({ removeTable: 1 })).status, 404, "already out");
  assert.equal((await edit({ removeTable: 2 })).status, 200);
  assert.equal((await edit({ removeTable: 0 })).status, 409, "the last table stays");

  assert.equal((await edit({ restoreTable: 0 })).status, 404);
  assert.equal((await edit({ restoreTable: 1 })).status, 200);
  v = await tour();
  assert.deepEqual(v.off, [2]);
  assert.ok(T.allMatches(v).some(({ m }) => m.table === 1 && !m.winner), "a match goes back on it");
  assert.equal((await call(h, "GET /tournaments", { token: org, query: { all: "1" } })).body.tournaments[0].tables, 2);
});

test("qualifying matches per player: chosen at the start, checked, and kept by a restart", async () => {
  const { h } = setup(), org = await orgToken(h);
  const seven = ["Al", "Bo", "Cy", "Di", "Ed", "Fi", "Gus"];
  assert.equal((await create(h, { players: seven, per: 3 })).status, 400, "odd with an odd number of players");
  assert.equal((await create(h, { players: seven, per: 8 })).status, 400);
  const t = (await create(h, { players: seven, per: 4 })).body.tournament;
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  assert.equal((await tour()).quali.matches.length, 14);
  assert.equal((await call(h, "GET /tournaments", { token: org, query: { all: "1" } })).body.tournaments[0].per, 4);
  assert.equal((await call(h, "POST /tournaments/{id}/restart", { id: t.id, token: org, body: {} })).status, 200);
  assert.equal((await tour()).quali.per, 4);
});

test("formats sent at the start are kept by a restart: everyone through, straight-through player, previewed byes", async () => {
  const { h } = setup(), org = await orgToken(h);
  const seven = ["Al", "Bo", "Cy", "Di", "Ed", "Fi", "Gus"];
  const tourOf = async id => (await call(h, "GET /tournaments/{id}", { id })).body.tournament.tour;
  const restart = id => call(h, "POST /tournaments/{id}/restart", { id, token: org, body: {} });
  const a = (await create(h, { players: seven, format: "all", per: 1, free: "Cy" })).body.tournament;
  assert.equal((await create(h, { players: seven, per: 1, free: "Zed" })).status, 400);
  for (const _ of [0, 1]) {
    const v = await tourOf(a.id);
    assert.equal(v.format, "all"); assert.equal(v.quali.free, "Cy"); assert.equal(v.quali.matches.length, 3);
    assert.equal((await restart(a.id)).status, 200);
  }
  const b = (await create(h, { players: seven, format: "byes", lucky: ["Bo"] })).body.tournament;
  for (const _ of [0, 1]) {
    assert.deepEqual((await tourOf(b.id)).rounds[0].filter(m => m.bye).map(m => m.a), ["Bo"]);
    assert.equal((await restart(b.id)).status, 200);
  }
});

test("qualifying: how many go through is chosen at the start, checked, listed and kept by a restart", async () => {
  const { h } = setup(), org = await orgToken(h);
  const ten = ["Al", "Bo", "Cy", "Di", "Ed", "Fi", "Gus", "Hal", "Ivy", "Jo"];
  const tourOf = async id => (await call(h, "GET /tournaments/{id}", { id })).body.tournament.tour;
  assert.equal((await create(h, { players: ten, top: 6 })).status, 400);
  assert.equal((await create(h, { players: ten, top: 16 })).status, 400);
  const t = (await create(h, { players: ten, top: 4 })).body.tournament;
  assert.equal((await call(h, "GET /tournaments", { token: org, query: { all: "1" } })).body.tournaments[0].top, 4);
  for (const _ of [0, 1]) {
    const v = await tourOf(t.id);
    assert.equal(v.quali.K, 4); assert.equal(v.rounds[0].length, 2);
    assert.equal((await call(h, "POST /tournaments/{id}/restart", { id: t.id, token: org, body: {} })).status, 200);
  }
  // 8 players: qualifying only when asked for, everyone through (top: 8) or the top 4, and kept by a restart
  const eight = ten.slice(0, 8);
  assert.equal((await create(h, { players: eight, top: 16 })).status, 400);
  const e = (await create(h, { players: eight, format: "all", top: 8 })).body.tournament;
  const f = (await create(h, { players: eight, top: 4 })).body.tournament;
  const g = (await create(h, { players: eight, format: "all" })).body.tournament;
  for (const _ of [0, 1]) {
    const [ve, vf, vg] = [await tourOf(e.id), await tourOf(f.id), await tourOf(g.id)];
    assert.equal(ve.format, "all"); assert.equal(ve.quali.K, 8);
    assert.equal(vf.format, "quali"); assert.equal(vf.quali.K, 4);
    assert.equal(vg.format, "knockout");
    for (const x of [e, f]) assert.equal((await call(h, "POST /tournaments/{id}/restart", { id: x.id, token: org, body: {} })).status, 200);
  }
});

test("byes: the organiser puts a round-1 loser into a bye, then carries on to round 2", async () => {
  const { h } = setup(), org = await orgToken(h);
  const t = (await create(h, { players: ["Al", "Bo", "Cy", "Di", "Ed", "Fi"], format: "byes", lucky: ["Al", "Bo"], tables: 3 })).body.tournament;
  const edit = (body, token = org) => call(h, "PATCH /tournaments/{id}", { id: t.id, token, body });
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  let v = await tour();
  assert.ok(T.held(v));
  const real = v.rounds[0].findIndex(m => !m.bye), bye = v.rounds[0].findIndex(m => m.bye);
  const m = v.rounds[0][real];
  assert.equal((await edit({ backIn: { name: m.b, mi: bye } })).status, 409, "nobody beaten yet");
  assert.equal((await edit({ setResult: { ri: 0, mi: real, winner: m.a, wa: 2, wb: 0 } })).status, 200);
  assert.equal((await edit({ backIn: { name: m.b, mi: bye } }, null)).status, 401);
  assert.equal((await edit({ backIn: { name: m.b, mi: bye } })).status, 200);
  v = await tour();
  assert.equal(v.rounds[0][bye].b, m.b); assert.ok(v.rounds[0][bye].table != null);
  assert.equal((await edit({ backOut: bye })).status, 200);
  assert.ok((await tour()).rounds[0][bye].bye);
  assert.equal((await edit({ carryOn: true })).status, 200);
  assert.ok(!T.held(await tour()));
  assert.equal((await edit({ carryOn: true })).status, 409);
});

test("a player withdraws and a result is corrected, by the organiser only", async () => {
  const { h } = setup(), org = await orgToken(h);
  const t = (await create(h, { players: ["Al", "Bo", "Cy", "Di"] })).body.tournament;
  const edit = (body, token = org) => call(h, "PATCH /tournaments/{id}", { id: t.id, token, body });
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  assert.equal((await edit({ withdraw: "Bo" }, null)).status, 401);
  assert.equal((await edit({ withdraw: "Zed" })).status, 404);
  assert.equal((await edit({ withdraw: "Bo" })).status, 200);
  assert.equal((await edit({ withdraw: "Bo" })).status, 409);
  let v = await tour();
  assert.deepEqual(v.out, ["Bo"]);
  assert.equal(T.matchOf(v, 0, 0).winner, "Al");
  assert.equal((await edit({ setResult: { ri: 0, mi: 1, winner: "Cy", wa: 2, wb: 1 } })).status, 400, "a semi-final is best of 5");
  assert.equal((await edit({ setResult: { ri: 0, mi: 1, winner: "Cy", wa: 3, wb: 1 } })).status, 200);
  v = await tour();
  assert.deepEqual([v.rounds[1][0].a, v.rounds[1][0].b], ["Al", "Cy"]);
  assert.equal((await edit({ setResult: { ri: 0, mi: 1, winner: "Cy", wa: 5, wb: 1 } })).status, 400);
  assert.equal((await edit({ setResult: { ri: 4, mi: 0, winner: "Cy", wa: 2, wb: 0 } })).status, 400);
});

test("a player is replaced mid-tournament: results so far keep their name, the new player shows as a replacement", async () => {
  const { h } = setup(), org = await orgToken(h);
  const t = (await create(h, { players: ["Al", "Bo", "Cy", "Di"] })).body.tournament;
  const edit = body => call(h, "PATCH /tournaments/{id}", { id: t.id, token: org, body });
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  assert.equal((await edit({ setResult: { ri: 0, mi: 0, winner: "Al", wa: 3, wb: 0 } })).status, 200);
  assert.equal((await edit({ rename: { from: "Al", to: "Ed" } })).status, 200);
  let v = await tour();
  const semi = T.matchOf(v, 0, 0), fin = v.rounds[1][0];
  assert.deepEqual([semi.a, semi.winner], ["Al", "Al"], "Al still won the semi-final");
  assert.equal(fin.a, "Ed");
  assert.equal(T.label(fin, fin.a), "Ed (Al replacement)");
  assert.equal(T.label(semi, semi.a), "Al");
  assert.deepEqual(T.lineup(v).map(x => x.label), ["Ed (Al replacement)", "Bo", "Cy", "Di"]);
  // Ed then hands over to Fi: still Al's place
  assert.equal((await edit({ rename: { from: "Ed", to: "Fi" } })).status, 200);
  v = await tour();
  assert.equal(T.label(v.rounds[1][0], v.rounds[1][0].a), "Fi (Al replacement)");
  assert.equal((await edit({ withdraw: "Di" })).status, 200);
  v = await tour();
  assert.deepEqual([T.matchOf(v, 0, 1).winner, T.matchOf(v, 0, 1).wo, v.rounds[1][0].b], ["Cy", true, "Cy"], "Di's opponent goes through");
  assert.equal((await edit({ rename: { from: "Di", to: "Gus" } })).status, 409);
  // Fi wins the final as Al's replacement
  assert.equal((await edit({ setResult: { ri: 1, mi: 0, winner: "Fi", wa: 4, wb: 1 } })).status, 200);
  assert.equal((await tour()).champion, "Fi");
});

test("a replacement in qualifying carries on the replaced player's results", () => {
  const t = T.buildTour(["Al", "Bo", "Cy", "Di", "Ed"], 2, "quali"); T.settle(t);
  const m0 = t.quali.matches[0];
  T.recordGameWin(t, m0, { gp: [m0.a, m0.b], hist: [] }, m0.a); T.recordGameWin(t, m0, { gp: [m0.a, m0.b], hist: [] }, m0.a);
  const winner = m0.winner;
  assert.ok(T.replace(t, winner, "Zed").ok);
  assert.equal(m0.winner, winner, "the played match keeps the real winner");
  const row = T.standings(t).find(r => r.name === "Zed");
  assert.deepEqual([row.w, row.place, row.label], [1, winner, `Zed (${winner} replacement)`]);
  assert.ok(!T.standings(t).some(r => r.name === winner));
  const rest = t.quali.matches.filter(m => !m.winner && (m.a === "Zed" || m.b === "Zed"));
  assert.equal(rest.length, 1);
  assert.match(T.replace(t, "Cy", "zed").error, /already playing/);
});

test("a replacement made after qualifying shows in the knockout only; the qualifying table keeps who played", () => {
  const t = T.buildTour(["Al", "Bo", "Cy", "Di", "Ed"], 2, "quali"); T.settle(t);
  const win = m => { T.recordGameWin(t, m, { gp: [m.a, m.b], hist: [] }, m.a); T.recordGameWin(t, m, { gp: [m.a, m.b], hist: [] }, m.a); };
  for (const m of t.quali.matches) win(m);
  assert.ok(T.qualiDone(t));
  const st = T.standings(t), top = st[0].name;
  assert.ok(T.replace(t, top, "Zed").ok);
  const after = T.standings(t);
  assert.deepEqual(after.map(r => r.label), st.map(r => r.label), "the qualifying table is unchanged");
  assert.ok(!after.some(r => r.name === "Zed"));
  const ko = t.rounds[0].find(m => m.a === "Zed" || m.b === "Zed");
  assert.ok(ko, "Zed plays the knockout");
  assert.equal(T.label(ko, "Zed"), `Zed (${top} replacement)`);
});

test("a late player joins: qualifying is reshuffled; the knockout needs a bye", async () => {
  const { h } = setup(), org = await orgToken(h);
  const t = (await create(h, { players: ["Al", "Bo", "Cy", "Di", "Ed"] })).body.tournament;
  const edit = (body, token = org) => call(h, "PATCH /tournaments/{id}", { id: t.id, token, body });
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  assert.equal((await edit({ addPlayer: "Fi" }, null)).status, 401);
  assert.equal((await edit({ addPlayer: "" })).status, 400);
  assert.equal((await edit({ addPlayer: "bo" })).status, 409);
  const r = await edit({ addPlayer: "Fi" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.added, { name: "Fi", extra: [], bye: null });
  const v = await tour();
  assert.equal(v.n, 6);
  assert.equal(v.quali.matches.filter(m => m.a === "Fi" || m.b === "Fi").length, 2);
  const list = (await call(h, "GET /tournaments", { token: org, query: { all: "1" } })).body.tournaments;
  assert.equal(list[0].players, 6);
  const k = (await create(h, { players: ["Al", "Bo", "Cy", "Di"] })).body.tournament;
  const r2 = await call(h, "PATCH /tournaments/{id}", { id: k.id, token: org, body: { addPlayer: "Fi" } });
  assert.equal(r2.status, 409);
  assert.match(r2.body.error, /no bye/);
});

test("a removed or knocked-out player can come back in someone else's place", async () => {
  const { h } = setup(), org = await orgToken(h);
  const t = (await create(h, { players: ["Al", "Bo", "Cy", "Di"] })).body.tournament;
  const edit = body => call(h, "PATCH /tournaments/{id}", { id: t.id, token: org, body });
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  assert.equal((await edit({ rename: { from: "Al", to: "Bo" } })).status, 409, "Bo is still playing");
  assert.equal((await edit({ withdraw: "Bo" })).status, 200);
  assert.deepEqual(T.outPlayers(await tour()), ["Bo"]);
  assert.equal((await edit({ rename: { from: "Al", to: "bo" } })).status, 200);
  let v = await tour();
  const semi = T.matchOf(v, 0, 0);
  assert.deepEqual([semi.a, semi.b, semi.winner, semi.wo], ["Al", "Bo", "Al", true], "the walkover stays as it was");
  assert.equal(T.label(v.rounds[1][0], v.rounds[1][0].a), "Bo (Al replacement)");
  assert.deepEqual(T.outPlayers(v).sort(), ["Al"]);
  // Cy beats Di in the other semi-final; Di comes back for Bo
  assert.equal((await edit({ setResult: { ri: 0, mi: 1, winner: "Cy", wa: 3, wb: 0 } })).status, 200);
  assert.equal((await edit({ rename: { from: "Bo", to: "Di" } })).status, 200);
  v = await tour();
  assert.deepEqual([v.rounds[1][0].a, v.rounds[1][0].b, T.matchOf(v, 0, 1).b], ["Di", "Cy", "Di"]);
  assert.equal(T.label(v.rounds[1][0], "Di"), "Di (Al replacement)");
});

test("a guest registered during a tournament gets the games they already played in it", async () => {
  const { h } = setup(), org = await orgToken(h);
  const bo = (await call(h, "POST /players", { body: { name: "Bo" } })).body.player;
  const t = (await create(h)).body.tournament;
  const tok = (await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: t.id, n: 0, body: {} })).body.token;
  await play(h, t, 0, tok, gameOps(structuredClone(t.tour), 0, 0, 0, "Al"));
  const link = body => call(h, "PATCH /tournaments/{id}", { id: t.id, token: org, body });
  assert.equal((await call(h, "PATCH /tournaments/{id}", { id: t.id, body: { linkPlayer: "Al" } })).status, 401);
  assert.equal((await link({ linkPlayer: "Al" })).status, 404, "not registered yet");
  assert.equal((await link({ linkPlayer: "Zed" })).status, 404);
  const al = (await call(h, "POST /players", { body: { name: "Al" } })).body.player;
  assert.equal(await played(h, al), 0);
  const r = await link({ linkPlayer: "al" });
  assert.deepEqual([r.status, r.body.linked], [200, 1]);
  assert.equal(await played(h, al), 1);
  const s = (await call(h, "GET /players/{id}/stats", { id: bo.id })).body;
  assert.equal(await played(h, bo), 1);
  assert.equal((await link({ linkPlayer: "Al" })).body.linked, 0, "only once");
  assert.equal(await played(h, al), 1);
  assert.equal(JSON.stringify(s).includes(al.id), true, "Bo's head-to-head knows it was Al");
});

test("renaming or merging a registered player renames them in live tournaments; fixing a spelling to a registered name links their games", async () => {
  const { h } = setup(), org = await orgToken(h);
  const al = (await call(h, "POST /players", { body: { name: "Al" } })).body.player;
  const bo = (await call(h, "POST /players", { body: { name: "Bo" } })).body.player;
  const rob = (await call(h, "POST /players", { body: { name: "Robert" } })).body.player;
  const t = (await create(h)).body.tournament;
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  assert.equal((await call(h, "PATCH /players/{id}", { id: al.id, token: org, body: { name: "Alan" } })).status, 200);
  assert.equal((await tour()).rounds[0][0].a, "Alan");
  assert.equal((await call(h, "POST /players/{id}/merge", { id: bo.id, token: org, body: { into: rob.id } })).status, 200);
  assert.equal((await tour()).rounds[0][0].b, "Robert");
  // Cy plays a game as a guest, then the organiser fixes the spelling to a registered player's name
  const cyd = (await call(h, "POST /players", { body: { name: "Cyd" } })).body.player;
  const v = await tour();
  const tok = (await call(h, "POST /tournaments/{id}/tables/{n}/claim", { id: t.id, n: 1, body: {} })).body.token;
  await play(h, t, 1, tok, gameOps(structuredClone(v), 1, 0, 1, "Cy"));
  assert.equal(await played(h, cyd), 0);
  assert.equal((await call(h, "PATCH /tournaments/{id}", { id: t.id, token: org, body: { fixName: { from: "Cy", to: "Cyd" } } })).status, 200);
  assert.equal(await played(h, cyd), 1);
});

test("someone knocked out who came back as a replacement under another name can be given the same name", async () => {
  const { h } = setup(), org = await orgToken(h);
  const t = (await create(h, { players: ["Al", "Bo", "Cy", "Di", "Ed"] })).body.tournament;
  const edit = body => call(h, "PATCH /tournaments/{id}", { id: t.id, token: org, body });
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  let v = await tour();
  for (const [mi, m] of v.quali.matches.entries()) {
    const w = [m.a, m.b].sort()[0]; // alphabetical winner: Ed loses everything
    assert.equal((await edit({ setResult: { ri: -1, mi, winner: w, wa: w === m.a ? 2 : 0, wb: w === m.b ? 2 : 0 } })).status, 200);
  }
  v = await tour();
  const ko = T.lineup(v).map(x => x.name).filter(n => T.activeNames(v).includes(n));
  assert.ok(!ko.includes("Ed"), "Ed didn't qualify");
  assert.equal((await edit({ rename: { from: "Al", to: "Eddie" } })).status, 200);
  assert.equal((await edit({ fixName: { from: "Cy", to: "eddie" } })).status, 409, "Cy and Eddie are both still playing");
  assert.equal((await edit({ fixName: { from: "Ed", to: "eddie" } })).status, 200, "Ed is out, so he can share the name");
  v = await tour();
  assert.deepEqual(T.lineup(v).filter(x => x.name === "Eddie").map(x => x.label).sort(), ["Eddie", "Eddie (Al replacement)"]);
});

test("approve each round: created with gate, the next round starts on carryOn; gate can be turned off", async () => {
  const { h } = setup(), org = await orgToken(h);
  const t = (await create(h, { players: ["Al", "Bo", "Cy", "Di"], gate: true })).body.tournament;
  const edit = (body, token = org) => call(h, "PATCH /tournaments/{id}", { id: t.id, token, body });
  const tour = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  let v = await tour();
  assert.equal(T.waitRound(v), 1);
  assert.equal((await edit({ carryOn: true }, null)).status, 401);
  assert.equal((await edit({ carryOn: true })).status, 200);
  assert.equal(T.waitRound(await tour()), null);
  assert.equal((await edit({ carryOn: true })).status, 409);
  const u = (await create(h, { players: ["Al", "Bo", "Cy", "Di"], gate: true })).body.tournament;
  assert.equal((await call(h, "PATCH /tournaments/{id}", { id: u.id, token: org, body: { gate: "yes" } })).status, 400);
  assert.equal((await call(h, "PATCH /tournaments/{id}", { id: u.id, token: org, body: { gate: false } })).status, 200);
  assert.equal(T.waitRound((await call(h, "GET /tournaments/{id}", { id: u.id })).body.tournament.tour), null);
});

test("groups: options sent at the start are checked, listed and kept by a restart", async () => {
  const { h } = setup(), org = await orgToken(h);
  const players = Array.from({ length: 43 }, (_, i) => `P${i + 1}`);
  assert.equal((await create(h, { players: players.slice(0, 5), format: "groups" })).status, 400, "too few for groups");
  assert.equal((await create(h, { players, format: "groups", grp: { size: 9 } })).status, 400);
  assert.equal((await create(h, { players, format: "groups", top: 44 })).status, 400);
  const t = (await create(h, { players, tables: 6, format: "groups", top: 16, grp: { size: 4, pick: "pos", one: true } })).body.tournament;
  const tourOf = async () => (await call(h, "GET /tournaments/{id}", { id: t.id })).body.tournament.tour;
  let v = await tourOf();
  assert.equal(v.format, "groups"); assert.equal(v.quali.groups.length, 11); assert.equal(v.quali.top, 16);
  assert.equal(v.quali.matches.filter(m => m.table != null).length, 6);
  const row = (await call(h, "GET /tournaments", { token: org, query: { all: "1" } })).body.tournaments[0];
  assert.equal(row.top, 16); assert.equal(row.grp.size, 4);
  assert.equal((await call(h, "POST /tournaments/{id}/restart", { id: t.id, token: org, body: {} })).status, 200);
  v = await tourOf();
  assert.equal(v.quali.groups.length, 11); assert.equal(v.quali.top, 16); assert.equal(v.quali.grp.one, true);
  // everyone through is kept too
  const all = (await create(h, { players: players.slice(0, 12), format: "groups", top: 12, grp: { size: 3 } })).body.tournament;
  assert.equal((await call(h, "POST /tournaments/{id}/restart", { id: all.id, token: org, body: {} })).status, 200);
  const va = (await call(h, "GET /tournaments/{id}", { id: all.id })).body.tournament.tour;
  assert.ok(va.quali.all); assert.equal(va.quali.groups.length, 4);
});
