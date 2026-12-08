// Revolution Idle Eternity Challenge run simulator (Eternity stage: no Dilation, Unity or later systems).
// Our own reimplementation of the game's per-frame update, written from formulas observed in the game.
// All large quantities are stored as base-10 logarithms ("L" suffix); -Infinity means zero.
// Runs in a browser Web Worker (sim-worker protocol at the bottom) and in Node (module.exports).
'use strict';
(function (root) {
const LOG2 = Math.log10(2), MAXL = Math.log10(1.7977) + 308, BRKL = Math.log10(1.79) + 308;
const NEG = -Infinity;
const lAdd = (a, b) => a === NEG ? b : b === NEG ? a : a > b ? a + Math.log10(1 + 10 ** (b - a)) : b + Math.log10(1 + 10 ** (a - b));
// a - b in log space; returns -Infinity when b >= a
const lSub = (a, b) => b === NEG ? a : b >= a ? NEG : a + Math.log10(1 - 10 ** (b - a));
const L = x => Math.log10(x);
// floor of a log-space value, kept in log space (exact below 1e15)
const lFloor = x => x < 15 ? (x < 0 ? NEG : L(Math.floor(10 ** x + 1e-9))) : x;

// ---------------------------------------------------------------- static game data
const CIRCLE_COST = [4, 100, 1e3, 1e4, 1e6, 1e9, 1e12, 1e15, 1e18, 1e27].map(L);
const GEN_BASE = [0, 2, 5, 8, 13, 20, 30, 45, 60, 75];           // log10 base cost
const GEN_INC = [1, 2, 3, 4, 6, 8, 10, 15, 20, 25];               // log10 cost growth
// Infinity upgrade costs (IP), index = upgrade id
const IU_COST = [1, 1, 1, 1, 3, 3, 3, 3, 3, 3, 5, 16, 32, 16, 128, 128, 256, 300, 400, 512, 600, 1024, 1024, 2048, 2048, 2048, 2048,
  5000, 5000, 5000, 1e6, 2e6, 1e6, 2e11, 1e11, 1e11, 1e12, 3e12, 1e12, 1e21, 1e27, 1e33].map(L);
const SD_UPG = [[6, 6, 9], [9, 3, 1e20], [12, 6, 49], [18, 6, 99]];   // [log base cost, log cost growth, max]
const ETR_MIL = [1, 2, 3, 5, 7, 8, 12, 14, 16, 32, 100];
const ANIMAL_MIL = [1, 4, 7, 10, 20, 48, 81];
const EC_MIL = [3, 5, 8, 10, 30, 32, 35, 50];
// EC tables: penalty and goal (log10) by difficulty 1..6, reward by completed difficulty 0..5
const EC_PENALTY = [[20, 128, 512, 2000, 7500, 1e236], [.5, .4, .3, .2, .1, .001], [1, 1, 1, 1, 1, 1], [10, 15, 20, 30, 50, 1e10],
  [.1, .07, .05, .03, .01, .001], [1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1], [.05, .04, .03, .02, .01, .001], [1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1]];
const EC_GOAL = [[30000, 30000, 30000, 30000, 30000, 1e15], [150, 142, 240, 13000, 5600, 5e10], [12000, 18000, 30000, 40000, 50000, 1.5e13],
  [15000, 25000, 50000, 60000, 70000, 1.5e13], [60000, 70000, 80000, 150000, 200000, 8.7e13], [80000, 120000, 200000, 400000, 750000, 3.33e15],
  [100000, 120000, 150000, 200000, 250000, 2.66e14], [160000, 200000, 250000, 250000, 180000, 6.2e15], [210000, 225000, 300000, 450000, 700000, 5.8e15],
  [6, 10, 100, 308, 1000, 5.6e15]];
const EC_REWARD = [[1, 2, 4, 7, 12, 20], [0, .03, .05, .07, .1, .2], [0, 1, 3, 5, 10, 20], [1, 1.03, 1.05, 1.07, 1.1, 1.15], [1, 1.5, 2, 4, 10, 20],
  [1, 1.05, 1.1, 1.15, 1.2, 1.3], [0, 5, 10, 15, 20, 30], [1, 1.02, 1.04, 1.07, 1.1, 1.2], [1, 1.1, 1.2, 1.3, 1.4, 1.5], [1, 10, 50, 150, 400, 1000]];
const GM_SOFT = [[1000, .1], [1e4, .15], [2e4, .15], [3e4, .2], [4.5e4, .25], [6e4, .3], [8e4, .3], [1e5, .3], [1.2e5, .35], [1.5e5, .35],
  [1.8e5, .3], [2e5, .25], [2.5e5, .2], [3e5, .15], [3.5e5, .1], [5e5, .05]];
const GM_LOGSOFT = [[1e6, .5], [2e6, .3], [5e6, .2], [1e7, .1], [1e14, .18]];

// Supernova score requirement (log10) for going from level lv to lv+1
const SN_REQ = [50000, 60000, 70000, 80000, 96000, 108000, 120000, 135000, 150000, 170000, 180000, 190000, 200000, 215000,
  230000, 250000, 280000, 300000, 330000, 360000, 400000, 500000, 600000, 1000000, 1200000, 1300000, 1500000,
  1600000, 1750000, 1900000, 2000000, 2200000, 3000000, 3500000, 4000000, 5000000, 6500000, 8000000, 10000000,
  11000000, 12000000, 15000000];
function supernovaReqL(lv, treeExp = 1) {
  let E = lv < 42 ? SN_REQ[lv] : Math.round(16500000 * 1.1 ** (lv - 42));
  E = E ** treeExp;   // Dilation Tree Top-3 lowers the requirement exponent
  if (lv >= 100) {
    E *= 1 + .1 * (lv - 99); E = E ** (1 + .01 * (lv - 99));
    if (lv > 179) { E *= 1 + .1 * (lv - 179); E = E ** (1 + .015 * (lv - 179)); }
    E = Math.min(E, 1e256);
  }
  return E;
}

function starCostL(n) {
  if (n < 18) return L(1.001) + 33 + 3 * n;
  if (n < 32) return L(1.001) + 87 + 7 * (n - 18);
  return L(1.001) + 200 + 15 * (n - 32);
}

// ---------------------------------------------------------------- Unity layer (neutral before Unity)
// Z[k] zodiac stat totals (planet-equipped zodiacs), S[k] sacrifice stats, P[k] planet stats, UB Unity bonuses (log10),
// trial flags. Stats 5 (slowdown power), 17 (free lab levels) and 22 (luck add) are additive with neutral 0.
const ZODIAC_STATS = ['MultsGain', 'PromPower', 'CommonExponent', 'AscensionPower', 'LapsSpeed', 'SlowdownPower', 'IPGain', 'InfinityGain',
  'GenExponent', 'MultPerBoughtGen', 'StarBase', 'StardustExponent', 'EternityGain', 'EPGain', 'LabMultPower', 'SupernovaReq', 'DPGain',
  'FreeLabLevels', 'DTPCost', 'CenterDTUEff', 'Ach29Reward', 'GameSpeed', 'LuckAdd', 'ZodiacQualityMult'];
const PLANET_STATS = ['ZodiacQualityMult', 'LuckMult', 'UnityRewards', 'EternityRewards', 'EternityGain', 'InfinityGain', 'DPMult', 'StarCost',
  'GameSpeed', 'LapSpeed', 'SupernovaRewards', 'DilationUpgradesPower'];
const ADD_STATS = new Set([5, 17, 22]);
const TRIAL_TIERS = ['Easy', 'Medium', 'Hard', 'Insane', 'Bonus'];
const PLANETS = ['Sun', 'Mercury', 'Venus', 'Moon', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Chiron', 'Fortune'];
const SIGNS = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
const RARITIES = ['Garbage', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Godly', 'Divine', 'Immortal', 'Ethereal', 'Amazing', 'Prime', 'Rainbow', 'Galactic', 'Ultima'];
// season of a sign: 0 Spring {Aries, Taurus, Pisces}, 1 Summer {Gemini, Cancer, Leo}, 2 Autumn {Virgo, Libra, Scorpio}, 3 Winter {Sagittarius, Capricorn, Aquarius}
const signSeason = sg => sg === 11 ? 0 : sg >= 0 && sg < 11 ? Math.floor((sg + 1) / 3) % 4 : -1;
// candidate stats of a sign: element base (Fire 0, Earth 6, Wind 12, Water 18) + range offset (0/1/2), four in a row
const signStats = sg => { const b = [0, 6, 12, 18][sg % 4] + Math.floor(sg / 4); return [b, b + 1, b + 2, b + 3]; };
// planet bonus by the season of the zodiac on it: [PlanetStatType, value] for Spring, Summer, Autumn, Winter
const PLANET_BONUS = [
  [[0, 1.5], [1, 1.15], [2, 1.1], [3, 1.2]], [[4, 2], [5, 10], [6, 2], [7, .9]], [[8, 1.2], [9, 3], [10, 1.02], [11, 1.05]],
  [[1, 1.2], [2, 1.15], [3, 1.15], [0, 1.3]], [[5, 5], [6, 1.8], [7, .85], [4, 2]], [[9, 2], [10, 1.03], [11, 1.03], [8, 1.1]],
  [[2, 1.1], [3, 1.2], [0, 1.2], [1, 1.1]], [[6, 5], [7, .93], [4, 3], [5, 3]], [[10, 1.04], [11, 1.06], [8, 1.4], [9, 10]],
  [[3, 1.15], [0, 1.25], [1, 1.25], [2, 1.15]], [[7, .9], [4, 2], [5, 100], [6, 2.5]], [[1, 1.5], [1, 1.5], [1, 1.5], [1, 1.5]]];
// Zodiac / sacrifice stat value from a stat score, as log10 (multiplicative stats) or the plain value (stats 5, 17, 22).
// xL = log10(score). Formulas and softcaps from UnityData.GetStatValue.
const sc = (v, T, q) => v > T ? T * (v / T) ** q : v;
const scLo = (v, T, q) => v < T ? T * (v / T) ** q : v;
function statValueL(k, xL) {
  const lg = Math.max(0, xL);   // x = max(1, score)
  const x = 10 ** Math.min(lg, 300);
  let v;
  switch (k) {
    case 0: {   // MultsGain: 10^e with softcaps on e (e = log10(1.35)·x); returned as log10 = e
      let le = L(L(1.35)) + lg;   // log10(e)
      const lin = (T, f) => { if (le > L(T)) le = L(T + f * (10 ** le - T)); };
      if (le < 300) { lin(1000, .1); lin(1e6, .01); } else le += L(.001);
      if (le > 6) le = 6 + .25 * (le - 6);
      if (le > L(6e6)) le = L(6e6) + .01 * (le - L(6e6));
      if (le > 8) le = 8 + .001 * (le - 8);
      if (le > 9) le = 9 * ((le) / 9) ** .01;   // e = 10^(9·(lg(e+1)/9)^0.01)
      return 10 ** le;
    }
    case 1: v = 1.2 ** lg; v = sc(v, 2, .3); v = Math.round(sc(v, 1e8, .05)); v = Math.round(sc(v, 1e50, .025)); return L(v);
    case 2: v = 1 + .016 * lg; v = sc(v, 1.2, .115); v = sc(v, 1.4, .05); return L(v);
    case 3: v = 1.5 ** lg; v = sc(v, 5, .25); v = Math.round(sc(v, 1e15, .06)); v = Math.round(sc(v, 1e100, .03)); return L(v);
    case 4: { let l = lg * L(2); if (l > 100) l = 100 + .03 * (l - 100); return l; }
    case 5: v = Math.round(L(x + 9) ** 1.5); return Math.round(sc(v, 1e6, .015));
    case 6: return L(sc(1 + .025 * lg, 4, .1));
    case 7: { let l = lg * L(3); if (l > 108) l = 108 + .02 * (l - 108); return l; }
    case 8: v = 1 + .024 * lg; v = sc(v, 4, .03); return L(sc(v, 5, .02));
    case 9: return L(sc(1 + .007 * lg, 2, .07));
    case 10: { let l = lg * L(1.8); if (l > 25) l = 25 + .05 * (l - 25); if (l > 250) l = 250 + .01 * (l - 250); return l; }
    case 11: return L(sc(1 + .02 * lg, 3, .075));
    case 12: { let l = lg * L(2); if (l > 64) l = 64 + .02 * (l - 64); return l; }
    case 13: return L(sc(1 + .011 * lg, 1.5, .08));
    case 14: v = 1 + .012 * lg; v = sc(v, 2.5, .15); return L(sc(v, 5, .05));
    case 15: v = 1 / (1 + .02 * lg); v = scLo(v, .8, .1); return L(scLo(v, .5, .05));
    case 16: v = 1 + .05 * lg; for (const [T, q] of [[1.5, .4], [1.6, .15], [1.8, .08], [2, .04]]) v = sc(v, T, q); return L(v);
    case 17: v = Math.round(5 * L(x + 9) ** 3); v = Math.round(sc(v, 1e5, .04)); return Math.round(sc(v, 5e5, .02));
    case 18: v = 1 / (1 + .015 * lg); for (const [T, q] of [[.99, .5], [.95, .1], [.9, .1]]) v = scLo(v, T, q); return L(v);
    case 19: return L(sc(1 + .02 * lg, 500, .05));
    case 20: v = 1 + .005 * lg; for (const [T, q] of [[1.02, .05], [1.03, .1], [1.04, .025]]) v = sc(v, T, q); return L(v);
    case 21: return L(sc(1 + .1 * lg, 2, .03));
    case 22: return .07 * (L(20) + .45 * (lg - L(20)));
    case 23: return L(1 + .04 * lg);
  }
  return 0;
}
// Unity bonuses (log10) from unities u and the planet UnityRewards exponent bp
function unityBonusesL(u, bp = 1) {
  const l = L(Math.max(1, u));
  return { IP: (2 + l) * L(1 + u) * bp, EP: (1 + .25 * l) * L(1 + u) * bp, eter: L(1 + u) * bp, DP: (.5 + .125 * l) * L(1 + 3 * u) * bp };
}
// The Unity layer as the core formulas see it. ZL/SL: log10 of each multiplicative zodiac/sacrifice stat total (additive stats
// 5, 17, 22 hold plain values). P: planet stats. Everything is neutral without Unity.
function unityLayer(p) {
  const u = p.unity || {};
  const ZL = ZODIAC_STATS.map(() => 0);
  for (const z of u.equipped || []) for (const st of z.stats || []) {
    if (!(st.stat >= 0 && st.stat < 24)) continue;
    if (ADD_STATS.has(st.stat)) ZL[st.stat] += st.value; else ZL[st.stat] += st.valueL;
  }
  const SL = ZODIAC_STATS.map((_, k) => u.sacriL && u.sacriL[k] > 0 ? statValueL(k, u.sacriL[k]) : 0);
  const P = PLANET_STATS.map(() => 1);
  for (const z of u.equipped || []) {
    const pi = z.planet, se = signSeason(z.sign);
    if (pi >= 0 && pi < 12 && se >= 0) { const [t, val] = PLANET_BONUS[pi][se]; P[t] *= val; }
  }
  const unities = u.unities || 0;
  const UB = unityBonusesL(unities, P[2]);
  const t = u.trials || {};
  const tier = n => (t[n] || []).concat(Array(6).fill(null)).slice(0, n === 'Bonus' ? 1 : 6).map(x => ({ locked: !!(x && x.locked), completed: !!(x && x.completed) }));
  const trials = { ET: tier('Easy'), MT: tier('Medium'), HT: tier('Hard'), IT: tier('Insane'), B: tier('Bonus') };
  const group = k => trials[k].every(x => x.completed);
  const zsL = k => ZL[k] + SL[k];
  return { unities, ZL, SL, P, UB, trials, group, broken: !!u.broken || group('HT'), zsL, zs: k => 10 ** zsL(k),
    add: k => ZL[k] + SL[k], count: (u.equipped || []).length };
}

// ---------------------------------------------------------------- profile -> constants
function derive(p) {
  const has = new Set(p.animals);
  const A = id => has.has(id);
  const sigma = p.eternities;
  const compChallenges = p.ecDone.reduce((a, b) => a + b, 0);
  const etrMil = ETR_MIL.map(t => sigma >= t);
  // animal milestones count the most animals ever owned, so they survive an animal respec
  const aniMil = ANIMAL_MIL.map(t => Math.max(has.size, p.maxAnimals || 0) >= t);
  const ecMil = EC_MIL.map(t => compChallenges >= t);
  const count = a => a.filter(Boolean).length;
  const ec = p.ec ? p.ec - 1 : -1, d = p.difficulty;   // ec 0 = ordinary Eternity, no challenge
  const reward = p.ecDone.map((c, k) => EC_REWARD[k][Math.min(c, 5)]);   // indexed by completed difficulty
  const inEC = k => k === ec;
  const sn = p.supernova;
  const U = unityLayer(p);
  const dil = dilationState(p);
  // Supernova bonuses are raised to Dilation Upgrade 5 × Dilation Tree Middle-3, then to the planet SupernovaRewards stat
  const snP = dil.snPow, pSN = U.P[10];
  const SN = [((1 + .5 * sn) ** snP) ** pSN, ((1 + .4 * sn) ** snP) ** pSN, (2 ** (sn * snP)) ** pSN, (3 ** (sn * snP)) ** pSN, Math.round((2 * sn) ** snP) ** pSN];
  // Eternity bonuses (log10)
  const s = sigma;
  let b = [s + 1, s + 1, s / 10 + 1, Math.floor((s + 1) ** 1.2), (s + 1) ** 1.1];
  if (s > 20) {
    const T = [21, 21, 3, 21 ** 1.5, 21 ** 1.3];
    b = b.map((v, i) => (v / T[i]) ** .1 * T[i]);
    b[3] = Math.floor(b[3]);
  }
  // planet EternityRewards raises every Eternity bonus
  const bonusL = b.map(v => (L(v) + L(SN[0])) * U.P[3]);
  bonusL[5] = ((s >= 10 ? 10 * L(s) : s) + L(SN[0])) * U.P[3];
  // free RP levels
  let free = p.ecDone[6] > 0 ? EC_REWARD[6][Math.min(p.ecDone[6], 5)] : 0;
  if (aniMil[5]) free += 10;
  let k = 0;
  if (ecMil[4]) k = Math.floor(sn * .25);
  if (ecMil[5]) k = Math.floor(sn * .5);
  if (ecMil[6]) k = sn;
  if (!aniMil[2]) free = 0; else free += k + dil.freeRP + Math.floor(U.add(17));
  const N = p.rp.map(v => v + free);
  let rpE = [N[0] * L(4), 1 + .25 * N[1], 1 + .15 * N[2], 1 + .5 * N[3], .02 * N[4], .01 * N[5]];
  if (rpE[5] > 5) rpE[5] = 5 * (rpE[5] / 5) ** .5;
  if (rpE[5] > 7) rpE[5] = 7 * (rpE[5] / 7) ** .4;
  if (inEC(6)) rpE = [0, 1, 1, 1, 0, 0];
  // achievements: exact set of achievement numbers when imported from a save, otherwise the first N
  const achSet = p.achList ? new Set(p.achList) : null;
  const ach = n => achSet ? achSet.has(n) : p.achievements >= n;
  const nAch = achSet ? achSet.size : p.achievements;
  const achBonusL = ach(200) ? nAch * L(1.05) + (nAch - 200) * .05 * L(nAch) : L(1 + nAch / 100);
  // ICs: completions survive an Eternity only with the first EC milestone
  const icDone = ecMil[0] || p.icKept;
  const ctt = icDone ? 3600 / Math.max(p.icTimeTotal, 1e-9) : 0;
  return {
    A, has, sigma, compChallenges, etrMil, aniMil, ecMil, etrMilAmo: count(etrMil), aniMilAmo: count(aniMil), SN, bonusL, free, rpE,
    reward, ec, d, inEC, ach, achBonusL, icDone, ctt, ic9Best: p.ic9Best,
    penalty: ec >= 0 ? EC_PENALTY[ec][d - 1] : 1,
    dil, inDil: !!p.dilated, U,
    goalL: p.target === 'supernova' ? supernovaReqL(sn, dil.snReqExp) : ec >= 0 ? EC_GOAL[ec][d - 1] : Infinity,
    spendable: !etrMil[3], noPrestigeReset: ecMil[1], noPromoteReset: aniMil[3], passiveIP: aniMil[4],
    sn, eterBroken: etrMil[9], slowdownUnlocked: aniMil[0] && aniMil[1],
    // Unity: slowdown power (1 + zodiac + sacrifice), generator multiplier base 2·Z9·max(1,S9)
    relic5: p.attacks ? relicEffects(p.attacks, ach).R[5] : 1,
    mc: mineralCore(p),
    slowdownPower: 1 + U.add(5), genBaseL: L(2) + U.ZL[9] + Math.max(0, U.SL[9])
  };
}

// ---------------------------------------------------------------- run state
function newCircles() {
  return CIRCLE_COST.map((c, i) => ({ level: i === 0 ? 5 : 0, asc: 0, baseL: c, multL: 0, progress: 0, speedL: NEG, ppsL: NEG, lapsL: NEG }));
}
function newPromotions(icDone) { return [0, 1, 2, 3].map(() => ({ xpL: icDone ? LOG2 : 0, level: 0, next: 0, eff: 1, effNext: 1 })); }
function newRun(c, p) {
  return {
    t: 0, timeInf: 0, scoreL: NEG, spL: NEG, siL: NEG, pe: [1, 1], pmL: [0, 0], expon: 1, circles: newCircles(),
    promos: newPromotions(c.icDone), activePromo: 0, lastPrestige: 0, lastPromote: 0, slowdown: 0,
    IPL: NEG, infsL: NEG, upg: new Set(), gens: GEN_BASE.map((_, i) => ({ amount: i === 0 ? 1 : 0, fL: i === 0 ? 0 : NEG })),
    genPowerL: 0, genMultL: 0, genExp: .666, stars: 0, starUpg: [0, 0], sdUpg: [0, 0, 0, 0], stardustL: NEG, starExp: .4, sdEffL: 0,
    passiveInf: 0, fastestInf: c.ecMil[3] ? Math.max(p.fastestInf, .01) : 1e9, IPGainL: NEG, infGainL: 0, lastInfinityReal: -1,
    infinities: 0, prestiges: 0, promotions: 0, broken: c.icDone
  };
}
function clearPrestige(r) { r.circles = newCircles(); r.scoreL = NEG; }
function clearPromote(r) { r.spL = NEG; r.pe = [1, 1]; r.pmL = [0, 0]; r.lastPrestige = 0; clearPrestige(r); }
function clearInfinity(r, c) {
  r.siL = NEG; r.timeInf = 0; r.lastPrestige = 0; r.lastPromote = 0; r.promos = newPromotions(c.icDone); r.activePromo = 0;
  r.slowdown = 0; r.genPowerL = 0; r.stardustL = NEG; r.gens.forEach(g => { g.fL = g.amount > 0 ? L(g.amount) : NEG; });
  clearPromote(r);
}

// ---------------------------------------------------------------- per-frame pieces
function promoEffect(type, lv, p4, c, r) {
  const A = c.A, has = id => r.upg.has(id);
  let e;
  if (type === 0) {
    e = (Math.floor(lv ** 1.5) + 1) * p4;
    if (has(21)) e = e ** (1 + lv ** .75 / 100);
    if (A(43)) e = (e - 1) * 10 + 1;
  } else if (type === 1) {
    e = (1 + .5 * Math.sqrt(lv)) * p4;
    if (c.icDone) e = e ** 1.1;
  } else if (type === 2) {
    e = (10 + lv ** .8 / 2) * p4;
    if (has(37)) e *= 1 + r.genMultL / 40;
    if (A(34)) e = (e - 1) * 1.5 + 1;
  } else {
    e = 1 + .05 * lv ** .48;
    if (c.ach(20)) e = (e - 1) * 1.15 + 1;
    if (c.ach(39)) e = (e - 1) * 1.25 + 1;
    if (c.icDone) e = (e - 1) * 1.2 + 1;
    if (A(33)) e = (e - 1) * 1.45 + 1;
    if (has(29) && c.icDone) e *= 1 + Math.log2(3600 / Math.max(c.ic9Best, .01) + 1) / 5;
  }
  if (c.icDone && e > 0) e = e ** 1.05;   // IC5 reward
  // zodiac PromPower: Lap promotion multiplies, the others scale their bonus part
  const z1 = c.U.zs(1);
  if (z1 !== 1) e = type === 1 ? e * z1 : (e - 1) * z1 + 1;
  return Number.isFinite(e) ? e : 1;
}

function prestigeValues(r, c) {
  if (r.spL > 10) {
    let pe = (r.spL - 5) / 225 + 1;
    if (r.upg.has(6)) {
      let fL = .02 * lAdd(r.infsL, 0);
      if (fL > 50) fL = 50 + (fL - 50) * .001;
      pe = (pe - 1) * 10 ** fL + 1;
    }
    if (pe > 1.2) pe = (pe / 1.2) ** .7 * 1.2;
    if (pe > 1.333) pe = (pe / 1.333) ** .4 * 1.333;
    if (pe > 2) pe = (pe / 2) ** .1 * 2;
    if (pe > 1000) pe = (pe / 1000) ** .01 * 1000;
    pe *= c.reward[5];
    r.pe[1] = pe;
    let pm = L(2.56) * (r.spL - 3) / 2.25;
    if (r.upg.has(5)) pm *= (L(r.timeInf + 10) - 1) / 10 + 1;
    if (pm > 33) pm = 33 + (pm - 33) * .8;
    if (c.ach(21)) pm *= 1.01;
    if (pm > BRKL) pm = BRKL + (pm - BRKL) * .2;
    if (pm > 1000) pm = 1000 + (pm - 1000) * .25;
    if (pm > 1e8) pm = 1e8 * (pm / 1e8) ** .15;
    r.pmL[1] = pm * c.reward[5];
  }
  if (r.pe[0] > r.pe[1]) r.pe[1] = r.pe[0];
  if (r.pmL[0] > r.pmL[1]) r.pmL[1] = r.pmL[0];
}

function updatePromotions(r, c) {
  const xpGainL = r.pmL[1] - 3 > 0 ? lFloor(.75 * (r.pmL[1] - 3)) : NEG;
  for (let t = 0; t < 4; t++) {
    const pr = r.promos[t];
    pr.level = Math.floor(pr.xpL / LOG2 + 1e-9);
    pr.next = Math.floor(lAdd(pr.xpL, xpGainL) / LOG2 + 1e-9);
    pr.xpGainL = xpGainL;
    const p4 = r.promos[3].eff;
    pr.eff = promoEffect(t, pr.level, t === 3 ? 1 : p4, c, r);
    pr.effNext = promoEffect(t, pr.next, t === 3 ? 1 : p4, c, r);
  }
}

function multipliers(r, c) {
  const A = c.A, has = id => r.upg.has(id);
  const infs1L = lAdd(r.infsL, 0);
  // mult gain base
  let base = L(.01) + L(r.promos[0].eff) + c.achBonusL + (c.ach(15) ? L(1.05) : 0) + (c.ach(29) ? L(1.1) : 0) + r.genMultL + c.bonusL[0];
  if (c.icDone) base += .2 * L(r.timeInf + 1);
  base += c.U.zsL(0);
  // ascension power
  let asc = r.promos[2].eff + (has(20) ? 1 : 0) + (has(8) ? 2 : 0) + (c.icDone ? 2 : 0);
  let ascL = L(asc);
  if (has(9)) ascL += .016 * infs1L;
  if (c.icDone) ascL += L(1.2);
  if (has(28)) ascL += L(infs1L / L(8) / 10 + 1);
  ascL += c.bonusL[2] + L(c.rpE[1]) + L(c.reward[4]) + L(c.dil.du8);
  if (A(36)) ascL += LOG2;
  ascL += c.U.zsL(3);
  if (c.inEC(4)) ascL *= c.penalty;
  if (c.inDil) ascL *= c.dil.pen.asc;
  if (c.inEC(9)) ascL *= Math.max(0, c.dil.pen.asc ** 3);
  // lap speed
  let lapL = L(r.promos[1].eff) + (c.ach(10) ? L(1.05) : 0) + (has(3) ? L(1.1) : 0) + (has(4) ? L(1.2) : 0) + (has(38) ? L(3) : 0) + c.bonusL[1];
  if (A(22)) lapL += L(1.4);
  if (A(23)) lapL += LOG2;
  if (A(24)) lapL += L(3);
  if (A(25)) lapL += L(5);
  lapL += c.inEC(0) ? -L(c.penalty) : L(c.reward[0]);
  lapL += c.U.zsL(4) + L(c.U.P[9]);
  if (c.inDil) { if (lapL >= 0) lapL *= c.dil.pen.lap1; lapL -= L(c.dil.pen.lap2); }
  if (c.inEC(9)) { if (lapL >= 0) lapL *= c.dil.pen.lap1 ** 3; lapL -= 3 * L(c.dil.pen.lap2); }
  r.baseL = base; r.ascL = ascL; r.lapL = lapL;
}

function exponent(r, c) {
  const A = c.A;
  let e = r.pe[0];
  if (r.upg.has(1)) {
    let x = (1 + r.sdUpg[2]) / 100;
    if (x > .5) x = (2 * x) ** .2 * .5;
    e += x;
  }
  if (c.icDone) e += .03;
  if (A(12)) e += .03;
  if (A(21)) e += .02;
  if (A(53)) e += .05;
  for (const id of [18, 28, 38, 48, 58]) if (A(id)) e += .01;
  e += c.rpE[5];
  if (c.reward[1] > 0) e += c.reward[1];
  if (A(99)) e += .1;
  if (A(16)) e *= 1.01;
  if (A(61)) e *= 1.01;
  if (A(27)) e *= 1.005;
  for (let id = 81; id <= 89; id++) if (A(id)) e *= 1.001;
  if (c.inEC(1)) e *= c.penalty;
  e *= c.dil.du4;
  // Unity: zodiac/sacrifice Common Exponent, Easy Trial 3 (×0.6 while running, ×1.05 once done), Easy Trial 5 cap, Insane Trial 2
  const T = c.U.trials;
  e *= c.U.zs(2) * c.relic5 ** 2 * c.mc.expMult;   // H44: mineral upgrade CommonExponentMult
  if (T.ET[2].locked) e *= .6;
  if (T.ET[2].completed) e *= 1.05;
  if (T.ET[4].locked) e = Math.min(e, .7);
  if (T.IT[1].locked) e /= 1e6;
  if (c.inDil) e /= c.dil.pen.power;
  if (c.inEC(9)) e /= c.dil.pen.power ** 3;
  r.expon = e;
}

function genExponent(r, c) {
  const A = c.A;
  let g = .666;
  if (r.upg.has(22)) g = .75;
  if (r.upg.has(36)) g = .9;
  if (r.upg.has(40)) {
    let d = r.genPowerL / 5 / 100;
    if (!Number.isFinite(d) || d < 0) d = 0;
    if (d >= .2) d = (d / .2) ** .2 * .2;
    if (d >= .5) d = (2 * d) ** .1 * .5;
    if (d >= 1) d = d ** .05;
    g += d;
  }
  g += c.rpE[4];
  if (A(35)) g *= 1.1;
  if (A(52)) g *= 1.1;
  if (A(26)) g *= 1.05;
  for (let id = 71; id <= 79; id++) if (A(id)) g *= 1.01;
  if (c.inEC(3)) g /= c.penalty; else g *= c.reward[3];
  g *= c.reward[8];
  g *= c.dil.du6;
  g *= c.U.zs(8);
  if (c.inDil) g /= c.dil.pen.genExp;
  if (c.inEC(9)) g /= c.dil.pen.genExp ** 3;
  r.genExp = g;
}

function circleCost(ci, i) { const inc = 1.2 + .04 * i + .1 * ci.asc; return { inc, incL: L(inc), totL: ci.baseL + ci.level * L(inc), cap: 100 + 10 * ci.asc }; }

function revolutions(r, c, dt) {
  const incomeL = r.expon * (r.circles.reduce((a, ci) => a + ci.multL, 0) + r.pmL[0]);
  r.incomeL = incomeL;
  if (!r.broken && r.scoreL > MAXL) r.scoreL = MAXL;
  for (let i = 0; i < 10; i++) {
    const ci = r.circles[i];
    let sp = ci.level > 0 ? L(ci.level * .2) + r.lapL : NEG;
    let n = r.slowdown;
    while (n > 0 && sp !== NEG) {
      if (sp > 0) { const k = Math.min(n, Math.ceil(sp)); sp -= k; n -= k; }
      else if (n > 60) { sp = -1; n = 0; }
      else { sp = (sp - 1) / 2; n -= 1; }
    }
    ci.speedL = sp;
    ci.ppsL = sp - L(i + 1);
    let multGainL = r.baseL + r.ascL * (ci.asc + r.slowdown * c.slowdownPower);
    if (i < 3 && c.ach(27)) multGainL += L(1.6);
    // progress and laps
    let lapsL = NEG;
    if (sp !== NEG) {
      const stepL = sp + L(dt * c.gameSpeed);
      if (stepL > 12) { lapsL = stepL - L(i + 1); ci.progress = 0; }
      else {
        ci.progress += 10 ** stepL;
        const laps = Math.floor(ci.progress / (i + 1));
        if (laps > 0) { lapsL = L(laps); ci.progress -= laps * (i + 1); }
      }
    }
    if (lapsL !== NEG) {
      ci.multL = lAdd(ci.multL, multGainL + lapsL);
      if (r.broken || r.scoreL < MAXL) {
        const g = incomeL + lapsL;
        r.scoreL = lAdd(r.scoreL, g); r.spL = lAdd(r.spL, g); r.siL = lAdd(r.siL, g);
      }
    }
  }
  if (!r.broken && r.scoreL > MAXL) r.scoreL = MAXL;
}

function generators(r, c, dt) {
  const A = c.A, has = id => r.upg.has(id);
  // genMult from genPower
  let gm = r.genPowerL * r.genExp;
  if (!Number.isFinite(gm)) gm = 0;
  for (const [T, p] of GM_SOFT) if (gm > T) gm = T + (gm - T) * p;
  for (const [T, q] of GM_LOGSOFT) if (gm > T) gm = T * (gm / T) ** q;
  r.genMultL = gm;
  if (r.genPowerL > 1e200) return;
  const infsL = r.infsL, timeInf = r.timeInf;
  const incomes = [];
  for (let i = 0; i < 10; i++) {
    const g = r.gens[i];
    let m = g.amount > 0 ? (g.amount - 1) * c.genBaseL : -c.genBaseL;
    if (has(0)) { if (i <= r.sdUpg[0]) m += infsL === NEG ? -Infinity : infsL; }
    else if (i === 0) m = NEG;
    if (has(0) && i === 0) {
      if (c.ach(34)) m += L(1.1);
      if (c.ach(37)) m += L(1.1);
      if (has(11)) m += L(L(timeInf + 8) / L(8));
      if (has(12)) m += L(lAdd(r.genPowerL, L(16)) / L(16));
      if (has(13)) m += L(5);
      if (has(17)) m += L(lAdd(r.IPL, L(5)) / L(5));
      if (has(25)) m += L(L(c.ctt + 1) / L(1.4) + 1);
      if (has(32)) m += 1;
    }
    if (i === 1) {
      if (has(14)) m += L(L(timeInf + 12) / L(12));
      if (has(15)) m += L(3);
      if (has(18)) m += L(lAdd(r.IPL, L(16)) / L(16));
      if (has(19)) m += .5 * lAdd(infsL - 1, 0);
      if (has(26)) m += L(L(c.ctt + 1) / L(1.6) + 1);
    }
    if (i === 2) {
      if (has(30)) m += L(lAdd(infsL, 0) / L(3) / 3 + 1);
      if (has(35)) m += L(r.gens[1].amount + 1);
    }
    if (i === 3 && has(34)) m += L(r.gens[2].amount + 1);
    if (c.icDone) m += LOG2;
    if (c.ach(51)) m += c.achBonusL;
    if (has(39)) m += L(1 + (10 / r.fastestInf) ** .5);
    m += r.sdEffL + c.bonusL[4];
    if (A(42)) m += L(3);
    incomes[i] = g.fL === NEG || m === NEG || Number.isNaN(m) ? NEG : g.fL + m - 2;
  }
  // EC9 (index 8) disables the generator chain: no generator produces anything (InfinityController.Update).
  if (c.inEC(8)) return;
  const dtL = L(dt * c.gameSpeed);
  for (let i = 0; i < 10; i++) {
    if (incomes[i] === NEG) continue;
    const add = incomes[i] + dtL;
    if (i > 0) r.gens[i - 1].fL = lAdd(r.gens[i - 1].fL, add);
    else r.genPowerL = lAdd(r.genPowerL, add);
  }
  if (r.genPowerL > 1e200) r.genPowerL = 1e200;
}

function stars(r, c, dt) {
  const A = c.A;
  let base = 2.75 + c.reward[2] + (A(41) ? 1 : 0);
  let m = c.rpE[2] * c.SN[1];
  if (A(45)) m *= 1.3;
  if (A(17)) m *= 1.3;
  if (A(55)) m *= 1.5;
  m *= c.U.zs(10);
  base *= m;
  const total = base + .275 * r.starUpg[0] * m;
  let dustL = r.stars > 0 ? r.stars * L(total) + L(.25) + c.bonusL[5] : NEG;
  let e = .4 + .05 * r.starUpg[1];
  if (A(54)) e += .1;
  if (A(46)) e += .05;
  for (const [id, f] of [[56, 1.05], [37, 1.03], [47, 1.02], [57, 1.01], [19, 1.01], [29, 1.01], [39, 1.01], [49, 1.01], [59, 1.01]]) if (A(id)) e *= f;
  for (let id = 91; id <= 98; id++) if (A(id)) e *= 1.01;
  e *= c.U.zs(11);
  if (c.inDil) e /= c.dil.pen.starExp;
  if (c.inEC(9)) e /= c.dil.pen.starExp ** 3;
  r.starExp = e;
  if (dustL !== NEG) r.stardustL = lAdd(r.stardustL, dustL + L(dt * c.gameSpeed));
  r.sdEffL = e * lAdd(r.stardustL, 0);
}

// EP an Eternity would give right now (log10), or -Infinity when an Eternity is not possible yet.
const EP_SOFT = [[L(1.04) + 1233, .35], [L(1.06) + 1850, .3], [L(1.066) + 2244, .25], [L(1.073) + 2355, .4], [L(1.075) + 2400, .12], [L(1.1) + 2466, .048]];
function epGainL(r, c) {
  if (r.IPL + L(1.0001) < MAXL) return NEG;
  let g = 0;
  if (c.A(44)) g += L(Math.floor(Math.sqrt(c.sigma + 1)));
  if (c.A(51)) g += LOG2;
  if (r.IPL >= 330) g += LOG2 + LOG2 * (r.IPL - 330) / 3;
  g += L(c.rpE[3]) + L(c.SN[3]) + c.dil.du7L;
  g += c.U.UB.EP;
  g *= c.U.zs(13);
  for (const [T, q] of EP_SOFT) if (g > T) g = T + (g - T) * q;
  if (g > 10000) g = 10000 * (g / 10000) ** .2;
  if (!c.U.broken && g > L(1.084) + 2466) g = L(1.084) + 2466;
  if (c.U.trials.IT[2].locked) g -= 3;
  return lFloor(g);
}

function gains(r, c) {
  const A = c.A, has = id => r.upg.has(id);
  let a = 0;
  if (c.ach(36)) a += LOG2;
  if (c.ach(44)) a += LOG2;
  if (has(24)) a += L(L(c.ctt + 1) / L(1.8) + 1);
  if (has(27)) a += L(.5 * lAdd(r.infsL, 0) / L(3) + 1);
  a += c.icDone ? 1 : 0;  // 9 completed ICs + 1 = x10
  if (A(11)) a += L(c.sigma + 1);
  if (A(13)) a += L(c.has.size + 1);
  if (A(14)) a += L(c.compChallenges + 1);
  if (A(31)) a += L(c.etrMilAmo + 1);
  if (A(15)) a += 2;
  if (A(62)) a += 10;
  if (A(63)) a += 7;
  for (let id = 64; id <= 69; id++) if (A(id)) a += 6;
  a += c.rpE[0];
  a += c.U.UB.IP;
  if (c.etrMil[10]) {
    let E = c.sigma;
    if (E > 1000) E = 1000 * (E / 1000) ** .1;
    a += E * L(1.05);
  }
  const S = r.siL;
  let brk = 0;
  if (r.broken && S >= BRKL) {
    if (S < L(1.79) + 3080) brk = L(S / BRKL);
    else if (S < 35000) brk = 1 + (S - (L(1.79) + 3080)) / 100;
    else brk = 1 + (35000 - (L(1.79) + 3080)) / 100 + (S - 35000) / 1500;
  }
  let ip = lFloor(a + brk);
  if (c.U.zsL(6) !== 0) ip = lFloor(lFloor(ip * 10 ** c.U.ZL[6]) * 10 ** c.U.SL[6]);
  if (c.U.trials.IT[2].locked) ip = (Math.max(0, lAdd(ip, 0))) ** .268;
  if (c.inEC(7)) ip = lFloor(ip * c.penalty);
  ip = lFloor(ip * c.reward[7]);
  if (c.inDil) ip = lFloor(ip * c.dil.pen.ip);
  if (c.inEC(9)) ip = lFloor(ip * c.dil.pen.ip ** 3);
  if (!c.eterBroken && ip > MAXL) ip = MAXL;
  r.IPGainL = ip;
  let g = 0;
  if (c.icDone) g += LOG2;
  if (has(31)) g += L(Math.round(Math.log2(c.ctt + 1) + 1));
  if (c.ach(85)) g += LOG2;
  g += c.bonusL[3];
  if (A(32)) g += L(c.aniMilAmo + 1);
  g += c.U.zsL(7) + L(c.U.P[5]);
  r.infGainL = g;
}

function doInfinity(r, c) {
  r.IPL = lAdd(r.IPL, r.IPGainL);
  if (!c.eterBroken && r.IPL > MAXL) r.IPL = MAXL;
  r.infsL = lAdd(r.infsL, r.infGainL);
  r.fastestInf = Math.max(.01, Math.min(r.fastestInf, r.timeInf));
  r.infinities++;
  clearInfinity(r, c);
}

// ---------------------------------------------------------------- automation (player policy)
function buyCircles(r, c, s) {
  let changed = false;
  for (let i = 0; i < 10; i++) {
    const ci = r.circles[i];
    // ascend
    if (s.autoAscend && ci.asc < 8.15e9) {
      const q = circleCost(ci, i);
      if (ci.level >= q.cap) { ci.baseL = q.totL; ci.level = 5; ci.asc += 1; changed = true; }
    }
  }
  for (let i = 0; i < 10; i++) {
    const ci = r.circles[i];
    if (i > 0 && r.circles[i - 1].level < 5) continue;
    if (r.scoreL === NEG) break;
    const q = circleCost(ci, i);
    const room = q.cap - ci.level;
    if (room <= 0) continue;
    const budgetL = r.scoreL + L(s.spend);
    let n, costL, k;
    if (!c.spendable) {
      n = (budgetL - q.totL) / q.incL + 1;
      k = Math.min(Math.max(1, Math.floor(n)), room);
      costL = q.totL + (k - 1) * q.incL;
    } else {
      n = lAdd(budgetL - q.totL + L(q.inc - 1), 0) / q.incL;
      k = Math.min(Math.max(1, Math.floor(n)), room);
      costL = q.totL + lSub(k * q.incL, 0) - L(q.inc - 1);
    }
    if (budgetL >= costL) {
      if (c.spendable) r.scoreL = lSub(r.scoreL, costL);
      ci.level += k; changed = true;
    }
  }
  return changed;
}

function automate(r, c, s, dt) {
  const frames = Math.max(1, Math.round(dt * 60));
  for (let k = 0, rounds = Math.min(400, 20 * frames); k < rounds; k++) if (!buyCircles(r, c, s)) break;
  // prestige
  if (r.timeInf - r.lastPrestige >= s.prestigeMinTime) {
    const gainL = r.pmL[1] - r.pmL[0];
    const minL = c.noPrestigeReset ? L(s.prestigeMultAfter) : L(s.prestigeMult);
    if (gainL >= minL && gainL >= L(1.01) && r.pe[1] - r.pe[0] >= s.prestigeExp) {
      r.pe[0] = r.pe[1]; r.pmL[0] = r.pmL[1]; r.prestiges++;
      if (!c.noPrestigeReset) clearPrestige(r);
      r.lastPrestige = r.timeInf;
    }
  }
  // promotions: round robin over P1..P4, waiting on each until it gains levelGain levels
  for (let f = 0; f < frames; f++) {
    const t = r.activePromo, pr = r.promos[t];
    if (r.timeInf - r.lastPromote < s.promoteTime) break;
    if (pr.next - pr.level < s.promoteLevels) break;
    pr.xpL = lAdd(pr.xpL, pr.xpGainL);
    r.promotions++;
    if (!c.noPromoteReset) clearPromote(r);
    r.lastPromote = r.timeInf;
    r.activePromo = (t + 1) % 4;
    updatePromotions(r, c);
    if (!c.noPromoteReset) break;
  }
  // generators (IP), index order, max buy each
  for (let i = 0; i < 10; i++) {
    const g = r.gens[i];
    if (r.IPL === NEG) break;
    const totL = GEN_BASE[i] + GEN_INC[i] * g.amount, inc = 10 ** GEN_INC[i];
    if (r.IPL < totL) continue;
    const n = Math.floor(lAdd(r.IPL - totL + L(inc - 1), 0) / GEN_INC[i]);
    if (n < 1) continue;
    const costL = totL + lSub(n * GEN_INC[i], 0) - L(inc - 1);
    r.IPL = lSub(r.IPL, costL); g.amount += n; g.fL = lAdd(g.fL, L(n));
  }
  // stars and star/stardust upgrades
  if (r.upg.has(41) && !c.inEC(2)) {
    while (r.IPL >= starCostL(r.stars) * c.U.P[7]) { r.IPL = lSub(r.IPL, starCostL(r.stars) * c.U.P[7]); r.stars++; }
    for (let j = 0; j < 2; j++) {
      const bL = j ? 39 : 36, iL = j ? 21 : 12;
      const totL = bL + iL * r.starUpg[j];
      if (r.IPL < totL) continue;
      const n = Math.max(1, Math.floor(lAdd(r.IPL - totL + L(10 ** iL - 1), 0) / iL));
      const costL = totL + lSub(n * iL, 0) - L(10 ** iL - 1);
      if (r.IPL >= costL) { r.IPL = lSub(r.IPL, costL); r.starUpg[j] += n; }
    }
    for (let j = 0; j < 4; j++) {
      const [bL, iL, max] = SD_UPG[j];
      if (r.sdUpg[j] >= max) continue;
      const totL = bL + iL * r.sdUpg[j];
      if (r.stardustL < totL) continue;
      const n = Math.min(max - r.sdUpg[j], Math.max(1, Math.floor(lAdd(r.stardustL - totL + L(10 ** iL - 1), 0) / iL)));
      const costL = totL + lSub(n * iL, 0) - L(10 ** iL - 1);
      if (r.stardustL >= costL) { r.stardustL = lSub(r.stardustL, costL); r.sdUpg[j] += n; }
    }
  }
  // infinity upgrades, id order
  for (let id = 0; id < 42; id++) {
    if (r.upg.has(id) || r.IPL < IU_COST[id]) continue;
    r.IPL = lSub(r.IPL, IU_COST[id]); r.upg.add(id);
  }
  // infinity
  if (!r.broken && r.scoreL >= MAXL + L(.999)) doInfinity(r, c);
  else if (r.broken && r.scoreL >= BRKL && r.IPGainL >= (r.IPL === NEG ? NEG : r.IPL + L(s.infinityIPMult))) doInfinity(r, c);
  // slowdown
  if (s.autoSlowdown && c.slowdownUnlocked) {
    for (let f = 0; f < frames; f++) {
      if (!r.circles.every(ci => ci.ppsL >= L(s.slowdownAt))) break;
      r.slowdown++;
      for (const ci of r.circles) ci.ppsL -= 1;
    }
  }
}

// ---------------------------------------------------------------- main loop
const DEFAULT_SETTINGS = {
  spend: 1, autoAscend: true, prestigeMult: 1000, prestigeMultAfter: 1.01, prestigeExp: 0, prestigeMinTime: 0,
  promoteLevels: 1, promoteTime: 0, autoSlowdown: true, slowdownAt: 10, infinityIPMult: 1,
  maxTime: 7 * 86400, accuracy: 1, fps: 60, checkpoints: [], stopOnStall: true
};
function simulate(profile, settings = {}, onProgress) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const c = derive(profile);
  // game speed: Time Flux × Unity game speed bonus (zodiac/sacrifice GameSpeed × planet GameSpeed) × white special minerals (H28)
  c.gameSpeed = (profile.gameSpeed || 1) * c.U.zs(21) * c.U.P[8] * c.mc.gs;
  const r = newRun(c, profile);
  const trace = [];
  let nextTrace = 0, steps = 0, bestL = 0, bestT = 0, stalled = false;
  const snaps = [];
  const farming = profile.target === 'ep', farm = { first: 0, best: null };
  let nextSnap = 0;
  const unsupported = null;
  if (unsupported) return { reached: false, unsupported, c };
  while (r.t < s.maxTime) {
    // one game frame (60 fps) while things change fast; longer steps later in long runs
    const dt = Math.min(5, Math.max(1 / s.fps, r.t / 600 / s.accuracy));
    r.t += dt; r.timeInf += dt * c.gameSpeed;
    if (r.scoreL >= c.goalL) break;
    prestigeValues(r, c);
    updatePromotions(r, c);
    multipliers(r, c);
    revolutions(r, c, dt);
    if (c.inEC(5)) { r.pe[1] = 1; r.pmL[1] = 0; for (const pr of r.promos) pr.eff = 1; }
    exponent(r, c);
    genExponent(r, c);
    if (r.upg.has(33)) {
      r.passiveInf += dt * c.gameSpeed * 1.05 ** r.sdUpg[3];
      const T = 2 * r.fastestInf;
      if (r.passiveInf >= T) {
        const k = Math.floor(r.passiveInf / T);
        r.infsL = lAdd(r.infsL, L(k) + r.infGainL + L(r.sdUpg[1] + 1));
        r.passiveInf -= T * k;
      }
    }
    stars(r, c, dt);
    generators(r, c, dt);
    gains(r, c);
    if (c.passiveIP && r.IPGainL !== NEG) {
      r.IPL = lAdd(r.IPL, r.IPGainL + L(dt * c.gameSpeed));
      if (!c.eterBroken && r.IPL > MAXL) r.IPL = MAXL;
    }
    automate(r, c, s, dt);
    if (farming) {
      // best EP per second if the Eternity ended now; stop once the rate has clearly peaked
      const ep = epGainL(r, c);
      if (ep !== NEG) {
        if (!farm.first) farm.first = r.t;
        const rate = ep - L(r.t);
        if (!farm.best || rate > farm.best.rateL) farm.best = { rateL: rate, time: r.t, epL: ep };
        if (s.farmAt && !farm.at && r.t >= s.farmAt) farm.at = { rateL: rate, time: r.t, epL: ep };
        // auto-Eternity: fires once the wait has passed and the EP gain reaches the EP target
        if (s.farmEnd && !farm.at && r.t >= s.farmEnd.wait && ep >= s.farmEnd.minEPL) farm.at = { rateL: rate, time: r.t, epL: ep };
        if (s.farmTimes) for (const ft of s.farmTimes) if (r.t >= ft && !(farm.points ||= {})[ft]) farm.points[ft] = { rateL: rate, time: r.t, epL: ep };
      }
      if (farm.best && r.t > 3 * farm.best.time + 10) break;
    }
    while (nextSnap < s.checkpoints.length && r.t >= s.checkpoints[nextSnap]) { snaps.push(snapshot(r)); nextSnap++; }
    if (r.t >= nextTrace) {
      trace.push([r.t, r.scoreL === NEG ? 0 : r.scoreL]);
      nextTrace = r.t * 1.05 + 1;
    }
    if (onProgress && ++steps % 20000 === 0) onProgress(r.t, r.scoreL);
    // stall detection: stop when the best score has not risen by 0.1% for as long as the run took to get there
    if (r.scoreL > bestL * 1.001 + 1e-9) { bestL = r.scoreL; bestT = r.t; }
    // only once there is a score: slow starts (EC10, Dilation) can take minutes before the first lap
    else if (s.stopOnStall && !farming && bestL > 0 && r.t > 30 && r.t > 2 * bestT + 30) { stalled = true; break; }
  }
  trace.push([r.t, r.scoreL === NEG ? 0 : r.scoreL]);
  return {
    farm: farming ? farm : undefined, peak: profile.target === 'ip' ? 'ip' : undefined,
    reached: r.scoreL >= c.goalL, stalled, time: r.t, scoreL: r.scoreL, goalL: c.goalL, trace, snapshots: snaps,
    stats: { infinities: r.infinities, prestiges: r.prestiges, promotions: r.promotions, slowdown: r.slowdown, expon: r.expon,
      genExp: r.genExp, IPL: r.IPL, stars: r.stars, upgrades: r.upg.size, freeRP: c.free, ascensions: r.circles.map(ci => ci.asc) }
  };
}


function snapshot(r) {
  return { t: r.t, scoreL: r.scoreL, IPL: r.IPL, infsL: r.infsL, genPowerL: r.genPowerL, stardustL: r.stardustL, stars: r.stars,
    starUpg: [...r.starUpg], sdUpg: [...r.sdUpg], infinities: r.infinities, slowdown: r.slowdown, expon: r.expon, pe: r.pe[0], pmL: r.pmL[0],
    asc: r.circles.map(ci => ci.asc), levels: r.circles.map(ci => ci.level), multL: r.circles.map(ci => ci.multL), gens: r.gens.map(g => g.amount),
    promoLevels: r.promos.map(pr => pr.level) };
}

// ---------------------------------------------------------------- save import
// Parses a BigDouble as serialised in saves ("e116172.8", "28899", "1.2e5") into log10.
function bigL(v) {
  if (v === undefined || v === null) return NEG;
  const s = String(v).trim();
  if (s[0] === 'e') return Number(s.slice(1));
  const n = Number(s);
  return n > 0 ? L(n) : NEG;
}
const bigN = v => 10 ** bigL(v);
// Animal list indices are row-major over the 9x9 grid: index i -> id (row+1)*10 + col+1
const animalId = i => (Math.floor(i / 9) + 1) * 10 + (i % 9) + 1;
// enum value from the save: a name ("Aries") or a number
const enumIdx = (v, names) => typeof v === 'number' ? v : typeof v === 'string' ? (names.indexOf(v) >= 0 ? names.indexOf(v) : Number.isFinite(+v) ? +v : -1) : -1;
// Unity part of a save: unities, the zodiacs on planets, sacrifice scores, trials
function unityFromSave(save) {
  const u = save.unity || {};
  const zodiac = (z, planet) => z && {
    planet, sign: enumIdx(z.sign, SIGNS), level: Number(z.level) || 0, quality: bigN(z.quality), rarity: enumIdx(z.rarity, RARITIES),
    rarityPlus: Number(z.rarityPlus) || 0, scoreL: bigL(z.score),
    stats: (z.stats || []).map(st => { const k = enumIdx(st.type ?? st.stat, ZODIAC_STATS); return { stat: k, value: bigN(st.value), valueL: bigL(st.value) }; }).filter(st => st.stat >= 0)
  };
  const equipped = Object.entries(u.planetsInventory || {}).map(([pl, z]) => zodiac(z, enumIdx(pl, PLANETS))).filter(Boolean);
  const inventory = Object.values(u.inventory || {}).map(z => zodiac(z, -1)).filter(Boolean);
  const sacriL = ZODIAC_STATS.map(n => { const x = (u.sacriStats || {})[n]; return x ? bigL(x.score) : 0; });
  const trials = {};
  for (const n of TRIAL_TIERS) trials[n] = ((u.trial || {})[n] || []).map(x => ({ locked: !!x.locked, completed: !!x.completed }));
  const planetsOpen = PLANETS.map(n => !!((u.planets || {})[n] || {}).unlocked);
  return { unities: bigN(u.unities), passive: bigN(u.passiveUnities), equipped, inventory, sacriL, trials, broken: !!save.unityBroken, planetsOpen,
    astrodust: bigL(u.astrodust), donuts: (u.donuts || []).map(d => Number(d.level) || 0), spaceship: (u.spaceship || []).map(x => !!(x.ownded ?? x.owned)),
    fastestUnity: Number(save.fastestUnity) || 0, timeUnity: Number(save.timeUnity) || 0, infiniteTimes: Number(u.infiniteTimes) || 0 };
}
function profileFromSave(save, ec = 0, difficulty = 1) {
  const e = save.eternity || {}, inf = save.infinity || {};
  const ics = inf.challenges || [];
  const fast = ics.map(x => Number(x.fastest) || 0);
  return {
    ec, difficulty,
    eternities: Math.floor(bigN(e.eters)),
    supernova: e.supernovaLv || 0,
    animals: (e.ownedAnimals || []).map(animalId),
    ecDone: (e.challenges || []).map(x => x.completeDiff || 0).concat(Array(10).fill(0)).slice(0, 10),
    ecNext: (e.challenges || []).map(x => x.curDiff || 1).concat(Array(10).fill(1)).slice(0, 10),
    rp: (e.RsPUpgrades || []).map(x => Number(x.level) || 0).concat(Array(6).fill(0)).slice(0, 6),
    maximumRP: Number(e.maximumRP) || 0,
    achList: (save.unlockedAch || []).filter(id => id < 10000).map(id => id + 1),
    icKept: ics.length === 9 && ics.every(x => x.complete),
    icTimeTotal: fast.reduce((a, b) => a + b, 0) || 9,
    ic9Best: fast[8] || 1,
    fastestInf: bigN(save.fastestInf) || 1,
    apFrom: [Number(e.APFromEP) || 0, Number(e.APFromIP) || 0, Number(e.APFromSC) || 0],
    currency: [bigL(e.EP), bigL(inf.IP), bigL(save.score)],
    dil: {
      du: (e.dilationUpgrades || []).map(x => Number(x.level) || 0),
      tree: e.dilationTree ? { c: Number(e.dilationTree.center?.level) || 0, t: (e.dilationTree.top || []).map(x => Number(x.level) || 0).concat([0, 0, 0, 0]).slice(0, 4),
        m: (e.dilationTree.mid || []).map(x => Number(x.level) || 0).concat([0, 0, 0, 0]).slice(0, 4), b: (e.dilationTree.bot || []).map(x => Number(x.level) || 0).concat([0, 0, 0, 0]).slice(0, 4) } : undefined,
      maxScoreL: bigL(e.dilationMaxScore), dpL: bigL(e.DP), dtpBought: Number(e.dtpBought) || 0, dtpSpent: Number(e.dtpSpent) || 0
    },
    maxAnimals: Number(e.maxOwnedAnimalsCount) || 0, fastestEter: bigN(save.fastestEter) || 1,
    unity: unityFromSave(save), attacks: attacksFromSave(save), minerals: mineralsFromSave(save), elements: elementsFromSave(save),
    lab: { levels: (e.laboratoryUpgrades || []).map(x => Number(x.level) || 0).concat([0, 0, 0]).slice(0, 3), ptsL: bigL(e.labPtsNow), maxRP: Number(e.maximumRP) || 0, epL: bigL(e.EP) },
    gameSpeed: 1,
    timeFlux: Number(save.timeFlux) || 0, tfSpeed: Number(save.tfCustomSpeed) || 1
  };
}
function settingsFromSave(save) {
  const a = save.automation || {};
  const promos = a.promotions || [];
  return {
    spend: Math.max(...(a.buyables || [1])) || 1,
    autoAscend: (a.ascends || []).length > 0,
    prestigeMult: bigN(a.prestigeMinMultGain) || 1.01, prestigeMultAfter: bigN(a.prestigeMinMultGain) || 1.01,
    prestigeExp: a.prestigeMinExpGain || 0, prestigeMinTime: a.prestigeMinTime || 0,
    promoteLevels: promos.length ? Math.min(...promos.map(x => x.levelGain)) : 1,
    promoteTime: promos.length ? Math.min(...promos.map(x => x.time)) : 0,
    autoSlowdown: !!a.autoSlowdown, slowdownAt: a.slowdownMult || 10,
    infinityIPMult: a.autoInfinityIP ? bigN(a.ipMultGain) || 1 : 1,
    autoEternity: !!a.autoEternity, eternityWait: a.etrTimeWait || 0, eternityMinEPL: bigL(a.etrEpGain)
  };
}


// RP upgrades that can matter in a challenge: none in EC7 (Lab disabled), no Star Base in EC3 (stars locked),
// no Gen in EC9 (generators produce nothing, so the generator exponent has no effect).
const activeRP = ec => ec === 7 ? [] : [0, 1, 2, 3, 4, 5].filter(i => !(ec === 3 && i === 2) && !(ec === 9 && i === 4));

// Searches RP splits by simulation: a coarse grid over IP / Gen / Common, probes of the other upgrades,
// then pairwise transfers of decreasing size around the best build until no single transfer helps.
function optimizeRP(profile, settings = {}, budget = 400, onProgress) {
  const R = profile.maximumRP;
  const active = activeRP(profile.ec);
  const cache = new Map();
  let runs = 0, best = null;
  const evaluate = rp => {
    const key = rp.join(',');
    if (cache.has(key)) return cache.get(key);
    const res = simulate({ ...profile, rp }, { maxTime: 3600, ...settings });
    const out = { rp, value: objective(res), reached: res.reached, time: res.time, scoreL: res.scoreL };
    cache.set(key, out); runs++;
    if (!best || out.value > best.value) best = out;
    if (onProgress && runs % 5 === 0) onProgress({ runs, best });
    return out;
  };
  const build = (parts) => { const rp = [0, 0, 0, 0, 0, 0]; for (const [i, v] of parts) rp[i] += v; return rp; };
  if (!active.length || R === 0) {
    const r = evaluate([0, 0, 0, 0, 0, 0]);
    return { ...r, runs, evaluated: [...cache.values()], tie: true };
  }
  const genOn = active.includes(4);
  if (profile.rp && profile.rp.reduce((a, b) => a + b, 0) === R) {
    const cur = profile.rp.slice();
    for (let i = 0; i < 6; i++) if (!active.includes(i) && cur[i]) { cur[5] += cur[i]; cur[i] = 0; }
    evaluate(cur);
  }
  // coarse grid
  for (const ipShare of [0, .25, .5]) {
    const ip = Math.round(R * ipShare), rest = R - ip;
    for (let g = 0; g <= (genOn ? 8 : 0); g++) {
      const gen = Math.round(rest * g / 8);
      evaluate(build([[0, ip], [4, gen], [5, rest - gen]]));
    }
  }
  for (const i of active.filter(i => i >= 1 && i <= 3)) {
    const b = best.rp.slice(), q = Math.round(R / 4);
    const donor = b[5] >= b[4] ? 5 : 4;
    const moved = Math.min(q, b[donor]);
    b[donor] -= moved; b[i] += moved;
    evaluate(b);
  }
  // pairwise transfer refinement
  for (let step = Math.max(1, Math.round(R / 8)); step >= 1 && runs < budget; step = step > 1 ? Math.max(1, Math.floor(step / 2)) : 0) {
    let improved = true;
    while (improved && runs < budget) {
      improved = false;
      const base = best;
      for (const from of active) for (const to of active) {
        if (from === to || base.rp[from] === 0 || runs >= budget) continue;
        const rp = base.rp.slice(), m = Math.min(step, rp[from]);
        rp[from] -= m; rp[to] += m;
        if (evaluate(rp).value > base.value + 1e-9) improved = true;
      }
    }
  }
  return { ...best, runs, budgetHit: runs >= budget, evaluated: [...cache.values()] };
}

// Consecutive Supernovas: each one is a fresh Eternity run at the next level (higher requirement, stronger bonuses).
// Each Supernova with IP at the Eternity threshold also counts as an Eternity.
function simulateSupernovas(profile, settings = {}, count = 5, onProgress) {
  const steps = [];
  let lv = profile.supernova, eternities = profile.eternities, total = 0;
  for (let k = 0; k < count; k++) {
    const res = simulate({ ...profile, ec: 0, target: 'supernova', supernova: lv, eternities }, { maxTime: 3600, ...settings });
    total += res.time;
    steps.push({ level: lv + 1, reqL: res.goalL, reached: res.reached, time: res.time, total, scoreL: res.scoreL });
    if (onProgress) onProgress({ steps });
    if (!res.reached) break;
    lv++; eternities++;
  }
  return { steps, total };
}

// Supernova plan: for each next level, the fastest RP build found by simulation; stops at the first level the
// current progression cannot reach. AP from Supernovas is not spent and Lab RP stays at the current total.
function planSupernovas(profile, settings = {}, count = 5, onProgress) {
  const steps = [];
  let p = { ...profile, ec: 0, target: 'supernova' }, total = 0;
  for (let k = 0; k < count; k++) {
    const o = optimizeRP(p, settings, 300, q => onProgress && onProgress({ steps, searching: p.supernova + 1, runs: q.runs, best: q.best }));
    if (o.reached) total += o.time;
    steps.push({ level: p.supernova + 1, reqL: supernovaReqL(p.supernova), rp: o.rp, reached: o.reached, time: o.time, total, scoreL: o.scoreL, runs: o.runs });
    if (onProgress) onProgress({ steps });
    if (!o.reached) break;
    p = { ...p, supernova: p.supernova + 1, eternities: p.eternities + 1 };
  }
  return { steps, total };
}

// Next-step finder: every Eternity Challenge that is unlocked and not finished, at its next difficulty, plus the
// next Supernova. Each candidate gets its fastest simulated RP build; clearable ones are ranked by time.
// EC(k+1) unlocks when EC k is completed at difficulty 2 or more. EC10 needs Dilation and is listed as not simulated.
function nextSteps(profile, settings = {}, onProgress) {
  const done = profile.ecDone, cands = [];
  for (let k = 0; k < 10; k++) {
    const unlocked = k === 0 || done[k - 1] >= 2;
    if (unlocked && done[k] < 5) cands.push({ kind: 'ec', ec: k + 1, difficulty: done[k] + 1 });
  }
  cands.push({ kind: 'supernova', level: profile.supernova + 1 });
  const out = [];
  cands.forEach((c, i) => {
    const p = c.kind === 'ec' ? { ...profile, ec: c.ec, difficulty: c.difficulty } : { ...profile, ec: 0, target: 'supernova' };
    const o = optimizeRP(p, settings, 250, q => onProgress && onProgress({ done: i, total: cands.length, current: c, runs: q.runs }));
    const goalL = c.kind === 'ec' ? EC_GOAL[c.ec - 1][c.difficulty - 1] : supernovaReqL(profile.supernova);
    out.push({ ...c, rp: o.rp, reached: o.reached, time: o.time, scoreL: o.scoreL, goalL, progress: Math.min(1, o.scoreL / goalL), runs: o.runs });
    if (onProgress) onProgress({ done: i + 1, total: cands.length, results: out });
  });
  out.sort((a, b) => (b.reached - a.reached) || (a.reached ? a.time - b.time : (b.progress || 0) - (a.progress || 0)));
  const plan = decideNext(profile, settings, out, q => onProgress && onProgress({ done: cands.length, total: cands.length, ...q, runs: 0 }));
  return { results: out, best: out.find(r => r.reached) || null, ...plan };
}

// EP farming: the RP build and Eternity length with the most EP per second in ordinary Eternities, compared with the
// player's current build ended at their auto-Eternity wait (or at its own best length when auto-Eternity is off).
function farmEP(profile, settings = {}, onProgress) {
  const p = { ...profile, ec: 0, target: 'ep' };
  const s = { maxTime: 7200, ...settings };
  const best = optimizeRP(p, s, 300, q => onProgress && onProgress({ runs: q.runs, best: q.best }));
  const bestRun = simulate({ ...p, rp: best.rp }, s);
  let current = null;
  if (profile.rp.reduce((a, b) => a + b, 0) <= profile.maximumRP) {
    const auto = settings.autoEternity;
    const run = simulate(p, { ...s, farmEnd: auto ? { wait: settings.eternityWait || 0, minEPL: settings.eternityMinEPL ?? NEG } : undefined, maxTime: Math.max(s.maxTime, 600) });
    current = run.farm && (auto && run.farm.at ? run.farm.at : run.farm.best) || null;
    if (current) current = { ...current, rp: profile.rp, atWait: !!(auto && run.farm.at), minEPL: settings.eternityMinEPL };
  }
  // EP per Eternity and per second at several run lengths. Infinity timing makes single runs noisy (real runs of the same
  // length differ several-fold), so each length is simulated at several frame rates and reported as a range.
  const lengths = [10, 20, 30, 40, 60, 120, 300, 600, 1800, 3600, 7200].filter(t => t <= s.maxTime);
  const curve = rp => {
    const pts = {};
    for (const fps of [60, 100, 144, 240]) {
      const r = simulate({ ...p, rp }, { ...s, fps, maxTime: s.maxTime + 1, stopOnStall: false, farmTimes: lengths });
      for (const t of lengths) { const q = r.farm.points?.[t]; if (q) (pts[t] ||= []).push(q); }
    }
    return lengths.filter(t => pts[t]).map(t => {
      const ep = pts[t].map(q => q.epL).sort((x, y) => x - y), rt = pts[t].map(q => q.rateL).sort((x, y) => x - y);
      return { time: t, epLo: ep[0], epHi: ep[ep.length - 1], rateLo: rt[0], rateHi: rt[rt.length - 1], rateMid: (rt[1] + rt[rt.length - 2]) / 2 };
    });
  };
  const bestCurve = curve(best.rp);
  const curCurve = profile.rp.reduce((a, b) => a + b, 0) <= profile.maximumRP ? curve(profile.rp) : null;
  const pick = bestCurve.reduce((x, y) => !x || y.rateMid > x.rateMid + 1e-9 ? y : x, null);
  return { best: { rp: best.rp, ...(bestRun.farm.best || {}), firstEternity: bestRun.farm.first }, current, runs: best.runs, bestCurve, curCurve, pick };
}

// ---------------------------------------------------------------- animals
// [id, name, AP cost, effect as the game applies it]; id = row*10 + column on the 9x9 grid
const ANIMALS = [[11, "Cat", 1, "IP gain × (Eternities + 1)"], [12, "Dog", 2, "Score Exponent + 0.03"], [13, "Parrot", 2, "IP gain × (animals owned + 1)"], [14, "Fish", 2, "IP gain × (EC completions + 1)"], [15, "Ferret", 2, "IP gain × 100"], [16, "Gopher", 12, "Score Exponent × 1.01"], [17, "Rabbit", 14, "Star Base × 1.3"], [18, "Hedgehog", 16, "Score Exponent + 0.01"], [19, "Meta-Cat", 18, "Stardust Exponent × 1.01"], [21, "Mouse", 2, "Score Exponent + 0.02"], [22, "Hamster", 3, "Lap Speed × 1.4"], [23, "Guinea Pig", 3, "Lap Speed × 2"], [24, "Jerboa", 2, "Lap Speed × 3"], [25, "Chinchilla", 3, "Lap Speed × 5"], [26, "Squirrel", 12, "Generator Exponent × 1.05"], [27, "Rat", 14, "Score Exponent × 1.005"], [28, "Mole", 16, "Score Exponent + 0.01"], [29, "Jackalope", 18, "Stardust Exponent × 1.01"], [31, "Chicken", 4, "IP gain × (Eternity milestones + 1)"], [32, "Pigeon", 4, "Infinities gained × (Animal milestones + 1)"], [33, "Rooster", 2, "Promo 4 Power × 1.45"], [34, "Duck", 3, "Promo 3 Power × 1.5"], [35, "Goose", 4, "Generator Exponent × 1.1"], [36, "Pheasant", 12, "Ascension Power × 2"], [37, "Peacock", 14, "Stardust Exponent × 1.03"], [38, "Owl", 16, "Score Exponent + 0.01"], [39, "Phoenix", 18, "Stardust Exponent × 1.01"], [41, "Pig", 4, "+1 Star Base"], [42, "Goat", 2, "Generator Multiplier × 3"], [43, "Sheep", 3, "Promo 1 Power × 10"], [44, "Cow", 4, "EP gain × floor(√(Eternities + 1))"], [45, "Horse", 4, "Star Base × 1.3"], [46, "Bull", 12, "Stardust Exponent + 0.05"], [47, "Llama", 14, "Stardust Exponent × 1.02"], [48, "Alpaca", 16, "Score Exponent + 0.01"], [49, "Unicorn", 18, "Stardust Exponent × 1.01"], [51, "Snake", 10, "EP Gain × 2"], [52, "Frog", 12, "Generator Exponent × 1.1"], [53, "Toad", 14, "Score Exponent + 0.05"], [54, "Turtle", 16, "Stardust Exponent + 0.1"], [55, "Chameleon", 18, "Star Base × 1.5"], [56, "Sea Turtle", 20, "Stardust Exponent × 1.05"], [57, "Lizard", 22, "Stardust Exponent × 1.01"], [58, "Crocodile", 24, "Score Exponent + 0.01"], [59, "Hydra", 26, "Stardust Exponent × 1.01"], [61, "Zebra", 14, "Score Exponent × 1.01"], [62, "Giraffe", 16, "IP gain × 1e10"], [63, "Lion", 18, "IP gain × 1e7"], [64, "Hippo", 20, "IP Gain × 1M (1e6)"], [65, "Rhino", 22, "IP Gain × 1M (1e6)"], [66, "Elephant", 24, "IP Gain × 1M (1e6)"], [67, "Anteater", 26, "IP Gain × 1M (1e6)"], [68, "Koala", 28, "IP Gain × 1M (1e6)"], [69, "Pegasus", 30, "IP Gain × 1M (1e6)"], [71, "Bunny", 18, "Generator Exponent × 1.01"], [72, "Fox", 20, "Generator Exponent × 1.01"], [73, "Wolf", 22, "Generator Exponent × 1.01"], [74, "Bear", 24, "Generator Exponent × 1.01"], [75, "Raccoon", 26, "Generator Exponent × 1.01"], [76, "Badger", 28, "Generator Exponent × 1.01"], [77, "Panda", 30, "Generator Exponent × 1.01"], [78, "Wombat", 32, "Generator Exponent × 1.01"], [79, "Hippogriff", 34, "Generator Exponent × 1.01"], [81, "Boar", 22, "Score Exponent × 1.001"], [82, "Panther", 24, "Score Exponent × 1.001"], [83, "Beaver", 26, "Score Exponent × 1.001"], [84, "Yak", 28, "Score Exponent × 1.001"], [85, "Bobcat", 30, "Score Exponent × 1.001"], [86, "Tiger", 32, "Score Exponent × 1.001"], [87, "Hyena", 34, "Score Exponent × 1.001"], [88, "Monkey", 36, "Score Exponent × 1.001"], [89, "Dragon", 38, "Score Exponent × 1.001"], [91, "Penguin", 26, "Stardust exponent × 1.01"], [92, "Polar Bear", 28, "Stardust exponent × 1.01"], [93, "Seal", 30, "Stardust exponent × 1.01"], [94, "Walrus", 32, "Stardust exponent × 1.01"], [95, "Dolphin", 34, "Stardust exponent × 1.01"], [96, "Orca", 36, "Stardust exponent × 1.01"], [97, "Bat", 38, "Stardust exponent × 1.01"], [98, "Eagle", 40, "Stardust exponent × 1.01"], [99, "Nu", 100, "Score Exponent + 0.1"]];
// Cat (11) is always available; any other animal needs the one above or to its left; Nu (99) needs both.
function animalUnlocked(owned, id) {
  if (id === 11) return true;
  if (id === 99) return owned.has(89) && owned.has(98);
  return owned.has(id - 10) || owned.has(id - 1);
}
// Price (log10) of the m-th AP bought with a currency: 0 = EP, 1 = IP, 2 = Score
function apCostL(kind, m) {
  if (kind === 0) return m * LOG2 + (m > 50 ? (m - 50) * L(3) : 0) + (m > 150 ? (m - 150) * L(5) : 0);
  if (kind === 1) return 292 + 8 * m;
  return 25000 + 5000 * m;
}
// How many more AP a currency amount buys (the game prices a batch as the sum of its last three AP)
function apAffordable(kind, have, moneyL) {
  let n = 0;
  while (n < 100000) {
    const m = have + n + 1;
    let tot = apCostL(kind, m);
    if (n >= 1) tot = lAdd(tot, apCostL(kind, m - 1));
    if (n >= 2) tot = lAdd(tot, apCostL(kind, m - 2));
    if (tot > moneyL) break;
    n++;
  }
  return n;
}
function apStatus(profile) {
  const owned = new Set(profile.animals);
  const spent = ANIMALS.filter(a => owned.has(a[0])).reduce((x, a) => x + a[2], 0);
  const from = profile.apFrom || [0, 0, 0];
  const comp = profile.ecDone.reduce((x, y) => x + y, 0);
  const total = from[0] + from[1] + from[2] + comp + Math.round(2 * profile.supernova);
  const cur = profile.currency || [NEG, NEG, NEG];
  const buy = [0, 1, 2].map(k => apAffordable(k, from[k], cur[k]));
  return { total, spent, free: total - spent, buy, owned };
}
function goalProfile(profile, goal) {
  if (goal.kind === 'ec') return [{ ...profile, ec: goal.ec, difficulty: goal.difficulty }, {}];
  if (goal.kind === 'supernova') return [{ ...profile, ec: 0, target: 'supernova' }, {}];
  return [{ ...profile, ec: 0, target: 'ep' }, { maxTime: goal.cap || 60 }];
}
// Purchase plan with one step of lookahead: each step considers every animal available now and every pair "an animal plus
// one it unlocks", so a weak animal that opens a strong one is bought. Picks the best goal gain per AP until nothing helps
// or the budget runs out. The unlock rule is applied after every purchase.
function planPurchases(start, budget, rp, startValue, valueWith, describe, onProgress) {
  const steps = [];
  let animals = [...start], left = budget, cur = startValue;
  for (let step = 0; step < 81; step++) {
    const own = new Set(animals);
    const avail = ANIMALS.filter(a => !own.has(a[0]) && animalUnlocked(own, a[0]) && a[2] <= left);
    const moves = avail.map(a => [a]);
    for (const a of avail) {
      const own2 = new Set([...own, a[0]]);
      for (const b of ANIMALS) if (!own2.has(b[0]) && !animalUnlocked(own, b[0]) && animalUnlocked(own2, b[0]) && a[2] + b[2] <= left) moves.push([a, b]);
    }
    let pick = null;
    for (const m of moves) {
      const cost = m.reduce((x, a) => x + a[2], 0);
      const v = valueWith([...animals, ...m.map(a => a[0])], rp);
      if (!(v.value > cur + 1e-9)) continue;
      const score = cur === -Infinity ? v.value / cost : (v.value - cur) / cost;
      if (!pick || score > pick.score) pick = { m, v, score, cost };
    }
    if (onProgress) onProgress({ stage: 'plan', done: step + 1, bought: steps.length });
    if (!pick) break;
    // buy the first animal of the move; a pair's second animal is reconsidered next step
    const a = pick.m[0];
    animals.push(a[0]); left -= a[2];
    const v = valueWith(animals, rp);
    cur = Math.max(cur, v.value);
    steps.push({ id: a[0], name: a[1], cost: a[2], value: v.value, ...describe(v), opens: pick.m.length > 1 ? pick.m[1][1] : null });
  }
  return steps;
}

// Animal advisor: which affordable animal helps a goal most, and a purchase plan within an AP budget (optionally from a respec).
// Candidates are scored with the goal's best RP build for the current animals; the top three are re-scored with
// their own best RP build.
function adviseAnimals(profile, settings = {}, goal, apBudget, onProgress, respecBudget = 0) {
  profile = { ...profile, maxAnimals: Math.max(profile.maxAnimals || 0, profile.animals.length) };   // milestones survive a respec
  const [gp, extra] = goalProfile(profile, goal);
  const s = { maxTime: 3600, ...settings, ...extra };
  const base = optimizeRP(gp, s, 200);
  const cache = new Map();
  const valueWith = (animals, rp) => {
    const key = [...animals].sort((x, y) => x - y).join(',') + '|' + rp.join(',');
    if (!cache.has(key)) { const r = simulate({ ...gp, animals, rp }, s); cache.set(key, { value: objective(r), res: r }); }
    return cache.get(key);
  };
  const describe = (v) => v.res.farm ? { rateL: v.res.farm.best ? v.res.farm.best.rateL : null } : { reached: v.res.reached, time: v.res.time, scoreL: v.res.scoreL };
  const owned = new Set(profile.animals);
  const cands = ANIMALS.filter(a => !owned.has(a[0]) && animalUnlocked(owned, a[0]) && a[2] <= apBudget);
  const scored = cands.map((a, i) => {
    const v = valueWith([...profile.animals, a[0]], base.rp);
    if (onProgress) onProgress({ stage: 'single', done: i + 1, total: cands.length });
    return { id: a[0], name: a[1], cost: a[2], effect: a[3], value: v.value, ...describe(v), rp: base.rp };
  }).sort((x, y) => y.value - x.value);
  for (const c of scored.slice(0, 3)) {
    const o = optimizeRP({ ...gp, animals: [...profile.animals, c.id] }, s, 150);
    if (o.value > c.value) { c.value = o.value; c.rp = o.rp; Object.assign(c, describe(valueWith([...profile.animals, c.id], o.rp))); }
  }
  scored.sort((x, y) => y.value - x.value);
  const plan = planPurchases(profile.animals, apBudget, base.rp, base.value, valueWith, describe, onProgress);
  let animals = [...profile.animals, ...plan.map(x => x.id)], cur = plan.length ? plan[plan.length - 1].value : base.value, rp = base.rp;
  // respec: refund every animal and rebuild from Cat with all AP ever earned plus the extra budget
  let respec = null;
  if (respecBudget) {
    const steps = planPurchases([], respecBudget, base.rp, -Infinity, valueWith, describe, q => onProgress && onProgress({ ...q, stage: 'respec' }));
    const set = steps.map(x => x.id);
    const o = optimizeRP({ ...gp, animals: set }, s, 150);
    const best = o.value > (steps.length ? steps[steps.length - 1].value : -Infinity) ? o.rp : base.rp;
    respec = { steps, rp: best, result: describe(valueWith(set, best)), value: valueWith(set, best).value, cost: steps.reduce((x, y) => x + y.cost, 0), budget: respecBudget };
  }
  let planRP = rp;
  if (plan.length) { const o = optimizeRP({ ...gp, animals }, s, 150); if (o.value > cur) { cur = o.value; planRP = o.rp; } }
  return { base: { rp: base.rp, value: base.value, ...describe(valueWith(profile.animals, base.rp)) }, singles: scored, plan, planValue: cur, planRP,
    planResult: describe(valueWith(animals, planRP)), budget: apBudget, respec };
}

// ---------------------------------------------------------------- laboratory
// Lab Points per second = (Base·Mult)^Power with Base = 0.2·2^Supernova·level, Mult = 1 + 0.6·level, Power = 1 + 0.01·level.
// Each Lab level costs 40·1.1^n LP (n = RP already earned) with extra growth past 200, 500, 1000, 2500, 5000 and 10000.
const LAB_SCALING = [[200, 1.02], [500, 1.1], [1000, 1.2], [2500, 1.5], [5000, 2], [10000, 10]];
// mods: Dilation Upgrade 5 × Tree Middle-3 raise the Supernova Lab Base bonus; Dilation Upgrade 9 strengthens Power.
function lpRateL(levels, sn, mods = {}) {
  const [b, m, p] = levels;
  if (b <= 0) return NEG;
  return (1 + .01 * (mods.du9 || 1) * (mods.labPow || 1) * p) * (L(.2 * b) + sn * (mods.snPow || 1) * LOG2 + L(1 + .6 * m));
}
// EP price (log10) of the next level of Lab upgrade i from level lv
function labCostL(i, lv) {
  if (i === 0) return 1 + lv * LOG2;
  if (i === 1) return L(75) + lv * L(3);
  const m = lv + 1;
  return L(250) + m * (LOG2 + m * L(1.01));
}
function rpCostL(n) {
  let c = L(40) + n * L(1.1);
  for (const [start, pw] of LAB_SCALING) if (n > start) c += (n - start) * L(pw);
  return c;
}
// Cheapest total price (log10) of k more levels of upgrade i from level lv
function labBatchL(i, lv, k) { let t = NEG; for (let j = 0; j < k; j++) t = lAdd(t, labCostL(i, lv + j)); return t; }
// Best way to spend an EP amount on Base/Mult/Power for the highest LP per second (exhaustive over level counts).
function bestLabPurchase(levels, epL, sn, mods = {}) {
  let best = { add: [0, 0, 0], rateL: lpRateL(levels, sn, mods), costL: NEG };
  const maxK = i => { let k = 0; while (k < 400 && labBatchL(i, levels[i], k + 1) <= epL) k++; return k; };
  const kb = maxK(0), km = maxK(1);
  for (let b = 0; b <= kb; b++) {
    const cb = labBatchL(0, levels[0], b);
    for (let m = 0; m <= km; m++) {
      const cbm = lAdd(cb, labBatchL(1, levels[1], m));
      if (cbm > epL) break;
      let p = 0, cp = cbm;
      while (p < 400) { const next = lAdd(cp, labCostL(2, levels[2] + p)); if (next > epL) break; cp = next; p++; }
      const lv = [levels[0] + b, levels[1] + m, levels[2] + p];
      const r = lpRateL(lv, sn, mods);
      if (r > best.rateL + 1e-12 || (Math.abs(r - best.rateL) <= 1e-12 && cp < best.costL)) best = { add: [b, m, p], rateL: r, costL: cp };
    }
  }
  return best;
}
// Seconds until the next RP at an LP rate
function timeToNextRP(ptsL, maxRP, rateL) {
  const need = lSub(rpCostL(maxRP), ptsL);
  return need === NEG ? 0 : 10 ** (need - rateL);
}
// Lab projection: EP comes in at epRateL per second and is spent on the best Lab purchase every step.
function labProject(lab, sn, epRateL, hours = 24, marks = [1, 6, 24], gameSpeed = 1, mods = {}) {
  let levels = lab.levels.slice(), epL = lab.epL, ptsL = lab.ptsL, rp = lab.maxRP, t = 0;
  const out = [], end = hours * 3600;
  let mi = 0;
  while (t < end) {
    const dt = t < 3600 ? 30 : 300;
    if (epRateL > NEG) epL = lAdd(epL, epRateL + L(dt));
    const buy = bestLabPurchase(levels, epL, sn, mods);
    if (buy.add.some(Boolean)) { levels = levels.map((v, i) => v + buy.add[i]); epL = lSub(epL, buy.costL); }
    ptsL = lAdd(ptsL, lpRateL(levels, sn, mods) + L(dt * gameSpeed));
    while (ptsL >= rpCostL(rp)) { ptsL = lSub(ptsL, rpCostL(rp)); rp++; }
    t += dt;
    while (mi < marks.length && t >= marks[mi] * 3600) { out.push({ hours: marks[mi], rp, gained: rp - lab.maxRP, levels: levels.slice(), epL }); mi++; }
  }
  return out;
}

// ---------------------------------------------------------------- automation tuner
// Candidate values per automation setting (the settings the simulator applies each frame).
const AUTO_SPACE = {
  prestigeMult: [1.01, 1.1, 1.2, 1.5, 2, 10, 100, 1000],
  prestigeMinTime: [0, .1, .5, 1, 2, 5],
  promoteLevels: [1, 2, 5, 10, 50],
  promoteTime: [0, .1, .5, 1, 2, 5],
  slowdownAt: [10, 20, 50, 100, 500, 1000, Infinity],
  infinityIPMult: [1, 10, 100, 1000, 1e5, 1e10, 1e50]
};
function autoValue(key, v) { return key === 'slowdownAt' && v === Infinity ? { autoSlowdown: false } : key === 'slowdownAt' ? { autoSlowdown: true, slowdownAt: v } : key === 'prestigeMult' ? { prestigeMult: v, prestigeMultAfter: v } : { [key]: v }; }
// Coordinate search over AUTO_SPACE for a goal, holding the goal's best RP build, then re-optimizing RP.
function tuneAutomation(profile, settings = {}, goal, onProgress) {
  const [gp, extra] = goalProfile(profile, goal);
  const s0 = { maxTime: 3600, ...settings, ...extra };
  const start = optimizeRP(gp, s0, 150);
  const run = (sett, rp) => { const r = simulate({ ...gp, rp }, { ...s0, ...sett }); return { value: objective(r), res: r }; };
  const describe = v => v.res.farm ? { rateL: v.res.farm.best ? v.res.farm.best.rateL : null, time: v.res.farm.best ? v.res.farm.best.time : null } : { reached: v.res.reached, time: v.res.time, scoreL: v.res.scoreL };
  let cur = {}, best = run(cur, start.rp), n = 0;
  const base = best;
  for (let pass = 0; pass < 2; pass++) {
    for (const [key, vals] of Object.entries(AUTO_SPACE)) {
      for (const v of vals) {
        const trial = { ...cur, ...autoValue(key, v) };
        const r = run(trial, start.rp);
        if (onProgress && ++n % 4 === 0) onProgress({ runs: n });
        if (r.value > best.value + 1e-9) { best = r; cur = trial; }
      }
    }
  }
  const final = optimizeRP(gp, { ...s0, ...cur }, 150);
  const finalRun = final.value > best.value ? run(cur, final.rp) : best;
  return { before: { ...describe(base), rp: start.rp }, after: { ...describe(finalRun), rp: final.value > best.value ? final.rp : start.rp }, changes: cur,
    settings: { ...settings, ...cur } };
}

// ---------------------------------------------------------------- AP planner
// AP bought with Score or IP depends on how high they peak in a run. For each, find the RP build with the highest
// peak inside an ordinary Eternity of at most `cap` seconds, and how many AP that peak buys at the save's AP prices.
function planAP(profile, settings = {}, cap = 60, onProgress) {
  const from = profile.apFrom || [0, 0, 0];
  const out = {};
  for (const [key, kind, target] of [['score', 2, 'score'], ['ip', 1, 'ip']]) {
    const p = { ...profile, ec: 0, target };
    const o = optimizeRP(p, { maxTime: cap, ...settings, maxTime: cap, stopOnStall: false }, 150, q => onProgress && onProgress({ currency: key, runs: q.runs }));
    const r = simulate({ ...p, rp: o.rp }, { ...settings, maxTime: cap, stopOnStall: false });
    const peakL = key === 'score' ? r.scoreL : r.stats.IPL;
    out[key] = { rp: o.rp, peakL, time: r.time, ap: apAffordable(kind, from[kind], peakL), nextL: apCostL(kind, from[kind] + 1) };
  }
  const st = apStatus(profile);
  out.ep = { ap: st.buy[0], nextL: apCostL(0, from[0] + 1), haveL: (profile.currency || [NEG])[0] };
  out.free = st.free;
  out.total = st.free + out.ep.ap + out.score.ap + out.ip.ap;
  return out;
}

// ---------------------------------------------------------------- dilation
// Dilation Upgrades (DU1..DU9) and the Dilation Tree, as the game computes them every frame.
const DU_COST = [[500, 1.1], [1e4, 1.2], [1e6, 1.3], [2e7, 1.4], [1e9, 1.5], [1e10, 1.6], [1e12, 1.7], [1e13, 1.8], [1e16, 2]];
const DU_INFO = ['Weakens all Dilation penalties', 'Dilation Points gain', 'Free levels for every Lab RP upgrade', 'Common exponent multiplier',
  'Power of Supernova bonuses', 'Generator exponent multiplier', 'EP gain', 'Ascension power multiplier', 'Lab Power upgrade strength'];
// EP price (log10) of Dilation Upgrade level n (1-based) in DP
function duCostL(i, n) {
  let c = L(DU_COST[i][0]) + (n - 1) * L(DU_COST[i][1]);
  if (n > 1000) c *= 1 + .0025 * (n - 1000);
  if (n > 4000) c *= 1 + .01 * (n - 4000);
  if (n > 10000) c *= 1 + .025 * (n - 10000);
  return c;
}
const DTP_SCALING = [[0, 27, 6, 1], [5, 75, 9, 1], [10, 130, 14, 1], [16, 240, 25, 1], [33, 650, 15, 1], [40, 880, 40, 1], [48, 1200, 160, 1], [55, 2320, 80, 2]];
// e: zodiac/sacrifice DTPCost exponent on log10 of the price (1 without Unity)
function dtpCostL(n, e = 1) {
  if (n >= 65) return (10320 * 1.125 ** (n - 65) * L(n - 55)) ** e;
  let sc = DTP_SCALING[0];
  for (const x of DTP_SCALING) if (x[0] <= n) sc = x;
  return (sc[1] + sc[2] * (n - sc[0]) ** sc[3]) ** e;
}
function dilationState(p) {
  const d = p.dil || {};
  const du = (d.du || []).concat(Array(9).fill(0)).slice(0, 9);
  const tr = d.tree || { c: 0, t: [0, 0, 0, 0], m: [0, 0, 0, 0], b: [0, 0, 0, 0] };
  const achHas = n => p.achList ? p.achList.includes(n) : p.achievements >= n;
  const U = unityLayer(p);
  const RL = p.attacks ? relicEffects(p.attacks, achHas).R : [];
  // unspent AP, softcapped, drives Center and Bottom-2
  let ap = p.apFrom && typeof apStatus === 'function' ? Math.max(0, apStatus(p).free) : 0;
  if (ap > 5e5) ap = (ap / 5e5) ** .45 * 5e5;
  if (ap > 1e6) ap = 10 ** ((L(ap) / 6) ** .2 * 6);
  // index-4 upgrades boost each other; steady state of the per-frame update
  const a = .1 * (achHas(29) && achHas(140) ? 1 + .3 * U.zs(20) : 1);
  const LT = tr.t[3], LM = tr.m[3], LB = tr.b[3];
  const M4 = 1 / (1 - a * LM), T4 = (1 + a * LT) / (1 - a * a * LT * LB), B4 = 1 + a * LB * T4;
  const lv = (x, f, zero) => x > 0 ? f(x) : zero;
  const tree = {
    center: lv(tr.c, l => (1 + .0005 * U.zs(19) * (l + 1)) ** ap, 1),
    top1: lv(tr.t[0], l => 1 + .15 + .15 * B4 * l, 1), mid1: lv(tr.m[0], l => 1 + .1 * M4 + .1 * M4 * l, 1), bot1: lv(tr.b[0], l => 1 + .2 * T4 + .2 * T4 * l, 1),
    top2L: lv(tr.t[1], l => (1.75 + .25 * B4 * l) * L((p.eternities || 0) + 1), 0),
    mid2: lv(tr.m[1], l => 5 * (2 * M4) ** l / Math.max(.01, p.fastestEter || 1), 0),
    bot2: lv(tr.b[1], l => .01 * T4 * l * ap, 0),
    top3: lv(tr.t[2], l => .9 ** B4 * (.95 ** B4) ** (l - 1), 1), mid3: lv(tr.m[2], l => 1 + .075 * M4 * l, 1),
    bot3L: lv(tr.b[2], l => (p.supernova || 0) * L(1.75 * T4 + .25 * T4 * l), 0), T4, M4, B4
  };
  const M = (achHas(129) ? 1.1 : 1) * U.P[11];   // planet DilationUpgradesPower
  const cap = (e, t, q) => e > t ? (e / t) ** q * t : e;
  let du4 = (1 + .001 * M) ** du[3];
  if (du4 > 1.2) { du4 = (du4 / 1.2) ** .3 * 1.2; if (du4 > 40) du4 = (du4 / 40) ** .001 * 40; }
  const eff = {
    du1: 1 + .03 * tree.top1 * M * du[0], du2L: du[1] * L(1 + .07 * tree.mid1 * M), du3: 3 * tree.bot1 * M * du[2], du4,
    du5: cap(1 + .02 * M * du[4], 3, .25), du6: 1 + .01 * M * du[5], du7L: du[6] * L(10 * M), du8: 1 + M * du[7], du9: cap(1 + .01 * M * du[8], 2, .25)
  };
  const q = eff.du1;
  const pen = { power: 24 / q + 1, genExp: 999 / q + 1, starExp: 99 / q + 1, asc: 1 - .9 ** q, lap1: 1 - .9 ** q, lap2: 9 / q + 1, ip: 1 - .99 ** q };
  const ec10 = EC_REWARD[9][Math.min((p.ecDone || [])[9] || 0, 5)];
  return { du, tree, levels: tr, ...eff, pen, snPow: eff.du5 * tree.mid3 * (RL[10] || 1), snReqExp: tree.top3 * U.zs(15), etersPerSec: tree.mid2 * 10 ** U.UB.eter * U.zs(12) * U.P[4], labPow: U.zs(14), dtpExp: U.zs(18), dpExp: U.zs(16) * (RL[9] || 1), freeRP: Math.floor(eff.du3 + tree.bot2),
    dpMultL: eff.du2L + L(ec10) + L(tree.center) + tree.top2L + tree.bot3L + U.UB.DP + L(U.P[6]), unlocked: (p.maxAnimals || (p.animals || []).length) >= 81,
    treeUnlocked: (p.ecDone || []).reduce((x, y) => x + y, 0) >= 50, maxScoreL: d.maxScoreL ?? NEG, dpL: d.dpL ?? NEG, dtpBought: d.dtpBought || 0, dtpSpent: d.dtpSpent || 0 };
}
// Dilation Points per second (log10) from the best Score banked in Dilation
function dpIncomeL(dil, maxScoreL) {
  if (!(maxScoreL > 0)) return NEG;
  const Ls = maxScoreL;
  let x = Ls / 5;
  if (x >= 3000) x = (x / 3000) ** .6 * 3000;
  if (x >= 20000) x = (x / 20000) ** .4 * 20000;
  return (1.7 * L(Ls / 18) + x * L(1.0006) + L(12.5) + dil.dpMultL) * (dil.dpExp || 1);
}
// Dilated run: the RP build with the highest Score inside Dilation within `cap` seconds, and the DP income it banks.
function planDilation(profile, settings = {}, cap = 60, onProgress) {
  const p = { ...profile, ec: 0, target: 'score', dilated: true };
  const s = { ...settings, maxTime: cap, stopOnStall: false };
  const o = optimizeRP(p, s, 150, q => onProgress && onProgress({ runs: q.runs }));
  const r = simulate({ ...p, rp: o.rp }, s);
  const dil = dilationState(profile);
  const banked = Math.max(dil.maxScoreL, r.scoreL);
  const dpAfterL = dpIncomeL(dil, banked);
  // exit point: the first moment where banking already gives at least 90% of the DP income of staying the full length
  let exit = null;
  if (r.scoreL > dil.maxScoreL) for (const [t, sc] of r.trace) {
    if (sc > dil.maxScoreL && dpIncomeL(dil, sc) >= dpAfterL - L(1 / .9)) { exit = { time: t, scoreL: sc, dpL: dpIncomeL(dil, sc) }; break; }
  }
  return { rp: o.rp, peakL: r.scoreL, time: r.time, dpNowL: dpIncomeL(dil, dil.maxScoreL), dpAfterL, improves: r.scoreL > dil.maxScoreL, exit };
}

// EP per second of the player's own build and auto-Eternity rule (one simulated ordinary Eternity)
function farmNow(profile, settings = {}) {
  const auto = settings.autoEternity;
  const run = simulate({ ...profile, ec: 0, target: 'ep' }, { ...settings, maxTime: 600,
    farmEnd: auto ? { wait: settings.eternityWait || 0, minEPL: settings.eternityMinEPL ?? NEG } : undefined });
  return run.farm && (auto && run.farm.at ? run.farm.at : run.farm.best) || null;
}
const withDU = (profile, i, add) => {
  const du = dilationState(profile).du.slice(); du[i] += add;
  return { ...profile, dil: { ...(profile.dil || {}), du } };
};
// how many levels of Dilation Upgrade i the DP buys, and their total price (log10)
function duAffordable(i, lv, dpL) {
  let n = 0, tot = NEG;
  while (n < 100000) { const t = lAdd(tot, duCostL(i, lv + n + 1)); if (t > dpL) break; tot = t; n++; }
  return { n, costL: tot };
}
const delta = (a, b) => a === NEG && b === NEG ? 0 : a - b;
// One hour of passive Eternities (Dilation Tree Middle-2) added to the Eternity count; it feeds the Σ milestones and bonuses.
const PASSIVE_HORIZON = 3600;
// DP income after the next Dilated run (fixed RP build), EP per second of the player's farming setup, Lab Points per second
function measureDil(q, settings, cap, rpD) {
  const d0 = dilationState(q);
  if (d0.etersPerSec > 0) q = { ...q, eternities: (q.eternities || 0) + Math.floor(d0.etersPerSec * PASSIVE_HORIZON) };
  const d = dilationState(q);
  const run = simulate({ ...q, ec: 0, target: 'score', dilated: true, rp: rpD }, { ...settings, maxTime: cap, stopOnStall: false });
  const f = farmNow(q, settings);
  return { dpL: dpIncomeL(d, Math.max(d.maxScoreL, run.scoreL)), epL: f ? f.rateL : NEG,
    lpL: q.lab && q.lab.levels[0] ? lpRateL(q.lab.levels, q.supernova || 0, d) : NEG, etersPerSec: d0.etersPerSec };
}
const TREE_NODES = [['c', 0, 'Center'], ['t', 0, 'Top-1'], ['t', 1, 'Top-2'], ['t', 2, 'Top-3'], ['t', 3, 'Top-4'], ['m', 0, 'Middle-1'], ['m', 1, 'Middle-2'],
  ['m', 2, 'Middle-3'], ['m', 3, 'Middle-4'], ['b', 0, 'Bottom-1'], ['b', 1, 'Bottom-2'], ['b', 2, 'Bottom-3'], ['b', 3, 'Bottom-4']];
const TREE_INFO = { Center: 'DP gain from unspent AP', 'Top-1': 'Dilation Upgrade 1 strength', 'Top-2': 'DP gain from Eternities', 'Top-3': 'Lower Supernova requirements',
  'Top-4': 'Boosts the Bottom branch', 'Middle-1': 'Dilation Upgrade 2 strength', 'Middle-2': 'Passive Eternities', 'Middle-3': 'Supernova bonus power', 'Middle-4': 'Boosts the Middle branch',
  'Bottom-1': 'Dilation Upgrade 3 strength', 'Bottom-2': 'Free RP levels from unspent AP', 'Bottom-3': 'DP gain from Supernovas', 'Bottom-4': 'Boosts the Top branch' };
const treeLevel = (tr, [k, i]) => k === 'c' ? tr.c : tr[k][i];
function treeWith(tr, [k, i], add) {
  const n = { c: tr.c, t: tr.t.slice(), m: tr.m.slice(), b: tr.b.slice() };
  if (k === 'c') n.c += add; else n[k][i] += add;
  return n;
}
// a node can take a point when it is below level 5 and the node before it on its branch (the Center for the first) has a level
const treeOpen = (tr, [k, i]) => treeLevel(tr, [k, i]) < 5 && (k === 'c' || (i === 0 ? tr.c > 0 : tr[k][i - 1] > 0));
// Dilation Tree: how many more tree points the DP buys (65 at most), then places every free point one at a time on the node
// with the largest simulated gain (DP × EP × Lab, after an hour of passive Eternities).
function planTree(profile, settings = {}, cap = 600, dilRP, onProgress, maxSteps = 12) {
  const dil = dilationState(profile);
  let tr = dil.levels, bought = dil.dtpBought, dp = dil.dpL, buy = 0, buyCostL = NEG;
  while (bought + buy < 65) { const c = dtpCostL(bought + buy, dil.dtpExp); const t = lAdd(buyCostL, c); if (t > dp) break; buyCostL = t; buy++; }
  const free = Math.max(0, dil.dtpBought - dil.dtpSpent) + buy;
  const rpD = dilRP || planDilation(profile, settings, cap).rp;
  const at = t => ({ ...profile, dil: { ...(profile.dil || {}), tree: t } });
  let cur = measureDil(at(tr), settings, cap, rpD);
  const start = cur, steps = [];
  for (let n = 0; n < Math.min(free, maxSteps); n++) {
    let best = null;
    for (const node of TREE_NODES) {
      if (!treeOpen(tr, node)) continue;
      const t = treeWith(tr, node, 1), m = measureDil(at(t), settings, cap, rpD);
      const g = { node: node[2], level: treeLevel(t, node), dDP: delta(m.dpL, cur.dpL), dEP: delta(m.epL, cur.epL), dLP: delta(m.lpL, cur.lpL), etersPerSec: m.etersPerSec, m, t };
      g.gain = g.dDP + g.dEP + g.dLP;
      if (!best || g.gain > best.gain) best = g;
    }
    if (!best) break;
    steps.push({ node: best.node, level: best.level, dDP: best.dDP, dEP: best.dEP, dLP: best.dLP, gain: best.gain, etersPerSec: best.etersPerSec });
    tr = best.t; cur = best.m;
    if (onProgress) onProgress({ done: n + 1, total: Math.min(free, maxSteps) });
  }
  return { free, buy, buyCostL, nextCostL: bought + buy < 65 ? dtpCostL(bought + buy, dil.dtpExp) : null, dpL: dp, steps, start, end: cur, levels: tr,
    total: { dDP: delta(cur.dpL, start.dpL), dEP: delta(cur.epL, start.epL), dLP: delta(cur.lpL, start.lpL) }, unlocked: dil.treeUnlocked };
}

// Dilation Point spending: for each upgrade, spend all DP on it and measure three things by simulation:
// DP income after the next Dilated run (same RP build), EP per second of the player's own farming setup, and Lab
// Points per second. Gains are log10 factors; the recommendation is the largest combined factor (DP × EP × Lab).
function planDU(profile, settings = {}, cap = 600, dilRP, onProgress) {
  const dil = dilationState(profile);
  const rpD = dilRP || planDilation(profile, settings, cap).rp;
  const measure = q => measureDil(q, settings, cap, rpD);
  const base = measure(profile), options = [];
  for (let i = 0; i < 9; i++) {
    const a = duAffordable(i, dil.du[i], dil.dpL);
    if (!a.n) continue;
    const m = measure(withDU(profile, i, a.n));
    const o = { du: i + 1, levels: a.n, costL: a.costL, ...m, dDP: delta(m.dpL, base.dpL), dEP: delta(m.epL, base.epL), dLP: delta(m.lpL, base.lpL) };
    o.gain = o.dDP + o.dEP + o.dLP;
    options.push(o);
    if (onProgress) onProgress({ done: i + 1, total: 9 });
  }
  options.sort((x, y) => y.gain - x.gain);
  return { base, options, best: options.find(o => o.gain > 1e-6) || null, dpL: dil.dpL, rp: rpD };
}

// What to do next, across everything: the fastest challenge or Supernova that clears, a Dilated run, or EP farming.
// Order: a clear within 10 minutes; else a Dilated run that at least doubles DP income; else any clear; else farm EP.
function decideNext(profile, settings, results, onProgress) {
  const dil = dilationState(profile);
  const farm = farmNow(profile, settings);
  let labNext = null;
  if (profile.lab && farm) {
    const lv = profile.lab.levels, costs = [0, 1, 2].map(i => labCostL(i, lv[i]));
    const costL = Math.min(...costs), i = costs.indexOf(costL), ep = profile.lab.epL ?? NEG;
    labNext = { upgrade: i, costL, time: ep >= costL ? 0 : 10 ** (lSub(costL, ep) - farm.rateL) };
  }
  let dilation = null, spend = null;
  if (dil.unlocked) {
    if (onProgress) onProgress({ current: { kind: 'dilation' } });
    dilation = planDilation(profile, settings, 600);
    if (dil.dpL > NEG && [0, 1, 2, 3, 4, 5, 6, 7, 8].some(i => duCostL(i, dil.du[i] + 1) <= dil.dpL)) {
      if (onProgress) onProgress({ current: { kind: 'dp' } });
      spend = planDU(profile, settings, 600, dilation.rp);
    }
  }
  let tree = null;
  if (dil.treeUnlocked && dil.unlocked && dilation) {
    const t = planTree(profile, settings, 600, dilation.rp, null, 1);
    if (t.steps.length) tree = t;
  }
  const clear = results.find(r => r.reached) || null;
  const dilGain = dilation && dilation.improves ? (dilation.dpNowL === NEG ? Infinity : dilation.dpAfterL - dilation.dpNowL) : 0;
  let action;
  if (clear && clear.time <= 600) action = { kind: clear.kind, pick: clear };
  else if (dilGain >= L(2)) action = { kind: 'dilation', dilation };
  else if (clear) action = { kind: clear.kind, pick: clear };
  else action = { kind: 'farm', farm, labNext };
  return { action, farm, labNext, dilation, spend, tree, dilGain };
}
// Zodiacs on planets: starting from the current placement, try every owned zodiac on every open planet (and swaps), keeping a
// change when the combined simulated gain (EP per second × DP income after a Dilated run × Lab Points per second) improves.
// Placing a zodiac costs a Unity reset in the game, so only changes that help are suggested.
function planPlanets(profile, settings = {}, onProgress, budget = 400) {
  const u = profile.unity || {};
  const all = [...(u.equipped || []), ...(u.inventory || [])].map((z, i) => ({ ...z, id: i }));
  const open = PLANETS.map((_, i) => (u.planetsOpen ? u.planetsOpen[i] : i === 0) || (u.equipped || []).some(z => z.planet === i));
  // equipped zodiacs come first in `all`, so the index of an equipped zodiac is its id
  let place = PLANETS.map((_, i) => (u.equipped || []).findIndex(z => z.planet === i));
  const prof = pl => ({ ...profile, unity: { ...u, equipped: pl.map((id, i) => id >= 0 ? { ...all[id], planet: i } : null).filter(Boolean) } });
  const cache = new Map(); let runs = 0;
  const score = pl => {
    const key = pl.join(',');
    if (!cache.has(key)) {
      // EP: the best EP per second over an ordinary Eternity (stable; an auto-Eternity cut-off makes single runs jumpy)
      const q = prof(pl), d = dilationState(q);
      const f = simulate({ ...q, ec: 0, target: 'ep' }, { ...settings, maxTime: 600 }).farm;
      const dRun = d.unlocked ? simulate({ ...q, ec: 0, target: 'score', dilated: true }, { ...settings, maxTime: 60, stopOnStall: false }) : null;
      const m = { epL: f && f.best ? f.best.rateL : NEG, dpL: dRun ? dpIncomeL(d, Math.max(d.maxScoreL, dRun.scoreL)) : NEG,
        lpL: q.lab && q.lab.levels[0] ? lpRateL(q.lab.levels, q.supernova || 0, d) : NEG };
      cache.set(key, m); runs++; if (onProgress && runs % 5 === 0) onProgress({ runs });
    }
    const m = cache.get(key);
    return { m, v: (m.epL === NEG ? -1e6 : m.epL) + (m.dpL === NEG ? 0 : m.dpL) + (m.lpL === NEG ? 0 : m.lpL) };
  };
  const start = score(place);
  let best = start, improved = true;
  while (improved && runs < budget) {
    improved = false;
    for (let pi = 0; pi < 12 && runs < budget; pi++) {
      if (!open[pi]) continue;
      for (let id = -1; id < all.length && runs < budget; id++) {
        if (place[pi] === id) continue;
        const pl = place.slice(), other = pl.indexOf(id);
        if (id >= 0 && other >= 0) pl[other] = pl[pi];   // swap with the planet that holds it
        pl[pi] = id;
        const sc2 = score(pl);
        if (sc2.v > best.v + 1e-9) { best = sc2; place = pl; improved = true; }
      }
    }
  }
  return { runs, place: place.map((id, i) => id >= 0 ? { planet: i, zodiac: all[id] } : null).filter(Boolean),
    start: start.m, end: best.m, gain: { dEP: delta(best.m.epL, start.m.epL), dDP: delta(best.m.dpL, start.m.dpL), dLP: delta(best.m.lpL, start.m.lpL) },
    changed: best !== start };
}

// ---------------------------------------------------------------- Attacks and relics (Unity layer)
const ATK_SPEED = [5e-4, 2.5e-4, 1.25e-4, 3.125e-5, 1.25e-5], ATK_DMG = [1, 3, 10, 150, 5000], ATK_COST = [10, 100, 1000, 1e6, 1e12];
// relic cost data (log10 base, log10 increment) and attack level needed, relics 0..74
const RELIC_DATA = [[1, L(1.2), 0], [L(25), L(1.3), 10], [L(50), L(1.5), 20], [L(70), L(2), 30], [2, L(1.4), 40], [L(180), L(1.5), 50], [L(200), L(1.55), 60],
  [L(500), L(2), 80], [L(2000), L(1.25), 100], [6, L(1.15), 150], [9, L(1.2), 200], [12, L(1.1), 250], [L(3.1e13), L(1.15), 300], [18, L(4000), 360],
  [24, L(1.6), 400], [25, L(1.05), 420], [29, L(1.333), 480], [50, L(1.75), 640], [52, L(1.2), 700], [95, L(5), 1000], [145, L(8), 1365], [150, 1, 1400],
  [166, L(6), 1500], [420, 2, 2200], [460, 4, 2300], [1160, 6, 3000], [1420, 8, 3030], [1680, 100, 3060], [2100, 20, 3150], [2480, 15, 3200], [2548, 32, 3250],
  [2710, 50, 3300], [2820, 33, 3333], [2910, 50, 3350], [3030, 16, 3400], [4660, 8, 3700], [5610, 25, 3800], [6200, 125, 3900], [19500, 1250, 5000],
  [80000, 4000, 5200], [116000, 6000, 5500], [165000, 7500, 6000], [266666, 6666, 6666], [675000, 25000, 7100], [2.5e6, 1e5, 7500], [2e7, 1e6, 10000],
  [5e8, 2e7, 12000], [7.5e8, 3e7, 14000], [1.2e9, 1e7, 15000], [1.5e9, 5e8, 16000], [4e9, 5e7, 20000], [1.2e10, 1e8, 20200], [1.5e10, 2e8, 20600],
  [5.32e10, 4e8, 23500], [1e11, 5e8, 27000], [1.6e11, 2.5e9, 30000], [2e11, 1e9, 30003], [2.5e12, 5e10, 30300], [8.4e12, 1e11, 31000], [1.8e13, 4e11, 32500],
  [4e13, 5e11, 34500], [4.8e13, 1e12, 35000], [6e13, 2e12, 36000], [8e13, 2.5e12, 37500], [1e14, 1.5e12, 38000], [1.25e14, 5e12, 39000], [2e14, 5e12, 40067],
  [3.5e14, 5e12, 40400], [1.4e15, 1e13, 42000], [1e16, 1e14, 45600], [1.3e16, 1.5e14, 46300], [1.5e16, 2e14, 47500], [3.4e16, 3e14, 50000],
  [9e18, 9e16, 60000], [1.5e21, 2e19, 90000]];
const RELIC_NAMES = ['Silver Coin', 'Pinewood Bracelet', 'Copper Bunny Statuette', 'Four Leaf Clover', 'Wolf Skull', 'Rusty Silver Sword', 'Snail Statue',
  'Golden Tooth', 'Midas Hand', 'Rusty Car Engine', 'Bottle of Divine Water', 'Sandstone Chest', 'Strategic Board Game', 'Palate Expander',
  'Comfortable Telescope', 'Cool Glasses', 'Magical Magnet', 'Mythical Rune', 'Ancient Extractor', 'Majestic Halberd', 'Queen of Spades'];
const RELIC_USE = ['Attack damage', 'Zodiac quality', 'Attack damage per zodiac level', 'Zodiac luck', 'Zodiac sell price', 'Common exponent (squared)',
  'Attack lap speed', 'Zodiac exp', 'Gold per kill', 'DP gain (power)', 'Supernova power', 'Attack damage per unlocked relic', 'Score → damage power',
  'Cheaper relics', 'Relics 2 and 4', 'Attack mult gain', 'Relic 9 power', 'Attack ascension power', 'Score → damage divider', 'Relics 16 and 18 power',
  'Relic 17 power'];
// log10 price of level n+1 of relic k (n = levels owned), before achievement/relic-13 discounts
function relicCostL(k, n, disc = 0) {
  const [b, inc] = RELIC_DATA[k];
  let c = b + inc * n;
  for (const [T, f] of [[100, x => 1 + (x - 100) / 100], [250, x => 1 + (x - 250) / 25], [400, x => 1 + (x - 400) / 8], [500, x => 1 + (x - 500) / 100],
    [1000, x => (1 + (x - 1000) / 100) ** 2], [4000, x => (1 + (x - 4000) / 50) ** 3], [10000, x => (1 + (x - 10000) / 10) ** 4]]) if (n > T) c *= f(n);
  return c - disc;
}
// relic effects that this calculator uses (attacks and core); later-stage modifiers (tarot, elements, refine) are left neutral
function relicEffects(at, ach) {
  const lv = k => { const r = (at.relics || [])[k] || {}; return Math.max(0, (r.amount || 0) - (r.regained || 0)); };
  const M = k => { const r = (at.relics || [])[k] || {}; let m = (ach(226) ? 1.05 : 1) * (ach(237) ? 1.01 : 1) * (ach(270) ? 1.01 : 1);
    if (ach(239)) { let l = 1 + 1e-5 * (ach(581) ? at.maxLevel : at.level); if (l > 1.1) l = 1.1 * (l / 1.1) ** .1; m *= l; }
    return m * Math.max(1, 1 + ((r.sacriLevel || 0) - 250) / 500); };
  const x = k => lv(k) * M(k), R = [];
  const E = k => lv(k);
  R[14] = 1 + .01 * x(14); R[19] = 1 + .1 * x(19);
  let v20 = .01 * E(20); if (v20 > 1) v20 = v20 ** .2 * M(20); if (v20 > 1.4) v20 = 1.4 * (v20 / 1.4) ** .25; R[20] = 1 + v20;
  let r16 = (1 + .02 * E(16) * M(16)) ** R[20]; if (r16 > 2e10) r16 = 2e10 * (r16 / 2e10) ** .1; R[16] = r16;
  R[0] = 1 + .2 * x(0); R[1] = 1 + .1 * R[14] * x(1); R[2] = E(2) ? 1.001 + .0002 * M(2) * (E(2) - 1) : 1; R[3] = 1 + .03 * R[14] * x(3);
  R[4] = 1 + .4 * x(4); R[5] = 1 + .005 * x(5); R[6] = 1 + .03 * x(6); R[7] = (2 * M(7)) ** E(7); R[8] = (1 + .05 * x(8)) ** R[16];
  R[9] = 1 + .01 * x(9); let r10 = 1 + .002 * x(10); if (r10 >= 1.4) r10 = 1.4 * (r10 / 1.4) ** .1; R[10] = r10;
  R[11] = E(11) ? 1.1 + .002 * M(11) * (E(11) - 1) : 1; R[12] = 2 + .05 * x(12); R[13] = (2 * M(13)) ** E(13);
  R[15] = (1 + x(15)) ** R[19]; R[17] = 2 + .05 * x(17) * R[19] ** 2; R[18] = .999 ** x(18);
  return { R, owned: k => ((at.relics || [])[k] || {}).amount > 0, lv, x, M };
}
function attacksFromSave(save) {
  const a = save.attacks || {};
  return {
    gold: bigL(a.gold), goldOnUnity: bigL(a.goldOnUnity), level: bigN((a.level || {}).level), maxLevel: bigN(a.maxLevelReached),
    circles: (a.revolutions || []).slice(0, 5).map(r => ({ amount: Number((r.thisBuyable || {}).amount) || 0, asc: Number(r.ascension) || 0, multL: bigL(r.mult), baseCostL: bigL((r.thisBuyable || {}).baseCost) })),
    relics: (a.relics || []).slice(0, 75).map(r => ({ amount: bigN(r.amount), sacriLevel: bigN(r.sacriLevel), regained: bigN(r.regainedLevelsEst) })),
    prestigeL: bigL(a.totalPrestigeMultCurrent), scoreL: bigL(save.score)
  };
}
// enemy HP (log10) at attack level x
function attackHPL(x) {
  let h = 2 + (x + 1) / 2 * x * L(1.001) + x * L(1.01) + L(1 + .05 * x);
  for (const [T, d] of [[1000, 1100], [2000, 256], [3000, 64], [5000, 32], [7000, 16], [10000, 10], [20000, 4], [30000, 2], [40000, 100], [50000, 1]]) if (x > T) h *= 1 + (x - T) / d;
  for (const [T, d] of [[1e5, 1000], [2.5e5, 100], [5e5, 10], [1e6, 1]]) if (x > T) h *= 1 + (x - T) ** 2 / d;
  return h;
}
// gold per kill (log10) from enemy HP (log10)
function attackGoldL(hL, R8) {
  let g = (hL - 2) * .75;
  for (const [T, q] of [[9, .333], [70, .5], [100, .33], [200, .25], [300, .2], [400, .16], [42000, .01], [160000, .003], [300000, .001], [300000, .001]]) if (g > T) g = T + (g - T) * q;
  if (g > 1e11) g = 1e11 + (g - 1e11) * (1e11 / g);
  return g + L(R8);
}
// One Unity of attacks, frame by frame: level 0 start, circles keep their levels/ascensions/mults. Returns level and banked gold
// (log10) at each mark (seconds). The core Score feeding damage is held at `scoreL` (the save's Score unless given).
function simulateAttacks(profile, opts = {}) {
  const at = opts.at || profile.attacks, U = unityLayer(profile);
  const achSet = profile.achList ? new Set(profile.achList) : null, ach = n => achSet ? achSet.has(n) : false;
  const { R, owned } = relicEffects(at, ach);
  const mc = mineralCore(profile), fps = opts.fps || 60, dt = 1 / fps, gs = (profile.gameSpeed || 1) * U.zs(21) * U.P[8] * mc.gs;
  const marks = (opts.marks || [10, 30, 60, 120, 300, 600, 1800, 3600]).slice().sort((a, b) => a - b), end = marks[marks.length - 1];
  const scoreL = opts.scoreL ?? at.scoreL;
  const zls = (profile.unity && profile.unity.equipped || []).reduce((a, z) => a + (z.level || 0), 0);
  let maxRelic = 0; while (maxRelic < 75 && at.maxLevel >= RELIC_DATA[maxRelic][2] && ((at.relics || [])[maxRelic] || {}).amount > 0) maxRelic++;
  const eh = elemHooks(profile);   // Elements: Earth node 3 powers gold, Wind node 6 multiplies ascension power by relic 1
  const ap = (owned(17) ? R[17] : 2) * (eh.ascR0 ? R[0] : 1);
  const pc = at.prestigeL || 0;
  const pmg = 10 ** ((pc / 2000) ** 2), pe0 = 1 + pc * .01 / 2000, pExp = pe0 > 2 ? (pe0 / 2) ** .1 * 2 : pe0;
  const multGainMult = (owned(15) ? R[15] : 1) * pmg;
  const sDiv = 10 ** (L(5e10) ** (owned(18) ? R[18] : 1)), sPow = owned(12) ? R[12] : 2, sTot = ach(192) ? 1 : 10;
  const sBaseL = sPow * (L(Math.max(scoreL, 0)) - L(sDiv)) - L(sTot);   // log10 of ((log10 score)/divider)^power / total divider
  const otherL = L(owned(0) ? R[0] : 1) + zls * L(owned(2) ? R[2] : 1) + maxRelic * L(owned(11) ? R[11] : 1);
  const lapMult = owned(6) ? R[6] : 1, R8 = owned(8) ? R[8] : 1;
  const cs = at.circles.map((c, i) => ({ ...c, prog: 0, dmgL: L(ATK_DMG[i]) + c.asc * L(ap), gainL: L(.001 * multGainMult) + c.asc * L(ap) }));
  let level = 0, hpL = attackHPL(0), cur = 10 ** 0 * 100, goldL = NEG, t = 0, mi = 0;
  const out = [];
  let curL = hpL, dealtL = NEG;   // current HP, total damage dealt (log10)
  while (t < end - 1e-9) {
    t += dt;
    if (curL === NEG) { goldL = lAdd(goldL, (attackGoldL(hpL, R8) + mc.goldL) * eh.goldPow); level++; hpL = attackHPL(level); curL = hpL; }
    const totL = sBaseL + pExp * cs.reduce((a, c) => a + c.multL, 0) + otherL;
    let dmgL = NEG;
    for (let i = 0; i < 5; i++) {
      const c = cs[i];
      if (!c.amount) continue;
      c.prog += dt * (c.amount + 20) * ATK_SPEED[i] * lapMult * gs;
      if (c.prog >= 1) { const laps = Math.floor(c.prog); c.prog -= laps; c.multL = lAdd(c.multL, c.gainL + L(laps)); dmgL = lAdd(dmgL, c.dmgL + totL + L(laps)); }
    }
    if (dmgL !== NEG) { dealtL = lAdd(dealtL, dmgL); curL = dmgL >= curL ? NEG : lSub(curL, dmgL); }
    while (mi < marks.length && t >= marks[mi] - 1e-9) { out.push({ time: marks[mi], level, goldL, rateL: goldL === NEG ? NEG : goldL - L(marks[mi]), dealtL }); mi++; }
  }
  return { marks: out, circles: cs.map(c => ({ amount: c.amount, asc: c.asc, multL: c.multL })), relicEffects: R, maxRelic };
}
// Next purchase with the gold you have: each affordable option (a circle level, an ascension, the next level of each unlocked
// relic) is simulated for one Unity of `len` seconds; the pick has the most gold per hour.
function planAttacks(profile, len = 600, onProgress) {
  const at = profile.attacks;
  const base = simulateAttacks(profile, { marks: [len] }).marks[0];
  const opts = [];
  at.circles.forEach((c, i) => {
    const inc = L(1.25 + .15 * c.asc);
    // the first level of circle 1 is free
    const costL = i === 0 && c.amount === 0 && c.asc <= 0 ? NEG : (c.baseCostL > NEG ? c.baseCostL : L(ATK_COST[i])) + c.amount * inc;
    const unlocked = i === 0 || at.circles[i - 1].amount > 4;
    if (unlocked && c.amount < 20 && costL <= at.gold) opts.push({ kind: 'level', i, costL, at: { ...at, circles: at.circles.map((q, j) => j === i ? { ...q, amount: q.amount + 1 } : q) } });
    if (c.amount >= 20) opts.push({ kind: 'ascend', i, costL: NEG, at: { ...at, circles: at.circles.map((q, j) => j === i ? { ...q, amount: 1, asc: q.asc + 1, baseCostL: costL } : q) } });
  });
  for (let k = 0; k < 21; k++) {
    if (at.maxLevel < RELIC_DATA[k][2]) continue;
    const r = (at.relics || [])[k] || { amount: 0 }, costL = relicCostL(k, r.amount);
    if (costL <= at.gold) opts.push({ kind: 'relic', k, costL, at: { ...at, relics: at.relics.map((q, j) => j === k ? { ...q, amount: q.amount + 1 } : q) } });
  }
  const res = opts.map((o, n) => { const m = simulateAttacks(profile, { at: o.at, marks: [len] }).marks[0]; if (onProgress) onProgress({ done: n + 1, total: opts.length });
    // gold per hour decides; before the first kill, total damage dealt does
    const gain = m.rateL === NEG && base.rateL === NEG ? 1e-6 * delta(m.dealtL, base.dealtL) : delta(m.rateL, base.rateL);
    return { kind: o.kind, i: o.i, k: o.k, costL: o.costL, rateL: m.rateL, level: m.level, dealtL: m.dealtL, gain }; });
  res.sort((a, b) => b.gain - a.gain);
  return { len, base, options: res, best: res.find(o => o.gain > 1e-12) || null };
}

// ---------------------------------------------------------------- Minerals (Unity layer)
const MIN_UPG = ['MaxLevel', 'GridHeight', 'GridWidth', 'FallSpeed', 'LuckBonus', 'QualityBonus', 'GoldGain', 'CommonExponentMult', 'MagnetChance',
  'ChanceX2Magnets', 'VPGain', 'PPGain', 'SpawnPlusOne', 'MergePlusTwo', 'MoreMagnets'];
const MIN_UPG_INFO = ['Highest spawn level', 'Grid rows', 'Grid columns', 'Spawn cost fall per hour', 'Zodiac luck', 'Zodiac quality', 'Attack gold',
  'Common exponent', 'Magnet chance', 'Chance of double magnets', 'VP gain', 'Polish points gain', 'Chance to spawn one level higher',
  'Chance to merge two levels higher', 'Magnets per successful roll'];
const MIN_UPG_MAX = [1e9, 7, 7, 1e9, 1e9, 1e9, 1e9, 1e9, 1e9, 500, 1e9, 1e9, 500, 500, 1e9];
// types 0-9 (VP): [log10 base cost, log10 growth, soft-cap divisor]; types 10-14 (magnets): [base, growth], cost rounded up
const MIN_UPG_COST = [[1, L(7), 30], [6, 4, 0], [12, 3, 0], [L(2e6), L(50), 100], [L(2e7), 2, 50], [L(3e7), L(80), 60], [L(4e7), L(4), 100],
  [L(5e7), 8, 20], [290, 10, 300], [480, 20, 300], [4, 1.1], [8, 1.2], [4, 1.15], [6, 1.25], [40, 3]];
const MIN_LOGT = new Set([3, 6, 10, 11]);   // upgrade effects kept as log10
const POLISH = ['Sword', 'Axe', 'Spear', 'Bow', 'Knuckles'];
const POLISH_INFO = ['VP gain', 'Spawn cost fall', 'Attack gold', 'Attack ascension power', 'Mineral local speed'];
const POLISH_COST = [[0, L(1.1)], [L(2), L(1.15)], [L(3), L(1.2)], [L(4), L(1.25)], [L(5), L(1.4)]];
const SPECIALS = ['Red', 'Blue', 'Green', 'Pink', 'Yellow', 'Orange', 'Darkpurple', 'Lightblue', 'White', 'Black'];
const SPM_MULT = { 0: 3, 4: 10, 5: 1.01, 6: 1.5 }, SPM_ADD = { 1: .01, 2: .01, 3: .05, 7: .05, 8: .05, 9: .2 };
// log10 VP/magnet price of level lv+1 (lv = current level, starts at 1); `cheap`: Bow milestone 10
function minUpgCostL(t, lv, cheap = false) {
  const x = lv - 1, [c, b, D] = MIN_UPG_COST[t];
  if (t >= 10) return L(Math.ceil(c * b ** x));
  let k = c + b * x;
  if (t === 0 && cheap) k *= .85;
  if (lv > 10 && D) k *= 1 + (lv - 10) / D;
  if (t === 0) for (const [T, d] of [[250, 16], [400, 7], [900, 2.25], [1200, 1.5], [1800, 1], [2200, 1]]) if (lv > T) k *= 1 + (lv - T) / d;
  return k;
}
// upgrade effect at level lv (log10 for MIN_LOGT types); refine nodes 72/69/80 from wiki texts
function minUpgEffect(t, lv, N = []) {
  switch (t) {
    case 0: return N[68] ? Math.floor(lv * (1 + .01 * N[68])) : lv;
    case 1: case 2: return lv + 2 + (N[71] ? 1 + (N[79] ? 1 : 0) : 0);
    case 3: return (lv - 1) * L(2 + (lv - 1) / 2);
    case 4: return .9 + .1 * lv;
    case 5: return .8 + .2 * lv;
    case 6: return (lv - 1) * LOG2;
    case 7: return lv <= 1 ? 1 : .99 + .01 * lv;
    case 8: return 1 + .01 * (lv - 1);
    case 10: return (lv - 1) * L(4);
    case 11: return (lv - 1) * L(1.2);
    case 14: return lv;
    default: return .001 * (lv - 1);   // 9, 12, 13: probabilities
  }
}
// log10 PP price of polish level n+1
function polCostL(t, n) {
  let k = POLISH_COST[t][0] + n * POLISH_COST[t][1];
  for (const [T, d] of [[10, 100], [25, 70], [50, 40], [100, 10], [250, 3]]) if (n > T) k *= 1 + (n - T) / d;
  if (n > 1000) k *= 1.01 ** (n - 1000);
  return k;
}
const minMilestones = m => POLISH.map((_, t) => [10, 25, 50, 100].map((T, j) => !!((m.ms || [])[t] || [])[j] || (m.pol[t] || 0) >= T));
const polEnh = (m, t) => (1 + .01 * ((m.enh || [])[t] || 0)) * ((m.nodes || [])[51] ? 1.02 : 1);
// polish weapon effect (log10 for Sword, Spear, Bow); refine nodes 4, 9, 37, 95, 98 from wiki texts
function polishEffect(t, lv, enh, ms, N = []) {
  const E = lv * enh;
  switch (t) {
    case 0: return E ** .9 * (ms[4][0] ? 1.2 : 1) * (N[3] ? 1 + .1 * N[3] : 1) * (N[97] ? 1000 : 1);
    case 1: return (1 + .05 * E) * (N[8] ? 1.5 : 1);
    case 2: return E ** .95 * L(3) * (N[94] ? 5000 : 1);
    case 3: return E ** .75 * L(1.4);
    default: { let e = (.1 + .005 * E ** .650514997832) * (N[36] ? 1.2 : 1); if (e > .3) e = .3 * ((e / (e + .7)) / .3) ** .6; return e; }
  }
}
const sacriL = l => { if (l > 27) l = (l / 27) ** .35 * 27; if (l > 40) l = (l / 40) ** .25 * 40; return l; };
// special mineral effects by type: log10 for Red/Yellow/Orange/Darkpurple, plain otherwise (Black chain of later stages left out)
function specialEffects(m) {
  const tot = [0, 1, 1, 1, 0, 0, 0, 1, 1, 0], sac = t => ((m.sacri || [])[t] || 0) >= 27;
  const add = (t, u) => { const s = 1 + .01 * ((m.smp || [])[t] || 0); if (t in SPM_MULT) tot[t] += u * s * L(SPM_MULT[t]); else tot[t] += SPM_ADD[t] * s * u; };
  for (const x of m.specials || []) if (x.type >= 0 && x.type < 10 && !sac(x.type)) add(x.type, 2 ** (x.level - 1));
  for (let t = 0; t < 10; t++) if (sac(t)) add(t, 2 ** (sacriL(m.sacri[t]) - 1) / (t === 9 ? 100 : 1));
  tot[1] = 1 / tot[1];
  return tot;
}
// what the core formulas read from Minerals: H44 common exponent, H28 game speed, attack gold (log10); neutral without Minerals
function mineralCore(p) {
  const m = p.minerals;
  if (!m) return { expMult: 1, gs: 1, goldL: 0 };
  const N = m.nodes || [], sme = specialEffects(m);
  return { expMult: minUpgEffect(7, m.upg[7], N), gs: sme[8], goldL: minUpgEffect(6, m.upg[6], N) + polishEffect(2, m.pol[2] || 0, polEnh(m, 2), minMilestones(m), N) + sme[4] };
}
function mineralsFromSave(save) {
  const m = save.minerals || {}, a = save.automation || {};
  const num = v => { const x = bigN(v); return Number.isFinite(x) ? x : 0; };
  const byName = (o, names, f) => names.map((n, i) => f((o || {})[n] || (o || {})[i] || {}));
  return {
    // checkpoints 600/601 (best level 30/70 reached once); older decoded saves lack them, so earned points count too
    unlocked: (save.unlockedAch || []).includes(239), polishOpen: (save.checkpoints || []).includes(600) || bigL(m.polishPoints) > NEG || bigL(m.refinePoints) > NEG,
    refineOpen: (save.checkpoints || []).includes(601) || bigL(m.refinePoints) > NEG,
    grid: Object.values(m.commonMinerals || {}).map(x => num(x && x.level)).filter(x => x >= 1),
    curLevel: Math.max(1, num(m.curMineralLevel)), costL: m.curMineralCost !== undefined ? bigL(m.curMineralCost) : 108,
    vpL: bigL(m.valuePoints), vpMaxL: bigL(m.valuePointsMaxTotal), best: num(m.bestMineralLevelThisRun),
    autoSpawn: !!m.autoSpawn, autoMerge: !!a.autoMinMerge, autoLevel: !!a.autoSetMineralLvl,
    upg: byName(m.upgrades, MIN_UPG, x => Math.max(1, num(x.level))),
    magnets: num(m.magnets), mergeLevel: num(m.mergeLevel), mergeExp: num(m.mergeCurExp), mergeProgress: num(m.mergeProgress),
    ppL: bigL(m.polishPoints), rfpL: bigL(m.refinePoints),
    pol: byName(m.polishUpgrades, POLISH, x => num(x.level)), ms: byName(m.polishUpgrades, POLISH, x => (x.milestones || []).map(Boolean)),
    enh: byName(m.polishEnchanceUpgrades, POLISH, x => num(x.level)),
    nodes: Array.from({ length: 200 }, (_, i) => num(((m.refineNodes || {})[i] || {}).level)),
    specials: Object.values(m.specialMinerals || {}).filter(Boolean).map(x => ({ type: enumIdx(x.type, SPECIALS), level: num(x.level) || 1 })).filter(x => x.type >= 0),
    smp: byName(m.smpUpgrades, SPECIALS, x => num(x.upgradeLevel)), sacri: byName(m.smpSacri, SPECIALS, x => num(x.level)),
    sunRunesL: bigL(m.sunRunes), moonRunesL: bigL(m.moonRunes), gsb: num(save.gameSpeedBonus)
  };
}
const mergeNextExp = lv => { const e = 10 * (lv + 1) ** 2; return lv >= 100 ? e ** (1 + (lv - 100) / 100) : e; };
// Everything the mineral formulas need for one state (upgrade/polish/node levels). Refine-node effects are code-gated but their
// values come from wiki texts (the RefineNode class is not decompiled); unknown ones are left out.
function mineralState(p, m) {
  m = m || p.minerals;
  const N = m.nodes || [], nv = i => N[i] || 0, has = i => nv(i) > 0;
  const achSet = p.achList ? new Set(p.achList) : null, ach = n => achSet ? achSet.has(n) : false;
  const rl = relicEffects(p.attacks || { relics: [] }, ach), own = rl.owned;
  const U = unityLayer(p);
  const ms = minMilestones(m), pe = POLISH.map((_, t) => polishEffect(t, m.pol[t] || 0, polEnh(m, t), ms, N));
  const ue = MIN_UPG.map((_, t) => minUpgEffect(t, m.upg[t] || 1, N)), sme = specialEffects(m);
  // local speed: core game speed bonus ^ Knuckles, soft-capped above 1e5 and 1e6
  let a = .05, b = .04;
  const sac = m.sacri || [];
  if ((sac[8] || 0) >= 27) { let l2 = sac[8]; if (l2 > 45) l2 = (l2 / 45) ** .25 * 45; const e2 = 1 + .01 * (l2 - 26); a = 1 - .95 / e2; b = 1 - .96 / e2; }
  const gsb = m.gsb > 0 ? m.gsb : U.zs(21) * U.P[8] * sme[8];
  let lsbL = L(gsb) * pe[4];
  if (lsbL > 5) lsbL = 5 + (lsbL - 5) * a;
  if (lsbL > 6) lsbL = 6 + (lsbL - 6) * b;
  const LS = (p.gameSpeed || 1) * 10 ** lsbL;
  const r22 = 1 + .05 * rl.x(22) * (has(23) ? 1 + .1 * nv(23) : 1), r21L = r22 * L(1 + rl.x(21));
  const r27 = rl.lv(27) >= 1 ? 1.01 + .001 * rl.M(27) * (rl.lv(27) - 1) : 1;
  const eh = elemHooks(p);   // Elements: Fire node 5 (relic 31 ^), Earth node 4 (relic 32 ×), Wind node 5 (relic 33 ^)
  let r30 = (.99 ** rl.x(30)) ** eh.r30Pow; if (r30 < .125) r30 = .125 * (r30 / .125) ** .05;
  const r13L = rl.lv(13) * L(2 * rl.M(13));
  const baseL = L((3 + nv(0)) * (has(72) ? 10 : 1)), mergeRateL = L(2 * (1 + .5 * nv(15)));
  const vpConstL = L(.01) + r21L + pe[0] + (ms[1][2] ? L(5) : 0) + ue[10] + sme[0];
  const costPar = lv => {
    let i = LOG2;
    if (lv < 20) i *= 1 + (lv - 1) / 19 * 1.5; else if (lv < 50) i *= (1 + (lv - 20) / 30) * 2.5; else i *= 5 * (1 + (lv - 50) / 10);
    if (lv >= 100) i *= 1 + (lv - 100) / 20;
    if (lv >= 200) i *= 1 + (lv - 200) / 12;
    if (lv >= 250) i *= 1 + (lv - 250) ** 2 * 2.5;
    if (lv >= 300) i *= 1 + (lv - 300) / 9;
    let d = (5 + ue[3]) * pe[1];
    // node 19 "pentates" the increase: log10 inc = 10^(log10(log10 inc)^0.85); left alone while log10 inc < 1 (inferred)
    if (has(18)) { const x = L(i); if (x > 0) i = 10 ** (x ** (.85 / (has(24) ? 1.03 : 1))); }
    if (has(19)) d *= 1.5 * (has(25) ? 1.1 : 1);
    return { incL: i * sme[1], decL: Math.min(d * sme[2], 50) };
  };
  const goalL = lv => {
    let c = 107 + lv;
    if (lv >= 50) c *= 1 + (lv - 50) / 50;
    if (lv >= 100) c *= 1 + (lv - 100) / 10;
    if (lv >= 200) c *= 1 + (lv - 200) / 40;
    if (lv >= 300) c *= 1 + (lv - 300) / 1.6;
    if (has(26)) c *= .93 * (has(35) ? 1 - .01 * nv(35) : 1);
    if (own(30)) c *= r30;
    if (has(30)) c -= r13L;
    return c;
  };
  const trialsDone = Object.values(U.trials).flat().filter(x => x.completed).length;
  let ppBL = U.trials.IT[1].completed ? Math.max(0, L(4) + (trialsDone - 20) * L(8)) : 0;
  if (has(44)) ppBL = Math.max(ppBL, Math.sqrt(10 ** ppBL) * LOG2);
  const lRound = x => x < 15 ? L(Math.round(10 ** x)) : x;
  const ppL = best => {
    if (best < 30) return NEG;
    let q = lFloor((best - 20) * L(1.1) + Math.floor((best - 20) / 5) * L(1.5));
    if (best >= 50) { let x = best - 50; if (x > 10) x = 10 * (x / 10) ** .4; q = lFloor(q * (1 + x / 10)); }
    q = lFloor(q + ppBL);
    if (ach(267)) q += LOG2;
    if (has(9)) q = lRound(q * (1 + .1 * nv(9)));
    if (own(31)) q = lRound(q * (1 + .01 * rl.x(31)) * eh.r31);
    return q + ue[11] + sme[6];
  };
  const rfpL = best => {
    if (best < 70) return NEG;
    const y = best - 70;
    let q = lRound((1 + y / 30) * L(1 + y / 9) + Math.floor(y / 10) * LOG2);
    q = lFloor(q + L(1 + 4 * (y / 30) ** .5));
    if (best >= 100) { let x = best - 100; if (x > 10) x = 10 * (x / 10) ** .3; q = lFloor(q * (1 + x / 100)); }
    if (own(32)) q += L(1 + .1 * rl.x(32)) * eh.r32Pow;
    q += L(sme[7]) + nv(49) * LOG2;
    if ((sac[7] || 0) >= 27) { let l2 = sac[7]; if (l2 > 45) l2 = (l2 / 45) ** .25 * 45; q *= 1 + .02 * (l2 - 26); }
    return q;
  };
  const chance = has(17) ? .01 * ue[8] : 0, mGain = chance >= 1 ? Math.floor(ue[14] * chance) : ue[14];
  return {
    m, N, has, nv, ms, pe, ue, sme, LS, gsb, baseL, mergeRateL, vpConstL, costPar, goalL, ppL, rfpL, ppBL,
    incL: (lv, mergeLevel) => (lv - 1) * baseL + vpConstL + mergeLevel * mergeRateL,
    gridSize: Math.floor(ue[1]) * Math.floor(ue[2]), maxLevel: Math.max(1, Math.floor(ue[0])), spawnPlus: ue[12], mergePlus: ue[13],
    expPerMerge: to => has(4) ? (own(27) ? r27 ** to : 1) : 0, magPerMerge: Math.min(1, chance) * mGain * (1 + ue[9]), magnetChance: chance,
    passiveExp: has(4) && U.group('IT'), autoMergeT: has(5) ? 600 : 0, autoSpawnOK: ms[0][0],
    freeSpawn: has(21), freeUpg: has(11), freeMag: has(33), freePol: has(22),
    upgOpen: t => t < 8 || has(17), goldL: ue[6] + pe[2] + sme[4], expMult: ue[7], gs: sme[8], relic21L: r21L
  };
}
// VP per local second of a grid (log10)
function mineralIncomeL(k, grid, mergeLevel) { let s = NEG; for (const lv of grid) s = lAdd(s, k.incL(lv, mergeLevel)); return s; }
// Minerals over time with expected values for the random rolls (spawn +1, merge +2, magnets). Gold: opts.goldL now plus
// opts.goldRateL per real hour (log10; scaled with this state's gold multipliers). Spawning: at most one per frame (60/s), as soon as
// gold covers the cost (10× with autospawn); spawn level `opts.level` ('auto' = highest whose floor cost the gold covers, else a number).
// Merging: 'manual' merges every pair at once, 'auto' only on the auto-merge timer, 'none' never. opts.autoBuy buys grid, MaxLevel
// and FallSpeed upgrades with VP whenever affordable. No deleting.
function simulateMinerals(profile, opts = {}) {
  const m0 = opts.m || profile.minerals;
  let K = mineralState(profile, m0);
  const k0 = opts.m ? mineralState(profile, profile.minerals) : K;
  const marks = (opts.marks || [opts.len || 3600]).slice().sort((a, b) => a - b), end = marks[marks.length - 1];
  const dt = Math.max(1, end / (opts.steps || 20000)), mode = opts.merge || 'manual';
  const upg = [...m0.upg], cnt = new Map();
  let n = 0, vpL = m0.vpL, gainedL = NEG, costL = m0.costL, goldL = opts.goldL ?? (profile.attacks ? profile.attacks.gold : NEG);
  const goldRateL = (opts.goldRateL ?? NEG) + (K.goldL - k0.goldL) * elemHooks(profile).goldPow;
  let magnets = m0.magnets, mLv = m0.mergeLevel, mExp = m0.mergeExp, best = m0.best, accP = 0, accM = 0, since = m0.mergeProgress || 0;
  let spawns = 0, merges = 0, incomeL = NEG, dirty = true, par = new Map();
  const auto = opts.autoSpawn ?? (K.autoSpawnOK && m0.autoSpawn), margin = auto && !K.freeSpawn ? 1 : 0;
  const put = (lv, merging) => {
    for (;;) {
      cnt.set(lv, (cnt.get(lv) || 0) + 1); n++;
      if (lv > best) best = lv;
      if (!merging || cnt.get(lv) < 2) break;
      cnt.set(lv, cnt.get(lv) - 2); n -= 2; merges++;
      accM += K.mergePlus; let to = lv + 1; if (accM >= 1) { accM--; to++; }
      mExp += K.expPerMerge(to); magnets += K.magPerMerge; lv = to;
    }
    dirty = true;
  };
  const mergeAll = () => { const all = [...cnt].sort((a, b) => a[0] - b[0]); cnt.clear(); n = 0; for (const [lv, c] of all) for (let j = 0; j < c; j++) put(lv, true); };
  for (const lv of m0.grid) put(lv, false);
  if (mode === 'manual') mergeAll();
  const levelOf = () => {
    if (opts.level !== 'auto') return Math.min(K.maxLevel, Math.max(1, Math.floor(Number(opts.level) > 0 ? Number(opts.level) : m0.curLevel || 1)));
    let lo = 1, hi = K.maxLevel;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (K.goalL(mid) + margin <= goldL) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const buyLoop = () => {
    for (let again = true; again;) {
      again = false;
      for (const t of [1, 2, 0, 3]) {
        if (upg[t] >= MIN_UPG_MAX[t]) continue;
        const c = minUpgCostL(t, upg[t], K.ms[3][0]);
        if (c > vpL) continue;
        if (!K.freeUpg) vpL = lSub(vpL, c);
        upg[t]++; again = true;
      }
      if (again) { K = mineralState(profile, { ...m0, upg: [...upg] }); par = new Map(); dirty = true; }
    }
  };
  const out = [];
  let t = 0, mi = 0;
  while (mi < marks.length) {
    const h = Math.min(dt, marks[mi] - t);
    if (h > 1e-9) {
      t += h;
      const LS = K.LS;
      if (goldRateL > NEG) goldL = lAdd(goldL, goldRateL + L(h / 3600));
      if (dirty) { incomeL = NEG; for (const [lv, c] of cnt) if (c > 0) incomeL = lAdd(incomeL, K.incL(lv, mLv) + L(c)); dirty = false; }
      if (incomeL > NEG) { const g = incomeL + L(LS * h); vpL = lAdd(vpL, g); gainedL = lAdd(gainedL, g); }
      const lv = levelOf(), minL = K.goalL(lv);
      if (!par.has(lv)) par.set(lv, K.costPar(lv));
      const cp = par.get(lv);
      if (costL > minL) costL = Math.max(minL, costL - cp.decL * Math.min(1e100, LS) * h / 3600);
      costL = Math.max(costL, minL);
      for (let c = 0, cap = Math.max(1, Math.round(h * 60)); c < cap && n < K.gridSize && goldL >= costL + margin; c++) {
        if (!K.freeSpawn) goldL = lSub(goldL, costL);
        accP += K.spawnPlus; let s = lv; if (accP >= 1) { accP--; s++; }
        put(s, mode === 'manual'); costL += cp.incL; spawns++;
      }
      if (mode === 'auto' && K.autoMergeT) { since += LS * h; if (since >= K.autoMergeT) { mergeAll(); since = 0; } }
      if (K.passiveExp) mExp += h * LS;
      while (mExp >= mergeNextExp(mLv)) { mExp -= mergeNextExp(mLv); mLv++; dirty = true; }
      if (opts.autoBuy) buyLoop();
    }
    while (mi < marks.length && t >= marks[mi] - 1e-9) {
      let top = 0; for (const [lv, c] of cnt) if (c > 0 && lv > top) top = lv;
      out.push({ time: marks[mi], vpL, gainedL, rateL: gainedL === NEG ? NEG : gainedL - L(marks[mi] / 3600),
        incomeL: incomeL === NEG ? NEG : incomeL + L(K.LS * 3600), best, top, count: n, level: levelOf(), mergeLevel: mLv, magnets, goldL, costL, spawns, merges,
        ppL: K.ppL(best), rfpL: K.rfpL(best), upg: [...upg] });
      mi++;
    }
  }
  return { marks: out, LS: K.LS, gridSize: K.gridSize };
}
// Next purchase: every affordable VP/magnet upgrade and polish level is simulated for `len` seconds; the pick gains the most VP per hour.
function planMinerals(profile, opts = {}, onProgress) {
  const m = profile.minerals, k = mineralState(profile, m), len = opts.len || 3600;
  const run = mm => simulateMinerals(profile, { ...opts, m: mm, marks: [len] }).marks[0];
  const base = run(m), cand = [];
  for (let t = 0; t < 15; t++) {
    if (!k.upgOpen(t) || m.upg[t] >= MIN_UPG_MAX[t]) continue;
    const costL = minUpgCostL(t, m.upg[t], k.ms[3][0]), vp = t < 10;
    if (costL > (vp ? m.vpL : L(m.magnets))) continue;
    const mm = { ...m, upg: m.upg.map((v, j) => j === t ? v + 1 : v) };
    if (vp && !k.freeUpg) mm.vpL = lSub(m.vpL, costL);
    if (!vp && !k.freeMag) mm.magnets = Math.max(0, m.magnets - 10 ** costL);
    cand.push({ kind: 'upg', t, costL, cur: vp ? 'VP' : 'magnets', m: mm });
  }
  for (let t = 0; t < 5; t++) {
    const costL = polCostL(t, m.pol[t] || 0);
    if (costL > m.ppL) continue;
    cand.push({ kind: 'pol', t, costL, cur: 'PP', m: { ...m, pol: m.pol.map((v, j) => j === t ? v + 1 : v), ppL: k.freePol ? m.ppL : lSub(m.ppL, costL) } });
  }
  const res = cand.map((o, i) => {
    const r = run(o.m);
    if (onProgress) onProgress({ done: i + 1, total: cand.length });
    const gain = r.rateL === NEG ? (base.rateL === NEG ? 0 : -Infinity) : base.rateL === NEG ? 1e9 : r.rateL - base.rateL;
    return { kind: o.kind, t: o.t, costL: o.costL, cur: o.cur, rateL: r.rateL, best: r.best, gain };
  });
  res.sort((a, b) => b.gain - a.gain);
  return { len, base, options: res, best: res.find(o => o.gain > 1e-9) || null };
}
// When to Polish / Refine: a fresh run after the reset (autobuying grid, MaxLevel and FallSpeed upgrades) gives the best points per
// hour r*; the current run is worth continuing while it adds points faster than r*. New points are not spent in the fresh run, and a
// fresh Refine run does not Polish on the way.
function prestigePlan(profile, opts = {}, which = 'polish') {
  const m = profile.minerals, len = opts.len || 6 * 3600, n = 60, key = which === 'polish' ? 'ppL' : 'rfpL';
  const marks = Array.from({ length: n }, (_, i) => len * (i + 1) / n);
  const cur = simulateMinerals(profile, { ...opts, m, marks }).marks;
  const k = mineralState(profile, m), nowL = k[key](m.best);
  const fresh = { ...m, grid: [], vpL: NEG, best: 0, curLevel: 1, costL: L(1.01e108), upg: m.upg.map((v, t) => t < 8 ? 1 : v), mergeProgress: 0 };
  if (which === 'polish') fresh.ppL = lAdd(m.ppL, nowL);
  else Object.assign(fresh, { ppL: NEG, pol: m.pol.map(() => 0), mergeLevel: 0, mergeExp: 0, magnets: 0, upg: fresh.upg.map((v, t) => t < 8 ? v : 1), rfpL: lAdd(m.rfpL, nowL) });
  const fr = simulateMinerals(profile, { ...opts, m: fresh, marks, autoBuy: true, level: 'auto' }).marks;
  let rStar = null;
  for (const x of fr) if (x[key] > NEG) { const rateL = x[key] - L(x.time / 3600); if (!rStar || rateL > rStar.rateL) rStar = { time: x.time, best: x.best, ptsL: x[key], rateL }; }
  // stop the current run where (points gained) − r*·(time) is largest
  let wait = { time: 0, best: m.best, ptsL: nowL }, bestV = 0;
  const ref = Math.max(nowL, ...cur.map(x => x[key]), rStar ? rStar.ptsL : NEG);
  if (ref > NEG) {
    const v = x => 10 ** (x[key] - ref) - (rStar ? 10 ** (rStar.rateL - ref) * x.time / 3600 : 0);
    bestV = 10 ** (nowL - ref);
    for (const x of cur) if (x[key] > NEG && v(x) > bestV * (1 + 1e-9)) { bestV = v(x); wait = { time: x.time, best: x.best, ptsL: x[key] }; }
  }
  return { which, nowL, best: m.best, need: which === 'polish' ? 30 : 70, len, fresh: rStar, freshEnd: fr[fr.length - 1], wait, curEnd: cur[cur.length - 1],
    now: nowL > NEG && wait.time === 0 };
}
function mineralsReport(profile, opts = {}, onProgress) {
  const len = opts.len || 3600, marks = [60, 600, 1800, 3600, 6 * 3600, 24 * 3600].filter(x => x < len).concat([len]);
  return { sim: simulateMinerals(profile, { ...opts, marks }), plan: planMinerals(profile, { ...opts, len }, onProgress),
    polish: prestigePlan(profile, { ...opts, len: Math.max(len, 6 * 3600) }, 'polish'), refine: prestigePlan(profile, { ...opts, len: Math.max(len, 24 * 3600) }, 'refine') };
}

// ---------------------------------------------------------------- Elements (Unity layer, unlocked by refine node 55)
const ELEMENTS = ['Fire', 'Earth', 'Wind', 'Water'];   // the game's element order (generation, factors, save enum)
const ELEM_SAVE = [['fire', 'elemNodesFire'], ['earth', 'elemNodesEarth'], ['wind', 'elemNodesWind'], ['water', 'elemNodesWater']];
// prerequisites of each tree node (all must be bought) and log10 node costs; the last node of a tree unlocks factor 3
const ELEM_PREV = [
  [[], [0], [1], [1], [2, 3], [4], [4], [4], [5, 6], [6, 7], [8, 9]],
  [[], [0], [0], [0], [1], [2, 3], [5], [6], [6], [7, 8]],
  [[], [0], [1], [2], [2], [3], [2], [4], [5, 6], [7], [8], [9]],
  [[], [0], [0], [1], [2], [3], [3, 4], [4], [5, 6], [6, 7], [8, 9]]];
const ELEM_COSTL = [
  [-1, 0, L(3), 1, 6, 25, 500, 600, 700, 850, 1300],
  [-1, L(2), L(25), 6, 9, 30, 500, 600, 700, 1350],
  [-1, 1, L(250), L(2000), 6, 40, 500, 600, 700, 800, 1024, 1400],
  [-1, L(40), L(600), 6, 9, 70, 350, 500, 700, 900, 1080]];
// [how the effect applies, what it changes, what the calculator does with it: gen (element generation), gold (attacks),
//  vp / pp / rfp (minerals), est (only the luck/quality estimate), tarot (needs a later stage), none (consumer not modelled)]
const ELEM_INFO = [
  [['+', 'Fire factor 1 exponent', 'gen'], ['^', 'mineral VP reward for attack ascension power', 'none'], ['×', 'Fire generation (attack level above 3,600)', 'gen'],
    ['×', 'relic 26 (quality donut)', 'est'], ['^', 'relic 31 (mineral spawn cost)', 'vp'], ['', 'a refine node effect', 'none'], ['×', 'Fire factor 2', 'tarot'],
    ['×', 'Fire factor 1 (from Wand cards)', 'tarot'], ['×', 'first Wand card bonus', 'tarot'], ['×', 'relic 45 (special mineral exp)', 'none'], ['', 'unlocks Fire factor 3', 'gen']],
  [['+', 'Earth factor 1 exponent', 'gen'], ['×', 'a refine node effect', 'none'], ['^', 'attack gold per kill', 'gold'], ['×', 'relic 32 (Polish points)', 'pp'],
    ['', 'a refine node effect', 'none'], ['^', 'relic 37 (global element multiplier)', 'gen'], ['×', 'Earth factor 2', 'tarot'], ['×', 'Earth factor 1 (from Pentacle cards)', 'tarot'],
    ['×', 'first Pentacle card bonus', 'tarot'], ['', 'unlocks Earth factor 3', 'gen']],
  [['+', 'Wind factor 1 exponent', 'gen'], ['÷', 'special mineral cost', 'none'], ['×', 'relic 25 (luck donut)', 'gen'], ['×', 'Wind generation (Polish points above 1.08e308)', 'gen'],
    ['^', 'relic 33 (refine points)', 'rfp'], ['', 'attack ascension power × relic 1', 'gold'], ['×', 'Wind factor 2', 'tarot'], ['×', 'Wind factor 1 (from Sword cards)', 'tarot'],
    ['×', 'first Sword card bonus', 'tarot'], ['×', 'relic 41 (special mineral effects)', 'none'], ['×', 'a refine node effect', 'none'], ['', 'unlocks Wind factor 3', 'gen']],
  [['×', 'zodiac luck, once per Water zodiac on a planet', 'gen'], ['×', 'a refine node effect', 'none'], ['×', 'relic 24 (game speed donut)', 'none'], ['×', 'relic 34 (rune speed)', 'none'],
    ['+', 'first node of every element (Fire ×0.06, Earth ×0.5, Wind ×0.3, Water ×0.01 of this)', 'gen'], ['×', 'a refine node effect', 'none'], ['×', 'Water factor 2', 'tarot'], ['×', 'Water factor 1 (from Cup cards)', 'tarot'],
    ['×', 'first Cup card bonus', 'tarot'], ['×', 'global element multiplier', 'gen'], ['', 'unlocks Water factor 3', 'gen']]];
const ELEM_LAST = [10, 9, 11, 10];
const ELEM_HOOKS = { gold: [[1, 2], [2, 5]], vp: [[0, 4]], pp: [[1, 3]], rfp: [[2, 4]] };
function elementsFromSave(save) {
  const e = save.elements || {}, inf = save.infinity || {};
  return {
    amountL: ELEM_SAVE.map(([k]) => bigL((e[k] || {}).amount)),
    cur: enumIdx(e.curGeneratingElement, ELEMENTS),   // -1: none
    nodes: ELEM_SAVE.map(([, k], t) => ELEM_COSTL[t].map((_, i) => !!(((e[k] || {})[i]) || {}).bought)),
    infsL: bigL(inf.infs), prestigeExp: Number((save.prestigeExp || [])[0]) || 1
  };
}
const elemAvail = (E, t, i) => !E.nodes[t][i] && ELEM_PREV[t][i].every(j => E.nodes[t][j]);
const capv = (v, a, q) => v > a ? v * (v / a) ** q : v;
// Node effects for the amounts in E (every node has an effect, bought or not; consumers check `bought`). w9L: Water node 10 (log10).
const elemE = E => ({ ...E, amountL: E.amountL.map(v => v ?? NEG) });   // log10 amounts come back as null from localStorage
function elemNodes(p, E) {
  E = elemE(E || p.elements);
  const RN = i => ((p.minerals || {}).nodes || [])[i] || 0;
  const B = (t, i) => !!E.nodes[t][i];
  const xL = E.amountL.map(a => a + (RN(90) ? 100 : 0));   // refine node 91: as if you had ×1e100
  const lg = (t, d) => lAdd(xL[t] - L(d), 0), lg1 = t => lg(t, 1);
  const ach = n => (p.achList || []).includes(n), rl = relicEffects(p.attacks || { relics: [] }, ach);
  let w4 = lg(3, 1e6); if (w4 > 10) w4 *= (w4 / 10) ** .25;
  const first = (b, r58, wt) => b + (RN(58) ? r58 : 0) + (B(3, 4) ? wt * w4 : 0);
  const node6 = t => { let v = Math.max(400, xL[t]) / 400; for (const [a, q] of t === 0 ? [[2, .3], [3, .125], [5, .03]] : [[2, .32], [3, .16], [5, .025]]) v = capv(v, a, q); return v; };
  const k93 = RN(93) ? .5 : 1;
  const lvl = (p.attacks || {}).level || 0, ppL = (p.minerals || {}).ppL ?? NEG;
  let r38 = 1 + .1 * rl.x(38); if (r38 >= 2.5) r38 = 2.5 * (r38 / 2.5) ** .05;
  let w10 = lg1(2) / 50000 + 1; for (const [a, q] of [[1.1, .5], [1.25, .2], [1.5, .04], [2, .01]]) w10 = sc(w10, a, q);
  let w9L = lAdd(0, .025 * xL[3]); if (w9L > 1e4) w9L = 1e4 + (w9L - 1e4) * .01;
  let v6w = Math.max(300, lg1(3)) / 300; for (const [a, q] of [[2, .25], [3, .1], [5, .025]]) v6w = sc(v6w, a, q);
  const e4 = t => { let l = lg(t, 1e6); if (l > 10) l *= (l / 10) ** .25; return l; };
  const eff = [
    [first(.25, .25, .06), sc(sc(sc(lg1(0) / 50 + 1, 10, .5 ** k93), 25, .25 ** k93), 100, .1 ** k93), lvl > 3600 ? 1 + (lvl - 3600) ** 2 / 100 : 1,
      sc(sc(lg(0, 20) / 30 + 1, 3, .2), 4, .1), sc(lg(0, 1e6) / 100 + 1, 2, .16), lg1(0) / 100, node6(0), 1, lg1(0) / 1000 + 1, 1 + lg1(0) ** .1, 1],
    [first(2, 1.5, .5), lg(1, 5) / 40 + 1, sc(lg(1, 20) / 100 + 1, 1.5, .1), sc(sc(lg(1, 1e6) / 100 + 1, 2, .16), 4, .1), e4(1) / 10,
      sc(lg1(1) / 100 + 1, 500, .25), node6(1), 1, lg1(1) / 1000 + 1, 1],
    [first(3, 1.2, .3) * (rl.owned(38) ? r38 : 1), lg(2, 10) / 10 + 1, sc(sc(lg(2, 100) * .125 + 1, 3, .2), 4, .1),
      ppL > L(1.08) + 308 ? 1 + (lAdd(ppL, 0) - 308) ** 2 / 100 : 1, sc(lg(2, 1e6) / 100 + 1, 2, .16), 1, node6(2), 1, lg1(2) / 1000 + 1, 1 + lg1(2) ** .125, w10, 1],
    [first(1.1, .01, .01), lg(3, 50) / 2.5 + 1, sc(sc(lg(3, 300) / 50 + 1, 3, .2), 4, .1), sc(sc(lg(3, 1e6) / 100 + 1, 2, .16), 4, .1), w4, 2, v6w, 1,
      lg1(3) / 1000 + 1, w9L < 300 ? 10 ** w9L : Infinity, 1]];
  return { B, eff, w9L, xL, RN, rl, ach, on: (t, i) => B(t, i) ? eff[t][i] : 1 };
}
// what earlier stages read from the element trees; all 1 without Elements
function elemHooks(p) {
  const E = p.elements;
  if (!E || !E.nodes.some(tr => tr.some(Boolean))) return { goldPow: 1, ascR0: false, r30Pow: 1, r31: 1, r32Pow: 1 };
  const n = elemNodes(p, E);
  return { goldPow: n.on(1, 2), ascR0: n.B(2, 5), r30Pow: n.on(0, 4), r31: n.on(1, 3), r32Pow: n.on(2, 4) };
}
// Core values the factors read. Score, Infinities, Eternities, IP, EP and Supernova come from the save; the common exponent,
// generator exponent and ascension power are run values, estimated for an Infinity with every Infinity upgrade bought.
function elemCore(p) {
  const E = p.elements || {}, c = derive(p), r = newRun(c, p);
  for (let i = 1; i <= 45; i++) r.upg.add(i);
  r.infsL = E.infsL ?? NEG; r.pe = [Math.max(1, E.prestigeExp || 1), Math.max(1, E.prestigeExp || 1)];
  multipliers(r, c); exponent(r, c); genExponent(r, c);
  const cur = (p.currency || []).map(v => v ?? NEG);
  return { scoreL: cur[2] ?? NEG, infsL: E.infsL ?? NEG, eters: p.eternities || 0, IPL: cur[1] ?? NEG, EPL: cur[0] ?? NEG, sn: p.supernova || 0,
    ascL: r.ascL, expon: r.expon, genExp: r.genExp, ach29: c.ach(29) && c.ach(140) ? 1 + .3 * c.U.zs(20) : 1 };
}
const ll = xL => xL === NEG ? NEG : L(lAdd(xL, 0));   // log10(log10(x + 1)) from log10 x
// One frame of the element formulas: factors, global multiplier, local speed and generation per second (log10) of every element.
function elementState(p, E, core) {
  E = elemE(E || p.elements); core = core || elemCore(p);
  const n = elemNodes(p, E), { B, eff, RN, rl, ach } = n, U = unityLayer(p), mm = p.minerals || null;
  const k = mm ? mineralState(p, mm) : null, sac = (mm && mm.sacri) || [];
  const sacE2 = (t, f) => { let l = sac[t] || 0; if (l < 27) return 1; if (l > 45) l = (l / 45) ** .25 * 45; return f(l); };
  // zodiac luck and base quality as the Unity code builds them (log10); later-stage terms are left out
  const donut = (i, b, r) => L(1 + (((p.unity || {}).donuts || [])[i] || 0) * b) * r;   // (1 + level·b)^(relic 24/25/26)
  const r24 = rl.owned(24) ? (1 + .02 * rl.x(24)) * n.on(2, 2) : 1, r25 = rl.owned(25) ? (1 + .03 * rl.x(25)) * n.on(0, 3) : 1;
  const waterZ = ((p.unity || {}).equipped || []).filter(z => z.sign >= 0 && z.sign % 4 === 3).length;
  let luckL = L(1 + U.add(22)) + L(U.P[1]) + donut(1, .02, r24) + (rl.owned(3) ? L(rl.R[3]) : 0) + (U.trials.MT[0].completed ? L(1.337) : 0) + (ach(235) ? L(1.01) : 0) +
    (k ? L(k.ue[4]) + (k.ms[1][1] ? LOG2 : 0) + L(k.sme[3]) : 0) + (B(3, 0) ? waterZ * L(eff[3][0]) : 0);
  const pink = sacE2(3, l => 1 + .03 * (l - 26)); if (pink >= 1) luckL *= pink;
  let qL = U.zsL(23) + L(U.P[0]) + donut(2, .03, r25) + (rl.owned(1) ? L(rl.R[1]) : 0) + (U.trials.ET[0].completed ? L(1.4) : 0) + (ach(172) ? L(1.1) : 0) +
    (ach(202) ? L(1.6) : 0) + (ach(206) ? L(1.06969) : 0) + (k ? L(k.ue[5]) + L(k.sme[3]) : 0);
  if (qL > 1000) qL = 999 + (qL - 999) * (1000 / qL) ** .75;
  if (qL > 1e4) qL = 9999 + (qL - 9999) * (1e4 / qL) ** .85;
  // factors (log10 for 1 and 2, plain for 3)
  const r47 = rl.owned(47) ? 1 + rl.x(47) : 1;
  let lu = luckL; if (lu > 20) lu = (lu - 20) * .3 + 20;
  const pw = t => [2, 3, 5, 0][t] + (B(t, 0) ? eff[t][0] : 0);
  const f1 = [pw(0) * (ll(core.scoreL) - 12), pw(1) * (ll(core.infsL) - 2) + 7, pw(2) * (ll(core.eters > 0 ? L(core.eters) : NEG) - 2) + L(5e6) + (RN(61) ? 1 : 0),
    2 * r47 * (lAdd(lu, 0) - 15)];
  const P = t => [10, 3, 10, 20][t] * n.on(t, 6);   // refine node 75 adds to the base: amount unknown, left out
  const f2 = [lAdd(P(0) * (L(core.expon + 1) - 6), 0), lAdd(P(1) * (L(core.genExp + 1) - 10), 0), P(2) * L(Math.max(301, core.sn) - 300),
    P(3) * L(Math.max(101, qL) - 100)];
  const f3 = [1 + Math.max(0, core.ascL) / 1e4, 1 + Math.log2(lAdd(core.IPL, 0) + 1) / 1000, 1 + L(lAdd(core.EPL, 0) + 1) / 100, core.ach29 ** .3]
    .map(v => { for (const [a, q] of [[1.1, .4], [1.25, .3], [1.5, .2], [2, .1]]) v = sc(v, a, q); return sc(v, 20, .01); });
  const soft = x => { for (const [T, q] of [[L(1.8) + 308, .05], [2048, .025], [1e5, .005], [5e5, .0025]]) if (x >= T) x = T + (x - T) * q;
    if (x >= 1e6) x = 1e6 * (x / 1e6) ** .4; if (x >= 1e7) x = 1e7 * (x / 1e7) ** .025; return x; };
  // global multiplier
  const r36 = rl.owned(36) ? L(1 + .1 * rl.x(36)) * n.on(1, 5) * (RN(75) ? 1.5 : 1) : 0;
  let gL = -10 + (RN(56) ? 1 : 0) + r36 + (RN(59) ? Math.min(30, RN(59)) * LOG2 : 0) + (B(3, 9) ? n.w9L : 0);
  const blue = sacE2(1, l => 1 + .05 * (l - 26) ** 1.2); if (blue >= 1 && gL >= 0) gL *= blue;
  if (gL >= 1e6) gL = 1e6 * (gL / 1e6) ** .4;
  // local speed: time-flux speed × mineral local speed bonus ^ 0.05 (× orange sacrifice)
  const orange = sacE2(5, l => 1.1 + (l - 27) / 25), lsPow = .05 * (orange >= 1 ? orange : 1);
  const lsL = L(p.gameSpeed || 1) + (k ? L(k.LS / (p.gameSpeed || 1)) * lsPow : 0);
  const r35 = rl.owned(35) ? L(1 + .2 * rl.x(35)) * (RN(86) ? 3 : 1) : 0;
  const els = ELEMENTS.map((_, t) => {
    const a = soft(f1[t]) + (B(t, 7) ? L(eff[t][7]) : 0), b = soft(f2[t]), f3On = B(t, ELEM_LAST[t]);
    let g = a;   // factor 2 needs the King card of the element's suit (Tarot), so it is off here
    if (f3On) g *= f3[t];
    g += gL;
    if (t === 0 && B(0, 2)) g += L(eff[0][2]);
    if (t === 2 && B(2, 3)) g += L(eff[2][3]);
    if (RN(86) || t === 1) g += r35;
    return { f1L: a, f2L: b, f2On: false, f3: f3[t], f3On, genL: g, rateL: g + lsL };
  });
  return { unlocked: RN(54) > 0, els, globalL: gL, lsL, luckL, qualityL: qL, nodes: n, core, waterZ };
}
const elemSpend = (E, t, i) => ({ ...E, amountL: E.amountL.map((a, j) => j === t ? lSub(a, ELEM_COSTL[t][i]) : a), nodes: E.nodes.map((tr, j) => j === t ? tr.map((b, q) => b || q === i) : tr) });
// Seconds until element t (generated alone, from E's amounts) reaches each log10 target; growth effects of its own amount are followed
// in steps of at most ×10. Infinity past `maxT`.
function elemTimes(p, E, t, targets, core, maxT = 3.15e8) {
  const out = targets.map(() => Infinity), order = targets.map((x, i) => i).sort((a, b) => targets[a] - targets[b]);
  let a = E.amountL[t], time = 0, oi = 0;
  for (let step = 0; step < 5000 && time <= maxT; step++) {
    while (oi < order.length && targets[order[oi]] <= a) out[order[oi++]] = time;
    if (oi >= order.length) break;
    const r = elemRate(p, E, t, a, core);
    if (!(r > -300)) break;
    const need = lSub(targets[order[oi]], a) - r, lim = a === NEG ? 0 : a + 1 - r;   // log10 seconds: to the target / to grow ×11
    const dt = 10 ** Math.min(need, lim);
    time += dt; a = need <= lim ? targets[order[oi]] : lAdd(a, r + L(dt));
  }
  return out.map(x => x > maxT ? Infinity : x);
}
const elemRate = (p, E, t, a, core) => elementState(p, { ...E, amountL: E.amountL.map((v, j) => j === t ? a : v) }, core).els[t].rateL;
// Advisor: every node you can buy next (prerequisites bought) is scored by its simulated benefit, as log10 of the factor it gives
// (element generation averaged over the four elements, attack gold per hour, VP per hour, PP per Polish, refine points per Refine),
// measured at your current amounts with its cost paid. Buy next: the affordable node with the largest benefit (else the cheapest
// affordable one, which opens the next nodes). Generate now: the element whose next node gives the most benefit per hour of
// generating; nodes of a tree you can already afford are bought first (cheapest first) before its next node is looked at.
function planElements(profile, opts = {}, onProgress) {
  const p = profile, E = elemE(p.elements), core = elemCore(p), len = opts.len || 600;
  const ext = (q, kinds) => {
    const o = {};
    if (kinds.gold && p.attacks && (p.attacks.circles || []).length === 5) o.gold = simulateAttacks(q, { marks: [len] }).marks[0].rateL;
    if (kinds.vp && p.minerals) o.vp = simulateMinerals(q, { marks: [3600], level: 'auto' }).marks[0].rateL;
    if ((kinds.pp || kinds.rfp) && p.minerals) { const k = mineralState(q, q.minerals); o.pp = k.ppL(q.minerals.best); o.rfp = k.rfpL(q.minerals.best); }
    return o;
  };
  // available nodes of E (tree `only`, or all trees) with time to afford and simulated benefit
  let done = 0;
  const score = (Eb, only) => {
    const st = elementState(p, Eb, core), qb = { ...p, elements: Eb }, base = {}, out = [];
    ELEMENTS.forEach((_, t) => { if (only === undefined || only === t) ELEM_COSTL[t].forEach((c, i) => { if (elemAvail(Eb, t, i)) out.push({ t, i, costL: c, afford: Eb.amountL[t] >= c }); }); });
    ELEMENTS.forEach((_, t) => { const os = out.filter(o => o.t === t); if (os.length) elemTimes(p, Eb, t, os.map(o => o.costL), core).forEach((x, j) => { os[j].time = x; }); });
    for (const o of out) {
      const E2 = elemSpend(Eb, o.t, o.i), q = { ...p, elements: E2 }, s2 = elementState(q, E2, core), kinds = {};
      for (const [kd, list] of Object.entries(ELEM_HOOKS)) if (list.some(([t, i]) => t === o.t && (i === o.i || Eb.nodes[t][i]))) kinds[kd] = true;
      for (const kd of Object.keys(kinds)) if (!(kd in base)) Object.assign(base, ext(qb, { [kd]: true }));
      const r = ext(q, kinds), parts = { gen: s2.els.reduce((a, x, t) => { const d = delta(x.genL, st.els[t].genL); return a + (Number.isFinite(d) ? d : 0); }, 0) / 4 };
      for (const kd of ['gold', 'vp', 'pp', 'rfp']) if (kinds[kd] && kd in r) parts[kd] = delta(r[kd], base[kd]);
      for (const kd of Object.keys(parts)) if (!Number.isFinite(parts[kd])) parts[kd] = 0;
      o.parts = parts; o.gain = Object.values(parts).reduce((a, b) => a + b, 0);
      if (onProgress) onProgress({ done: ++done });
    }
    return out;
  };
  const cand = score(E);
  const aff = cand.filter(o => o.afford);
  const buy = aff.filter(o => o.gain > 1e-9).sort((a, b) => b.gain - a.gain)[0] || aff.sort((a, b) => (a.costL - E.amountL[a.t]) - (b.costL - E.amountL[b.t]))[0] || null;
  const rate = o => (Math.max(0, o.gain) + 1e-3) / (o.time / 3600 + 1 / 60);
  const goals = ELEMENTS.map((_, t) => {
    let Et = E, first = [], os = cand.filter(o => o.t === t);
    for (let k = 0; k < 20 && os.some(o => o.afford); k++) {
      const o = os.filter(x => x.afford).sort((a, b) => a.costL - b.costL)[0];
      first.push(o.i); Et = elemSpend(Et, t, o.i); os = score(Et, t);
    }
    const g = os.filter(o => !o.afford && o.time < Infinity).sort((a, b) => rate(b) - rate(a))[0];
    return g ? { ...g, first } : null;
  });
  const g = goals.filter(Boolean).sort((a, b) => rate(b) - rate(a))[0] || null;
  return { options: cand, buy, generate: g ? g.t : -1, goal: g, goals, len };
}
// amounts (log10) of element t at each mark (seconds) while it is the one generating
function simulateElements(profile, t, marks = [60, 600, 3600, 6 * 3600, 24 * 3600]) {
  const E = elemE(profile.elements), core = elemCore(profile), out = [];
  let a = E.amountL[t], time = 0;
  for (const m of marks) {
    for (let step = 0; step < 5000 && time < m - 1e-9; step++) {
      const r = elemRate(profile, E, t, a, core);
      if (!(r > -300)) break;
      const dt = Math.min(m - time, a === NEG ? 1 : 10 ** (a + 1 - r));
      a = lAdd(a, r + L(dt)); time += dt;
    }
    out.push({ time: m, amountL: a });
  }
  return out;
}
function elementsReport(profile, opts = {}, onProgress) {
  const plan = planElements(profile, opts, onProgress);
  const t = plan.generate >= 0 ? plan.generate : Math.max(0, profile.elements.cur);
  return { plan, sim: { t, marks: simulateElements(profile, t) } };
}

// Objective for RP search: reaching the goal faster is better; otherwise a higher final score is better.
// EP farming runs are ranked by best EP per second (log10); runs that never reach an Eternity rank by IP reached.
const objective = res => res.peak === 'ip' ? res.stats.IPL : res.farm ? (res.farm.best ? res.farm.best.rateL : res.stats.IPL - 1e6) : res.reached ? 1e15 - res.time : res.scoreL;

const api = { elementsFromSave, elemNodes, elemHooks, elemCore, elementState, elemTimes, planElements, simulateElements, elementsReport, elemAvail, ELEMENTS, ELEM_PREV, ELEM_COSTL, ELEM_INFO, ELEM_LAST, mineralsFromSave, mineralState, mineralCore, mineralIncomeL, simulateMinerals, planMinerals, prestigePlan, mineralsReport, minUpgCostL, minUpgEffect, polCostL, polishEffect, specialEffects, mergeNextExp, MIN_UPG, MIN_UPG_INFO, MIN_UPG_MAX, MIN_LOGT, POLISH, POLISH_INFO, SPECIALS, simulateAttacks, planAttacks, attackHPL, attackGoldL, relicCostL, relicEffects, attacksFromSave, RELIC_DATA, RELIC_NAMES, RELIC_USE, planPlanets, unityLayer, unityFromSave, statValueL, unityBonusesL, ZODIAC_STATS, PLANET_STATS, PLANETS, SIGNS, RARITIES, PLANET_BONUS, signSeason, signStats, ETR_MIL, ANIMAL_MIL, EC_MIL, planTree, TREE_NODES, TREE_INFO, treeOpen, measureDil, farmNow, planDU, duAffordable, decideNext, duCostL, dtpCostL, dilationState, dpIncomeL, planDilation, DU_INFO, planAP, AUTO_SPACE, tuneAutomation, lpRateL, labCostL, rpCostL, bestLabPurchase, timeToNextRP, labProject, ANIMALS, animalUnlocked, apCostL, apAffordable, apStatus, adviseAnimals, simulate, simulateSupernovas, planSupernovas, nextSteps, farmEP, epGainL, supernovaReqL, derive, objective, optimizeRP, activeRP, profileFromSave, settingsFromSave, bigL, animalId, DEFAULT_SETTINGS, EC_GOAL, EC_PENALTY, EC_REWARD, lAdd, lSub };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.RISim = api;
// Web Worker protocol: {id, profile, settings} -> {id, result} (and {id, progress})
if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
  root.onmessage = e => {
    const { id, kind, profile, settings, budget } = e.data;
    if (kind === 'dilation') {
      root.postMessage({ id, result: planDilation(profile, settings, e.data.cap || 60, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'elements') {
      root.postMessage({ id, result: elementsReport(profile, e.data.opts || {}, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'minerals') {
      root.postMessage({ id, result: mineralsReport(profile, e.data.opts || {}, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'attacks') {
      root.postMessage({ id, result: { sim: simulateAttacks(profile), plan: planAttacks(profile, e.data.len || 600, p => root.postMessage({ id, progress: p })) } });
    } else if (kind === 'planets') {
      root.postMessage({ id, result: planPlanets(profile, settings, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'tree') {
      root.postMessage({ id, result: planTree(profile, settings, e.data.cap || 600, null, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'du') {
      root.postMessage({ id, result: planDU(profile, settings, e.data.cap || 600, null, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'ap') {
      root.postMessage({ id, result: planAP(profile, settings, e.data.cap || 60, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'tune') {
      root.postMessage({ id, result: tuneAutomation(profile, settings, e.data.goal, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'animals') {
      root.postMessage({ id, result: adviseAnimals(profile, settings, e.data.goal, e.data.apBudget, p => root.postMessage({ id, progress: p }), e.data.respecBudget || 0) });
    } else if (kind === 'farm') {
      root.postMessage({ id, result: farmEP(profile, settings, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'next') {
      root.postMessage({ id, result: nextSteps(profile, settings, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'supernovas') {
      root.postMessage({ id, result: planSupernovas(profile, settings, budget || 5, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'optimize') {
      const result = optimizeRP(profile, settings, budget, p => root.postMessage({ id, progress: p }));
      root.postMessage({ id, result });
    } else root.postMessage({ id, result: simulate(profile, settings) });
  };
}
})(typeof self !== 'undefined' ? self : globalThis);
