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
{
  const early = S.simulate({ ...base, ec: 0, target: 'ep' }, { maxTime: 600 }).farm.best;
  assert.ok(early.time < 600);
  assert.equal(S.farmNow(base).rateL, early.rateL, 'a short peak stays the same');
  const delayed = S.farmNow(base, { autoEternity: true, eternityWait: 3600 });
  assert.ok(delayed.atWait && delayed.time >= 3600, 'an explicit wait can outlast the peak');

  // Zero spendable RP keeps the search small. Free levels and Supernova bonuses keep EP/s growing.
  const long = { ...base, ec: 0, eternities: 10000, ecDone: Array(10).fill(5), animals: all, supernova: 30,
    maximumRP: 0, rp: Array(6).fill(0), dil: { du: [0, 0, 60, 50, 50, 50, 0, 0, 0], dpL: 12, maxScoreL: 1e12 } };
  const short = S.simulate({ ...long, target: 'ep' }, { maxTime: 600 }).farm.best;
  const full = S.farmEP(long);
  assert.ok(full.best.time > 600 && full.best.time <= S.EP_HORIZON && full.best.rateL > short.rateL);
  assert.ok(full.pick.time > 7200 && full.bestCurve.at(-1).time === 24 * 3600);
  // Give the Supernova too little time to clear. Only DU7 is affordable among the EP boosters.
  S.planPath(long, { maxTime: .01 }, { maxSteps: 1 }).then(r => {
    const [step] = r.steps;
    assert.equal(step.kind, 'farm');
    assert.equal(step.dpBuy.buys[0].du, 7);
    assert.ok(step.eternity.time > 600 && step.time === step.eternity.time);
    assert.ok(step.rateL > r.startRateL && step.eternity.epL > full.best.epL, 'target includes the DP purchase');
    assert.equal(step.rateL, step.eternity.epL - Math.log10(step.eternity.time));
  });
}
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
const rs = advR.respec || advR.respecWorse;
assert.ok(rs.cost <= 60);
if (advR.respec) assert.ok(advR.respec.value > advR.planValue, 'a respec is shown only when it beats keeping the animals');
// owning every animal: nothing to buy, and a respec is never suggested (animals are pure bonuses)
const advAll = S.adviseAnimals({ ...base, animals: S.ANIMALS.map(a => a[0]), maxAnimals: 81 }, { maxTime: 120 }, { kind: 'farm', cap: 30 }, 50, null, 2000);
assert.ok(advAll.ownsAll && advAll.respecNeedless && !advAll.respec && !advAll.plan.length);
const seen = new Set();
for (const st of rs.steps) { assert.ok(S.animalUnlocked(seen, st.id), 'respec order respects the unlock rule'); seen.add(st.id); }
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
// Tarot: save parsing, effective level, card effects and the suit chain, arcana base values, upgrades, artifacts, draws, hooks, neutrality, advisor
const T0 = S.tarotFromSave({});
assert.deepEqual(T0.lv.map(a => a.length), [14, 14, 14, 14, 22]); assert.deepEqual(T0.upg.map(a => a.length), [9, 9, 11, 9]); assert.deepEqual(T0.art.map(a => a.parts.length), [8, 11, 9, 10]);
assert.ok(T0.lv.flat().every(v => v === 0) && T0.art.every(a => a.parts.every(v => v === 1)) && T0.devil === 1 && T0.debuff === 0 && T0.draws === 0);
const Ts = S.tarotFromSave({ tarot: { draws: '-3', swords: 'e50', devilDebuff: 'ShadowSelf', cards: { suitCup: { cards: [{ level: '7' }] } }, challenges: { suitArcan: { challenges: [{ complete: true, maxScore: '25' }] } },
  artifacts: { Wand: { level: 2, cooldown: '100', parts: [{ level: '4' }] } } } });
assert.ok(Ts.draws === -3 && Ts.resL[0] === 50 && Ts.debuff === 1 && Ts.lv[3][0] === 7 && Ts.chal[4][0].done && Ts.chal[4][0].bestL === Math.log10(25) && Ts.art[1].level === 2 && Ts.art[1].parts[0] === 4);
assert.ok(S.tarotMods({ ...base, tarot: T0 }) === S.TM0 && S.tarotMods(base) === S.TM0);
// effective level: 1 + log10(copies), softcap above 6
assert.ok(S.xLevel(0) === 0 && S.xLevel(1) === 1 && near(S.xLevel(1e5), 6) && near(S.xLevel(1e6), 6 * (7 / 6) ** .1));
const withT = (pp, f) => { const T = JSON.parse(JSON.stringify(T0)); f(T); return { ...pp, tarot: T }; };
const pT = withT(pm, T => { T.lv[0][0] = 100; T.lv[0][1] = 100; T.lv[2][1] = 10; T.lv[2][0] = 1; T.lv[0][13] = 1; T.lv[1][13] = 1; });
const cT = S.tarotCalc(pT, pT.tarot);
assert.ok(near(cT.e2[0][0], 1000 * 3) && near(cT.e2[2][1], 100) && near(cT.e2[0][13], 1000) && near(cT.e2[1][12], 0));   // Ace of Swords 1000·x, Two of Pentacles 10^x, King 1000^x
assert.ok(near(cT.e1L[0][1], Math.log10(2)) && near(cT.e1L[0][0], Math.log10(4)) && cT.e1L[1][0] === -Infinity);   // Two (1 + 0.01·100) passes down to the Ace; a locked Ace makes nothing
const pDev = withT(pT, T => { Object.assign(T, JSON.parse(JSON.stringify(pT.tarot))); T.devil = 2; T.lv[0][10] = 1; });
const cD = S.tarotCalc(pDev, pDev.tarot);
// Devil power and the Page (1 + 0.1·x) multiply every card below; the Page's own effect 1 (1.01) feeds the King-less chain only through Nine to Ace when owned
assert.ok(near(cD.e1L[0][1], Math.log10(2 * 2 * 1.1)) && near(cD.e1L[0][0], Math.log10(2 * 2 * 1.1) * 1 + Math.log10(2 * 2 * 1.1)) && near(cD.e2[0][0], 3000 * 1.1));
const pP2 = withT(pT, T => { Object.assign(T, JSON.parse(JSON.stringify(pT.tarot))); T.lv[2][10] = 1; });
assert.ok(near(S.tarotCalc(pP2, pP2.tarot).e2[2][1], 100 ** 1.1));   // the Page raises the Two of Pentacles to a power instead
// arcana at level 1 (x = 1) match the game's base values and base cooldowns
const pA1 = withT(pm, T => { T.lv[4] = T.lv[4].map(() => 1); });
const arc = S.tarotCalc(pA1, pA1.tarot).arc;
const base1 = [2, 3600, 2, 10, .2, 1, .1, 1000, 4, 1.05, 10, .1, 40, 10, 3, .00666, 1.8, .4, 1000, 1, .8, 4000];
const cd1 = [10800, 14400, 7200, 14400, 14400, 25200, 10800, 43200, 12600, 32400, 1800, 18000, 19800, 10800, 7200, 666.66666, 28800, 9000, 14400, 36000, 36000, 86400];
arc.forEach((a, i) => assert.ok(near(a.e1, base1[i], 1e-6) && near(a.cd, cd1[i], 1e-6), 'arcana ' + i));
assert.ok(near(arc[2].dur, 30) && near(arc[9].dur, 180) && near(arc[8].dur, 4));
// upgrades: costs at level 2 match the wiki (Sword upgrade 5: 1.51e368, upgrade 7: 9.04e1165, upgrade 9: 1e18000), max levels follow upgrades 4 and 9
const uT = withT(pm, T => { T.upg[0] = [0, 0, 0, 0, 2, 0, 2, 0, 2]; });
assert.ok(near(10 ** (S.tarotUpg(uT.tarot, 0, 4, uT).costL - 368), 1.51, .01) && near(10 ** (S.tarotUpg(uT.tarot, 0, 6, uT).costL - 1165), 9.04, .01) && near(S.tarotUpg(uT.tarot, 0, 8, uT).costL, 18000));
assert.ok(S.tarotUpg(uT.tarot, 0, 4, uT).max === 7 && S.tarotUpg(uT.tarot, 0, 0, uT).max === 1 && !S.tarotUpg(uT.tarot, 0, 3, uT).open && S.tarotUpg(uT.tarot, 0, 5, uT).open);
assert.ok(near(S.tarotUpg(uT.tarot, 0, 0, uT).effAt(16), .02) && near(S.tarotUpg(uT.tarot, 0, 7, uT).effAt(4), .01 * 2 ** .4));
// artifacts: neutral boosts with no parts, part costs start at the base and are not spent, softcapped suit boosts
const ar0 = S.artState(T0, pm);
assert.ok(!ar0.on && ar0.arts.every(a => a.E1 === 1 && a.E2 === 1 && a.nerf === 1 && a.mc === 36000));
assert.ok(near(S.artPartCostL(0, 0, 1), Math.log10(5)) && near(S.artPartCostL(1, 10, 1), Math.log10(8e6)) && S.artPartCostL(0, 0, 5) > S.artPartCostL(0, 0, 4));
const pArt = withT({ ...pm, minerals: { ...M0, nodes: M0.nodes.map((v, i) => i === 98 ? 1 : v) } }, T => { T.art[0] = { level: 8, cd: 18000, parts: [1, 1, 1, 1, 1, 1, 1, 1] }; });
const aA = S.artState(pArt.tarot, pArt).arts[0];
assert.ok(aA.tot === 8 && near(aA.E1, 1.05 * (1.08 / 1.05) ** .6) && near(aA.nerf, .5) && near(aA.lp, .09 + .9 / 90));
// golden gain: R^0.001 · log10(R)/1500 (6.67 at 1e1000), softcapped above 10; the best Flush interval is at least 10% of the timer
assert.ok(near(S.goldGain(1000, 1), 10 * 1000 / 1500) && near(S.goldGain(2000, 3), 3 * 10 * Math.sqrt(100 * 2000 / 1500 / 10)) && S.goldGain(-Infinity, 1) === 0);
const fp = S.flushPlan(5, 36000, 0, 0, 1);
assert.ok(fp.time >= 3600 - 1e-6 && fp.perHour > 0 && near(fp.mcReal, 36000));
// draws: one draw is a probability distribution over the cards (sums to 1), with the game's chances
const pD = withT(pm, T => { T.lv[0] = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; T.lv[1][0] = 1; T.lv[2][0] = 1; T.lv[3][0] = 1; T.lv[4][7] = 1; T.totalCards = 25; });
const d1 = S.tarotDrawEV(pD, pD.tarot, 1, 1);
assert.ok(near(d1.add.flat().reduce((a, b) => a + b, 0), 1) && near(d1.add[0][3], .2 * .7) && near(d1.add[0][0], .2 * .3 / 3) && near(d1.add[4][5], .2 / 22));
assert.ok(near(d1.suits[0].exp, 3 + .14) && near(d1.suits[4].exp, 1 + 21 * .2 / 22));
const d100 = S.tarotDrawEV(pD, pD.tarot, 100);
assert.ok(near(d100.add.flat().reduce((a, b) => a + b, 0), 100) && d100.suits.every((x, s) => s === 4 || x.exp <= x.now + 1 + 1e-12));   // at most one new card per suit in one draw
const dSp = S.tarotDrawEV(pD, pD.tarot, 780);
assert.ok(dSp.mode === 'split' && dSp.add.flat().every(v => v === 10));   // more than 100 at once: an exact even split over all 78 cards
const dB = S.tarotDrawEV(pD, pD.tarot, 50000, 10);
assert.ok(near(dB.add.flat().reduce((a, b) => a + b, 0), 50000, 1e-6) && dB.suits.every(x => x.exp > x.now) && dB.suits[0].exp > 13.99);
const d0 = S.tarotDrawEV(withT(pm, () => {}), T0, 10);
assert.ok(d0.add[0][0] === 10 && d0.suits[0].exp === 1);   // the first draw is always the Ace of Swords
// hooks: Knight of Swords (common exponent), Eight of Swords (Polish Sword), Ace of Pentacles (attack gold), King of Wands (Fire factor 2), neutral otherwise
const sim0 = S.simulate(base, { maxTime: 20 });
assert.deepEqual(S.simulate({ ...base, tarot: T0 }, { maxTime: 20 }), sim0);
const pK = withT(base, T => { T.lv[0][11] = 10; });
assert.ok(near(S.derive(pK).tm.expMult, 1.2) && S.simulate(pK, { maxTime: 20 }).scoreL > sim0.scoreL);
const pmP = { ...pm, minerals: { ...M0, pol: [10, 0, 0, 0, 0] } }, kmP = S.mineralState(pmP), kmT = S.mineralState(withT(pmP, T => { T.lv[0][7] = 1; }));
assert.ok(kmP.pe[0] > 0 && near(kmT.pe[0], kmP.pe[0] * 3));   // Eight of Swords: Polish Sword ^(1 + 2·x)
const pAt = { ...pa2, attacks: { ...pa2.attacks, circles: pa2.attacks.circles.map(c => ({ ...c, multL: c.amount ? 20 : 0 })) }, minerals: M0 };
const ga = S.simulateAttacks(pAt, { marks: [600] }).marks[0];
assert.deepEqual(S.simulateAttacks({ ...pAt, tarot: T0 }, { marks: [600] }).marks[0], ga);
const gT = S.simulateAttacks(withT(pAt, T => { T.lv[2][0] = 1e3; }), { marks: [600] }).marks[0];
assert.ok(ga.goldL > 0 && gT.goldL > ga.goldL && near(S.tarotMods({ ...pAt, tarot: withT(pAt, T => { T.lv[2][0] = 1e3; }).tarot }).goldPow, 1.1));
const pe0 = { ...pe }, s0 = S.elementState(pe0), sT = S.elementState({ ...pe0, tarot: T0 });
assert.equal(JSON.stringify(sT), JSON.stringify(s0));
const sK = S.elementState(withT(pe0, T => { T.lv[1][13] = 1; T.lv[1][0] = 1; }));
assert.ok(sK.els[0].f2On && !sK.els[1].f2On && near(sK.els[1].f1L, s0.els[1].f1L + 3) && near(sK.els[0].genL, (s0.els[0].f1L * 1.05 + 3) + sK.els[0].f2L - 10));
assert.ok(near(S.dilationState({ ...pt, fastestEter: 2, dil: { ...pt.dil, tree: { ...tz, c: 1, m: [1, 1, 0, 0] } }, tarot: withT(base, T => { T.lv[0][8] = 1; }).tarot }).etersPerSec, 5 * 11));
// game speed while in a challenge: Sword 3 log10(gsb+1)^0.05/10; LOGPOW 0 (no artifact part 7) leaves the 0.01 floor
assert.ok(near(S.tarotGsbL(10, 0, 2, [0, 0, 0, 0], false), .05 * Math.log10(Math.log10(1e10 + 1)) - 1) && S.tarotGsbL(10, 1, 9, [0, 0, 0, 0], false) === -2 && S.tarotGsbL(10, 3, 0, [0, 0, 0, 0], false) === null);
assert.ok(near(S.tarotGsbL(10, -1, -1, [0, 0, 0, 0], true), 6.6666));
// state and advisor: with a mineral local speed bonus, upgrade 1 (Tarot local speed power) raises every suit's resources
const pmL = { ...pm, achList: [390], minerals: { ...M0, gsb: 1e10, nodes: M0.nodes.map((v, i) => i === 69 ? 1 : v) } };
const pU = withT(pmL, T => { for (let s = 0; s < 4; s++) T.lv[s][0] = 100; T.resL = [7, 7, 7, 5]; });
const stU = S.tarotState(pU);
assert.ok(stU.unlocked && stU.upgOpen && near(stU.mlsbL, 1) && near(stU.lsbL, .06) && near(stU.rateL[0], Math.log10(2) + .06));
const plU = S.planTarot(pU);
assert.ok(plU.buy && plU.buy.i === 0 && plU.buy.s < 3 && near(plU.buy.parts.res, .01));
assert.ok(plU.goal && plU.goal.s === 3 && plU.goal.i === 0 && near(plU.goal.time, (1e6 - 1e5) / 10 ** stU.rateL[3], 1e-3));
assert.ok(plU.options.every(o => o.i === 0) && plU.options.length === 4);
// Plague: save parsing, the starter reticulum, stage runs, rewards, plStats and their hooks (neutral until refine node 103)
const starter = { type: 'Strain', rarity: 'D', level: '0', spreadPower: '0.05', infectivity: '0.1', stealth: '0.1', essence: '0.1' };
const plSave = (nodes, extra = {}) => ({ minerals: { refineNodes: Object.fromEntries(nodes.map(k => [k, { level: 1 }])) }, plague: { virus: { equipedId: 0 }, endoInventory: [starter], ...extra } });
const pq0 = S.profileFromSave(plSave([]));
assert.ok(pq0.plague.inv.length === 1 && pq0.plague.inv[0].type === 3 && pq0.plague.inv[0].rarity === 1 && pq0.plague.equipped === 0 && pq0.plague.statL.every(v => v === -Infinity));
const pqc0 = S.plagueCore(pq0);
assert.ok(!pqc0.unlocked && near(pqc0.lsL, 0) && near(pqc0.ppgL, Math.log10(.25)) && pqc0.virus.sp === .05);
assert.deepEqual(S.plagueVirus({ inv: [], equipped: -1 }), { sp: .01, inf: .01, st: .01, er: null, idx: -1 });
// spread per second at I infected = 0.05·I^0.1·((N−I)/N)^0.9 / immunity; Houses 1 (5 people): the sum of the waits for people 2..5, to within a few frames (leftover progress carries over)
const plSpr = (I, N, imm) => .05 * I ** .1 * ((N - I) / N) ** .9 / imm;
let plExpT = 0; for (let I = 1; I < 5; I++) plExpT += 1 / plSpr(I, 5, 1);
const ph1 = S.simulatePlagueStage(pqc0, 0, 0);
assert.ok(ph1.win && !ph1.estimate && ph1.peak === 5 && Math.abs(ph1.time - plExpT) < 5 / 60, 'Houses 1 ' + ph1.time + ' vs ' + plExpT);
// twice the local speed halves the time (to a frame); the continuous estimate after a tiny budget agrees within 5 %
assert.ok(Math.abs(S.simulatePlagueStage({ ...pqc0, lsL: Math.log10(2) }, 0, 0).time - ph1.time / 2) < 5 / 60);
const pt1 = S.simulatePlagueStage(pqc0, 1, 0), pt1e = S.simulatePlagueStage(pqc0, 1, 0, { budget: 30 });
assert.ok(pt1.win && pt1e.win && pt1e.estimate && Math.abs(pt1e.time / pt1.time - 1) < .05);
// a stage that cannot be won: on Planets 12 the cure is ready at once and pushes the infected back to 0
const pl12 = S.simulatePlagueStage(pqc0, 4, 11);
assert.ok(!pl12.win && pl12.lose && pl12.time < 60);
assert.ok(!S.simulatePlagueStage(pqc0, 1, 11, { maxTime: 3600 }).win);   // Towns 12 needs far more than an hour
const pu0 = S.simulateUniverse(pqc0, { horizon: 60 });
assert.ok(pu0.lost && pu0.peak >= 1);
assert.ok(near(S.plPeakWithin(0, 0, 1, -1), .25, 1e-6));   // Hermite through 0 → 0 with slopes 1 and −1 peaks at t = 0.5
// rewards: base ÷ (1 + times beaten); refine node 123 ×10, node 124 ^1.05; node 121 with Singularity milestone 3 stops the divisor
assert.ok(near(S.plagueRewardL(pqc0, 0, 11, 3), Math.log10(1000 / 4)) && near(S.plagueRewardL(pqc0, 4, 11, 0), 16 + Math.log10(3)));
const pcR = S.plagueCore(S.profileFromSave(plSave([102, 122, 123])));
assert.ok(near(S.plagueRewardL(pcR, 0, 11, 3), 4 * 1.05 - Math.log10(4)));
const pcN = S.plagueCore(S.profileFromSave({ ...plSave([102, 120]), singularity: { singMilestonesSingularity: [{}, {}, { reached: true }] } }));
assert.ok(pcN.noDivide && near(S.plagueRewardL(pcN, 0, 11, 3), 3));
// auto-repeat farming over an hour: Houses 1 every 100 s gives 1 + 1/2 + … + 1/36
let plHs = 0; for (let k = 1; k <= 36; k++) plHs += 1 / k;
assert.ok(near(S.plagueFarmL(pqc0, 0, 0, 0, 100), Math.log10(plHs)) && near(S.plagueFarmL(pqc0, 0, 0, 0, 7200), Math.log10(.5)));
// plStats: effects at zero are neutral; Max stage 10 → ^1.1; Max Universe infected 100 → 1 + L²·(1.15 + L/75)^L with L = log10(101)
assert.ok([0, 1, 2, 3, 4, 5].every(i => S.plagueStatEffL(i, -Infinity) === 0));
assert.ok(near(S.plagueStatEffL(0, 1), Math.log10(1.1)) && near(S.plagueStatEffL(5, 2), Math.log10(1 + Math.log10(101) ** 2 * (1.15 + Math.log10(101) / 75) ** Math.log10(101))));
assert.ok(near(S.plagueStatEffL(3, 3, Array(200).fill(1)), 1.25 * S.plagueStatEffL(3, 3)));
// crafting: ERP for level 0 is 100; rarity chances sum to 1 and start at the game's defaults
assert.ok(near(S.erpNeedL(0), 2) && S.erpNeedL(201) > S.erpNeedL(200));
assert.ok([1, 1.5, 2.5, 7, 15, 50, 500, 1e5].every(l => near(S.erChances(l).reduce((a, b) => a + b, 0), 1)));
assert.ok(S.erChances(1).every((x, i) => near(x, [.05, .75, .16, .03, .009, .001][i])) && S.erChances(1e5)[5] === 1);
// hooks: neutral while Plague is locked, then gold ^ Max stage effect, Ace ^ Max infected effect, golden resources × Max PlP effect
const plStats = { plagueStats: { MaxStage: { value: '10' }, MaxInfected: { value: '1e100' }, MaxPlP: { value: '1e10' } } };
const ppL = { ...pAt, plague: S.profileFromSave(plSave([], plStats)).plague }, ppU = { ...pAt, minerals: { ...M0, nodes: M0.nodes.map((v, i) => i === 102 ? 1 : v) } };
assert.deepEqual(S.plagueMods(ppL), { ...S.PM0, stealth: .1 });
assert.deepEqual(S.simulateAttacks(ppL, { marks: [600] }).marks[0], ga);
const gU0 = S.simulateAttacks(ppU, { marks: [600] }).marks[0], gU = S.simulateAttacks({ ...ppU, plague: ppL.plague }, { marks: [600] }).marks[0];
assert.ok(near(S.plagueMods({ ...ppU, plague: ppL.plague }).goldPow, 1.1) && gU.goldL > gU0.goldL);
const pqT = withT({ ...pm, achList: [390] }, T => { T.lv[0][0] = 100; });
const rqT0 = S.tarotState(pqT).rateL[0], pqTP = { ...pqT, minerals: { ...pqT.minerals, nodes: M0.nodes.map((v, i) => i === 102 ? 1 : v) }, plague: ppL.plague };
assert.ok(near(S.tarotState({ ...pqT, plague: ppL.plague }).rateL[0], rqT0) && near(S.tarotState(pqTP).rateL[0], Math.log10(2) * 2));
assert.ok(near(S.goldMult(pqTP, S.tarotState(pqTP).T), 10 ** S.plagueStatEffL(3, 10)) && S.goldMult({ ...pqT, plague: ppL.plague }, S.tarotState(pqT).T) === 1);
// H37: Pentacle 12's game speed is LogPow(gsb, stealth) with the virus stealth, NaN without Plague data
assert.ok(Number.isNaN(S.tarotGsbL(10, 2, 11, [0, 0, 0, 0], false)) && near(S.tarotGsbL(10, 2, 11, [0, 0, 0, 0], false, .1), S.logPowL(10, .1)));
const plRep = S.plagueReport(pq0, { maxTime: 86400 });
assert.ok(plRep.stages.length === 60 && plRep.best && plRep.best.g === 0 && plRep.stages.filter(s => s.open).length === 1 && plRep.universe.lost);
// Singularity: requirement table, exact atom growth across the penalty thresholds, hooks neutral before the first Singularity, advisor
const sgMs = n => Array.from({ length: 13 }, (_, i) => ({ reached: S.SG_MS[i] <= n }));
const sgP = (sg, nodes = {}, extra = {}) => S.profileFromSave({ minerals: { refineNodes: { 120: { level: 1 }, ...nodes } }, singularity: { singMilestonesSingularity: sgMs(Number(sg.singularity || 0)), ...sg }, ...extra });
const sgR = S.SG_READY, L = Math.log10;
assert.ok([0, 5, 9].every(n => S.singReqL(n) === sgR));
assert.deepEqual([10, 19, 20, 24, 25, 49, 50, 69, 70, 99, 100].map(S.singReqL), [320, 500, 520, 584, 600, 984, 1000, 1190, 1200, 4071, 4200]);
assert.ok(near(S.singReqL(101), 4620) && near(S.singReqL(110), 4200 * 1.1 ** 10));
const sp0 = S.profileFromSave({});
assert.ok(sp0.singularity.count === 0 && sp0.singularity.multL === 0 && sp0.singularity.atomsL === 0 && S.singMods(sp0) === S.SG0);
// singMult 1e30: gain 30·0.02 = 0.6 dex per second; ÷2 from 1e10, ÷1.2 from 1e50, ÷1.18 from 1.4e154: 1e60 after 10/0.6 + 40/0.3 + 10/0.25 = 190 s
const sc12 = S.singCore(sgP({ singularity: '12', singMult: '1e30', atoms: '1' }));
assert.ok(near(sc12.growthL(30, 0), .6) && near(sc12.growthL(30, 10), .3) && near(sc12.growthL(30, 100), .25) && near(sc12.growthL(30, 200), .25 / 1.18));
assert.ok(near(S.singGrow(sc12, 30, 0, 60).t, 10 / .6 + 40 / .3 + 10 / .25, 1e-9));
assert.ok(near(S.singGrow(sc12, 30, 0, Infinity, 100).aL, 10 + .3 * (100 - 10 / .6), 1e-9));
// up to 1e360 (the requirement at 12): + 1.6e256 (÷1.4) and 1.8e308 (÷8) on the way
const sgH = [[0, 10, 1], [10, 50, 2], [50, L(1.4) + 154, 2.4], [L(1.4) + 154, L(1.6) + 256, 2.4 * 1.18], [L(1.6) + 256, sgR, 2.4 * 1.18 * 1.4], [sgR, 360, 2.4 * 1.18 * 1.4 * 8]];
assert.ok(near(S.singGrow(sc12, 30, 0, 360).t, sgH.reduce((a, [x, y, d]) => a + (y - x) / (.6 / d), 0), 1e-9));
// refine nodes 126/127 remove two penalties, Rank 30 a third; tree node 3.1 (level 1: 1 + 0.01·(1 + 0.1·Rank) = 1.04 at Rank 30) weakens the 1.8e308 one to 1 + 7/1.04
const scN = S.singCore(sgP({ singularity: '12', singMult: '1e30', treeNodes: { 0: { level: 1 }, 1: { level: 1 }, 2: { level: 1 } } }, { 125: { level: 1 }, 126: { level: 1 } }, { particles: { rank: '30' } }));
assert.ok(near(scN.NE[2], 1.04) && near(scN.growthL(30, 300), .3) && near(scN.growthL(30, 309), .3 / (1 + 7 / 1.04)));
// game speed: real times halve; the first Singularity needs nothing and atoms do not grow before it
const rG = S.singularityReport({ ...sgP({ singularity: '12', singMult: '1e30' }), gameSpeed: 2 }), r1 = S.singularityReport(sgP({ singularity: '12', singMult: '1e30' }));
assert.ok(near(rG.plan.runs[0].time * 2, r1.plan.runs[0].time) && near(r1.plan.runs[0].time, S.singGrow(sc12, 30, 0, 360).t));
assert.ok(S.singularityReport(sgP({})).ready && S.singularityReport(sgP({})).plan === null);
// advisor: a small gain keeps growing to the requirement; a gain that doubles log10(mult) makes quick Singularities at 1.8e308 worth it
const rS = S.singularityReport(sgP({ singularity: '12', singMult: '1e30' }), { gainL: 25 }), rB = S.singularityReport(sgP({ singularity: '12', singMult: '1e30' }), { gainL: 60 });
assert.ok(rS.plan.best.k === 0 && rB.plan.best.k >= 1 && rB.plan.best.time < rB.plan.runs[0].time && near(rS.gainL, 25));
// back-solved factor product: the next gain is (P − 1) / M^0.5 with the new mult
assert.ok(near(rB.plan.runs[1].multL, Math.log10(10 ** 60 + 10 ** (60 + 15 - 30))));
// below 10 Singularities every Singularize at 1.8e308 counts; tree advice: node 3.1 speeds up nothing below the requirement, so the cheapest node is named
const r5 = S.singularityReport(sgP({ singularity: '5', singMult: '1e30', atoms: 'e425', treeNodes: { 0: { level: 1 }, 1: { level: 1 } } }), { gainL: 25 });
assert.ok(r5.plan.now && r5.plan.best.k === 0 && r5.plan.cycles.length === 5 && r5.advice.why === 'cheapest' && r5.tree[2].canBuy && near(r5.tree[2].costL, 420));
// above the requirement at 12 Singularities node 3.1 shortens the next run, and buying it right before Singularizing is free
const r12 = S.singularityReport(sgP({ singularity: '12', singMult: '1e30', atoms: 'e1000', treeNodes: { 0: { level: 1 }, 1: { level: 1 } } }), { gainL: 25 });
assert.ok(r12.tree[2].saved > 0 && r12.tree[2].free && ['speed', 'free'].includes(r12.advice.why));
// tree costs: base × growth^(level·(ascension + 1)), refine node 169 caps the level at 5, relic 71 roots the cost; level steps 2/4/5
const scT = S.singCore(sgP({ singularity: '5' }, { 168: { level: 1 }, 171: { level: 1 } }));
assert.ok(near(scT.nodeCostL(12, 8, 1), 1000 + 10 * 5 * 2) && near(S.singCore(sgP({ singularity: '5' })).nodeCostL(12, 8, 1), 1160) && scT.nextLv(3) === 5 && scT.nextLv(7) === 10);
assert.ok(near(S.singCore(sgP({ singularity: '5' })).nodeCostL(0, 2, 150), (300 + 5 * 2 * 151) * 1.5 ** 2));
// Singular zodiacs: Leo (Fire) Divine level 20 has two stats, its own (sacrifice points ^) and the next Fire one (attack exponent ×)
const lz = { sign: 4, rarity: 8, level: 20 }, lsc = 1.6 * 1.04 ** 8;
assert.ok(near(S.singZodiacScore(lz), lsc) && S.singZodiacStats(lz).join() === '1,2' && S.singZodiacStats({ sign: 11, rarity: 13 }).join() === '11,9,10');
const pz = sgP({ singularity: '40', singMult: '1e30', housesInventory: [{ sign: 'Leo', rarity: 'Divine', level: '20' }] });
assert.ok(near(S.singCore(pz).Z[2], S.singZodiacStat(2, lsc)) && near(S.singZodiacStat(2, lsc), 1.02 + .04 * lsc) && S.singCore(pz).Z[0] === 1 && near(S.singMods(pz).atkExp, S.singZodiacStat(2, lsc)));
// hooks: count 0 leaves the attack simulation unchanged; after 2 Singularities: gold ^1.04 (wiki effect), element factors ^0.001, golden resources penalty
assert.deepEqual(S.simulateAttacks({ ...pAt, singularity: S.profileFromSave({ singularity: { singularity: '0', atoms: 'e100' } }).singularity }, { marks: [600] }).marks[0], ga);
const pA2 = { ...pAt, singularity: sgP({ singularity: '2' }).singularity };
assert.ok(near(S.singMods(pA2).goldPow, 1.04) && S.singMods(pA2).f12Pow === .001 && S.singMods(pA2).goldenPost === 2);
const gA2 = S.simulateAttacks(pA2, { marks: [600] }).marks[0];
assert.ok(ga.goldL > 0 && gA2.goldL > ga.goldL && gA2.level === ga.level);
// golden resources after the first Singularity: ^0.25 ÷ 100 above 1, ^1.02 with progression milestone 5
assert.ok(near(S.goldGain(3, 1, 0), S.goldGain(3, 1)) && near(S.goldGain(1100, 1, 2), S.goldGain(1100, 1) ** .25 / 100) && near(S.goldGain(1100, 1, 1), S.goldGain(1100, 1) ** 1.02));
// elements: atoms milestone 4 takes 300 off the log10 cost of each tree's last node
const pE = S.profileFromSave({ singularity: { singularity: '1', singMilestonesAtoms: [{}, {}, {}, { reached: true }] } });
assert.ok(S.elemCostL(pE.elements, 0, 10) === S.ELEM_COSTL[0][10] - 300 && S.elemCostL(S.profileFromSave({}).elements, 0, 10) === S.ELEM_COSTL[0][10]);
// max atoms refine point power: 1 up to 1e10000, then 1 + (log10 − 1e4)/1e5 with softcaps
assert.ok(S.rfpMaxAtomsPow(5000) === 1 && near(S.rfpMaxAtomsPow(1e5), 1.9) && near(S.rfpMaxAtomsPow(2e5), 2 * (2.9 / 2) ** .25));
// Particles: production formula, prices, requirements, prestige bonus, hooks neutral without Particles, simulation and advisor sanity
const ptP = (pa, nodes = {}, extra = {}) => S.profileFromSave({ minerals: { refineNodes: { 136: { level: 1 }, ...nodes } }, particles: pa, ...extra });
const ptLv = (g = 0, m = 0, e = 0, t = 0) => ({ generator: { level: String(g) }, multiplier: { level: String(m) }, empowerer: { level: String(e) }, tetrator: { level: String(t) } });
const ptInc = (pa, t = 0, nodes) => { const k = S.ptCore(ptP(pa, nodes)); return k.incL(S.ptState(k.P), t); };
const pt0 = S.profileFromSave({});
assert.ok(pt0.particles.rank === 0 && pt0.particles.capL === 4 && pt0.particles.amtL.every(x => x === -Infinity) && S.ptMods(pt0) === S.PT0 && !S.ptCore(pt0).unlocked);
// Rank 0: no Alpha; Rank 1 with one generator level: 0.01 per second; Rank 5 and 10 levels: base 0.01·5·(1 + 0.1·10) → G = 1 → income (1 + 1) − 1 = 1
assert.ok(ptInc({ rank: '0', alphaProduction: ptLv(1) }) === -Infinity && near(ptInc({ rank: '1', alphaProduction: ptLv(1) }), -2) && near(ptInc({ rank: '5', alphaProduction: ptLv(10) }), 0, 1e-12));
// multiplier 1 + 0.1·level; empowerer softcap above 5, tetrator softcap above 2 (on the logarithm)
assert.ok(near(ptInc({ rank: '5', alphaProduction: ptLv(10, 2) }), Math.log10(1.2), 1e-12));
const ptE = S.ptCore(ptP({ rank: '5', alphaProduction: ptLv(10, 0, 1000, 300) })), ptF = ptE.effs(S.ptState(ptE.P), 0);
assert.ok(near(ptF.E, 5 * (11 / 5) ** .1) && near(ptF.T, 2 * 2 ** .25) && near(ptE.incL(S.ptState(ptE.P), 0), Math.log10(10 ** (Math.log10(2) ** ptF.T) - 1), 1e-12));
// refine nodes 139 (×2) and 149 (×100) on the Alpha generator base; Tier 1: Alpha generator ×(Beta + 1)^0.2 and Beta generator × Tier
assert.ok(near(ptInc({ rank: '1', alphaProduction: ptLv(1) }, 0, { 138: { level: 1 }, 148: { level: 1 } }), -2 + Math.log10(200), 1e-12));
assert.ok(near(ptInc({ rank: '1', tier: '1', beta: '1e10', alphaProduction: ptLv(1) }), -2 + .2 * Math.log10(1e10 + 1), 1e-9));
// prestige bonus: Alpha 1e21 prestiged → (1 + 0.5·log10(10))^4.5 on the Beta generator; Delta below 1e50 makes no epsilon
assert.ok(S.ptPBL(0, -Infinity) === 0 && near(S.ptPBL(0, 21), 4.5 * Math.log10(1.5)) && S.ptPBL(3, 50) === -Infinity && near(S.ptPBL(3, 100), .25 * Math.log10(2), 1e-9));
assert.ok(near(ptInc({ tier: '1', betaProduction: ptLv(1), alphaPrestiged: '1e21' }, 1), -2 + 4.5 * Math.log10(1.5), 1e-12));
// prices: first generator levels free (Beta needs Tier 1), Alpha generator 1.5^(L − 1), tetrator formula, scalings above level 500 / 60
const g0 = { tier: 0, tetr: 0, pent: 0 };
assert.ok(S.ptCostL(0, 0, 0, g0) === -Infinity && S.ptCostL(0, 0, 1, g0) === 0 && near(S.ptCostL(0, 0, 3, g0), 2 * Math.log10(1.5)) && S.ptCostL(1, 0, 0, g0) === 0 && S.ptCostL(1, 0, 0, { ...g0, tier: 1 }) === -Infinity);
assert.ok(S.ptCostL(2, 1, 0, g0) === 1 && near(S.ptCostL(2, 1, 3, g0), 1 + 3 * Math.log10(5)) && S.ptCostL(0, 3, 0, g0) === 25 && near(S.ptCostL(0, 3, 3, g0), 25 + 8 * (1.13 ** 3 - 1) + 4 * 3));
assert.ok(near(S.ptCostL(1, 0, 600, g0), 600 * Math.log10(1.5) * 2) && near(S.ptCostL(1, 2, 70, g0), (3 + 70 * Math.log10(20)) * 1.6));
// Rank requirements (log10 Alpha), relic 73 roots them; Tier/Tetr/Pent requirements with refine nodes 152 and 183 (−1 each) and 160 (÷1.2, rounded up)
assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(n => S.rankReqL(n)), [-Infinity, 0, 1, Math.log10(50), Math.log10(160), Math.log10(500), 3]);
assert.ok(near(S.rankReqL(10), 3 + 4 ** 1.9 * Math.log10(2) - Math.log10(2)) && near(S.rankReqL(15), 3 + 9 ** 1.9 * Math.log10(2) - 1) && near(S.rankReqL(10, 2), S.rankReqL(10) / 2));
const ptK0 = S.ptCore(ptP({})), ptK1 = S.ptCore(ptP({}, { 151: { level: 1 }, 182: { level: 1 }, 159: { level: 10 } }));
assert.ok(ptK0.tierReq(0) === 10 && ptK0.tetrReq(1) === 8 && ptK0.pentReq(2) === 5 + Math.floor(2 * 1.7) && ptK1.tierReq(0) === Math.ceil(8 / 1.2) && ptK1.tetrReq(0) === 4);
// ETP and spark prices
assert.ok(S.etpPrice(0, 0) === 1000 && S.etpPrice(17, 0) === 9500 && S.etpPrice(18, 0) === 1e4 && S.etpPrice(19, 0) === 10100 && S.etpPrice(3, 900) === 1600 && S.etpPrice(0, 500) === 1000 && S.sumETP(0, 2, 1, 0) === 2500);
assert.ok(S.sparkCost(0) === 1000 && S.sparkCost(90) === 1e4 && S.sparkCost(91) === 10010 && S.sparkCost(9091) === 1e5 && S.spawnedSC(5e4) === 5e4 && S.spawnedSC(2e5) < 2e5);
// sparks from the save: effects as stored, used on the other tabs only when equipped
const ptSp = ptP({ rank: '8', equippedSparks: { 0: { type: 'Orange', rarity: 'CPlus', baseMastery: '100', effect: '1.5', epsilonEffect: '2' } }, sparkInventory: { 0: { type: 'Yellow', rarity: 'S', effect: '3' } } });
assert.ok(ptSp.particles.eq[0].rarity === 4 && ptSp.particles.inv[0].rarity === 9 && near(S.ptMods(ptSp).atkExp, 1.4 * 1.5) && S.ptMods(ptSp).goldPow === 1);
// hooks: grades 0 and no sparks leave attacks unchanged; Rank 8 raises the attack exponent, Tetr 2 gold ^1.02, Rank 14 / Tetr 1 luck, Tier 3 refine points
assert.deepEqual(S.simulateAttacks({ ...pAt, particles: pt0.particles }, { marks: [600] }).marks[0], ga);
const gP = S.simulateAttacks({ ...pAt, particles: ptP({ rank: '8', tetr: '2' }).particles }, { marks: [600] }).marks[0];
assert.ok(gP.goldL > ga.goldL && near(S.ptMods(ptP({ tetr: '2' })).goldPow, 1.02));
assert.ok(near(S.ptMods(ptP({ rank: '14', tetr: '1' })).luckPow, 1.14 * 1.1) && near(S.ptMods(ptP({ rank: '10', tier: '3' })).rfpPow, 1.04) && near(S.ptMods(ptP({ rank: '20', tier: '1' })).goldenMul, 420));
assert.ok(near(S.goldGain(3000, 1, 0, 1.5), (100 * S.goldGain(3000, 1)) ** 1.5 / 100) && S.goldGain(3000, 1, 0, 1) === S.goldGain(3000, 1));
// Singularity reads the grades from Particles: Rank 30 removes the 1.6e256 atom penalty
assert.ok(S.singCore(sgP({ singularity: '12', singMult: '1e30' }, {}, { particles: { rank: '30' } })).pens.find(q => near(q.th, Math.log10(1.6) + 256)).on === false);
// simulation: a constant 0.01 per second gives 1 Alpha in 100 s; prestige resets the particle and lower ones unless automatic
const ptS = S.simulateParticles(ptP({ rank: '1', alphaProduction: ptLv(1) }), { marks: [100] }).marks[0];
assert.ok(near(ptS.amtL[0], 0, 1e-9) && ptS.rank === 1);
const ptK2 = S.ptCore(ptP({ alpha: '1e25', beta: '1e60', betaProduction: ptLv(5, 3) })), st2 = S.ptState(ptK2.P);
assert.ok(ptK2.prestige(st2, 1) && st2.amtL[0] === -Infinity && st2.amtL[1] === -Infinity && st2.lv[1].join() === '1,0,0,0' && near(st2.presL[1], 60));
const ptK3 = S.ptCore(ptP({ alpha: '1e25' }, { 169: { level: 1 } })), st3 = S.ptState(ptK3.P);
assert.ok(ptK3.auto[0] && ptK3.prestige(st3, 0) && near(st3.amtL[0], 25) && near(st3.presL[0], 25));
// grade-ups: Rank resets Alpha (not with refine node 153), Tier resets Rank, Alpha and Beta
const st4 = S.ptState(ptK2.P); st4.rank = 3; st4.amtL[0] = 3; ptK2.gradeOne(st4, 0);
assert.ok(st4.rank === 4 && st4.amtL[0] === -Infinity);
const st5 = S.ptState(ptK2.P); st5.rank = 10; st5.amtL[2] = 5; ptK2.gradeOne(st5, 1);
assert.ok(st5.tier === 1 && st5.rank === 0 && st5.amtL[1] === -Infinity && st5.amtL[2] === 5);
// advisor: free first generator levels are named apart; a fresh save Ranks up first; with 5 Alpha buy 4 more generator levels (1 + 1.5 + 2.25); Rank 2 (1 Alpha) in 100 s at 0.01/s (steps are 3 % of the time since the last reset)
const ptA = S.planParticles(ptP({ rank: '1' }), { len: 3600 }), ptA0 = S.planParticles(ptP({}), { len: 3600 }), ptA5 = S.planParticles(ptP({ rank: '1', alpha: '5' }), { len: 3600 });
assert.ok(ptA.best === null && ptA.freeGen.join() === '0' && ptA0.best.kind === 'grade' && ptA0.best.g === 0 && ptA0.best.gain > 0);
assert.ok(ptA5.best.kind === 'upg' && ptA5.best.t === 0 && ptA5.best.u === 0 && ptA5.best.n === 4 && near(ptA5.best.costL, Math.log10(1 + 1.5 + 2.25)));
const ptR = S.particlesReport(ptP({ rank: '1', alphaProduction: ptLv(1) }), { len: 600 });
assert.ok(ptR.times[0].time >= 100 && ptR.times[0].time < 104 && ptR.times[1].time > ptR.times[0].time && ptR.sim.marks.length === 2 && ptR.sim.marks[1].rank >= 2 && ptR.prestige.list.every(o => o.payoff === undefined));
assert.ok(ptR.plan.options.every((o, i, a) => i === 0 || a[i - 1].gain >= o.gain));
{ // IP planner: a synthetic Infinity-stage player; purchases are held fixed and neutral defaults keep the Eternity sim unchanged
  const base = S.profileFromSave({ infinity: {}, eternity: {} });
  const p = { ...base, inf: { IPL: 12, infsL: 5, upg: [...Array(33).keys()], gens: [10, 5, 3, 2, 1, 0, 0, 0, 0, 0], stars: 0, starUpg: [0, 0], sdUpg: [0, 0, 0, 0] } };
  const r = S.planIP(p, { prestigeMult: 1.5, prestigeMultAfter: 1.5 }, { steps: 3 });
  assert.equal(r.broken, false);
  assert.ok(r.start.inf && r.start.time > 0, 'reaches the next Infinity');
  assert.ok(r.steps.length >= 1 && r.steps[0].payback < Infinity, 'buys something that pays back');
  assert.ok(r.steps[0].time <= r.start.time + 1e-9, 'first purchase does not slow the Infinity');
  assert.ok(S.ipOptions(p.inf, S.derive(p)).every(o => o.kind !== 'upg' || S.IU_COL[o.id] <= 19), 'only upgrades next to owned columns are open');
  const fresh = S.simulate(base, { maxTime: 300 }), seeded = S.simulate({ ...base, inf: p.inf }, { maxTime: 300 });
  assert.equal(fresh.scoreL, seeded.scoreL, 'Infinity state in the profile is ignored unless the planner seeds it');
}
{ // DP spend before a goal: nothing to buy without Dilation or DP
  const b0 = S.profileFromSave({ infinity: {}, eternity: {} });
  assert.equal(S.spendDPFor(b0, {}, { kind: 'supernova', rp: [0, 0, 0, 0, 0, 0] }), null);
}
{ // path planner: time passing banks DP, turns Lab Points into RP and spends EP on Lab levels; steps add up
  const b0 = S.profileFromSave({ infinity: {}, eternity: {} });
  const q = { ...b0, maxAnimals: 81, maximumRP: 10, lab: { levels: [10, 5, 1], ptsL: S.rpCostL(10) - 1e-9, maxRP: 10, epL: 5 },
    dil: { ...b0.dil, maxScoreL: 5000, dpL: -Infinity } };
  const t = S.passTime(q, 3600, 2);
  assert.ok(t.q.maximumRP > 10 && t.rpGained === t.q.maximumRP - 10, 'Lab Points became RP');
  assert.ok(t.q.dil.dpL > 0, 'DP income was banked');
  assert.ok(t.labBuy && t.labBuy.some(Boolean), 'EP bought Lab levels');
  const single = S.passTime(q, 3600, 2, 3600);
  const beforePayout = S.passTime({ ...q, lab: { ...q.lab, epL: -Infinity } }, 3600, -Infinity);
  assert.deepEqual(single.labBuy, t.labBuy);
  assert.equal(single.q.lab.ptsL, beforePayout.q.lab.ptsL, 'the first payout cannot boost earlier Lab income');
  S.planPath(b0, {}, { maxSteps: 2, budget: 10 }).then(r => {
    assert.ok(r.steps.length >= 1 && r.steps.every((st, i) => st.time > 0 && Math.abs(st.total - (i ? r.steps[i - 1].total : 0) - st.time) < 1e-6), 'step times add up');
    console.log('Passed path planner run.');
  });
}
{ // in-game macro: runs steps while the owned blocks cover them and nothing manual changes, stops with the reason
  const b0 = S.profileFromSave({ infinity: {}, eternity: {} });
  const rp = b0.rp.slice(), ec = { kind: 'ec', ec: 10, difficulty: 2, time: 30, rp }, farm = { kind: 'farm', time: 99.2, rp };
  const pre = { ...b0, achList: [70, 74, 84] };
  let m = S.pathMacro(pre, [farm, ec]);
  assert.deepEqual(m.lines, ['WaitForSeconds(100)']);
  assert.equal(m.stop.why, 'block'); assert.equal(m.stop.ach, 170); assert.equal(m.stop.step, 1);
  assert.equal(m.own.Eternate, true); assert.equal(m.own.Dilate, false);
  const late = { ...b0, achList: [84, 121, 170] };
  m = S.pathMacro(late, [ec, { kind: 'dilation', time: 12.5, rp }, { kind: 'supernova', level: 40, rp }]);
  assert.deepEqual(m.lines, ['EnterEC(10, 2, True)', 'Dilate(True)', 'WaitForSeconds(13)', 'Dilate(False)']);
  assert.equal(m.stop.why, 'supernova'); assert.equal(m.steps, 2);
  assert.equal(S.pathMacro(late, [{ ...ec, rp: rp.map((v, i) => v + i) }]).stop.why, 'rp', 'a new RP build is manual');
  assert.equal(S.pathMacro(late, [{ ...ec, dpBuy: { buys: [{ du: 1, from: 0, n: 1 }] } }]).stop.why, 'du', 'DU purchases are manual');
}
console.log('Passed save parsing, simulator invariants, RP optimizer, Supernova plan, EP farming, animal, Lab, automation, AP, game speed, Dilation, Unity, Attacks, Minerals, Elements, Tarot, Plague, Singularity, Particles, IP planner, path planner and macro checks.');
