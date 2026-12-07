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
assert.equal(S.simulate({ ...base, ec: 10 }).unsupported.includes('Dilation'), true);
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
console.log('Passed save parsing, simulator invariants, RP optimizer, Supernova plan and EP farming checks.');
