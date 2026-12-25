/* Toads 31 game rules: pure functions, no page or storage access.
   Loaded in the browser as window.Toads, and in Node (tests, later the API) through require(). */
(function(root){
const TARGET=31, TO_WIN=2;

// Toads per turn: the game's 1st turn throws 2, the 2nd throws 3, every later turn 4.
// Near the end a player throws no more toads than the points they have left.
const coinsFor=(turnIdx,left)=>Math.min(turnIdx===0?2:turnIdx===1?3:4,left);
// The keypad offers 0 … 2 × toads; anything above the points left is a bust
const keypad=(toads,left)=>Array.from({length:toads*2+1},(_,n)=>({n,bust:n>left}));
// A finish could have used fewer toads than the player had (e.g. 5 with 4 toads: 3 or 4 used).
// Returns the toad counts to ask about, or [] when the finish is not ambiguous.
function finishChoices(s,toads){
  const min=Math.ceil(s/2);
  if(min>=toads)return[];
  return Array.from({length:toads-min+1},(_,i)=>min+i);
}

// gp = the columns on screen, left to right; lead = the column that throws first (rounds start with it)
const newG=(players,lead=0)=>({gp:players,rem:players.map(()=>TARGET),cur:lead,hist:[],round:1,done:false,...(lead?{lead}:{})});
// The players in the order they throw, from the one who throws first
const throwOrder=g=>{const l=g.lead||0;return g.gp.slice(l).concat(g.gp.slice(0,l))};
// A game of a two-player match. Game 1's throwing order fixes the columns (m.cols) for the whole match;
// later games keep those columns and only change who throws first (order[0]).
function matchG(m,order){
  const c=m&&Array.isArray(m.cols)&&m.cols.length===order.length&&order.every(n=>m.cols.includes(n))?m.cols.slice():order.slice();
  return newG(c,c.indexOf(order[0]));
}

// Whose throw it is: the player, or in Duo the partner whose go it is (partners alternate each team turn)
function throwerOf(g,i){
  if(!g.members)return g.gp[i];
  const k=g.hist.filter(h=>h.p===i).length;
  return g.members[g.gp[i]][k%2];
}

// Record a turn scoring s. used = toads the player says they threw on an ambiguous finish.
// Returns {ask:[…]} without recording anything when that question must be asked first.
function playTurn(g,s,used){
  const p=g.cur, before=g.rem[p], bust=s>before, c=coinsFor(g.hist.length,before);
  if(!bust&&s===before&&used==null){const ask=finishChoices(s,c);if(ask.length)return {ask,toads:c}}
  const who=throwerOf(g,p), team=g.members?g.gp[p]:null;
  g.hist.push({p,s,before,bust,round:g.round,c:used||c,who});
  if(!bust){
    g.rem[p]=before-s;
    if(g.rem[p]===0)return {p,s,before,bust,who,team,won:true};
  }
  g.cur=(p+1)%g.gp.length;
  if(g.cur===(g.lead||0))g.round++;
  return {p,s,before,bust,who,team,won:false};
}
// Take back the last turn; returns it, or undefined when there is none
function undoTurn(g){
  const h=g.hist.pop();if(!h)return;
  g.rem[h.p]=h.before;g.cur=h.p;g.round=h.round;
  return h;
}

// Points per toad thrown (0–2). Busts count the points actually thrown.
// Team column: turns saved before toads were tracked count as 4 toads (or the points left, if fewer).
function sideStats(g,i){
  const t=g.hist.filter(h=>h.p===i);
  const pts=t.reduce((a,h)=>a+h.s,0), toads=t.reduce((a,h)=>a+(h.c||Math.min(4,h.before)),0);
  return {pts,toads,avg:toads?pts/toads:null};
}
// Duo: one partner's own points per toad
function playerStats(g,name){
  const t=g.hist.filter(h=>h.who===name), pts=t.reduce((a,h)=>a+h.s,0), toads=t.reduce((a,h)=>a+h.c,0);
  return {pts,toads,avg:toads?pts/toads:null};
}

/* ---------- tournament ---------- */
const mk=(a,b,bye)=>({a,b,wa:0,wb:0,winner:bye?a:null,bye:!!bye,table:null,game:null});
// Largest knockout size (2, 4, 8, 16, 32…) that fits the number of players
const knockSize=n=>{let k=1;while(k*2<=n)k*=2;return k};
// Smallest knockout size (2, 4, 8, 16, 32…) that holds the number of players
const bracketSize=n=>{let k=1;while(k<n)k*=2;return k};
// The format names a tournament can be built with; anything else is the default, "quali"
const fmtOf=f=>f==="byes"||f==="all"||f==="groups"?f:"quali";
// Standard seeding: 1 v K, 2 v K-1… placed so seeds 1 and 2 can only meet in the final
function seedOrder(K){let a=[1];while(a.length<K){const m=a.length*2+1;a=a.flatMap(x=>[x,m-x])}return a}

// With 2, 4, 8, 16… players: straight knockout, pairing the list in order (1 v 2, 3 v 4…).
// Otherwise, format "byes": the bracket is rounded up to the next 2/4/8/16… and the spare slots are
// round-1 byes given to players picked at random. Byes only ever happen in round 1, spread across the
// bracket (seed positions) so bye players meet round-1 winners where possible.
// Otherwise, format "quali" (default): a qualifying round first. Players sit in a circle in draw order and each plays
// the nearest ones on either side, so everyone plays exactly `per` matches (2 by default: one each side; an odd
// number adds the player straight across the circle, so needs an even number of players). The top K go into
// a seeded knockout.
// Format "all": the same qualifying round, then everyone goes through to a knockout rounded up to the next
// 2/4/8/16… (28 players → 32). The qualifying table seeds the bracket and the spare slots are round-1 byes for
// the top seeds (28 → 4 byes, for the top 4).
// Each later match takes the winners of two matches above it, so the whole bracket exists from the start.
// rand is Math.random unless a test passes its own.
// How many qualifying matches each player can play: 1 to 6, fewer than the players, odd only with an even count,
// except 1 with an odd count: then one player (`free`, the organiser's pick, else the last in the list) plays no
// qualifying match and goes straight through, seeded just below the byes (the top seed when there are none).
const qualiPers=n=>Array.from({length:Math.max(0,Math.min(6,n-1))},(_,i)=>i+1).filter(m=>m%2===0||n%2===0||m===1);
// The player who goes straight through: only with 1 qualifying match each and an odd number of players
const freeOf=(names,per,free)=>per===1&&names.length%2?(names.includes(free)?free:names[names.length-1]):null;
// Format "quali": how many can go through to the knockout, largest first (40 players: 32, 16, 8, 4, 2).
// The largest is the default; a smaller one is kept on the tournament as q.top. With 4, 8, 16, 32… players
// it is always smaller (32 players: 16, 8, 4, 2), and qualifying only happens when one of them is picked.
const topsOf=n=>{const a=[];for(let k=knockSize(n)<n?knockSize(n):n/2;k>=2;k/=2)a.push(k);return a};
// lucky: the players to get the byes in format "byes" (e.g. drawn earlier for a preview); random otherwise
// top: how many go through (one of topsOf), else the largest; with 4, 8, 16… players see below
// Format "groups": grp = {size, pick, one, block} (see groupOpts); top = how many go through (2 to n, n = everyone)
function buildTour(names,tables,format,rand=Math.random,per=2,free=null,lucky=null,top=null,grp=null,gate=false){
  if(format==="groups"&&groupSizes(names.length).length){const g=buildGroups(names,tables,top,grp);if(gate)g.gate=true;return g}
  // With 4, 8, 16, 32… players a qualifying round is optional, asked for with top: everyone through
  // (format "all", top = n: qualifying only sets the seeding) or the top few (format "quali", top from topsOf).
  // Without it, a straight knockout as the list stands.
  const n=names.length, pow=knockSize(n)===n, opt=pow&&n>=4&&(format==="all"?top===n:format==="quali"&&topsOf(n).includes(top));
  const byes=!pow&&format==="byes", quali=!pow&&!byes||opt, all=quali&&format==="all";
  const cut=opt?top:quali&&!all&&top!==knockSize(n)&&topsOf(n).includes(top)?top:null;
  const K=all?bracketSize(n):cut||knockSize(n);
  const r0=[];
  if(quali)r0.push(...koFirst(K,all?n:K));
  else if(byes){
    const K2=K*2, b=K2-n, slots=K2/2, seeds=seedOrder(K2);
    const byeSlots=new Set(Array.from({length:b},(_,s)=>Math.floor(seeds.indexOf(s+1)/2)));
    const pool=names.slice();for(let i=pool.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]]}
    const ok=Array.isArray(lucky)&&new Set(lucky).size===b&&lucky.every(p=>names.includes(p));
    const L=new Set(ok?lucky:pool.slice(0,b));
    const byeP=names.filter(p=>L.has(p)), rest=names.filter(p=>!L.has(p));
    for(let j=0;j<slots;j++)r0.push(byeSlots.has(j)?mk(byeP.shift(),null,true):mk(rest.shift(),rest.shift()));
  }
  else for(let i=0;i<n;i+=2)r0.push(i+1<n?mk(names[i],names[i+1]):mk(names[i],null,true));
  const rounds=[r0];
  while(rounds[rounds.length-1].length>1){
    const prev=rounds[rounds.length-1];
    rounds.push(Array.from({length:Math.ceil(prev.length/2)},(_,j)=>mk(null,null,2*j+1>=prev.length)));
  }
  let q=null;
  if(quali){
    if(!qualiPers(n).includes(per))per=2;
    // circle edges, neighbours first; within each step every other one first so several tables can play at once
    const ordered=[];
    for(let d=1;d<=Math.floor(per/2);d++){
      const edges=names.map((p,i)=>[p,names[(i+d)%n],i]);
      ordered.push(...edges.filter(e=>e[2]%2===0),...edges.filter(e=>e[2]%2===1));
    }
    const f=freeOf(names,per,free), P=names.filter(p=>p!==f);
    if(per%2)ordered.push(...P.slice(0,P.length/2).map((p,i)=>[p,P[i+P.length/2]]));
    q={matches:ordered.map(([a,b])=>({...mk(a,b),games:[]})),K,draw:names.slice(),per};
    if(all)q.all=true;
    if(f)q.free=f;
    if(cut)q.top=cut;
  }
  const tour={v:2,n,tables:Math.max(1,Math.min(tables,Math.floor(n/2))),rounds,champion:null,quali:q,format:byes?"byes":all?"all":quali?"quali":"knockout"};
  // With round-1 byes, round 2 waits for the organiser: until then, round-1 losers can take a bye (backIn)
  if((byes||all&&K>n)&&rounds.length>1)tour.hold=true;
  // The organiser approves each round before it starts
  if(gate&&(rounds.length>1||quali))tour.gate=true;
  return tour;
}
// Round 1 of a knockout that qualifying fills: K slots for `n` qualifiers (n = K unless everyone goes through).
// Seeds above n don't exist, so the seed they would have met gets a bye (only ever the top seeds).
function koFirst(K,n){const seeds=seedOrder(K);return Array.from({length:K/2},(_,j)=>{const m=mk(null,null);if(seeds[2*j+1]>n)m.bye=true;return m})}
// Format "all": how many go through and how many of them get a bye (groups: q.top go through, the rest of K are byes)
const goThrough=q=>q.all?q.draw.length:q.groups?q.top:q.K;
const byeCount=q=>q.K-goThrough(q);

/* ---------- group stage (format "groups") ----------
   Players are split into small groups; everyone in a group plays everyone else in it once. Then `top` players go
   through to a seeded knockout of the next 2/4/8/16… (spare places are round-1 byes for the top seeds).
   Options (grp):
     size   3 to 8 players a group (groupSizes); groups differ by one player at most (43 in 4s: ten of 4, one of 3),
            and none has fewer than 3
     block  false (default): the list is dealt out like cards (1st to group A, 2nd to B…), so the top of the list is
            spread across the groups; true: in blocks down the list (first 4 are group A…)
     pick   "pos" (default): group places first: every group winner, then the best second places, and so on;
            "best": the best records overall, whatever the group
     fixed  true (default, group places only): the knockout places are fixed at the start, e.g. 1st Group A v 2nd
            Group B, so everyone sees their path (q.fix); where only some of a place go through (the best 5 seconds)
            those places are "best 2nd #1"… and decided by results. false: places by results (best winner = seed 1).
            Tournaments started before this option have no q.fix and keep places by results.
     one    true (default): each group plays all its matches at one table, groups taking turns when there are more
            groups than tables; false: a group's matches go to any free table
   Records from groups of different sizes are compared by share of matches won, then games won − lost per match,
   then points per toad. In the knockout, two players from the same group don't meet in round 1 where it can be avoided. */
const groupSizes=n=>[3,4,5,6,7,8].filter(s=>{const G=Math.ceil(n/s);return G>=2&&Math.ceil(n/G)===s&&Math.floor(n/G)>=3});
const groupCount=(n,s)=>Math.ceil(n/s);
function groupOpts(n,o){
  o=o||{};const sizes=groupSizes(n);
  return {size:sizes.includes(o.size)?o.size:sizes.includes(4)?4:sizes[0],pick:o.pick==="best"?"best":"pos",one:o.one!==false,block:!!o.block,fixed:o.fixed!==false};
}
// How many can go through: 2 to the players (all of them); the default is the largest 2/4/8… up to two a group
const groupTopDefault=(n,s)=>Math.min(knockSize(Math.min(n-1,2*groupCount(n,s))),knockSize(n));
const groupLetter=i=>i<26?String.fromCharCode(65+i):String(i+1);
// The groups as lists of names, in group order
function splitGroups(names,s,block){
  const n=names.length, G=groupCount(n,s), out=Array.from({length:G},()=>[]);
  if(block){let i=0;for(let g=0;g<G;g++){const k=Math.floor(n/G)+(g<n%G?1:0);out[g]=names.slice(i,i+k);i+=k}}
  else names.forEach((p,i)=>out[i%G].push(p));
  return out;
}
// Everyone plays everyone in the group, in rounds (circle method), so nobody plays twice in a row where it can be helped
function groupRounds(ps){
  const a=ps.slice();if(a.length%2)a.push(null);
  const k=a.length, rounds=[];
  for(let r=0;r<k-1;r++){
    const pr=[];
    for(let i=0;i<k/2;i++){const x=a[i],y=a[k-1-i];if(x&&y)pr.push([x,y])}
    rounds.push(pr);
    a.splice(1,0,a.pop());
  }
  return rounds;
}
function buildGroups(names,tables,top,grp){
  const n=names.length, o=groupOpts(n,grp), groups=splitGroups(names,o.size,o.block);
  const T=Number.isInteger(top)&&top>=2&&top<=n?top:groupTopDefault(n,o.size), all=T===n, K=bracketSize(T);
  // Round by round across the groups: round 1 of every group, then round 2…
  const per=groups.map(groupRounds), matches=[];
  for(let r=0;r<Math.max(...per.map(x=>x.length));r++)per.forEach((rs,g)=>(rs[r]||[]).forEach(([a,b])=>matches.push({...mk(a,b),games:[],grp:g})));
  const q={matches,K,draw:names.slice(),groups,grp:o};
  if(all)q.all=true;else q.top=T;
  if(o.fixed&&o.pick==="pos")q.fix=fixedPlaces(groups.map(g=>g.length),T,K);
  const rounds=[koFirst(K,T)];
  while(rounds[rounds.length-1].length>1)rounds.push(Array.from({length:rounds[rounds.length-1].length/2},()=>mk(null,null)));
  const tour={v:2,n,tables:Math.max(1,Math.min(tables,Math.floor(n/2))),rounds,champion:null,quali:q,format:"groups"};
  if(K>T&&rounds.length>1)tour.hold=true;
  return tour;
}
// Fixed knockout places: [[high, low|null]] per round-1 match, each a source: {g, p} = place p of group g, or
// {p, k} = the k-th best of place p across the groups (when only some of that place go through).
// Seeds go place by place (all winners, then seconds…); each place after the first is rotated a group along, so
// winner A meets a second from another group, and any pair from one group is swapped apart.
function fixedPlaces(sizes,T,K){
  const G=sizes.length, src=[];
  for(let p=1;src.length<T;p++){
    const gs=sizes.map((n,g)=>n>=p?g:-1).filter(g=>g>=0), need=T-src.length;
    if(gs.length<=need){const r=(p-1)%gs.length;src.push(...gs.slice(r).concat(gs.slice(0,r)).map(g=>({g,p})))}
    else for(let k=1;k<=need;k++)src.push({p,k});
  }
  const seeds=seedOrder(K), at=s=>src[s-1]||null;
  const pairs=Array.from({length:K/2},(_,j)=>[at(seeds[2*j]),at(seeds[2*j+1])]);
  apart(pairs,pairs.map((_,j)=>seeds[2*j+1]),x=>x.g!=null?x.g:`best${x.p}.${x.k}`);
  return pairs;
}
// A fixed place in words: "1st Group A", "best 2nd #3"
const ordinal=n=>n===1?"1st":n===2?"2nd":n===3?"3rd":`${n}th`;
const placeName=x=>x?x.g!=null?`${ordinal(x.p)} Group ${groupLetter(x.g)}`:`best ${ordinal(x.p)} #${x.k}`:null;
// The group a place is in (index), or -1
const groupOf=(q,p)=>q&&q.groups?q.groups.findIndex(g=>g.includes(p)):-1;
// Each group's table, best first: [{g, name:"Group A", rows:[standings rows]}]
function groupTables(tour){
  const q=tour.quali;if(!q||!q.groups)return [];
  const st=standings(tour);
  return q.groups.map((_,g)=>({g,name:`Group ${groupLetter(g)}`,rows:st.filter(r=>r.grp===g).sort((x,y)=>x.pos-y.pos)}));
}

// Qualifying table, best first: matches won, then games won minus lost, then average per toad,
// then the result between the two if they played each other, then draw order.
function standings(tour){
  const q=tour.quali;if(!q)return[];
  // One row per place in the draw: a replacement carries on the results of the player they replaced.
  // Once a place has played all its qualifying matches, its row keeps the name of whoever played them, so a
  // replacement made later (for the knockout) doesn't rename the qualifying table.
  // The player who went straight through isn't ranked: they're seeded just below the byes (see settle)
  const row=Object.fromEntries(q.draw.filter(p=>p!==q.free).map((p,i)=>{const name=qualiName(tour,p);return [p,{name,place:p,label:name===p?name:`${name} (${p} replacement)`,idx:i,pl:0,w:0,gw:0,gl:0,pts:0,toads:0}]}));
  for(const m of q.matches){
    for(const g of m.games||[])for(const [p,v] of Object.entries(g)){const r=row[placeOf(m,p)];if(r){r.pts+=v.pts;r.toads+=v.toads}}
    if(!m.winner)continue;
    const A=row[placeOf(m,m.a)],B=row[placeOf(m,m.b)];
    if(!A||!B)continue;
    A.pl++;B.pl++;A.gw+=m.wa;A.gl+=m.wb;B.gw+=m.wb;B.gl+=m.wa;
    row[placeOf(m,m.winner)].w++;
  }
  const avg=r=>r.toads?r.pts/r.toads:0, out=new Set(tour.out||[]);
  for(const r of Object.values(row))r.out=out.has(r.place);
  const h2h=(x,y)=>{const m=q.matches.find(m=>m.winner&&[placeOf(m,m.a),placeOf(m,m.b)].sort().join("\n")===[x.place,y.place].sort().join("\n"));return m?(placeOf(m,m.winner)===x.place?-1:1):0};
  // A player who withdrew drops to the bottom and can't go through
  const cmp=(x,y)=>x.out-y.out||y.w-x.w||(y.gw-y.gl)-(x.gw-x.gl)||avg(y)-avg(x)||h2h(x,y)||x.idx-y.idx;
  if(!q.groups)return Object.values(row).sort(cmp).map(r=>({...r,avg:avg(r)}));
  // Groups: each group ranked on its own, then everyone in one list for the knockout: by group place first
  // (pick "pos") or by record alone (pick "best"); records compare as shares so group sizes don't matter
  const rows=Object.values(row);
  for(const r of rows)r.grp=groupOf(q,r.place);
  q.groups.forEach((_,g)=>rows.filter(r=>r.grp===g).sort(cmp).forEach((r,i)=>{r.pos=i+1}));
  const share=r=>r.pl?r.w/r.pl:0, gd=r=>r.pl?(r.gw-r.gl)/r.pl:0;
  const across=(x,y)=>x.out-y.out||share(y)-share(x)||gd(y)-gd(x)||avg(y)-avg(x)||x.grp-y.grp;
  const best=q.grp&&q.grp.pick==="best";
  return rows.sort((x,y)=>best?across(x,y)||x.pos-y.pos:x.pos-y.pos||across(x,y)).map(r=>({...r,avg:avg(r)}));
}
// Who stands for place p in the qualifying table: the current holder while p has qualifying matches to play,
// otherwise the last one to play a qualifying match in that place
function qualiName(tour,p){
  const ms=tour.quali.matches, side=m=>[m.a,m.b].find(n=>n&&placeOf(m,n)===p);
  if(ms.some(m=>!m.winner&&side(m)))return holder(tour,p);
  let name=holder(tour,p);
  for(const m of ms){const n=side(m);if(n&&!m.wo)name=n}
  return name;
}
const qualiDone=tour=>{const q=tour.quali;return !q||q.matches.every(m=>m.winner)};

// Fill the knockout with qualifiers (once qualifying is complete) and with winners as they come in.
// A match that has started (or been decided other than by walkover) keeps its players, so it shows who really played.
function settle(tour){
  const R=tour.rounds, q=tour.quali;
  if(q)walkovers(tour,q.matches);
  if(q){
    const done=qualiDone(tour), st=done?standings(tour):null, seeds=seedOrder(q.K);
    // Seeds in order: the qualifying table, with the player who went straight through just below the byes
    const ord=done?st.map(r=>r.place):[];
    if(done&&q.free)ord.splice(byeCount(q),0,q.free);
    const at=s=>ord[s-1]||null;
    // Fixed places: each comes from its group place; only "best 2nd #k" places can move to keep group-mates apart
    const byFix=done&&q.fix?fixedWho(st,q.fix):null;
    const pairs=R[0].map((m,j)=>byFix?[byFix[j][0],m.bye||m.lucky?null:byFix[j][1]]:[at(seeds[2*j]),m.bye||m.lucky?null:at(seeds[2*j+1])]);
    if(done&&q.groups)apart(pairs,R[0].map((_,j)=>seeds[2*j+1]),p=>groupOf(q,p),q.fix?j=>q.fix[j][1]&&q.fix[j][1].k!=null:null);
    R[0].forEach((m,j)=>{seat(tour,m,pairs[j][0],m.bye?null:m.lucky||pairs[j][1]);if(m.bye)m.winner=m.a});
  }
  walkovers(tour,R[0]);
  const won=m=>m.winner?placeOf(m,m.winner):null;
  for(let r=1;r<R.length;r++){
    R[r].forEach((m,j)=>{
      if(m.bye){seat(tour,m,won(R[r-1][2*j]),null);m.winner=m.a}
      else seat(tour,m,won(R[r-1][2*j]),won(R[r-1][2*j+1]));
    });
    walkovers(tour,R[r]);
  }
  tour.champion=R[R.length-1][0].winner||null;
}
// Round 1 after groups: where both players of a pair come from the same group, swap the lower seed with the
// lower seed of the nearest pair (by seed) where that splits both. pairs [[high, low|null]], low = their seeds.
// move(j): may pair j's lower seed be moved (all of them unless given)
function apart(pairs,low,gOf,move){
  const same=j=>pairs[j][1]&&gOf(pairs[j][0])===gOf(pairs[j][1]), can=j=>!move||move(j);
  for(let j=0;j<pairs.length;j++){
    if(!same(j)||!can(j))continue;
    const ks=pairs.map((_,k)=>k).filter(k=>k!==j&&pairs[k][1]&&can(k)).sort((x,y)=>Math.abs(low[x]-low[j])-Math.abs(low[y]-low[j])||low[x]-low[y]);
    const k=ks.find(k=>gOf(pairs[k][1])!==gOf(pairs[j][0])&&gOf(pairs[j][1])!==gOf(pairs[k][0]));
    if(k!=null)[pairs[j][1],pairs[k][1]]=[pairs[k][1],pairs[j][1]];
  }
}
// The places (draw names) the fixed sources stand for, from the final standings
function fixedWho(st,fix){
  const one=x=>{if(!x)return null;const r=x.g!=null?st.find(r=>r.grp===x.g&&r.pos===x.p):st.filter(r=>r.pos===x.p)[x.k-1];return r?r.place:null};
  return fix.map(([a,b])=>[one(a),one(b)]);
}
// Put the players now holding places pa and pb (draw names) on match m, unless it has started
const started=m=>!!(m.game||(m.winner&&!m.wo&&!m.bye));
function seat(tour,m,pa,pb){
  if(started(m))return;
  const a=pa?holder(tour,pa):null, b=pb?holder(tour,pb):null, as={};
  if(a&&a!==pa)as[a]=pa;
  if(b&&b!==pb)as[b]=pb;
  m.a=a;m.b=b;
  if(Object.keys(as).length)m.as=as;else delete m.as;
}
// A player who withdrew (tour.out, by place) gives their opponent the match as a walkover (wo), once both are known
function walkovers(tour,ms){
  const out=tour.out||[];if(!out.length)return;
  for(const m of ms){
    if(m.bye||!m.a||!m.b)continue;
    const oa=out.includes(placeOf(m,m.a)), ob=out.includes(placeOf(m,m.b));
    if(m.wo){m.wo=false;m.winner=null}
    if(m.winner||!(oa||ob))continue;
    m.game=null;m.winner=oa&&!ob?m.b:m.a;m.wo=true;
  }
}
// Replacements: a place in the draw keeps the name it started under; tour.subs maps it to the player
// holding it now. A match played by a replacement lists them in m.as {name: place}, so matches already
// played keep the name of whoever really played them.
const placeOf=(m,name)=>(m&&m.as&&m.as[name])||name;
const holder=(tour,place)=>(tour.subs&&tour.subs[place])||place;
// How a name shows on the board for match m: "B (A replacement)" when B plays in A's place
const label=(m,name)=>name&&m&&m.as&&m.as[name]?`${name} (${m.as[name]} replacement)`:name;
const places=tour=>tour.quali?tour.quali.draw.slice():[...new Set(tour.rounds[0].flatMap(m=>[m.as&&m.as[m.a]||m.a,m.b&&(m.as&&m.as[m.b]||m.b)]).filter(Boolean))];
// Everyone in the tournament now: {place, name (who holds it), out (withdrew), label}
const lineup=tour=>places(tour).map(p=>{const name=holder(tour,p);return {place:p,name,out:(tour.out||[]).includes(p),label:name===p?name:`${name} (${p} replacement)`}});
// Every name that has been in the tournament (places, replacements, and anyone who played a match)
function everyone(tour){
  const s=new Set(places(tour));
  for(const v of Object.values(tour.subs||{}))s.add(v);
  for(const {m} of allMatches(tour)){if(m.a)s.add(m.a);if(m.b)s.add(m.b)}
  return [...s];
}
// Organiser: a player leaves early. Their matches still to play become walkovers; a game of theirs in
// progress is dropped. → {ok} | {error}
function withdraw(tour,name){
  const me=lineup(tour).find(x=>x.name===name);
  if(!me)return {error:`${name} isn't in this tournament`};
  if(me.out)return {error:`${name} has already withdrawn`};
  tour.out=[...(tour.out||[]),me.place];
  settle(tour);freeTables(tour);assignTables(tour);
  return {ok:true};
}
// Organiser: player `to` takes over from `from` for the matches still to play. Matches already played keep
// from's name; from now on `to` shows as "to (place replacement)". `to` can be someone new or someone no longer
// playing (removed, beaten in the knockout, or replaced earlier), not someone still playing. → {ok} | {error}
function replace(tour,from,to){
  const me=lineup(tour).find(x=>x.name===from);
  if(!me)return {error:`${from} isn't in this tournament`,missing:true};
  if(me.out)return {error:`${from} has been removed from this tournament`};
  if(from===to)return {ok:true};
  const key=s=>String(s).toLowerCase();
  if(activeNames(tour).some(n=>n!==from&&key(n)===key(to)))return {error:`${to} is already playing in this tournament`};
  const old=everyone(tour).find(n=>key(n)===key(to));if(old)to=old;
  if(allMatches(tour).some(({m})=>m.game&&!m.game.done&&!m.winner&&[m.a,m.b].some(n=>n===from&&placeOf(m,n)===me.place)))
    return {error:`${from} has a game going: finish it first`};
  tour.subs={...(tour.subs||{})};
  if(to===me.place)delete tour.subs[me.place];else tour.subs[me.place]=to;
  if(!Object.keys(tour.subs).length)delete tour.subs;
  for(const {m} of allMatches(tour)){
    if(m.winner||m.game&&!m.game.done)continue;
    for(const side of ["a","b"]){
      if(m[side]!==from||placeOf(m,from)!==me.place)continue;
      m[side]=to;const as={...(m.as||{})};delete as[from];if(to!==me.place)as[to]=me.place;
      if(Object.keys(as).length)m.as=as;else delete m.as;
    }
  }
  settle(tour);freeTables(tour);assignTables(tour);
  return {ok:true,to};
}
// Can `from` take the name `to` in this tournament? Yes unless both are still playing (one person can be out
// under one place and playing under another, e.g. knocked out, then back as someone's replacement)
function canRename(tour,from,to){
  const key=s=>String(s).toLowerCase(), on=activeNames(tour);
  const clash=everyone(tour).filter(n=>n!==from&&key(n)===key(to));
  return !clash.length||!(on.includes(from)&&clash.some(n=>on.includes(n)));
}
// Names still in play: holders of places that haven't withdrawn or been beaten in the knockout
function activeNames(tour){
  // A round-1 loser who came back into a bye is only out once they lose again
  const beaten=new Set(), lost={}, back=tour.back||[];
  for(const r of tour.rounds)for(const m of r)if(m.winner&&!m.bye&&m.a&&m.b){const p=placeOf(m,m.winner===m.a?m.b:m.a);lost[p]=(lost[p]||0)+1;if(lost[p]>(back.includes(p)?1:0))beaten.add(p)}
  // Once qualifying is over, those who didn't go through are out too
  if(tour.quali&&qualiDone(tour)){const inKo=new Set(tour.rounds[0].flatMap(m=>[m.a&&placeOf(m,m.a),m.b&&placeOf(m,m.b)]));for(const p of tour.quali.draw)if(!inKo.has(p))beaten.add(p)}
  return lineup(tour).filter(x=>!x.out&&!beaten.has(x.place)).map(x=>x.name);
}
// Organiser: a late player joins a tournament that has started. → {ok, extra:[names]} | {error}
// Qualifying: matches already played, under way or called to a table stay as they are (and keep their place in
// the list, so phones scoring them aren't disturbed). The newcomer takes over half of a waiting match each time:
// A v B becomes A v New and New v B, so everyone still plays the same number of matches. If too few matches are
// waiting, the newcomer plays others directly and those players get an extra match (listed in extra).
// The knockout size follows the new number of players (e.g. 7 → 8 players: all 8 go through).
// Knockout (no qualifying): the newcomer takes a round-1 bye whose next match hasn't started; with none left,
// they can't join. Once qualifying is over nobody can join (the qualifying table decides the whole bracket).
function addPlayer(tour,name){
  const q=tour.quali, names=everyone(tour);
  const key=s=>String(s).toLowerCase();
  if(names.some(n=>key(n)===key(name)))return {error:`${name} is already in this tournament`};
  if(q&&!qualiDone(tour))return addToQuali(tour,name);
  if(q)return {error:`Qualifying is over, so ${name} can't join now`};
  const R=tour.rounds;
  const j=R.length>1?R[0].findIndex((m,j)=>{const nx=R[1][Math.floor(j/2)];return m.bye&&!nx.game&&!nx.winner}):-1;
  if(j<0)return {error:`There's no bye left in the knockout, so ${name} can't join now`};
  const m=R[0][j];m.b=name;m.bye=false;m.winner=null;m.wa=m.wb=0;
  tour.n++;settle(tour);freeTables(tour);assignTables(tour);
  return {ok:true,extra:[],bye:m.a};
}
function addToQuali(tour,name){
  const q=tour.quali, out=tour.out||[], per=q.per||2;
  // Groups: the newcomer joins the smallest group (the first of them) and plays everyone in it
  if(q.groups){
    const left=g=>q.groups[g].filter(p=>!out.includes(p)).length;
    let g=0;for(let i=1;i<q.groups.length;i++)if(left(i)<left(g))g=i;
    for(const p of q.groups[g]){if(out.includes(p))continue;const h=holder(tour,p), nm={...mk(h,name),games:[],grp:g};if(h!==p)nm.as={[h]:p};q.matches.push(nm)}
    q.groups[g].push(name);
    return grow(tour,name,{ok:true,extra:[],group:`Group ${groupLetter(g)}`});
  }
  // One match each: the newcomer plays whoever was going straight through, or goes straight through themselves
  if(per===1){
    let free=false;
    if(q.free){const h=holder(tour,q.free), nm={...mk(h,name),games:[]};if(h!==q.free)nm.as={[h]:q.free};q.matches.push(nm);delete q.free}
    else{q.free=name;free=true}
    return grow(tour,name,{ok:true,extra:[],free});
  }
  const waiting=m=>!m.winner&&!m.game&&m.table==null;
  // Waiting matches, each player at most once, so the newcomer meets nobody twice
  const met=new Set(), split=[];
  for(const m of q.matches){
    if(split.length*2>=per)break;
    if(!waiting(m)||out.includes(placeOf(m,m.a))||out.includes(placeOf(m,m.b))||met.has(m.a)||met.has(m.b))continue;
    split.push(m);met.add(m.a);met.add(m.b);
  }
  const extra=[];
  for(const m of split){
    const nm={...mk(name,m.b),games:[]}, pb=placeOf(m,m.b);
    if(pb!==m.b){nm.as={[m.b]:pb};delete m.as[m.b];if(!Object.keys(m.as).length)delete m.as}
    q.matches.push(nm);m.b=name;
  }
  // Still short (odd number per player, or qualifying nearly over): play those with the fewest matches, met least
  const count=p=>q.matches.filter(m=>m.a===p||m.b===p).length;
  let need=per-split.length*2;
  const pool=q.draw.filter(p=>!out.includes(p)&&!met.has(holder(tour,p))).sort((x,y)=>count(holder(tour,x))-count(holder(tour,y)));
  while(need>0&&pool.length){const p=pool.shift(), h=holder(tour,p), nm={...mk(name,h),games:[]};if(h!==p)nm.as={[h]:p};q.matches.push(nm);extra.push(h);need--}
  return grow(tour,name,{ok:true,extra});
}
// The newcomer's place in the draw, and the knockout resized for the new count
function grow(tour,name,res){
  const q=tour.quali;
  q.draw.push(name);tour.n++;
  const K=q.all?bracketSize(tour.n):q.groups?q.K:q.top||knockSize(tour.n);
  if(K!==q.K||q.all){
    q.K=K;
    const rounds=[koFirst(K,q.all?tour.n:K)];
    while(rounds[rounds.length-1].length>1)rounds.push(Array.from({length:rounds[rounds.length-1].length/2},()=>mk(null,null)));
    tour.rounds=rounds;
  }
  if(q.fix)q.fix=fixedPlaces(q.groups.map(g=>g.length),goThrough(q),q.K);
  settle(tour);assignTables(tour);
  return res;
}
// Rounds that wait for the organiser: round 2 of knockouts with round-1 byes (tour.hold), and, when the organiser
// asked to approve every round (tour.gate), each knockout round after the first (and round 1 after qualifying).
// tour.upto = the last round they let start (tour.go: round 2, from before tour.upto).
const gated=(tour,ri)=>!!tour.hold&&ri===1||!!tour.gate&&(ri>=1||ri===0&&!!tour.quali);
const upTo=tour=>tour.upto!=null?tour.upto:tour.go?1:-1;
// The round waiting for the organiser's go, or null: later rounds can't start before it
function waitRound(tour){
  if(tour.champion)return null;
  for(let ri=upTo(tour)+1;ri<tour.rounds.length;ri++)if(ri>=0&&gated(tour,ri))return ri;
  return null;
}
// Round 2 is waiting for the organiser to carry on and round-1 losers can still take a bye (knockouts with byes)
const held=tour=>!!tour.hold&&waitRound(tour)===1;
// Round-1 losers who can still take a bye: beaten in round 1, not removed, not back in already
function backCandidates(tour){
  const out=tour.out||[], back=tour.back||[];
  return tour.rounds[0].filter(m=>m.winner&&!m.bye&&!m.wo&&m.a&&m.b&&!m.lucky).map(m=>m.winner===m.a?m.b:m.a)
    .filter(n=>{const p=placeOf(tour.rounds[0].find(m=>m.a===n||m.b===n),n);return !out.includes(p)&&!back.includes(p)});
}
// Organiser: a round-1 loser takes the empty seat of the bye in round-1 match mi, so the bye player plays them.
// Only while round 2 waits for the organiser. → {ok} | {error}
function backIn(tour,name,mi){
  if(!held(tour))return {error:"Round 2 has started, so the byes are closed"};
  const m=tour.rounds[0][mi];
  if(!m||!m.bye)return {error:"that bye has already been taken"};
  if(!m.a)return {error:"the bye's player isn't known yet"};
  if(!backCandidates(tour).includes(name))return {error:`${name} can't take a bye: only a player beaten in round 1 can`};
  const lostIn=tour.rounds[0].find(x=>x.winner&&(x.a===name||x.b===name)), p=placeOf(lostIn,name);
  m.b=name;m.bye=false;m.winner=null;m.lucky=p;
  if(p!==name)m.as={...(m.as||{}),[name]:p};
  tour.back=[...(tour.back||[]),p];
  settle(tour);freeTables(tour);assignTables(tour);
  return {ok:true};
}
// Organiser: undo backIn while that match hasn't started → {ok} | {error}
function backOut(tour,mi){
  const m=tour.rounds[0][mi];
  if(!m||!m.lucky)return {error:"no one took that bye"};
  if(m.game||m.winner)return {error:"that match has started"};
  tour.back=(tour.back||[]).filter(p=>p!==m.lucky);if(!tour.back.length)delete tour.back;
  if(m.as){delete m.as[m.b];if(!Object.keys(m.as).length)delete m.as}
  m.b=null;m.bye=true;m.winner=m.a;m.table=null;delete m.lucky;
  settle(tour);freeTables(tour);assignTables(tour);
  return {ok:true};
}
// Organiser: the waiting round can start (with byes, the byes left stay byes) → {ok, ri} | {error}
function carryOn(tour){
  const w=waitRound(tour);
  if(w==null)return {error:"no round is waiting"};
  tour.upto=w;if(w===1)tour.go=true;
  settle(tour);assignTables(tour);
  return {ok:true,ri:w};
}
// Organiser: approve each round before it starts (on) or let rounds start on their own (off) → {ok}
// Turned on mid-tournament, the rounds already under way carry on; the next one waits.
function setGate(tour,on){
  if(!on){delete tour.gate;assignTables(tour);return {ok:true}}
  tour.gate=true;
  const begun=ri=>ri<0?true:tour.rounds[ri].some(m=>!m.bye&&(m.table!=null||m.game||m.winner));
  let u=upTo(tour);
  for(let ri=Math.max(u+1,0);ri<tour.rounds.length;ri++)if(begun(ri))u=ri;
  if(u>=0)tour.upto=u;
  return {ok:true};
}
// Names no longer playing (removed, beaten in the knockout, or replaced): one can come back in someone's place
function outPlayers(tour){const on=new Set(activeNames(tour));return everyone(tour).filter(n=>!on.has(n))}
// Organiser: set or correct a match result {ri, mi, winner, wa, wb} when scoring went wrong.
// Not while a game is being played on it, nor once a game has started on the back of its result.
function setResult(tour,r){
  const m=matchOf(tour,r&&r.ri,r&&r.mi);
  if(!m||m.bye)return {error:"no such match"};
  if(!m.a||!m.b)return {error:"this match's players aren't known yet"};
  if(r.winner!==m.a&&r.winner!==m.b)return {error:"the winner must be one of the match's players"};
  const lo=r.winner===m.a?r.wb:r.wa, hi=r.winner===m.a?r.wa:r.wb;
  const to=matchToWin(tour,r.ri,m);
  if(hi!==to||!Number.isInteger(lo)||lo<0||lo>=to)return {error:`the winner has ${to} games and the loser fewer`};
  if(m.game&&!m.game.done)return {error:"a game is being played on this match: finish it first",conflict:true};
  const after=allMatches(tour).filter(x=>x.m!==m&&x.m.game&&feedsFrom(tour,x,r.ri,r.mi,{winner:true}));
  if(after.length)return {error:"a game has already started on the back of this result",conflict:true};
  m.winner=r.winner;m.wa=r.wa;m.wb=r.wb;m.to=to;m.wo=false;m.fixed=true;
  settle(tour);freeTables(tour);assignTables(tour);
  return {ok:true};
}
// ri -1 = qualifying round, 0.. = knockout rounds
const allMatches=tour=>[...(tour.quali?tour.quali.matches.map((m,mi)=>({m,ri:-1,mi})):[]),...tour.rounds.flatMap((r,ri)=>r.map((m,mi)=>({m,ri,mi})))];
const ready=m=>m.a&&m.b&&!m.winner;
// Order a knockout round is called to the tables in: top and bottom half of the bracket in turn, and the same
// inside each half (8 matches → 1,5,3,7,2,6,4,8), so both sides of the draw move on together for the suspense
const spread=n=>{let o=[0];while(o.length<n)o=o.flatMap(i=>[i,i+o.length]);return o.filter(i=>i<n)};
// Every match in the order it is played: qualifying as drawn, then each knockout round, halves taking turns
const playOrder=tour=>[...(tour.quali?tour.quali.matches.map((m,mi)=>({m,ri:-1,mi})):[]),
  ...tour.rounds.flatMap((r,ri)=>spread(r.length).map(mi=>({m:r[mi],ri,mi})))];
// Give free tables to matches whose two players are known, earliest round first (in play order).
// A player can only be at one table at a time (matters in the qualifying round).
function assignTables(tour){
  const used=new Set(), busy=new Set();
  allMatches(tour).forEach(({m})=>{if(m.table!=null&&!m.winner){used.add(m.table);busy.add(m.a);busy.add(m.b)}});
  const w=waitRound(tour);
  // Groups at one table each (q.gt: group → its table, until the group has played all its matches)
  const q=tour.quali, one=!!(q&&q.groups&&q.grp&&q.grp.one), gt=one?(q.gt=q.gt||{}):null;
  if(one)for(const g of Object.keys(gt))if(!tableOn(tour,gt[g])||q.matches.every(m=>m.grp!==+g||m.winner))delete gt[g];
  const kept=new Set(one?Object.values(gt):[]);
  const freeK=()=>{let k=0;while(k<tour.tables&&(used.has(k)||kept.has(k)||!tableOn(tour,k)))k++;return k};
  for(const {m,ri} of playOrder(tour)){
    if(!ready(m)||m.table!=null||w!=null&&ri>=w)continue;
    if(busy.has(m.a)||busy.has(m.b))continue;
    let k;
    if(one&&ri<0&&m.grp!=null){
      if(gt[m.grp]!=null){k=gt[m.grp];if(used.has(k))continue}
      else{k=freeK();if(k>=tour.tables)continue;gt[m.grp]=k;kept.add(k)}
    }else{
      k=freeK();
      if(k>=tour.tables)break;
    }
    m.table=k;used.add(k);busy.add(m.a);busy.add(m.b);
  }
}
// Tables keep their number for good: one the organiser removed stays out (tour.off), and a table can have a name
const tableOn=(tour,k)=>k>=0&&k<tour.tables&&!(tour.off||[]).includes(k);
// The pub's own number for a tournament table: a tournament can use pub tables `first` onwards (default 1),
// so two tournaments at one pub can share its numbered tables (e.g. 1-3 and 4-6)
const pubTable=(tour,k)=>(tour.first||1)+k;
const tableName=(tour,k)=>(tour.names&&tour.names[k])||`Table ${pubTable(tour,k)}`;
// m: a qualifying match, named after its group when there are groups
function roundName(tour,ri,m){
  if(ri<0)return m&&m.grp!=null?`Group ${groupLetter(m.grp)}`:"Qualifying";
  const fromEnd=tour.rounds.length-1-ri;
  return fromEnd===0?"Final":fromEnd===1?"Semi-finals":fromEnd===2?"Quarter-finals":`Round ${ri+1}`;
}
const gameNo=m=>m.wa+m.wb+1;
// Games a player needs to win the match: chosen when the match's first game starts (1 to 5), 2 by default
const toWin=m=>m&&Number.isInteger(m.to)?m.to:TO_WIN;
// The length offered by default: best of 7 in the final, best of 5 in the semi-finals, best of 3 elsewhere
function defaultToWin(tour,ri){
  if(!tour||!tour.rounds||ri<0)return TO_WIN;
  const fromEnd=tour.rounds.length-1-ri;
  return fromEnd===0?4:fromEnd===1?3:TO_WIN;
}
// A match's length: its own once chosen, else the default for its round
const matchToWin=(tour,ri,m)=>Number.isInteger(m.to)?m.to:defaultToWin(tour,ri);
// Game 1 is on but nobody has scored yet: it can still be started again with another order or length
const freshFirst=m=>!!(m&&m.game&&!m.game.done&&!m.game.hist.length&&m.wa+m.wb===0);
// The deciding game: both players one game short of winning the match
const decider=m=>m.wa===toWin(m)-1&&m.wb===toWin(m)-1;

// A match game has been won by name: keep each player's points and toads (for the qualifying table),
// add the game to the match score, decide the match at TO_WIN, and move winners on.
function recordGameWin(tour,m,g,name){
  if(m.games){const per={};for(const h of g.hist){const k=h.who||g.gp[h.p];per[k]=per[k]||{pts:0,toads:0};per[k].pts+=h.s;per[k].toads+=h.c||0}m.games.push(per)}
  if(name===m.a)m.wa++;else m.wb++;
  if(m.wa>=toWin(m))m.winner=m.a;else if(m.wb>=toWin(m))m.winner=m.b;
  settle(tour);
}
function undoGameWin(tour,m,name){
  m.winner=null;if(name===m.a)m.wa--;else m.wb--;if(m.games)m.games.pop();settle(tour);
}

/* ---------- live tournaments (Phase 2) ---------- */
// One change to a table's match, applied the same way on the scoring phone and on the server.
//   {t:"start", ri, mi, gameId, order, at, to?}       a new game, players in throwing order; to = games to win the
//                                                     match, only taken with the match's first game
//   {t:"turn", ri, mi, gameId, expect, id, s, used, at} expect = turns already played, id = the phone's turn id
//   {t:"undo"|"undoWin", ri, mi, gameId, expect, id}   expect = turns played, id = the last turn's id
// → {ok:true, turn?, finished?:{winner}, undone?:true} | {ok:true, dup:true} (already applied)
//   | {ask:[…]} (how many toads? nothing applied) | {error, conflict?:true}
const matchOf=(tour,ri,mi)=>Number.isInteger(ri)&&Number.isInteger(mi)?(ri<0?(tour.quali||{matches:[]}).matches[mi]:(tour.rounds[ri]||[])[mi])||null:null;
// Matches that lost their players (an undone result) give their table back unless a game started there
function freeTables(tour){for(const {m} of allMatches(tour))if(m.table!=null&&!m.winner&&!ready(m)&&!m.game)m.table=null}
function applyOp(tour,table,op){
  const m=matchOf(tour,op&&op.ri,op&&op.mi);
  if(!m)return {error:"no such match"};
  if(m.table!==table)return {error:"that match is not on this table",conflict:true};
  const g=m.game, has=id=>g.hist.some(h=>h.id===id);
  if(op.t==="start"){
    if(g&&g.id===op.gameId)return {ok:true,dup:true};
    if(!ready(m))return {error:"this match is not ready",conflict:true};
    const restart=freshFirst(m);
    if(g&&!g.done&&!restart)return {error:"a game is already being played here",conflict:true};
    const o=op.order;
    if(!Array.isArray(o)||o.length!==2||!o.includes(m.a)||!o.includes(m.b)||o[0]===o[1])return {error:"the order must list the match's two players"};
    if(op.to!=null&&!(Number.isInteger(op.to)&&op.to>=1&&op.to<=5))return {error:"games to win must be 1 to 5"};
    if((!g||restart)&&m.wa+m.wb===0)m.to=op.to!=null?op.to:Number.isInteger(m.to)?m.to:defaultToWin(tour,op.ri);
    if(m.wa+m.wb===0)m.cols=o.slice();
    m.game=Object.assign(matchG(m,o),{id:op.gameId,started:op.at||null});
    return {ok:true};
  }
  if(!g||g.id!==op.gameId)return {error:"that game is not on this table",conflict:true};
  if(op.t==="turn"){
    const old=g.hist[op.expect];
    if(old&&old.id===op.id)return {ok:true,dup:true};
    if(g.done||g.hist.length!==op.expect)return {error:"the scores have moved on",conflict:true};
    const left=g.rem[g.cur], c=coinsFor(g.hist.length,left);
    if(!Number.isInteger(op.s)||op.s<0||op.s>2*c)return {error:"that score is not possible"};
    if(op.used!=null&&!(op.s===left&&finishChoices(op.s,c).includes(op.used)))return {error:"that number of toads is not possible"};
    const t=playTurn(g,op.s,op.used==null?undefined:op.used);
    if(t.ask)return {ask:t.ask};
    Object.assign(g.hist[g.hist.length-1],{id:op.id,at:op.at||null});
    if(!t.won)return {ok:true,turn:t};
    g.done=true;recordGameWin(tour,m,g,g.gp[t.p]);assignTables(tour);
    return {ok:true,turn:t,finished:{winner:g.gp[t.p]}};
  }
  if(op.t==="undo"||op.t==="undoWin"){
    const win=op.t==="undoWin";
    if(!g.done&&g.hist.length===op.expect-1&&!has(op.id))return {ok:true,dup:true};
    const last=g.hist[g.hist.length-1];
    if(g.done!==win||g.hist.length!==op.expect||!last||last.id!==op.id)return {error:"the scores have moved on",conflict:true};
    if(win){
      // Only while nothing has been played on the back of this result
      const after=allMatches(tour).filter(x=>x.m!==m&&x.m.game&&(x.m.table===m.table&&!x.m.winner||feedsFrom(tour,x,op.ri,op.mi,m)));
      if(after.length)return {error:"a game has already started on the back of this result",conflict:true};
      for(const {m:x} of allMatches(tour))if(x!==m&&x.table===m.table&&!x.winner)x.table=null;
      undoGameWin(tour,m,g.gp[g.rem.indexOf(0)]);g.done=false;
    }
    undoTurn(g);freeTables(tour);assignTables(tour);
    return {ok:true,undone:true};
  }
  return {error:"unknown change"};
}
// Does match x take a player from the result of match m (at ri, mi)?
function feedsFrom(tour,x,ri,mi,m){
  if(!m.winner)return false;
  if(ri<0)return x.ri===0;
  return x.ri===ri+1&&x.mi===Math.floor(mi/2);
}

/* ---------- saving (Phase 2) ---------- */
// A finished Single or Duo game as the API's POST /games takes it. info: {id, mode, venue, started, finished}
function gameRecord(g,info){
  return {id:info.id,mode:info.mode,venue:info.venue||null,started:info.started||null,finished:info.finished||null,
    sides:g.gp.slice(),members:g.members?JSON.parse(JSON.stringify(g.members)):null,
    turns:g.hist.map(h=>({p:h.p,who:h.who||g.gp[h.p],s:h.s,c:h.c,bust:!!h.bust,before:h.before,round:h.round,at:h.at||null}))};
}

const Toads={TARGET,TO_WIN,toWin,defaultToWin,matchToWin,freshFirst,decider,coinsFor,keypad,finishChoices,newG,throwOrder,matchG,throwerOf,playTurn,undoTurn,sideStats,playerStats,
  mk,knockSize,bracketSize,topsOf,fmtOf,groupSizes,groupCount,groupOpts,groupTopDefault,groupLetter,splitGroups,groupTables,groupOf,fixedPlaces,placeName,freeOf,held,waitRound,setGate,backCandidates,backIn,backOut,carryOn,goThrough,byeCount,seedOrder,qualiPers,buildTour,standings,qualiDone,settle,withdraw,replace,addPlayer,outPlayers,activeNames,canRename,lineup,everyone,placeOf,holder,label,setResult,allMatches,playOrder,ready,assignTables,roundName,tableOn,tableName,pubTable,gameNo,recordGameWin,undoGameWin,matchOf,applyOp,gameRecord};
if(typeof module!=="undefined"&&module.exports)module.exports=Toads;else root.Toads=Toads;
})(this);
