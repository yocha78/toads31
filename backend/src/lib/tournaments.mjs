// Live tournaments (REQUIREMENTS 4.5). The organiser creates one; anyone with its link follows the tables
// and bracket; anyone at a table claims it (one tap, no PIN since 26 Nov 2026) and scores it from their own phone.
//   PK=TOURN#<code>  SK=META               → name, venue, status, ver, state (the bracket as JSON), claims, players (older ones also keep an unused pin)
//   PK=TOURNS        SK=T#<created>#<code> → list entry, so phones can find tournaments without the link
// The bracket is one item, changed with the same rules as the app (rules.cjs, a copy of app/js/rules.js).
// Every write is conditional on the version read, so two tables scoring at once never overwrite each other:
// the loser of a race reads again and reapplies its change.
import { GetCommand, PutCommand, QueryCommand, TransactWriteCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import Toads from "./rules.cjs";
import { cleanName, nameKey } from "./http.mjs";
import { saveGame, deleteGame, deleteGames, linkTournamentGames } from "./games.mjs";

const CODE = /^[A-Z0-9]{6}$/, CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const MAX_PLAYERS = 64, MAX_TABLES = 8, MAX_PUB_TABLE = 30;
const key = id => ({ PK: `TOURN#${id}`, SK: "META" });
const sha = s => createHash("sha256").update(s).digest("hex");
const same = (a, b) => timingSafeEqual(Buffer.from(sha(String(a))), Buffer.from(sha(String(b))));

// What everyone may see: never the claim tokens
export function publicView(item) {
  const claims = {};
  for (const [n, c] of Object.entries(item.claims || {})) claims[n] = { tag: c.tag, at: c.at };
  return {
    id: item.id, name: item.name, venue: item.venue || null, created: item.created, status: item.status,
    ver: item.ver, tour: JSON.parse(item.state), claims, calls: item.calls || [],
  };
}

// → {status:"created", tournament} | {status:"invalid", error}
export async function createTournament(db, table, input, now = new Date()) {
  const b = input || {};
  const name = cleanName(b.name, 40);
  if (!name) return { status: "invalid", error: "name must be 1 to 40 characters, without < or >" };
  const venue = b.venue == null || b.venue === "" ? null : cleanName(b.venue, 60);
  if (b.venue && !venue) return { status: "invalid", error: "venue is not valid" };
  if (!Array.isArray(b.players) || b.players.length < 2 || b.players.length > MAX_PLAYERS)
    return { status: "invalid", error: `players must list 2 to ${MAX_PLAYERS} names` };
  const players = b.players.map(p => cleanName(p, 24));
  if (players.some(p => !p)) return { status: "invalid", error: "a player name is not valid" };
  if (new Set(players.map(nameKey)).size !== players.length) return { status: "invalid", error: "player names must be different" };
  if (!Number.isInteger(b.tables) || b.tables < 1 || b.tables > MAX_TABLES) return { status: "invalid", error: `tables must be 1 to ${MAX_TABLES}` };
  if (b.first !== undefined && (!Number.isInteger(b.first) || b.first < 1 || b.first > MAX_PUB_TABLE)) return { status: "invalid", error: `first must be 1 to ${MAX_PUB_TABLE}` };

  // Qualifying matches per player (2 unless chosen); only used when there is a qualifying round
  const per = b.per === undefined ? 2 : b.per;
  if (!Toads.qualiPers(players.length).concat(2).includes(per))
    return { status: "invalid", error: "per must be a number of qualifying matches that works for these players" };
  // With 1 match each and an odd number, who goes straight through (else the last player)
  const free = b.free == null ? null : cleanName(b.free, 24);
  if (b.free != null && !players.includes(free)) return { status: "invalid", error: "free must be one of the players" };
  // Random byes: the players the organiser's preview drew for the byes (else drawn here)
  const lucky = Array.isArray(b.lucky) ? b.lucky.map(p => cleanName(p, 24)) : null;
  // Qualifying round: how many go through to the knockout (else as many as fit)
  // Groups: size, pick, one table each, blocks (see Toads.groupOpts); top is then 2 to the number of players
  const groups = Toads.fmtOf(b.format) === "groups";
  if (groups && !Toads.groupSizes(players.length).length) return { status: "invalid", error: "groups need at least 6 players" };
  if (groups && b.grp != null && (typeof b.grp !== "object" || Array.isArray(b.grp))) return { status: "invalid", error: "grp must be an object" };
  if (groups && b.grp && b.grp.size != null && !Toads.groupSizes(players.length).includes(b.grp.size))
    return { status: "invalid", error: "grp.size must be a group size that works for these players" };
  if (groups && b.top != null && !(Number.isInteger(b.top) && b.top >= 2 && b.top <= players.length))
    return { status: "invalid", error: "top must be 2 to the number of players" };
  if (!groups && b.top != null && !Toads.topsOf(players.length).concat(players.length & (players.length - 1) ? [] : [players.length]).includes(b.top))
    return { status: "invalid", error: "top must be 2, 4, 8… and fewer than the players" };
  const tour = Toads.buildTour(players, b.tables, Toads.fmtOf(b.format), undefined, per, free, lucky, b.top == null ? null : b.top, groups ? b.grp || null : null, b.gate === true);
  if (b.first > 1) tour.first = b.first;
  Toads.settle(tour); Toads.assignTables(tour);
  const created = now.toISOString();
  for (let tries = 0; tries < 5; tries++) {
    const id = Array.from({ length: 6 }, () => CHARS[randomInt(CHARS.length)]).join("");
    const item = {
      ...key(id), id, name, venue, created, status: "live", ver: 1, state: JSON.stringify(tour),
      claims: {}, players,
    };
    try {
      await db.send(new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: table, Item: item, ConditionExpression: "attribute_not_exists(PK)" } },
          { Put: { TableName: table, Item: { PK: "TOURNS", SK: `T#${created}#${id}`, id, name, venue, created } } },
        ],
      }));
      return { status: "created", tournament: publicView(item) };
    } catch (e) {
      if (e.name !== "TransactionCanceledException") throw e; // that code is taken: pick another
    }
  }
  throw new Error("could not find a free tournament code");
}

const load = async (db, table, id) =>
  typeof id === "string" && CODE.test(id) ? (await db.send(new GetCommand({ TableName: table, Key: key(id) }))).Item || null : null;

// since = the version the phone already has: then only {same:true} comes back, to keep polling cheap
export async function getTournament(db, table, id, since) {
  const item = await load(db, table, id);
  if (!item) return null;
  if (since != null && String(item.ver) === String(since)) return { same: true, ver: item.ver };
  return publicView(item);
}

// Tournaments still running (not ended by the organiser), newest first, however old
export async function listTournaments(db, table) {
  const r = await db.send(new QueryCommand({
    TableName: table, KeyConditionExpression: "PK = :pk AND SK >= :from",
    ExpressionAttributeValues: { ":pk": "TOURNS", ":from": "T#" }, ScanIndexForward: false, Limit: 100,
  }));
  const items = await Promise.all((r.Items || []).map(i => load(db, table, i.id)));
  return items.filter(item => item && item.status === "live").slice(0, 20).map(item => {
    const t = JSON.parse(item.state);
    // first/span/off: the pub tables it uses (off = taken out), so a pub's table code finds the right one of two tournaments
    return { id: item.id, name: item.name, venue: item.venue || null, created: item.created, champion: t.champion || null, first: t.first || 1, span: t.tables, off: t.off || [] };
  });
}

// Organiser's list: every tournament, newest first, with how far it got
export async function listAllTournaments(db, table) {
  const r = await db.send(new QueryCommand({
    TableName: table, KeyConditionExpression: "PK = :pk AND SK >= :from",
    ExpressionAttributeValues: { ":pk": "TOURNS", ":from": "T#" }, ScanIndexForward: false, Limit: 100,
  }));
  const items = await Promise.all((r.Items || []).map(i => load(db, table, i.id)));
  return items.filter(Boolean).map(item => {
    const t = JSON.parse(item.state);
    return {
      id: item.id, name: item.name, venue: item.venue || null, created: item.created, status: item.status,
      players: t.n, tables: t.tables - (t.off || []).length, first: t.first || 1, span: t.tables, champion: t.champion || null, format: t.format, per: t.quali ? t.quali.per || 2 : null, top: t.quali && (t.quali.all && t.quali.groups ? t.n : t.quali.top) || null, grp: t.quali && t.quali.grp || null,
      played: Toads.allMatches(t).filter(({ m }) => m.winner && !m.bye).length,
    };
  });
}

// Read, change, write if nobody else wrote in between, otherwise start again.
// change(item, tour) → {reply} to answer without writing, or {reply, write:true} after changing item/tour
async function mutate(db, table, id, change) {
  for (let tries = 0; tries < 8; tries++) {
    const item = await load(db, table, id);
    if (!item) return { status: 404, body: { error: "no such tournament" } };
    const tour = JSON.parse(item.state), r = await change(item, tour);
    if (!r.write) return r.reply;
    const was = item.ver;
    item.ver = was + 1; item.state = JSON.stringify(tour);
    try {
      await db.send(new PutCommand({
        TableName: table, Item: item, ConditionExpression: "ver = :v", ExpressionAttributeValues: { ":v": was },
      }));
      if (r.after) await r.after(item);
      return { ...r.reply, body: { ...r.reply.body, ver: item.ver } };
    } catch (e) {
      if (e.name !== "ConditionalCheckFailedException") throw e;
    }
  }
  return { status: 503, body: { error: "busy, try again" } };
}

const tableNo = (tour, n) => (/^\d+$/.test(String(n)) && Toads.tableOn(tour, Number(n)) ? Number(n) : null);
const closed = item => item.status !== "live" ? { reply: { status: 409, body: { error: "the tournament has ended" } } } : null;

// Claim table n: anyone may, no PIN. takeover = take it from another phone (e.g. its battery died).
// → token (kept by the phone, sent with every score) and tag (shown to everyone, so a phone sees it lost the claim)
export async function claimTable(db, table, id, n, input, now = new Date()) {
  const b = input || {};
  const first = await load(db, table, id);
  if (!first) return { status: 404, body: { error: "no such tournament" } };
  const token = randomBytes(18).toString("base64url"), tag = randomBytes(4).toString("hex");
  return mutate(db, table, id, (item, tour) => {
    const k = tableNo(tour, n);
    if (k == null) return { reply: { status: 404, body: { error: "no such table" } } };
    const shut = closed(item);
    if (shut) return shut;
    if (item.claims[k] && !b.takeover) return { reply: { status: 409, body: { error: "another phone is scoring this table", claimed: true } } };
    item.claims[k] = { hash: sha(token), tag, at: now.toISOString() };
    return { write: true, reply: { status: 200, body: { token, tag, table: k } } };
  });
}

// A TV screen called the players to table n (the megaphone): every other TV showing the tournament plays the
// same call when it next polls. The last few calls are kept, each numbered, with the screen that made it (from),
// so the screen that made it doesn't play it twice and two calls close together both reach every TV.
export async function callTable(db, table, id, n, input, now = new Date()) {
  const from = typeof (input || {}).from === "string" ? input.from.slice(0, 40) : "";
  return mutate(db, table, id, (item, tour) => {
    const k = tableNo(tour, n);
    if (k == null) return { reply: { status: 404, body: { error: "no such table" } } };
    const shut = closed(item);
    if (shut) return shut;
    const calls = item.calls || [], last = calls.length ? calls[calls.length - 1].n : 0;
    item.calls = [...calls, { n: last + 1, table: k, from, at: now.toISOString() }].slice(-5);
    return { write: true, reply: { status: 200, body: { called: true, n: last + 1 } } };
  });
}

const holds = (item, k, token) => !!(item.claims[k] && typeof token === "string" && same(sha(token), item.claims[k].hash));

// Give the table back: the phone scoring it, or the organiser
export async function releaseTable(db, table, id, n, input, organiser) {
  const token = (input || {}).token;
  return mutate(db, table, id, (item, tour) => {
    const k = tableNo(tour, n);
    if (k == null) return { reply: { status: 404, body: { error: "no such table" } } };
    if (!item.claims[k]) return { reply: { status: 200, body: { released: true, ver: item.ver } } };
    if (!organiser && !holds(item, k, token)) return { reply: { status: 403, body: { error: "this phone isn't scoring that table" } } };
    delete item.claims[k];
    return { write: true, reply: { status: 200, body: { released: true } } };
  });
}

// One change from the phone scoring table n (or the organiser): see applyOp in rules.js.
// A change already applied (a resend) answers OK without changing anything.
export async function playTable(db, table, id, n, input, organiser, now = new Date()) {
  const b = input || {}, op = b.op && typeof b.op === "object" ? { ...b.op } : null;
  if (!op) return { status: 400, body: { error: "op is missing" } };
  // Times come from the phone (it may have been offline); anything odd becomes now
  op.at = typeof op.at === "number" && op.at > now - 864e5 && op.at <= +now + 6e4 ? op.at : +now;
  let finished = null, undone = null;
  return mutate(db, table, id, (item, tour) => {
    const k = tableNo(tour, n);
    if (k == null) return { reply: { status: 404, body: { error: "no such table" } } };
    const shut = closed(item);
    if (shut) return shut;
    if (!organiser && !holds(item, k, b.token)) return { reply: { status: 403, body: { error: "this phone isn't scoring that table", lost: true } } };
    const r = Toads.applyOp(tour, k, op);
    if (r.ask) return { reply: { status: 400, body: { error: "say how many toads were thrown", ask: r.ask } } };
    if (r.error) return { reply: { status: r.conflict ? 409 : 400, body: { error: r.error } } };
    if (r.dup) return { reply: { status: 200, body: { dup: true, ver: item.ver } } };
    const m = Toads.matchOf(tour, op.ri, op.mi);
    finished = r.finished ? m.game : null;
    undone = op.t === "undoWin" ? op.gameId : null;
    return {
      write: true, reply: { status: 200, body: { ok: true } },
      // The game goes into the players' stats; an undone win takes it out again
      after: async it => {
        try {
          if (finished) await saveGame(db, table, {
            ...Toads.gameRecord(finished, { id: finished.id, mode: "single", venue: it.venue, started: finished.started, finished: op.at }),
            tournament: { id: it.id, name: it.name },
          });
          if (undone) await deleteGame(db, table, undone);
        } catch (e) {
          console.error("tournament game stats", e); // the tournament itself is saved; only the stats missed it
        }
      },
    };
  });
}

// Every name in the bracket, in the order the tournament was drawn
function drawOrder(item, tour) {
  if (Array.isArray(item.players)) return item.players;
  if (tour.quali) return tour.quali.draw.slice();
  return tour.rounds[0].flatMap(m => [m.a, m.b]).filter(Boolean);
}
// Fix the spelling of a player's name, everywhere it appears (results so far included)
function renameIn(tour, from, to) {
  const swap = v => (v === from ? to : v);
  for (const { m } of Toads.allMatches(tour)) {
    m.a = swap(m.a); m.b = swap(m.b); m.winner = swap(m.winner);
    if (m.as) m.as = Object.fromEntries(Object.entries(m.as).map(([k, v]) => [swap(k), swap(v)]));
    if (m.game) {
      m.game.gp = m.game.gp.map(swap);
      for (const h of m.game.hist) h.who = swap(h.who);
    }
    for (const g of m.games || []) if (g[from]) { g[to] = g[from]; delete g[from]; }
  }
  if (tour.quali) { tour.quali.draw = tour.quali.draw.map(swap); if (tour.quali.free) tour.quali.free = swap(tour.quali.free); if (tour.quali.groups) tour.quali.groups = tour.quali.groups.map(g => g.map(swap)); }
  if (tour.out) tour.out = tour.out.map(swap);
  if (tour.subs) tour.subs = Object.fromEntries(Object.entries(tour.subs).map(([k, v]) => [swap(k), swap(v)]));
  tour.champion = swap(tour.champion);
}
// A registered player was renamed or merged into another: use the new name in every live tournament they're in,
// so the tournament still knows them as registered. A tournament that already has someone by the new name is left alone.
export async function renameInTournaments(db, table, from, to) {
  if (!from || !to || from === to) return 0;
  const r = await db.send(new QueryCommand({
    TableName: table, KeyConditionExpression: "PK = :pk AND SK >= :from",
    ExpressionAttributeValues: { ":pk": "TOURNS", ":from": "T#" }, ScanIndexForward: false, Limit: 100,
  }));
  let done = 0;
  for (const entry of r.Items || []) {
    const res = await mutate(db, table, entry.id, (item, tour) => {
      if (item.status !== "live") return { reply: { status: 200, body: {} } };
      const all = Toads.everyone(tour);
      if (!all.includes(from) || !Toads.canRename(tour, from, to)) return { reply: { status: 200, body: {} } };
      renameIn(tour, from, to);
      item.players = drawOrder(item, tour).map(n => (n === from ? to : n));
      return { write: true, reply: { status: 200, body: { renamed: true } } };
    });
    if (res.body && res.body.renamed) done++;
  }
  return done;
}
const listKey = item => ({ PK: "TOURNS", SK: `T#${item.created}#${item.id}` });
const putList = (db, table, item) =>
  db.send(new PutCommand({ TableName: table, Item: { ...listKey(item), id: item.id, name: item.name, venue: item.venue, created: item.created } }));

// Organiser: change the name, venue or number of tables, correct a player's name, name the tables,
// or take one table out (only while no game has started on its match) and put it back.
// input {name?, venue?, tables?, first? (pub number of its first table), rename?: {from, to} (to replaces from for the matches to come), fixName?: {from, to} (spelling, everywhere), tableNames?: {n: name}, removeTable?: n, restoreTable?: n,
//        withdraw?: name (a player leaves), addPlayer?: name (a late player joins), linkPlayer?: name (just registered: link their games), setResult?: {ri, mi, winner, wa, wb},
//        backIn?: {name, mi} (a round-1 loser takes the bye in round-1 match mi), backOut?: mi (undo that), carryOn?: true (the round waiting for the organiser can start), gate?: bool (each round waits for carryOn)}
export async function editTournament(db, table, id, input) {
  const b = input || {};
  // A player of this tournament has just been registered (POST /players): their games so far join their stats
  if (b.linkPlayer !== undefined) {
    const item = await load(db, table, id);
    if (!item) return { status: 404, body: { error: "no such tournament" } };
    const tour = JSON.parse(item.state), nm = String(b.linkPlayer);
    if (!Toads.everyone(tour).some(n => nameKey(n) === nameKey(nm))) return { status: 404, body: { error: `${nm} isn't in this tournament` } };
    const r = await linkTournamentGames(db, table, item.id, nm);
    if (!r) return { status: 404, body: { error: `${nm} isn't a registered player yet` } };
    return { status: 200, body: { linked: r.linked, player: r.player, ver: item.ver } };
  }
  const name = b.name === undefined ? undefined : cleanName(b.name, 40);
  if (name === null || name === "") return { status: 400, body: { error: "name must be 1 to 40 characters, without < or >" } };
  const venue = b.venue === undefined ? undefined : b.venue === null || b.venue === "" ? null : cleanName(b.venue, 60);
  if (b.venue && !venue) return { status: 400, body: { error: "venue is not valid" } };
  if (b.tables !== undefined && (!Number.isInteger(b.tables) || b.tables < 1 || b.tables > MAX_TABLES)) return { status: 400, body: { error: `tables must be 1 to ${MAX_TABLES}` } };
  if (b.first !== undefined && (!Number.isInteger(b.first) || b.first < 1 || b.first > MAX_PUB_TABLE)) return { status: 400, body: { error: `first must be 1 to ${MAX_PUB_TABLE}` } };
  let tableNames = null;
  if (b.tableNames !== undefined) {
    if (!b.tableNames || typeof b.tableNames !== "object") return { status: 400, body: { error: "tableNames must map table numbers to names" } };
    tableNames = {};
    for (const [k, v] of Object.entries(b.tableNames)) {
      if (!/^\d+$/.test(k) || +k >= MAX_TABLES) return { status: 400, body: { error: "no such table" } };
      const nm = v == null || v === "" ? "" : cleanName(v, 20);
      if (nm === null) return { status: 400, body: { error: "a table name must be up to 20 characters, without < or >" } };
      tableNames[+k] = nm;
    }
  }
  let fix = null;
  if (b.fixName) {
    const to = cleanName(b.fixName.to, 24);
    if (typeof b.fixName.from !== "string" || !to) return { status: 400, body: { error: "the name must be 1 to 24 characters, without < or >" } };
    fix = { from: b.fixName.from, to };
  }
  let rename = null;
  if (b.rename) {
    const to = cleanName(b.rename.to, 24);
    if (typeof b.rename.from !== "string" || !to) return { status: 400, body: { error: "the new name must be 1 to 24 characters, without < or >" } };
    rename = { from: b.rename.from, to };
  }
  let add = null, added = null, linkAfter = null;
  if (b.addPlayer !== undefined) {
    add = cleanName(b.addPlayer, 24);
    if (!add) return { status: 400, body: { error: "the new player's name must be 1 to 24 characters, without < or >" } };
  }
  const r = await mutate(db, table, id, (item, tour) => {
    // Fix the spelling of a name, everywhere (not a replacement)
    if (fix && fix.from !== fix.to) {
      const all = Toads.everyone(tour);
      if (!all.includes(fix.from)) return { reply: { status: 404, body: { error: `${fix.from} isn't in this tournament` } } };
      if (!Toads.canRename(tour, fix.from, fix.to)) return { reply: { status: 409, body: { error: `${fix.to} is already playing in this tournament` } } };
      fix.to = all.find(n => n !== fix.from && nameKey(n) === nameKey(fix.to)) || fix.to;
      renameIn(tour, fix.from, fix.to);
      item.players = drawOrder(item, tour).map(n => (n === fix.from ? fix.to : n));
      linkAfter = fix;
    }
    // Replace a player: the new one takes over the matches still to play; results so far keep the old name
    if (rename && rename.from !== rename.to) {
      const r = Toads.replace(tour, rename.from, rename.to);
      if (r.error) return { reply: { status: r.missing ? 404 : 409, body: { error: r.error } } };
    }
    if (b.first !== undefined) { if (b.first > 1) tour.first = b.first; else delete tour.first; }
    if (b.tables !== undefined && b.tables !== tour.tables) {
      const k = Math.min(b.tables, Math.max(1, Math.floor(tour.n / 2)));
      // A table being taken away must not have a game going on it
      const busy = Toads.allMatches(tour).find(({ m }) => m.table != null && m.table >= k && !m.winner && m.game && !m.game.done);
      if (busy) return { reply: { status: 409, body: { error: `table ${busy.m.table + 1} has a game going: finish it first` } } };
      for (const { m } of Toads.allMatches(tour)) if (m.table != null && m.table >= k && !m.winner) m.table = null;
      tour.off = (tour.off || []).filter(x => x < k);
      if (tour.off.length >= k) return { reply: { status: 409, body: { error: "a tournament needs at least one table: put one back first" } } };
      for (const n of Object.keys(item.claims)) if (+n >= k) delete item.claims[n];
      tour.tables = k;
      Toads.assignTables(tour);
    }
    if (b.removeTable !== undefined) {
      const k = tableNo(tour, b.removeTable);
      if (k == null) return { reply: { status: 404, body: { error: "no such table" } } };
      if (tour.tables - (tour.off || []).length <= 1) return { reply: { status: 409, body: { error: "a tournament needs at least one table" } } };
      const started = Toads.allMatches(tour).find(({ m }) => m.table === k && !m.winner && m.game);
      if (started) return { reply: { status: 409, body: { error: `${Toads.tableName(tour, k)} has a match under way: finish it first` } } };
      for (const { m } of Toads.allMatches(tour)) if (m.table === k && !m.winner) m.table = null;
      delete item.claims[k];
      tour.off = [...(tour.off || []), k];
      Toads.assignTables(tour);
    }
    if (b.restoreTable !== undefined) {
      const k = Number(b.restoreTable);
      if (!(tour.off || []).includes(k)) return { reply: { status: 404, body: { error: "that table wasn't taken out" } } };
      tour.off = tour.off.filter(x => x !== k);
      Toads.assignTables(tour);
    }
    // A player leaves early: their matches to come are walkovers
    if (b.withdraw !== undefined) {
      const r = Toads.withdraw(tour, String(b.withdraw));
      if (r.error) return { reply: { status: /isn't/.test(r.error) ? 404 : 409, body: { error: r.error } } };
    }
    // A late player joins: qualifying reshuffles the matches still waiting; the knockout needs a free bye
    if (add) {
      const shut = closed(item);
      if (shut) return shut;
      const names = drawOrder(item, tour);
      if (Toads.everyone(tour).some(n => nameKey(n) === nameKey(add))) return { reply: { status: 409, body: { error: `${add} is already in this tournament` } } };
      if (names.length >= MAX_PLAYERS) return { reply: { status: 409, body: { error: `a tournament has at most ${MAX_PLAYERS} players` } } };
      const r = Toads.addPlayer(tour, add);
      if (r.error) return { reply: { status: 409, body: { error: r.error } } };
      item.players = [...names, add];
      added = { name: add, extra: r.extra, bye: r.bye || null, ...(r.group ? { group: r.group } : {}) };
    }
    // Knockouts with round-1 byes: losers back into byes, then round 2 when the organiser says so
    if (b.backIn !== undefined) {
      const r = Toads.backIn(tour, String((b.backIn || {}).name), Number((b.backIn || {}).mi));
      if (r.error) return { reply: { status: 409, body: { error: r.error } } };
    }
    if (b.backOut !== undefined) {
      const r = Toads.backOut(tour, Number(b.backOut));
      if (r.error) return { reply: { status: 409, body: { error: r.error } } };
    }
    // Organiser: approve each round before it starts, or not
    if (b.gate !== undefined) {
      if (typeof b.gate !== "boolean") return { reply: { status: 400, body: { error: "gate must be true or false" } } };
      Toads.setGate(tour, b.gate);
    }
    if (b.carryOn) {
      const r = Toads.carryOn(tour);
      if (r.error) return { reply: { status: 409, body: { error: r.error } } };
    }
    // Set or correct a match result {ri, mi, winner, wa, wb}
    if (b.setResult !== undefined) {
      const r = Toads.setResult(tour, b.setResult || {});
      if (r.error) return { reply: { status: r.conflict ? 409 : 400, body: { error: r.error } } };
    }
    if (tableNames) {
      tour.names = { ...(tour.names || {}) };
      for (const [k, v] of Object.entries(tableNames)) { if (v) tour.names[k] = v; else delete tour.names[k]; }
    }
    if (name !== undefined) item.name = name;
    if (venue !== undefined) item.venue = venue;
    return { write: true, reply: { status: 200, body: added ? { saved: true, added } : { saved: true } }, after: async it => {
      if (name !== undefined || venue !== undefined) await putList(db, table, it);
      // Spelling fixed to a registered player's name: the games they played here join their stats
      if (linkAfter) await linkTournamentGames(db, table, it.id, linkAfter.to, linkAfter.from);
    } };
  });
  return r;
}

// Organiser: start again from the draw, with the same players and tables. Phones scoring it lose their
// tables, and (unless keepGames) the games it already saved leave the players' stats.
export async function restartTournament(db, table, id, input) {
  const keepGames = !!(input || {}).keepGames;
  const r = await mutate(db, table, id, (item, tour) => {
    // Replacements play under their own names from the new draw
    const fresh = Toads.buildTour(drawOrder(item, tour).map(p => (tour.subs && tour.subs[p]) || p), tour.tables, Toads.fmtOf(tour.format), undefined, tour.quali ? tour.quali.per || 2 : 2, tour.quali && tour.quali.free ? Toads.holder(tour, tour.quali.free) : null,
      tour.format === "byes" ? tour.rounds[0].filter(m => m.bye).map(m => Toads.holder(tour, Toads.placeOf(m, m.a))) : null,
      tour.quali && (tour.quali.groups && tour.quali.all ? tour.n : tour.quali.top) || null, tour.quali && tour.quali.grp || null, !!tour.gate);
    if (tour.names) fresh.names = tour.names;
    if (tour.off) fresh.off = tour.off.filter(k => k < fresh.tables);
    Toads.settle(fresh); Toads.assignTables(fresh);
    Object.keys(tour).forEach(k => delete tour[k]); Object.assign(tour, fresh);
    item.status = "live"; item.claims = {};
    return { write: true, reply: { status: 200, body: { restarted: true } } };
  });
  if (r.status === 200 && !keepGames) r.body.gamesDeleted = await deleteGames(db, table, { tournament: id });
  return r;
}

// Organiser: end it (scoring stops, everyone still sees the result) or delete it
export async function endTournament(db, table, id) {
  return mutate(db, table, id, item => {
    if (item.status === "ended") return { reply: { status: 200, body: { ended: true, ver: item.ver } } };
    item.status = "ended"; item.claims = {};
    return { write: true, reply: { status: 200, body: { ended: true } } };
  });
}
// withGames: also take its saved games out of the players' stats. → false when there is no such tournament
export async function deleteTournament(db, table, id, withGames) {
  const item = await load(db, table, id);
  if (!item) return false;
  await db.send(new DeleteCommand({ TableName: table, Key: listKey(item) }));
  await db.send(new DeleteCommand({ TableName: table, Key: key(item.id) }));
  return { deleted: true, gamesDeleted: withGames ? await deleteGames(db, table, { tournament: item.id }) : 0 };
}
