// Runs the page script in a minimal DOM stub and checks the optimizer logic.
// Usage: node test/unit.test.js
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
class Element {
 constructor(value = '') {
  this.value = value;
  this.children = [];
  this.events = {};
  this.classList = {toggle() {}, contains: c => (this.className || '').split(' ').includes(c)};
  this.validity = {valid:true};
 }
 get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); }
 add(option) { if (!this.children.length) this.value = option.value; this.append(option); }
 append(...children) { this.children.push(...children); }
 replaceChildren(...children) { this.children = children; }
 addEventListener(event, callback) { this.events[event] = callback; }
 insertCell() { const e = new Element(); this.append(e); return e; }
 insertRow() { return this.insertCell(); }
 createTHead() { return this.insertCell(); }
 createTBody() { return this.insertCell(); }
 setAttribute() {}
 after(e) { this.next = e; }
 get nextElementSibling() { return this.next || null; }
 get lastChild() { return this.children[this.children.length - 1]; }
 get firstChild() { return this.children[0]; }
 get childNodes() { return this.children; }
}
const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([,id])=>[id,new Element()]));
elements.get('rp').value = '358';
const storage = new Map();
const context = {assert, RISim:require('../sim.js'), Option:class {constructor(text,value){this.text=text;this.value=value;}}, document:{getElementById:id=>elements.get(id),createElement:()=>new Element()}, localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}};
vm.runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1] + `
assert.equal(el('all').children.length,10);
assert.match(el('build').value,/204 \\/ 154/);
assert.equal(parseScore('1.24e5000'),5000+Math.log10(1.24));
assert.equal(parseScore('e1e15'),1e15);
assert.equal(parseScore('e245,810'),245810);
assert.equal(parseScore('0'),null);
el('score').value = 'e10000';
el('scoreForm').onsubmit({preventDefault(){}});
assert.match(el('status').textContent,/Measured/);
assert.equal(data['358/1/1'].trials[0].log,10000);
el('undo').onclick();
assert.match(el('status').textContent,/Model seed/);
el('ec').value=7;
el('ec').events.input();
assert.match(el('build').value,/358 unspent/);
assert.equal(el('scoreForm').hidden,true);
el('ec').value=4;
el('difficulty').value=5;
el('difficulty').events.input();
assert.match(el('handicap').textContent,/÷50/);
assert.match(el('build').value,/0 \\/ 358/);
el('rp').value='-1';
el('rp').events.input();
assert.equal(el('settingsError').hidden,false);
el('rp').value='0';
el('rp').events.input();
assert.match(el('status').textContent,/zero budget/);
// Minerals tab: nothing before an import; a save without Minerals shows the default state, a report renders
renderMin();
assert.match(el('minInfo').textContent,/Import your save/);
imported = {at:1, profile:RISim.profileFromSave({}), settings:{}};
assert.equal(Number(el('farmCap').value), RISim.EP_HORIZON);
assert.match(nextActionCore({action:{kind:'farm',farm:null}}), /24 h/);
data[farmKey()] = {farm:{best:{time:RISim.EP_HORIZON,rateL:10,epL:15,rp:Array(6).fill(0)},pick:null}};
renderFarm();
assert.equal(el('farmStatus').textContent, 'Simulated');
assert.equal(farmRates()[0].cap, RISim.EP_HORIZON);
delete data[farmKey()];
renderMin();
assert.equal(el('minStatus').textContent,'Locked');
assert.equal(el('minUpgB').children.length,15);
assert.equal(el('minPolB').children.length,5);
el('minLevel').value='auto'; el('minMerge').value='manual'; el('minLen').value='3600';
data[minKey()] = {min:RISim.mineralsReport({...imported.profile, attacks:{...imported.profile.attacks, gold:130}, minerals:{...imported.profile.minerals, vpL:8, ppL:1}}, {len:3600})};
renderMin();
const minText = el('minOut').children.map(c=>c.textContent||'').join(' ');
assert.match(minText,/Buy next: a Polish level of Sword for 1 PP/);
assert.match(minText,/Polish needs a best mineral level of 30/);
delete data[minKey()];
// Elements tab: locked preview for a save without Elements, the four trees listed, an advisor report renders
renderElem();
assert.equal(el('elemStatus').textContent,'Locked');
assert.equal(el('elemB').children.length,4);
assert.equal(el('elemTreeB').children.length,44);
assert.match(el('elemNow').textContent||el('elemNow').children.map(c=>c.textContent).join(' '),/Generating now: nothing/);
const ep = {...imported.profile, currency:[7,7,1e13], elements:{...imported.profile.elements, infsL:1000, amountL:[-Infinity,0,-Infinity,-Infinity]}, minerals:{...imported.profile.minerals, nodes:imported.profile.minerals.nodes.map((v,i)=>i===54?1:v)}};
imported = {...imported, profile:ep};
data[elemKey()] = {elem:JSON.parse(JSON.stringify(RISim.elementsReport(ep)))};
renderElem();
assert.equal(el('elemStatus').textContent,'Unlocked');
const elemText = el('elemOut').children.map(c=>c.textContent||'').join(' ');
assert.match(elemText,/Generate now: Earth. After buying Earth node 1, its next node, Earth node 2/);
assert.match(elemText,/Buy next: Earth node 1 for 0.1 Earth \\(element generation ×3.162\\)/);
assert.match(el('elemTreeB').children[11].children[1].textContent,/Affordable/);
delete data[elemKey()];
// Tarot tab: locked preview for a save without Tarot, every table listed, the draw calculator and an advisor report render
imported = {at:2, profile:RISim.profileFromSave({}), settings:{}};
renderTarot();
assert.equal(el('tarotStatus').textContent,'Locked');
assert.equal(el('tarotResB').children.length,4);
assert.equal(el('tarotCardsB').children.length,56);
assert.equal(el('tarotArcB').children.length,22);
assert.equal(el('tarotUpgB').children.length,38);
assert.equal(el('tarotArtB').children.length,4);
assert.equal(el('tarotPartsB').children.length,38);
assert.equal(el('tarotChalB').children.length,78);
assert.match(el('tarotDrawOut').children[0].textContent,/Enter a number of draws/);
el('tarotDraws').value='10'; el('tarotBatch').value='0';
renderTarot();
assert.match(el('tarotDrawOut').children[0].textContent,/10 draws in one draw/);
assert.equal(el('tarotCardsB').children[0].children[5].textContent,'10');
const tp = RISim.profileFromSave({tarot:{swords:'1e7', wands:'1e7', pentacles:'1e7', cups:'1e5', cards:{suitSword:{cards:[{level:'100'}]}, suitWand:{cards:[{level:'100'}]}, suitPentacle:{cards:[{level:'100'}]}, suitCup:{cards:[{level:'100'}]}}},
 minerals:{refineNodes:{69:{level:1}}}, unlockedAch:[389], gameSpeedBonus:'1e10'});
imported = {at:3, profile:tp, settings:{}};
data[tarotKey()] = {tarot:JSON.parse(JSON.stringify(RISim.tarotReport(tp)))};
renderTarot();
assert.equal(el('tarotStatus').textContent,'Unlocked');
const tarotText = el('tarotOut').children.map(c=>c.textContent||'').join(' ');
assert.match(tarotText,/Buy next: Sword upgrade 1 \\(level 1\\) for e6 swords \\(tarot resources per second ×1\\.023\\)/);
assert.match(tarotText,/Save for: Cup upgrade 1/);
assert.match(el('tarotUpgB').children[0].children[5].textContent,/Affordable/);
delete data[tarotKey()];
// Plague tab: locked preview (no reticulum: stats 0.01), every table listed; a simulated report with the starter reticulum names the best stage
imported = {at:4, profile:RISim.profileFromSave({}), settings:{}};
renderPlague();
assert.equal(el('plStatus').textContent,'Locked');
assert.equal(el('plStatB').children.length,6);
assert.equal(el('plStageB').children.length,61);
assert.equal(el('plChanceB').children.length,8);
assert.equal(el('plUpgB').children.length,7);
assert.equal(el('plInvB').children.length,0);
assert.match(el('plOut').children[0].textContent,/Simulate every stage/);
const pp = RISim.profileFromSave({minerals:{refineNodes:{102:{level:1}}}, plague:{virus:{equipedId:0}, endoInventory:[{type:'Strain', rarity:'D', level:'0', spreadPower:'0.05', infectivity:'0.1', stealth:'0.1', essence:'0.1'}]}});
imported = {at:5, profile:pp, settings:{}};
renderPlague();
assert.equal(el('plStatus').textContent,'Unlocked');
assert.equal(el('plInvB').children.length,1);
data[plKey()] = {plague:JSON.parse(JSON.stringify(RISim.plagueReport(pp, {maxTime:86400})))};
renderPlague();
assert.match(el('plOut').children[0].textContent,/Best stage to farm: Houses 1, cleared in 2 min 49 s/);
assert.match(el('plStageB').children[0].children[6].textContent,/2 min 49 s/);
assert.match(el('plStageB').children[59].children[6].textContent,/cannot win/);
delete data[plKey()];
// Singularity tab: locked preview with every table listed; a planned save at 12 Singularities with an entered gain
imported = {at:6, profile:RISim.profileFromSave({}), settings:{}};
renderSing();
assert.equal(el('sgStatus').textContent,'Locked');
assert.match(el('sgInfo').textContent,/not unlocked in this save/);
assert.equal(el('sgMileB').children.length,32);
assert.equal(el('sgEffB').children.length,18);
assert.equal(el('sgTreeB').children.length,13);
assert.equal(el('sgZStatB').children.length,12);
assert.match(el('sgNow').children[1].textContent,/first one needs no atoms/);
assert.match(el('sgOut').children[0].textContent,/Plan my Singularities/);
const sgMs = n => [1,2,3,5,8,10,16,20,32,64,100,128,160].map(q => ({reached: q <= n}));
const sgp = RISim.profileFromSave({minerals:{refineNodes:{120:{level:1}}}, singularity:{singularity:'12', singMult:'1e30', atoms:'e200', singMilestonesSingularity:sgMs(12), treeNodes:{0:{level:3}}}});
imported = {at:7, profile:sgp, settings:{}};
el('sgGain').value = '1e25';
renderSing();
assert.equal(el('sgStatus').textContent,'Unlocked');
assert.match(el('sgNow').children[1].textContent,/Atom gain: ×1\\.629 per Singularity second .*penalties \\^1\\/2 \\^1\\/1\\.2 \\^1\\/1\\.18/);
assert.match(el('sgNow').children[3].textContent,/Singularity 13 needs e360 atoms; Singularizing below that only adds to the multiplier/);
assert.match(el('sgTreeB').children[0].children[8].textContent,/Available/);
data[sgKey()] = {sing:JSON.parse(JSON.stringify(RISim.singularityReport(sgp, {gainL:25})))};
renderSing();
const sgText = el('sgOut').children.map(c=>c.textContent||'').join(' ');
assert.match(sgText,/Fastest way to Singularity 13: keep growing to e360 atoms and Singularize then, in /);
assert.match(sgText,/Gain now: \\+e25 \\(your input\\)/);
assert.match(el('sgEventB').children[0].children[1].textContent,/atoms milestone 6/);
assert.ok(el('sgEventB').children.some(r => /requirement for Singularity 13/.test(r.children[1].textContent)));
delete data[sgKey()]; el('sgGain').value = '';
// Particles tab: locked preview with every table listed; a Rank 1 save with a planned report
imported = {at:8, profile:RISim.profileFromSave({}), settings:{}};
renderPt();
assert.equal(el('ptStatus').textContent,'Locked');
assert.match(el('ptInfo').textContent,/not unlocked in this save/);
assert.equal(el('ptProdB').children.length,5);
assert.equal(el('ptUpgB').children.length,16);
assert.equal(el('ptMileB').children.length,38);
assert.equal(el('ptEtB').children.length,31);
assert.equal(el('ptGradeB').children.length,4);
assert.equal(el('ptPresB').children.length,4);
assert.match(el('ptNow').children[1].textContent,/At Rank 0 the Alpha generator makes nothing/);
assert.match(el('ptOut').children[0].textContent,/Plan my Particles/);
const ptp = RISim.profileFromSave({minerals:{refineNodes:{136:{level:1}}}, particles:{rank:'1', alpha:'5', equippedSparks:{0:{type:'Orange', rarity:'A', baseMastery:'10', effect:'1.2'}}}});
imported = {at:9, profile:ptp, settings:{}};
el('ptGrades').value = '0'; el('ptLen').value = '3600';
renderPt();
assert.equal(el('ptStatus').textContent,'Unlocked');
assert.match(el('ptNow').children[1].textContent,/Next Rank needs 1 Alpha \\(you have 5, ready\\)/);
assert.match(el('ptUpgB').children[0].children[3].textContent,/free/);
assert.match(el('ptSparkB').children[0].textContent || el('ptSparkB').children[0].children.map(c=>c.textContent).join(' '),/Orange/);
data[ptKey()] = {pt:JSON.parse(JSON.stringify(RISim.particlesReport(ptp, {grades:0, len:3600})))};
renderPt();
const ptText = el('ptOut').children.map(c=>c.textContent||'').join(' ');
assert.match(ptText,/Do next: /);
assert.match(ptText,/Projection \\(buying upgrades as they become affordable, taking Rank when ready\\)/);
assert.ok(el('ptPlanB').children.length >= 2 && el('ptSimB').children.length === 3);
assert.match(el('ptGradeB').children[0].children[3].textContent,/now/);
assert.match(el('ptPlanB').children[0].children[1].textContent,/Alpha/);
assert.match(el('ptSimB').children[0].children[2].textContent,/^0$/);
delete data[ptKey()];
imported = null;
for (let t=0;t<500;t++) {
 const rp=(t*137)%1000;
 const ec=[1,2,4,5,8,10][t%6];
 const d=1+t%6;
 const free=(t*61)%900;
 const cfg={free,base:1+(t%19),gp:.3+(t%11),common:1+(t%8)};
 const gRate=.02*cfg.gp/(ec===4?challenges[3][2][d-1]:1);
 const cRate=.01*(ec===2?challenges[1][2][d-1]:1);
 const score=g=>(cfg.base+gRate*g)*(cfg.common+cRate*Math.min(rp-g,Math.max(0,500-free)));
 const build=exponentSeed(rp,ec,d,cfg);
 assert.equal(build.reduce((a,b)=>a+b),rp);
 for(let g=0;g<=rp;g++) assert.ok(score(build[4])>=score(g)-1e-10);
}
for (let ec=1;ec<=10;ec++) {
 for(let d=1;d<=6;d++){
  const rp=25;
  const seed=exponentSeed(rp,ec,d);
  const runs=[];
  let next;
  while((next=nextProbe(rp,ec,d,seed,runs))) {
   assert.equal(next.build.reduce((a,b)=>a+b),rp);
   assert.ok(next.build.every((x,i)=>x>=0 && Number.isInteger(x) && (!x || activeUpgrades(ec).includes(i))));
   // Synthetic score rewards IP, Ascend, Stars and EP, including their interaction.
   const [ip,asc,star,ep]=next.build;
   runs.push({build:next.build,log:ip+asc*2+star*3+ep*4+ep*ip});
   assert.ok(runs.length<10000);
  }
  if(ec!==7) {
   for(const i of activeUpgrades(ec)) assert.ok(runs.some(r=>r.build[i]===rp));
   const best=bestTrial(runs);
   for(const from of activeUpgrades(ec)){
    if(!best.build[from]) continue;
    for(const to of activeUpgrades(ec)) if(from!==to) {
     assert.ok(runs.some(r=>allocationKey(r.build)===allocationKey(transfer(best.build,from,to,1))));
    }
   }
  }
 }
}
`,context);
console.log('Passed DOM workflow, 500 brute-force proxy comparisons and all 60 measured search contexts.');
