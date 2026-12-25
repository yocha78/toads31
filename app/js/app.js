// The test copy sits on the same website as the live one, so it keeps its own saved state
const KEY=(window.TOADS_CONFIG||{}).stage==="test"?"toads31-test":"toads31", MAX_TABLES=8;
// Game rules live in rules.js (window.Toads); this file is the page: state, screens and buttons.
const {TARGET,coinsFor,newG,throwerOf,buildTour,gameNo,ready}=Toads;
const CROWN=`<svg class="crown" viewBox="0 0 24 14" aria-hidden="true"><path d="M3 13 1 2.5 7 7 12 0 17 7 23 2.5 21 13Z"/><circle cx="1" cy="2.5" r="1.4"/><circle cx="12" cy="1" r="1.4"/><circle cx="23" cy="2.5" r="1.4"/></svg>`;
const TOAD=`<svg class="toad" viewBox="0 0 16 14" aria-hidden="true"><circle cx="4.5" cy="3.5" r="2.6"/><circle cx="11.5" cy="3.5" r="2.6"/><ellipse cx="8" cy="9" rx="7" ry="4.6"/><circle cx="4.5" cy="3.2" r="1" fill="var(--surface)"/><circle cx="11.5" cy="3.2" r="1" fill="var(--surface)"/></svg>`;
/* State
   players: registered list · g: the single-mode game · tour: knockout bracket, each match holds its own game and table
   focus: which tournament match is on screen · ord: throwing-order picker · last: the win just recorded (for undo) */
let S={players:[],teams:[],tourFormat:"quali",mode:"single",tables:1,stage:"setup",g:null,wins:{},tour:null,focus:null,last:null,ord:null};
const $=id=>document.getElementById(id);

function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}}
function load(){try{const v=JSON.parse(localStorage.getItem(KEY));if(v&&Array.isArray(v.players))S=Object.assign(S,v)}catch(e){}}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}

// The tournament on screen: the TV screen's, a live one this phone follows (S.live, online only), or the local one (S.tour)
let TV=null; // {id, name, venue, status, ver, tour, seen, offline, error} while the page is a TV screen (#tv-<code>)
// SHOW: a copy shown in place of the tournament for a moment (the knockout places while groups are on)
let SHOW=null;
const TOUR=()=>SHOW?SHOW:TV&&TV.tour?TV.tour:S.live&&S.live.tour?S.live.tour:S.tour;
const isTour=()=>!!(S.live&&S.live.tour)||(S.mode==="tournament"&&!!S.tour);
// ri -1 = qualifying round, 0.. = knockout rounds
const matchAt=(ri,mi)=>ri<0?(TOUR().quali||{matches:[]}).matches[mi]||null:(TOUR().rounds[ri]||[])[mi]||null;
const M=()=>isTour()&&S.focus?matchAt(S.focus.ri,S.focus.mi):null;
const G=()=>isTour()?(M()||{}).game||null:S.g;

/* ---------- tournament (the current one, TOUR()) ---------- */
const knockSize=Toads.knockSize;
const standings=()=>Toads.standings(TOUR());
const qualiDone=()=>Toads.qualiDone(TOUR());
const settle=()=>Toads.settle(TOUR());
const all=()=>Toads.allMatches(TOUR());
const assignTables=()=>Toads.assignTables(TOUR());
const roundName=(ri,m)=>Toads.roundName(TOUR(),ri,m);
const tname=k=>Toads.tableName(TOUR(),k), TN=k=>esc(tname(k));
// Team wins are kept apart from player wins, in case a team shares a player's name
const winKey=(g,name)=>g&&g.members?"team:"+name:name;
function matchWins(name){
  if(!isTour())return S.wins[winKey(G(),name)]||0;
  const m=M();if(!m)return 0;
  return name===m.a?m.wa:name===m.b?m.wb:0;
}

// Practice match between two players (or two duos), best of 3, 5, 7 or 9: S.pm = {a, b, wa, wb, to}
// (to = games to win). Best of 1 keeps no match: each game stands alone, as before.
const PM=()=>!isTour()&&S.pm&&S.g&&S.pm.to>1&&S.g.gp.length===2&&S.g.gp.includes(S.pm.a)&&S.g.gp.includes(S.pm.b)?S.pm:null;
// Game 1 is on but nobody has scored yet: order and match length can still be changed
const pmFresh=()=>{const p=PM();return !!(p&&p.wa+p.wb===0&&!S.g.done&&!S.g.hist.length)};
const pmScore=p=>`${p.a} ${p.wa}–${p.wb} ${p.b}`;
function renamePm(from,to){const p=S.pm;if(p){if(p.a===from)p.a=to;if(p.b===from)p.b=to}}

/* ---------- rendering ---------- */
function render(){
  // A TV screen shows nothing else, and leaves this phone's own state alone
  $("tvView").hidden=!TV;$("svView").hidden=!SV;$("app").hidden=!!(TV||SV);
  document.body.classList.toggle("tvmode",!!(TV||SV));
  if(TV){renderTV();return}
  if(SV){renderSV();return}
  for(const id of["setup","orderView","bracketView","game","win","playersView","statsView","menuView","toursView","venuesView","printView"])$(id).hidden=true;
  const views={setup:["setup",renderSetup],menu:["menuView",renderMenu],tours:["toursView",renderTours],players:["playersView",renderPlayers],stats:["statsView",renderStats],venues:["venuesView",renderVenues],order:["orderView",renderOrder],print:["printView",renderPrint],bracket:["bracketView",renderHub],game:["game",renderGame],win:["win",renderWin]};
  $("menuBtn").hidden=!NET.on||MENU_STAGES.includes(S.stage);
  // Logged in as organiser: the Menu button says so, and organiser-only buttons carry the same key
  const orgOn=NET.on&&!!ToadsApi.organiser();
  $("menuBtn").classList.toggle("org",orgOn);$("menuBtn").setAttribute("aria-label",orgOn?"Menu (logged in as organiser)":"Menu");
  document.body.classList.toggle("isorg",orgOn);
  // Manage screens only make sense while logged in
  if(!orgOn&&(S.stage==="venues"||S.manage)){S.manage=false;if(S.stage==="venues")S.stage="menu"}
  // A match left open from a tournament that's gone (e.g. deleted while this phone was on it): back to the start screen
  if(S.focus&&!isTour()){S.focus=null;S.ord=null;S.last=null;if(["game","win","order","bracket"].includes(S.stage))S.stage="setup"}
  if(S.live&&["game","win","order"].includes(S.stage)&&(!M()||!scoring()&&(S.stage!=="game"||!G()||G().done))){S.focus=null;S.ord=null;S.stage="bracket"}
  const v=views[S.stage];
  if(!v){S.stage="setup";return render()}
  $(v[0]).hidden=false;v[1]();
  screenPush();
  gameAwake();
  save();
  if(NET.on)syncGames();
}

function renderSetup(){
  $("codeForm").hidden=!NET.on;
  const T=S.mode==="tournament", D=S.mode==="duo", n=S.players.length;
  $("modeSingle").setAttribute("aria-pressed",S.mode==="single");
  $("modeDuo").setAttribute("aria-pressed",D);
  $("modeTour").setAttribute("aria-pressed",T);
  $("modePractice").setAttribute("aria-pressed",!T);
  $("practiceRow").hidden=T;
  $("modeHint").textContent=T
    ?tourHint(n)
    :D?"Teams of two share one score from 31. Team-mates take it in turns: each time it's the team's go, the other partner throws."
    :"Everyone plays in one game. One player on their own works too.";
  $("teamsBox").hidden=!D;
  if(D)renderTeams();
  $("tablesRow").hidden=!T;
  $("gateRow").hidden=!T||n<3;$("gateOn").checked=gateOn();
  // Formats: Qualifying round and Random byes; with 4, 8, 16… players, Straight knockout instead of Random byes
  const odd=T&&n>=3&&knockSize(n)!==n, pow=T&&powQ(n), fq=T&&(odd||pow)&&["quali","all"].includes(fmtNow(n));
  const gOK=T&&Toads.groupSizes(n).length>0, fg=gOK&&fmtNow(n)==="groups";
  $("formatRow").hidden=!odd&&!pow&&!gOK;
  $("formatRow").classList.toggle("seg2",!gOK);
  $("fmtGroups").hidden=!gOK;
  $("fmtGroups").setAttribute("aria-pressed",fg);
  $("fmtQuali").setAttribute("aria-pressed",fq);
  $("fmtByes").setAttribute("aria-pressed",!fq&&!fg);
  $("fmtByes").textContent=pow?"Straight knockout":"Random byes";
  renderTop(fq);
  renderPer(fq);
  renderGroups(fg);
  $("tablesVal").textContent=S.tables;
  $("tablesMinus").disabled=S.tables<=1;
  $("tablesPlus").disabled=S.tables>=MAX_TABLES;
  $("playerList").innerHTML=S.players.map((p,i)=>`<li><span class="num">${i+1}</span><span class="pname">${esc(p)}${guestTag(p)}</span>${regBtn(p,i)}<button class="x" data-i="${i}" aria-label="Remove ${esc(p)}">Remove</button></li>`).join("");
  $("noPlayers").hidden=n>0;
  $("playerCount").textContent=n?`(${n})`:"";
  $("noPlayers").textContent=T?"Add at least two players.":D?"Add players, then put them into teams of two below.":"Add one or more players.";
  $("shuffleBtn").hidden=!(T&&n>2);
  renderDrawPreview(T,n);
  if(NET.on)renderOnline();
  if(NET.on)renderLiveSetup();
  setupStart();
}
// Tournament mode, online: tournaments to follow, and (organiser) the option to run this one live
function renderLiveSetup(){
  const T=S.mode==="tournament", org=!!ToadsApi.organiser(), list=NET.liveList||[];
  $("liveBox").hidden=!T&&!NET.liveMsg;
  // Live now: the running tournaments, one tap to open (organiser changes stay in the Menu)
  $("liveNow").hidden=!T||!list.length;
  $("liveList").innerHTML=list.map(t=>`<li><button type="button" data-follow="${esc(t.id)}"><span class="nm">${esc(t.name)}</span><span class="hint">${[t.venue&&esc(t.venue),t.champion&&`Champion: ${esc(t.champion)}`].filter(Boolean).join(" · ")||"Tap to follow the tables and the bracket"}</span></button></li>`).join("");
  $("liveCreate").hidden=!T||!org;
  $("liveOn").checked=!!S.liveOn;
  $("liveFields").hidden=!S.liveOn;
  $("liveOrgLink").hidden=!T||org;
  $("liveHint").textContent=!T?"":!org?"The organiser can run a tournament live, so everyone follows it and each table scores from its own phone."
    :S.liveOn?"Each table is scored from a phone at the table: anyone there taps Score this table, no PIN needed.":"";
  $("liveHint").hidden=!$("liveHint").textContent;
  $("liveMsg").textContent=NET.liveMsg||"";
  $("vtPickBox").hidden=!NET.vtPick;
  $("vtPick").innerHTML=(NET.vtPick||[]).map(p=>`<li><button type="button" data-vtpick="${esc(p.id)}" data-k="${p.k}"><span class="nm">${esc(p.name)}</span><span class="hint">Opens its Table ${p.n}</span></button></li>`).join("");
  if(document.activeElement!==$("liveFirst"))$("liveFirst").innerHTML=firstOptions(S.liveFirst||1,S.tables);
}
// Qualifying: how many matches each player plays, each choice with the matches per table it makes
const qualiPer=n=>Toads.qualiPers(n).includes(S.qualiPer)?S.qualiPer:2;
// The format the tournament will be built with. With 4, 8, 16… players qualifying is optional (S.qualiPow), and
// "All" or "Top" is the dropdown's last pick (S.qualiAll); otherwise the format buttons and dropdown set S.tourFormat.
const powQ=n=>n>=4&&knockSize(n)===n;
const fmtNow=n=>S.tourFormat==="groups"&&Toads.groupSizes(n).length?"groups":powQ(n)?(S.qualiPow?(S.qualiAll?"all":"quali"):"knockout"):S.tourFormat==="byes"?"byes":S.tourFormat==="all"?"all":"quali";
function tourMatches(n,per){const f=fmtNow(n), q=["quali","all"].includes(f)&&n>=3?Math.floor(n*per/2):0;return {quali:q,total:q+(f==="quali"?qualiTop(n):n)-1}}
// Qualifying round: how many go through to the knockout, the organiser's pick, else as many as fit.
// One dropdown for both qualifying formats: "All n" is format "all" (byes for the top seeds), "Top K" is format "quali".
const qualiTop=n=>Toads.topsOf(n).includes(S.qualiTop)?S.qualiTop:Toads.topsOf(n)[0]||knockSize(n);
const topArg=n=>{const f=fmtNow(n);if(f==="groups")return grpTop(n);return f==="all"?(powQ(n)?n:null):f==="quali"&&qualiTop(n)!==knockSize(n)?qualiTop(n):null};
// The organiser approves each round before it starts (on unless they turned it off)
const gateOn=()=>S.gate!==false;
// Options of a setup dropdown: rebuilt only when they change, and never while it is in use.
// Rebuilding a focused dropdown on every change froze finger scrolling on iPhones.
function setOpts(id,html){const el=$(id);if(el.dataset.opts===html||document.activeElement===el)return;el.innerHTML=html;el.dataset.opts=html}
function renderTop(on){
  $("topRow").hidden=!on;if(!on)return;
  const n=S.players.length, top=qualiTop(n);
  const all=fmtNow(n)==="all", b=Toads.bracketSize(n)-n;
  setOpts("topSel",`<option value="all"${all?" selected":""}>All ${n} (${!b?"qualifying sets the seeding":b===1?"the top one gets a bye":`top ${b} get a bye`})</option>`
    +Toads.topsOf(n).map(k=>`<option value="${k}"${!all&&k===top?" selected":""}>Top ${k} of ${n}${k===2?" (straight to the final)":""}</option>`).join(""));
}
// Groups: the organiser's picks (S.grp), checked against the number of players
const grpArg=n=>fmtNow(n)==="groups"?Toads.groupOpts(n,S.grp):null;
// Go-through choices: 2, 4, 8… overall, "top 1, 2… of each group" (group places only), and everyone
function grpTops(n){
  const o=Toads.groupOpts(n,S.grp), G=Toads.groupCount(n,o.size), small=Math.floor(n/G), out=[];
  for(let k=knockSize(n)<n?knockSize(n):n/2;k>=2;k/=2)out.push(k);
  if(o.pick==="pos")for(let x=1;x<small;x++)if(x*G>=2&&x*G<n&&!out.includes(x*G))out.push(x*G);
  out.push(n);
  return out.sort((a,b)=>b-a);
}
const grpTop=n=>{const o=Toads.groupOpts(n,S.grp), d=Toads.groupTopDefault(n,o.size);return grpTops(n).includes(S.grpTop)?S.grpTop:d};
// "the 11 group winners and the 5 best seconds", for a go-through count with group places first
function grpWho(n,T){
  const o=Toads.groupOpts(n,S.grp), G=Toads.groupCount(n,o.size), full=Math.floor(T/G), rest=T-full*G;
  const pl=["winner","second","third","fourth","fifth","sixth","seventh"], word=i=>pl[i]||`${i+1}th`;
  const all=k=>k===1?`the ${G} group winners`:`the top ${k} of each group`;
  if(T===n)return "everyone";
  if(!full)return `the ${T} best group winners`;
  return rest?`${all(full)} and the ${rest===1?"best":`${rest} best`} ${word(full)}${rest===1?"":"s"}`:all(full);
}
function grpMatches(n){const o=Toads.groupOpts(n,S.grp);return Toads.splitGroups(S.players,o.size,o.block).reduce((a,g)=>a+g.length*(g.length-1)/2,0)}
function renderGroups(on){
  for(const id of ["grpSizeRow","grpPickRow","grpTopRow","grpDealRow","grpOneRow","grpHint","grpFixRow"])$(id).hidden=!on;
  if(!on)return;
  const n=S.players.length, o=Toads.groupOpts(n,S.grp), T=grpTop(n), K=Toads.bracketSize(T);
  $("grpFixRow").hidden=o.pick!=="pos";$("grpFix").value=o.fixed?"fixed":"results";
  setOpts("grpSize",Toads.groupSizes(n).map(s=>{const g=Toads.splitGroups(S.players,s,o.block), big=g.filter(x=>x.length===s).length;
    return `<option value="${s}"${s===o.size?" selected":""}>${s} (${g.length} groups)</option>`}).join(""));
  $("grpPick").value=o.pick;
  setOpts("grpTop",grpTops(n).map(k=>{const b=Toads.bracketSize(k)-k, lab=k===n?`All ${n}`:`${k}`;
    return `<option value="${k}"${k===T?" selected":""}>${lab}${b?` (${b} byes)`:""}</option>`}).join(""));
  $("grpDeal").value=o.block?"block":"deal";
  $("grpOne").checked=o.one;
  const tables=Math.max(1,Math.min(S.tables,Math.floor(n/2))), gm=grpMatches(n), total=gm+T-1;
  $("grpHint").textContent=`${T===n?`All ${n} go through`:o.pick==="pos"?`${T} go through: ${grpWho(n,T)}`:`The ${T} best records go through`}${K>T?`, and the top ${K-T} get a bye`:""}. ${gm} group matches, ${total} in all with the knockout of ${K}, on ${tables} table${tables===1?"":"s"} (${perTable(total,tables)} per table).`;
}
const perTable=(total,tables)=>{const x=total/tables;return Number.isInteger(x)?`${x}`:`${Math.floor(x)}–${Math.ceil(x)}`};
function renderPer(on){
  $("perRow").hidden=!on;if(!on)return;
  const n=S.players.length, per=qualiPer(n), tables=Math.max(1,Math.min(S.tables,Math.floor(n/2)));
  setOpts("perSel",Toads.qualiPers(n).map(m=>`<option value="${m}"${m===per?" selected":""}>${m} (${perTable(tourMatches(n,m).total,tables)} per table)</option>`).join(""));
  const c=tourMatches(n,per);
  $("perHint").textContent=`${c.quali} qualifying matches, ${c.total} in all with the knockout, on ${tables} table${tables===1?"":"s"}.`+(n%2?" 3 or 5 need an even number of players.":"");
  // One match each with an odd number: the organiser picks who goes straight through
  const f=freeP(n);$("freeRow").hidden=!f;
  if(f)setOpts("freeSel",S.players.map(p=>`<option${p===f?" selected":""}>${esc(p)}</option>`).join(""));
}
// Random byes: who gets them, drawn at random once so the preview shows the draw that will be used.
// The organiser can then tap names in the preview to take a bye away or give one, so the list can be short
// while they swap; it is drawn again (keeping their picks) only when the players or the number of byes change.
const byesNeeded=n=>S.tourFormat==="byes"&&knockSize(n)<n?knockSize(n)*2-n:0;
function luckyP(n){
  const b=byesNeeded(n);
  if(!b)return null;
  const cur=Array.isArray(S.lucky)?[...new Set(S.lucky)]:null, keep=cur?cur.filter(p=>S.players.includes(p)):[];
  if(!cur||S.luckyB!==b||keep.length!==cur.length||keep.length>b){
    const pool=S.players.filter(p=>!keep.includes(p));for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]]}
    S.lucky=keep.slice(0,b).concat(pool.slice(0,Math.max(0,b-keep.length)));S.luckyB=b;
  }
  return S.lucky;
}
// How many byes are still to give out (the organiser took some away), 0 when the draw is ready
const byesShort=n=>{const b=byesNeeded(n);return b?b-luckyP(n).length:0};
// Who goes straight through (1 qualifying match each, odd number of players): the organiser's pick, else the last
const freeP=n=>Toads.freeOf(S.players,qualiPer(n),S.freeP);
// The two-column layout for desktops and laptops (the same width as in app.css)
const wide=matchMedia("(min-width:1000px)");
wide.addEventListener("change",()=>render());
// The matches the draw makes with the list as it stands, so the organiser can shuffle before starting
function renderDrawPreview(T,n){
  $("drawPrev").hidden=!(T&&n>=3);$("tvPrevBtn").hidden=true;if($("drawPrev").hidden)return;
  // A wide screen has room for the draw beside the list, so it starts open there
  if(wide.matches&&!$("drawPrev").dataset.seen){$("drawPrev").open=true;$("drawPrev").dataset.seen="1"}
  const K=knockSize(n);
  const t=buildTour(S.players.slice(),S.tables,fmtNow(n),()=>0,qualiPer(n),freeP(n),luckyP(n),topArg(n),grpArg(n)), vs=m=>`<li>${esc(m.a)} v ${esc(m.b)}</li>`;
  if(t.quali&&t.quali.groups){
    const q=t.quali, b=Toads.byeCount(q);
    $("tvPrevBtn").hidden=false;
    $("drawPrevSum").textContent=`${q.groups.length} groups, ${q.matches.length} group matches`;
    $("drawPrevBody").innerHTML=q.groups.map((g,i)=>`<h4>Group ${Toads.groupLetter(i)}</h4><p>${g.map(esc).join(", ")}</p>`).join("")
      +`<p class="hint">Then ${q.all?`all ${n}`:`${Toads.goThrough(q)}`} play a knockout of ${q.K}${b?`, and the top ${b} get a bye`:""}. Two players from the same group don't meet in its first round.</p>`
      +(q.fix?`<h4>Knockout round 1</h4><ol>${q.fix.map(([x,y])=>`<li>${esc(Toads.placeName(x))}${y?` v ${esc(Toads.placeName(y))}`:": bye"}</li>`).join("")}</ol>`:"");
  }else if(t.quali){
    $("tvPrevBtn").hidden=false;
    $("drawPrevSum").textContent=`${t.quali.matches.length} qualifying matches`;
    $("drawPrevBody").innerHTML=`<ol>${t.quali.matches.map(vs).join("")}</ol>`+(t.quali.free?`<p class="hint">${esc(t.quali.free)} goes straight through.</p>`:"")
      +`<p class="hint">Then ${t.quali.all?`all ${n} play a knockout of ${t.quali.K}${Toads.byeCount(t.quali)?`, and the top ${Toads.byeCount(t.quali)} in qualifying get a bye`:""}`:`the top ${t.quali.K} play a seeded knockout`}. Who meets whom depends on the qualifying table.</p>`;
  }else{
    const short=byesShort(n);
    if(short){
      $("drawPrevSum").textContent=`${short} bye${short===1?"":"s"} still to give`;
      $("drawPrevBody").innerHTML=byePicker(n);$("drawPrev").open=true;
      return;
    }
    $("tvPrevBtn").hidden=false;
    const r0=t.rounds[0];
    const pl=r0.filter(m=>!m.bye).length, by=r0.length-pl;
    $("drawPrevSum").textContent=`${Toads.roundName(t,0)}: ${pl} match${pl===1?"":"es"}${by?`, ${by} bye${by===1?"":"s"}`:""}`;
    $("drawPrevBody").innerHTML=(t.format==="byes"?byePicker(n):"")+`<ol>${r0.map(m=>m.bye?`<li>${esc(m.a)}: bye</li>`:vs(m)).join("")}</ol>`;
  }
}
// The TV screen as it will look when the tournament starts (first round on the tables), from the draw as it stands.
// Nothing is saved or sent: Exit comes back to the setup.
function previewTV(){
  const n=S.players.length;if(n<3||byesShort(n))return;
  const t=buildTour(S.players.slice(),S.tables,fmtNow(n),()=>0,qualiPer(n),freeP(n),luckyP(n),topArg(n),grpArg(n));
  if(liveCreating()&&(S.liveFirst||1)>1)t.first=S.liveFirst;
  Toads.settle(t);Toads.assignTables(t);
  TV={preview:true,tour:t,name:$("liveName").value.replace(/\s+/g," ").trim()||"Tournament",venue:S.venue||null,status:"live"};
  render();window.scrollTo(0,0);
}
// Random byes: every player as a button, the ones with a bye lit; tap to take a bye away or give one
function byePicker(n){
  const b=byesNeeded(n), L=luckyP(n), short=b-L.length;
  const msg=short?`Tap ${short===1?"the player":`${short} players`} who should get ${short===1?"it":"them"}.`
    :`To change ${L.length===1?"the bye":"who gets a bye"}, tap a lit name to take ${L.length===1?"it":"their bye"} away, then tap who should get it instead. Shuffle the draw picks again at random.`;
  return `<h4>Byes (${L.length} of ${b})</h4><div class="chips byepick">${S.players.map(p=>`<button type="button" data-bye="${esc(p)}" aria-pressed="${L.includes(p)}"${!short&&!L.includes(p)?" disabled":""}>${esc(p)}</button>`).join("")}</div><p class="hint">${msg}</p>`;
}
function tourHint(n){
  const base="Knockout, one against one. Matches are best of 3 (first to win 2 games), the semi-finals best of 5 and the final best of 7; the length can be changed when a match starts, and winners meet in the next round.";
  if(n<2)return base;
  const K=knockSize(n);
  const fmt=fmtNow(n);
  if(fmt==="knockout")return `${base} With ${n} players the draw follows the list: 1 v 2, 3 v 4…`+(powQ(n)?" Or pick Qualifying round to play qualifying matches first.":"");
  if(fmt==="byes"){
    const b=K*2-n;
    return `${base} With ${n} players, ${b} player${b===1?"":"s"} picked at random get${b===1?"s":""} a bye and skip round 1 (you can choose them yourself in the preview below). Byes only happen in round 1, so after that everyone plays every round.`+(n===3?" With 3 players that means the bye goes straight to the final.":"");
  }
  if(fmt==="groups"){
    const o=Toads.groupOpts(n,S.grp), G=Toads.groupCount(n,o.size), T=grpTop(n), K2=Toads.bracketSize(T), b=K2-T;
    return `${base} With ${n} players there are ${G} groups of ${o.size}${n%G?` or ${o.size-1}`:""} first: everyone plays everyone in their group once${o.one?", each group at one table":""}. Then ${T===n?`all ${n} go`:o.pick==="pos"?`${T} go through (${grpWho(n,T)})`:`the ${T} best records overall go through`} into a seeded knockout${b?` of ${K2}, and the top ${b} get a bye through round 1`:""}. ${o.pick==="pos"?o.fixed?" The knockout places are fixed from the start (1st Group A v 2nd Group B…).":" The knockout places follow the results: the best group winner is seed 1.":""} Records from groups of different sizes are compared by share of matches won, then games won − lost per match, then points per toad.`;
  }
  const per=qualiPer(n), f=freeP(n), fr=f?` ${f} plays no qualifying match and goes straight through, seeded just below the byes${fmt==="all"?"":" (so the top seed, as this format has no byes)"}.`:"";
  if(fmt==="all"){
    const K2=Toads.bracketSize(n), b=K2-n;
    return `${base} With ${n} players there's a qualifying round first: ${per===1?`${f?`everyone but ${f}`:"everyone"} plays 1 match, against the player straight across the list`:`everyone plays ${per} matches against the players nearest them in the list${per%2?" (and the one straight across)":""}`}. Then all ${n} go into a seeded knockout${b?` of ${K2}, and ${b===1?"the top qualifier gets":`the top ${b} in qualifying get`} a bye through round 1`:": qualifying only sets who meets whom"}.`+fr;
  }
  return `${base} With ${n} players there's a qualifying round first: ${per===1?`${f?`everyone but ${f}`:"everyone"} plays 1 match, against the player straight across the list`:`everyone plays ${per} matches against the players nearest them in the list${per%2?" (and the one straight across)":""}`}, then the top ${qualiTop(n)} go into a seeded knockout.`+fr;
}
function setupStart(){
  const T=S.mode==="tournament", D=S.mode==="duo", n=S.players.length;
  $("startBtn").disabled=T?n<2||byesShort(n)>0:D?!!teamProblem():n===0;
  $("startBtn").textContent=T?(liveCreating()?"Start live tournament":"Start tournament"):D?"Start duo game":n===1?"Start solo game":"Start game";
  if(D)$("teamHint").textContent=teamProblem()||"Ready. The partner chosen as 1st throws on the team's first turn.";
}

const liveCreating=()=>NET.on&&S.mode==="tournament"&&!!S.liveOn&&!!ToadsApi.organiser();
/* ---------- online: shared players and venues, only when config.js gives an API ---------- */
// Without an API none of this shows and the app works exactly as before.
const NET={on:ToadsApi.enabled,players:ToadsApi.cached("players"),venues:ToadsApi.cached("venues"),fresh:false,saving:{},note:""};
const newId=()=>crypto.randomUUID?crypto.randomUUID():"10000000-1000-4000-8000-100000000000".replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
const nameKey=n=>String(n).normalize("NFC").toLocaleLowerCase("en-GB");
const findIn=(list,n)=>list.find(x=>nameKey(x.name)===nameKey(n));
const byName=(a,b)=>a.name.localeCompare(b.name,"en-GB",{sensitivity:"base"});
const guestTag=p=>NET.on&&!findIn(NET.players,p)?`<span class="tag">guest</span>`:"";
const regBtn=(p,i)=>NET.on&&!findIn(NET.players,p)?`<button class="x reg" data-reg="${i}"${NET.saving[p]?" disabled":""} aria-label="Register ${esc(p)} as a player">${NET.saving[p]?"Saving…":"Register"}</button>`:"";
async function loadDirectory(){
  const [pl,vn]=await Promise.all([ToadsApi.list("players"),ToadsApi.list("venues")]);
  NET.players=pl.items;NET.venues=vn.items;NET.fresh=pl.fresh&&vn.fresh;
  if(["setup","players","stats","venues"].includes(S.stage))render();
}
function renderOnline(){
  $("venueBox").hidden=false;
  // A venue the organiser has since deleted drops out once the list is fresh
  if(S.venue&&NET.fresh&&!findIn(NET.venues,S.venue)){S.venue="";save()}
  if(document.activeElement!==$("venueSelect"))$("venueSelect").innerHTML=venueOptions(S.venue);
  $("nameInput").setAttribute("list","playerOptions");
  const free=NET.players.filter(p=>!S.players.some(x=>nameKey(x)===nameKey(p.name))).sort(byName);
  $("playerOptions").innerHTML=free.map(p=>`<option value="${esc(p.name)}"></option>`).join("");
  // Tap to add: registered players matching what is typed, at most 12
  const q=nameKey($("nameInput").value.trim()), shown=free.filter(p=>!q||nameKey(p.name).includes(q)).slice(0,12);
  $("regBox").hidden=false;
  // The A to Z picker: always there on a wide screen; on a phone it opens full screen from a button
  // pick must be a real true/false: classList.toggle(name, undefined) flips the class on every render,
  // which left the page locked (noscroll) after every other change on a phone
  const many=NET.players.length>0, pick=!!(many&&(wide.matches||NET.pick));
  $("regPick").hidden=!pick;$("regPick").classList.toggle("fullsheet",pick&&!wide.matches);document.body.classList.toggle("noscroll",pick&&!wide.matches);
  $("regOpen").hidden=!many||wide.matches||!!q;
  $("regOpen").innerHTML=`<b>Choose from registered players</b><span>${NET.players.length} registered, ${S.players.length} in the list</span>`;
  if(pick)renderPicker();
  if(wide.matches&&many){
    $("regChips").innerHTML="";
    $("regHint").textContent=NET.note||(NET.fresh?"":"Offline: last saved list.");$("regHint").hidden=!$("regHint").textContent;
    return;
  }
  $("regHint").hidden=false;
  // On a phone the suggestions only show while typing; the button above opens the full list
  if(many&&!q)shown.length=0;
  $("regChips").innerHTML=shown.map(p=>`<button type="button" data-add="${esc(p.name)}">${esc(p.name)}</button>`).join("");
  $("regHint").textContent=NET.note||(!NET.players.length?(NET.fresh?"No registered players yet. Add a name, then tap Register to keep it for next time.":"Can't reach the players list. Names you add are guests for now."):
    (shown.length?"Tap a registered player to add them.":q?"No registered player matches. Add them as a guest.":"Type a name to add, or choose from the registered players.")+(NET.fresh?"":" (Offline: last saved list.)"));
}
// First letter for the A to Z headings, accents dropped (Émile goes under E)
const initial=n=>{const c=String(n).normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().charAt(0).toUpperCase();return /[A-Z]/.test(c)?c:"#"};
function renderPicker(){
  const q=nameKey($("regSearch").value.trim()), inn=p=>S.players.some(x=>nameKey(x)===nameKey(p.name));
  const all=NET.players.slice().sort(byName), shown=all.filter(p=>!q||nameKey(p.name).includes(q)), groups={};
  for(const p of shown)(groups[initial(p.name)]||=[]).push(p);
  const inCount=all.filter(inn).length;
  $("regCount").textContent=`${inCount} of ${all.length} in`;
  $("regAZ").innerHTML=[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map(l=>`<button type="button" data-az="${l}"${groups[l]?"":" disabled"}>${l}</button>`).join("");
  $("regList").innerHTML=shown.length?Object.keys(groups).sort().map(l=>`<section class="reggrp" data-l="${l}"><h4>${l}</h4>${groups[l].map(p=>`<button type="button" class="regrow" data-add="${esc(p.name)}" aria-pressed="${inn(p)}"><span>${esc(p.name)}</span><i>${inn(p)?"In":"Add"}</i></button>`).join("")}</section>`).join("")
    :`<p class="hint">No registered player matches. Close this and add them as a guest.</p>`;
}
async function registerPlayer(p){
  NET.saving[p]=true;NET.note="";render();
  const r=await ToadsApi.add("players",{name:p});
  delete NET.saving[p];
  if(r.item){
    NET.players=NET.players.filter(x=>x.id!==r.item.id).concat([r.item]);
    // Already registered with other capitals: use that spelling everywhere
    if(r.item.name!==p&&!S.players.includes(r.item.name)){
      S.players=S.players.map(x=>x===p?r.item.name:x);
      S.teams.forEach(t=>{if(t.a===p)t.a=r.item.name;if(t.b===p)t.b=r.item.name});
      if(S.wins[p]!=null){S.wins[r.item.name]=S.wins[p];delete S.wins[p]}
      renamePm(p,r.item.name);
    }
    NET.note=r.created?`${r.item.name} is registered.`:`${r.item.name} was already registered.`;
  }else NET.note=r.offline?`No signal, so ${p} stays a guest. Try Register again later.`:`Couldn't register ${p}: ${r.error}.`;
  if(S.stage==="setup")render();
}
// Saved games: a finished Single or Duo game is queued, then sent once it can no longer be undone
const heldGame=()=>S.stage==="win"&&S.last&&!M()&&G()&&G().id||null;
async function syncGames(){
  const r=await ToadsApi.flush(heldGame());
  if(r){NET.sync=r;if(r.sent)NET.saved=Date.now()}
  syncNote();
}
function syncNote(){
  const q=ToadsApi.queued(), held=heldGame(), waiting=q.filter(x=>x.id!==held).length, r=NET.sync||{};
  const plural=n=>`${n} game${n===1?"":"s"}`;
  $("syncNote").textContent=waiting&&r.failed?`Offline: ${plural(waiting)} waiting to send.`
    :waiting?`Sending ${plural(waiting)}…`
    :held&&q.some(x=>x.id===held)?"This game is saved to the shared scores when you play again or change players."
    :NET.saved&&Date.now()-NET.saved<8000?"Game saved.":"";
  $("syncNote").hidden=!$("syncNote").textContent;
}
/* ---------- players & stats, and the organiser's tidy-up (online only) ---------- */
const fmtDate=iso=>new Date(iso).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});
const fmtMonth=m=>new Date(m+"-01T12:00:00Z").toLocaleDateString("en-GB",{month:"short",year:"numeric"});
const fmtAvg=a=>a==null?"–":a.toFixed(2);
function renderPlayers(){
  const list=NET.players.slice().sort(byName);
  $("dirList").innerHTML=list.map(p=>`<button type="button" data-stats="${esc(p.id)}">${esc(p.name)}</button>`).join("");
  $("playersTitle").textContent=S.manage?"Manage players":"Players";
  $("playersHint").textContent=list.length?(S.manage?"Tap a player to rename, merge or delete them, or delete some of their games.":"Tap a player to see their stats.")+(NET.fresh?"":" (Offline: last saved list.)")
    :NET.fresh?"No registered players yet. Register players from the setup screen.":"Can't reach the players list right now.";
}
// The menu (top right): players & stats, tournaments, and the organiser's login and tidy-up
const MENU_STAGES=["menu","players","stats","tours","venues","print"];
function renderMenu(){
  const org=ToadsApi.organiser();
  $("orgOff").hidden=!!org;$("orgOn").hidden=!org;
  $("orgLogin").hidden=!NET.orgForm;$("orgOpen").hidden=!!NET.orgForm;
  $("wipeYes").disabled=$("wipeInput").value.trim()!=="DELETE";
  $("soundOn").checked=soundOn();
  $("aboutVer").textContent=$("verLine").textContent;
}
// Manage venues (organiser): add, rename, delete
function renderVenues(){
  $("venueAdmin").innerHTML=NET.venues.slice().sort(byName).map(v=>`<li data-venue="${esc(v.id)}">
    <input type="text" value="${esc(v.name)}" maxlength="60" aria-label="Venue name"><button class="x" data-vsave>Save</button><button class="x" data-vqr>Table QR codes</button><button class="x" data-vdel>${NET.armed==="venue:"+v.id?"Tap again to delete":"Delete"}</button></li>`).join("")||`<li class="hint">No venues yet.</li>`;
}
// Open the Menu at the organiser login (from the Tournament tab)
function openOrgLogin(){NET.orgForm=true;openMenu();$("orgBox").scrollIntoView({block:"start"});$("orgPassword").focus()}
function openMenu(){
  if(!MENU_STAGES.includes(S.stage))S.menuFrom=S.stage;
  S.stage="menu";$("wipeConfirm").hidden=true;render();loadDirectory();window.scrollTo(0,0);
}
// Back from the menu to whatever was on screen, if it still makes sense
function closeMenu(){
  let st=S.menuFrom||"setup";
  if(["game","win"].includes(st)&&!G())st=isTour()?"bracket":"setup";
  if(st==="order"&&!S.ord)st=isTour()?"bracket":"setup";
  if(st==="bracket"&&!isTour())st="setup";
  S.stage=st;render();window.scrollTo(0,0);
}

/* ---------- tournament management (online; editing needs the organiser) ---------- */
async function loadTours(){
  NET.toursMsg=NET.toursMsg||"";
  const r=await ToadsApi.tour("GET","?all=1");
  NET.tours=r.status===200&&r.data?r.data.tournaments:null;
  NET.toursOffline=!!r.offline;
  if(S.stage==="tours")render();
}
function openTours(manage){NET.toursFromLive=false;S.manage=!!manage;S.stage="tours";NET.tours=NET.tours||null;NET.tourAct=null;NET.toursMsg="";render();loadTours();if(manage)loadDirectory();window.scrollTo(0,0)}
const tvUrl=id=>location.origin+location.pathname+"#tv-"+id;
const statusText=t=>t.status==="ended"?"Ended":t.champion?`Won by ${t.champion}`:"Live";
function renderTours(){
  const org=S.manage&&!!ToadsApi.organiser(), list=NET.tours, a=NET.tourAct||{};
  $("toursTitle").textContent=org?"Manage tournaments":"Tournaments";
  $("toursHint").textContent=!list?(NET.toursOffline?"No signal, so the tournaments can't be listed. Try again in a moment.":"Loading…")
    :!list.length?"No tournaments yet."+(org?" Start one from the Tournament tab on the start screen.":""):
    org?"Edit, restart, end or delete a tournament. To start a new one, use the Tournament tab on the start screen.":"Open one to follow it, or put it on a TV screen.";
  $("toursMsg").textContent=NET.toursMsg||"";
  $("toursMsg").className="msg"+(/^(Can't|No signal|That)/.test(NET.toursMsg||"")?" bad":NET.toursMsg?" good":"");
  $("toursList").innerHTML=(list||[]).map(t=>{
    const on=a.id===t.id, id=esc(t.id);
    let extra="";
    if(on&&a.kind==="edit")extra=a.data?editPanel(t,a.data):`<p class="hint">Loading…</p>`;
    if(on&&(a.kind==="restart"||a.kind==="delete"))extra=`<div class="confirm">
      <span>${a.kind==="restart"?`Start ${esc(t.name)} again from the draw? Every result goes, and phones scoring a table give it up.`:`Delete ${esc(t.name)} for everyone? Phones following it lose it. This can't be undone.`}</span>
      <label class="check"><input type="checkbox" data-games${a.kind==="restart"?" checked":""}> Also take its saved games out of the players' stats</label>
      <div class="actions"><button type="button" data-cancel>Cancel</button><button class="primary" type="button" data-yes="${a.kind}">${a.kind==="restart"?"Restart":"Delete"}</button></div></div>`;
    if(on&&a.kind==="end")extra=`<div class="confirm"><span>End ${esc(t.name)} for everyone? Scoring stops, and the results stay visible.</span>
      <div class="actions"><button type="button" data-cancel>Cancel</button><button class="primary" type="button" data-yes="end">End tournament</button></div></div>`;
    return `<div class="tourcard" data-tour="${id}">
      <div class="tn"><b>${esc(t.name)}</b><span class="pill${t.status==="live"&&!t.champion?"":" idle"}">${esc(statusText(t))}</span></div>
      <div class="ti">${esc(tourLine(t))}</div>
      <div class="ti">${t.venue?esc(t.venue)+" · ":""}${fmtDate(t.created)}</div>
      <div class="actions"><button type="button" class="primary" data-open>Open</button><a class="btn" href="${esc(tvUrl(t.id))}" target="_blank" rel="noopener">TV screen</a></div>
      ${org?`<div class="tclaim"><button type="button" class="link" data-qrs>Table QR codes</button>${on&&a.kind==="edit"?"":`<button type="button" class="link" data-act="edit">Edit</button>`}</div>`:""}
      ${extra}</div>`;
  }).join("");
}
// One line for a tournament card, e.g. "Qualifying · 3 of 9 played · 2 tables · code Y9KMJM"
function tourLine(t){
  const tour=Toads.buildTour(Array.from({length:t.players},(_,i)=>"p"+i),t.tables,Toads.fmtOf(t.format),()=>0,t.per||2,null,null,t.top||null,t.grp||null);
  const total=(tour.quali?tour.quali.matches.length:0)+tour.rounds.flat().filter(m=>!m.bye).length, played=t.played||0;
  const phase=t.status==="ended"?"Ended":t.champion?"Finished":tour.quali&&played<tour.quali.matches.length?(tour.quali.groups?"Groups":"Qualifying"):"Knockout";
  return `${phase} · ${played} of ${total} played · ${t.players} players · ${t.tables} table${t.tables===1?"":"s"} · code ${t.id}`;
}
// How many matches a tournament has: per round, in total, and per table (each match is 2 or 3 games)
function matchPlan(t){
  const tour=Toads.buildTour(Array.from({length:t.players},(_,i)=>"p"+i),t.tables,Toads.fmtOf(t.format),()=>0,t.per||2,null,null,t.top||null,t.grp||null);
  const rounds=[...(tour.quali?[[tour.quali.groups?"Groups":"Qualifying",tour.quali.matches.length]]:[]),...tour.rounds.map((r,ri)=>[Toads.roundName(tour,ri),r.filter(m=>!m.bye).length])];
  const total=rounds.reduce((a,r)=>a+r[1],0), per=total/t.tables;
  return `<div class="plan"><span>${rounds.map(([n,k])=>`${esc(n)} <b>${k}</b>`).join(" · ")}</span>
    <span><b>${total}</b> matches in total (${total*2} to ${total*3} games) · about <b>${Number.isInteger(per)?per:`${Math.floor(per)}–${Math.ceil(per)}`}</b> per table with ${t.tables} table${t.tables===1?"":"s"}${t.played!=null?` · <b>${t.played}</b> played, ${total-t.played} to go`:""}</span></div>`;
}
// Every player in a tournament, in draw order
// Who is in the tournament now (a replacement instead of the player they replaced)
const drawNames=t=>Toads.lineup(t).map(x=>x.name);
// A name as the board shows it in match m: "B (A replacement)" when B plays in A's place
const LB=(m,n)=>esc(Toads.label(m,n));
function tourDone(msg,ok){NET.toursMsg=msg;NET.tourAct=ok?null:NET.tourAct;loadTours();render()}
const failMsg=(r,what)=>r.offline?"No signal. Try again in a moment.":r.expired?"Your organiser login has run out. Log in again in the Menu.":`Can't ${what}: ${(r.data&&r.data.error)||r.error||r.status}.`;
async function tourAction(id,kind,el){
  const t=(NET.tours||[]).find(x=>x.id===id);if(!t)return;
  if(kind==="restart"||kind==="delete"){
    const withGames=!!(el.closest(".confirm").querySelector("[data-games]")||{}).checked;
    const r=kind==="restart"?await ToadsApi.tour("POST",`/${id}/restart`,{keepGames:!withGames},"required")
      :await ToadsApi.tour("DELETE",`/${id}`+(withGames?"?games=delete":""),undefined,"required");
    const n=r.data&&r.data.gamesDeleted, games=n?` ${n} saved game${n===1?"":"s"} taken out of the stats.`:"";
    if(r.status===200){
      if(S.live&&S.live.id===id){if(kind==="delete"){dropLive();NET.toursFromLive=false;S.menuFrom="setup"}else liveFetch(true)}
      tourDone(kind==="restart"?`${t.name} starts again from the draw.${games}`:`Deleted ${t.name}.${games}`,true);
    }else tourDone(failMsg(r,kind==="restart"?"restart it":"delete it"),false);
  }
  if(kind==="end"){
    const r=await ToadsApi.tour("POST",`/${id}/end`,{},"required");
    if(r.status===200&&S.live&&S.live.id===id)liveFetch(true);
    tourDone(r.status===200?`${t.name} has ended. Everyone can still see the results.`:failMsg(r,"end it"),r.status===200);
  }
}
async function startEdit(id,tab){
  const same=NET.tourAct&&NET.tourAct.id===id;
  if(!same){NET.chg=null;NET.fixSel=null;NET.addName="";NET.editMsg=null}
  tab=tab||(same&&NET.tourAct.tab)||"details";
  const keep=same&&NET.tourAct.data;
  NET.tourAct={id,kind:"edit",data:keep||null,tab};render();
  const r=await ToadsApi.tour("GET","/"+id);
  if(!NET.tourAct||NET.tourAct.id!==id)return;
  if(r.status===200&&r.data&&r.data.tournament)NET.tourAct.data=r.data.tournament;
  else{NET.tourAct=null;NET.toursMsg=failMsg(r,"open it")}
  render();
}
async function saveEdit(form){
  const id=form.dataset.edit, d=NET.tourAct&&NET.tourAct.data;if(!d)return;
  const f=k=>form.elements[k].value.replace(/\s+/g," ").trim(), body={};
  if(f("name")!==d.name)body.name=f("name");
  if(f("venue")!==(d.venue||""))body.venue=f("venue")||null;
  if(!Object.keys(body).length){NET.editMsg={text:"Nothing to save: the name and venue haven't changed.",ok:true};render();return}
  const r=await ToadsApi.tour("PATCH","/"+id,body,"required");
  editDone(id,r,`saved ${body.name||d.name}${body.venue!==undefined?`, at ${body.venue||"no venue"}`:""}.`.replace(/^s/,"S"),"save it");
}

/* ---------- big screen for a practice game (#sv-<code>) ----------
   The scoring phone posts its game (S.screen = {code, key}) after each change; a TV, laptop or tablet opens the
   link and polls it. The same screen follows the next games on that phone until "Stop the big screen". */
let SV=null, svTimer=null, screenSent=null, screenBusy=false, screenRetry=null;
const svUrl=code=>location.origin+location.pathname+"#sv-"+code;
const randCode=n=>{const A="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";return Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>A[x%A.length]).join("")};
function screenSnapshot(){
  if(isTour())return null;
  const pm=PM(), match=pm?{match:{to:pm.to,won:{[pm.a]:pm.wa,[pm.b]:pm.wb}}}:{};
  // Choosing the throwing order: the big screen shows the sides and the order so far
  if(S.stage==="order"&&S.ord){
    const o=S.ord, members=S.mode==="duo"?Object.fromEntries(S.teams.filter(t=>o.pending.includes(t.name.trim())).map(t=>[t.name.trim(),[t.a,t.b]])):null;
    return {gp:o.pending,rem:o.pending.map(()=>TARGET),cur:0,round:1,hist:[],done:false,winner:null,picking:o.order.slice(),
      ...(members&&Object.keys(members).length===o.pending.length?{members}:{}),...(o.to?{}:match),wins:Object.fromEntries(o.pending.map(n=>[n,matchWins(n)]).filter(([,w])=>w>0))};
  }
  const g=S.g;if(!g||!["game","win"].includes(S.stage))return null;
  const win=g.done&&S.last&&g.gp.includes(S.last.name)?S.last.name:null;
  return {gp:g.gp,rem:g.rem,cur:g.cur,round:g.round,done:!!g.done,winner:win,...(g.members?{members:g.members}:{}),...match,
    hist:g.hist.slice(-600).map(({p,s,before,round,bust,who,c})=>({p,s,before,round,bust,who,c})),
    wins:Object.fromEntries(g.gp.map(n=>[n,matchWins(n)]).filter(([,w])=>w>0))};
}
async function screenPush(){
  if(!S.screen||!NET.on||screenBusy)return;
  const snap=screenSnapshot();if(!snap)return;
  const body=JSON.stringify(snap);if(body===screenSent)return;
  const scr=S.screen;screenBusy=true;clearTimeout(screenRetry);
  const r=await ToadsApi.screen("POST",scr.code,{key:scr.key,game:snap});
  screenBusy=false;
  if(S.screen!==scr)return;
  const note=t=>{$("screenNote").textContent=t};
  if(r.status===200){screenSent=body;note("");if(JSON.stringify(screenSnapshot())!==body)screenPush();return}
  // Someone else has this code (very unlikely): take a new one
  if(r.status===403){S.screen={code:randCode(6),key:randCode(24)};screenSent=null;save();render();return}
  note(r.offline?"No signal: the big screen catches up when it's back.":"Can't update the big screen right now. Trying again…");
  screenRetry=setTimeout(screenPush,5000);
}
async function openSV(code){
  SV={code};render();keepAwake();
  await svFetch();
  if(!svTimer)svTimer=setInterval(()=>{if(SV&&document.visibilityState==="visible")svFetch()},2500);
}
function closeSV(){SV=null;clearInterval(svTimer);svTimer=null;try{wake&&wake.release()}catch(e){}wake=null;render()}
async function svFetch(){
  const V=SV;if(!V)return;
  const r=await ToadsApi.screen("GET",V.code,undefined,V.game?V.ver:undefined);
  if(SV!==V)return;
  const was=V.offline;V.offline=!!r.offline;
  if(r.status===200&&r.data&&r.data.screen){Object.assign(V,{game:r.data.screen.game,ver:r.data.screen.ver,error:null});render();return}
  if(r.status===200&&r.data&&r.data.same){if(was)render();return}
  if(r.status===404){V.game=null;V.error="Waiting for the game. The scores appear here as soon as it starts on the phone."}
  else if(!V.game)V.error=r.offline?"No signal. Trying again…":"Can't reach the scores right now. Trying again…";
  render();
}
function renderSV(){
  const V=SV, g=V.game;
  $("svMsg").hidden=!!g;$("svMsg").textContent=V.error||"Opening the game…";
  $("svMain").hidden=!g;
  // A match: "Best of 3 · Al 1–0 Bo"
  const mt=g&&g.match&&g.gp.length===2?`Best of ${g.match.to*2-1} · ${g.gp.map(n=>`${n} ${g.match.won[n]||0}`).join(" – ")}`:null;
  $("svInfo").textContent=g?[g.members?"Duo game":"Practice game",mt,`code ${V.code}`,g.done?"Finished":`Round ${g.round}`,V.offline?"no signal, last scores shown":null].filter(Boolean).join(" · "):"";
  if(!g)return;
  if(g.picking){
    $("svInfo").textContent=[g.members?"Duo game":"Practice game",mt,`code ${V.code}`,"Next game",V.offline?"no signal":null].filter(Boolean).join(" · ");
    const left=g.gp.filter(n=>!g.picking.includes(n));
    $("svTurn").innerHTML=`<b>Throwing order</b><span>${left.length?"Each throws one toad: closest to the hole throws first":"Ready to start"}</span>`;
    $("svBoard").innerHTML=`<ol class="svorder">${g.gp.map((_,i)=>{const n=g.picking[i];
      return `<li class="${n?"":"wait"}"><span class="num">${i+1}</span><span class="nm">${n?esc(n):"?"}</span>${n&&g.members?`<span class="mem">${g.members[n].map(esc).join(" · ")}</span>`:""}${n&&g.wins[n]?`<span class="wins">${g.wins[n]} won</span>`:""}</li>`}).join("")}</ol>`+
      (left.length?`<p class="svleft">Still to throw: ${left.map(esc).join(", ")}</p>`:"");
    fitSV();return;
  }
  if(g.done&&g.winner)$("svTurn").innerHTML=`<div class="svwin">${TOAD}<b>${esc(g.winner)} wins!</b>${TOAD}</div>`;
  else{
    const r=g.rem[g.cur], c=coinsFor(g.hist.length,r), last=g.hist[g.hist.length-1];
    $("svTurn").innerHTML=`<b>${esc(throwerOf(g,g.cur))}</b> to throw${g.members?` for ${esc(g.gp[g.cur])}`:""} · needs ${r}`+
      `<span>${last?(last.bust?`${esc(last.who)} went bust and stays on ${last.before}`:`${esc(last.who)} scored ${last.s}`)+" · ":""}${c} toad${c>1?"s":""} this turn</span>`;
  }
  $("svBoard").innerHTML=columns(!!g.done,g.done?g.gp.indexOf(g.winner):-1,g,n=>g.wins[n]||0);
  fitSV();
}
// The scores fill the board as large as they fit, without scrolling
function fitSV(){
  const box=$("svBoard"), sh=box.querySelector(".sheet");if(!sh||!box.clientWidth)return;
  const cs=getComputedStyle(box), w=box.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight), h=box.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom);
  let k=3.2;
  for(;k>.5;k-=.1){sh.style.width=(w/k)+"px";if(sh.offsetHeight*k<=h)break}
  sh.style.transform=`scale(${k})`;
}

/* ---------- TV screen (#tv-<code>): tables and what's next on the left, the bracket on the right ---------- */
let tvTimer=null, tvSpin=null, wake=null;
const TV_ROTATE=5000;
// The open table follows the clock: slot n of TV_ROTATE ms shows playing table n mod count. A redraw (new scores) never
// moves it, and a doubled or late timer can't skip a table. The timer only redraws at each slot change.
const tvSlot=()=>Math.floor(Date.now()/TV_ROTATE);
function tvRotate(){
  const T=TV;if(!T||!T.tour||document.visibilityState!=="visible")return;
  if(T.slot!==tvSlot())render();
}
async function openTV(id){
  TV={id,tour:null};render();
  await tvFetch(true);
  if(!tvTimer)tvTimer=setInterval(()=>{if(TV&&document.visibilityState==="visible")tvFetch(false)},LIVE_POLL);
  if(!tvSpin)tvSpin=setInterval(tvRotate,500);
  keepAwake();
}
function closeTV(){TV=null;clearInterval(tvTimer);tvTimer=null;clearInterval(tvSpin);tvSpin=null;try{wake&&wake.release()}catch(e){}wake=null;render()}
// Ask the screen not to go to sleep (where the browser allows it)
async function keepAwake(){try{if((TV||SV)&&navigator.wakeLock&&document.visibilityState==="visible")wake=await navigator.wakeLock.request("screen")}catch(e){}}
// The scoring phone stays on during a game (screens otherwise dim and lock between turns)
async function gameAwake(){
  const want=!TV&&!SV&&["game","order"].includes(S.stage)&&document.visibilityState==="visible";
  try{
    if(want&&!wake&&navigator.wakeLock){wake=await navigator.wakeLock.request("screen");wake.addEventListener("release",()=>{wake=null})}
    else if(!want&&!TV&&!SV&&wake){const w=wake;wake=null;await w.release()}
  }catch(e){}
}
async function tvFetch(full){
  const T=TV;if(!T||T.preview)return;
  const r=await ToadsApi.tour("GET",`/${T.id}`+(full||!T.tour?"":`?since=${T.ver}`));
  if(TV!==T)return;
  T.offline=!!r.offline;
  if(r.status===404){T.tour=null;T.error="This tournament doesn't exist (or was deleted)."}
  else if(r.status===200&&r.data&&r.data.tournament){Object.assign(T,r.data.tournament,{error:null,seen:Date.now()})}
  else if(r.status===200&&r.data&&r.data.same)T.seen=Date.now();
  else if(!T.tour)T.error=r.offline?"No signal. Trying again…":"Can't open the tournament right now. Trying again…";
  render();
  tvHearCalls();
  if(T.tour&&!T.statsBusy&&Date.now()-(T.statsAt||0)>TV_STATS_EVERY)tvFetchStats();
}
// The bottom banner: best points per toad and most 8s so far, from the tournament's finished games
const TV_STATS_EVERY=20000;
async function tvFetchStats(){
  const T=TV;T.statsBusy=true;
  const r=await ToadsApi.tour("GET",`/${T.id}/stats`);
  T.statsBusy=false;T.statsAt=Date.now();
  if(TV!==T)return;
  if(r.status===200&&r.data&&r.data.stats){T.stats=r.data.stats;render()}
}
function tvStatsHTML(st){
  if(!st||!st.games)return"";
  const list=(a,v)=>a.map((r,i)=>`<li><i>${i+1}</i>${esc(r.name)} <b>${v(r)}</b></li>`).join("");
  return `<div><h3>Points per toad</h3><ol>${list(st.perToad,r=>r.avg.toFixed(2))}</ol></div>
    <div><h3>8 in one throw</h3>${st.eights.length?`<ol>${list(st.eights,r=>`×${r.n}`)}</ol>`:`<span class="tvnone8">Nobody yet</span>`}</div>`;
}
// Calls made on another TV showing the same tournament play here too, one after the other.
// Calls made before this screen opened are not played; nor is this screen's own call (it already played it).
const TV_FROM=Math.random().toString(36).slice(2,10);
function tvHearCalls(){
  const T=TV;if(!T||!T.tour||!Array.isArray(T.calls))return;
  const top=T.calls.reduce((n,c)=>Math.max(n,c.n||0),0);
  if(T.heard==null){T.heard=top;return}
  const fresh=T.calls.filter(c=>c.n>T.heard&&c.from!==TV_FROM&&Date.now()-Date.parse(c.at)<5*60e3);
  T.heard=Math.max(T.heard,top);
  T.callQueue=(T.callQueue||[]).concat(fresh.map(c=>c.table));
  tvNextCall();
}
function tvNextCall(){
  const T=TV;if(!T||T.calling!=null||!(T.callQueue||[]).length)return;
  tvCallTable(T.callQueue.shift(),true);
}
function renderTV(){
  const T=TV, t=T.tour;
  $("tvMsg").hidden=!(T.error||!t);
  $("tvMsg").textContent=T.error||"Opening the tournament…";
  $("tvMain").hidden=!t;
  $("tvTitle").textContent=t?T.name:"Toads 31";
  $("tvSound").hidden=!t||!!T.preview||!!T.soundOn||tvSoundAllowed();
  const banner=t&&!T.preview?tvStatsHTML(T.stats):"";
  $("tvStats").hidden=!banner;$("tvStats").innerHTML=banner;
  $("tvExit").textContent=T.preview?"Back to setup":"Exit";$("tvExit").classList.toggle("prev",!!T.preview);
  $("tvInfo").textContent=t&&T.preview?[T.venue,"Preview: how the TV looks when the tournament starts"].filter(Boolean).join(" · "):t?[T.venue,T.status==="ended"?"Ended":t.champion?"Finished":"Live",T.offline?"no signal, last scores shown":null].filter(Boolean).join(" · "):"";
  if(!t)return;
  Toads.settle(t);
  const list=all(), on=list.filter(({m})=>m.table!=null&&!m.winner).sort((x,y)=>x.m.table-y.m.table);
  tvCallOut(on);
  // Tables with a game going take turns to open up and show their round-by-round board (TV_ROTATE each)
  const playing=on.filter(({m})=>m.game&&!m.game.done).map(({m})=>m.table);
  T.slot=tvSlot();
  const openNow=playing.length?playing[T.slot%playing.length]:null, moved=openNow!==T.openTable;
  T.openTable=openNow;
  $("tvNow").innerHTML=on.map(({m,ri})=>{
    const g=m.game&&!m.game.done?m.game:null, k=m.table, claimed=T.claims&&T.claims[k];
    const side=(name,w)=>{const i=g?g.gp.indexOf(name):-1;return `<div class="tvp${g&&g.cur===i?" up":""}"><span>${LB(m,name)}</span><i>${w}</i><b>${g?ringIf(g.rem[i]):""}</b></div>`};
    const open=g&&k===T.openTable;
    return `<div class="tvtable${g?" playing":""}${open?" open":""}"><div class="tvtn"><span>${TN(k)}</span><span>${roundName(ri,m)} · game ${gameNo(m)}</span></div>
      ${side(m.a,m.wa)}${side(m.b,m.wb)}
      <div class="tvst"><span>${g?`${esc(throwerOf(g,g.cur))} to throw · round ${g.round}`:claimed?"Ready to start":"Ready: scan the QR code on the table to score it"}</span>${g?"":`<button type="button" class="tvcallbtn${T.calling===k?" on":""}" data-call="${k}" title="Call the players to this table" aria-label="Call ${esc(m.a)} and ${esc(m.b)} to ${TN(k)}"${T.calling!=null?" disabled":""}>${MEGAPHONE}</button>`}</div>${open?`<div class="tvdetail${moved?" fresh":""}">${columns(false,-1,g,()=>0,g.round-3)}</div>`:""}</div>`;
  }).join("")||`<p class="tvnone">${t.champion?"All games played.":"No games on the tables right now."}</p>`;
  // Coming up: matches still to be played that have no table yet, in the order they'll get one
  const waiting=Toads.playOrder(t).filter(({m})=>!m.winner&&!m.bye&&m.table==null&&m.a&&m.b), next=waiting.slice(0,6);
  $("tvNextHead").hidden=!next.length;
  $("tvNext").innerHTML=next.map(({m,ri})=>`<li><span>${LB(m,m.a)} v ${LB(m,m.b)}</span><i>${roundName(ri,m)}</i></li>`).join("")+(waiting.length>6?`<li><i>and ${waiting.length-6} more</i></li>`:"");
  $("tvChamp").innerHTML=t.champion?`<div class="tvchamp">${TOAD}<div><span>Champion</span><b>${esc(t.champion)}</b></div></div>`:"";
  // While qualifying is on, its table fills the board; the knockout appears once it is complete,
  // and a small button switches back to the final qualifying table (T.showQuali)
  // Groups: before they finish, the button shows the knockout with the places the groups will fill (T.showKo)
  const done=!!t.quali&&qualiDone(), grp=!!(t.quali&&t.quali.groups), ko=grp&&!done&&T.showKo, quali=t.quali&&!ko&&(!done||T.showQuali);
  $("tvSwitch").hidden=!done&&!grp;
  if(ko){
    $("tvSwitch").textContent="Show the groups";$("tvQuali").innerHTML="";
    $("tvBracket").innerHTML=`<p class="tvlater">${koPlacesNote(t.quali)}</p>`+withPlaces(t,bracketHTML);
    fitTV();return;
  }
  $("tvSwitch").textContent=quali?"Show the knockout":t.quali&&t.quali.groups?"Show the groups":"Show qualifying";
  $("tvQuali").innerHTML=quali?qualiHTML(true):"";
  $("tvBracket").innerHTML=quali?`<p class="tvlater">${t.quali.groups?`${done?"The groups are complete:":"Then"} ${Toads.goThrough(t.quali)} play a knockout of ${t.quali.K}${Toads.byeCount(t.quali)?` (the top ${Toads.byeCount(t.quali)} get a bye)`:""}:`:t.quali.all?`${done?"Qualifying is complete:":"Then"} all ${Toads.goThrough(t.quali)} play a knockout of ${t.quali.K}${Toads.byeCount(t.quali)?` (the top ${Toads.byeCount(t.quali)} get a bye)`:""}:`:done?`Qualifying is complete: the top ${t.quali.K} play the knockout,`:`Then the top ${t.quali.K} play a knockout:`} ${t.rounds.map((_,ri)=>roundName(ri).toLowerCase()).join(", ")}.</p>`:bracketHTML();
  fitTV();
}
// When a table gets a new match, call it out for 12 seconds ("Al v Bo → Garden"). Not on the first look.
function tvCallOut(on){
  const T=TV, now=Object.fromEntries(on.map(({m,ri})=>[m.table,`${ri}:${m.a}:${m.b}`]));
  const fresh=T.tables?on.filter(({m})=>!m.game&&T.tables[m.table]!==now[m.table]):[];
  T.tables=now;
  if(!fresh.length)return;
  $("tvCall").innerHTML=fresh.map(({m,ri})=>`<p><b>${LB(m,m.a)} v ${LB(m,m.b)}</b> → ${TN(m.table)}<span>${roundName(ri,m)}</span></p>`).join("");
  $("tvCall").hidden=false;
  clearTimeout(T.callTimer);T.callTimer=setTimeout(()=>{$("tvCall").hidden=true},12000);
}
/* The call button (megaphone) on a table whose match hasn't started: like an airport call, a jingle of three croaks rising
   low, medium, high, then the call said twice
   ("Al and Bo are called to Garden for their match. I repeat, Al and Bo are called to Garden."). The browser speaks it (no sound file),
   in a British voice where the device has one. The call is also shown on the screen while it plays.
   iPhones only allow sound and speech that start from a tap, so both are started here, inside the tap.
   The call is also sent to the server, and every other TV showing the tournament plays it (remote=true there):
   those screens need one tap first ("Turn on sound"), as browsers don't let a page make sound before a tap. */
function tvCallTable(k,remote){
  const T=TV, t=T&&T.tour;if(!t||T.calling!=null)return;
  const hit=all().find(({m})=>m.table===k&&!m.winner&&!(m.game&&!m.game.done));if(!hit){if(remote)tvNextCall();return}
  if(!remote){T.soundOn=true;if(!T.preview)ToadsApi.tour("POST",`/${T.id}/tables/${k}/call`,{from:TV_FROM})}
  const {m,ri}=hit, line=`${m.a} and ${m.b} are called to ${tname(k)}`;
  T.calling=k;render();
  $("tvCall").innerHTML=`<p><b>${LB(m,m.a)} and ${LB(m,m.b)}</b> → ${TN(k)}<span>${roundName(ri,m)} · please come to your table</span></p>`;
  $("tvCall").hidden=false;clearTimeout(T.callTimer);
  let over=false;
  const finish=()=>{if(over)return;over=true;setTimeout(()=>{if(TV===T){T.calling=null;$("tvCall").hidden=true;render();tvNextCall()}},800)};
  if(!remote)freshAudio();
  croakJingle();
  const sp=window.speechSynthesis;
  if(!sp||!window.SpeechSynthesisUtterance){setTimeout(finish,5000);return}
  if(!remote)tvUnlockSpeech();
  setTimeout(()=>{
    try{
      const vs=sp.getVoices(), v=vs.find(v=>/en[-_]GB/i.test(v.lang)&&/female|google uk english female|serena|kate|libby|sonia|hazel|susan|martha|stephanie/i.test(v.name))||vs.find(v=>/en[-_]GB/i.test(v.lang))||vs.find(v=>/^en/i.test(v.lang));
      const say=(text,last)=>{const u=new SpeechSynthesisUtterance(text);if(v){u.voice=v;u.lang=v.lang}else u.lang="en-GB";u.rate=1.02;u.pitch=1;if(last){u.onend=finish;u.onerror=finish}sp.speak(u)};
      say(line+" for their match.",false);say("I repeat. "+line+".",true);
      // Some browsers never fire onend: carry on after a generous estimate
      setTimeout(finish,(line.length*2+12)*85+3000);
    }catch(e){finish()}
  },1800);
}
// A silent word, said inside a tap, lets the page speak later on iPhone
function tvUnlockSpeech(){try{const sp=window.speechSynthesis;sp.cancel();const u=new SpeechSynthesisUtterance(" ");u.volume=0;sp.speak(u)}catch(e){}}
// "Turn on sound": one tap so this screen may play the calls made on another TV
function tvSoundOn(){
  const T=TV;if(!T)return;T.soundOn=true;
  freshAudio();
  try{const ctx=audioCtx();if(ctx){const b=ctx.createBuffer(1,1,ctx.sampleRate),src=ctx.createBufferSource();src.buffer=b;src.connect(ctx.destination);src.start()}}catch(e){}
  if(window.speechSynthesis&&window.SpeechSynthesisUtterance)tvUnlockSpeech();
  render();
}
// Where the browser says sound may play without a tap (some TV and desktop browsers), the button isn't needed
function tvSoundAllowed(){try{return navigator.getAutoplayPolicy&&navigator.getAutoplayPolicy("audiocontext")==="allowed"}catch(e){return false}}
// The call jingle: three croaks that are also notes of a chime, rising C4, G4, E5 (low, middle, high), the last one held
function croakJingle(){[[262,.34],[392,.34],[659,.7]].forEach(([f,d],i)=>croakNote(i*.4,f,d))}
const MEGAPHONE='<svg viewBox="0 0 24 24" width="1.3em" height="1.3em" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10v4a1 1 0 0 0 1 1h3l6 4V5L7 9H4a1 1 0 0 0-1 1z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19.5 5.5a9 9 0 0 1 0 13"/></svg>';
// Everything stays on one screen: shrink the text of a side until it fits (no scrolling on a TV)
function fitTV(){
  for(const el of document.querySelectorAll(".tvgames,.tvboard,.tvstats:not([hidden])")){
    let px=parseFloat(getComputedStyle($("tvView")).fontSize);
    el.style.fontSize=px+"px";
    while(px>7&&(el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1)){px*=.94;el.style.fontSize=px+"px"}
  }
}

function renderStats(){
  const org=S.manage&&ToadsApi.organiser(), key=S.statsId+"|"+(S.statsVenue||""), d=NET.statsKey===key?NET.stats:null, known=NET.players.find(p=>p.id===S.statsId);
  if(NET.statsKey!==key)loadStats(key);
  $("statsTitle").textContent=org?"Manage player":"Player stats";
  $("statsName").textContent=d&&d.player?d.player.name:known?known.name:"";
  const bad=d&&(d.offline||d.error);
  $("statsMsg").textContent=!d?"Loading…":d.offline?"Can't reach the stats right now. Try again when there's signal.":d.error?(d.status===404?"This player is no longer on the list.":d.error):NET.statsNote||"";
  $("statsMsg").className="msg"+(bad?" bad":NET.statsNote&&d?" good":"");
  const ok=d&&d.totals;
  const pubs=ok?d.venues.filter(v=>v.venueId):[];
  $("statsVenue").innerHTML=`<option value="">All pubs</option>`+pubs.map(v=>`<option value="${esc(v.venueId)}"${v.venueId===S.statsVenue?" selected":""}>${esc(v.name)} (${v.played})</option>`).join("");
  $("statsVenue").hidden=$("statsVenue").previousElementSibling.hidden=!ok||!pubs.length;
  if(!ok){$("statsBody").innerHTML="";}
  else if(!d.totals.played)$("statsBody").innerHTML=`<p class="empty">No saved games ${S.statsVenue?"at this pub ":""}yet.</p>`;
  else{
    const t=d.totals, rate=Math.round(100*t.won/t.played), b=d.best;
    const where=g=>g.venue?` at ${esc(g.venue)}`:"";
    $("statsBody").innerHTML=`<div class="tiles">
      <div class="tile"><b>${t.played}</b><span>games played</span></div><div class="tile"><b>${t.won}</b><span>games won</span></div>
      <div class="tile"><b>${rate}%</b><span>win rate</span></div><div class="tile"><b>${fmtAvg(t.avg)}</b><span>average per toad</span></div></div>
      ${b?`<p><b>Best game:</b> ${fmtAvg(b.avg)} per toad, ${b.won?"won":"lost"}${where(b)} on ${fmtDate(b.finished)}${b.sides>1?` (${b.sides} ${b.mode==="duo"?"teams":"players"})`:" (solo)"}.</p>`:""}
      <h2>By month</h2><table class="st"><tr><th>Month</th><th class="n">Played</th><th class="n">Won</th><th class="n">Avg</th></tr>
      ${d.months.slice().reverse().map(m=>`<tr><td>${fmtMonth(m.month)}</td><td class="n">${m.played}</td><td class="n">${m.won}</td><td class="n">${fmtAvg(m.avg)}</td></tr>`).join("")}</table>
      ${(d.tournaments||[]).length?`<h2>Tournaments</h2><table class="st"><tr><th>Tournament</th><th class="n">Games</th><th class="n">Won</th></tr>
      ${d.tournaments.map(t=>`<tr><td>${esc(t.name)} <span class="hint">${fmtDate(t.last)}</span></td><td class="n">${t.played}</td><td class="n">${t.won}</td></tr>`).join("")}</table>`:""}
      ${d.headToHead.length?`<h2>Head to head</h2><table class="st"><tr><th>Against</th><th class="n">Played</th><th class="n">Won</th><th class="n">Lost</th></tr>
      ${d.headToHead.map(o=>`<tr><td>${esc(o.name)}${o.playerId?"":' <span class="tag">guest</span>'}</td><td class="n">${o.played}</td><td class="n">${o.won}</td><td class="n">${o.lost}</td></tr>`).join("")}</table>`:""}
      <h2>${NET.allGames?"All games":"Latest games"}</h2><table class="st"><tr><th>Date</th><th>Pub</th><th>Result</th><th class="n">Avg</th>${org?"<th></th>":""}</tr>
      ${d.recent.slice(0,NET.allGames?undefined:10).map(g=>`<tr><td>${fmtDate(g.finished)}</td><td>${esc(g.venue||"–")}${g.tournament?` <span class="hint">· ${esc(g.tournament)}</span>`:""}</td><td class="${g.won?"res-w":"res-l"}">${g.won?"Won":g.winner?esc(g.winner)+" won":"Lost"}${g.sides>1?"":" (solo)"}</td><td class="n">${fmtAvg(g.avg)}</td>${org?`<td class="n"><button type="button" class="x orgonly" data-delgame="${esc(g.gameId)}">${NET.armed==="game:"+g.gameId?"Tap again":"Delete"}</button></td>`:""}</tr>`).join("")}</table>
      ${(d.count||d.recent.length)>10?`<button type="button" class="ghost" id="allGamesBtn">${NET.allGames?"Show the latest 10":`Show all ${d.count||d.recent.length} games`}</button>`:""}
      ${org?`<p class="hint">Deleting a game takes it out of the stats of everyone who played in it.</p>`:""}`;
  }
  const p=d&&d.player;
  $("statsOrg").hidden=!(org&&p);
  if(org&&p){
    if(document.activeElement!==$("renameInput")&&NET.renameFor!==p.id){$("renameInput").value=p.name;NET.renameFor=p.id}
    $("mergeInto").innerHTML=`<option value="">Merge into…</option>`+NET.players.filter(x=>x.id!==p.id).sort(byName).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("");
  }
}
async function loadStats(key){
  NET.statsKey=key;NET.stats=null;
  const r=await ToadsApi.stats(S.statsId,S.statsVenue||null);
  if(NET.statsKey!==key)return;
  NET.stats=r;
  if(S.stage==="stats")render();
}
const reloadStats=()=>{NET.statsKey=null;render()};
function showPlayer(id){NET.statsNote=null;NET.allGames=false;NET.armed=null;S.statsId=id;S.statsVenue="";NET.statsKey=null;NET.renameFor=null;$("statsConfirm").hidden=true;S.stage="stats";render();window.scrollTo(0,0)}
// Ask before a merge or delete; the answer runs fn
function confirmStats(text,fn){$("statsConfirmText").textContent=text;$("statsConfirm").hidden=false;NET.onConfirm=fn}
function tidyResult(r,okMsg,el){
  const msg=$(el);
  if(r.item||r.moved!=null){msg.textContent=okMsg;msg.className="msg good";return true}
  msg.textContent=r.offline?"No signal. Try again in a moment.":r.expired?"Your organiser login has run out. Log in again in the Menu.":`That didn't work: ${r.error}.`;
  msg.className="msg bad";return false;
}
// A renamed or merged player: use the new name in the game being set up
function renamePlayer(from,to){
  if(from===to||!S.players.includes(from)||S.players.includes(to))return;
  S.players=S.players.map(x=>x===from?to:x);
  S.teams.forEach(t=>{if(t.a===from)t.a=to;if(t.b===from)t.b=to});
  renamePm(from,to);
}

// The venue is picked from the organiser's list, and can be left blank. A name that isn't on the
// list (kept from before) stays selectable so it isn't lost quietly.
function venueOptions(cur){
  const list=NET.venues.slice().sort(byName), keep=cur&&!findIn(list,cur);
  return `<option value="">No venue</option>`+(keep?`<option selected>${esc(cur)}</option>`:"")
    +list.map(v=>`<option value="${esc(v.name)}"${cur&&nameKey(v.name)===nameKey(cur)?" selected":""}>${esc(v.name)}${v.area?` (${esc(v.area)})`:""}</option>`).join("");
}
/* ---------- Manage tournaments → Edit: four tabs ----------
   Details (name and venue, with its own Save, the match plan and the Danger zone), Tables, Players and Results.
   Outside Details every button acts straight away and a "Done: …" line shows what happened (NET.editMsg). */
// Redraw and put the cursor back in the same box (used when the hint under it changes while typing)
function keepFocus(el){const sel="[data-addp]", pos=el.selectionStart;render();const n=document.querySelector("#toursList "+sel);if(n){n.focus();try{n.setSelectionRange(pos,pos)}catch(e){}}}
// Players tab icons: save (Register), switch (Replace), bin (Remove)
const ICO=d=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON_SAVE=ICO('<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3"/><rect x="7" y="13" width="10" height="6" rx="1"/>');
const ICON_SWITCH=ICO('<path d="M4 8h13"/><path d="M14 4l4 4-4 4"/><path d="M20 16H7"/><path d="M10 12l-4 4 4 4"/>');
const ICON_BIN=ICO('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>');
const EDIT_TABS=[["details","Details"],["tables","Tables"],["players","Players"],["results","Results"]];
function editPanel(t,d){
  const tab=NET.tourAct.tab||"details", m=NET.editMsg;
  const body=tab==="tables"?tablesTab(d.tour):tab==="players"?playersTab(d.tour):tab==="results"?resultsTab(d.tour):detailsTab(t,d);
  return `<div class="touredit" data-edit-wrap>
    <div class="etabs" role="tablist">${EDIT_TABS.map(([k,n])=>`<button type="button" role="tab" data-etab="${k}" aria-selected="${k===tab}"${k===tab?' class="on"':""}>${n}</button>`).join("")}</div>
    ${m?`<p class="msg ${m.ok?"good":"bad"} emsg">${esc(m.text)}</p>`:""}
    ${body}
    <div class="actions"><button type="button" data-cancel>Close</button></div></div>`;
}
function detailsTab(t,d){
  return `<form class="epane" data-edit="${esc(t.id)}">
    <label>Name<input type="text" name="name" value="${esc(d.name)}" maxlength="40" autocomplete="off"></label>
    <label>Venue<select name="venue">${venueOptions(d.venue)}</select></label>
    <div class="actions"><button class="primary" type="submit">Save name and venue</button></div>
    <div class="tedit"><span>Match plan</span>${matchPlan(t)}</div>
    <div class="danger-zone"><span>Danger zone</span>
      <div class="row"><button type="button" data-act="restart">Restart</button>${t.status==="live"?`<button type="button" data-act="end">End</button>`:""}<button type="button" data-act="delete">Delete</button></div>
      <span class="hint">Restart goes back to the draw. End stops scoring and keeps the results. Delete removes it for everyone.</span></div>
  </form>`;
}
// Tables: the pub tables it uses, each table's name (saved when you leave the box), Remove / Put back, Add a table
function tablesTab(tour){
  const off=tour.off||[], active=tour.tables-off.length, maxT=Math.max(1,Math.min(MAX_TABLES,Math.floor(tour.n/2)));
  return `<div class="epane">
    <label>Pub tables it uses<select data-first>${firstOptions(tour.first||1,tour.tables)}</select></label>
    <ul class="tlist">${Array.from({length:tour.tables},(_,k)=>{
      const out=off.includes(k), m=Toads.allMatches(tour).find(({m})=>m.table===k&&!m.winner), busy=m&&m.m.game;
      const act=out?`<button type="button" class="x" data-tbl="restore" data-k="${k}">Put back</button>`
        :busy?`<span class="hint">Match under way</span>`
        :active>1?`<button type="button" class="x" data-tbl="remove" data-k="${k}">Remove</button>`:"";
      return `<li${out?` class="out"`:""}><input type="text" data-tname="${k}" value="${esc((tour.names||{})[k]||"")}" placeholder="Table ${Toads.pubTable(tour,k)}" maxlength="20" aria-label="Name of table ${Toads.pubTable(tour,k)}"${out?" disabled":""}>${act}</li>`;
    }).join("")}</ul>
    ${tour.tables<maxT?`<button type="button" class="link" data-tbl="add">+ Add a table</button>`:""}
    <span class="hint">Type a name to rename a table (blank = Table n). A table can only be removed before its match starts.</span></div>`;
}
// Players: + Add a player, then everyone with Replace and Remove; the details show once you tap one
function playersTab(t){
  const up=Toads.lineup(t), names=Toads.everyone(t), cp=NET.chg||{};
  const back=Toads.outPlayers(t).sort((a,b)=>a.localeCompare(b));
  const reg=(NET.players||[]).map(p=>p.name).filter(n=>!names.some(x=>nameKey(x)===nameKey(n))).sort((a,b)=>a.localeCompare(b));
  const opts=`<datalist id="replOptions">${back.map(n=>`<option value="${esc(n)}">already out</option>`).join("")}${reg.map(n=>`<option value="${esc(n)}"></option>`).join("")}</datalist>`;
  const dry=JSON.parse(JSON.stringify(t)), canAdd=Toads.addPlayer(dry,"\u0001"), quali=t.quali&&!Toads.qualiDone(t);
  const add=canAdd.error?`<li class="padd"><span class="hint">+ Add a player: ${t.quali?"qualifying is over":"no bye is left in the knockout"}, so nobody can join now.</span></li>`
    :`<li class="padd"><span class="row"><input type="text" data-addp list="replOptions" maxlength="24" placeholder="+ Add a player" autocomplete="off" value="${esc(NET.addName||"")}"><button type="button" class="primary" data-addgo>Add</button></span>
      ${NET.addName?`<span class="hint">${quali&&t.quali.groups?"They join the smallest group and play everyone in it.":quali?"They join qualifying: the matches still waiting are reshuffled so they play as many as everyone else.":`They take ${esc(canAdd.bye)}'s bye.`}</span>`:""}</li>`;
  const row=x=>{
    const open=cp.name===x.name&&!x.out?cp.mode:null;
    let panel="";
    if(open==="replace")panel=`<div class="ppanel"><span class="row"><input type="text" data-repl list="replOptions" maxlength="24" placeholder="Name of the new player" autocomplete="off" value="${esc(cp.to||"")}"><button type="button" class="primary" data-replgo>Replace</button><button type="button" data-fixgo2>Fix spelling</button></span>
      <span class="hint">${cp.to?`${esc(cp.to)} will play ${esc(x.name)}'s matches still to come. Results so far stay under ${esc(x.name)}.`:`Replace: someone else plays from now on. Fix spelling: same person, name corrected everywhere.`}</span></div>`;
    if(open==="remove")panel=`<div class="ppanel"><span class="hint">Remove ${esc(x.name)}? Their matches still to come become walkovers. This can't be undone.</span>
      <span class="row"><button type="button" class="danger armed" data-wdgo>Yes, remove ${esc(x.name)}</button><button type="button" data-wdno>Keep ${esc(x.name)}</button></span></div>`;
    const guest=NET.on&&!findIn(NET.players||[],x.name);
    return `<li class="prow${x.out?" out":""}${open?" open":""}"><span class="pn">${esc(x.label)}${x.out?` <span class="wd">withdrew</span>`:""}${guest?` <span class="wd">guest</span>`:""}</span>
      ${guest?`<button type="button" class="ibtn reg" data-preg="${esc(x.name)}" title="Register ${esc(x.name)}" aria-label="Register ${esc(x.name)}">${ICON_SAVE}</button>`:""}
      ${x.out?"":`<span class="pb"><button type="button" class="ibtn${open==="replace"?" on":""}" data-pact="replace" data-name="${esc(x.name)}" title="Replace ${esc(x.name)}" aria-label="Replace ${esc(x.name)}">${ICON_SWITCH}</button><button type="button" class="ibtn bin${open==="remove"?" on":""}" data-pact="remove" data-name="${esc(x.name)}" title="Remove ${esc(x.name)}" aria-label="Remove ${esc(x.name)}">${ICON_BIN}</button></span>`}${panel}</li>`;
  };
  return `<div class="epane">${opts}<ul class="plist">${add}${up.map(row).join("")}</ul></div>`;
}
// Results: matches grouped by round; tap one to set or correct its score (not while a game is on it)
function resultsTab(t){
  const ms=Toads.allMatches(t).filter(({m})=>m.a&&m.b&&!m.bye);
  if(!ms.length)return `<div class="epane"><span class="hint">No matches with two players yet.</span></div>`;
  const res=x=>x.game&&!x.game.done?"playing now":x.wo?`${x.winner} by walkover`:x.winner?`${x.winner} won ${Math.max(x.wa,x.wb)}–${Math.min(x.wa,x.wb)}`:"not played";
  const groups=[];
  for(const e of ms){const g=groups.at(-1);if(g&&g.ri===e.ri)g.list.push(e);else groups.push({ri:e.ri,list:[e]})}
  return `<div class="epane">${groups.map(g=>`<div class="rgroup"><h4>${esc(Toads.roundName(t,g.ri))}</h4><ul class="rlist">${g.list.map(({m,ri,mi})=>{
    const key=`${ri}:${mi}`, busy=m.game&&!m.game.done, open=NET.fixSel===key&&!busy, to=Toads.matchToWin(t,ri,m);
    return `<li${open?' class="open"':""}><button type="button" class="rbtn" data-fixopen="${key}"${busy?" disabled":""}><span>${LB(m,m.a)} v ${LB(m,m.b)}</span><i>${esc(res(m))}</i></button>
      ${open?`<span class="row"><select data-fixw>${[m.a,m.b].map(n=>`<option value="${esc(n)}"${n===m.winner?" selected":""}>${esc(n)}</option>`).join("")}</select>
      <select data-fixs>${Array.from({length:to},(_,lo)=>`<option value="${lo}"${m.winner&&Math.min(m.wa,m.wb)===lo?" selected":""}>won ${to}–${lo}</option>`).join("")}</select>
      <button type="button" class="primary" data-fixgo="${key}">Save result</button></span>`:""}</li>`;
  }).join("")}</ul></div>`).join("")}</div>`;
}
// After an instant change: show the "Done" line, refresh the tournament and the list, stay on the same tab
async function editDone(id,r,ok,what){
  NET.editMsg=r.status===200?{text:"Done: "+ok,ok:true}:{text:failMsg(r,what),ok:false};
  if(r.status===200&&S.live&&S.live.id===id)liveFetch(true);
  loadTours();await startEdit(id);
}
const editPatch=(id,body)=>ToadsApi.tour("PATCH","/"+id,body,"required");
// Register a guest of this tournament, then put the games they already played in it into their stats
async function regAction(id,name){
  const a=await ToadsApi.add("players",{name});
  if(!a.item){NET.editMsg={text:a.offline?`No signal, so ${name} stays a guest. Try again in a moment.`:`Can't register ${name}: ${a.error}.`,ok:false};render();return}
  NET.players=(NET.players||[]).filter(x=>x.id!==a.item.id).concat([a.item]);
  const r=await editPatch(id,{linkPlayer:name}), n=r.data&&r.data.linked;
  editDone(id,r,`${a.item.name} is ${a.created?"registered":"already registered"}.`+(n?` ${n} game${n===1?"":"s"} already played in this tournament now count in their stats.`:" Their games from now on count in their stats."),"add their games to their stats");
}
async function leaveAction(id,name){
  const r=await editPatch(id,{withdraw:name});
  if(r.status===200)NET.chg=null;
  editDone(id,r,`${name} has been removed. Their matches still to come are walkovers.`,"remove them");
}
async function addAction(id,name){
  const r=await editPatch(id,{addPlayer:name}), a=r.status===200&&r.data&&r.data.added;
  if(a){NET.addName="";NET.chg=null}
  editDone(id,r,a?`${a.name} has joined.`+(a.group?` They join ${a.group} and play everyone in it.`:a.bye?` They play ${a.bye} instead of the bye.`:a.free?" They go straight through to the knockout, with no qualifying match.":a.extra&&a.extra.length?` To make up their matches, ${a.extra.join(" and ")} ${a.extra.length===1?"plays":"play"} an extra qualifying match.`:" The qualifying matches still waiting now include them."):"","add them");
}
async function replaceAction(id,from,to,fix){
  const r=await editPatch(id,fix?{fixName:{from,to}}:{rename:{from,to}});
  if(r.status===200)NET.chg=null;
  editDone(id,r,fix?`${from} is now spelt ${to}.`:`${to} now plays in place of ${from}. Results so far stay under ${from}.`,fix?"change the name":"replace them");
}
async function fixAction(id,li,key){
  const [ri,mi]=key.split(":").map(Number), w=li.querySelector("[data-fixw]").value, lo=+li.querySelector("[data-fixs]").value;
  const t=NET.tourAct.data.tour, m=Toads.matchOf(t,ri,mi);if(!m)return;
  const to=Toads.matchToWin(t,ri,m), r=await editPatch(id,{setResult:{ri,mi,winner:w,wa:w===m.a?to:lo,wb:w===m.b?to:lo}});
  if(r.status===200)NET.fixSel=null;
  editDone(id,r,`${Toads.roundName(t,ri)}: ${w} won ${to}–${lo}.`,"save the result");
}
// Remove, put back or add a table, pick the pub tables, or rename a table: all straight away
async function tableAction(id,kind,k,val){
  const d=NET.tourAct&&NET.tourAct.data;if(!d)return;
  const nm=Toads.tableName(d.tour,k);
  const body=kind==="add"?{tables:d.tour.tables+1}:kind==="remove"?{removeTable:k}:kind==="restore"?{restoreTable:k}:kind==="first"?{first:val}:{tableNames:{[k]:val}};
  const r=await editPatch(id,body);
  const ok=kind==="add"?`added Table ${Toads.pubTable(d.tour,d.tour.tables)}.`:kind==="remove"?`took ${nm} out. Its match waits for the next free table.`:kind==="restore"?`${nm} is back.`
    :kind==="first"?`it now uses pub tables ${val} to ${val+d.tour.tables-1}.`:val?`Table ${Toads.pubTable(d.tour,k)} is now called ${val}.`:`Table ${Toads.pubTable(d.tour,k)} is back to its number.`;
  editDone(id,r,ok.charAt(0).toUpperCase()+ok.slice(1),kind==="add"?"add a table":kind==="remove"?"remove it":kind==="restore"?"put it back":"save it");
}

/* ---------- live tournaments (online only) ---------- */
// The organiser creates one; anyone follows it with its link (#t-<code>) and the phone that claims a table
// scores it (one tap, no PIN). Changes are applied here straight away with the same rules as the server
// (Toads.applyOp), queued, and sent in order, so scoring carries on with no signal.
// S.live = {id, name, venue, status, ver, tour, claims, mine:{table:{token,tag}}, queue:[{n, op}], seen}
const LIVE_POLL=4000;
const liveOn=()=>!!(NET.on&&S.live&&S.live.tour);
const myTable=k=>!!(S.live&&S.live.mine[k]);
const scoring=()=>{const m=M();return !S.live||(m&&myTable(m.table))};
const scoringAt=k=>{const m=M();return ["game","win","order"].includes(S.stage)&&!!m&&m.table===k&&myTable(k)};
// #t-<code> follows a tournament; #t-<code>-<n> (the QR code on table n) opens that table's own screen
const liveHash=()=>{const h=/^#t-([A-Z0-9]{6})(?:-\d{1,2})?$/i.exec(location.hash);return h?h[1].toUpperCase():null};
const hashTable=()=>{const h=/^#t-[A-Z0-9]{6}-(\d{1,2})$/i.exec(location.hash);return h?+h[1]-1:null};
const tableUrl=(id,k)=>location.origin+location.pathname+"#t-"+id+"-"+(k+1);
// A pub's permanent table code (#vt-<venue id>-<n>): opens table n of the tournament live at that venue now
// The pub's name in the link: lower case, spaces (and other signs) as "-", e.g. #vt-dover-castle-1
const slug=n=>String(n||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
const venueTableUrl=(v,k)=>location.origin+location.pathname+"#vt-"+slug(v.name)+"-"+(k+1);
async function openVenueTable(vid,k){
  NET.liveMsg="Finding the tournament at this pub…";NET.vtPick=null;render();
  const [vr,tr]=await Promise.all([ToadsApi.list("venues"),ToadsApi.tour("GET","")]);
  const v=(vr.items||NET.venues||[]).find(x=>slug(x.name)===vid||x.id===vid);
  const live=tr.status===200&&tr.data?tr.data.tournaments:null;
  if(!live){NET.liveMsg=tr.offline?"No signal, so the tournament can't be found. Try again in a moment.":"Can't reach the tournaments right now. Try again in a moment.";render();return}
  // Pub table k+1 belongs to the live tournament whose tables cover it (first .. first+span-1), unless taken out
  const n=k+1, first=t=>t.first||1, uses=t=>n>=first(t)&&(t.span==null||n<first(t)+t.span)&&!(t.off||[]).includes(n-first(t));
  const here=v?live.filter(t=>t.venue&&nameKey(t.venue)===nameKey(v.name)&&!t.champion&&uses(t)).sort((a,b)=>String(b.created).localeCompare(String(a.created))):[];
  if(!here.length){const m=v?`Table ${n} at ${v.name}: no upcoming match. Scan the code again once the tournament has started.`:"This table code's pub isn't known any more.";
    if(S.live){NET.liveMsg="";NET.liveNote=m;S.live.only=null;setHash(S.live.id);goHub()}else{NET.liveMsg=m;S.stage="setup";render()}return}
  // Two tournaments both using this table: ask which one rather than guess
  if(here.length>1){NET.liveMsg=`Table ${n} at ${v.name} is in two tournaments. Which one are you playing in?`;NET.vtPick=here.map(t=>({id:t.id,name:t.name,k:n-first(t),n}));S.stage="setup";render();return}
  NET.liveMsg="";openVtTable(here[0].id,n-first(here[0]));
}
function openVtTable(id,k){
  NET.vtPick=null;NET.liveMsg="";
  if(S.live&&S.live.id===id){S.live.only=k;setHash(S.live.id);goHub();return}
  follow(id,k);
}
// "Pub tables it uses": the first pub table number, shown as the range it covers
function firstOptions(sel,span){
  const o=[];for(let f=1;f<=24;f++)o.push(`<option value="${f}"${f===sel?" selected":""}>${span>1?`Tables ${f} to ${f+span-1}`:`Table ${f}`}</option>`);
  return o.join("");
}
function setHash(id){const k=S.live&&S.live.id===id?S.live.only:null;try{history.replaceState(null,"",location.pathname+location.search+(id?"#t-"+id+(k!=null?"-"+(k+1):""):""))}catch(e){}}
const ago=ms=>{const s=Math.round(ms/1000);return s<60?`${s} s ago`:s<3600?`${Math.round(s/60)} min ago`:`${Math.round(s/3600)} h ago`};
function liveTake(t){
  const L=S.live;
  Object.assign(L,{name:t.name,venue:t.venue,status:t.status,ver:t.ver,tour:t.tour,claims:t.claims||{},seen:Date.now()});
  // A phone that lost its table (taken over, released by the organiser) stops scoring it
  for(const k of Object.keys(L.mine))if(!L.claims[k]||L.claims[k].tag!==L.mine[k].tag){
    delete L.mine[k];L.queue=L.queue.filter(x=>x.n!=+k);
    NET.liveNote=`${tname(+k)} is now scored on another phone.`;
  }
}
async function follow(id,only=null){
  NET.liveMsg="Opening the tournament…";render();
  const r=await ToadsApi.tour("GET","/"+id);
  if(r.status===200&&r.data&&r.data.tournament){
    S.live={id,mine:{},queue:[],only};liveTake(r.data.tournament);NET.liveMsg="";NET.liveNote="";
    setHash(id);goHub();window.scrollTo(0,0);return;
  }
  NET.liveMsg=r.offline?"No signal, so the tournament can't be opened. Try again in a moment.":r.status===404?"That tournament doesn't exist (or was deleted).":`Can't open the tournament: ${(r.data&&r.data.error)||r.status}.`;
  if(liveHash()===id)setHash(null);
  render();
}
// Stop following the live tournament, and forget the table, match and throwing order this phone had open in it
function dropLive(){S.live=null;NET.liveNote="";setHash(null);S.focus=null;S.ord=null;S.last=null}
function leaveLive(){dropLive();S.stage="setup";render()}
async function loadLiveList(){
  const r=await ToadsApi.tour("GET","");
  NET.liveList=r.status===200&&r.data?r.data.tournaments:null;
  if(S.stage==="setup")render();
}
async function createLive(){
  const name=$("liveName").value.replace(/\s+/g," ").trim();
  if(!name){NET.liveMsg="Give the tournament a name.";render();return}
  NET.liveMsg="Creating the tournament…";render();
  const r=await ToadsApi.tour("POST","",{name,venue:S.venue||null,players:S.players.slice(),tables:S.tables,first:S.liveFirst||1,format:fmtNow(S.players.length),per:qualiPer(S.players.length),free:freeP(S.players.length),lucky:luckyP(S.players.length),top:topArg(S.players.length),grp:grpArg(S.players.length),gate:gateOn()},"required");
  if(r.status===201&&r.data){
    S.live={id:r.data.tournament.id,mine:{},queue:[]};liveTake(r.data.tournament);
    NET.liveMsg="";NET.liveNote="Share the link or QR code so others can follow. Tap a table to score it.";NET.shareOpen=true;
    S.liveOn=false;$("liveName").value="";
    setHash(S.live.id);goHub();window.scrollTo(0,0);return;
  }
  NET.liveMsg=r.offline?"No signal, so the live tournament can't be created. Untick “Run it live” to play it on this phone only.":r.expired?"Your organiser login has run out. Log in again in the Menu.":`Can't create it: ${(r.data&&r.data.error)||r.status}.`;
  render();
}
// Apply a change to this phone's copy, then queue it for the server. → the applyOp result
function livePlay(op){
  const m=M(), r=Toads.applyOp(S.live.tour,m.table,op);
  if(r.ok&&!r.dup){S.live.queue.push({n:m.table,op});save();liveFlush()}
  return r;
}
let flushingLive=false;
async function liveFlush(){
  if(!liveOn()||flushingLive)return;
  flushingLive=true;let reload=false;
  try{
    while(S.live&&S.live.queue.length){
      const L=S.live,{n,op}=L.queue[0],c=L.mine[n];
      if(!c){L.queue.shift();continue}
      const r=await ToadsApi.tour("POST",`/${L.id}/tables/${n}/play`,{token:c.token,op});
      if(r.offline||r.status>=500){L.offline=true;break}
      L.offline=false;
      if(r.status===200){L.queue.shift();save();continue}
      // Refused: another phone changed the table, the claim went, or the tournament ended. Show what the server has.
      L.queue=L.queue.filter(x=>x.n!==n);
      if(r.status===403){delete L.mine[n];NET.liveNote=`${tname(n)} is now scored on another phone.`}
      else NET.liveNote=`${tname(n)} had moved on, so this phone now shows the latest scores.`;
      if(M()&&M().table===n&&["game","win","order"].includes(S.stage)){S.focus=null;S.ord=null;S.last=null;S.stage="bracket"}
      reload=true;
    }
  }finally{flushingLive=false}
  save();
  if(reload)await liveFetch(true);else if(S.live&&!S.live.queue.length)await liveFetch(false);
  else liveStatus();
}
// Fetch the tournament (only when it changed, unless full). Skipped while this phone has changes to send.
async function liveFetch(full){
  if(!liveOn())return;
  if(S.live.queue.length){liveStatus();return}
  const L=S.live, r=await ToadsApi.tour("GET",`/${L.id}`+(full?"":`?since=${L.ver}`));
  if(S.live!==L||L.queue.length)return;
  if(r.offline){L.offline=true;liveStatus();return}
  L.offline=false;
  if(r.status===404){NET.liveMsg="That tournament was deleted.";leaveLive();return}
  if(r.status!==200||!r.data){liveStatus();return}
  if(r.data.same){L.seen=Date.now();liveStatus();return}
  liveTake(r.data.tournament);save();
  // Redraw unless this phone is in the middle of scoring a game (its copy is already up to date)
  const m=M();
  if(S.stage==="bracket"||(S.stage==="game"&&!scoring()))render();
  else if(S.stage==="order"&&(!m||!myTable(m.table)))goHub();
  else liveStatus();
}
function liveStatus(){
  const L=S.live;if(!L||!$("liveInfo"))return;
  const q=L.queue.length;
  $("liveInfo").textContent=(L.venue?L.venue+" · ":"")+(L.status==="ended"?"Ended":L.tour.champion?"Finished":"Live")+` · code ${L.id}`;
  $("liveSync").textContent=q?(L.offline?`Offline: ${q} change${q===1?"":"s"} waiting to send.`:"Sending…")
    :L.offline?`Offline: showing the scores from ${ago(Date.now()-(L.seen||0))}.`:L.seen?`Updated ${ago(Date.now()-L.seen)}.`:"";
  $("liveSync").className="hint"+(L.offline?" bad":"");
  if(S.stage==="game")gameSync();
}
async function claimTable(k,takeover){
  const L=S.live;
  NET.liveNote=`Claiming ${tname(k)}…`;render();
  const r=await ToadsApi.tour("POST",`/${L.id}/tables/${k}/claim`,{takeover:!!takeover});
  if(S.live!==L)return;
  if(r.status===200&&r.data){
    L.mine[k]={token:r.data.token,tag:r.data.tag};
    NET.liveNote=`This phone now scores ${tname(k)}.`;await liveFetch(true);render();return;
  }
  if(r.status===409&&r.data&&r.data.claimed){NET.liveNote=`Another phone is already scoring ${tname(k)}. Tap “Take over” if it has stopped.`;await liveFetch(true)}
  else NET.liveNote=r.offline?"No signal. Try again in a moment.":`Can't claim the table: ${(r.data&&r.data.error)||r.status}.`;
  render();
}
async function releaseTable(k){
  const L=S.live, c=L.mine[k];
  if(c&&L.queue.some(x=>x.n===k)){NET.liveNote=`Wait until ${tname(k)}'s scores are sent before giving it up.`;render();return}
  const r=await ToadsApi.tour("POST",`/${L.id}/tables/${k}/release`,{token:c&&c.token},!c);
  if(S.live!==L)return;
  if(r.status===200){delete L.mine[k];NET.liveNote=`${tname(k)} is free for another phone to score.`;await liveFetch(true)}
  else NET.liveNote=r.offline?"No signal. Try again in a moment.":`Can't release the table: ${(r.data&&r.data.error)||r.status}.`;
  render();
}
async function endLive(){
  const L=S.live, r=await ToadsApi.tour("POST",`/${L.id}/end`,{},"required");
  NET.liveNote=r.status===200?"The tournament has ended. Everyone can still see the results.":r.offline?"No signal. Try again in a moment.":r.expired?"Your organiser login has run out. Log in again in the Menu.":`Can't end it: ${(r.data&&r.data.error)||r.status}.`;
  if(r.status===200)await liveFetch(true);
  render();
}
// QR code for the link, drawn by js/vendor/qrcode.js, loaded the first time it is needed
// A QR code as SVG markup, or "" while the QR library loads (it redraws when ready)
function qrSvg(url){
  if(!window.qrcode){drawQrLib();return ""}
  const q=qrcode(0,"M");q.addData(url);q.make();
  return q.createSvgTag({cellSize:5,margin:2,scalable:true,alt:"QR code for "+url});
}
function drawQrLib(){if(!document.getElementById("qrLib")){const sc=document.createElement("script");sc.id="qrLib";sc.src=document.querySelector('meta[name="toads-qr"]').content;sc.onload=()=>render();document.head.appendChild(sc)}}
// Organiser: one printable card per table, each with the QR code and link of that table's own screen
async function openPrint(id){
  NET.print={id,data:null,msg:"Loading…"};S.stage="print";render();window.scrollTo(0,0);
  const r=await ToadsApi.tour("GET","/"+id);
  if(!NET.print||NET.print.id!==id)return;
  if(r.status===200&&r.data&&r.data.tournament){NET.print.data=r.data.tournament;NET.print.msg=""}
  else NET.print.msg=failMsg(r,"open it");
  render();
}
function openVenuePrint(v,n,from){NET.print={venue:{id:v.id,name:v.name},n:n||NET.printN||4,from};S.stage="print";render();window.scrollTo(0,0)}
function renderPrint(){
  const P=NET.print||{}, d=P.data;
  $("printTablesRow").hidden=!P.venue;
  if(P.venue){
    $("printGo").disabled=false;
    $("printHint").textContent=`Permanent codes for ${P.venue.name}: print them once and leave them on the tables. Each one opens its table in whichever tournament is live at ${P.venue.name} when it's scanned (the tournament needs this venue).`;
    if(document.activeElement!==$("printTables"))$("printTables").value=P.n;
    const cards=[];
    for(let k=0;k<P.n;k++){const url=venueTableUrl(P.venue,k);
      cards.push(`<div class="printcard"><h3>Table ${k+1}</h3><p class="tour">${esc(P.venue.name)}</p><div class="qr">${qrSvg(url)}</div><b>Scan to score this table</b><div class="url">${esc(url.replace(/^https?:\/\//,""))}</div></div>`)}
    $("printSheet").innerHTML=cards.join("");return;
  }
  $("printHint").textContent=d&&d.venue?`One card per table, the same codes as Manage venues gives for ${d.venue}: print them once and leave them on the tables. Scanning one opens that table in whichever tournament is live there.`:"One card per table. Print them (or save as PDF) and put each on its table: scanning it opens that table's screen, where one tap scores the table.";
  if(!P.id){S.stage="menu";render();return}
  $("printGo").disabled=!d;
  if(!d){$("printSheet").innerHTML=`<p class="hint">${esc(P.msg||"")}</p>`;return}
  const t=d.tour, name=k=>Toads.tableName(t,k), cards=[];
  for(let k=0;k<t.tables;k++){
    if(!Toads.tableOn(t,k))continue;
    const url=d.venue?venueTableUrl({name:d.venue},Toads.pubTable(t,k)-1):tableUrl(P.id,k);
    cards.push(`<div class="printcard"><h3>${esc(name(k))}</h3><p class="tour">${esc(d.name)}</p><div class="qr">${qrSvg(url)}</div><b>Scan to score this table</b><div class="url">${esc(url.replace(/^https?:\/\//,""))}</div></div>`);
  }
  $("printSheet").innerHTML=cards.join("");
}
function drawQr(url,boxId="liveQr"){
  const box=$(boxId);
  if(box.dataset.url===url)return;
  if(!window.qrcode){
    if(!document.getElementById("qrLib")){const sc=document.createElement("script");sc.id="qrLib";sc.src=document.querySelector('meta[name="toads-qr"]').content;sc.onload=()=>render();document.head.appendChild(sc)}
    return;
  }
  const q=qrcode(0,"M");q.addData(url);q.make();
  box.innerHTML=q.createSvgTag({cellSize:5,margin:3,scalable:true,alt:"QR code for "+url});box.dataset.url=url;
}
function renderLivePanel(){
  const L=S.live, on=!!L&&liveOn();
  $("livePanel").hidden=!on;
  if(!on)return;
  $("liveTitle").textContent=L.name;
  const org=!!ToadsApi.organiser(), url=location.origin+location.pathname+"#t-"+L.id;
  $("liveNote").textContent=NET.liveNote||"";
  $("liveNote").className="msg"+(/^(Wrong|Can't|No signal|Another)| is now scored on another phone| had moved on/.test(NET.liveNote||"")?" bad":"");
  $("shareBox").hidden=!NET.shareOpen;
  $("liveShareBtn").setAttribute("aria-expanded",!!NET.shareOpen);
  if(NET.shareOpen){$("liveLink").value=url;drawQr(url)}
  $("liveTv").href=tvUrl(L.id);
  $("liveEnd").hidden=!(org&&L.status!=="ended");
  $("liveEdit").hidden=!(org&&L.status!=="ended");
  renderMe();
  liveStatus();
}
// My matches: the player picks their name once per tournament (kept on this phone) and sees their next match
const ME=()=>S.live&&S.live.me&&drawNames(TOUR()).includes(S.live.me)?S.live.me:null;
function renderMe(){
  const t=TOUR(), names=drawNames(t).slice().sort((a,b)=>a.localeCompare(b,"en-GB",{sensitivity:"base"})), me=ME();
  $("meBox").hidden=!names.length;
  if(document.activeElement!==$("meSel"))$("meSel").innerHTML=`<option value="">Not playing / just watching</option>`+names.map(n=>`<option${n===me?" selected":""}>${esc(n)}</option>`).join("");
  const nx=me?myNext(t,me):null;
  $("meNext").hidden=!nx;
  if(!nx)return;
  $("meNext").innerHTML=nx.html;$("meNext").className="menext"+(nx.now?" now":"");
  // Tell the player once when their match gets a table
  const key=nx.now?nx.key:null;
  if(key&&S.live.meCalled!==key&&S.live.meCalled!==undefined){try{navigator.vibrate&&navigator.vibrate([200,100,200])}catch(e){}if(soundOn())croak()}
  S.live.meCalled=key;
}
function myNext(t,me){
  const list=all(), mine=list.filter(({m})=>!m.winner&&!m.bye&&(m.a===me||m.b===me));
  const on=mine.find(({m})=>m.table!=null);
  const vs=m=>esc(m.a===me?m.b:m.a);
  if(on)return {now:true,key:`${on.ri}:${on.mi}`,html:`You're on <b>${TN(on.m.table)}</b> now: v ${vs(on.m)} (${roundName(on.ri,on.m)}${gameNo(on.m)>1?`, game ${gameNo(on.m)}`:""}).`};
  const nextUp=mine.find(({m})=>m.a&&m.b);
  if(nextUp){
    const queue=list.filter(({m})=>ready(m)&&m.table==null), ahead=queue.findIndex(x=>x.m===nextUp.m);
    const w=Toads.waitRound(t);
    if(w!=null&&nextUp.ri>=w)return {html:`Next: v ${vs(nextUp.m)} (${roundName(nextUp.ri,nextUp.m)}). It starts when the organiser starts ${theRound(nextUp.ri)}.`};
    return {html:`Next: v ${vs(nextUp.m)} (${roundName(nextUp.ri,nextUp.m)}). Waiting for a table${ahead>0?`, ${ahead} match${ahead===1?"":"es"} before yours`:": you're next"}.`};
  }
  if(t.champion===me)return {html:`You're the champion! ${TOAD}`};
  if(Toads.lineup(t).some(x=>x.name===me&&x.out))return {html:"You've withdrawn from this tournament."};
  if(mine.length)return {html:"Waiting for your next opponent's match to finish."};
  if(Toads.held(t)&&Toads.backCandidates(t).includes(me)&&t.rounds[0].some(m=>m.bye&&m.a))return {html:`You lost in ${/^Round/.test(roundName(0))?"round 1":"the "+esc(roundName(0).toLowerCase())}, but the organiser may still give you a bye: stay close.`};
  if(t.rounds.some(r=>r.some(m=>m.winner&&!m.bye&&(m.a===me||m.b===me)&&m.winner!==me)))return {html:"You're out. Thanks for playing!"};
  if(t.quali&&!qualiDone())return {html:`Your ${t.quali.groups?"group":"qualifying"} matches are done. Waiting for the others to finish.`};
  if(t.quali&&!t.rounds.some(r=>r.some(m=>m.a===me||m.b===me)))return {html:"You didn't make the knockout this time. Thanks for playing!"};
  return {html:"Waiting for your next match."};
}
// Live extras on a table card: who is scoring it, and the buttons that go with that
function liveCard(k,x){
  const L=S.live, mine=myTable(k), other=!mine&&!!L.claims[k], ended=L.status==="ended", g=x&&x.m.game&&!x.m.game.done?x.m.game:null;
  let main="", extra="";
  // A table's own screen (from its QR code): one button scores it, taking it over from any other phone
  if(L.only===k){
    if(mine){
      if(x)main=`<button class="${g?"":"primary"} big" data-ri="${x.ri}" data-mi="${x.mi}">${g?"Continue":`Start game ${gameNo(x.m)}`}</button>`;
      extra=`<span>Scored on this phone</span>`;
    }else if(!ended)main=`<button class="primary big" data-claim="${k}" data-take="1">Score this table</button>`;
    return {main,extra:extra?`<div class="tclaim">${extra}</div>`:""};
  }
  if(mine){
    if(x)main=`<button class="${g?"":"primary"}" data-ri="${x.ri}" data-mi="${x.mi}">${g?"Continue":`Start game ${gameNo(x.m)}`}</button>`;
    extra=`<span>Scored on this phone</span><button type="button" class="tbtn giveup" data-release="${k}">✋ Give up table</button>`;
  }else{
    if(x&&g)main=`<button data-ri="${x.ri}" data-mi="${x.mi}">Watch</button>`;
    else if(!other&&!ended)main=`<button class="primary" data-claim="${k}">Score this table</button>`;
    if(other)extra=`<span>Scored on another phone</span>${ended?"":`<button type="button" class="tbtn takeover" data-takeover="${k}">↻ Take over</button>`}${ToadsApi.organiser()?`<button type="button" class="tbtn giveup orgonly" data-release="${k}">Release</button>`:""}`;
    else if(x&&g&&!ended)extra=`<span>Nobody is scoring it</span><button type="button" class="link" data-claim="${k}">Score this table</button>`;
  }
  return {main,extra:extra?`<div class="tclaim">${extra}</div>`:""};
}

/* ---------- duo teams ---------- */
// Each team: {name, a: throws 1st, b: throws 2nd}
function teamProblem(){
  const t=S.teams;
  if(!t.length)return "Add at least one team.";
  if(t.some(x=>!x.a||!x.b))return "Each team needs two players.";
  if(t.some(x=>x.a===x.b))return "A team needs two different players.";
  const used=t.flatMap(x=>[x.a,x.b]);
  if(new Set(used).size!==used.length)return "A player can only be in one team.";
  if(t.some(x=>!x.name.trim()))return "Give every team a name.";
  if(new Set(t.map(x=>x.name.trim().toLowerCase())).size!==t.length)return "Two teams have the same name.";
  return "";
}
function renderTeams(){
  // drop anyone no longer on the player list
  S.teams.forEach(t=>{if(!S.players.includes(t.a))t.a=null;if(!S.players.includes(t.b))t.b=null});
  const taken=(ti,slot)=>new Set(S.teams.flatMap((t,j)=>[j===ti&&slot==="a"?null:t.a,j===ti&&slot==="b"?null:t.b]).filter(Boolean));
  const opts=(ti,slot)=>{const cur=S.teams[ti][slot],tk=taken(ti,slot);
    return `<option value="">Choose…</option>`+S.players.filter(p=>p===cur||!tk.has(p)).map(p=>`<option value="${esc(p)}"${p===cur?" selected":""}>${esc(p)}</option>`).join("")};
  $("teamList").innerHTML=S.teams.map((t,i)=>`<div class="team">
    <div class="trow"><input type="text" id="tname${i}" class="tname" data-t="${i}" value="${esc(t.name)}" maxlength="20" aria-label="Team name"><button class="x" data-rmt="${i}">Remove</button></div>
    <div class="tslots">
      <label for="ta${i}"><span>Throws 1st</span><select id="ta${i}" data-t="${i}" data-slot="a">${opts(i,"a")}</select></label>
      <button type="button" class="swap" data-swap="${i}" aria-label="Swap who throws first in ${esc(t.name)}">Swap</button>
      <label for="tb${i}"><span>Throws 2nd</span><select id="tb${i}" data-t="${i}" data-slot="b">${opts(i,"b")}</select></label>
    </div></div>`).join("")||`<p class="empty">No teams yet.</p>`;
  const free=S.players.filter(p=>!S.teams.some(t=>t.a===p||t.b===p));
  $("addTeamBtn").disabled=S.teams.length>=Math.max(1,Math.floor(S.players.length/2))&&free.length<2;
}
function addTeam(){
  const free=S.players.filter(p=>!S.teams.some(t=>t.a===p||t.b===p));
  let k=S.teams.length+1;while(S.teams.some(t=>t.name===`Team ${k}`))k++;
  S.teams.push({name:`Team ${k}`,a:free[0]||null,b:free[1]||null});
  render();
}

function renderOrder(){
  const o=S.ord, left=o.pending.filter(p=>!o.order.includes(p)), m=M();
  $("orderTitle").textContent=m?`Throwing order · ${tname(m.table)} · Game ${gameNo(m)}`:"Throwing order";
  // Two players (or two duos): no list, just "Who throws first?" and the two names; tap one (tap the other to change)
  const two=o.pending.length===2;
  $("orderView").classList.toggle("two",two);
  if(two){
    const duo=S.mode==="duo"&&!m;
    $("orderHint").innerHTML=`<b class="whofirst">Who throws first?</b><br>${duo?"One player from each team throws a toad.":"Each player throws one toad."} The closest to the hole throws first.`;
    $("pickedList").innerHTML="";$("pickedList").hidden=true;
    $("pickGrid").innerHTML=o.pending.map(p=>`<button data-p="${esc(p)}" aria-pressed="${o.order[0]===p}">${esc(p)}${o.order[0]===p?'<small>throws first</small>':""}</button>`).join("");
    $("pickGrid").hidden=false;
  }else{
  $("pickedList").hidden=false;
  $("orderHint").textContent=S.mode==="duo"&&!m
    ?"One player from each team throws a toad. Tap the teams from closest to the hole to furthest away."
    :"Each player throws one toad. Tap the players from closest to the hole to furthest away.";
  $("pickedList").innerHTML=o.pending.map((_,i)=>o.order[i]
    ?`<li><span class="num">${i+1}</span>${esc(o.order[i])}${i===0?' <span class="hint">throws first</span>':""}</li>`
    :`<li class="slot"><span class="num">${i+1}</span>${i===o.order.length?"Select closest player below":"&nbsp;"}</li>`).join("");
  $("pickGrid").innerHTML=left.map(p=>`<button data-p="${esc(p)}">${esc(p)}</button>`).join("");
  $("pickGrid").hidden=!left.length;
  }
  $("orderReset").hidden=two;
  $("orderReset").disabled=!o.order.length;
  $("orderGo").disabled=left.length>0;
  $("orderBack").textContent=m?"Back to tables":"Back";
  // First game of a match: how many games win it (tournament default 2; practice default 1)
  $("toWinBox").hidden=!o.to;
  if(o.to){
    $("toWinBtns").innerHTML=[1,2,3,4,5].map(n=>`<button type="button" data-to="${n}" aria-pressed="${n===o.to}"><small>Best of</small>${n*2-1}</button>`).join("");
    $("toWinHint").textContent=o.to===1?"Best of 1: one game decides the match.":`Best of ${o.to*2-1}: first to win ${o.to} games. Players keep these columns for the whole match; the order is asked again only for a deciding game.`;
  }
  renderScreenArea($("orderView"));
}

// "round 3", "the quarter-finals"
const theRound=ri=>{const n=roundName(ri).toLowerCase();return /^round/.test(n)?esc(n):"the "+esc(n)};
// Every match before the waiting round is over, so only the organiser's go is missing
function waitsAll(t){
  const w=Toads.waitRound(t);if(w==null)return false;
  return (w===0?t.quali.matches:t.rounds[w-1]).every(m=>m.winner||m.bye)&&!Toads.allMatches(t).some(({m,ri})=>ri<w&&ready(m));
}
// Round 2 waits (knockouts with round-1 byes): the organiser can put round-1 losers into the byes, then carry on
const canHold=()=>!S.live||!!ToadsApi.organiser();
function renderHold(t,only){
  const box=$("holdPanel"), w=Toads.waitRound(t), on=w!=null&&!t.champion&&only==null;
  box.hidden=!on;if(!on){box.innerHTML="";return}
  const r0=t.rounds[0], r2=roundName(1), the=ri=>{const n=roundName(ri);return /^Round/.test(n)?n.toLowerCase():"the "+n.toLowerCase()};
  if(!Toads.held(t))return renderGate(t,w,box,the);
  if(!canHold()){box.innerHTML=`<h2>Byes</h2><p class="hint">${esc(the(1)).replace(/^./,c=>c.toUpperCase())} start${/^round|^the final$/.test(the(1))?"s":""} when the organiser says so. Until then, players beaten in ${esc(the(0))} may be given a bye.</p>`;return}
  const cand=Toads.backCandidates(t), sel=NET.holdPick||{};
  const open=r0.map((m,mi)=>({m,mi})).filter(({m})=>m.bye&&m.a), taken=r0.map((m,mi)=>({m,mi})).filter(({m})=>m.lucky);
  const left=r0.filter(m=>!m.bye&&m.a&&m.b&&!m.winner).length;
  box.innerHTML=`<h2>Byes</h2>
    <p class="hint">${esc(the(1)).replace(/^./,c=>c.toUpperCase())} won't start until you carry on. Meanwhile a player beaten in ${esc(the(0))} can take a bye and play that bye's player straight away.</p>
    ${NET.holdMsg&&Date.now()-NET.holdMsg.at<10000?`<p class="msg ${NET.holdMsg.ok?"good":"bad"}">${esc(NET.holdMsg.text)}</p>`:""}
    <ul class="holdlist">${open.map(({m,mi})=>`<li><span class="nm">${LB(m,m.a)}'s bye</span>${cand.length
      ?`<span class="row"><select data-holdsel="${mi}" aria-label="Who takes ${esc(m.a)}'s bye"><option value="">Pick a player</option>${cand.map(n=>`<option${sel[mi]===n?" selected":""}>${esc(n)}</option>`).join("")}</select><button type="button" class="primary" data-holdin="${mi}">Put in</button></span>`
      :`<span class="hint">no one beaten yet</span>`}</li>`).join("")}
    ${taken.map(({m,mi})=>`<li class="taken"><span class="nm">${LB(m,m.a)}'s bye: <b>${LB(m,m.b)}</b> took it</span>${m.game||m.winner?`<span class="hint">${m.winner?`${esc(m.winner)} won`:"playing now"}</span>`:`<button type="button" class="link" data-holdout="${mi}">Undo</button>`}</li>`).join("")}</ul>
    <button type="button" class="${left?"":"primary"}" data-carry>Carry on to ${esc(the(1))}</button>
    ${left?`<span class="hint">${left} match${left===1?" is":"es are"} still to finish in ${esc(the(0))}.</span>`:""}`;
}
// The organiser asked to approve each round (tour.gate): round w waits for their go
function renderGate(t,w,box,the){
  const Up=s=>s.replace(/^./,c=>c.toUpperCase()), prev=w===0?"qualifying":the(w-1);
  if(!canHold()){box.innerHTML=`<h2>Next round</h2><p class="hint">${esc(Up(the(w)))} start${/^round|^the final$/.test(the(w))?"s":""} when the organiser says so.</p>`;return}
  const left=w===0?t.quali.matches.filter(m=>!m.winner).length:t.rounds[w-1].filter(m=>!m.bye&&!m.winner).length;
  box.innerHTML=`<h2>Next round</h2>
    <p class="hint">${esc(Up(the(w)))} won't start until you say so.</p>
    ${NET.holdMsg&&Date.now()-NET.holdMsg.at<10000?`<p class="msg ${NET.holdMsg.ok?"good":"bad"}">${esc(NET.holdMsg.text)}</p>`:""}
    <button type="button" class="${left?"":"primary"}" data-carry>Start ${esc(the(w))}</button>
    ${left?`<span class="hint">${left} match${left===1?" is":"es are"} still to finish in ${esc(prev)}.</span>`:""}
    <button type="button" class="link" data-ungate>Stop waiting for me between rounds</button>`;
}
async function holdAction(body,ok){
  let r;
  if(S.live){r=await editPatch(S.live.id,body);r={ok:r.status===200,error:r.status===200?null:failMsg(r,"do that")};if(r.ok)await liveFetch(true)}
  else{const t=S.tour;r=body.backIn?Toads.backIn(t,body.backIn.name,body.backIn.mi):body.backOut!=null?Toads.backOut(t,body.backOut):body.gate!==undefined?Toads.setGate(t,body.gate):Toads.carryOn(t);r={ok:!!r.ok,error:r.error};save()}
  NET.holdMsg=r.ok?{text:ok,ok:true,at:Date.now()}:{text:r.error,ok:false,at:Date.now()};NET.holdPick={};
  render();
}
function renderHub(){
  settle();assignTables();
  const t=TOUR();
  $("endTourConfirm").hidden=true;
  renderLivePanel();
  $("endTourBtn").parentElement.hidden=!!S.live;
  $("champPanel").hidden=!t.champion;
  $("tablesPanel").hidden=!!t.champion;
  if(t.champion){$("champToad").innerHTML=TOAD;$("champName").textContent=t.champion}
  $("champNew").hidden=!!S.live;$("champChange").textContent=S.live?"Leave":"Change players";
  const list=all();
  const only=S.live&&S.live.only!=null&&Toads.tableOn(t,S.live.only)?S.live.only:null;
  $("onlyBar").hidden=only==null;
  // A table QR scan puts that table at the top, with the tournament info underneath
  $("bracketView").classList.toggle("onlymode",only!=null);
  if(only!=null)$("onlyName").textContent=TN(only);
  $("bracketWrap").hidden=only!=null;
  $("tablesToggle").hidden=only!=null;
  let cards="";
  for(let k=0;k<t.tables;k++){
    if(!Toads.tableOn(t,k)||only!=null&&k!==only)continue;
    const x=list.find(({m})=>m.table===k&&!m.winner);
    const lc=S.live?liveCard(k,x):null;
    if(!x){
      const more=list.some(({m})=>!m.winner&&!m.bye);
      cards+=`<div class="tcard free"><div class="tn"><span>${TN(k)}</span><span class="pill idle">Free</span></div><div class="ti">${only!=null?"No upcoming match.":more?(waitsAll(t)?`Waiting for the organiser to start ${theRound(Toads.waitRound(t))}.`:"Waiting for earlier matches to finish."):"No more matches."}</div>${lc&&more?lc.main+lc.extra:lc&&myTable(k)?lc.extra:""}</div>`;
      continue;
    }
    const {m,ri,mi}=x, g=m.game&&!m.game.done?m.game:null;
    cards+=`<div class="tcard${ME()&&(m.a===ME()||m.b===ME())?" me":""}"><div class="tn"><span>${TN(k)}</span><span class="pill${g?"":" idle"}">${g?"Playing":"Ready"}</span></div>
      <div class="tw">${LB(m,m.a)} v ${LB(m,m.b)}</div>
      <div class="ti">${roundName(ri,m)} · Game ${gameNo(m)}${gameNo(m)>1?` · ${m.wa}–${m.wb}`:""}${m.lucky?` · ${esc(m.b)} took ${esc(m.a)}'s bye`:""}</div>
      ${g?`<div class="live">${g.gp.map((p,i)=>`${esc(p)} ${g.rem[i]}`).join(" · ")} left</div>`:""}
      ${lc?lc.main+lc.extra:`<button class="${g?"":"primary"}" data-ri="${ri}" data-mi="${mi}">${g?"Continue":`Start game ${gameNo(m)}`}</button>`}</div>`;
  }
  $("tableCards").innerHTML=cards;
  renderHold(t,only);
  // Collapsible: when closed, a one-line summary stands in for the cards
  const busy=list.filter(({m})=>m.table!=null&&!m.winner), playing=busy.filter(({m})=>m.game&&!m.game.done).length;
  const parts=[];
  if(playing)parts.push(`${playing} playing`);
  if(busy.length-playing)parts.push(`${busy.length-playing} ready`);
  const active=t.tables-(t.off||[]).length;
  if(active-busy.length)parts.push(`${active-busy.length} free`);
  $("tablesSummary").textContent=S.tablesCollapsed?parts.join(" · "):"";
  $("tablesToggle").setAttribute("aria-expanded",!S.tablesCollapsed);
  $("tablesBody").hidden=!!S.tablesCollapsed&&only==null;
  // Next to come: matches whose players are known but have no table yet. Collapsed by default.
  const wait=list.filter(({m})=>ready(m)&&m.table==null);
  const playingNow=new Set(busy.flatMap(({m})=>[m.a,m.b]));
  $("nextBox").hidden=!wait.length||only!=null;
  $("nextToggle").setAttribute("aria-expanded",!!S.nextOpen);
  $("nextList").hidden=!S.nextOpen;
  $("nextSummary").textContent=`${wait.length} match${wait.length===1?"":"es"} · table pending`;
  $("nextList").innerHTML=wait.map(({m,ri})=>{
    const still=[m.a,m.b].filter(x=>playingNow.has(x));
    return `<li><span class="nm">${LB(m,m.a)} v ${LB(m,m.b)}</span><span class="nr">${roundName(ri,m)}</span><span class="pill idle">${Toads.waitRound(t)!=null&&ri>=Toads.waitRound(t)?"Waits for the organiser":still.length?`Waiting for ${still.map(esc).join(" & ")}`:"Table pending"}</span></li>`;
  }).join("");
  $("bracket").innerHTML=t.quali&&t.quali.fix&&!qualiDone()?withPlaces(t,bracketHTML):bracketHTML();
  $("qualiWrap").hidden=!t.quali||only!=null;
  if(t.quali)$("quali").innerHTML=qualiHTML();
}

// "top 16 go through", or with everyone through "all 28 go through, top 4 get a bye"
function throughText(q){const b=Toads.byeCount(q);if(q.groups&&!q.all)return `top ${Toads.goThrough(q)} go through${b?`, top ${b} get${b===1?"s":""} a bye`:""}`;return q.all?`all ${Toads.goThrough(q)} go through${b?`, top ${b} get${b===1?"s":""} a bye`:""}`:`top ${q.K} go through`}
// Qualifying standings on the chalkboard; the top K are above the dashed cut line
function qualiHTML(tv){
  if(TOUR().quali.groups)return groupsHTML(tv);
  const q=TOUR().quali, st=standings(), done=qualiDone();
  const played=q.matches.filter(m=>m.winner).length;
  // Underline what put a player below the one above when they won as many matches
  const dec=i=>{if(!i)return"";const a=st[i-1],b=st[i];if(a.w!==b.w||!b.pl)return"";return a.gw-a.gl!==b.gw-b.gl?"gd":a.avg!==b.avg?"avg":""};
  // Everyone through: the cut line marks the byes instead
  const inK=Toads.goThrough(q), cut=q.all?Toads.byeCount(q):q.K;
  const row=(r,i)=>{const d=dec(i);return `<tr class="${i<inK?"in":""}${i===cut-1?" cut":""}${!tv&&r.name===ME()?" me":""}"><td>${i+1}</td><td class="nm">${esc(r.label||r.name)}${r.out?` <span class="wd">withdrew</span>`:""}</td><td>${r.pl}</td><td>${r.w}</td><td${d==="gd"?' class="dec"':""}>${r.gw-r.gl>0?"+":""}${r.gw-r.gl}</td><td${d==="avg"?' class="dec"':""}>${r.toads?r.avg.toFixed(2):"–"}</td></tr>`};
  // The TV is read from across the pub, so it spells the headings out in full
  const tvhead=`<thead><tr><th>Rank</th><th class="nm">Player</th><th>Matches<br>played</th><th>Matches<br>won</th><th>Games<br>won − lost</th><th>Points<br>per toad</th></tr></thead>`;
  const rows=st.map(row).join(""), thead=tv?tvhead:`<thead><tr><th>#</th><th class="nm">Player</th><th title="Matches played">Pl</th><th title="Matches won">W</th><th title="Games won minus lost">+/−</th><th title="Average per toad">Avg</th></tr></thead>`;
  // The TV screen shows the table in two halves side by side
  if(tv){const h=Math.ceil(st.length/2);return `<div class="qhead"><h3>Qualifying</h3><span>${played} of ${q.matches.length} played · ${throughText(q)}</span></div>
    <div class="qsplit"><table class="qtab">${thead}<tbody>${st.slice(0,h).map(row).join("")}</tbody></table><table class="qtab">${thead}<tbody>${st.slice(h).map((r,i)=>row(r,i+h)).join("")}</tbody></table></div>
    ${q.free?`<p class="qnote tvqnote">${esc(Toads.holder(TOUR(),q.free))} goes straight through without a qualifying match.</p>`:""}<p class="qnote tvqnote">Ranked by matches won, then games won − lost, then points per toad. ${q.all?`Everyone goes through to the knockout${Toads.byeCount(q)?"; those above the line get a bye in round 1":""}.`:"Yellow names are through to the knockout."} An underlined number is what split two players on the same wins.</p>`}
  const open=!S.qualiCollapsed;
  const head=`<button type="button" class="qhead" id="qualiToggle" aria-expanded="${open}"><h3>Qualifying</h3><span>${done?`Complete · ${throughText(q)}`:`${played} of ${q.matches.length} matches played · ${throughText(q)}`}</span><i class="chev" aria-hidden="true"></i></button>`;
  if(!open)return head;
  return `${head}
    <table class="qtab">${thead}<tbody>${rows}</tbody></table>
    ${q.free?`<p class="qnote">${esc(Toads.holder(TOUR(),q.free))} went straight through without a qualifying match, seeded just below the byes.</p>`:""}
    <p class="qnote">Ranked by matches won, then games +/−, then average per toad, then head-to-head. An underlined number is what separated two players on the same wins.${q.all&&Toads.byeCount(q)?" Everyone goes through to the knockout; those above the line get a bye in round 1.":""}</p>`;
}

// Group stage: one small table per group. Yellow = going through as things stand (everyone through: the byes);
// with group places first, the race for the last places (e.g. the best seconds) is listed underneath.
function groupsHTML(tv){
  const t=TOUR(), q=t.quali, st=standings(), done=qualiDone(), played=q.matches.filter(m=>m.winner).length;
  const T=Toads.goThrough(q), b=Toads.byeCount(q), rank=new Map(st.map((r,i)=>[r.place,i]));
  const lit=r=>q.all?rank.get(r.place)<b:rank.get(r.place)<T;
  const avg=r=>r.toads?r.avg.toFixed(2):"–", gd=r=>`${r.gw-r.gl>0?"+":""}${r.gw-r.gl}`;
  const tr=(r,i)=>`<tr class="${lit(r)?"in":""}${!tv&&r.name===ME()?" me":""}"><td>${i+1}</td><td class="nm">${esc(r.label||r.name)}${r.out?` <span class="wd">withdrew</span>`:""}</td><td>${r.pl}</td><td>${r.w}</td><td>${gd(r)}</td><td>${avg(r)}</td></tr>`;
  const thead=`<thead><tr><th>#</th><th class="nm">Player</th><th title="Matches played">Pl</th><th title="Matches won">W</th><th title="Games won minus lost">+/−</th><th title="Points per toad">Avg</th></tr></thead>`;
  const tabs=Toads.groupTables(t);
  // Where each group is playing now: its table(s), or waiting for one
  const cards=tabs.map(g=>{const left=q.matches.filter(m=>m.grp===g.g&&!m.winner).length;
    const at=[...new Set(q.matches.filter(m=>m.grp===g.g&&!m.winner&&m.table!=null).map(m=>m.table))].sort((x,y)=>x-y);
    const where=at.length?`<b class="gtab">${at.map(TN).join(" + ")}</b>`:left?`<i class="gwait">waiting for a table</i>`:"";
    return `<div class="gcard${at.length?" on":""}"><h4><span class="gname">${esc(g.name)}${where}</span><span>${left?`${left} to play`:"done"}</span></h4><table class="qtab">${thead}<tbody>${g.rows.map(tr).join("")}</tbody></table></div>`}).join("");
  // The race for the last places: everyone at the group place where the cut falls, ranked across the groups
  const G=q.groups.length, full=Math.floor(T/G), rest=T-full*G, pos=q.grp&&q.grp.pick==="best"?0:full+1;
  const words=["winners","seconds","thirds","fourths","fifths","sixths","sevenths"];
  let race="";
  if(!q.all&&pos&&rest){
    const rs=st.filter(r=>r.pos===pos);
    race=`<div class="gcard grace"><h4>Best ${words[pos-1]||`places ${pos}`}<span>${rest} go${rest===1?"es":""} through</span></h4><table class="qtab"><thead><tr><th>#</th><th class="nm">Player</th><th>Group</th><th title="Share of matches won">Won</th><th title="Games won − lost per match">+/− per match</th><th title="Points per toad">Avg</th></tr></thead><tbody>${rs.map((r,i)=>`<tr class="${i<rest?"in":""}${i===rest-1?" cut":""}"><td>${i+1}</td><td class="nm">${esc(r.label||r.name)}</td><td>${Toads.groupLetter(r.grp)}</td><td>${r.pl?Math.round(100*r.w/r.pl)+"%":"–"}</td><td>${r.pl?((r.gw-r.gl)/r.pl).toFixed(1):"–"}</td><td>${avg(r)}</td></tr>`).join("")}</tbody></table></div>`;
  }
  const how=q.all?`Everyone goes through to the knockout${b?`; yellow names get a bye in round 1`:""}.`
    :q.grp&&q.grp.pick==="best"?`The ${T} best records overall go through (yellow), whatever the group.`
    :`Yellow names are through as things stand: group places first${rest?`, then the best ${words[pos-1]||"of the next place"}`:""}.`;
  const note=`Ranked in each group by matches won, then games won − lost, then points per toad, then head-to-head. Across groups: share of matches won, then games won − lost per match, then points per toad. ${how}`;
  const sum=`${done?"Complete":`${played} of ${q.matches.length} played`} · ${throughText(q)}`;
  if(tv)return `<div class="qhead"><h3>Groups</h3><span>${sum}</span></div><div class="ggrid" style="--gc:${Math.min(6,Math.ceil(Math.sqrt(G*1.3)))}">${cards}${race}</div><p class="qnote tvqnote">${note}</p>`;
  const open=!S.qualiCollapsed;
  const head=`<button type="button" class="qhead" id="qualiToggle" aria-expanded="${open}"><h3>Groups</h3><span>${sum}</span><i class="chev" aria-hidden="true"></i></button>`;
  if(!open)return head;
  return `${head}<div class="ggrid">${cards}${race}</div><p class="qnote">${note}</p>`;
}

// Groups not finished yet: a copy of the tournament whose knockout shows the place each seed comes from
// ("Winner #1" = the best group winner, "2nd #3" = the 3rd best second place; "Seed 5" when places don't count)
const withPlaces=(t,fn)=>{SHOW=koPlaces(t);try{return fn()}finally{SHOW=null}};
function koSeedName(q,s){
  const G=q.groups.length, pos=!(q.grp&&q.grp.pick==="best")&&!q.all;
  if(!pos)return `Seed ${s}`;
  const lv=Math.ceil(s/G), k=s-(lv-1)*G, ord=n=>n===2?"2nd":n===3?"3rd":`${n}th`;
  return `${lv===1?"Winner":ord(lv)} #${k}`;
}
function koPlaces(t){
  const c=JSON.parse(JSON.stringify(t)), q=c.quali, R=c.rounds, seeds=Toads.seedOrder(q.K);
  R[0].forEach((m,j)=>{
    if(q.fix){m.a=Toads.placeName(q.fix[j][0]);m.b=m.bye?null:Toads.placeName(q.fix[j][1])}
    else{m.a=koSeedName(q,seeds[2*j]);m.b=m.bye?null:koSeedName(q,seeds[2*j+1])}
    m.table=null;delete m.as;
    if(m.bye&&R[1]){m.winner=m.a;R[1][j>>1][j%2?"b":"a"]=m.a}
  });
  return c;
}
function koPlacesNote(q){
  const G=q.groups.length, pos=!(q.grp&&q.grp.pick==="best")&&!q.all;
  if(q.fix)return `The knockout places are fixed: "1st Group A" is the winner of group A.${q.fix.some(p=>p.some(x=>x&&x.k))?` "best 2nd #1" is the best of the second places that go through, decided by results.`:""}`;
  return `Where the groups will place their players: ${pos?`"Winner #1" is the best of the ${G} group winners, "2nd #1" the best second place, and so on`:"seed 1 is the best record overall"}. Two players from the same group don't meet in round 1, so a pairing can still change.`;
}

function bracketHTML(){
  const t=TOUR(), R=t.rounds;
  // TV, big brackets. 64 places: while round 1 is on the board splits in two halves, each showing only its half of
  // round 1 and round 2; once round 1 is over it goes and the board is a 32 bracket from round 2. 32 places (or round 2
  // of 64): once that round is over it folds into a narrow column of one-line results, so the next round gets the room.
  const done=ri=>R[ri].every(m=>m.winner);
  let from=0;
  if(TV)while(from<R.length-1&&R[from].length>=32&&done(from))from++;
  const split=TV&&from<R.length-1&&R[from].length>=32;
  const fold=TV&&!split&&from<R.length-1&&R[from].length>=16&&done(from)?from:-1;
  const miniCol=(r,ri)=>`<div class="bround mini"><h3>${roundName(ri)}</h3><div class="bmatches">${r.map(m=>{
    if(m.bye)return `<div class="bmini"><span class="w">${LB(m,m.a)}</span> <i>bye</i></div>`;
    const lo=m.winner===m.a?m.b:m.a, sc=m.wo?"w/o":`${Math.max(m.wa,m.wb)}–${Math.min(m.wa,m.wb)}`;
    return `<div class="bmini"><span class="w">${LB(m,m.winner)}</span> <i>${sc}</i> <span class="l">${LB(m,lo)}</span>${m.lucky?` <small class="btag">(took the bye)</small>`:""}</div>`;
  }).join("")}</div></div>`;
  // On the TV a place still being played for shows who could take it ("Ann / Bob")
  const maybe=(ri,mi)=>{const f=TV&&ri>0&&R[ri-1][mi];return f&&!f.winner&&f.a&&f.b?`${LB(f,f.a)} / ${LB(f,f.b)}`:null};
  const col=(ri,lo,hi,extra)=>`<div class="bround${extra||""}"><h3>${roundName(ri)}</h3><div class="bmatches">`+R[ri].slice(lo,hi).map((m,k)=>{
    const mi=lo+k, live=m.table!=null&&!m.winner;
    const line=(name,w,isB)=>{
      if(isB&&m.bye)return `<div class="bp tbd"><span>bye</span></div>`;
      if(!name){const may=maybe(ri,2*mi+(isB?1:0));return `<div class="bp tbd${may?" may":""}"><span>${may||"?"}</span></div>`}
      const cls=m.winner?(m.winner===name?" w":" l"):"";
      return `<div class="bp${cls}${!TV&&name===ME()?" me":""}"><span>${LB(m,name)}${isB&&m.lucky?` <small class="btag">took the bye</small>`:""}</span>${m.bye?"":`<span class="s">${m.wo?(m.winner===name?"w/o":""):w}</span>`}</div>`;
    };
    return `<div class="bm${live?" now":""}">${live?`<span class="tb">${TN(m.table)}</span>`:""}${line(m.a,m.wa,false)}${line(m.b,m.wb,true)}</div>`;
  }).join("")+`</div></div>`;
  if(split){
    const n=R[from].length/2, half=(lo,cls)=>col(from,lo,lo+n,cls)+col(from+1,lo/2,(lo+n)/2);
    return `<div class="bracket split">${half(0,"")}${half(n," half2")}</div>`;
  }
  let h=R.map((r,ri)=>ri<from?"":ri===fold?miniCol(r,ri):col(ri,0,r.length)).join("");
  if(t.champion)h+=`<div class="bround"><h3>Champion</h3><div class="bmatches"><div class="bm champ"><div class="bp w">${TOAD}<span>${esc(t.champion)}</span></div></div></div></div>`;
  return `<div class="bracket${fold>=0?" mini1":""}">${h}</div>`;
}

// Practice games can be shown on a big screen (online only), from the game screen or the throwing order
function renderScreenArea(parent){
  const a=$("screenArea");if(a.parentNode!==parent)parent.appendChild(a);
  const canScreen=NET.on&&!isTour();
  a.hidden=!canScreen;
  $("screenBtn").hidden=!canScreen||!!S.screenOpen;
  $("screenBtn").textContent=S.screen?"Big screen on: show its link":"Show on a big screen";
  $("screenBox").hidden=!canScreen||!S.screenOpen||!S.screen;
  if(!$("screenBox").hidden){const u=svUrl(S.screen.code);$("screenLink").value=u;$("screenCode").textContent=S.screen.code;drawQr(u,"screenQr")}
}
function renderGame(){
  const g=G(), r=g.rem[g.cur], m=M();
  $("turnName").textContent=throwerOf(g,g.cur);
  const c=coinsFor(g.hist.length,r);
  const fin=r<=c*2;
  $("turnNeed").innerHTML=esc(`${g.members?g.gp[g.cur]+" · ":""}Needs ${r} · ${c} toad${c>1?"s":""} (max ${c*2}) · Round ${g.round}`)+(fin?` · <span class="canfin">can finish now</span>`:"");
  $("matchInfo").hidden=!m;
  if(m)$("matchInfo").textContent=`${tname(m.table)} · ${roundName(S.focus.ri,m)} · Best of ${Toads.toWin(m)*2-1} · Game ${gameNo(m)} · ${m.a} ${m.wa}–${m.wb} ${m.b}`;
  const pm=!m&&PM();
  if(pm){$("matchInfo").hidden=false;$("matchInfo").textContent=`Best of ${pm.to*2-1} · Game ${gameNo(pm)} · ${pmScore(pm)}`}
  // Before anyone scores in a match's first game, the order and match length can still be changed
  $("lenBtn").hidden=!(Toads.freshFirst(m)||!m&&!isTour()&&S.g&&S.g.gp.length===2&&!S.g.done&&!S.g.hist.length&&(!PM()||pmFresh()));
  $("quitBtn").textContent=m?"Back to tables":"End game";
  $("pad").innerHTML=Toads.keypad(c,r).map(({n,bust})=>`<button data-s="${n}" class="${bust?"over":n===r?"fin":""}" aria-label="Score ${n}${bust?' (bust)':n===r?' (finishes)':''}">${n}</button>`).join("");
  closeFinish();
  // Undo names the turn it takes back
  const last=g.hist[g.hist.length-1];
  $("undoBtn").disabled=!last;
  $("undoBtn").textContent=last?`Undo ${last.who}'s ${last.bust?"bust":last.s}`:"Undo last turn";
  gameSync();
  // Watching a live table scored on another phone: the board only
  const watch=!scoring();
  $("pad").hidden=watch;$("undoBtn").hidden=watch;if(watch)$("lenBtn").hidden=true;
  if(watch){$("msg").textContent=S.live.status==="ended"?"The tournament has ended.":"Watching: the scores come from the phone at the table.";$("msg").className="msg"}
  $("board").innerHTML=columns(false);
  renderScreenArea($("board").closest(".wrap"));
  const bw=$("board").parentElement;bw.scrollTop=bw.scrollHeight;
}
// On the game screen of a live table: say when scores are waiting for a signal
function gameSync(){
  const L=S.live, el=$("gameSync");
  const q=L&&scoring()?L.queue.length:0;
  el.textContent=!L||!scoring()?"":q?(L.offline?`No signal: ${q} score${q===1?"":"s"} kept on this phone, sent when it's back.`:"Sending…"):L.offline?"No signal right now. Keep scoring: nothing is lost.":"";
  el.className="hint gamesync"+(L&&L.offline?" bad":"");
  el.hidden=!el.textContent;
}

// Toads hop up once per win (not on every redraw), with an optional croak
let cheered=null;
function celebrate(key){
  if(cheered===key)return;cheered=key;
  $("hops").innerHTML=Array.from({length:9},(_,i)=>TOAD.replace('class="toad"',`class="toad" style="left:${6+i*10.5}%;animation-delay:${(i%3)*.15+i*.04}s"`)).join("");
  if(soundOn())croak();
}
const soundOn=()=>{try{return localStorage.getItem("toads31.sound")==="on"}catch(e){return false}};
/* A toad's croak, built on the phone (no sound file): two bursts of rasping pulses, a short "crr" then a longer,
   falling "oak". Each pulse is a quick knock that rings at two throat resonances (high enough to sound like a frog), about 75 pulses a second. */
function croakSamples(sr){
  const out=new Float32Array(Math.ceil(sr*.5));
  let seed=7;const rnd=()=>((seed=seed*16807%2147483647)/2147483647)*2-1;
  // start, end (s), pulse rate from → to (per s), first and second resonance (Hz)
  for(const [a,b,r0,r1,f1,f2] of [[0,.09,82,76,950,2500],[.13,.4,76,58,880,2200]]){
    for(let t=a;t<b;){
      const p=(t-a)/(b-a), env=Math.min(1,.15+(t-a)/.02,(b-t)/.06), k1=f1*(1-.2*p), k2=f2*(1-.15*p), i0=Math.floor(t*sr);
      for(let i=0;i<sr*.03&&i0+i<out.length;i++){
        const x=i/sr;
        out[i0+i]+=env*(Math.sin(2*Math.PI*k1*x)*Math.exp(-x/.0045)+.6*Math.sin(2*Math.PI*k2*x)*Math.exp(-x/.0022)+.2*rnd()*Math.exp(-x/.002));
      }
      t+=(1+.07*rnd())/(r0+(r1-r0)*p);
    }
  }
  let top=0;for(const v of out)top=Math.max(top,Math.abs(v));
  for(let i=0;i<out.length;i++)out[i]*=.85/top;
  return out;
}
// On iPhone, once the voice has spoken, the page's sound clock can stay silent (it says "running" or "interrupted"
// but plays nothing). A call is always a tap, so each call closes the old clock and starts a new one.
function freshAudio(){const c=croak.ctx;croak.ctx=null;try{c&&c.close().catch(()=>{})}catch(e){}}
// One sound clock for the page. On iPhone it starts paused until a tap, and "playback" lets it play with the ringer off.
function audioCtx(){
  const A=window.AudioContext||window.webkitAudioContext;if(!A)return null;
  try{if(navigator.audioSession)navigator.audioSession.type="playback"}catch(e){}
  const ctx=croak.ctx||(croak.ctx=new A());
  if(ctx.state!=="running")ctx.resume().catch(()=>{});
  return ctx;
}
// A croak you can sing: the frog's rasp (pulses about 55 a second) ringing at the note's pitch, over a soft held tone
// of the same note, with a little frog-like dip in pitch at the end
function croakNoteSamples(sr,f,dur){
  const out=new Float32Array(Math.ceil(sr*(dur+.05)));
  let seed=11, ph=0, next=0;const rnd=()=>((seed=seed*16807%2147483647)/2147483647)*2-1;
  const pitch=t=>f*(1-.06*Math.max(0,(t/dur-.75)/.25));
  for(let i=0;i<out.length;i++){
    const t=i/sr, env=Math.max(0,Math.min(1,t/.015,(dur-t)/(dur*.3)));
    ph+=2*Math.PI*pitch(t)/sr;
    out[i]+=env*(.45*Math.sin(ph)+.12*Math.sin(2*ph));
    if(t>=next&&t<dur){ // a pulse of the rasp
      const k=pitch(t);
      for(let j=0;j<sr*.025&&i+j<out.length;j++){const x=j/sr;out[i+j]+=env*(Math.sin(2*Math.PI*k*x)*Math.exp(-x/.009)+.4*Math.sin(4*Math.PI*k*x)*Math.exp(-x/.005)+.12*rnd()*Math.exp(-x/.0015))}
      next=t+(1+.05*rnd())/55;
    }
  }
  let top=0;for(const v of out)top=Math.max(top,Math.abs(v));
  for(let i=0;i<out.length;i++)out[i]*=.8/top;
  return out;
}
function playBuf(ctx,data,at){
  const b=ctx.createBuffer(1,data.length,ctx.sampleRate);b.getChannelData(0).set(data);
  const src=ctx.createBufferSource(), g=ctx.createGain();
  src.buffer=b;g.gain.value=.9;src.connect(g).connect(ctx.destination);src.start(ctx.currentTime+at);
}
function croak(at=0){
  try{const ctx=audioCtx();if(!ctx)return;if(!croak.data||croak.sr!==ctx.sampleRate){croak.data=croakSamples(ctx.sampleRate);croak.sr=ctx.sampleRate}playBuf(ctx,croak.data,at)}catch(e){}
}
function croakNote(at,f,dur){
  try{const ctx=audioCtx();if(!ctx)return;const c=croakNote.c||(croakNote.c={}), key=f+"/"+dur+"/"+ctx.sampleRate;playBuf(ctx,c[key]||(c[key]=croakNoteSamples(ctx.sampleRate,f,dur)),at)}catch(e){}
}
function renderWin(){
  const g=G(), L=S.last||{name:g.gp[g.rem.indexOf(0)]||g.gp[0]}, m=M();
  $("trophy").innerHTML=CROWN+TOAD;
  $("winName").textContent=L.name;
  celebrate(L.name+"|"+g.hist.length);
  $("results").innerHTML=columns(true,g.gp.indexOf(L.name));
  $("undoWinBtn").hidden=!(S.last&&g.hist.length);
  const A=$("againBtn"), B=$("changeBtn");
  B.hidden=false;
  const pm=!m&&PM();
  if(pm){
    const sides=[pm.a,pm.b], other=L.name===pm.a?pm.b:pm.a, hi=Math.max(pm.wa,pm.wb), lo=Math.min(pm.wa,pm.wb);
    B.textContent=g.members?"Change teams":"Change players";B.onclick=()=>{S.stage="setup";render()};
    if(pm.winner){
      $("winLabel").textContent="Match won";
      $("winInfo").textContent=`Beats ${other} ${hi}–${lo} in a best of ${pm.to*2-1}.`;
      A.textContent="Play again";A.onclick=()=>askOrder(sides);
    }else{
      $("winLabel").textContent=`Game ${pm.wa+pm.wb} won`;
      $("winInfo").textContent=`${pmScore(pm)}. Best of ${pm.to*2-1}: first to ${pm.to} games wins.`+(Toads.decider(pm)?" Next game decides it.":"");
      A.textContent=`Start game ${gameNo(pm)}`;A.onclick=()=>{S.last=null;nextPracticeGame(pm)};
    }
    return;
  }
  if(!m&&g.members){
    const [a,b]=g.members[L.name]||[];
    $("winLabel").textContent="Winning team";
    $("winInfo").textContent=`${a} & ${b} hit exactly 31 in round ${g.round}.`;
    A.textContent="Play again";A.onclick=()=>askOrder(S.teams.map(t=>t.name.trim()));
    B.textContent="Change teams";B.onclick=()=>{S.stage="setup";render()};
    return;
  }
  if(!m){
    $("winLabel").textContent="Winner";
    $("winInfo").textContent=`Hit exactly 31 in round ${g.round}.`;
    A.textContent="Play again";A.onclick=()=>askOrder(S.players.slice());
    B.textContent="Change players";B.onclick=()=>{S.stage="setup";render()};
    return;
  }
  const hi=Math.max(m.wa,m.wb), lo=Math.min(m.wa,m.wb);
  if(TOUR().champion){
    $("winLabel").textContent="Tournament champion";
    $("winInfo").textContent=`Won the final ${hi}–${lo}.`;
    A.textContent="See the bracket";A.onclick=goHub;
    B.textContent="New tournament";B.onclick=startTournament;
    if(S.live)B.hidden=true;
  }else if(m.winner&&S.focus.ri<0){
    const q=TOUR().quali, left=q.matches.filter(x=>!x.winner).length;
    $("winLabel").textContent=q.groups?`${Toads.roundName(TOUR(),-1,m)} match won`:"Qualifying match won";
    $("winInfo").textContent=`Beats ${L.name===m.a?m.b:m.a} ${hi}–${lo}. `+(left?`${left} qualifying match${left===1?"":"es"} still to play. ${tname(m.table)} is free.`:(q.all||q.groups?`${q.groups?"The groups are":"Qualifying is"} complete: ${throughText(q)}.`:`Qualifying is complete: the top ${q.K} go into the knockout.`));
    A.textContent="Back to tables";A.onclick=goHub;
    B.hidden=true;
  }else if(m.winner){
    $("winLabel").textContent="Match won";
    $("winInfo").textContent=`Beats ${L.name===m.a?m.b:m.a} ${hi}–${lo} and goes through. ${tname(m.table)} is free.`;
    A.textContent="Back to tables";A.onclick=goHub;
    B.hidden=true;
  }else{
    $("winLabel").textContent=`Game ${m.wa+m.wb} won`;
    $("winInfo").textContent=`${m.a} ${m.wa}–${m.wb} ${m.b}. Best of ${Toads.toWin(m)*2-1}: first to ${Toads.toWin(m)} games wins.`+(Toads.decider(m)?" Next game decides it.":"");
    A.textContent=`Start game ${gameNo(m)}`;A.onclick=()=>{S.last=null;nextMatchGame(m)};
    B.textContent="Back to tables";B.onclick=goHub;
  }
}

// Chalk tally: one bar per win, every fifth bar strikes through the four before it
function tally(n){
  if(!n)return"";
  let out="";
  for(let k=0;k<Math.floor(n/5);k++)out+=`<span class="gate">||||</span>`;
  if(n%5)out+=`<span>${"|".repeat(n%5)}</span>`;
  return `<span class="tally" aria-label="${n} win${n>1?"s":""}">${out}</span>`;
}

// 8 or fewer left: one good turn can finish it, so ring the number in chalk
const ringIf=n=>n>0&&n<=8?`<span class="ring" title="Can win this turn">${n}</span>`:n;

// Chalkboard grid: round numbers once on the left, one column per player
function columns(final,winner,g=G(),wins=matchWins,from=1){
  const P=g.gp, idx=P.map((_,i)=>i);
  const on=i=>final?i===winner:i===g.cur;
  const cell=(i,cls,html)=>`<div class="c ${cls}${on(i)?" on":""}">${html}</div>`;
  const byRound=idx.map(i=>{const m={};g.hist.forEach(h=>{if(h.p===i)m[h.round]=h});return m});
  const maxR=g.hist.reduce((a,h)=>Math.max(a,h.round),0);
  const head=i=>{
    let h=esc(P[i])+tally(wins(P[i]));
    if(g.members){const nx=throwerOf(g,i);h+=`<div class="mem">${g.members[P[i]].map(m=>`<span class="${!final&&m===nx?"next":""}">${esc(m)}</span>`).join(" · ")}</div>`}
    return h;
  };
  let s=`<div class="k"></div>`+idx.map(i=>cell(i,"n",head(i))).join("");
  s+=`<div class="k"></div>`+idx.map(i=>cell(i,"rem",ringIf(g.rem[i]))).join("");
  s+=`<div class="k"></div>`+idx.map(i=>cell(i,"lbl","left")).join("");
  s+=`<div class="k"></div>`+idx.map(i=>cell(i,"barc",`<div class="bar"><i style="width:${(TARGET-g.rem[i])/TARGET*100}%"></i></div>`)).join("");
  for(let r=Math.max(1,from);r<=maxR;r++){
    const f=r===Math.max(1,from)?" first":"";
    s+=`<div class="k${f}">R${r}</div>`+idx.map(i=>{
      const h=byRound[i][r];
      return cell(i,"cell"+f,h?`<div class="row"><span class="sc"><span class="${h.bust?"bust":""}">${h.s}</span>${TOAD}</span><b>${ringIf(h.bust?h.before:h.before-h.s)}</b></div>`:"&nbsp;");
    }).join("");
  }
  if(final){
    s+=`<div class="k" style="border-top:2px solid rgba(236,236,228,.35);padding-top:6px;line-height:1.1">Avg<br>/toad</div>`+idx.map(i=>{
      const {avg}=Toads.sideStats(g,i);
      return cell(i,"avgc",avg!=null?avg.toFixed(2):"–");
    }).join("");
    // Duo: each partner's own points per toad
    if(g.members){
      s+=`<div class="k" style="line-height:1.1;border-top:2px solid rgba(236,236,228,.35);padding-top:6px;align-self:stretch">Each<br>player</div>`+idx.map(i=>cell(i,"pstats",g.members[P[i]].map(name=>{
        const {pts,toads,avg}=Toads.playerStats(g,name);
        return `<div class="pst"><span>${esc(name)}</span><b>${avg!=null?avg.toFixed(2):"–"}</b><small>${pts} pts · ${toads} toad${toads===1?"":"s"}</small></div>`;
      }).join(""))).join("");
    }
  }
  return `<div class="sheet" style="grid-template-columns:auto repeat(${P.length},minmax(68px,1fr))">${s}</div>`;
}

/* ---------- actions ---------- */
function goHub(){S.last=null;S.focus=null;S.ord=null;S.stage="bracket";render()}
function startTournament(){
  S.tour=buildTour(S.players.slice(),S.tables,fmtNow(S.players.length),undefined,qualiPer(S.players.length),freeP(S.players.length),luckyP(S.players.length),topArg(S.players.length),grpArg(S.players.length),gateOn());settle();goHub();
}
// Before every game: one toad each, closest to the hole throws first
function askOrder(players){
  if(players.length<2){beginGame(players);return}
  const m=isTour()?M():null;
  // A match's first game: also choose how many games win the match
  const first=m&&m.wa+m.wb===0&&(!m.game||Toads.freshFirst(m));
  // Practice with two players or two duos: a new match (or game 1 not yet scored) also chooses its length, best of 1 by default
  const pfirst=!isTour()&&players.length===2&&(!PM()||pmFresh()||!!PM().winner);
  const to=first?(Number.isInteger(m.to)?m.to:Toads.defaultToWin(TOUR(),S.focus.ri)):pfirst?(PM()?PM().to:S.pmTo||1):null;
  S.ord={pending:players,order:[],...(to?{to}:{})};S.stage="order";render();
}
function pick(name){
  const o=S.ord;o.order.push(name);
  const left=o.pending.filter(p=>!o.order.includes(p));
  if(left.length===1)o.order.push(left[0]);
  render();
}
function beginGame(order){
  if(S.live){
    const m=M(), to=S.ord&&S.ord.to, r=livePlay({t:"start",ri:S.focus.ri,mi:S.focus.mi,gameId:newId(),order:order.slice(),at:Date.now(),...(to?{to}:{})});
    if(!r.ok){NET.liveNote=`Can't start the game: ${r.error}.`;goHub();return}
    S.ord=null;S.last=null;S.stage="game";$("msg").textContent="";$("quitConfirm").hidden=true;render();return;
  }
  // Two-player matches keep game 1's columns for every game (only who throws first changes)
  const tm=isTour()?M():null, pmNew=!isTour()&&S.ord&&S.ord.to;
  const g=tm&&order.length===2?Toads.matchG(tm.wa+tm.wb===0?null:tm,order):!isTour()&&!pmNew&&PM()&&order.length===2?Toads.matchG(PM(),order):newG(order);
  if(S.mode==="duo"&&!isTour())g.members=Object.fromEntries(S.teams.map(t=>[t.name.trim(),[t.a,t.b]]));
  // Online, Single and Duo games are saved: they get an id, a start time and the venue
  if(NET.on&&!isTour()){g.id=newId();g.started=Date.now();g.venue=S.venue||null}
  if(isTour()){const m=M();if(S.ord&&S.ord.to&&(!m.game||Toads.freshFirst(m)))m.to=S.ord.to;if(m.wa+m.wb===0)m.cols=order.slice();m.game=g}
  else{
    // A practice match starts (or restarts) when its length was just chosen
    if(S.ord&&S.ord.to){const [a,b]=S.ord.pending;S.pmTo=S.ord.to;S.pm=S.ord.to>1?{a,b,wa:0,wb:0,to:S.ord.to,cols:order.slice()}:null}
    else if(order.length!==2)S.pm=null;
    S.g=g;
  }
  S.ord=null;S.last=null;S.stage="game";
  $("msg").textContent="";$("quitConfirm").hidden=true;render();
}
function openMatch(ri,mi){
  S.focus={ri,mi};const m=M();
  if(m.game&&!m.game.done){S.stage="game";$("msg").textContent="";render()}
  else if(S.live&&(!myTable(m.table)||S.live.status==="ended"))goHub();
  else nextMatchGame(m);
}
// A match's next game: the first game and the deciding game ask for the throwing order;
// the games in between swap the previous game's order (no picking)
function nextMatchGame(m){
  const prev=m.game;
  if(gameNo(m)>1&&!Toads.decider(m)&&prev&&prev.done&&prev.gp.length===2){
    const order=Toads.throwOrder(prev).reverse();
    beginGame(order);
    if(S.stage==="game"){$("msg").textContent=`Game ${gameNo(m)}: order swapped, ${order[0]} throws first.`;$("msg").className="msg good"}
    return;
  }
  askOrder([m.a,m.b]);
}

// A practice match's next game: the order swaps, except for the deciding game, which asks again
function nextPracticeGame(pm){
  const prev=S.g;
  if(Toads.decider(pm)||!prev||prev.gp.length!==2){askOrder([pm.a,pm.b]);return}
  const order=Toads.throwOrder(prev).reverse();
  beginGame(order);
  $("msg").textContent=`Game ${gameNo(pm)}: order swapped, ${order[0]} throws first.`;$("msg").className="msg good";
}

// Finishing can need fewer toads than the player had (e.g. 5 with 4 toads: 3 or 4 used).
// Only then ask how many were thrown, so the per-toad average stays right.
function askFinish(s,choices){
  const g=G();
  $("finishQ").textContent=`${throwerOf(g,g.cur)} finishes on ${s}! How many toads did they throw?`;
  $("finishBtns").innerHTML=choices.map(u=>`<button class="primary" data-u="${u}">${u} toad${u===1?"":"s"}</button>`).join("");
  $("finishBtns").dataset.s=s;
  $("pad").hidden=true;$("finishAsk").hidden=false;
}
function closeFinish(){$("pad").hidden=false;$("finishAsk").hidden=true}

// After each turn (not the winning one): a big, short-lived card with who scored what and what is left
let popTimer=null;
function scorePop(t,left){
  const el=$("scorePop");
  el.className="scorepop"+(t.bust?" bust":"");
  el.innerHTML=`<div class="card"><div class="who">${esc(t.who)}${t.team?`<span> for ${esc(t.team)}</span>`:""}</div>`+
    (t.bust?`<div class="big">Bust!</div><div class="rest">stays on <b>${t.before}</b></div>`
      :`<div class="lbl">scored</div><div class="big">${t.s}</div><div class="rest"><b>${left}</b> remaining</div>`)+`</div>`;
  el.hidden=false;
  clearTimeout(popTimer);popTimer=setTimeout(()=>{el.hidden=true},2000);
}
function score(s,used){
  if(S.live)return scoreLive(s,used);
  const g=G(), t=Toads.playTurn(g,s,used);
  if(t.ask){askFinish(s,t.ask);return}
  if(g.id)g.hist[g.hist.length-1].at=Date.now();
  closeFinish();
  const {who,team,before}=t, msg=$("msg");
  if(t.won){finishGame(g.gp[t.p]);return}
  scorePop(t,g.rem[t.p]);
  if(t.bust){msg.textContent=team?`Bust! ${who} goes over, ${team} stays on ${before}.`:`Bust! ${who} stays on ${before}.`;msg.className="msg bad"}
  else{msg.textContent=(s?`${who} scores ${s}`:`${who} scores nothing`)+(team?` for ${team}.`:".");msg.className="msg good"}
  render();
}

// A live table: the same messages, but the change goes through Toads.applyOp and the queue
function scoreLive(s,used){
  const g=G(), last=g.hist.length, r=livePlay({t:"turn",ri:S.focus.ri,mi:S.focus.mi,gameId:g.id,expect:last,id:newId(),s,used,at:Date.now()});
  if(r.ask){askFinish(s,r.ask);return}
  closeFinish();
  const msg=$("msg");
  if(!r.ok){msg.textContent=`That score wasn't taken: ${r.error}.`;msg.className="msg bad";return}
  const {who,before,bust}=r.turn;
  if(r.finished){S.last={name:r.finished.winner};S.stage="win";render();return}
  scorePop(r.turn,G().rem[r.turn.p]);
  msg.textContent=bust?`Bust! ${who} stays on ${before}.`:s?`${who} scores ${s}.`:`${who} scores nothing.`;
  msg.className="msg "+(bust?"bad":"good");
  render();
}

function finishGame(name){
  const g=G();g.done=true;
  const m=M();
  if(m)Toads.recordGameWin(S.tour,m,g,name);
  else{const k=winKey(g,name);S.wins[k]=(S.wins[k]||0)+1}
  const pm=!m&&PM();
  if(pm){if(name===pm.a)pm.wa++;else pm.wb++;pm.winner=pm.wa>=pm.to?pm.a:pm.wb>=pm.to?pm.b:null}
  if(g.id&&!m)ToadsApi.enqueue(Toads.gameRecord(g,{id:g.id,mode:g.members?"duo":"single",venue:g.venue,started:g.started,finished:Date.now()}));
  S.last={name};S.stage="win";render();
}

// Take back the throw that won the game, and the win it gave
function undoWin(){
  const L=S.last, g=G();if(!L||!g)return;
  if(S.live){
    const h=g.hist[g.hist.length-1], r=livePlay({t:"undoWin",ri:S.focus.ri,mi:S.focus.mi,gameId:g.id,expect:g.hist.length,id:h.id});
    if(!r.ok){$("winInfo").textContent=`Can't undo: ${r.error}.`;return}
    S.last=null;S.stage="game";$("msg").textContent=`Undid ${g.gp[h.p]}'s turn.`;$("msg").className="msg";render();return;
  }
  const m=M();
  if(m)Toads.undoGameWin(S.tour,m,L.name);
  else if(S.wins[winKey(g,L.name)])S.wins[winKey(g,L.name)]--;
  const pm=!m&&PM();
  if(pm){if(L.name===pm.a&&pm.wa)pm.wa--;else if(L.name===pm.b&&pm.wb)pm.wb--;pm.winner=null}
  if(g.id)ToadsApi.unqueue(g.id);
  g.done=false;S.last=null;undo();
}

function undo(){
  if(S.live){
    const g=G(), h=g.hist[g.hist.length-1];if(!h)return;
    const r=livePlay({t:"undo",ri:S.focus.ri,mi:S.focus.mi,gameId:g.id,expect:g.hist.length,id:h.id});
    $("msg").textContent=r.ok?`Undid ${g.gp[h.p]}'s turn.`:`Can't undo: ${r.error}.`;$("msg").className="msg"+(r.ok?"":" bad");
    render();return;
  }
  const g=G(), h=Toads.undoTurn(g);if(!h)return;
  S.stage="game";
  $("msg").textContent=`Undid ${g.gp[h.p]}'s turn.`;$("msg").className="msg";
  render();
}

/* ---------- wiring ---------- */
// Practice is Single or Duo (whichever was used last, Single at first)
$("modePractice").addEventListener("click",()=>{if(S.mode==="tournament")S.mode=S.practice==="duo"?"duo":"single";if(S.mode==="duo"&&!S.teams.length&&S.players.length>=2)addTeam();else render()});
$("modeSingle").addEventListener("click",()=>{S.mode=S.practice="single";render()});
$("modeTour").addEventListener("click",()=>{S.mode="tournament";render();if(NET.on)loadLiveList()});
$("fmtQuali").addEventListener("click",()=>{if(powQ(S.players.length))S.qualiPow=true;if(S.tourFormat==="byes"||S.tourFormat==="groups")S.tourFormat=S.qualiAll?"all":"quali";save();render()});
$("fmtByes").addEventListener("click",()=>{if(powQ(S.players.length)){S.qualiPow=false;if(S.tourFormat==="groups")S.tourFormat=S.qualiAll?"all":"quali"}else S.tourFormat="byes";save();render()});
$("fmtGroups").addEventListener("click",()=>{S.tourFormat="groups";save();render()});
const setGrp=(k,v)=>{S.grp={...Toads.groupOpts(S.players.length,S.grp),[k]:v};save();render()};
// On a touch screen a dropdown lets go of focus once picked, before the setup redraws (iPhone scrolling)
$("setup").addEventListener("change",e=>{if(e.target.tagName==="SELECT"&&matchMedia("(pointer:coarse)").matches)e.target.blur()},true);
$("grpSize").addEventListener("change",()=>{S.grpTop=null;setGrp("size",+$("grpSize").value)});
$("grpPick").addEventListener("change",()=>setGrp("pick",$("grpPick").value));
$("grpTop").addEventListener("change",()=>{S.grpTop=+$("grpTop").value;save();render()});
$("grpFix").addEventListener("change",()=>setGrp("fixed",$("grpFix").value==="fixed"));
$("grpDeal").addEventListener("change",()=>setGrp("block",$("grpDeal").value==="block"));
$("grpOne").addEventListener("change",()=>setGrp("one",$("grpOne").checked));
$("meSel").addEventListener("change",()=>{if(S.live){S.live.me=$("meSel").value||null;S.live.meCalled=undefined;save();render()}});
$("soundOn").addEventListener("change",()=>{try{localStorage.setItem("toads31.sound",$("soundOn").checked?"on":"off")}catch(e){}if($("soundOn").checked)croak()});
$("perSel").addEventListener("change",()=>{S.qualiPer=+$("perSel").value;save();render()});
$("topSel").addEventListener("change",()=>{const v=$("topSel").value;S.qualiAll=v==="all";if(!powQ(S.players.length))S.tourFormat=S.qualiAll?"all":"quali";if(!S.qualiAll)S.qualiTop=+v;save();render()});
$("freeSel").addEventListener("change",()=>{S.freeP=$("freeSel").value;render()});
$("drawPrevBody").addEventListener("click",e=>{
  const b=e.target.closest("[data-bye]");if(!b||b.disabled)return;
  const p=b.dataset.bye, L=luckyP(S.players.length);
  S.lucky=L.includes(p)?L.filter(x=>x!==p):L.concat(p);save();render();
});
$("modeDuo").addEventListener("click",()=>{S.mode=S.practice="duo";if(!S.teams.length&&S.players.length>=2)addTeam();else render()});
$("addTeamBtn").addEventListener("click",addTeam);
$("teamList").addEventListener("input",e=>{const t=e.target.closest("input.tname");if(t){S.teams[+t.dataset.t].name=t.value;save();setupStart()}});
$("teamList").addEventListener("change",e=>{const sel=e.target.closest("select[data-slot]");if(sel){S.teams[+sel.dataset.t][sel.dataset.slot]=sel.value||null;render()}});
$("teamList").addEventListener("click",e=>{
  const rm=e.target.closest("button[data-rmt]"), sw=e.target.closest("button[data-swap]");
  if(rm){S.teams.splice(+rm.dataset.rmt,1);render()}
  if(sw){const t=S.teams[+sw.dataset.swap];[t.a,t.b]=[t.b,t.a];render()}
});
$("gateOn").addEventListener("change",()=>{S.gate=$("gateOn").checked;save()});
$("tablesMinus").addEventListener("click",()=>{S.tables=Math.max(1,S.tables-1);render()});
$("tablesPlus").addEventListener("click",()=>{S.tables=Math.min(MAX_TABLES,S.tables+1);render()});
$("addForm").addEventListener("submit",e=>{
  e.preventDefault();let v=$("nameInput").value.trim();
  if(!v)return;
  if(NET.on){const r=findIn(NET.players,v);if(r)v=r.name}
  if(S.players.includes(v)){$("nameInput").select();$("noPlayers").hidden=false;$("noPlayers").textContent=`${v} is already on the list. Use a different name.`;return}
  S.players.push(v);$("nameInput").value="";$("nameInput").focus();render();
});
$("playerList").addEventListener("click",e=>{
  const r=e.target.closest("button[data-reg]");if(r){registerPlayer(S.players[+r.dataset.reg]);return}
  const b=e.target.closest("button[data-i]");if(b){const [nm]=S.players.splice(+b.dataset.i,1);delete S.wins[nm];render()}});
if(NET.on){
  $("regChips").addEventListener("click",e=>{const b=e.target.closest("button[data-add]");if(b&&!S.players.includes(b.dataset.add)){S.players.push(b.dataset.add);$("nameInput").value="";NET.note="";render()}});
  // The A to Z list: a tap adds a player, a second tap takes them out
  $("regList").addEventListener("click",e=>{const b=e.target.closest("button[data-add]");if(!b)return;
    const i=S.players.indexOf(b.dataset.add);
    if(i<0)S.players.push(b.dataset.add);else{S.players.splice(i,1);delete S.wins[b.dataset.add]}
    NET.note="";render()});
  $("regAZ").addEventListener("click",e=>{const b=e.target.closest("button[data-az]");const g=b&&$("regList").querySelector(`[data-l="${b.dataset.az}"]`);
    if(g){const L=$("regList");L.scrollTop+=g.getBoundingClientRect().top-L.getBoundingClientRect().top}});
  $("regSearch").addEventListener("input",()=>renderPicker());
  $("regOpen").addEventListener("click",()=>{NET.pick=true;$("regSearch").value="";render()});
  $("regDone").addEventListener("click",()=>{NET.pick=false;render();$("regOpen").focus()});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&NET.pick&&!wide.matches){NET.pick=false;render()}});
  $("nameInput").addEventListener("input",()=>renderOnline());
  $("venueSelect").addEventListener("change",()=>{S.venue=$("venueSelect").value;save()});
  $("menuBtn").addEventListener("click",openMenu);
  $("menuBack").addEventListener("click",closeMenu);
  const openPlayers=manage=>{S.manage=manage;S.stage="players";$("playersMsg").textContent="";render();loadDirectory();window.scrollTo(0,0)};
  $("menuPlayers").addEventListener("click",()=>openPlayers(false));
  $("menuTours").addEventListener("click",()=>openTours(false));
  $("menuManagePlayers").addEventListener("click",()=>openPlayers(true));
  $("menuManageTours").addEventListener("click",()=>openTours(true));
  $("menuManageVenues").addEventListener("click",()=>{S.stage="venues";NET.armed=null;$("venueMsg").textContent="";render();loadDirectory();window.scrollTo(0,0)});
  $("venuesBack").addEventListener("click",()=>{S.stage="menu";render()});
  $("orgOpen").addEventListener("click",()=>{NET.orgForm=true;render();$("orgPassword").focus()});
  $("liveOrgLink").addEventListener("click",openOrgLogin);
  $("playersBack").addEventListener("click",()=>{S.manage=false;S.stage="menu";render()});
  $("toursBack").addEventListener("click",()=>{S.manage=false;const live=NET.toursFromLive&&S.live;NET.toursFromLive=false;if(live){S.stage="bracket";liveFetch(true)}else S.stage="menu";render()});
  $("toursList").addEventListener("click",e=>{
    const card=e.target.closest("[data-tour]");if(!card)return;
    const id=card.dataset.tour, act=e.target.closest("[data-act]"), yes=e.target.closest("[data-yes]");
    if(e.target.closest("[data-open]")){follow(id);return}
    if(e.target.closest("[data-qrs]")){openPrint(id);return}
    if(e.target.closest("[data-cancel]")){
      // Cancel on a Danger zone question goes back to the Details tab; Close shuts the edit panel
      if(NET.tourAct&&NET.tourAct.kind!=="edit"&&NET.tourAct.back){NET.tourAct={id,kind:"edit",data:NET.tourAct.back,tab:"details"};render();return}
      NET.tourAct=null;NET.editMsg=null;render();return;
    }
    const et=e.target.closest("[data-etab]");if(et){NET.tourAct.tab=et.dataset.etab;NET.editMsg=null;render();return}
    const tb=e.target.closest("[data-tbl]");if(tb){tb.disabled=true;tableAction(id,tb.dataset.tbl,+tb.dataset.k);return}
    const pr=e.target.closest("[data-preg]");if(pr){pr.disabled=true;pr.classList.add("busy");regAction(id,pr.dataset.preg);return}
    const pa=e.target.closest("[data-pact]");if(pa){const c=NET.chg||{};NET.chg=c.name===pa.dataset.name&&c.mode===pa.dataset.pact?null:{name:pa.dataset.name,mode:pa.dataset.pact};NET.editMsg=null;render();return}
    if(e.target.closest("[data-wdgo]")){
      const c=NET.chg;if(!c||!c.name)return;
      e.target.disabled=true;leaveAction(id,c.name);return;
    }
    if(e.target.closest("[data-wdno]")){NET.chg=null;render();return}
    const fo=e.target.closest("[data-fixopen]");if(fo){NET.fixSel=NET.fixSel===fo.dataset.fixopen?null:fo.dataset.fixopen;NET.editMsg=null;render();return}
    if(e.target.closest("[data-replgo]")||e.target.closest("[data-fixgo2]")){
      const fix=!!e.target.closest("[data-fixgo2]"), c=NET.chg, to=card.querySelector("[data-repl]").value.replace(/\s+/g," ").trim();if(!c||!c.name)return;
      if(!to){NET.editMsg={text:fix?"Type the name as it should be spelt.":"Type the name of the player who replaces them.",ok:false};render();return}
      const reg=findIn(NET.players||[],to);
      e.target.disabled=true;replaceAction(id,c.name,reg?reg.name:to,fix);return;
    }
    if(e.target.closest("[data-addgo]")){
      const nm=card.querySelector("[data-addp]").value.replace(/\s+/g," ").trim();
      if(!nm){NET.editMsg={text:"Type the new player's name.",ok:false};render();return}
      const reg=findIn(NET.players||[],nm);
      e.target.disabled=true;addAction(id,reg?reg.name:nm);return;
    }
    const fg=e.target.closest("[data-fixgo]");if(fg){fg.disabled=true;fixAction(id,fg.closest("li"),fg.dataset.fixgo);return}
    if(yes){tourAction(id,yes.dataset.yes,yes);return}
    if(act){NET.toursMsg="";if(act.dataset.act==="edit")startEdit(id);else{const back=NET.tourAct&&NET.tourAct.kind==="edit"?NET.tourAct.data:null;NET.tourAct={id,kind:act.dataset.act,back};render()}}
  });
  // Picking a match to correct shows its two players as the possible winners
  $("toursList").addEventListener("change",e=>{
    const card=e.target.closest("[data-tour]");if(!card)return;
    if(e.target.matches("[data-first]")){e.target.disabled=true;tableAction(card.dataset.tour,"first",0,+e.target.value);return}
    if(e.target.matches("[data-tname]")){const k=+e.target.dataset.tname, v=e.target.value.replace(/\s+/g," ").trim(), d=NET.tourAct&&NET.tourAct.data;if(d&&v!==((d.tour.names||{})[k]||""))tableAction(card.dataset.tour,"name",k,v)}
  });
  // Typing: keep what's typed (the list redraws), and show what Replace or Add will do
  $("toursList").addEventListener("input",e=>{
    if(e.target.matches("[data-repl]")&&NET.chg){
      NET.chg.to=e.target.value;const h=e.target.closest(".ppanel").querySelector(".hint"), to=e.target.value.trim(), from=NET.chg.name;
      if(h)h.textContent=to?`${to} will play ${from}'s matches still to come. Results so far stay under ${from}.`:"Replace: someone else plays from now on. Fix spelling: same person, name corrected everywhere.";
    }
    if(e.target.matches("[data-addp]")){const had=!!NET.addName;NET.addName=e.target.value;if(had!==!!e.target.value)keepFocus(e.target)}
  });
  $("toursList").addEventListener("submit",e=>{const f=e.target.closest("form[data-edit]");if(f){e.preventDefault();saveEdit(f)}});
  $("wipeBtn").addEventListener("click",()=>{$("wipeConfirm").hidden=false;$("wipeInput").value="";render();$("wipeInput").focus()});
  $("wipeInput").addEventListener("input",()=>{$("wipeYes").disabled=$("wipeInput").value.trim()!=="DELETE"});
  $("wipeNo").addEventListener("click",()=>{$("wipeConfirm").hidden=true});
  $("wipeYes").addEventListener("click",async()=>{
    $("wipeYes").disabled=true;$("orgMsg").textContent="Deleting…";$("orgMsg").className="msg";
    const r=await ToadsApi.gamesDelete("/games?confirm=all");
    $("wipeConfirm").hidden=true;$("wipeInput").value="";
    $("orgMsg").textContent=r.deleted!=null?`Deleted ${r.deleted} saved game${r.deleted===1?"":"s"}.`:failMsg(r,"delete the games");
    $("orgMsg").className="msg "+(r.deleted!=null?"good":"bad");NET.statsKey=null;render();
  });
  $("statsBody").addEventListener("click",async e=>{
    if(e.target.closest("#allGamesBtn")){NET.allGames=!NET.allGames;render();return}
    const b=e.target.closest("[data-delgame]");if(!b)return;
    const id=b.dataset.delgame;
    if(NET.armed!=="game:"+id){NET.armed="game:"+id;render();return}
    NET.armed=null;
    const r=await ToadsApi.gamesDelete("/games/"+encodeURIComponent(id));
    NET.statsNote=r.deleted!=null?"Game deleted.":null;
    if(r.deleted!=null)reloadStats();else{$("statsMsg").textContent=failMsg(r,"delete the game");$("statsMsg").className="msg bad"}
  });
  $("deleteGamesBtn").addEventListener("click",()=>{
    const d=NET.stats,p=d&&d.player;if(!p)return;
    confirmStats(`Delete all of ${p.name}'s saved games? They also leave the stats of everyone who played in them. ${p.name} stays on the list. This can't be undone.`,async()=>{
      const r=await ToadsApi.gamesDelete(`/players/${encodeURIComponent(p.id)}/games`);
      if(r.deleted!=null){NET.statsNote=`Deleted ${r.deleted} game${r.deleted===1?"":"s"}.`;reloadStats()}
      else{$("statsMsg").textContent=failMsg(r,"delete the games");$("statsMsg").className="msg bad"}
    });
  });
  $("statsBack").addEventListener("click",()=>{S.stage="players";NET.armed=null;render()});
  $("dirList").addEventListener("click",e=>{const b=e.target.closest("button[data-stats]");if(b)showPlayer(b.dataset.stats)});
  $("statsVenue").addEventListener("change",()=>{S.statsVenue=$("statsVenue").value;reloadStats()});
  $("orgLogin").addEventListener("submit",async e=>{
    e.preventDefault();const pw=$("orgPassword").value;if(!pw)return;
    const r=await ToadsApi.login(pw);
    $("orgMsg").textContent=r.ok?"Logged in.":r.offline?"No signal. Try again in a moment.":r.error==="wrong password"?"Wrong password.":`Can't log in: ${r.error}.`;
    $("orgMsg").className="msg "+(r.ok?"good":"bad");
    if(r.ok){$("orgPassword").value="";NET.orgForm=false}
    render();
  });
  $("orgLogout").addEventListener("click",()=>{ToadsApi.logout();NET.orgForm=false;$("orgMsg").textContent="Logged out.";$("orgMsg").className="msg";render()});
  $("venueAddForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const name=$("venueAddName").value.replace(/\s+/g," ").trim();if(!name)return;
    const r=await ToadsApi.add("venues",{name});
    if(r.item&&r.created){$("venueAddName").value="";$("venueMsg").textContent=`Added ${r.item.name}.`;$("venueMsg").className="msg good";await loadDirectory()}
    else{$("venueMsg").textContent=r.item?`${r.item.name} is already on the list.`:failMsg(r,"add it");$("venueMsg").className="msg bad";render()}
  });
  $("venueAdmin").addEventListener("click",async e=>{
    const li=e.target.closest("li[data-venue]");if(!li)return;
    const id=li.dataset.venue, v=NET.venues.find(x=>x.id===id);if(!v)return;
    if(e.target.closest("[data-vqr]")){openVenuePrint(v);return}
    if(e.target.closest("[data-vsave]")){
      const r=await ToadsApi.tidy("PATCH","venues",id,{name:li.querySelector("input").value});
      if(tidyResult(r,`Saved ${r.item&&r.item.name}.`,"venueMsg")){if(S.venue===v.name)S.venue=r.item.name;await loadDirectory()}
    }
    if(e.target.closest("[data-vdel]")){
      if(NET.armed!=="venue:"+id){NET.armed="venue:"+id;render();return}
      NET.armed=null;
      const r=await ToadsApi.tidy("DELETE","venues",id);
      if(tidyResult(r,`Deleted ${v.name}.`,"venueMsg"))await loadDirectory();else render();
    }
  });
  $("renameForm").addEventListener("submit",async e=>{
    e.preventDefault();const d=NET.stats,p=d&&d.player;if(!p)return;
    const r=await ToadsApi.tidy("PATCH","players",p.id,{name:$("renameInput").value});
    if(tidyResult(r,`Renamed to ${r.item&&r.item.name}.`,"statsMsg")){renamePlayer(p.name,r.item.name);NET.renameFor=null;NET.statsNote=`Renamed to ${r.item.name}.`;await loadDirectory();reloadStats()}
  });
  $("mergeBtn").addEventListener("click",()=>{
    const d=NET.stats,p=d&&d.player,into=NET.players.find(x=>x.id===$("mergeInto").value);if(!p||!into)return;
    confirmStats(`Merge ${p.name} into ${into.name}? ${p.name}'s games move to ${into.name} and ${p.name} is removed from the list.`,async()=>{
      const r=await ToadsApi.tidy("POST","players",p.id,{into:into.id},"/merge");
      if(tidyResult(r,"",  "statsMsg")){renamePlayer(p.name,into.name);await loadDirectory();showPlayer(into.id);NET.statsNote=`Merged ${p.name} into ${into.name} (${r.moved} game${r.moved===1?"":"s"} moved).`;render()}
    });
  });
  $("deletePlayerBtn").addEventListener("click",()=>{
    const d=NET.stats,p=d&&d.player;if(!p)return;
    confirmStats(`Delete ${p.name} and their stats? Saved games keep the name, like a guest's. This can't be undone.`,async()=>{
      const r=await ToadsApi.tidy("DELETE","players",p.id);
      if(tidyResult(r,"","statsMsg")){await loadDirectory();S.stage="players";$("playersMsg").textContent=`Deleted ${p.name}.`;$("playersMsg").className="msg good";render()}
    });
  });
  $("liveList").addEventListener("click",e=>{const b=e.target.closest("button[data-follow]");if(b)follow(b.dataset.follow)});
  $("liveOn").addEventListener("change",()=>{S.liveOn=$("liveOn").checked;NET.liveMsg="";render()});
  $("liveFirst").addEventListener("change",()=>{S.liveFirst=+$("liveFirst").value||1;save();render()});
  $("vtPick").addEventListener("click",e=>{const b=e.target.closest("[data-vtpick]");if(b)openVtTable(b.dataset.vtpick,+b.dataset.k)});
  $("liveLeave").addEventListener("click",leaveLive);
  $("liveShareBtn").addEventListener("click",()=>{NET.shareOpen=!NET.shareOpen;render()});
  $("liveCopy").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("liveLink").value);NET.liveNote="Link copied."}catch(e){$("liveLink").select();NET.liveNote="Select the link and copy it."}render()});
  $("liveEnd").addEventListener("click",()=>{$("liveEndConfirm").hidden=false});
  // Organiser: straight to this tournament's Edit (change a player, tables, results)
  $("onlyAll").addEventListener("click",()=>{if(!S.live)return;S.live.only=null;setHash(S.live.id);render()});
  $("printBack").addEventListener("click",()=>{const P=NET.print||{};NET.print=null;S.stage=P.from||(P.venue?"venues":"tours");render()});
  // Setting up a live tournament: print the pub's permanent table codes straight away (players not needed yet)
  $("liveQrs").addEventListener("click",()=>{
    const v=S.venue&&findIn(NET.venues||[],S.venue);
    if(!v){NET.liveMsg="Pick the venue first: the table codes belong to the pub.";render();return}
    NET.liveMsg="";openVenuePrint(v,(S.liveFirst||1)+S.tables-1,"setup");
  });
  $("printTables").addEventListener("input",()=>{const n=Math.round(+$("printTables").value);if(NET.print&&NET.print.venue&&n>=1&&n<=MAX_TABLES){NET.print.n=NET.printN=n;render()}});
  $("printGo").addEventListener("click",()=>window.print());
  $("liveEdit").addEventListener("click",()=>{const id=S.live&&S.live.id;if(!id)return;openTours(true);NET.toursFromLive=true;startEdit(id,"players")});
  $("liveEndNo").addEventListener("click",()=>{$("liveEndConfirm").hidden=true});
  $("liveEndYes").addEventListener("click",()=>{$("liveEndConfirm").hidden=true;endLive()});
  $("tableCards").addEventListener("click",e=>{
    if(!S.live)return;
    const c=e.target.closest("[data-claim]"),t=e.target.closest("[data-takeover]"),r=e.target.closest("[data-release]");
    if(c)claimTable(+c.dataset.claim,!!c.dataset.take);
    if(t)claimTable(+t.dataset.takeover,true);
    if(r)releaseTable(+r.dataset.release);
  });
  $("statsConfirmNo").addEventListener("click",()=>{$("statsConfirm").hidden=true;NET.onConfirm=null});
  $("statsConfirmYes").addEventListener("click",()=>{$("statsConfirm").hidden=true;const f=NET.onConfirm;NET.onConfirm=null;if(f)f()});
}
$("shuffleBtn").addEventListener("click",()=>{const a=S.players;for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}S.lucky=null;render()});
$("startBtn").addEventListener("click",()=>S.mode==="tournament"?(liveCreating()?createLive():startTournament()):(S.tour=null,S.pm=null,S.pmTo=null,askOrder(S.mode==="duo"?S.teams.map(t=>t.name.trim()):S.players.slice())));
$("pickGrid").addEventListener("click",e=>{const b=e.target.closest("button[data-p]");if(!b)return;
  const o=S.ord;if(o.pending.length===2){o.order=[b.dataset.p,o.pending.find(p=>p!==b.dataset.p)];render();return}
  pick(b.dataset.p)});
$("orderReset").addEventListener("click",()=>{S.ord.order=[];render()});
$("toWinBtns").addEventListener("click",e=>{const b=e.target.closest("[data-to]");if(b&&S.ord){S.ord.to=+b.dataset.to;render()}});
$("orderGo").addEventListener("click",()=>beginGame(S.ord.order.slice()));
$("orderBack").addEventListener("click",()=>isTour()?goHub():(S.stage="setup",render()));
$("tableCards").addEventListener("click",e=>{const b=e.target.closest("button[data-ri]");if(b)openMatch(+b.dataset.ri,+b.dataset.mi)});
$("holdPanel").addEventListener("change",e=>{const s=e.target.closest("[data-holdsel]");if(s){NET.holdPick={...(NET.holdPick||{}),[s.dataset.holdsel]:s.value}}});
$("holdPanel").addEventListener("click",e=>{
  const t=TOUR(), i=e.target.closest("[data-holdin]"), o=e.target.closest("[data-holdout]"), c=e.target.closest("[data-carry]");
  if(i){const mi=+i.dataset.holdin, name=(NET.holdPick||{})[mi]||$("holdPanel").querySelector(`[data-holdsel="${mi}"]`).value;if(!name)return;
    const by=t.rounds[0][mi].a;holdAction({backIn:{name,mi}},`${name} takes ${by}'s bye and plays ${by} next.`)}
  if(o){const mi=+o.dataset.holdout, m=t.rounds[0][mi];holdAction({backOut:mi},`${m.b} is out again; ${m.a} has the bye back.`)}
  if(c){const w=Toads.waitRound(t);holdAction({carryOn:true},`${roundName(w==null?1:w)} can start now.`)}
  if(e.target.closest("[data-ungate]"))holdAction({gate:false},"Rounds now start on their own.");
});
$("quali").addEventListener("click",e=>{if(e.target.closest("#qualiToggle")){S.qualiCollapsed=!S.qualiCollapsed;render()}});
$("nextToggle").addEventListener("click",()=>{S.nextOpen=!S.nextOpen;render()});
$("tablesToggle").addEventListener("click",()=>{S.tablesCollapsed=!S.tablesCollapsed;render()});
$("endTourBtn").addEventListener("click",()=>{$("endTourConfirm").hidden=false});
$("endTourNo").addEventListener("click",()=>{$("endTourConfirm").hidden=true});
$("endTourYes").addEventListener("click",()=>{S.tour=null;S.stage="setup";render()});
$("champNew").addEventListener("click",startTournament);
$("tvPrevBtn").addEventListener("click",previewTV);
// The TV screen: also shown offline as a preview from the setup
$("tvNow").addEventListener("click",e=>{const b=e.target.closest("[data-call]");if(b)tvCallTable(+b.dataset.call)});
$("tvSound").addEventListener("click",tvSoundOn);
$("tvSwitch").addEventListener("click",()=>{if(!TV)return;const q=TOUR().quali;if(q&&q.groups&&!Toads.qualiDone(TOUR()))TV.showKo=!TV.showKo;else TV.showQuali=!TV.showQuali;render()});
$("tvExit").addEventListener("click",()=>{if(TV&&TV.preview){closeTV();return}try{history.replaceState(null,"",location.pathname+location.search)}catch(e){}closeTV()});
window.addEventListener("resize",()=>{if(TV)fitTV()});
$("champChange").addEventListener("click",()=>{if(S.live){leaveLive();return}S.tour=null;S.stage="setup";render()});
// A short pause after each score or undo, so a double tap can't score twice by mistake
const TAP_PAUSE=900;let tapUntil=0,tapTimer=null;
function tapGate(){
  if(Date.now()<tapUntil)return false;
  tapUntil=Date.now()+TAP_PAUSE;document.body.classList.add("tapwait");
  clearTimeout(tapTimer);tapTimer=setTimeout(()=>document.body.classList.remove("tapwait"),TAP_PAUSE);
  return true;
}
$("pad").addEventListener("click",e=>{const b=e.target.closest("button[data-s]");if(b&&tapGate())score(+b.dataset.s)});
$("finishBtns").addEventListener("click",e=>{const b=e.target.closest("button[data-u]");if(b)score(+$("finishBtns").dataset.s,+b.dataset.u)});
$("finishCancel").addEventListener("click",closeFinish);
$("scorePop").addEventListener("click",()=>{clearTimeout(popTimer);$("scorePop").hidden=true});
$("undoBtn").addEventListener("click",()=>{if(!tapGate())return;closeFinish();undo()});
$("lenBtn").addEventListener("click",()=>{const m=M();if(Toads.freshFirst(m)){closeFinish();askOrder([m.a,m.b])}else if(pmFresh()){closeFinish();askOrder([S.pm.a,S.pm.b])}});
$("undoWinBtn").addEventListener("click",undoWin);
// In a tournament, leaving a game keeps it on its table to carry on later
$("quitBtn").addEventListener("click",()=>{if(M())goHub();else $("quitConfirm").hidden=false});
// The toad table and title in the header take you home from anywhere: the tournament screen
// during a tournament, otherwise the start screen. A game still being played asks first.
function goHome(){
  if(TV)return;
  if(S.stage==="game"&&G()&&!G().done&&!M()){$("quitConfirm").hidden=false;$("quitConfirm").scrollIntoView({block:"center",behavior:"smooth"});return}
  if(isTour())goHub();else{S.focus=null;S.ord=null;S.stage="setup";render()}
  window.scrollTo(0,0);
}
for(const id of["homeLogo","homeTitle"]){
  $(id).addEventListener("click",goHome);
  $(id).addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();goHome()}});
}
$("quitNo").addEventListener("click",()=>{$("quitConfirm").hidden=true});
$("quitYes").addEventListener("click",()=>{$("quitConfirm").hidden=true;S.stage="setup";render()});

/* ---------- start, upgrading anything saved by older versions ---------- */
load();
if(!S.wins||typeof S.wins!=="object")S.wins={};
if(!S.g&&Array.isArray(S.gp)&&S.gp.length)S.g={gp:S.gp,rem:S.rem,cur:S.cur||0,hist:S.hist||[],round:S.round||1,done:S.stage==="win"};
for(const k of["gp","rem","cur","hist","round","pending","order"])delete S[k];
if(!Array.isArray(S.teams))S.teams=[];
if(!["tournament","duo"].includes(S.mode))S.mode="single";
if(!(S.tables>=1))S.tables=1;
if(S.tour&&S.tour.v!==2)S.tour=null;
if(S.live&&(!NET.on||!S.live.tour||!S.live.mine))S.live=null;
if(S.live&&S.stage==="setup")S.stage="bracket";
if(S.mode==="tournament"||S.live){
  if(!isTour())S.stage="setup";
  else if(["game","win","order"].includes(S.stage)&&!M())S.stage="bracket";
}
if(["game","win"].includes(S.stage)&&!G())S.stage="setup";
if(S.stage==="order"&&!S.ord)S.stage=isTour()?"bracket":"setup";
if(MENU_STAGES.includes(S.stage)&&(!NET.on||(S.stage==="stats"&&!S.statsId)))S.stage="setup";
if(S.stage==="tours")loadTours();
// The build number at the end of the version line, so anyone can tell which copy of the page they have
{const b=document.querySelector('meta[name="toads-build"]');if(b&&b.content!=="dev")$("verLine").textContent+=` · build ${b.content.split("-")[0]}`}
render();
if(NET.on){
  loadDirectory();
  loadLiveList();
  // A tournament link (#t-<code>) opens that tournament; #tv-<code> turns this page into its TV screen
  const openHash=()=>{
    const tv=/^#tv-([A-Z0-9]{6})$/i.exec(location.hash), sv=/^#sv-([A-Z0-9]{6})$/i.exec(location.hash), vt=/^#vt-([A-Za-z0-9-]{1,80})-(\d{1,2})$/.exec(location.hash);
    if(vt){if(TV)closeTV();if(SV)closeSV();openVenueTable(vt[1],+vt[2]-1);return}
    if(tv){if(SV)closeSV();if(!TV||TV.id!==tv[1].toUpperCase())openTV(tv[1].toUpperCase());return}
    if(sv){if(TV)closeTV();if(!SV||SV.code!==sv[1].toUpperCase())openSV(sv[1].toUpperCase());return}
    if(TV)closeTV();
    if(SV)closeSV();
    const id=liveHash(), k=hashTable();
    if(id&&(!S.live||S.live.id!==id))follow(id,k);
    // A table code always lands on that table's screen, even when this phone already follows it on that table:
    // the page remembers the last screen (menu, stats, another table's game…), which must not win over the scan.
    // Only a game this phone is scoring at that same table stays open, so a reload doesn't throw a scorer out.
    else if(id&&(S.live.only!==k||k!=null&&!scoringAt(k))){S.live.only=k;goHub()}
  };
  openHash();window.addEventListener("hashchange",openHash);
  // Show the followed tournament in the address, but never over a pub table code (#vt-) still being looked up:
  // the update check can reload the page with this address, and the scan would then open the whole tournament
  if(S.live&&!TV&&!SV&&!/^#(t|vt|tv|sv)-/i.test(location.hash))setHash(S.live.id);
  // Voices load in the background in some browsers: ask early so the first call has them
  try{window.speechSynthesis&&window.speechSynthesis.getVoices()}catch(e){}
  $("svExit").addEventListener("click",()=>{try{history.replaceState(null,"",location.pathname+location.search)}catch(e){}closeSV()});
  document.addEventListener("visibilitychange",()=>{if(SV&&document.visibilityState==="visible"){keepAwake();svFetch()}});
  window.addEventListener("resize",()=>{if(SV)fitSV()});
  // Type a code on a TV: a practice game's big screen (#sv-) or a tournament's TV screen (#tv-)
  $("codeForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const c=$("codeInput").value.toUpperCase().replace(/[^A-Z0-9]/g,""), note=t=>{$("codeMsg").textContent=t;$("codeMsg").className="msg"+(t?" bad":"")};
    if(c.length!==6){note("A code has 6 letters and numbers.");return}
    note("");$("codeMsg").textContent="Looking for it…";
    const s=await ToadsApi.screen("GET",c);
    if(s.status===200){$("codeInput").value="";location.hash="#sv-"+c;return}
    const t=await ToadsApi.tour("GET","/"+c);
    if(t.status===200){$("codeInput").value="";location.hash="#tv-"+c;return}
    note(s.offline&&t.offline?"No signal. Try again in a moment.":"No game or tournament with that code. Check it on the phone.");
  });
  $("screenBtn").addEventListener("click",()=>{if(!S.screen){S.screen={code:randCode(6),key:randCode(24)};screenSent=null}S.screenOpen=true;render()});
  $("screenClose").addEventListener("click",()=>{S.screenOpen=false;render()});
  $("screenStop").addEventListener("click",()=>{S.screen=null;S.screenOpen=false;screenSent=null;render()});
  $("screenCopy").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("screenLink").value);$("screenNote").textContent="Link copied."}catch(e){$("screenLink").select();$("screenNote").textContent="Select the link and copy it."}});
  document.addEventListener("visibilitychange",()=>{if(TV&&document.visibilityState==="visible"){keepAwake();tvFetch(false)}else gameAwake()});
  setInterval(()=>{if(S.live&&document.visibilityState==="visible"){if(S.live.queue.length)liveFlush();else liveFetch(false)}},LIVE_POLL);
  document.addEventListener("visibilitychange",()=>{if(S.live&&document.visibilityState==="visible")liveFlush()});
  window.addEventListener("online",()=>{if(S.live)liveFlush()});
  if(S.live)liveFlush();
  window.addEventListener("online",syncGames);
  setInterval(()=>{if(ToadsApi.queued().length)syncGames();else syncNote()},30000);
}
