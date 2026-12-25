// Rule tests from REQUIREMENTS.md section 6. Run with: npm test
const test=require("node:test");
const assert=require("node:assert/strict");
const T=require("../app/js/rules.js");

// Play a list of turns; each entry is a score, or [score, toadsUsed] for an ambiguous finish
function play(g,turns){let r;for(const t of turns)r=Array.isArray(t)?T.playTurn(g,t[0],t[1]):T.playTurn(g,t);return r}
const names=n=>Array.from({length:n},(_,i)=>"P"+(i+1));
// Win a match game for name: a stub game history is enough for the rules
const winGame=(tour,m,name)=>T.recordGameWin(tour,m,{gp:[m.a,m.b],hist:[]},name);
const winMatch=(tour,m,name)=>{winGame(tour,m,name);winGame(tour,m,name)};

test("toads per turn: 2, then 3, then 4, capped by points left",()=>{
  assert.equal(T.coinsFor(0,31),2);
  assert.equal(T.coinsFor(1,31),3);
  assert.equal(T.coinsFor(2,31),4);
  assert.equal(T.coinsFor(9,31),4);
  assert.equal(T.coinsFor(5,3),3);
  assert.equal(T.coinsFor(5,1),1);
  assert.equal(T.coinsFor(0,1),1);
});

test("third player's first turn is already 4 toads",()=>{
  const g=T.newG(["A","B","C"]);
  play(g,[0,0]);
  assert.equal(T.coinsFor(g.hist.length,g.rem[g.cur]),4);
  assert.equal(g.cur,2);
});

test("keypad shows 0 to 2 × toads, with busts marked",()=>{
  assert.deepEqual(T.keypad(2,31).map(k=>k.n),[0,1,2,3,4]);
  assert.equal(T.keypad(4,31).length,9);
  assert.deepEqual(T.keypad(3,3).filter(k=>k.bust).map(k=>k.n),[4,5,6]);
  assert.deepEqual(T.keypad(1,1).map(k=>k.n),[0,1,2]);
});

test("bust leaves the score alone and passes play on",()=>{
  const g=T.newG(["A","B"]);
  g.rem=[5,20];g.hist=[{},{}];
  const r=T.playTurn(g,6);
  assert.equal(r.bust,true);
  assert.equal(g.rem[0],5);
  assert.equal(g.cur,1);
  assert.equal(g.hist.at(-1).bust,true);
});

test("rounds advance when play returns to the first player",()=>{
  const g=T.newG(["A","B"]);
  play(g,[2,2]);
  assert.equal(g.round,2);
  assert.equal(g.cur,0);
});

test("ambiguous finish asks how many toads, from ceil(n/2) to toads available",()=>{
  assert.deepEqual(T.finishChoices(5,4),[3,4]);
  assert.deepEqual(T.finishChoices(1,1),[]);
  assert.deepEqual(T.finishChoices(8,4),[]);
  assert.deepEqual(T.finishChoices(3,3),[2,3]);
  assert.deepEqual(T.finishChoices(2,2),[1,2]);
});

test("ambiguous finish records nothing until answered, then uses the answer",()=>{
  const g=T.newG(["A","B"]);
  g.rem=[5,20];g.hist=[{},{}];
  const ask=T.playTurn(g,5);
  assert.deepEqual(ask,{ask:[3,4],toads:4});
  assert.equal(g.hist.length,2);
  assert.equal(g.rem[0],5);
  const r=T.playTurn(g,5,3);
  assert.equal(r.won,true);
  assert.equal(g.rem[0],0);
  assert.equal(g.hist.at(-1).c,3);
});

test("needing 1 with 1 toad finishes straight away",()=>{
  const g=T.newG(["A","B"]);
  g.rem=[1,20];g.hist=[{},{}];
  assert.equal(T.playTurn(g,1).won,true);
});

test("average per toad counts bust points and the toads the player said they threw",()=>{
  const g=T.newG(["A","B"]);
  // A: 4 (2 toads), B: 0 (3 toads), A: 8 (4), B: 1 (4), A: 8 (4), …
  play(g,[4,0,8,1,8,1,8,1]);
  assert.equal(g.rem[0],3);
  play(g,[6]);            // A busts on 3: 3 toads, 6 points thrown
  play(g,[0]);            // B
  assert.equal(play(g,[[3,2]]).won,true);  // A finishes on 3 with 2 of 3 toads
  const s=T.sideStats(g,0);
  assert.equal(s.pts,4+8+8+8+6+3);
  assert.equal(s.toads,2+4+4+4+3+2);
  assert.equal(s.avg.toFixed(2),"1.95");
});

test("duo partners alternate on each team turn, with their own stats",()=>{
  const g=T.newG(["Reds","Blues"]);
  g.members={Reds:["Al","Bo"],Blues:["Cy","Di"]};
  assert.equal(T.throwerOf(g,0),"Al");
  play(g,[2]);
  assert.equal(T.throwerOf(g,1),"Cy");
  play(g,[3]);
  assert.equal(T.throwerOf(g,0),"Bo");
  const r=T.playTurn(g,4);
  assert.equal(r.who,"Bo");
  assert.equal(r.team,"Reds");
  play(g,[1]);
  assert.equal(T.throwerOf(g,0),"Al");
  assert.deepEqual(T.playerStats(g,"Al"),{pts:2,toads:2,avg:1});
  assert.deepEqual(T.playerStats(g,"Bo"),{pts:4,toads:4,avg:1});
  assert.equal(T.sideStats(g,0).pts,6);
});

test("undo restores score, thrower and round; undo on an empty game does nothing",()=>{
  const g=T.newG(["A","B"]);
  assert.equal(T.undoTurn(g),undefined);
  play(g,[3,4]);
  assert.equal(g.round,2);
  T.undoTurn(g);
  assert.deepEqual([g.rem[1],g.cur,g.round,g.hist.length],[31,1,1,1]);
  T.undoTurn(g);
  assert.deepEqual([g.rem[0],g.cur,g.round,g.hist.length],[31,0,1,0]);
});

test("undo of the winning throw reopens the game",()=>{
  const g=T.newG(["A","B"]);
  g.rem=[8,20];g.hist=[{},{},{},{}];
  assert.equal(T.playTurn(g,8).won,true);
  T.undoTurn(g);
  assert.equal(g.rem[0],8);
  assert.equal(g.cur,0);
});

test("knockout sizes and seeding",()=>{
  assert.deepEqual([2,3,4,5,7,8,9,15,16,17].map(T.knockSize),[2,2,4,4,4,8,8,8,16,16]);
  assert.deepEqual(T.seedOrder(4),[1,4,2,3]);
  assert.deepEqual(T.seedOrder(8),[1,8,4,5,2,7,3,6]);
});

test("power-of-two players: straight knockout in list order",()=>{
  const t=T.buildTour(names(4),2,"quali");
  assert.equal(t.format,"knockout");
  assert.equal(t.quali,null);
  assert.deepEqual(t.rounds[0].map(m=>[m.a,m.b]),[["P1","P2"],["P3","P4"]]);
  assert.equal(t.rounds.length,2);
});

test("byes format, 2 to 8 players: byes only in round 1 and each player appears once",()=>{
  for(let n=2;n<=8;n++){
    let seed=n;const rand=()=>(seed=(seed*9301+49297)%233280)/233280;
    const t=T.buildTour(names(n),1,"byes",rand);
    const K=T.knockSize(n), bracket=K===n?n:K*2;
    const r0=t.rounds[0];
    assert.equal(r0.length,bracket/2,`n=${n}`);
    const placed=r0.flatMap(m=>[m.a,m.b]).filter(Boolean).sort();
    assert.deepEqual(placed,names(n).sort(),`n=${n}`);
    assert.equal(r0.filter(m=>m.bye).length,bracket-n,`n=${n}`);
    for(const r of t.rounds.slice(1))assert.equal(r.filter(m=>m.bye).length,0,`n=${n} later byes`);
  }
});

test("qualifying round: everyone plays 2 matches, top K are seeded into the knockout",()=>{
  for(const n of [3,5,6,7]){
    const t=T.buildTour(names(n),2,"quali");
    assert.equal(t.format,"quali");
    const K=T.knockSize(n);
    assert.equal(t.quali.K,K);
    const count={};for(const m of t.quali.matches)for(const p of [m.a,m.b])count[p]=(count[p]||0)+1;
    assert.ok(Object.values(count).every(c=>c===2),`n=${n}`);
    assert.equal(t.rounds[0].length,K/2);
  }
  const t=T.buildTour(names(5),2,"quali");
  T.settle(t);
  assert.equal(t.rounds[0][0].a,null);
  // P1 wins both matches, P2 one, …: standings decide the seeds
  for(const m of t.quali.matches){
    const win=[m.a,m.b].sort()[0];
    winMatch(t,m,win);
  }
  assert.equal(T.qualiDone(t),true);
  const st=T.standings(t);
  assert.equal(st[0].name,"P1");
  assert.equal(st[0].w,2);
  assert.deepEqual(t.rounds[0].map(m=>[m.a,m.b]),[[st[0].name,st[3].name],[st[1].name,st[2].name]]);
});

test("qualifying: the organiser picks how many matches each player plays",()=>{
  assert.deepEqual(T.qualiPers(7),[1,2,4,6]);
  assert.deepEqual(T.qualiPers(6),[1,2,3,4,5]);
  assert.deepEqual(T.qualiPers(26),[1,2,3,4,5,6]);
  for(const [n,per] of [[7,4],[7,6],[6,1],[6,3],[6,5],[26,3],[26,6],[12,4]]){
    const t=T.buildTour(names(n),4,"quali",undefined,per), q=t.quali;
    assert.equal(q.per,per);
    assert.equal(q.matches.length,n*per/2,`${n} players, ${per} each`);
    const opp={};for(const m of q.matches){(opp[m.a]??=[]).push(m.b);(opp[m.b]??=[]).push(m.a)}
    for(const p of names(n)){assert.equal(opp[p].length,per,`${p} with ${n}/${per}`);assert.equal(new Set(opp[p]).size,per,"never the same opponent twice");assert.ok(!opp[p].includes(p))}
  }
  // an odd number with an odd count of players can't work: back to 2
  assert.equal(T.buildTour(names(7),2,"quali",undefined,3).quali.matches.length,7);
  assert.equal(T.buildTour(names(7),2,"quali").quali.per,2);
});

test("match is first to 2 games and winners move on",()=>{
  const t=T.buildTour(names(4),2,"knockout");
  T.settle(t);
  const [m1,m2]=t.rounds[0];
  winGame(t,m1,"P1");
  assert.equal(m1.winner,null);
  assert.equal(T.gameNo(m1),2);
  winGame(t,m1,"P2");
  winGame(t,m1,"P1");
  assert.equal(m1.winner,"P1");
  assert.equal(t.rounds[1][0].a,"P1");
  assert.equal(t.rounds[1][0].b,null);
  T.undoGameWin(t,m1,"P1");
  assert.equal(m1.winner,null);
  assert.equal(t.rounds[1][0].a,null);
  winGame(t,m1,"P1");
  winMatch(t,m2,"P4");
  winMatch(t,t.rounds[1][0],"P4");
  assert.equal(t.champion,"P4");
});

test("table assignment: earliest round first, one table per player, capped by tables",()=>{
  const t=T.buildTour(names(8),2,"knockout");
  assert.equal(t.tables,2);
  T.settle(t);T.assignTables(t);
  // top and bottom halves of the bracket take turns: matches 1 and 3 first, then 2 and 4
  assert.deepEqual(t.rounds[0].map(m=>m.table),[0,null,1,null]);
  winMatch(t,t.rounds[0][0],"P1");
  T.assignTables(t);
  assert.equal(t.rounds[0][1].table,0);
  // a qualifying player is never on two tables at once
  const q=T.buildTour(names(5),8,"quali");
  T.settle(q);T.assignTables(q);
  const live=T.allMatches(q).filter(({m})=>m.table!=null).map(({m})=>m);
  const players=live.flatMap(m=>[m.a,m.b]);
  assert.equal(new Set(players).size,players.length);
  assert.equal(q.tables,2);
});

test("knockout rounds alternate the top and bottom halves of the bracket",()=>{
  assert.deepEqual(T.playOrder(T.buildTour(names(16),8,"knockout")).filter(x=>x.ri===0).map(x=>x.mi),[0,4,2,6,1,5,3,7]);
  // one table, 16 players: each new match comes from the other half to the last one
  const t=T.buildTour(names(16),1,"knockout");T.settle(t);T.assignTables(t);
  const seen=[];
  while(seen.length<8){
    const i=t.rounds[0].findIndex(m=>m.table===0&&!m.winner);seen.push(i);
    winMatch(t,t.rounds[0][i],t.rounds[0][i].a);T.assignTables(t);
  }
  assert.deepEqual(seen,[0,4,2,6,1,5,3,7]);
  // quarter-finals then go 1,3,2,4, semi-finals top then bottom
  const qf=[];while(qf.length<4){const i=t.rounds[1].findIndex(m=>m.table===0&&!m.winner);qf.push(i);winMatch(t,t.rounds[1][i],t.rounds[1][i].a);T.assignTables(t)}
  assert.deepEqual(qf,[0,2,1,3]);
});

test("tables are capped at the number of first-round matches",()=>{
  assert.equal(T.buildTour(names(4),8,"knockout").tables,2);
  assert.equal(T.buildTour(names(3),8,"byes").tables,1);
});

test("round names",()=>{
  const t=T.buildTour(names(16),1,"knockout");
  assert.deepEqual([0,1,2,3,-1].map(ri=>T.roundName(t,ri)),["Round 1","Quarter-finals","Semi-finals","Final","Qualifying"]);
});

test("a player who withdraws gives walkovers, drops to the bottom of qualifying, and never goes through",()=>{
  const t=T.buildTour(names(6),2,"quali");T.settle(t);T.assignTables(t);
  // P1 v P2 has a game going; P1 leaves
  const m0=T.matchOf(t,-1,0);m0.game={done:false};
  assert.ok(T.withdraw(t,"P1").ok);
  assert.match(T.withdraw(t,"P1").error,/already/);
  assert.match(T.withdraw(t,"Zed").error,/isn't/);
  const p1=t.quali.matches.filter(m=>m.a==="P1"||m.b==="P1");
  assert.equal(p1.length,2);
  for(const m of p1){assert.ok(m.wo);assert.notEqual(m.winner,"P1");assert.equal(m.game,null)}
  // finish the rest: the first player of each match wins
  for(const m of t.quali.matches)if(!m.winner)winMatch(t,m,m.a);
  const st=T.standings(t);
  assert.equal(st.at(-1).name,"P1");
  assert.ok(!t.rounds[0].some(m=>m.a==="P1"||m.b==="P1"));
});

test("a knockout walkover moves the other player on",()=>{
  const t=T.buildTour(names(4),2,"knockout");T.settle(t);
  T.withdraw(t,"P2");
  assert.equal(t.rounds[0][0].winner,"P1");
  winMatch(t,t.rounds[0][1],"P4");
  assert.equal(t.rounds[1][0].a,"P1");assert.equal(t.rounds[1][0].b,"P4");
  T.withdraw(t,"P4");
  assert.equal(t.champion,"P1");
});

test("the organiser sets or corrects a result until a game is played on the back of it",()=>{
  const t=T.buildTour(names(8),2,"knockout");T.settle(t);T.assignTables(t);
  const m=t.rounds[0][0];
  assert.match(T.setResult(t,{ri:0,mi:0,winner:"P1",wa:3,wb:0}).error,/games/,"quarter-finals are best of 3");
  assert.match(T.setResult(t,{ri:0,mi:0,winner:"P9",wa:2,wb:0}).error,/winner/);
  assert.ok(T.setResult(t,{ri:0,mi:0,winner:"P1",wa:2,wb:1}).ok);
  assert.equal(t.rounds[1][0].a,"P1");
  assert.ok(T.setResult(t,{ri:0,mi:0,winner:"P2",wa:0,wb:2}).ok,"corrected");
  assert.equal(t.rounds[1][0].a,"P2");assert.equal(m.wb,2);
  winMatch(t,t.rounds[0][1],"P3");T.assignTables(t);
  t.rounds[1][0].game={done:false};
  assert.match(T.setResult(t,{ri:0,mi:0,winner:"P1",wa:2,wb:0}).error,/back of this result/);
  assert.match(T.setResult(t,{ri:1,mi:0,winner:"P2",wa:2,wb:0}).error,/3 games/,"semi-finals are best of 5");
  assert.match(T.setResult(t,{ri:1,mi:0,winner:"P2",wa:3,wb:0}).error,/being played/);
});

const qCount=(t,p)=>t.quali.matches.filter(m=>m.a===p||m.b===p).length;
test("a late player joins qualifying: waiting matches are split, played and started ones stay where they are",()=>{
  const t=T.buildTour(names(6),2,"quali");T.settle(t);T.assignTables(t);
  winMatch(t,t.quali.matches[0],"P1");T.assignTables(t);
  const before=t.quali.matches.map(m=>({a:m.a,b:m.b,table:m.table,winner:m.winner}));
  const onTable=t.quali.matches.map((m,i)=>i).filter(i=>t.quali.matches[i].table!=null&&!t.quali.matches[i].winner);
  assert.ok(onTable.length);
  const r=T.addPlayer(t,"Zed");
  assert.ok(r.ok);assert.deepEqual(r.extra,[]);
  assert.equal(t.n,7);assert.ok(t.quali.draw.includes("Zed"));
  assert.deepEqual(t.quali.matches[0],{...t.quali.matches[0],...before[0]},"played match unchanged");
  for(const i of onTable)assert.deepEqual([t.quali.matches[i].a,t.quali.matches[i].b],[before[i].a,before[i].b],"called match unchanged");
  for(const p of [...names(6),"Zed"])assert.equal(qCount(t,p),2,p+" still plays 2");
  const zed=t.quali.matches.filter(m=>m.a==="Zed"||m.b==="Zed").map(m=>m.a==="Zed"?m.b:m.a);
  assert.equal(new Set(zed).size,2,"Zed meets two different players");
  assert.match(T.addPlayer(t,"zed").error,/already/);
  // 7 players: top 4 still go through; finish and check the knockout fills
  for(const m of t.quali.matches)if(!m.winner)winMatch(t,m,m.a);
  assert.equal(t.rounds[0].length,2);assert.ok(t.rounds[0].every(m=>m.a&&m.b));
});

test("a late player who makes a power of two grows the knockout; with nothing waiting they play others directly",()=>{
  const t=T.buildTour(names(7),3,"quali");T.settle(t);
  for(const m of t.quali.matches)winMatch(t,m,m.a);
  // qualifying finished: P8 is too late
  assert.match(T.addPlayer(t,"P8").error,/Qualifying is over/);
  const u=T.buildTour(names(7),3,"quali");T.settle(u);
  for(const m of u.quali.matches.slice(0,-1))winMatch(u,m,m.a);
  u.quali.matches.at(-1).table=0; // the last match is called to a table: nothing waits
  const r=T.addPlayer(u,"P8");
  assert.ok(r.ok);
  assert.equal(qCount(u,"P8"),2);
  assert.equal(r.extra.length,2,"two direct matches: those players play an extra one");
  assert.equal(u.quali.K,8);assert.equal(u.rounds.length,3);
});

test("a late player takes a knockout bye, only while the bye player's next match hasn't started",()=>{
  const t=T.buildTour(names(6),2,"byes",()=>0.5);T.settle(t);T.assignTables(t);
  const byes=t.rounds[0].filter(m=>m.bye);assert.equal(byes.length,2);
  const r=T.addPlayer(t,"Gus");
  assert.ok(r.ok);assert.equal(r.bye,byes[0].a);
  assert.equal(byes[0].b,"Gus");assert.ok(!byes[0].bye);assert.equal(byes[0].winner,null);
  assert.equal(t.n,7);
  // the other bye: its next match starts, then nobody else can join
  const j=t.rounds[0].indexOf(byes[1]), nx=t.rounds[1][Math.floor(j/2)], other=t.rounds[0][j^1];
  winMatch(t,other,other.a);T.assignTables(t);nx.game={done:false};
  assert.match(T.addPlayer(t,"Hal").error,/no bye left/);
  const k=T.buildTour(names(4),2,"knockout");T.settle(k);
  assert.match(T.addPlayer(k,"Hal").error,/no bye left/);
});

test("format all: everyone goes through, byes for the top seeds (28 players → 32, 4 byes)",()=>{
  const t=T.buildTour(names(28),4,"all");T.settle(t);T.assignTables(t);
  assert.equal(t.format,"all");assert.equal(t.quali.K,32);assert.ok(t.quali.all);
  assert.equal(T.goThrough(t.quali),28);assert.equal(T.byeCount(t.quali),4);
  assert.equal(t.rounds.length,5);assert.equal(t.rounds[0].length,16);
  assert.equal(t.rounds[0].filter(m=>m.bye).length,4);
  assert.ok(t.rounds[0].every(m=>!m.a&&!m.winner),"nobody seated before qualifying is over");
  // play qualifying: lower draw number always wins
  for(let guard=0;guard<500&&!T.qualiDone(t);guard++){
    const m=t.quali.matches.find(m=>!m.winner);
    winMatch(t,m,+m.a.slice(1)<+m.b.slice(1)?m.a:m.b);T.settle(t);T.assignTables(t);
  }
  assert.ok(T.qualiDone(t));
  const st=T.standings(t), seeds=T.seedOrder(32);
  const r0=t.rounds[0], seated=r0.flatMap(m=>[m.a,m.b]).filter(Boolean);
  assert.equal(new Set(seated).size,28,"all 28 in the knockout, once each");
  r0.forEach((m,j)=>{
    assert.equal(m.a,st[seeds[2*j]-1].name);
    if(m.bye){assert.ok(seeds[2*j]<=4);assert.equal(m.b,null);assert.equal(m.winner,m.a)}
    else{assert.equal(m.b,st[seeds[2*j+1]-1].name);assert.equal(m.winner,null)}
  });
  // the bye players wait in round 2 for their round-1 opponents' winners
  const top=r0.find(m=>m.bye&&m.a===st[0].name), j=r0.indexOf(top), nx=t.rounds[1][Math.floor(j/2)];
  assert.equal(nx.a,st[0].name);assert.equal(nx.b,null);
  const other=r0[j^1];winMatch(t,other,other.a);T.settle(t);
  assert.equal(nx.b,other.a);
  // nobody can join once qualifying is over
  assert.match(T.addPlayer(t,"Late").error,/Qualifying is over/);
});

test("format all: a late player during qualifying resizes the byes; plays to a champion",()=>{
  const t=T.buildTour(names(6),2,"all");T.settle(t);
  assert.equal(t.quali.K,8);assert.equal(T.byeCount(t.quali),2);
  assert.ok(T.addPlayer(t,"Gus").ok);
  assert.equal(t.quali.K,8);assert.equal(T.byeCount(t.quali),1);assert.equal(t.rounds[0].filter(m=>m.bye).length,1);
  for(let guard=0;guard<500&&!t.champion;guard++){
    const m=T.allMatches(t).map(x=>x.m).find(m=>m.a&&m.b&&!m.winner);
    winMatch(t,m,m.a);T.settle(t);T.assignTables(t);
  }
  assert.ok(t.champion);
  assert.equal(T.buildTour(names(8),2,"all").format,"knockout","a full bracket needs no qualifying");
});

test("1 qualifying match each with an odd number: the picked player goes straight through, just below the byes",()=>{
  assert.ok(T.qualiPers(27).includes(1));assert.ok(!T.qualiPers(27).includes(3));
  const t=T.buildTour(names(27),4,"all",undefined,1,"P5");T.settle(t);
  assert.equal(t.quali.free,"P5");assert.equal(t.quali.matches.length,13);
  assert.ok(t.quali.matches.every(m=>m.a!=="P5"&&m.b!=="P5"));
  const seen=t.quali.matches.flatMap(m=>[m.a,m.b]);assert.equal(new Set(seen).size,26);
  for(const m of t.quali.matches)winMatch(t,m,m.a);
  T.settle(t);
  assert.equal(T.standings(t).length,26,"the free player isn't ranked");
  const seeds=T.seedOrder(32), r0=t.rounds[0];
  assert.equal(r0.filter(m=>m.bye).length,5);
  const j=r0.findIndex(m=>m.a==="P5"||m.b==="P5"), m=r0[j];
  assert.ok(!m.bye,"no bye for the free player");
  assert.equal(seeds[2*j+(m.a==="P5"?0:1)],6,"seed 6: just below the 5 byes");
  assert.equal(new Set(r0.flatMap(m=>[m.a,m.b]).filter(Boolean)).size,27);
  // top-16 format: no byes, so they're the top seed
  const u=T.buildTour(names(27),4,"quali",undefined,1);T.settle(u);
  assert.equal(u.quali.free,"P27","default: the last player");
  for(const m of u.quali.matches)winMatch(u,m,m.a);T.settle(u);
  assert.equal(u.rounds[0][0].a,"P27");
});

test("1 match each: a late player plays the one going straight through, or goes straight through",()=>{
  const t=T.buildTour(names(7),2,"quali",undefined,1);T.settle(t);
  assert.equal(t.quali.free,"P7");
  const r=T.addPlayer(t,"Gus");assert.ok(r.ok);assert.ok(!r.free);
  assert.equal(t.quali.free,undefined);assert.ok(t.quali.matches.some(m=>m.a==="P7"&&m.b==="Gus"));
  assert.equal(t.quali.K,8);
  const r2=T.addPlayer(t,"Hal");assert.ok(r2.free);assert.equal(t.quali.free,"Hal");
});

test("random byes: a draw picked earlier (the setup preview) is the one used",()=>{
  const t=T.buildTour(names(6),2,"byes",undefined,2,null,["P4","P6"]);
  assert.deepEqual(t.rounds[0].filter(m=>m.bye).map(m=>m.a).sort(),["P4","P6"]);
  const u=T.buildTour(names(6),2,"byes",()=>0,2,null,["P4","Nobody"]);
  assert.equal(u.rounds[0].filter(m=>m.bye).length,2,"an invalid pick falls back to a random draw");
});

test("byes: round 2 waits for the organiser; a round-1 loser can take a bye meanwhile",()=>{
  const t=T.buildTour(names(6),3,"byes",()=>0.5);T.settle(t);T.assignTables(t);
  assert.ok(T.held(t));
  const R=t.rounds, real=R[0].filter(m=>!m.bye), byes=R[0].filter(m=>m.bye);
  assert.equal(byes.length,2);
  // first match ends: its loser can go into a bye straight away, while the other match is still on
  winMatch(t,real[0],real[0].a);T.settle(t);T.assignTables(t);
  const loser=real[0].b;
  assert.deepEqual(T.backCandidates(t),[loser]);
  assert.ok(R[1].every(m=>m.table==null),"round 2 gets no table while held");
  const bi=R[0].indexOf(byes[0]);
  assert.match(T.backIn(t,real[1].a,bi).error,/beaten in round 1/);
  assert.ok(T.backIn(t,loser,bi).ok);
  assert.equal(byes[0].b,loser);assert.equal(byes[0].winner,null);assert.ok(!byes[0].bye);
  assert.ok(byes[0].table!=null,"the new match gets a table right away");
  assert.ok(T.activeNames(t).includes(loser),"back in play");
  assert.deepEqual(T.backCandidates(t),[]);
  // undo, then again
  assert.ok(T.backOut(t,bi).ok);assert.ok(byes[0].bye);assert.equal(byes[0].winner,byes[0].a);
  assert.ok(!T.activeNames(t).includes(loser));
  assert.ok(T.backIn(t,loser,bi).ok);
  winMatch(t,real[1],real[1].a);T.settle(t);T.assignTables(t);
  // the loser loses again: out for good
  winMatch(t,byes[0],byes[0].a);T.settle(t);T.assignTables(t);
  assert.ok(!T.activeNames(t).includes(loser));
  assert.ok(R[1].every(m=>m.table==null));
  assert.ok(T.carryOn(t).ok);T.assignTables(t);
  assert.ok(!T.held(t));assert.ok(R[1].some(m=>m.table!=null),"round 2 starts");
  assert.match(T.backIn(t,real[1].b,R[0].indexOf(byes[1])).error,/Round 2 has started/);
  assert.equal(new Set(T.lineup(t).map(x=>x.place)).size,6,"each player listed once");
});

test("everyone through: a round-1 loser takes a top seed's bye and stays there when the bracket is settled",()=>{
  const t=T.buildTour(names(6),3,"all");T.settle(t);
  for(const m of t.quali.matches)winMatch(t,m,m.a);T.settle(t);T.assignTables(t);
  assert.ok(T.held(t));
  const r0=t.rounds[0], real=r0.find(m=>!m.bye&&m.a&&m.b), bye=r0.find(m=>m.bye);
  winMatch(t,real,real.a);T.settle(t);
  assert.ok(T.backIn(t,real.b,r0.indexOf(bye)).ok);
  T.settle(t);assert.equal(bye.b,real.b);
});

test("tournaments without byes never wait for round 2",()=>{
  assert.ok(!T.held(T.buildTour(names(8),2,"knockout")));
  assert.ok(!T.held(T.buildTour(names(6),2,"quali")));
});

test("qualifying: the organiser picks how many go through (40 players, top 16)",()=>{
  assert.deepEqual(T.topsOf(40),[32,16,8,4,2]);
  assert.deepEqual(T.topsOf(32),[16,8,4,2]);
  const t=T.buildTour(names(40),8,"quali",undefined,2,null,null,16), q=t.quali;
  assert.equal(q.K,16);assert.equal(q.top,16);
  assert.equal(t.rounds[0].length,8);assert.equal(t.rounds.length,4);
  assert.ok(t.rounds[0].every(m=>!m.bye));
  for(const m of q.matches)winMatch(t,m,[m.a,m.b].sort()[0]);
  T.settle(t);
  const st=T.standings(t), seeds=T.seedOrder(16);
  assert.deepEqual(t.rounds[0].map(m=>[m.a,m.b]),t.rounds[0].map((_,j)=>[st[seeds[2*j]-1].name,st[seeds[2*j+1]-1].name]));
  const inKO=new Set(t.rounds[0].flatMap(m=>[m.a,m.b]));
  assert.equal(inKO.size,16);
  assert.ok(st.slice(16).every(r=>!inKO.has(r.name)));
  // the largest (default), a size that doesn't fit, and other formats: no top kept
  assert.equal(T.buildTour(names(40),8,"quali",undefined,2,null,null,32).quali.top,undefined);
  assert.equal(T.buildTour(names(40),8,"quali",undefined,2,null,null,12).quali.K,32);
  assert.equal(T.buildTour(names(40),8,"all",undefined,2,null,null,16).quali.K,64);
});

test("qualifying: a late player keeps the chosen top",()=>{
  const t=T.buildTour(names(40),8,"quali",undefined,2,null,null,16);
  T.settle(t);
  assert.equal(T.addPlayer(t,"Late").ok,true);
  assert.equal(t.quali.K,16);assert.equal(t.rounds[0].length,8);
});

test("approve each round: every knockout round waits for the organiser's go",()=>{
  const t=T.buildTour(names(8),4,"knockout",()=>0.5,2,null,null,null,null,true);T.settle(t);T.assignTables(t);
  assert.ok(t.gate);
  assert.equal(T.waitRound(t),1);
  assert.ok(t.rounds[0].every(m=>m.table!=null),"round 1 starts straight away");
  for(const m of t.rounds[0])winMatch(t,m,m.a);T.settle(t);T.assignTables(t);
  assert.ok(t.rounds[1].every(m=>m.a&&m.b&&m.table==null),"semi-finals wait");
  assert.ok(T.carryOn(t).ok);T.assignTables(t);
  assert.ok(t.rounds[1].every(m=>m.table!=null),"semi-finals start");
  assert.equal(T.waitRound(t),2);
  for(const m of t.rounds[1])winMatch(t,m,m.a);T.settle(t);T.assignTables(t);
  assert.equal(t.rounds[2][0].table,null,"final waits");
  assert.equal(T.carryOn(t).ri,2);T.assignTables(t);
  assert.ok(t.rounds[2][0].table!=null);
  assert.equal(T.waitRound(t),null);
  assert.match(T.carryOn(t).error,/no round is waiting/);
});

test("approve each round: the knockout waits after qualifying; with byes, round 2 still opens the byes window",()=>{
  const q=T.buildTour(names(6),3,"quali",()=>0.5,2,null,null,null,null,true);T.settle(q);T.assignTables(q);
  assert.equal(T.waitRound(q),0);
  for(const m of q.quali.matches)winMatch(q,m,m.a);T.settle(q);T.assignTables(q);
  assert.ok(q.rounds[0].every(m=>m.table==null),"knockout waits");
  assert.ok(T.carryOn(q).ok);T.assignTables(q);
  assert.ok(q.rounds[0].some(m=>m.table!=null));
  assert.equal(T.waitRound(q),1);
  const b=T.buildTour(names(6),3,"byes",()=>0.5,2,null,null,null,null,true);T.settle(b);
  assert.ok(T.held(b));assert.ok(T.carryOn(b).ok);
  assert.ok(!T.held(b));assert.equal(T.waitRound(b),2,"then the final waits too");
});

test("approve each round: turned on mid-tournament it holds only the rounds not begun; off lets them start",()=>{
  const t=T.buildTour(names(8),4,"knockout");T.settle(t);T.assignTables(t);
  assert.equal(T.waitRound(t),null);
  winMatch(t,t.rounds[0][0],t.rounds[0][0].a);winMatch(t,t.rounds[0][1],t.rounds[0][1].a);T.settle(t);T.assignTables(t);
  assert.ok(t.rounds[1][0].table!=null,"a semi-final is on");
  T.setGate(t,true);
  assert.equal(T.waitRound(t),2,"the semi-finals carry on, the final waits");
  T.setGate(t,false);
  assert.equal(T.waitRound(t),null);
});

test("4, 8, 16, 32… players: a qualifying round only when asked for, all through (seeding) or the top few",()=>{
  assert.equal(T.buildTour(names(32),8,"quali").format,"knockout");
  assert.equal(T.buildTour(names(32),8,"all").format,"knockout","no top: an older phone's format stays a knockout");
  assert.equal(T.buildTour(names(32),8,"byes",undefined,2,null,null,16).format,"knockout");
  // top 16 of 32
  const t=T.buildTour(names(32),8,"quali",undefined,2,null,null,16);
  assert.equal(t.format,"quali");assert.equal(t.quali.K,16);assert.equal(t.quali.top,16);assert.equal(t.quali.matches.length,32);
  assert.equal(t.rounds[0].length,8);
  // all 16 through: qualifying seeds a knockout of 16, no byes, no waiting for round 2
  const a=T.buildTour(names(16),4,"all",undefined,2,null,null,16);
  assert.equal(a.format,"all");assert.equal(a.quali.K,16);assert.equal(T.byeCount(a.quali),0);assert.equal(a.quali.top,16);
  assert.ok(a.rounds[0].every(m=>!m.bye));assert.ok(!a.hold);
  for(const m of a.quali.matches)winMatch(a,m,[m.a,m.b].sort()[0]);
  T.settle(a);
  const st=T.standings(a), seeds=T.seedOrder(16);
  assert.deepEqual(a.rounds[0].map(m=>[m.a,m.b]),a.rounds[0].map((_,j)=>[st[seeds[2*j]-1].name,st[seeds[2*j+1]-1].name]));
  // a late player during qualifying: 17 through, a bracket of 32 with byes
  const b=T.buildTour(names(16),4,"all",undefined,2,null,null,16);T.settle(b);
  assert.ok(T.addPlayer(b,"Late").ok);assert.equal(b.quali.K,32);assert.equal(T.byeCount(b.quali),15);
  assert.equal(T.buildTour(names(2),1,"all",undefined,1,null,null,2).format,"knockout","2 players: just the final");
});

/* ---------- group stage ---------- */
const playAllQuali=(tour,pick=m=>m.a)=>{for(const m of tour.quali.matches)if(!m.winner)winMatch(tour,m,pick(m))};
test("groups: 43 players in 4s make 11 groups (ten of 4, one of 3), everyone plays everyone in the group",()=>{
  assert.deepEqual(T.groupSizes(43),[4,5,6,7,8]);
  assert.deepEqual(T.groupSizes(5),[]);
  assert.deepEqual(T.groupSizes(6),[3]);
  const t=T.buildTour(names(43),6,"groups",undefined,2,null,null,16,{size:4});
  const q=t.quali;
  assert.equal(t.format,"groups");
  assert.equal(q.groups.length,11);
  assert.deepEqual(q.groups.map(g=>g.length).sort(),[3,4,4,4,4,4,4,4,4,4,4]);
  assert.equal(q.matches.length,10*6+3);
  assert.equal(q.K,16);assert.equal(q.top,16);assert.equal(T.byeCount(q),0);
  // dealt out like cards: P1 in group A, P2 in group B
  assert.ok(q.groups[0].includes("P1")&&q.groups[1].includes("P2")&&q.groups[0].includes("P12"));
  for(const [g,ps] of q.groups.entries())for(const a of ps)for(const b of ps)if(a<b)
    assert.equal(q.matches.filter(m=>m.grp===g&&[m.a,m.b].sort().join()===[a,b].sort().join()).length,1);
});
test("groups: in blocks, the first players of the list make group A",()=>{
  const t=T.buildTour(names(10),2,"groups",undefined,2,null,null,4,{size:5,block:true});
  assert.deepEqual(t.quali.groups,[["P1","P2","P3","P4","P5"],["P6","P7","P8","P9","P10"]]);
});
test("groups: each group keeps one table, the others wait their turn",()=>{
  const t=T.buildTour(names(43),6,"groups",undefined,2,null,null,16,{size:4});
  T.settle(t);T.assignTables(t);
  const on=t.quali.matches.filter(m=>m.table!=null);
  assert.equal(on.length,6);
  assert.deepEqual(on.map(m=>m.grp),[0,1,2,3,4,5]);
  // group A finishes its first match: its next one comes to the same table
  const a1=on[0], k=a1.table;winMatch(t,a1,a1.a);T.assignTables(t);
  const next=t.quali.matches.find(m=>m.table===k&&!m.winner);
  assert.equal(next.grp,0);
  // group A done: its table goes to group G
  for(const m of t.quali.matches.filter(m=>m.grp===0&&!m.winner)){if(m.table==null)T.assignTables(t);assert.equal(m.table,k);winMatch(t,m,m.a);T.assignTables(t)}
  assert.equal(t.quali.matches.find(m=>m.table===k&&!m.winner).grp,6);
});
test("groups: without one table each, a group's matches can play side by side",()=>{
  const t=T.buildTour(names(8),4,"groups",undefined,2,null,null,4,{size:4,one:false});
  T.settle(t);T.assignTables(t);
  assert.equal(t.quali.matches.filter(m=>m.table!=null).length,4);
});
test("groups: group winners then the best second places go through, no group-mates meet in round 1",()=>{
  const t=T.buildTour(names(43),6,"groups",undefined,2,null,null,16,{size:4});
  T.settle(t);
  // the first-listed player of each pairing always wins
  playAllQuali(t);
  const st=T.standings(t), top=st.slice(0,16);
  assert.equal(top.filter(r=>r.pos===1).length,11);
  assert.equal(top.filter(r=>r.pos===2).length,5);
  const r0=t.rounds[0];
  assert.ok(r0.every(m=>m.a&&m.b));
  assert.ok(r0.every(m=>T.groupOf(t.quali,m.a)!==T.groupOf(t.quali,m.b)));
  assert.equal(new Set(r0.flatMap(m=>[m.a,m.b])).size,16);
  assert.equal(T.groupTables(t).length,11);
});
test("groups: best records overall can leave a group with nobody through",()=>{
  const t=T.buildTour(names(12),3,"groups",undefined,2,null,null,4,{size:4,pick:"best"});
  T.settle(t);
  // group A: P1 wins all; groups B, C: everyone wins one. P1's group-mates lose their other matches too
  playAllQuali(t,m=>m.grp===0?([m.a,m.b].includes("P1")?"P1":m.a):m.a);
  const st=T.standings(t);
  assert.equal(st[0].name,"P1");
});
test("groups: top 2 of each group with byes, and everyone through",()=>{
  const t=T.buildTour(names(43),6,"groups",undefined,2,null,null,22,{size:4});
  assert.equal(t.quali.K,32);assert.equal(T.byeCount(t.quali),10);assert.ok(t.hold);
  T.settle(t);playAllQuali(t);
  assert.equal(t.rounds[0].filter(m=>m.bye).length,10);
  assert.ok(T.standings(t).slice(0,22).every(r=>r.pos<=2));
  const all=T.buildTour(names(43),6,"groups",undefined,2,null,null,43,{size:4});
  assert.ok(all.quali.all);assert.equal(all.quali.K,64);assert.equal(T.goThrough(all.quali),43);
});
test("groups: a late player joins the smallest group and plays everyone in it",()=>{
  const t=T.buildTour(names(43),6,"groups",undefined,2,null,null,16,{size:4});
  T.settle(t);T.assignTables(t);
  const small=t.quali.groups.findIndex(g=>g.length===3), before=t.quali.matches.length;
  const r=T.addPlayer(t,"Late");
  assert.ok(r.ok);assert.equal(r.group,`Group ${T.groupLetter(small)}`);
  assert.equal(t.quali.matches.length,before+3);
  assert.equal(t.quali.groups[small].length,4);
  assert.equal(t.quali.K,16);
});
test("groups: matches are named after their group",()=>{
  const t=T.buildTour(names(12),3,"groups",undefined,2,null,null,4,{size:4});
  assert.equal(T.roundName(t,-1,t.quali.matches[0]),"Group A");
  assert.equal(T.roundName(t,-1),"Qualifying");
});
test("groups: fixed knockout places are set at the start and filled from the group places",()=>{
  const t=T.buildTour(names(32),6,"groups",undefined,2,null,null,16,{size:4});
  const fix=t.quali.fix;
  assert.equal(fix.length,8);
  assert.ok(fix.every(([a,b])=>a.p===1&&b.p===2&&a.g!==b.g));
  T.settle(t);playAllQuali(t);
  const tabs=T.groupTables(t);
  t.rounds[0].forEach((m,j)=>{
    const [a,b]=fix[j];
    assert.equal(m.a,tabs[a.g].rows[a.p-1].name);assert.equal(m.b,tabs[b.g].rows[b.p-1].name);
  });
  // places by results when asked, and for tournaments from before (no q.fix)
  assert.equal(T.buildTour(names(32),6,"groups",undefined,2,null,null,16,{size:4,fixed:false}).quali.fix,undefined);
  assert.equal(T.buildTour(names(32),6,"groups",undefined,2,null,null,16,{size:4,pick:"best"}).quali.fix,undefined);
  // 43 into 16: the 5 places for second places are "best 2nd #1…5", kept apart from their own group's winner
  const u=T.buildTour(names(43),6,"groups",undefined,2,null,null,16,{size:4});
  assert.equal(u.quali.fix.flat().filter(x=>x.k).length,5);
  T.settle(u);playAllQuali(u);
  assert.ok(u.rounds[0].every(m=>T.groupOf(u.quali,m.a)!==T.groupOf(u.quali,m.b)));
});
