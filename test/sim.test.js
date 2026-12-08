// Simulator tests with a synthetic profile (no real save in this repo).
const assert = require('node:assert/strict');
const S = require('../sim.js');
const all = []; for (let r = 1; r <= 9; r++) for (let c = 1; c <= 9; c++) all.push(r * 10 + c);
const base = { ec: 1, difficulty: 1, eternities: 40, supernova: 3, animals: all.slice(0, 40), ecDone: [3, 3, 2, 2, 1, 0, 0, 0, 0, 0],
  rp: [0, 0, 0, 0, 204, 154], maximumRP: 358, achievements: 150, icKept: true, icTimeTotal: 9, ic9Best: 1, fastestInf: 1 };

// save parsing helpers
assert.equal(S.bigL('e116172.5'), 116172.5);
assert.equal(S.bigL('1000'), 3);
assert.equal(S.bigL('0'), -Infinity);
assert.equal(S.animalId(0), 11);
assert.equal(S.animalId(8), 19);
assert.equal(S.animalId(9), 21);
assert.equal(S.animalId(80), 99);
const save = { eternity: { eters: '41', supernovaLv: 2, ownedAnimals: [0, 9, 80], challenges: [{ completeDiff: 2, curDiff: 3 }], RsPUpgrades: [{ level: '5' }, { level: '1' }],
  maximumRP: '6' }, infinity: { challenges: Array.from({ length: 9 }, () => ({ complete: true, fastest: '0.5' })) }, unlockedAch: [0, 3, 10000], fastestInf: '0.25',
  automation: { buyables: [1], ascends: [0], prestigeMinMultGain: '1.2', prestigeMinTime: 1, promotions: [{ id: 0, levelGain: 2, time: 1 }], autoSlowdown: true, slowdownMult: 50, autoInfinityIP: true, ipMultGain: '1000' } };
const p = S.profileFromSave(save, 2, 3);
assert.deepEqual(p.animals, [11, 21, 99]);
assert.deepEqual(p.ecDone, [2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
assert.deepEqual(p.rp, [5, 1, 0, 0, 0, 0]);
assert.deepEqual(p.achList, [1, 4]);
assert.equal(p.icTimeTotal, 4.5);
const st = S.settingsFromSave(save);
assert.equal(st.prestigeMult, 1.2);
assert.equal(st.promoteLevels, 2);
assert.equal(st.infinityIPMult, 1000);

// determinism and goal handling
const a = S.simulate(base, { maxTime: 600 }), b = S.simulate(base, { maxTime: 600 });
assert.equal(a.time, b.time);
assert.equal(a.goalL, 30000);
assert.equal(S.simulate({ ...base, ec: 10 }, { maxTime: 60 }).goalL, 6);
// EC7 disables Lab upgrades: every build gives the same run
const e7a = S.simulate({ ...base, ec: 7, rp: [358, 0, 0, 0, 0, 0] }, { maxTime: 300 });
const e7b = S.simulate({ ...base, ec: 7, rp: [0, 0, 0, 0, 0, 358] }, { maxTime: 300 });
assert.equal(e7a.scoreL, e7b.scoreL);
// more Common Exponent helps EC2 (with very high exponents a run can overshoot a low goal into an auto-Infinity, as in the game)
const lo = S.simulate({ ...base, ec: 2, difficulty: 3, rp: [0, 0, 0, 0, 0, 0] }, { maxTime: 300 });
const hi = S.simulate({ ...base, ec: 2, difficulty: 3, rp: [0, 0, 0, 0, 0, 200] }, { maxTime: 300 });
assert.ok(S.objective(hi) >= S.objective(lo));
// optimizer keeps the budget and only uses upgrades that can matter
const o = S.optimizeRP({ ...base, ec: 3, difficulty: 2 }, { maxTime: 600 }, 120);
assert.equal(o.rp.reduce((x, y) => x + y, 0), 358);
assert.equal(o.rp[2], 0);
assert.ok(o.evaluated.every(e => e.value <= o.value));
// Supernova requirements and plan
assert.equal(S.supernovaReqL(0), 50000);
assert.equal(S.supernovaReqL(21), 500000);
assert.equal(S.supernovaReqL(41), 15000000);
assert.equal(S.supernovaReqL(42), 16500000);
assert.ok(S.supernovaReqL(100) > S.supernovaReqL(99));
const snRun = S.simulate({ ...base, ec: 0, target: 'supernova', supernova: 0 }, { maxTime: 600 });
assert.equal(snRun.goalL, 50000);
const plan = S.planSupernovas({ ...base, supernova: 0 }, { maxTime: 600 }, 2);
assert.ok(plan.steps.length >= 1 && plan.steps[0].level === 1);
for (const st of plan.steps) assert.equal(st.rp.reduce((x, y) => x + y, 0), 358);
if (plan.steps.length === 2) assert.ok(plan.steps[1].reqL > plan.steps[0].reqL);
// EP farming
const farm = S.farmEP({ ...base, ec: 0 }, { maxTime: 120 });
assert.equal(farm.best.rp.reduce((x, y) => x + y, 0), 358);
assert.ok(farm.best.time > 0 && farm.best.time <= 121 && Number.isFinite(farm.best.rateL));
assert.ok(farm.current && farm.best.rateL >= farm.current.rateL - 1e-9);
const capped = S.farmEP({ ...base, ec: 0 }, { maxTime: 10 });
assert.ok(capped.best.time <= 11 && capped.best.rateL <= farm.best.rateL + 1e-9);
assert.ok(farm.bestCurve.length >= 3 && farm.bestCurve.every(x => x.rateLo <= x.rateHi && x.epLo <= x.epHi) && farm.pick);
// animals
assert.equal(S.ANIMALS.length, 81);
assert.equal(S.ANIMALS.reduce((x, a) => x + a[2], 0), 1524);
assert.ok(S.animalUnlocked(new Set(), 11));
assert.ok(!S.animalUnlocked(new Set(), 12));
assert.ok(S.animalUnlocked(new Set([11]), 12) && S.animalUnlocked(new Set([11]), 21));
assert.ok(!S.animalUnlocked(new Set([89]), 99) && S.animalUnlocked(new Set([89, 98]), 99));
assert.equal(S.apAffordable(0, 0, -1), 0);
assert.ok(S.apAffordable(0, 90, 53.16) >= 7 && S.apAffordable(0, 90, 53.16) <= 9);
const ap = S.apStatus({ ...base, animals: [11, 12], apFrom: [5, 0, 0], supernova: 1, currency: [-Infinity, -Infinity, -Infinity] });
assert.equal(ap.spent, 3);
assert.equal(ap.total, 5 + 11 + 2);
const adv = S.adviseAnimals({ ...base, animals: all.slice(0, 20) }, { maxTime: 300 }, { kind: 'farm', cap: 30 }, 20);
assert.ok(adv.singles.every(c => c.cost <= 20));
assert.ok(adv.plan.reduce((x, c) => x + c.cost, 0) <= 20);
const advR = S.adviseAnimals({ ...base, animals: all.slice(0, 20), maxAnimals: 20 }, { maxTime: 300 }, { kind: 'farm', cap: 30 }, 20, null, 60);
assert.ok(advR.respec.cost <= 60);
const seen = new Set();
for (const st of advR.respec.steps) { assert.ok(S.animalUnlocked(seen, st.id), 'respec order respects the unlock rule'); seen.add(st.id); }
// milestones use the most animals ever owned
assert.ok(S.derive({ ...base, animals: [], maxAnimals: 20 }).aniMil[4] && !S.derive({ ...base, animals: [], maxAnimals: 0 }).aniMil[4]);
// laboratory
assert.equal(S.labCostL(0, 0), 1);
assert.ok(Math.abs(S.labCostL(1, 1) - Math.log10(225)) < 1e-12);
assert.ok(Math.abs(S.labCostL(2, 0) - Math.log10(250 * 2 * 1.01)) < 1e-12);
assert.ok(Math.abs(S.rpCostL(0) - Math.log10(40)) < 1e-12);
assert.ok(S.rpCostL(201) > S.rpCostL(200) + Math.log10(1.1));
assert.ok(Math.abs(S.lpRateL([10, 0, 0], 0) - Math.log10(2)) < 1e-12);
const buy = S.bestLabPurchase([10, 10, 10], 6, 0);
assert.ok(buy.costL <= 6 && buy.rateL >= S.lpRateL([10, 10, 10], 0));
const proj = S.labProject({ levels: [10, 10, 10], epL: 5, ptsL: 1, maxRP: 0 }, 0, 2, 6, [1, 6]);
assert.equal(proj.length, 2);
assert.ok(proj[1].rp >= proj[0].rp && proj[0].rp >= 0);
// automation tuner
const tune = S.tuneAutomation({ ...base }, { maxTime: 300 }, { kind: 'ec', ec: 1, difficulty: 2 });
assert.ok(S.objective(S.simulate({ ...base, difficulty: 2, rp: tune.after.rp }, { maxTime: 300, ...tune.settings })) >= S.objective(S.simulate({ ...base, difficulty: 2, rp: tune.before.rp }, { maxTime: 300 })) - 1e-9);
for (const k of Object.keys(tune.changes)) assert.ok(['prestigeMult', 'prestigeMultAfter', 'prestigeMinTime', 'promoteLevels', 'promoteTime', 'autoSlowdown', 'slowdownAt', 'infinityIPMult'].includes(k));
// AP planner
const apPlan = S.planAP({ ...base, animals: all.slice(0, 20), apFrom: [10, 0, 0], currency: [5, -Infinity, -Infinity] }, {}, 20);
assert.ok(apPlan.score.ap >= 0 && apPlan.ip.ap >= 0 && apPlan.total === apPlan.free + apPlan.ep.ap + apPlan.score.ap + apPlan.ip.ap);
assert.equal(apPlan.score.ap, S.apAffordable(2, 0, apPlan.score.peakL));
// game speed: a faster game reaches the same goal in less real time
const slow = S.simulate({ ...base, difficulty: 2 }, { maxTime: 600 }), fast = S.simulate({ ...base, difficulty: 2, gameSpeed: 5 }, { maxTime: 600 });
assert.ok(S.objective(fast) >= S.objective(slow));
const lp1 = S.labProject({ levels: [10, 10, 10], epL: -Infinity, ptsL: 1, maxRP: 0 }, 0, -Infinity, 6, [6], 1)[0].rp;
const lp5 = S.labProject({ levels: [10, 10, 10], epL: -Infinity, ptsL: 1, maxRP: 0 }, 0, -Infinity, 6, [6], 5)[0].rp;
assert.ok(lp5 >= lp1);
// dilation
const dz = S.dilationState(base);
assert.deepEqual([dz.pen.power, dz.pen.genExp, dz.pen.starExp, dz.pen.lap2], [25, 1000, 100, 10]);
assert.ok(Math.abs(dz.pen.asc - .1) < 1e-12 && Math.abs(dz.pen.ip - .01) < 1e-12);
assert.equal(dz.snPow, 1); assert.equal(dz.freeRP, 0); assert.equal(dz.du4, 1);
const dd = S.dilationState({ ...base, dil: { du: [10, 0, 2, 0, 0, 0, 0, 0, 0] } });
assert.ok(dd.pen.power < 25 && dd.freeRP === 6);
assert.equal(S.dtpCostL(0), 27); assert.equal(S.dtpCostL(5), 75); assert.equal(S.dtpCostL(64), 2320 + 80 * 81);
assert.ok(Math.abs(S.duCostL(0, 1) - Math.log10(500)) < 1e-12);
assert.equal(S.dpIncomeL(dz, -Infinity), -Infinity);
assert.ok(S.dpIncomeL(dz, 100) > S.dpIncomeL(dz, 50));
const plain = S.simulate({ ...base, ec: 0 }, { maxTime: 60, stopOnStall: false }), dilated = S.simulate({ ...base, ec: 0, dilated: true }, { maxTime: 60, stopOnStall: false });
assert.ok(dilated.scoreL < plain.scoreL);
// EC9 disables generator production: genPower never moves, Gen RP has no effect and the search leaves it at 0.
const ec9a = S.simulate({ ...base, ec: 9, difficulty: 1, rp: [0, 0, 0, 0, 0, 0] }, { maxTime: 20, stopOnStall: false });
const ec9b = S.simulate({ ...base, ec: 9, difficulty: 1, rp: [0, 0, 0, 0, base.maximumRP, 0] }, { maxTime: 20, stopOnStall: false });
assert.equal(ec9a.scoreL, ec9b.scoreL); assert.equal(ec9a.stats.IPL, ec9b.stats.IPL);
assert.ok(!S.activeRP(9).includes(4));
const o9 = S.optimizeRP({ ...base, ec: 9, difficulty: 1, rp: [0, 0, 0, 0, base.maximumRP, 0] }, { maxTime: 120 }, 60);
assert.equal(o9.rp[4], 0);
// Dilated run plan: an exit time within 10% of the full-length DP income, never after the run ends
const dp = S.planDilation({ ...base, maxAnimals: 81, dil: { du: [], maxScoreL: -Infinity } }, {}, 20);
assert.ok(dp.improves && dp.exit);
assert.ok(dp.exit.time <= dp.time && dp.exit.dpL >= dp.dpAfterL - Math.log10(1 / .9) && dp.exit.dpL <= dp.dpAfterL);
// DP spending: only affordable upgrades, DU2 raises DP income and nothing else, the pick has the largest combined gain
const pd = { ...base, maxAnimals: 81, dil: { du: [], maxScoreL: 10, dpL: 8 } };
const du = S.planDU(pd, {}, 20);
assert.ok(du.options.length && du.options.every(o => o.costL <= 8 && o.levels > 0));
const du2 = du.options.find(o => o.du === 2);
assert.ok(du2 && du2.dDP > 0 && du2.dEP === 0 && du2.dLP === 0);
assert.ok(du.options.every(o => o.gain <= du.best.gain));
// next-step order: a quick clear wins; otherwise a Dilated run that doubles DP income; otherwise EP farming
const quick = [{ kind: 'ec', ec: 1, difficulty: 1, reached: true, time: 5, rp: [0, 0, 0, 0, 0, 0] }];
const fresh = { ...pd, dil: { du: [], maxScoreL: -Infinity, dpL: -Infinity } };
assert.equal(S.decideNext(fresh, {}, quick).action.kind, 'ec');
assert.equal(S.decideNext(fresh, {}, [{ ...quick[0], time: 3000 }]).action.kind, 'dilation');
assert.equal(S.decideNext(fresh, {}, []).action.kind, 'dilation');
assert.equal(S.decideNext(base, {}, []).action.kind, 'farm');
// Dilation Tree: points only go to open nodes, levels stay within 5, free points = unspent + what the DP buys
const tz = { c: 0, t: [0, 0, 0, 0], m: [0, 0, 0, 0], b: [0, 0, 0, 0] };
assert.ok(S.treeOpen(tz, ['c', 0]) && !S.treeOpen(tz, ['t', 0]) && S.treeOpen({ ...tz, c: 1 }, ['t', 0]) && !S.treeOpen({ ...tz, c: 1 }, ['t', 1]));
assert.ok(!S.treeOpen({ ...tz, c: 5 }, ['c', 0]));
const pt = { ...base, maxAnimals: 81, ecDone: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5], dil: { du: [], maxScoreL: 10, dpL: 52, dtpBought: 2, dtpSpent: 0, tree: tz } };
const tp = S.planTree(pt, {}, 20);
assert.equal(tp.buy, 3);   // e27 + e33 + e39 + ... : 3 more points fit in e52 DP, the 4th (e45) does not after the first three
assert.equal(tp.free, 5);
assert.equal(tp.steps[0].node, 'Center');
const lv = tp.levels, lvAll = [lv.c, ...lv.t, ...lv.m, ...lv.b];
assert.equal(lvAll.reduce((a, b) => a + b, 0), tp.steps.length);
assert.ok(lvAll.every(x => x <= 5));
// passive Eternities: Middle-2 gives Eternities per second from the fastest Eternity
assert.equal(S.dilationState({ ...pt, fastestEter: 2, dil: { ...pt.dil, tree: { ...tz, c: 1, m: [1, 1, 0, 0] } } }).etersPerSec, 5);
// Unity layer: neutral without Unity; zodiacs on planets, planet season bonuses, sacrifice stats, Unity bonuses, trials
const U0 = S.unityLayer(base);
assert.ok(U0.ZL.every(x => x === 0) && U0.SL.every(x => x === 0) && U0.P.every(x => x === 1) && U0.UB.IP === 0);
const zMult = { planet: 0, sign: 0, level: 1, stats: [{ stat: 0, valueL: 50, value: 1e50 }, { stat: 5, value: 3, valueL: Math.log10(3) }] };
const pu = { ...base, unity: { unities: 9, equipped: [zMult], sacriL: [], trials: {} } };
const U1 = S.unityLayer(pu);
assert.equal(U1.ZL[0], 50); assert.equal(U1.add(5), 3);
assert.equal(U1.P[0], 1.5);   // Sun with a Spring sign (Aries): ZodiacQualityMult 1.5
assert.ok(Math.abs(U1.UB.IP - (2 + Math.log10(9))) < 1e-9 && Math.abs(U1.UB.eter - 1) < 1e-9);   // u=9: IP (1+u)^(2+log10 u), Σ 1+u
const runU0 = S.simulate({ ...base, ec: 0 }, { maxTime: 20, stopOnStall: false }), runU1 = S.simulate({ ...pu, ec: 0 }, { maxTime: 20, stopOnStall: false });
assert.ok(runU1.scoreL > runU0.scoreL + 10);
// stat formulas: neutral at score 1, documented examples
assert.equal(S.statValueL(2, 0), 0); assert.ok(Math.abs(S.statValueL(2, 10) - Math.log10(1.16)) < 1e-9);
assert.ok(Math.abs(S.statValueL(15, 10) - Math.log10(1 / 1.2)) < 1e-9);
assert.equal(S.statValueL(5, 0), Math.round(Math.log10(10) ** 1.5));
// sacrifice score > 1 turns on the sacrifice stat
const ps = { ...base, unity: { sacriL: [0, 0, 10], trials: {} } };
assert.ok(Math.abs(S.unityLayer(ps).SL[2] - Math.log10(1.16)) < 1e-9);
// Easy Trial 3 running lowers the common exponent (×0.6); completed raises it (×1.05)
const tr = st => ({ ...base, unity: { trials: { Easy: [{}, {}, st] } } });
const e0 = S.simulate({ ...base, ec: 0 }, { maxTime: .02, stopOnStall: false }).stats.expon;
assert.ok(Math.abs(S.simulate({ ...tr({ locked: true }), ec: 0 }, { maxTime: .02, stopOnStall: false }).stats.expon - e0 * .6) < 1e-9);
assert.ok(Math.abs(S.simulate({ ...tr({ completed: true }), ec: 0 }, { maxTime: .02, stopOnStall: false }).stats.expon - e0 * 1.05) < 1e-9);
// Attacks: enemy HP and gold formulas, a Unity of attacks, purchase advice, relic costs
assert.equal(S.attackHPL(0), 2); assert.equal(S.attackGoldL(2, 1), 0);
assert.ok(S.attackHPL(1001) > S.attackHPL(1000) * 1.0005);
assert.equal(S.relicCostL(0, 0), 1); assert.ok(Math.abs(S.relicCostL(0, 1) - (1 + Math.log10(1.2))) < 1e-12);
const atk0 = { gold: -Infinity, goldOnUnity: -Infinity, level: 0, maxLevel: 0, prestigeL: 0, scoreL: 2e11,
  circles: [0, 1, 2, 3, 4].map(() => ({ amount: 0, asc: 0, multL: 0, baseCostL: -Infinity })), relics: [] };
const pa = { ...base, attacks: atk0 };
assert.equal(S.planAttacks(pa, 600).best.kind, 'level');   // the free first level of circle 1
const pa2 = { ...base, attacks: { ...atk0, circles: atk0.circles.map((c, i) => ({ ...c, amount: i < 2 ? 20 : 0 })) } };
const sa = S.simulateAttacks(pa2, { marks: [600, 3600] }).marks;
assert.ok(sa[1].dealtL > sa[0].dealtL && sa[1].level >= sa[0].level);
// relic 6 (Rusty Silver Sword) squares into the common exponent
const pr = { ...base, attacks: { ...atk0, relics: [0, 0, 0, 0, 0, { amount: 100 }].map(r => typeof r === 'object' ? r : { amount: 0 }) } };
const eR = S.simulate({ ...pr, ec: 0 }, { maxTime: .02, stopOnStall: false }).stats.expon;
assert.ok(Math.abs(eR - e0 * 1.5 ** 2) < 1e-9);
// Minerals: income per level, spawn cost floor and growth, polish/refine points, upgrade and polish costs
const M0 = S.mineralsFromSave({});
assert.ok(!M0.unlocked && M0.grid.length === 0 && M0.upg.every(x => x === 1) && M0.costL === 108);
const pm = { ...base, minerals: M0 }, km = S.mineralState(pm);
assert.ok(Math.abs(km.incL(1, 0) + 2) < 1e-12 && Math.abs(km.incL(100, 0) - (Math.log10(1.72) + 45)) < .01);   // 0.01·3^(L−1): 0.01, … 1.72e45
assert.equal(km.goalL(1), 108); assert.equal(km.goalL(10), 117); assert.ok(Math.abs(km.goalL(60) - 167 * 1.2) < 1e-9);
assert.ok(Math.abs(km.costPar(1).incL - Math.log10(2)) < 1e-12 && km.costPar(1).decL === 5);
assert.ok(Math.abs(km.costPar(20).incL - Math.log10(2) * 2.5) < 1e-12);
assert.equal(km.ppL(29), -Infinity); assert.equal(Math.round(10 ** km.ppL(30) * 1e9) / 1e9, 5);   // floor(1.1^10·1.5^2)
assert.equal(Math.round(10 ** km.ppL(40)), Math.floor(1.1 ** 20 * 1.5 ** 4));
assert.equal(km.rfpL(69), -Infinity); assert.equal(km.rfpL(70), 0);
assert.equal(Math.round(10 ** km.rfpL(79)), Math.floor(Math.round(2 ** 1.3) * (1 + 4 * .3 ** .5)));
assert.ok(km.gridSize === 9 && km.maxLevel === 1 && km.LS === 1);
assert.equal(S.minUpgCostL(0, 1), 1); assert.ok(Math.abs(S.minUpgCostL(1, 1) - 6) < 1e-12);
assert.ok(Math.abs(S.minUpgCostL(0, 11) - (1 + 10 * Math.log10(7)) * (1 + 1 / 30)) < 1e-9);
assert.equal(S.minUpgCostL(10, 1), Math.log10(4)); assert.equal(S.minUpgCostL(14, 3), Math.log10(360));
assert.equal(S.polCostL(0, 0), 0); assert.ok(Math.abs(S.polCostL(1, 3) - Math.log10(2 * 1.15 ** 3)) < 1e-12);
assert.ok(Math.abs(S.polishEffect(0, 2, 1, km.ms) - 2 ** .9) < 1e-12 && S.polishEffect(4, 0, 1, km.ms) === .1);
// neutrality: a save without Minerals leaves the core untouched; mineral upgrade 8 and white minerals feed the core (H44, H28)
assert.deepEqual(S.mineralCore(pm), { expMult: 1, gs: 1, goldL: 0 });
const eM = S.simulate({ ...pm, ec: 0 }, { maxTime: .02, stopOnStall: false }).stats.expon;
assert.equal(eM, e0);
const pm7 = { ...base, minerals: { ...M0, upg: M0.upg.map((v, t) => t === 7 ? 11 : v) } };
assert.ok(Math.abs(S.simulate({ ...pm7, ec: 0 }, { maxTime: .02, stopOnStall: false }).stats.expon - e0 * 1.1) < 1e-9);
const pmW = { ...base, minerals: { ...M0, specials: [{ type: 8, level: 3 }] } };
assert.ok(Math.abs(S.mineralCore(pmW).gs - 1.2) < 1e-12);   // 1 + 0.05·2^(3−1)
const swW = S.simulate({ ...pmW, ec: 0 }, { maxTime: 20, stopOnStall: false }), sw12 = S.simulate({ ...pm, ec: 0, gameSpeed: 1.2 }, { maxTime: 20, stopOnStall: false });
assert.equal(swW.scoreL, sw12.scoreL);   // white minerals act exactly like game speed
// simulation: gold e130 buys a burst of level-1 spawns that merge up; income matches the grid
const pg = { ...pm, attacks: { ...atk0, gold: 130 }, minerals: { ...M0, unlocked: true, vpL: 8, ppL: 1 } };
const sm = S.simulateMinerals(pg, { marks: [60, 3600] }).marks;
assert.ok(sm[0].spawns > 50 && sm[0].best >= 6 && sm[0].count <= 9 && sm[0].goldL < 130 && sm[1].vpL > 8);
assert.ok(sm[0].goldL < sm[0].costL && sm[0].count < 9);   // stopped because the next spawn is unaffordable
assert.equal(S.simulateMinerals(pm, { marks: [3600] }).marks[0].spawns, 0);   // no gold, no spawns
// advisor: the first Sword level (×10 VP) beats everything; MaxLevel helps with the auto spawn level
const pl = S.planMinerals(pg, { level: 'auto', len: 3600 });
assert.equal(pl.best.kind, 'pol'); assert.equal(pl.best.t, 0); assert.ok(Math.abs(pl.best.gain - 1) < .01);
assert.ok(pl.options.find(o => o.kind === 'upg' && o.t === 0).gain > .1);
assert.ok(pl.options.find(o => o.kind === 'upg' && o.t === 4).gain === 0);   // zodiac luck: no VP effect
assert.equal(S.planMinerals(pm, {}).best, null);
// polish timing: a run already at level 45 with gold to spare is worth polishing at some point, and the PP match the formula
const pp = S.prestigePlan({ ...pg, minerals: { ...pg.minerals, best: 45, grid: [45, 30] } }, { len: 3600 }, 'polish');
assert.ok(pp.nowL === km.ppL(45) && pp.wait.ptsL >= pp.nowL);
// Elements: save parsing, factor and node formulas, generation, neutrality of the hooks, time to afford, advisor
const E0 = S.elementsFromSave({});
assert.deepEqual(E0.nodes.map(t => t.length), [11, 10, 12, 11]);
assert.ok(E0.cur === -1 && E0.amountL.every(a => a === -Infinity) && E0.nodes.flat().every(b => !b));
assert.equal(S.elementsFromSave({ elements: { curGeneratingElement: 'Wind', earth: { amount: '1e5' }, elemNodesWater: { 2: { bought: true } } } }).cur, 2);
const Es = S.elementsFromSave({ elements: { earth: { amount: '1e5' }, elemNodesWater: { 2: { bought: true } } } });
assert.ok(Es.amountL[1] === 5 && Es.nodes[3][2] && !Es.nodes[3][1]);
const near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;
const pe = { ...base, currency: [7, 7, 1e13], minerals: { ...M0, nodes: M0.nodes.map((v, i) => i === 54 ? 1 : v) }, elements: { ...E0, infsL: 1000 }, eternities: 99 };
const se = S.elementState(pe);
assert.ok(se.unlocked && se.globalL === -10 && se.lsL === 0);
assert.ok(near(se.els[0].f1L, 2) && near(se.els[1].f1L, 3 * (3 - 2) + 7) && near(se.els[2].f1L, 5 * (Math.log10(2) - 2) + Math.log10(5e6)));   // (log score/1e12)^2, (log infs/100)^3·1e7, (log eters/100)^5·5e6
assert.ok(near(se.els[1].genL, 0) && near(se.els[1].rateL, 0) && !se.els[1].f3On && !se.els[1].f2On);   // ×1e-10 global multiplier
const withN = (E, list) => ({ ...E, nodes: E.nodes.map((tr, t) => tr.map((b, i) => b || list.some(([u, j]) => u === t && j === i))) });
const rn = (p, ids) => ({ ...p, minerals: { ...p.minerals, nodes: p.minerals.nodes.map((v, i) => i in ids ? ids[i] : v) } });
assert.ok(near(S.elementState(rn(pe, { 56: 1, 59: 10 })).globalL, -9 + 10 * Math.log10(2)));   // refine nodes 57 (×10) and 60 (×2 per level)
const pX = { ...pe, elements: { ...pe.elements, amountL: [-Infinity, 50 + Math.log10(20), -Infinity, 40] } };
const nX = S.elemNodes(pX);
assert.ok(near(nX.eff[1][2], 1.5, 1e-6) && near(nX.eff[3][9], 11, 1e-6) && nX.eff[1][0] === 2 && nX.eff[0][0] === .25);
assert.ok(near(S.elementState({ ...pX, elements: withN(pX.elements, [[3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6], [3, 7], [3, 8], [3, 9]]) }).globalL, -10 + Math.log10(11), 1e-6));
// Earth factor 3 (last node): 1 + log2(log10 IP + 1)/1000 with IP e7, raises generation to that power
const pF3 = { ...pe, elements: withN(pe.elements, Array.from({ length: 10 }, (_, i) => [1, i])) };
const s3 = S.elementState(pF3);
assert.ok(s3.els[1].f3On && near(s3.els[1].f3, 1.003) && near(s3.els[1].genL, (3 * 1 + 7 + 2) * 1.003 - 10));   // node 1 adds 2 to the power
// neutrality: no Elements, or nothing bought, leaves Attacks and Minerals as they were
const neutral = { goldPow: 1, ascR0: false, r30Pow: 1, r31: 1, r32Pow: 1 };
assert.deepEqual(S.elemHooks(base), neutral); assert.deepEqual(S.elemHooks(pX), neutral);
const pA = { ...pa2, attacks: { ...pa2.attacks, circles: pa2.attacks.circles.map(c => ({ ...c, multL: c.amount ? 20 : 0 })) }, minerals: M0 }, aBase = S.simulateAttacks(pA, { marks: [600] });
assert.deepEqual(S.simulateAttacks({ ...pA, elements: pX.elements }, { marks: [600] }), aBase);
// Earth node 3 raises gold per kill to a power, Wind node 6 multiplies ascension power by relic 1
const pG = { ...pA, elements: withN(pX.elements, [[1, 0], [1, 2]]) };
assert.ok(near(S.elemHooks(pG).goldPow, 1.5, 1e-6) && S.simulateAttacks(pG, { marks: [600] }).marks[0].goldL > aBase.marks[0].goldL);
assert.ok(S.elemHooks({ ...pA, elements: withN(E0, [[2, 0], [2, 1], [2, 2], [2, 3], [2, 5]]) }).ascR0);
// Earth node 4 multiplies relic 32 (Polish points ^)
const pP = { ...pg, attacks: { ...pg.attacks, relics: Array.from({ length: 32 }, (_, k) => ({ amount: k === 31 ? 50 : 0 })) } };
const pp0 = S.mineralState(pP).ppL(45), pp1 = S.mineralState({ ...pP, elements: withN({ ...E0, amountL: [-Infinity, 26, -Infinity, -Infinity] }, [[1, 0], [1, 3]]) }).ppL(45);
assert.ok(pp1 > pp0 && pp0 > S.mineralState(pg).ppL(45) - 1e-9);
// time to afford: constant generation → amount/rate seconds; growing generation (Earth node 6 powers relic 37, the global multiplier)
// is faster than the starting rate says
const tE = S.elemTimes(pe, pe.elements, 1, [-1, 2]);
assert.ok(near(tE[0], .1, 1e-9) && near(tE[1], 100, 1e-6));
const pW = { ...pe, attacks: { ...atk0, relics: Array.from({ length: 37 }, (_, k) => ({ amount: k === 36 ? 100 : 0 })) },
  elements: { ...pe.elements, amountL: [-Infinity, 2, -Infinity, -Infinity], nodes: withN(E0, Array.from({ length: 6 }, (_, i) => [1, i])).nodes } };
const rW = S.elementState(pW).els[1].rateL, tW = S.elemTimes(pW, pW.elements, 1, [8])[0];
assert.ok(near(rW, 12 - 10 + Math.log10(11) * (1 + Math.log10(101) / 100), 1e-9) && tW < .95 * 10 ** (8 - rW) && tW > 10 ** (8 - rW - .2));
const sW = S.simulateElements(pW, 1, [60, 3600]);
assert.ok(sW[1].amountL > sW[0].amountL && sW[0].amountL > 2 && 10 ** sW[0].amountL > 100 + 60 * 10 ** rW && 10 ** sW[0].amountL < 1.2 * (100 + 60 * 10 ** rW));
// advisor: Earth is the only element that grows, so generate Earth; its first node raises the power on log10(infs)/100 = 10 → buy it
const ad0 = S.planElements(pe);
assert.equal(ad0.generate, 1); assert.equal(ad0.buy, null); assert.ok(near(ad0.goal.time, .1, 1e-6) && ad0.goal.t === 1 && ad0.goal.i === 0);
const ad1 = S.planElements({ ...pe, elements: { ...pe.elements, amountL: [-Infinity, 0, -Infinity, -Infinity] } });
assert.ok(ad1.buy.t === 1 && ad1.buy.i === 0 && near(ad1.buy.parts.gen, 2 / 4));
// with infs where log10/100 < 1 a higher power lowers generation: the node is still the only one to buy, and the loss shows
const ad2 = S.planElements({ ...pe, elements: { ...pe.elements, infsL: 10, amountL: [-Infinity, 0, -Infinity, -Infinity] } });
assert.ok(ad2.buy.i === 0 && ad2.buy.gain < 0);
console.log('Passed save parsing, simulator invariants, RP optimizer, Supernova plan, EP farming, animal, Lab, automation, AP, game speed, Dilation, Unity, Attacks, Minerals and Elements checks.');
