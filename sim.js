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
  // single IC rewards before all nine are done (Infinity stage): p.icList holds the completion flags from the save
  const ic = n => icDone || !!(p.startInf && p.icList && p.icList[n - 1]), icCount = icDone ? 9 : p.startInf ? (p.icList || []).filter(Boolean).length : 0;
  return {
    A, has, sigma, compChallenges, etrMil, aniMil, ecMil, etrMilAmo: count(etrMil), aniMilAmo: count(aniMil), SN, bonusL, free, rpE,
    reward, ec, d, inEC, ach, achBonusL, icDone, ic, icCount, ctt, ic9Best: p.ic9Best,
    penalty: ec >= 0 ? EC_PENALTY[ec][d - 1] : 1,
    dil, inDil: !!p.dilated, U,
    goalL: p.target === 'supernova' ? supernovaReqL(sn, dil.snReqExp) : ec >= 0 ? EC_GOAL[ec][d - 1] : Infinity,
    spendable: !etrMil[3], noPrestigeReset: ecMil[1], noPromoteReset: aniMil[3], passiveIP: aniMil[4],
    sn, eterBroken: etrMil[9], slowdownUnlocked: aniMil[0] && aniMil[1],
    // Unity: slowdown power (1 + zodiac + sacrifice), generator multiplier base 2·Z9·max(1,S9)
    relic5: p.attacks ? relicEffects(p.attacks, ach).R[5] : 1,
    mc: mineralCore(p), tm: tarotMods(p),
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
    promos: newPromotions(c.ic(4)), activePromo: 0, lastPrestige: 0, lastPromote: 0, slowdown: 0,
    IPL: NEG, infsL: NEG, upg: new Set(), gens: GEN_BASE.map((_, i) => ({ amount: i === 0 ? 1 : 0, fL: i === 0 ? 0 : NEG })),
    genPowerL: 0, genMultL: 0, genExp: .666, stars: 0, starUpg: [0, 0], sdUpg: [0, 0, 0, 0], stardustL: NEG, starExp: .4, sdEffL: 0,
    passiveInf: 0, fastestInf: c.ecMil[3] ? Math.max(p.fastestInf, .01) : 1e9, IPGainL: NEG, infGainL: 0, lastInfinityReal: -1,
    infinities: 0, prestiges: 0, promotions: 0, broken: c.icDone || !!p.infBroken, ...(p.startInf ? seedInf(p.startInf) : {})
  };
}
// Infinity-stage start: IP, Infinities and everything bought with IP, as kept by an Infinity (IP planner only)
function seedInf(q) {
  return { IPL: q.IPL, infsL: q.infsL, upg: new Set(q.upg), gens: q.gens.map(a => ({ amount: a, fL: a > 0 ? L(a) : NEG })), stars: q.stars, starUpg: [...q.starUpg], sdUpg: [...q.sdUpg] };
}
function clearPrestige(r) { r.circles = newCircles(); r.scoreL = NEG; }
function clearPromote(r) { r.spL = NEG; r.pe = [1, 1]; r.pmL = [0, 0]; r.lastPrestige = 0; clearPrestige(r); }
function clearInfinity(r, c) {
  r.siL = NEG; r.timeInf = 0; r.lastPrestige = 0; r.lastPromote = 0; r.promos = newPromotions(c.ic(4)); r.activePromo = 0;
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
    if (c.ic(1)) e = e ** 1.1;
  } else if (type === 2) {
    e = (10 + lv ** .8 / 2) * p4;
    if (has(37)) e *= 1 + r.genMultL / 40;
    if (A(34)) e = (e - 1) * 1.5 + 1;
  } else {
    e = 1 + .05 * lv ** .48;
    if (c.ach(20)) e = (e - 1) * 1.15 + 1;
    if (c.ach(39)) e = (e - 1) * 1.25 + 1;
    if (c.ic(1)) e = (e - 1) * 1.2 + 1;
    if (A(33)) e = (e - 1) * 1.45 + 1;
    if (has(29) && c.ic(9)) e *= 1 + Math.log2(3600 / Math.max(c.ic9Best, .01) + 1) / 5;
  }
  if (c.ic(5) && e > 0) e = e ** 1.05;   // IC5 reward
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
  if (c.ic(7)) base += .2 * L(r.timeInf + 1);
  base += c.U.zsL(0);
  // ascension power
  let asc = r.promos[2].eff + (has(20) ? 1 : 0) + (has(8) ? 2 : 0) + (c.ic(8) ? 2 : 0);
  let ascL = L(asc);
  if (has(9)) ascL += .016 * infs1L;
  if (c.ic(2)) ascL += L(1.2);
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
    e += x * c.tm.sdu2;   // H40: Nine of Cups
  }
  if (c.ic(3)) e += .03;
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
  e *= c.tm.expMult;   // H45: Knight of Swords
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
    if (c.ic(6)) m += LOG2;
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
  a += L(c.icCount + 1);  // IP ×(completed ICs + 1)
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
  if (c.ic(9)) g += LOG2;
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
  // before Break Infinity, no resets in the last 10 orders of magnitude before the score cap (IP planner only)
  const nearCap = s.capHold && !r.broken && r.scoreL > MAXL - 10;
  // prestige
  if (!nearCap && r.timeInf - r.lastPrestige >= s.prestigeMinTime) {
    const gainL = r.pmL[1] - r.pmL[0];
    const minL = c.noPrestigeReset ? L(s.prestigeMultAfter) : L(s.prestigeMult);
    if (gainL >= minL && gainL >= L(1.01) && r.pe[1] - r.pe[0] >= s.prestigeExp) {
      r.pe[0] = r.pe[1]; r.pmL[0] = r.pmL[1]; r.prestiges++;
      if (!c.noPrestigeReset) clearPrestige(r);
      r.lastPrestige = r.timeInf;
    }
  }
  // promotions: round robin over P1..P4, waiting on each until it gains levelGain levels
  for (let f = 0; f < frames && !nearCap; f++) {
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
  // generators (IP), index order, max buy each (holdIP: the IP planner measures fixed purchases)
  for (let i = 0; i < 10 && !s.holdIP; i++) {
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
    while (!s.holdIP && r.IPL >= starCostL(r.stars) * c.U.P[7]) { r.IPL = lSub(r.IPL, starCostL(r.stars) * c.U.P[7]); r.stars++; }
    for (let j = 0; j < 2 && !s.holdIP; j++) {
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
  for (let id = 0; id < 42 && !s.holdIP; id++) {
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
    const dt = Math.min(farming ? s.maxTime - r.t : Infinity, 5, Math.max(1 / s.fps, r.t / 600 / s.accuracy));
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
    if (s.stopAtInf && r.infinities > 0) break;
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
      // An explicit auto-Eternity wait or EP target can be much later than the peak.
      if (s.farmEnd ? farm.at : farm.best && r.t > 3 * farm.best.time + 10) break;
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
    reached: r.scoreL >= c.goalL, stalled, time: r.t, scoreL: r.scoreL, peakL: bestL, goalL: c.goalL, trace, snapshots: snaps,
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
    icKept: ics.length === 9 && ics.every(x => x.complete), icList: ics.map(x => !!x.complete), infBroken: !!save.infBroken, inf: infinityFromSave(save),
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
    unity: unityFromSave(save), attacks: attacksFromSave(save), minerals: mineralsFromSave(save), elements: elementsFromSave(save), tarot: tarotFromSave(save), plague: plagueFromSave(save), singularity: singularityFromSave(save), particles: particlesFromSave(save),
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
  // Unspent DP: Dilation Upgrades are kept forever and several speed up ordinary runs (exponent, generator exponent, free Lab
  // levels, Supernova power), so spend the DP first and re-time every candidate with them.
  const dp = spendDPFor(profile, settings, out[0], q => onProgress && onProgress({ done: cands.length, total: cands.length, current: { kind: 'dp' }, runs: q.runs }));
  let final = out, prof = profile;
  if (dp) {
    prof = dp.profile;
    final = cands.map((c, i) => {
      const p = c.kind === 'ec' ? { ...prof, ec: c.ec, difficulty: c.difficulty } : { ...prof, ec: 0, target: 'supernova' };
      const o = optimizeRP(p, settings, 250, q => onProgress && onProgress({ done: i, total: cands.length, current: c, runs: q.runs }));
      const before = out.find(r => r.kind === c.kind && r.ec === c.ec && r.difficulty === c.difficulty && r.level === c.level);
      const goalL = before.goalL;
      return { ...c, rp: o.rp, reached: o.reached, time: o.time, scoreL: o.scoreL, goalL, progress: Math.min(1, o.scoreL / goalL), runs: o.runs,
        without: { reached: before.reached, time: before.time, rp: before.rp, progress: before.progress } };
    });
    final.sort((a, b) => (b.reached - a.reached) || (a.reached ? a.time - b.time : (b.progress || 0) - (a.progress || 0)));
  }
  const plan = decideNext(prof, settings, final, q => onProgress && onProgress({ done: cands.length, total: cands.length, ...q, runs: 0 }));
  return { results: final, best: final.find(r => r.reached) || null, dpBuy: dp ? { buys: dp.buys, costL: dp.costL, leftL: dp.leftL } : null, ...plan };
}

// Greedy DP spend for one challenge or Supernova: buy one Dilation Upgrade level at a time, the one that cuts the simulated
// time (or raises the score when it does not clear) most per DP, until the DP runs out or nothing helps. Returns the profile
// with the levels bought, or null when no level is affordable or none helps.
function spendDPFor(profile, settings, target, onProgress, maxSteps = 24) {
  const dil = dilationState(profile);
  if (!dil.unlocked || !target || !(dil.dpL > NEG) || !maxSteps) return null;
  if (![0, 1, 2, 3, 4, 5, 6, 7, 8].some(i => duCostL(i, dil.du[i] + 1) <= dil.dpL)) return null;
  const gp = target.kind === 'ec' ? { ...profile, ec: target.ec, difficulty: target.difficulty } : { ...profile, ec: 0, target: 'supernova' };
  let runs = 0;
  const value = du => {
    // Match optimizeRP's clear window, including its one-hour default. A seven-day probe can
    // otherwise spend minutes finding upgrades that still won't clear in the subsequent search.
    const r = simulate({ ...gp, dil: { ...gp.dil, du }, rp: target.rp }, { maxTime: 3600, ...settings });
    if (onProgress && ++runs % 10 === 0) onProgress({ runs });
    return r.reached ? -r.time : r.scoreL - 1e12;   // any clear beats any non-clear; faster is better
  };
  // levels of upgrade i that `budgetL` of DP buys from level lv, and their price
  const batch = (i, lv, budgetL) => { let n = 0, tot = NEG; while (n < 5000) { const t = lAdd(tot, duCostL(i, lv + n + 1)); if (t > budgetL) break; tot = t; n++; } return { n, costL: tot }; };
  let du = [...dil.du], dpL = dil.dpL, cur = value(du), spent = NEG;
  const bought = Array(9).fill(0);
  // each step tries, per upgrade, a single level and a batch that doubles each time the upgrade is picked again (capped at
  // what half the remaining DP buys); the best gain per DP wins. Without a clear the search stops after a few steps:
  // those runs last the full hour and only the ones that clear get cheap.
  const mom = Array(9).fill(2);
  if (cur < -1e11) {
    // no clear yet: probe all the DP in each single upgrade; when none of those clears, give up (runs without a clear
    // last the full hour, so a long search is too slow)
    let clears = false;
    for (let i = 0; i < 9 && !clears; i++) { const b = batch(i, du[i], dpL); if (b.n) { const d = [...du]; d[i] += b.n; clears = value(d) > -1e11; } }
    if (!clears) return null;
  }
  for (let step = 0; step < maxSteps; step++) {
    let best = null;
    for (let i = 0; i < 9; i++) {
      const one = duCostL(i, du[i] + 1);
      if (one > dpL) continue;
      const half = batch(i, du[i], dpL - LOG2), big = half.n > mom[i] ? batch(i, du[i], lAdd(NEG, levelsCostL(i, du[i], mom[i]))) : half;
      const tries = big.n > 1 ? [big, { n: 1, costL: one }] : [{ n: 1, costL: one }];
      for (const t of tries) {
        const d = [...du]; d[i] += t.n;
        // a batch counts as 1.5× its gain per DP: the DP gets spent anyway, and single levels alone take too many steps
        const v = value(d), score = (v - cur) / 10 ** (t.costL - dil.dpL) * (t.n > 1 ? 1.5 : 1);
        if (v > cur + 1e-9 && (!best || score > best.score)) best = { i, n: t.n, c: t.costL, v, score };
      }
    }
    if (!best) break;
    du[best.i] += best.n; bought[best.i] += best.n; dpL = lSub(dpL, best.c); spent = lAdd(spent, best.c); cur = best.v;
    mom[best.i] = Math.max(2, best.n * 2);
  }
  if (!bought.some(Boolean)) return null;
  return { profile: { ...profile, dil: { ...profile.dil, du, dpL } }, buys: bought.map((n, i) => ({ du: i + 1, n, from: dil.du[i] })).filter(x => x.n), costL: spent, leftL: dpL };
}
// price (log10) of the next n levels of Dilation Upgrade i from level lv
function levelsCostL(i, lv, n) { let t = NEG; for (let k = 1; k <= n; k++) t = lAdd(t, duCostL(i, lv + k)); return t; }


// ---------------------------------------------------------------- path planner
// Chains steps toward the end of the Eternity stage (Unity needs 1.08e2466 EP, which only a strong enough Eternity can
// give, so progress is measured as the best EP per second over ordinary Eternities up to EP_HORIZON). Every step compares the next
// difficulty of each unlocked Eternity Challenge, the next Supernova and a Dilated run. Each candidate gets its fastest
// RP build and the Dilation Upgrades that speed it up most; then the step's time passes (DP income, Lab Points into RP,
// EP from the runs into Lab levels) and the candidate is scored by EP-per-second gain per second spent. The best one is
// applied and the next step starts from the new state.
const UNITY_EPL = L(1.08) + 2466;
const EP_HORIZON = 24 * 3600;
const FARM_RECHECK = 4 * 3600;
function epPower(q, settings, budget = 40) {
  // Warm start from the previous winner. Also try new RP in EP Gain, which leaves Infinity
  // timing intact even when adding them to Common makes a previously strong build worse.
  const rp = (q.rp || [0, 0, 0, 0, 0, 0]).slice(), extra = q.maximumRP - rp.reduce((a, b) => a + b, 0);
  if (extra > 0) rp[5] += extra;
  const p = { ...q, ec: 0, target: 'ep', rp: extra >= 0 ? rp : q.rp }, s = { ...settings, maxTime: EP_HORIZON };
  const o = optimizeRP(p, s, budget);
  const b = simulate({ ...p, rp: o.rp }, s).farm.best;
  if (extra > 0) {
    const keep = rp.slice();
    keep[5] -= extra; keep[3] += extra;
    const alt = simulate({ ...p, rp: keep }, s).farm.best;
    if (alt && (!b || alt.rateL > b.rateL)) return { ...alt, rp: keep };
  }
  return { rateL: b ? b.rateL : NEG, epL: b ? b.epL : NEG, time: b ? b.time : null, rp: o.rp };
}
// time passing: DP income from the banked Dilated Score, Lab Points into RP, EP into the best Lab levels, passive Eternities
function passTime(q, secs, epRateL, eternityTime = 0) {
  const d = dilationState(q);
  const dil = { ...q.dil };
  const inc = dpIncomeL(d, d.maxScoreL);
  if (d.unlocked && inc > NEG) dil.dpL = lAdd(dil.dpL ?? NEG, inc + L(Math.max(secs, 1e-9)));
  let lab = q.lab, rp = q.maximumRP, labBuy = null;
  if (lab && lab.levels[0] > 0) {
    let epL = lab.epL ?? NEG;
    // Only completed farm runs pay EP. A day-long run cannot use its payout to earn
    // Lab Points retroactively. For repeated runs approximate later income at the final levels.
    const paid = eternityTime ? Math.floor(secs / eternityTime) * eternityTime : secs;
    if (epRateL > NEG && paid > 0) epL = lAdd(epL, epRateL + L(paid));
    const b = bestLabPurchase(lab.levels, epL, q.supernova || 0, d);
    const levels = lab.levels.map((v, i) => v + b.add[i]);
    if (b.add.some(Boolean)) { epL = lSub(epL, b.costL); labBuy = b.add; }
    const first = Math.min(eternityTime, secs);
    let ptsL = lab.ptsL ?? NEG;
    if (first > 0) ptsL = lAdd(ptsL, lpRateL(lab.levels, q.supernova || 0, d) + L(first));
    if (secs > first) ptsL = lAdd(ptsL, lpRateL(levels, q.supernova || 0, d) + L(secs - first));
    while (ptsL >= rpCostL(rp)) { ptsL = lSub(ptsL, rpCostL(rp)); rp++; }
    lab = { ...lab, levels, ptsL, maxRP: rp, epL };
  }
  const eternities = (q.eternities || 0) + Math.floor(d.etersPerSec * secs);
  return { q: { ...q, dil, lab, maximumRP: rp, eternities }, rpGained: rp - q.maximumRP, labBuy };
}
function pathCandidates(q) {
  const out = [], done = q.ecDone;
  for (let k = 0; k < 10; k++) if ((k === 0 || done[k - 1] >= 2) && done[k] < 5) out.push({ kind: 'ec', ec: k + 1, difficulty: done[k] + 1 });
  out.push({ kind: 'supernova', level: q.supernova + 1 });
  if (dilationState(q).unlocked) out.push({ kind: 'dilation' });
  return out;
}
// One path step: candidate c from state q (EP-per-second measure pow): its time, the state after it and the gain.
function pathEval(q, c, pow, settings, budget) {
  let time, after, rp, dpBuy = null, without = null;
  if (c.kind === 'dilation') {
    const d = planDilation(q, settings, 600);
    // only when it at least doubles DP income (the DP pays off later, when it is spent)
    if (!d.improves || (d.dpNowL > NEG && (d.exit ? d.exit.dpL : d.dpAfterL) - d.dpNowL < LOG2)) return null;
    time = d.exit ? d.exit.time : d.time; rp = d.rp; dpBuy = { dpFrom: d.dpNowL, dpTo: d.exit ? d.exit.dpL : d.dpAfterL, scoreL: d.exit ? d.exit.scoreL : d.peakL };
    after = { ...q, dil: { ...q.dil, maxScoreL: d.exit ? d.exit.scoreL : d.peakL } };
  } else {
    const gp = c.kind === 'ec' ? { ...q, ec: c.ec, difficulty: c.difficulty } : { ...q, ec: 0, target: 'supernova' };
    let o = optimizeRP(gp, settings, budget);
    let base = q;
    const dp = spendDPFor(q, settings, { ...c, rp: o.rp }, null, o.reached || o.scoreL > .5 * (c.kind === 'ec' ? EC_GOAL[c.ec - 1][c.difficulty - 1] : supernovaReqL(q.supernova)) ? 24 : 0);
    if (dp) {
      const gp2 = c.kind === 'ec' ? { ...dp.profile, ec: c.ec, difficulty: c.difficulty } : { ...dp.profile, ec: 0, target: 'supernova' };
      const o2 = optimizeRP(gp2, settings, budget);
      if (o2.reached && (!o.reached || o2.time < o.time)) { without = { reached: o.reached, time: o.time }; o = o2; base = dp.profile; dpBuy = { buys: dp.buys, costL: dp.costL, leftL: dp.leftL }; }
    }
    if (!o.reached) return { ...c, reached: false, scoreL: o.scoreL, goalL: c.kind === 'ec' ? EC_GOAL[c.ec - 1][c.difficulty - 1] : supernovaReqL(q.supernova, dilationState(q).snReqExp) };
    time = o.time; rp = o.rp;
    after = c.kind === 'ec' ? { ...base, ecDone: base.ecDone.map((v, k) => k === c.ec - 1 ? c.difficulty : v), eternities: base.eternities + 1 }
      : { ...base, supernova: base.supernova + 1, eternities: base.eternities + 1 };
  }
  // A short clear cannot fund Lab purchases at a rate that requires a much longer Eternity.
  const rateL = pow.time > time ? simulate({ ...q, rp: pow.rp, ec: 0, target: 'ep' }, { ...settings, maxTime: time }).farm.best?.rateL ?? NEG : pow.rateL;
  const pt = passTime({ ...after, rp: pow.rp }, time, rateL);
  const pw = epPower(pt.q, settings);
  const gain = pw.rateL - pow.rateL;
  return { ...c, reached: true, time, rp, dpBuy, without, gain, perHour: gain / time * 3600, q: pt.q, pow: pw, rpGained: pt.rpGained, labBuy: pt.labBuy };
}
// Aim for the next RP (30 min minimum, one hour without a Lab), rechecking after at most
// four hours unless the recommended Eternity itself takes longer. Always finish at least one.
function pathFarm(q, pow, settings) {
  const dp = spendDPForPower(q, settings, pow);
  if (dp) q = dp.profile;
  const farm = dp ? dp.farm : pow;
  const d = dilationState(q);
  const next = q.lab && q.lab.levels[0] > 0 ? timeToNextRP(q.lab.ptsL, q.maximumRP, lpRateL(q.lab.levels, q.supernova || 0, d)) : 3600;
  const wait = Math.max(farm.time || 0, 1800, Math.min(next, FARM_RECHECK));
  const pt = passTime({ ...q, rp: pow.rp }, wait, farm.rateL, farm.time || 0);
  const pw = epPower(pt.q, settings);
  return { q: { ...pt.q, rp: pw.rp }, pow: pw, step: { kind: 'farm', time: wait, rp: pow.rp, eternity: farm.time ? { time: farm.time, epL: farm.epL } : null, gain: pw.rateL - pow.rateL, rpGained: pt.rpGained, labBuy: pt.labBuy, rateL: pw.rateL,
    dpBuy: dp ? { buys: dp.buys, costL: dp.costL, leftL: dp.leftL } : null },
    idle: pt.rpGained === 0 && !pt.labBuy && !dp && !(next > wait && Number.isFinite(next)) && pt.q.eternities === q.eternities && !(pt.q.dil.dpL > d.dpL) };
}
const PATH_CALLS = { pathEval, epPower, pathFarm };
const syncCall = (fn, ...args) => Promise.resolve(PATH_CALLS[fn](...args));
// `call(fn, ...args)` runs one of PATH_CALLS and returns a promise: the page passes a pool of workers so the options
// of a step are simulated in parallel; Node and the single worker run them one after another.
// In-game macros (the Macro Builder, opened by the first Eternity). Its import text ("revoscript") is one block per
// line, Name(arg, ...), nested blocks indented with tabs, conditions as "WaitUntil (DP >= 1e12)" joined by && || ^.
// Achievement number that unlocks each block (game code: MacroExtension.UnlockedAt + 1); blocks not listed are free
// (If, Repeat, Wait, Infinite, Prestige, Promote, Respec ...) or bought with Souls (Go to Macro, Alert, Play Sound ...).
// Nothing presses Supernova, buys Dilation Upgrades, Lab levels or RP: before Unity those stay manual.
const MACRO_ACH = { EnterIC: 74, ExitIC: 74, BreakInfinity: 76, Eternate: 84, Dilate: 121, EnterEC: 170, ExitEC: 170, LoadDT: 177, DTU: 177 };
const MACRO_ACH_HOW = { 74: '4 Eternities', 76: '8 Eternities', 84: '100 Eternities', 121: 'buy your first DTP', 170: 'Unity: clear the easy trial group', 177: 'own 50 DTP' };
function macroBlocks(p) {
  const has = n => p.achList ? p.achList.includes(n) : (p.achievements || 0) >= n;
  return Object.fromEntries(Object.entries(MACRO_ACH).map(([b, a]) => [b, has(a)]));
}
// One macro for the start of a planned path: it runs the steps in order while each can be done by blocks the player
// owns and needs no manual change (RP build, Dilation Upgrades). The first step that cannot is where it stops.
function pathMacro(p, steps) {
  const own = macroBlocks(p), lines = [], sec = t => Math.max(1, Math.ceil(t));
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
  let rp = p.rp, i = 0, stop = null;
  for (; i < steps.length; i++) {
    const st = steps[i];
    const block = st.kind === 'ec' ? 'EnterEC' : st.kind === 'dilation' ? 'Dilate' : null;
    if (st.kind === 'supernova') { stop = { why: 'supernova' }; break; }
    if (block && !own[block]) { stop = { why: 'block', block, ach: MACRO_ACH[block] }; break; }
    if (st.dpBuy && st.dpBuy.buys && st.dpBuy.buys.length) { stop = { why: 'du' }; break; }
    if (st.rp && !same(st.rp, rp)) { stop = { why: 'rp' }; break; }
    if (st.kind === 'ec') lines.push(`EnterEC(${st.ec}, ${st.difficulty}, True)`);
    else if (st.kind === 'dilation') lines.push('Dilate(True)', `WaitForSeconds(${sec(st.time)})`, 'Dilate(False)');
    else lines.push(`WaitForSeconds(${sec(st.time)})`);   // farming: auto-Eternity does the work meanwhile
    rp = st.rp || rp;
  }
  if (stop) stop.step = i;
  return { lines, steps: i, stop, own };
}
async function planPath(profile, settings = {}, opts = {}, onProgress, call = syncCall) {
  const maxSteps = opts.maxSteps || 8, horizon = opts.horizon || 6 * 3600, budget = opts.budget || 120;
  let q = { ...profile, ec: 0, rp: profile.rp.slice() }, total = 0;
  const tell = x => onProgress && onProgress({ steps, total, ...x });
  const steps = [];
  tell({ phase: 'start' });
  let pow = await call('epPower', q, settings);
  const start = pow;
  for (let n = 0; n < maxSteps && total < horizon; n++) {
    const cands = pathCandidates(q);
    tell({ phase: 'options', of: cands.length });
    const evals = (await Promise.all(cands.map(c => call('pathEval', q, c, pow, settings, budget)))).filter(Boolean);
    // order check: when two completions both gain, try both orders (DP spent on the first changes the second)
    const two = evals.filter(e => e.reached && e.gain > 1e-6 && e.kind !== 'dilation').sort((a, b) => b.perHour - a.perHour).slice(0, 2);
    if (two.length === 2) {
      tell({ phase: 'order' });
      const [a, b] = two;
      const [ba, ab] = await Promise.all([
        call('pathEval', a.q, pathCandidates(a.q).find(c => c.kind === b.kind && c.ec === b.ec) || b, a.pow, settings, budget),
        call('pathEval', b.q, pathCandidates(b.q).find(c => c.kind === a.kind && c.ec === a.ec) || a, b.pow, settings, budget)]);
      const tA = ba && ba.reached ? a.time + ba.time : Infinity, tB = ab && ab.reached ? b.time + ab.time : Infinity;
      if (tB < tA) { b.perHour = Infinity; b.order = { first: b.time + ab.time, other: tA }; }
      else if (tA < Infinity) a.order = { first: tA, other: tB };
    }
    const ok = evals.filter(e => e.reached && e.gain > 1e-6);
    if (!ok.length) {
      // nothing clears with a gain: a Dilated run first when it raises DP income (cheap, and the DP is spent while farming)
      const dl = evals.find(e => e.kind === 'dilation' && e.reached);
      if (dl && !steps.some(st => st.kind === 'dilation' && st.total === total)) {
        total += dl.time;
        steps.push({ ...strip(dl), total, rateL: dl.pow.rateL, others: evals.filter(e => e !== dl).map(strip) });
        q = dl.q; pow = dl.pow; tell({}); continue;
      }
      tell({ phase: 'farm' });
      const f = await call('pathFarm', q, pow, settings);
      total += f.step.time;
      steps.push({ ...f.step, total, others: evals.map(strip) });
      q = f.q; pow = f.pow;
      tell({});
      if (f.idle) break;
      continue;
    }
    ok.sort((a, b) => b.perHour - a.perHour);
    const pick = ok[0];
    total += pick.time;
    steps.push({ ...strip(pick), total, rateL: pick.pow.rateL, others: evals.filter(e => e !== pick).map(strip) });
    q = { ...pick.q, rp: pick.pow.rp }; pow = pick.pow;
    tell({});
    if (pow.epL >= UNITY_EPL) break;
  }
  return { steps, total, startRateL: start.rateL, endRateL: pow.rateL, goalL: UNITY_EPL, done: pow.epL >= UNITY_EPL };
}
const strip = e => { const { q, pow, ...rest } = e; return rest; };
// Greedy DP spend for EP per second at fixed RP. Keep the winning run for the target and Lab income.
function spendDPForPower(q, settings, pow) {
  const dil = dilationState(q);
  if (!dil.unlocked || !(dil.dpL > NEG)) return null;
  const s = { ...settings, maxTime: EP_HORIZON };
  const value = du => simulate({ ...q, ec: 0, target: 'ep', rp: pow.rp, dil: { ...q.dil, du } }, s).farm.best;
  let du = [...dil.du], dpL = dil.dpL, cur = pow, spent = NEG;
  const bought = Array(9).fill(0);
  for (let step = 0; step < 60; step++) {
    let best = null;
    // DU1, DU2 and DU9 affect Dilation or Lab income only.
    for (let i = 2; i <= 7; i++) {
      const c = duCostL(i, du[i] + 1);
      if (c > dpL) continue;
      const d = [...du]; d[i]++;
      const v = value(d);
      if (!v || v.rateL <= cur.rateL + 1e-9) continue;
      const score = (v.rateL - cur.rateL) / 10 ** (c - dil.dpL);
      if (!best || score > best.score) best = { i, c, v, score };
    }
    if (!best) break;
    du[best.i]++; bought[best.i]++; dpL = lSub(dpL, best.c); spent = lAdd(spent, best.c); cur = best.v;
  }
  if (!bought.some(Boolean)) return null;
  return { profile: { ...q, dil: { ...q.dil, du, dpL } }, farm: cur, buys: bought.map((n, i) => ({ du: i + 1, n, from: dil.du[i] })).filter(x => x.n), costL: spent, leftL: dpL };
}
// EP farming: the RP build and Eternity length with the most EP per second in ordinary Eternities, compared with the
// player's current build ended at their auto-Eternity wait (or at its own best length when auto-Eternity is off).
function farmEP(profile, settings = {}, onProgress) {
  const p = { ...profile, ec: 0, target: 'ep' };
  const s = { ...settings, maxTime: Math.min(settings.maxTime ?? EP_HORIZON, EP_HORIZON) };
  const best = optimizeRP(p, s, 300, q => onProgress && onProgress({ runs: q.runs, best: q.best }));
  const bestRun = simulate({ ...p, rp: best.rp }, s);
  let current = null;
  if (profile.rp.reduce((a, b) => a + b, 0) <= profile.maximumRP) {
    current = farmNow(p, settings);
    if (current) current = { ...current, rp: profile.rp, minEPL: settings.eternityMinEPL };
  }
  // EP per Eternity and per second at several run lengths. Infinity timing makes single runs noisy (real runs of the same
  // length differ several-fold), so each length is simulated at several frame rates and reported as a range.
  const lengths = [10, 20, 30, 40, 60, 120, 300, 600, 1800, 3600, 7200, 4 * 3600, 6 * 3600, 12 * 3600, EP_HORIZON].filter(t => t <= s.maxTime);
  const curve = rp => {
    const pts = {};
    for (const fps of [60, 100, 144, 240]) {
      const r = simulate({ ...p, rp }, { ...s, fps, stopOnStall: false, farmTimes: lengths });
      for (const t of lengths) { const q = r.farm.points?.[t]; if (q) (pts[t] ||= []).push(q); }
    }
    return lengths.filter(t => pts[t]).map(t => {
      const ep = pts[t].map(q => q.epL).sort((x, y) => x - y), rt = pts[t].map(q => q.rateL).sort((x, y) => x - y);
      return { time: t, epLo: ep[0], epHi: ep[ep.length - 1], rateLo: rt[0], rateHi: rt[rt.length - 1],
        rateMid: (rt[Math.floor((rt.length - 1) / 2)] + rt[Math.floor(rt.length / 2)]) / 2 };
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
  // Every animal is a pure bonus, so owning more never hurts: a respec can only help when the AP you have cannot reach the
  // rest of the grid without it. Skipped when the add-on budget already covers every animal you lack.
  let respec = null;
  const missingAP = ANIMALS.filter(a => !owned.has(a[0])).reduce((x, a) => x + a[2], 0);
  if (respecBudget && missingAP > apBudget) {
    const steps = planPurchases([], respecBudget, base.rp, -Infinity, valueWith, describe, q => onProgress && onProgress({ ...q, stage: 'respec' }));
    // spend what is left on any other animal (cheapest first): it never lowers the result
    let left = respecBudget - steps.reduce((x, y) => x + y.cost, 0);
    for (let added = true; added;) {
      added = false;
      const own = new Set(steps.map(x => x.id));
      const a = ANIMALS.filter(z => !own.has(z[0]) && animalUnlocked(own, z[0]) && z[2] <= left).sort((x, y) => x[2] - y[2])[0];
      if (a) { left -= a[2]; steps.push({ id: a[0], name: a[1], cost: a[2], filler: true }); added = true; }
    }
    const set = steps.map(x => x.id);
    const o = optimizeRP({ ...gp, animals: set }, s, 150);
    const best = o.value > (steps.length ? steps[steps.length - 1].value : -Infinity) ? o.rp : base.rp;
    respec = { steps, rp: best, result: describe(valueWith(set, best)), value: valueWith(set, best).value, cost: steps.reduce((x, y) => x + y.cost, 0), budget: respecBudget };
  }
  let planRP = rp;
  if (plan.length) { const o = optimizeRP({ ...gp, animals }, s, 150); if (o.value > cur) { cur = o.value; planRP = o.rp; } }
  return { base: { rp: base.rp, value: base.value, ...describe(valueWith(profile.animals, base.rp)) }, singles: scored, plan, planValue: cur, planRP,
    planResult: describe(valueWith(animals, planRP)), budget: apBudget, ownsAll: missingAP === 0,
    respec: respec && respec.value > cur + 1e-9 ? respec : null, respecWorse: respec && !(respec.value > cur + 1e-9) ? respec : null, respecNeedless: !!respecBudget && missingAP <= apBudget };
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


// ---------------------------------------------------------------- IP planner (Infinity stage)
// Infinity upgrade tree: column;row of each upgrade, and what it does (own wording)
const IU_COL = [1, 2, 2, 3, 4, 5, 5, 5, 6, 6, 7, 8, 8, 8, 9, 9, 10, 11, 11, 12, 13, 14, 14, 15, 15, 15, 15, 16, 16, 16, 17, 17, 17, 18, 18, 18, 19, 19, 19, 20, 20, 21];
const IU_ROW = [1, 1, 2, 1, 1, 1, 2, 3, 1, 2, 1, 1, 2, 3, 1, 2, 1, 1, 2, 1, 1, 1, 2, 1, 2, 3, 4, 1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 1];
const IU_INFO = ['Generator 1 works, generators × Infinities, automation tab', 'Common exponent +0.01', 'Auto-ascend', 'Lap speed ×1.1', 'Lap speed ×1.2',
  'Prestige multiplier grows with time in Infinity', 'Prestige exponent grows with Infinities', 'Auto-prestige', 'Ascension power +2', 'Ascension power × Infinities^0.016',
  'Infinity Challenges', 'Generator 1 × log8(time in Infinity)', 'Generator 1 × log16(Generator Power)', 'Generator 1 ×5', 'Generator 2 × log12(time in Infinity)',
  'Generator 2 ×3', 'Auto-promote', 'Generator 1 × log5(IP)', 'Generator 2 × log16(IP)', 'Generator 2 × (Infinities/10 + 1)^0.5', 'Ascension power +1',
  'Promotion 1 stronger with its level', 'Generator exponent base 0.75', 'Auto-Infinity', 'IP × challenge times', 'Generator 1 × challenge times',
  'Generator 2 × challenge times', 'IP × log3(Infinities)', 'Ascension power × log8(Infinities)', 'Promotion 4 × IC9 time', 'Generator 3 × log3(Infinities)',
  'Infinities per Infinity × challenge times', 'Generator 1 ×10', 'Passive Infinities', 'Generator 4 × Generator 3 bought', 'Generator 3 × Generator 2 bought',
  'Generator exponent base 0.9', 'Promotion 3 × generator multiplier', 'Lap speed ×3', 'All generators × fastest Infinity', 'Generator exponent grows', 'Stars'];
// Unlock rule (inferred): the first upgrade is always open, any other needs an owned upgrade in the column before it.
const iuOpen = (upg, id) => id === 0 || upg.some(u => IU_COL[u] === IU_COL[id] - 1);
function infinityFromSave(save) {
  const i = save.infinity || {}, n = (a, k) => Number((a || [])[k]?.amount) || 0;
  return { IPL: bigL(i.IP), infsL: bigL(i.infs), upg: (i.ownedInfUpgrades || []).map(Number), gens: GEN_BASE.map((_, k) => n(i.generators, k)),
    stars: Number(i.stars) || 0, starUpg: [0, 1].map(k => n(i.starUpgrades, k)), sdUpg: [0, 1, 2, 3].map(k => n(i.stardustUpgrades, k)) };
}
// cost of n more of a geometric item whose next one costs 10^totL, each ×10^incL
const geoCostL = (totL, incL, n) => totL + lSub(n * incL, 0) - L(10 ** incL - 1);
const geoMax = (haveL, totL, incL) => haveL < totL ? 0 : Math.floor(lAdd(haveL - totL + L(10 ** incL - 1), 0) / incL);
// Every IP purchase available now or soon: each open upgrade, and the max affordable amount (at least one) of each generator,
// of Stars and of both Star upgrades.
function ipOptions(q, c) {
  const out = [];
  for (let id = 0; id < 42; id++) if (!q.upg.includes(id) && iuOpen(q.upg, id))
    out.push({ kind: 'upg', id, n: 1, costL: IU_COST[id], label: 'Infinity upgrade ' + IU_COL[id] + ';' + IU_ROW[id] + ' · ' + IU_INFO[id] });
  if (q.upg.includes(0)) for (let i = 0; i < 10; i++) {
    const totL = GEN_BASE[i] + GEN_INC[i] * q.gens[i], n = Math.max(1, geoMax(q.IPL, totL, GEN_INC[i]));
    out.push({ kind: 'gen', id: i, n, costL: geoCostL(totL, GEN_INC[i], n), label: 'Generator ' + (i + 1) + ' ×' + n });
  }
  if (q.upg.includes(41)) {
    let n = 0, costL = NEG;
    do { const k = starCostL(q.stars + n) * c.U.P[7]; if (n && lAdd(costL, k) > q.IPL) break; costL = lAdd(costL, k); n++; } while (n < 200);
    out.push({ kind: 'star', n, costL, label: (n === 1 ? '1 Star' : n + ' Stars') });
    for (let j = 0; j < 2; j++) {
      const bL = j ? 39 : 36, iL = j ? 21 : 12, totL = bL + iL * q.starUpg[j], m = Math.max(1, geoMax(q.IPL, totL, iL));
      out.push({ kind: 'su', id: j, n: m, costL: geoCostL(totL, iL, m), label: 'Star upgrade ' + (j + 1) + ' ×' + m });
    }
  }
  return out;
}
function ipBuy(q, o) {
  const r = { ...q, upg: [...q.upg], gens: [...q.gens], starUpg: [...q.starUpg], IPL: q.IPL >= o.costL ? lSub(q.IPL, o.costL) : NEG };
  if (o.kind === 'upg') r.upg.push(o.id); else if (o.kind === 'gen') r.gens[o.id] += o.n; else if (o.kind === 'star') r.stars += o.n; else r.starUpg[o.id] += o.n;
  return r;
}
// Each candidate is simulated from the start of the next Infinity with the IP purchases held fixed. Before Break Infinity an
// Infinity always ends at the score cap, so the measure is IP per second of the next Infinity (stop there); after Break, IP per
// second over the horizon. Each step buys the option that pays back first: wait for the IP (if short) + cost / extra IP per
// second. If no Infinity happens within the horizon, the option that raises the peak score most per IP is bought instead.
// Stops at the first option that has to be saved for. Completed ICs come from the save; the rewards based on challenge times
// count only with all nine done.
function planIP(profile, settings = {}, opts = {}, onProgress) {
  const p = { ...profile, ec: 0, target: undefined };
  const c = derive({ ...p, startInf: profile.inf });
  const broken = c.icDone || !!profile.infBroken;
  const H = opts.horizon || (broken ? 600 : 3 * 3600), maxSteps = opts.steps || 8;
  let q = { ...profile.inf, IPL: profile.inf.IPL ?? NEG, infsL: profile.inf.infsL ?? NEG }, runs = 0;
  const rate = st => {
    const r = simulate({ ...p, startInf: st }, { ...settings, holdIP: true, capHold: true, maxTime: H, stopOnStall: false, stopAtInf: !broken });
    if (onProgress && ++runs % 4 === 0) onProgress({ runs });
    const gain = r.stats.IPL > st.IPL ? lSub(r.stats.IPL, st.IPL) : NEG;
    return { rateL: gain === NEG ? NEG : gain - L(Math.max(r.time, 1e-9)), time: r.time, inf: r.stats.infinities > 0, peakL: r.peakL };
  };
  let base = rate(q);
  const start = base, steps = [];
  let ranked = null;
  for (let step = 0; step < maxSteps; step++) {
    const scored = [];
    for (const o of ipOptions(q, c)) {
      const short = o.costL > q.IPL;
      const wait = !short ? 0 : base.rateL === NEG ? Infinity : 10 ** (lSub(o.costL, q.IPL) - base.rateL);
      if (!(wait <= 4 * H)) { scored.push({ ...o, wait, payback: Infinity, peakGain: 0 }); continue; }
      const v = rate(ipBuy(q, o));
      const dL = v.rateL > base.rateL ? (base.rateL === NEG ? v.rateL : lSub(v.rateL, base.rateL)) : NEG;
      scored.push({ ...o, wait, rateL: v.rateL, time: v.time, inf: v.inf, peakGain: v.inf ? 0 : Math.max(0, v.peakL - base.peakL),
        payback: dL === NEG ? Infinity : wait + 10 ** (o.costL - dL) });
    }
    scored.sort((a, b) => a.payback - b.payback || b.peakGain / Math.max(1, 10 ** a.costL) - a.peakGain / Math.max(1, 10 ** b.costL) || a.costL - b.costL);
    if (!ranked) ranked = scored;
    const pick = scored[0];
    if (!pick || (pick.payback === Infinity && !(pick.peakGain > 0))) break;
    if (pick.wait > 0) { steps.push({ ...pick, save: true }); break; }
    q = ipBuy(q, pick);
    base = rate(q);
    steps.push({ ...pick, rateL: base.rateL, time: base.time, inf: base.inf, peakL: base.peakL });
  }
  return { horizon: H, broken, start, steps, ranked: ranked || [], owned: profile.inf.upg.length, ipL: q === null ? NEG : (profile.inf.IPL ?? NEG) };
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
    mid2: lv(tr.m[1], l => 5 * (2 * M4 * tarotMods(p).mid2) ** l / Math.max(.01, p.fastestEter || 1), 0),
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
  const run = simulate({ ...profile, ec: 0, target: 'ep' }, { ...settings, maxTime: EP_HORIZON,
    farmEnd: auto ? { wait: settings.eternityWait || 0, minEPL: settings.eternityMinEPL ?? NEG } : undefined });
  const point = run.farm.at || run.farm.best;
  return point && { ...point, atWait: !!run.farm.at };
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
    // EP arrives when the Eternity ends, even when its average rate would cover the price sooner.
    labNext = { upgrade: i, costL, time: ep >= costL ? 0 : Math.max(farm.time, 10 ** (lSub(costL, ep) - farm.rateL)) };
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
      const f = simulate({ ...q, ec: 0, target: 'ep' }, { ...settings, maxTime: EP_HORIZON }).farm;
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
function relicEffects(at, ach, tm = TM0) {
  const lv = k => { const r = (at.relics || [])[k] || {}; return Math.max(0, (r.amount || 0) - (r.regained || 0)); };
  const M = k => { const r = (at.relics || [])[k] || {}; let m = (ach(226) ? 1.05 : 1) * (ach(237) ? 1.01 : 1) * (ach(270) ? 1.01 : 1);
    if (ach(239)) { let l = 1 + 1e-5 * (ach(581) ? at.maxLevel : at.level); if (l > 1.1) l = 1.1 * (l / 1.1) ** .1; m *= l; }
    return m * Math.max(1, 1 + ((r.sacriLevel || 0) - 250) / 500); };
  const x = k => lv(k) * M(k), R = [];
  const E = k => lv(k);
  R[14] = 1 + .01 * x(14); R[19] = (1 + .1 * x(19)) * tm.r19Mul;
  let v20 = .01 * E(20); if (v20 > 1) v20 = v20 ** .2 * M(20); if (v20 > 1.4) v20 = 1.4 * (v20 / 1.4) ** .25; R[20] = 1 + v20 * tm.r20Mul;
  let r16 = (1 + .02 * E(16) * M(16)) ** R[20] * tm.r16Mul; if (r16 > 2e10) r16 = 2e10 * (r16 / 2e10) ** .1; R[16] = r16;
  R[0] = 1 + .2 * x(0); R[1] = 1 + .1 * R[14] * x(1); R[2] = (E(2) ? 1.001 + .0002 * M(2) * (E(2) - 1) : 1) ** tm.r2Pow; R[3] = 1 + .03 * R[14] * x(3);
  R[4] = 1 + .4 * x(4); R[5] = 1 + .005 * x(5); R[6] = 1 + .03 * x(6); R[7] = (2 * M(7)) ** E(7); R[8] = (1 + .05 * x(8)) ** R[16];
  R[9] = 1 + .01 * x(9); let r10 = 1 + .002 * x(10); if (r10 >= 1.4) r10 = 1.4 * (r10 / 1.4) ** .1; R[10] = r10;
  R[11] = E(11) ? 1.1 + .002 * M(11) * (E(11) - 1) : 1; R[12] = (2 + .05 * x(12)) * tm.r12Mul; R[13] = (2 * M(13)) ** (E(13) * tm.r13Pow);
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
  const tm = tarotMods(profile), { R, owned } = relicEffects(at, ach, tm);
  const mc = mineralCore(profile), fps = opts.fps || 60, dt = 1 / fps, gs = (profile.gameSpeed || 1) * U.zs(21) * U.P[8] * mc.gs;
  const marks = (opts.marks || [10, 30, 60, 120, 300, 600, 1800, 3600]).slice().sort((a, b) => a - b), end = marks[marks.length - 1];
  const scoreL = opts.scoreL ?? at.scoreL;
  const zls = (profile.unity && profile.unity.equipped || []).reduce((a, z) => a + (z.level || 0), 0);
  let maxRelic = 0; while (maxRelic < 75 && at.maxLevel >= RELIC_DATA[maxRelic][2] && ((at.relics || [])[maxRelic] || {}).amount > 0) maxRelic++;
  const eh = elemHooks(profile);   // Elements: Earth node 3 powers gold, Wind node 6 multiplies ascension power by relic 1
  const pgPow = plagueMods(profile).goldPow;   // Plague: gold ^ Max stage stat
  const ap = (owned(17) ? R[17] : 2) * (eh.ascR0 ? R[0] : 1);
  const pc = at.prestigeL || 0;
  const pmg = 10 ** ((pc / 2000) ** 2), pe0 = 1 + pc * .01 / 2000;
  const sg = singMods(profile);   // Singularity: gold ^ (effect × tree node 2), attack exponent × Singular zodiac stat
  const pt = ptMods(profile);   // Particles: attack exponent × (Rank, Orange spark, refine node 188), gold ^ (refine node 144, Tetr 2, Yellow spark), HP ^(1/epsilon node A4)
  const pExp = ((pe0 > 2 ? (pe0 / 2) ** .1 * 2 : pe0) + tm.atkExp) * sg.atkExp * pt.atkExp, hpOf = x => attackHPL(x) / pt.hpDiv;
  const multGainMult = (owned(15) ? R[15] : 1) * pmg;
  const sDiv = 10 ** (L(5e10) ** (owned(18) ? R[18] : 1)), sPow = owned(12) ? R[12] : 2, sTot = ach(192) ? 1 : 10;
  const sBaseL = sPow * (L(Math.max(scoreL, 0)) - L(sDiv)) - L(sTot);   // log10 of ((log10 score)/divider)^power / total divider
  const otherL = L(owned(0) ? R[0] : 1) + zls * L(owned(2) ? R[2] : 1) + maxRelic * L(owned(11) ? R[11] : 1);
  const lapMult = owned(6) ? R[6] : 1, R8 = owned(8) ? R[8] : 1;
  const cs = at.circles.map((c, i) => ({ ...c, prog: 0, dmgL: L(ATK_DMG[i]) + c.asc * L(ap), gainL: L(.001 * multGainMult) + c.asc * L(ap) }));
  let level = 0, hpL = hpOf(0), cur = 10 ** 0 * 100, goldL = NEG, t = 0, mi = 0;
  const out = [];
  let curL = hpL, dealtL = NEG;   // current HP, total damage dealt (log10)
  while (t < end - 1e-9) {
    t += dt;
    if (curL === NEG) { goldL = lAdd(goldL, (attackGoldL(hpL, R8) + mc.goldL) * eh.goldPow * tm.goldPow * pgPow * sg.goldPow * pt.goldPow); level++; hpL = hpOf(level); curL = hpL; }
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
function minUpgEffect(t, lv, N = [], tm = TM0) {
  switch (t) {
    case 0: { if (tm.hiero) lv = Math.floor(lv + tm.hiero); if (N[68]) lv = Math.floor(lv * (1 + .01 * N[68])); return tm.maxLvMul !== 1 ? Math.floor(lv * tm.maxLvMul) : lv; }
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
function polCostL(t, n, s = 1) {   // s: Ten of Cups (1 + effect 2) weakens the scaling above 100
  let k = POLISH_COST[t][0] + n * POLISH_COST[t][1];
  for (const [T, d] of [[10, 100], [25, 70], [50, 40], [100, 10 * s], [250, 3 * s]]) if (n > T) k *= 1 + (n - T) / d;
  if (n > 1000) k *= 1.01 ** (n - 1000);
  return k;
}
const minMilestones = m => POLISH.map((_, t) => [10, 25, 50, 100].map((T, j) => !!((m.ms || [])[t] || [])[j] || (m.pol[t] || 0) >= T));
const polEnh = (m, t) => (1 + .01 * ((m.enh || [])[t] || 0)) * ((m.nodes || [])[51] ? 1.02 : 1);
// polish weapon effect (log10 for Sword, Spear, Bow); refine nodes 4, 9, 37, 95, 98 from wiki texts
function polishEffect(t, lv, enh, ms, N = [], tm = TM0) {
  const E = (lv + tm.hanged) * enh;   // Hanged Man passive: extra effective levels
  switch (t) {
    case 0: return E ** .9 * (ms[4][0] ? 1.2 : 1) * (N[3] ? 1 + .1 * N[3] : 1) * (N[97] ? 1000 : 1) * tm.polPow[0];
    case 1: return (1 + .05 * E) * (N[8] ? 1.5 : 1);
    case 2: return E ** .95 * L(3) * (N[94] ? 5000 : 1) * tm.polPow[2];
    case 3: return E ** .75 * L(1.4);
    default: { let e = (.1 + .005 * E ** .650514997832) * (N[36] ? 1.2 : 1); if (e > .3) e = .3 * ((e / (e + .7)) / .3) ** .6; return e; }
  }
}
const sacriL = l => { if (l > 27) l = (l / 27) ** .35 * 27; if (l > 40) l = (l / 40) ** .25 * 40; return l; };
// special mineral effects by type: log10 for Red/Yellow/Orange/Darkpurple, plain otherwise (Black chain of later stages left out)
function specialEffects(m, tm = TM0) {
  const tot = [0, 1, 1, 1, 0, 0, 0, 1, 1, 0], sac = t => ((m.sacri || [])[t] || 0) >= 27, b = 2 + tm.smmf;   // Knight of Cups: units (2 + effect 2)^(level − 1)
  const add = (t, u) => { const s = 1 + .01 * ((m.smp || [])[t] || 0); if (t in SPM_MULT) tot[t] += u * s * L(SPM_MULT[t]); else tot[t] += SPM_ADD[t] * s * u;
    if (t === 4 && tm.yellow !== 1) tot[t] += u * L(tm.yellow); };   // Pentacle artifact part 6 on yellow gems
  for (const x of m.specials || []) if (x.type >= 0 && x.type < 10 && !sac(x.type)) add(x.type, b ** (x.level - 1));
  for (let t = 0; t < 10; t++) if (sac(t)) add(t, b ** (sacriL(m.sacri[t]) - 1) / (t === 9 ? 100 : 1));
  tot[1] = 1 / tot[1];
  return tot;
}
// what the core formulas read from Minerals: H44 common exponent, H28 game speed, attack gold (log10); neutral without Minerals
function mineralCore(p) {
  const m = p.minerals;
  if (!m) return { expMult: 1, gs: 1, goldL: 0 };
  const N = m.nodes || [], tm = tarotMods(p), sme = specialEffects(m, tm);
  return { expMult: minUpgEffect(7, m.upg[7], N), gs: sme[8], goldL: minUpgEffect(6, m.upg[6], N) + polishEffect(2, m.pol[2] || 0, polEnh(m, 2), minMilestones(m), N, tm) + sme[4] };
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
  const rl = relicEffects(p.attacks || { relics: [] }, ach), own = rl.owned, tm = tarotMods(p);
  const U = unityLayer(p), sgRfp = singMods(p).rfpPow * ptMods(p).rfpPow;   // Singularity and Particles refine point powers
  const ms = minMilestones(m), pe = POLISH.map((_, t) => polishEffect(t, m.pol[t] || 0, polEnh(m, t), ms, N, tm));
  const ue = MIN_UPG.map((_, t) => minUpgEffect(t, m.upg[t] || 1, N, tm)), sme = specialEffects(m, tm);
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
  const r27 = (rl.lv(27) >= 1 ? 1.01 + .001 * rl.M(27) * (rl.lv(27) - 1) : 1) * tm.r27Mul;   // Six of Pentacles, Lovers passive
  const eh = elemHooks(p);   // Elements: Fire node 5 (relic 31 ^), Earth node 4 (relic 32 ×), Wind node 5 (relic 33 ^)
  let r30 = (.99 ** rl.x(30)) ** eh.r30Pow; if (r30 < .125) r30 = .125 * (r30 / .125) ** (.05 ** tm.r30p);   // Seven of Pentacles
  const r13L = rl.lv(13) * L(2 * rl.M(13)) * tm.r13Pow;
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
    if (lv >= 300) c *= 1 + (lv - 300) / (1.6 * tm.cost300);   // Eight of Pentacles
    if (has(26)) c *= .93 * (has(35) ? 1 - .01 * nv(35) : 1);
    if (own(30)) c *= r30;
    if (has(30)) c -= r13L;
    return c / tm.costRoot * tm.empCost;   // Nine of Cups root, Emperor passive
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
    if (own(31)) q = lRound(q * (1 + .01 * rl.x(31)) * eh.r31 * tm.r31Mul);
    return q + ue[11] + sme[6];
  };
  const rfpL = best => {
    if (best < 70) return NEG;
    const y = best - 70;
    let q = lRound((1 + y / 30) * L(1 + y / 9) + Math.floor(y / 10) * LOG2);
    q = lFloor(q + L(1 + 4 * (y / 30) ** .5));
    if (best >= 100) { let x = best - 100; if (x > 10) x = 10 * (x / 10) ** .3; q = lFloor(q * (1 + x / 100)); }
    if (own(32)) q += L((1 + .1 * rl.x(32)) * tm.r32Mul) * eh.r32Pow;
    q += L(sme[7]) + nv(49) * LOG2;
    if ((sac[7] || 0) >= 27) { let l2 = sac[7]; if (l2 > 45) l2 = (l2 / 45) ** .25 * 45; q *= 1 + .02 * (l2 - 26); }
    return q * sgRfp;   // Singularity: ^ tree node 4.1, ^ max atoms power; Particles: Tier 3, Pent 25, Black spark, refine node 138
  };
  const chance = has(17) ? .01 * ue[8] : 0, mGain = chance >= 1 ? Math.floor(ue[14] * chance) : ue[14];
  return {
    m, N, has, nv, ms, pe, ue, sme, LS, gsb, tm, baseL, mergeRateL, vpConstL, costPar, goalL, ppL, rfpL, ppBL,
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
  const goldRateL = (opts.goldRateL ?? NEG) + (K.goldL - k0.goldL) * elemHooks(profile).goldPow * plagueMods(profile).goldPow * singMods(profile).goldPow * ptMods(profile).goldPow;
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
    const costL = polCostL(t, m.pol[t] || 0, k.tm.polCost);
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
//  vp / pp / rfp (minerals), est (only the luck/quality estimate), card (Tarot card effects), none (consumer not modelled)]
const ELEM_INFO = [
  [['+', 'Fire factor 1 exponent', 'gen'], ['^', 'mineral VP reward for attack ascension power', 'none'], ['×', 'Fire generation (attack level above 3,600)', 'gen'],
    ['×', 'relic 26 (quality donut)', 'est'], ['^', 'relic 31 (mineral spawn cost)', 'vp'], ['', 'a refine node effect', 'none'], ['×', 'Fire factor 2', 'gen'],
    ['×', 'Fire factor 1 (from wands)', 'gen'], ['×', 'first effect of every Wand card', 'card'], ['×', 'relic 45 (special mineral exp)', 'none'], ['', 'unlocks Fire factor 3', 'gen']],
  [['+', 'Earth factor 1 exponent', 'gen'], ['×', 'a refine node effect', 'none'], ['^', 'attack gold per kill', 'gold'], ['×', 'relic 32 (Polish points)', 'pp'],
    ['', 'a refine node effect', 'none'], ['^', 'relic 37 (global element multiplier)', 'gen'], ['×', 'Earth factor 2', 'gen'], ['×', 'Earth factor 1 (from pentacles)', 'gen'],
    ['×', 'first effect of every Pentacle card', 'card'], ['', 'unlocks Earth factor 3', 'gen']],
  [['+', 'Wind factor 1 exponent', 'gen'], ['÷', 'special mineral cost', 'none'], ['×', 'relic 25 (luck donut)', 'gen'], ['×', 'Wind generation (Polish points above 1.08e308)', 'gen'],
    ['^', 'relic 33 (refine points)', 'rfp'], ['', 'attack ascension power × relic 1', 'gold'], ['×', 'Wind factor 2', 'gen'], ['×', 'Wind factor 1 (from swords)', 'gen'],
    ['×', 'first effect of every Sword card', 'card'], ['×', 'relic 41 (special mineral effects)', 'none'], ['×', 'a refine node effect', 'none'], ['', 'unlocks Wind factor 3', 'gen']],
  [['×', 'zodiac luck, once per Water zodiac on a planet', 'gen'], ['×', 'a refine node effect', 'none'], ['×', 'relic 24 (game speed donut)', 'none'], ['×', 'relic 34 (rune speed)', 'none'],
    ['+', 'first node of every element (Fire ×0.06, Earth ×0.5, Wind ×0.3, Water ×0.01 of this)', 'gen'], ['×', 'a refine node effect', 'none'], ['×', 'Water factor 2', 'gen'], ['×', 'Water factor 1 (from cups)', 'gen'],
    ['×', 'first effect of every Cup card', 'card'], ['×', 'global element multiplier', 'gen'], ['', 'unlocks Water factor 3', 'gen']]];
const ELEM_LAST = [10, 9, 11, 10];
const ELEM_HOOKS = { gold: [[1, 2], [2, 5]], vp: [[0, 4]], pp: [[1, 3]], rfp: [[2, 4]] };
function elementsFromSave(save) {
  const e = save.elements || {}, inf = save.infinity || {};
  return {
    amountL: ELEM_SAVE.map(([k]) => bigL((e[k] || {}).amount)),
    cur: enumIdx(e.curGeneratingElement, ELEMENTS),   // -1: none
    nodes: ELEM_SAVE.map(([, k], t) => ELEM_COSTL[t].map((_, i) => !!(((e[k] || {})[i]) || {}).bought)),
    infsL: bigL(inf.infs), prestigeExp: Number((save.prestigeExp || [])[0]) || 1,
    cutL: num0((save.singularity || {}).singularity) >= 1 && !!(((save.singularity || {}).singMilestonesAtoms || [])[3] || {}).reached ? 300 : 0   // atoms milestone 4: last node ÷1e300
  };
}
const elemCostL = (E, t, i) => ELEM_COSTL[t][i] - (i === ELEM_LAST[t] && E.cutL ? E.cutL : 0);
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
  const ach = n => (p.achList || []).includes(n), rl = relicEffects(p.attacks || { relics: [] }, ach), tm = tarotMods(p);
  let w4 = lg(3, 1e6); if (w4 > 10) w4 *= (w4 / 10) ** .25;
  const first = (b, r58, wt) => (b + (RN(58) ? r58 : 0) + (B(3, 4) ? wt * w4 : 0)) * tm.node0Mul;   // Ten of Wands
  const node6 = t => { let v = Math.max(400, xL[t]) / 400; for (const [a, q] of t === 0 ? [[2, .3], [3, .125], [5, .03]] : [[2, .32], [3, .16], [5, .025]]) v = capv(v, a, q); return v; };
  const k93 = RN(93) ? .5 : 1;
  const lvl = (p.attacks || {}).level || 0, ppL = (p.minerals || {}).ppL ?? NEG;
  let r38 = 1 + .1 * rl.x(38); if (r38 >= 2.5) r38 = 2.5 * (r38 / 2.5) ** .05;
  let w10 = lg1(2) / 50000 + 1; for (const [a, q] of [[1.1, .5], [1.25, .2], [1.5, .04], [2, .01]]) w10 = sc(w10, a, q);
  let w9L = lAdd(0, .025 * xL[3]); if (w9L > 1e4) w9L = 1e4 + (w9L - 1e4) * .01;
  let v6w = Math.max(300, lg1(3)) / 300; for (const [a, q] of [[2, .25], [3, .1], [5, .025]]) v6w = sc(v6w, a, q);
  const e4 = t => { let l = lg(t, 1e6); if (l > 10) l *= (l / 10) ** .25; return l; };
  const eff = [
    [first(.25, .25, .06), sc(sc(sc(lg1(0) / 50 + 1, 10, .5 ** k93), 25, .25 ** k93), 100, .1 ** k93), (lvl > 3600 ? 1 + (lvl - 3600) ** 2 / 100 : 1) ** tm.fire2Pow,
      sc(sc(lg(0, 20) / 30 + 1, 3, .2), 4, .1), sc(lg(0, 1e6) / 100 + 1, 2, .16), lg1(0) / 100, node6(0), 10 ** tm.n7L[0], lg1(0) / 1000 + 1, 1 + lg1(0) ** .1, 1],
    [first(2, 1.5, .5), lg(1, 5) / 40 + 1, sc(lg(1, 20) / 100 + 1, 1.5, .1), sc(sc(lg(1, 1e6) / 100 + 1, 2, .16), 4, .1), e4(1) / 10,
      sc(lg1(1) / 100 + 1, 500, .25), node6(1), 10 ** tm.n7L[1], lg1(1) / 1000 + 1, 1],
    [first(3, 1.2, .3) * (rl.owned(38) ? r38 : 1), lg(2, 10) / 10 + 1, sc(sc(lg(2, 100) * .125 + 1, 3, .2), 4, .1),
      ppL > L(1.08) + 308 ? 1 + (lAdd(ppL, 0) - 308) ** 2 / 100 : 1, sc(lg(2, 1e6) / 100 + 1, 2, .16), 1, node6(2), 10 ** tm.n7L[2], lg1(2) / 1000 + 1, 1 + lg1(2) ** .125, w10, 1],
    [first(1.1, .01, .01) ** tm.water0Pow, lg(3, 50) / 2.5 + 1, sc(sc(lg(3, 300) / 50 + 1, 3, .2), 4, .1), sc(sc(lg(3, 1e6) / 100 + 1, 2, .16), 4, .1), w4, 2, v6w, 10 ** tm.n7L[3],
      lg1(3) / 1000 + 1, w9L < 300 ? 10 ** w9L : Infinity, 1]];
  return { B, eff, w9L, xL, RN, rl, ach, tm, n7L: tm.n7L, on: (t, i) => B(t, i) ? eff[t][i] : 1 };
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
  const n = elemNodes(p, E), { B, eff, RN, rl, ach, tm } = n, U = unityLayer(p), mm = p.minerals || null, sg = singMods(p);
  const k = mm ? mineralState(p, mm) : null, sac = (mm && mm.sacri) || [];
  const sacE2 = (t, f) => { let l = sac[t] || 0; if (l < 27) return 1; if (l > 45) l = (l / 45) ** .25 * 45; return f(l); };
  // zodiac luck and base quality as the Unity code builds them (log10); later-stage terms are left out
  const donut = (i, b, r) => L(1 + (((p.unity || {}).donuts || [])[i] || 0) * b) * r;   // (1 + level·b)^(relic 24/25/26)
  const r24 = rl.owned(24) ? (1 + .02 * rl.x(24)) * n.on(2, 2) : 1, r25 = rl.owned(25) ? (1 + .03 * rl.x(25)) * n.on(0, 3) : 1;
  const waterZ = ((p.unity || {}).equipped || []).filter(z => z.sign >= 0 && z.sign % 4 === 3).length;
  let luckL = L(1 + U.add(22)) + L(U.P[1]) + donut(1, .02, r24) + (rl.owned(3) ? L(rl.R[3]) : 0) + (U.trials.MT[0].completed ? L(1.337) : 0) + (ach(235) ? L(1.01) : 0) +
    (k ? L(k.ue[4]) + (k.ms[1][1] ? LOG2 : 0) + L(k.sme[3]) : 0) + (B(3, 0) ? waterZ * L(eff[3][0]) : 0);
  const pink = sacE2(3, l => 1 + .03 * (l - 26)); if (pink >= 1) luckL *= pink;
  luckL *= tm.luckPow * sg.luckPow;   // Pentacle upgrade 5, Temperance passive, Singularity luck effects
  const pt = ptMods(p);
  if (rl.owned(69)) luckL *= 1 + .004 * pt.r69Mul * rl.x(69);   // relic 70 (stronger with Pent 2)
  luckL *= pt.luckPow;   // Particles: Rank 14, Tetr 1, Green spark
  let qL = U.zsL(23) + L(U.P[0]) + donut(2, .03, r25) + (rl.owned(1) ? L(rl.R[1]) : 0) + (U.trials.ET[0].completed ? L(1.4) : 0) + (ach(172) ? L(1.1) : 0) +
    (ach(202) ? L(1.6) : 0) + (ach(206) ? L(1.06969) : 0) + (k ? L(k.ue[5]) + L(k.sme[3]) : 0);
  qL *= tm.qualPow;   // Ace of Cups, Temperance passive
  if (qL > 1000) qL = 999 + (qL - 999) * (1000 / qL) ** .75;
  if (qL > 1e4) qL = 9999 + (qL - 9999) * (1e4 / qL) ** .85;
  // factors (log10 for 1 and 2, plain for 3)
  const r47 = rl.owned(47) ? 1 + rl.x(47) : 1;
  let lu = luckL; if (lu > 20) lu = (lu - 20) * .3 + 20;
  const pw = t => [2, 3, 5, 0][t] + (B(t, 0) ? eff[t][0] : 0);
  const M = sg.f1M;   // atoms milestone 3: factor 1 exponent ×3
  const f1 = [pw(0) * M * (ll(core.scoreL) - 12), pw(1) * M * (ll(core.infsL) - 2) + 7, pw(2) * M * (ll(core.eters > 0 ? L(core.eters) : NEG) - 2) + L(5e6) + (RN(61) ? 1 : 0),
    2 * r47 * M * (lAdd(lu, 0) - 15)].map((v, t) => v * tm.f1Pow[t]);   // Ace to Five of Wands
  // refine node 75 adds to the base: amount unknown, left out. Tarot upgrades 2 and 3 of the element's suit, Wand artifact part 9 (Water)
  const P = t => ([10, 3, 10, 20][t] + tm.f2Add[t]) * tm.f2Mul[t] * n.on(t, 6);
  const f2 = [lAdd(P(0) * (L(core.expon + 1) - 6), 0), lAdd(P(1) * (L(core.genExp + 1) - 10), 0), P(2) * L(Math.max(301, core.sn) - 300),
    P(3) * L(Math.max(101, qL) - 100)];
  const f3 = [1 + Math.max(0, core.ascL) / 1e4, 1 + Math.log2(lAdd(core.IPL, 0) + 1) / 1000, 1 + L(lAdd(core.EPL, 0) + 1) / 100, core.ach29 ** .3]
    .map((v, t) => { for (const [a, q] of [[1.1, .4], [1.25, .3], [1.5, .2], [2, .1]]) v = sc(v, a, q); return sc((v * sg.f3Mul[t]) ** tm.f3Pow, 20, .01); });   // Singular zodiacs, Cup artifact part 3
  const soft = x => { for (const [T, q] of [[L(1.8) + 308, .05], [2048, .025], [1e5, .005], [5e5, .0025]]) if (x >= T) x = T + (x - T) * q;
    if (x >= 1e6) x = 1e6 * (x / 1e6) ** .4; if (x >= 1e7) x = 1e7 * (x / 1e7) ** .025; return x; };
  // global multiplier
  const r36 = rl.owned(36) ? L(1 + .1 * rl.x(36)) * n.on(1, 5) * tm.r36Pow * (RN(75) ? 1.5 : 1) : 0;   // Two of Cups
  let gL = -10 + (RN(56) ? 1 : 0) + r36 + (RN(59) ? Math.min(30, RN(59)) * LOG2 : 0) + (B(3, 9) ? n.w9L : 0);
  const blue = sacE2(1, l => 1 + .05 * (l - 26) ** 1.2); if (blue >= 1 && gL >= 0) gL *= blue;
  if (gL >= 1e6) gL = 1e6 * (gL / 1e6) ** .4;
  gL += tm.magicianL;   // Magician passive
  // local speed: time-flux speed × mineral local speed bonus ^ 0.05 (× orange sacrifice)
  const orange = sacE2(5, l => 1.1 + (l - 27) / 25), lsPow = (.05 + tm.elemLsAdd) * (orange >= 1 ? orange : 1);   // Eight of Wands
  const lsL = L(p.gameSpeed || 1) + (k ? L(k.LS / (p.gameSpeed || 1)) * lsPow : 0);
  const r35 = rl.owned(35) ? L(1 + .2 * rl.x(35)) * tm.r35Pow * (RN(86) ? 3 : 1) : 0;   // Three of Pentacles
  const els = ELEMENTS.map((_, t) => {
    // Kings multiply factor 1 of every element; factor 2 needs the King of the element's suit
    let a = soft(f1[t]) + tm.kingL + (B(t, 7) ? n.n7L[t] : 0), b = soft(f2[t]);
    if (sg.f12Pow !== 1) { a *= sg.f12Pow; b *= sg.f12Pow; }   // after the first Singularity: ^0.001 until progression milestone 2
    const f3On = B(t, ELEM_LAST[t]), f2On = tm.f2On[t];
    let g = f2On ? a + b : a;
    if (f3On) g *= f3[t];
    g += gL;
    if (t === 0 && B(0, 2)) g += L(eff[0][2]);
    if (t === 2 && B(2, 3)) g += L(eff[2][3]);
    if (RN(86) || t === 1) g += r35;
    return { f1L: a, f2L: b, f2On, f3: f3[t], f3On, genL: g, rateL: g + lsL };
  });
  return { unlocked: RN(54) > 0, els, globalL: gL, lsL, luckL, qualityL: qL, nodes: n, core, waterZ };
}
const elemSpend = (E, t, i) => ({ ...E, amountL: E.amountL.map((a, j) => j === t ? lSub(a, elemCostL(E, t, i)) : a), nodes: E.nodes.map((tr, j) => j === t ? tr.map((b, q) => b || q === i) : tr) });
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
    ELEMENTS.forEach((_, t) => { if (only === undefined || only === t) ELEM_COSTL[t].forEach((_, i) => { const c = elemCostL(Eb, t, i); if (elemAvail(Eb, t, i)) out.push({ t, i, costL: c, afford: Eb.amountL[t] >= c }); }); });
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

// ---------------------------------------------------------------- Tarot (Unity layer, unlocked by refine node 70)
const SUITS = ['Sword', 'Wand', 'Pentacle', 'Cup', 'Arcana'];
const SUIT_SAVE = ['suitSword', 'suitWand', 'suitPentacle', 'suitCup', 'suitArcan'];
const SUIT_RES = ['swords', 'wands', 'pentacles', 'cups'];
const SUIT_ELEM = [2, 0, 1, 3], ELEM_SUIT_IDX = [1, 2, 0, 3];   // Sword-Wind, Wand-Fire, Pentacle-Earth, Cup-Water
const CARD_NAMES = ['Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Page', 'Knight', 'Queen', 'King'];
const ARCANA = ['The Fool', 'The Magician', 'The High Priestess', 'The Empress', 'The Emperor', 'The Hierophant', 'The Lovers', 'The Chariot', 'Justice',
  'The Hermit', 'Wheel of Fortune', 'Strength', 'The Hanged Man', 'Death', 'Temperance', 'The Devil', 'The Tower', 'The Star', 'The Moon', 'The Sun', 'Judgement', 'The World'];
const DEVIL_DEBUFFS = ['None', 'ShadowSelf', 'Attachment', 'Addiction', 'Restriction', 'SecretGarden'];
// effect 2 of ids 0-11: k·x, 'p10' = 10^x, 'p2' = 2^x; Queens 0.1·√x, Kings 1000^x
const CARD_E2 = [[1000, .05, .02, 20, 100, 25, 2, 2, 10, .03, .1, .1], [.05, .05, .03, .07, .01, .3, 1, .05, .5, .1, .1, .1],
  [.025, 'p10', .5, .02, .2, .01, .1, .1, .05, .5, .1, .2], [.02, .5, 'p2', 10, .25, 20, .01, 1, .1, .2, .1, .01]];
// [how effect 2 applies, what it changes, where the calculator uses it: atk, min, elem, core (Eternity tabs), card (other tarot cards), est (zodiac
//  luck/quality estimate), none (consumer not modelled)]
const CARD_USE = [
  [['^', 'attack mult gain from VP', 'none'], ['^', 'attack ascension power from VP', 'none'], ['^', 'attack prestige multiplier', 'none'], ['^', 'relic 3 (damage per zodiac level)', 'atk'],
    ['×', 'relic 13 (score to damage power)', 'atk'], ['×', 'relic 20 (relics 16 and 18)', 'atk'], ['×', 'refine node 4', 'none'], ['^', 'Polish Sword (VP gain)', 'min'],
    ['×', 'Dilation Tree Middle-2 (passive Eternities)', 'core'], ['+', 'attack exponent', 'atk'], ['×', 'Ace to Ten of Swords (both effects)', 'card'], ['×', 'common exponent', 'core'],
    ['×', 'achievement 232 reward', 'none'], ['×', 'factor 1 of every element; opens Wind factor 2', 'elem']],
  [['^', 'Fire factor 1', 'elem'], ['^', 'Earth factor 1', 'elem'], ['^', 'Wind factor 1', 'elem'], ['^', 'Water factor 1', 'elem'], ['^', 'factor 1 of every element', 'elem'],
    ['^', 'Fire node 3 (Fire generation)', 'elem'], ['^', 'Water node 1 (zodiac luck)', 'est'], ['+', 'Elements local speed power', 'elem'], ['', 'Infinity upgrade (2;1)', 'none'],
    ['×', 'first node of every element', 'elem'], ['×', 'Ace to Ten of Wands (both effects)', 'card'], ['÷', 'arcana cooldowns', 'card'], ['×', 'achievement 230 reward', 'none'],
    ['×', 'factor 1 of every element; opens Fire factor 2', 'elem']],
  [['^', 'attack gold per kill', 'atk'], ['×', 'zodiac sell price', 'none'], ['^', 'relic 36 (Earth generation)', 'elem'], ['^', 'luck donut', 'none'], ['^', 'zodiac sacrifice power', 'none'],
    ['×', 'relic 28 (merge exp)', 'min'], ['', 'weaker relic 31 softcap (mineral cost)', 'min'], ['', 'weaker mineral cost scaling above level 300', 'min'], ['×', 'relic 17 (gold per kill power)', 'atk'],
    ['×', 'Eight of Pentacles', 'card'], ['×', 'Ace to Ten of Pentacles (Two: ^)', 'card'], ['×', 'relic 41 (special mineral effects)', 'none'], ['×', 'achievement 231 reward', 'none'],
    ['×', 'factor 1 of every element; opens Earth factor 2', 'elem']],
  [['^', 'zodiac quality', 'est'], ['^', 'relic 37 (global element multiplier)', 'elem'], ['×', 'relic 33 (refine points)', 'min'], ['^', 'relic 14 (mineral cost)', 'min'],
    ['×', 'refine node 16', 'none'], ['^', 'Polish Spear (attack gold)', 'min'], ['×', 'refine node 52', 'none'], ['×', 'rune generation', 'none'],
    ['×', 'Infinity upgrade (2;1) exponent bonus; root of the mineral cost', 'core'], ['', 'weaker Polish cost scaling above level 100', 'min'], ['×', 'Ace to Ten of Cups (Three: ^)', 'card'],
    ['+', 'special mineral units per level (2 + this)', 'min'], ['×', 'achievement 233 reward', 'none'], ['×', 'factor 1 of every element; opens Water factor 2', 'elem']]];
// arcana: [active effect, passive effect once its challenge is done, used by the calculator ('min', 'elem', 'atk', 'est', 'card', 'none')]
const ARC_USE = [['spawns a Black gem of this level', 'Black gem effect ×', 'none'], ['adds this many seconds of the generating element', 'global element multiplier ×', 'elem'],
  ['refine node 1 × while active', 'refine node 1 ^', 'none'], ['zodiac sell price × (peaks halfway)', 'zodiac sell price ×', 'none'],
  ['mineral cost ^(1 − this) (peaks halfway)', 'mineral cost ^(1 − this); highest spawn level × second value', 'min'], ['+levels to every common mineral', 'highest spawn level +', 'min'],
  ['relic 28 ×(1 + this) (peaks halfway)', 'relic 28 ×', 'min'], ['lowers the special mineral spawn count', 'lowers the spawn count by this per second', 'none'],
  ['keeps the special mineral cost at its base for this long', 'special mineral cost at base', 'none'], ['every arcana ×this while active', 'every arcana ×', 'card'],
  ['wins or loses this many draws', 'chance to shorten an artifact cooldown on Flush', 'card'], ['attack exponent + (peaks halfway)', 'attack exponent + (with refine node 92)', 'atk'],
  ['+polish levels while active', 'polish effective levels +', 'min'], ['one Refine gives ×this refine points', 'refine points ×', 'none'],
  ['copies of the Fortune zodiac', 'zodiac luck and quality ^', 'est'], ['66%: Devil power +this (else a debuff)', 'Devil power + this per second', 'card'],
  ['destroys a special mineral for SMP exp', 'SMP exp and sacrifice dust ×', 'none'], ['zodiac luck × stars^this while active', 'luck and quality donuts', 'none'],
  ['Moon zodiac quality ×this', 'luck and quality donut base ×', 'none'], ['+copies to random owned cards', 'spark mastery ×', 'none'],
  ['sets every resource to avg + avg^this', '—', 'none'], ['shortens every arcana cooldown by this many seconds', '—', 'none']];
const REG_REWARD = [[2, 2, 2, 2], [1.6, 1.6, 1.6, 1.6], [2, 2, 2, 1.3], [2.5, 2, 1.5, 1.2], [2.5, 2, 1.5, 3], [2, 3, 2, 3], [1.6, 1.4, 1.2, 2], [2, 1.1, 1.25, 2],
  [3, 1.1, 1.1, 2], [1.1, 1.5, 1.4, 1.25], [1.1, 1.1, 1.1, 1.1], [1.15, 1.15, 1.15, 1.15], [1.1, 1.1, 1.1, 1.1], [2, 2, 2, 2]];
const ARCAN_REWARD = [1.1, 1.2, 1.25, 1.25, 1.3, 1.2, 1.2, 1.1, 1.25, 1.1, 1.05, 1.15, 1.2, 1.25, 1.1, 1.25, 1.2, 1.1, 1.1, 1.2, 1.15, 1.5];
// challenge goals (log10) and what they measure
const gl = v => typeof v === 'string' ? Number(v.slice(1)) : L(v);
const CHAL_GOAL = [[1500, 400, 200, 2000, 2026, 2240, 2525, 7350, 850, 3200, 2500, 2560, 3250, 5005].map(gl),
  ['e20', 'e9', 100, 'e4600', 'e5000', 100, 2.5e10, 'e16', 'e765', 'e40', 'e2026', 'e268', 'e3000', 'e2026'].map(gl),
  [640, 425, 1000, 1125, 'e20', 167, 105, 1640, 270, 560, 420, 1000, 700, 'e200'].map(gl),
  [90, 4, 9, 11, 10, 808, 12, 5, 25, 65, 100, 625, 6, 67].map(gl),
  [20, 'e5000', 200, 67, 1333, 1380, 250, 40, 111111, 'e1000', 10, 2000, 5e9, 83.333333, 1, 10, 20000, 2, 'e1000', 'e9', null, null].map(v => v === null ? null : gl(v))];
const CHAL_RARITY = { 1: 1, 2: 1, 3: 1, 6: 1, 7: 1 };   // Cup challenges whose goal is a zodiac rarity
const CHAL_METRIC = [id => id === 13 ? 'attack level at Singularity' : 'attack level',
  id => ['Water', 'lowest element', 'lowest element', 'Fire', 'Wind', 'lowest element', 'lowest element', 'lowest element'][id] || (id === 13 ? 'Fire at Singularity' : 'product of the four elements'),
  id => id === 4 ? 'VP' : id === 13 ? 'VP at Singularity' : 'best mineral level this run',
  id => CHAL_RARITY[id] ? 'rarity of a united zodiac' : id === 13 ? 'next zodiac level at Singularity' : 'level of a united zodiac',
  id => ['level of a destroyed Black gem', 'every element', 'best mineral level', 'sell a zodiac for exactly 67 astrodust', 'best mineral level', 'best mineral level', 'merge level',
    'sacrifice level of every gem', 'special mineral spawn count', 'every tarot resource', 'Wheel wins in a row', 'attack level', 'mineral local speed', 'Death timing score',
    'Temperance zodiac layout', 'chads caught', 'Tower roll (needs 20,000 Universe infected)', 'Singularity with an Uncommon Singular zodiac', 'atoms at Singularity', 'spark mastery', 'not in the game yet', 'not in the game yet'][id]];
// artifacts: part unlock thresholds (golden resources), part base costs and effect coefficients (1 + k·level; 'lp' = LOGPOW, 'cup3' special)
const ART_MAX = [8, 11, 9, 10];
const ART_TH = [[1, 8, 20, 100, 500, 2500, 5e4, 1e6], [1, 8, 20, 100, 500, 2500, 18000, 45000, 120000, 6e5, 1.8e6], [1, 8, 20, 100, 500, 2500, 30000, 2e5, 1.25e6],
  [1, 8, 20, 100, 500, 2500, 25000, 90000, 4e5, 1.5e6]];
const ART_BASE = [[5, 20, 80, 400, 1600, 8000, 180000, 5e6], [5, 20, 80, 400, 1600, 8000, 60000, 150000, 450000, 3e6, 8e6], [5, 20, 80, 400, 1600, 8000, 125000, 8e5, 5e6],
  [5, 20, 80, 400, 1600, 8000, 75000, 3e5, 1.5e6, 6.7e6]];
const ART_K = [null, [.01, .01, .01, .01], [.01, 1000, .02, .02], [.2, .1, .01, 'cup3'], [.25, .25, .25, .25], [.01, .01, .01, .01], 'lp', [.25, .02, 4, .025], [0, .05, .5, .02], [0, .5, 0, .001], [0, 1, 0, 0]];
const ART_NAMES = [['Glass Surface', 'Silver Backing', 'Obsidian Frame', 'Focal Point', 'Light Refractors', 'Truth Facets', 'Memory Crystal', 'Perception Lens'],
  ['Ramus', 'Mandible', 'Teeth', 'Maxilla', 'Nasal Bone', 'Infraorbitals', 'Zygomatics', 'Frontal Bone', 'Parietal Bone', 'Temporal Bone', 'Occipital Bone'],
  ['Abundance Gears', 'Manifestation Pistons', 'Fortune Cogs', 'Stability Foundation', 'Growth Chambers', 'Wealth Circulation System', 'Value Assessors', 'Legacy Encoders', 'Reality Anchors'],
  ['Heart Chamber', 'Empathy Valves', 'Sorrow Filters', 'Joy Reservoir', 'Memory Liquid', 'Connection Handles', 'Authenticity Glaze', 'Inner Reflection Surface', 'Vulnerability Aperture', 'Trauma Alchemizer']];
const ART_USE = [['sacrifice dust ×', 'relic 24 (game speed donut) ×', 'relic 56 ×', 'relic 13 (score to damage) ×', 'relic 2 (zodiac quality) ^', 'relic 21 ×', 'LOGPOW in challenges', 'plague spread ×'],
  ['sacrifice dust ×', 'relic 25 (luck donut) ×', 'relic 8 ^', 'relic 14 (mineral cost) ^', 'relic 2 (zodiac quality) ^', 'refine node 7', 'LOGPOW in challenges', 'relic 52 ×', 'The Hermit ×; Water factor 2 power × (with part 10)', 'opens the Water factor 2 bonus', 'PlP per PlG ×'],
  ['sacrifice dust ×', 'relic 26 (quality donut) ×', 'Polish Spear ^', 'Hierophant challenge reward ×', 'relic 2 (zodiac quality) ^', 'yellow special minerals ×', 'LOGPOW in challenges', 'Earth node 2 ^', 'VE on ER dissolve'],
  ['sacrifice dust ×', 'relic 27 (zodiac exp donut) ×', 'element factor 3 ^', 'relic 2 (zodiac quality) ^', 'relic 2 (zodiac quality) ^', 'Polish Spear ^', 'LOGPOW in challenges', 'polish enhance ×', 'relic 32 (PP) ×', 'Singularity ×']];
const ART_SC1 = [[1.05, .6], [1.1, .4], [1.2, .25], [1.25, .2], [1.333, .1666], [1.5, .15], [1.8, .08], [2, .01]], ART_SC2 = [[1.5, .4444444], [2, .25], [3, .111111]];
const UPG_N = [9, 9, 11, 9];
const UPG_INFO = ['Tarot local speed power +', 'element factor 2 power ×', 'element factor 2 base +', 'max level of upgrades 1-4 +', ['refine node 1 ^', 'refine node 16 ^', 'zodiac luck ^', 'relic 46 softcap +'],
  ['Two of Swords ×', 'relic 41 ^', 'sacrifice dust ×', 'sacrifice dust ×'], 'challenge suit reward ^', 'artifact local speed power +', 'max level of upgrades 5-8 +', 'artifact cooldown ÷, golden gain ×', 'passive golden resources'];
const TM0 = { on: false, expMult: 1, sdu2: 1, mid2: 1, r2Pow: 1, r12Mul: 1, r13Pow: 1, r16Mul: 1, r19Mul: 1, r20Mul: 1, atkExp: 0, goldPow: 1, r27Mul: 1, r30p: 1, r31Mul: 1, r32Mul: 1,
  polPow: [1, 1, 1, 1, 1], hanged: 0, polCost: 1, smmf: 0, yellow: 1, cost300: 1, costRoot: 1, empCost: 1, hiero: 0, maxLvMul: 1, f1Pow: [1, 1, 1, 1], kingL: 0, f2On: [false, false, false, false],
  f2Add: [0, 0, 0, 0], f2Mul: [1, 1, 1, 1], f3Pow: 1, node0Mul: 1, water0Pow: 1, fire2Pow: 1, n7L: [0, 0, 0, 0], elemLsAdd: 0, magicianL: 0, r35Pow: 1, r36Pow: 1, luckPow: 1, qualPow: 1 };
const num0 = v => { const x = bigN(v); return Number.isFinite(x) ? x : 0; };
function tarotFromSave(save) {
  const t = save.tarot || {}, ch = t.challenges || {}, mi = save.minerals || {};
  const signed = v => { const n = Number(v); return Number.isFinite(n) ? n : num0(v); };
  const list = (o, k, n, f) => Array.from({ length: n }, (_, i) => f(((o || {})[k] || [])[i] || {}));
  const sk = s => s < 4 ? 14 : 22;
  const arts = t.artifacts || {};
  return {
    lv: SUIT_SAVE.map((k, s) => list((t.cards || {})[k], 'cards', sk(s), c => num0(c.level))),
    at: list((t.cards || {}).suitArcan, 'cards', 22, c => num0(c.activeTime)), cd: list((t.cards || {}).suitArcan, 'cards', 22, c => num0(c.cooldownTime)),
    upg: SUIT_SAVE.slice(0, 4).map((k, s) => list((t.upgrades || {})[k], 'upgrades', UPG_N[s], u => num0(u.level))),
    chal: SUIT_SAVE.map((k, s) => list(ch[k], 'challenges', sk(s), c => ({ in: !!c.inChallenge, done: !!c.complete, bestL: bigL(c.maxScore) }))),
    counters: Object.fromEntries(['magicianUses', 'bestRarityCup4Value', 'emperorGrowth', 'unitiesMade', 'bestQLog', 'hieroUses', 'wheelLoses', 'bestLevel13'].map(k => [k, num0(ch[k])])),
    art: SUITS.slice(0, 4).map((n, s) => { const a = arts[n] || arts[s] || {}; return { level: Number(a.level) || 0, cd: num0(a.cooldown), parts: list(a, 'parts', ART_MAX[s], q => num0(q.level) || 1) }; }),
    resL: SUIT_RES.map(k => bigL(t[k])), goldL: ['goldSwords', 'goldWands', 'goldPentacles', 'goldCups'].map(k => bigL(t[k])),
    draws: signed(t.draws), totalCards: num0(t.totalCards), devil: num0(t.devilCardPower) || 1,
    debuff: Math.max(0, enumIdx(t.devilDebuff, DEVIL_DEBUFFS)), debuffCd: num0(t.devilDebuffCooldown), wheelWins: num0(t.wheelWinsInARow),
    blackBase: num0((((mi.smpUpgrades || {}).Black) || {}).baseLevel) || 1, singularity: num0((save.singularity || {}).singularity), stars: num0((save.infinity || {}).stars)
  };
}
// log10 values come back as null from localStorage
const tNormed = new WeakMap();
function tNorm(T) {
  if (!T || !T.resL || tNormed.has(T)) return T;
  if (T.resL.every(v => v !== null) && T.goldL.every(v => v !== null) && T.chal.every(a => a.every(c => c.bestL !== null))) { tNormed.set(T, true); return T; }
  const N = { ...T, resL: T.resL.map(v => v ?? NEG), goldL: T.goldL.map(v => v ?? NEG), chal: T.chal.map(a => a.map(c => ({ ...c, bestL: c.bestL ?? NEG }))) };
  tNormed.set(T, N); tNormed.set(N, true);
  return N;
}
const tN = T => { const v = tNormed.get(T); return v && v !== true ? v : tNorm(T); };
const xLevel = lv => { let x = lv >= .9999 ? L(lv) + 1 : 0; for (const T of [6, 9, 10, 12]) if (x > T) x = T * (x / T) ** { 6: .1, 9: .08, 10: .06, 12: .05 }[T]; return x; };
const chanceOld = n => n < 6 ? .1 * n : n < 11 ? .5 + .08 * (n - 5) : Math.min(1, .9 + .025 * (n - 10));
const leadRun = a => { let i = 0; while (i < a.length && a[i] > 0) i++; return i; };
const scList = (v, list) => { for (const [T, q] of list) if (v > T) v = T * (v / T) ** q; return v; };
const fCost = (lv, q) => lv >= 2 ? lv ** q : lv;
// one tarot upgrade: max level, level needed on the previous one, effect at a level, log10 cost of level lv → lv + 1
function tarotUpg(T, s, i, p) {
  T = tN(T);
  const U = T.upg[s], RN = k => (((p || {}).minerals || {}).nodes || [])[k] || 0;
  const max = [1 + U[3], 1 + U[3], 1 + U[3], Math.min(49, 1 + U[3]), 3 + 2 * U[8], 2 + 2 * U[8], 2 + 2 * U[8], 1 + 2 * U[8], 3, 10, 5][i];
  const req = [0, 1, 1, 1, 4, 2, 2, 2, 1, 1, 5][i];
  const d = [1, 1, 2, L(8)][s], rl = lAdd(T.resL[s], 0);
  const eff = L2 => {
    switch (i) {
      case 0: return .01 * L2 ** .25;
      case 1: return 1 + L2 * (s === 3 ? .1 : .04) * (RN(73) ? 1.5 : 1);
      case 2: return .1 * Math.sqrt(L2) * rl / d;
      case 3: return L2;
      case 4: return !L2 && s < 3 ? 1 : [1000 * 1.1 ** (L2 - 1), 1000 * 1.05 ** (L2 - 1), 1.4 + .1 * (L2 - 1), L2][s];
      case 5: return !L2 ? 1 : [1 + .5 * L2, 1 + .5 * L2, 20 ** L2, 100 ** L2][s];
      case 6: return 1 + L2;
      case 7: { const e = .005 * L2; return e > .01 ? .01 * (e / .01) ** .4 : e; }
      case 8: return 2 * L2;
      case 9: return 1.25 ** L2;
      default: return 100 * L2 * 2 ** L2;
    }
  };
  const costL = lv => {
    switch (i) {
      case 0: return 6 + 9 * lv; case 1: return 9 + 11 * lv; case 2: return 12 + 13 * lv; case 3: return 15 + 15 * fCost(lv, 2);
      case 4: { const [b, inc, q] = [[200, 50, 1.75], [210, 60, 1.8], [240, 40, 1.8], [250, 50, 1.8]][s]; return b + inc * fCost(lv, q); }
      case 5: { const [b, inc, q] = [[300, 100, 1.75], [320, 80, 1.8], [333, 67, 1.666], [360, 90, 1.6]][s]; return b + inc * fCost(lv, q); }
      case 6: return 500 + 140 * fCost(lv, 2.25);
      case 7: { const [b, inc, q] = [[1200, 600, 1.4], [1300, 500, 1.6], [1400, 400, 1.8], [1500, 300, 2]][s]; return b + inc * fCost(lv, q); }
      case 8: return 2000 + 2000 * fCost(lv, 3);
      case 9: return 11000 + 1000 * lv;
      default: return 16500 + 3500 * lv;
    }
  };
  const lv = U[i];
  return { lv, max, req, open: i === 0 || Math.round(U[i - 1]) >= req, maxed: lv >= max, eff: eff(lv), effNext: eff(lv + 1), costL: costL(lv), effAt: eff, costAt: costL };
}
function artPartEff(s, i, lv) {
  const k = ART_K[i];
  if (i === 0) return 10000 ** lv;
  if (k === 'lp') return lv > 0 ? .09 + .9 * lv / (lv + 89) : 0;
  if (k[s] === 'cup3') { const x = lv > 2 ? 2 * (lv / 2) ** .5 : lv; let e = 100 ** x; if (e > 100) e = 100 * (e / 100) ** .04; return e; }
  return 1 + k[s] * lv;
}
// log10 golden resources needed to raise a part from level lv to lv + 1 (golden resources are not spent)
const artPartCostL = (s, i, lv) => { const x = lv - 1, e = x >= 3 && x < 20 ? 1 + .0075 * x : 1.15 + .0025 * (x - 20); return L(ART_BASE[s][i]) + x ** e * LOG2; };
// Artifacts: parts, suit-wide boosts, flush timer and penalty
function artState(T, p) {
  const RN = k => (((p || {}).minerals || {}).nodes || [])[k] || 0, on = RN(98) > 0;
  const pen9 = T.upg[2][9];
  return { on, arts: T.art.map((a, s) => {
    const level = Math.min(a.level, ART_MAX[s]), unl = a.parts.map((_, i) => i < level), pe = a.parts.map((lv, i) => unl[i] ? artPartEff(s, i, lv) : 1);
    const tot = a.parts.reduce((x, lv, i) => x + (unl[i] ? lv : 0), 0);
    let mc = 36000; if (RN(99)) mc -= 3600 * RN(99); if (RN(106)) mc /= 2; if (RN(117)) mc /= 2; if (pen9) mc /= 1.25 ** pen9;
    mc = Math.max(1, mc);
    const nerf = a.cd > 0 ? Math.max(0, Math.min(1, 1 - a.cd / mc)) : 1;
    return { level, unl, pe, tot, mc, nerf, cd: Math.min(a.cd, mc), E1: scList(1 + .01 * tot, ART_SC1), E2: scList(1 + .0125 * tot, ART_SC2), lp: unl[6] ? pe[6] : 0, parts: a.parts };
  }) };
}
const sacriE2 = (m, t, f) => { let l = ((m || {}).sacri || [])[t] || 0; if (l < 27) return 1; if (l > 45) l = (l / 45) ** .25 * 45; return f(l); };
// Every card effect for the levels in T: x (effective level), effect 1 (log10 for the common suits) and effect 2, the arcana, artifacts,
// challenge rewards, and the values the other stages read (mods). Challenges are treated as not running.
function tarotCalc(p, T) {
  T = tN(T);
  const RN = k => (((p.minerals || {}).nodes) || [])[k] || 0, m = p.minerals || {};
  const achSet = p.achList ? new Set(p.achList) : null, ach = n => achSet ? achSet.has(n) : false;
  const rl = relicEffects(p.attacks || { relics: [] }, ach), A = artState(T, p), acePow = plagueMods(p).acePow;   // Plague: Ace ^ Max infected stat
  const unl = (s, id) => T.lv[s][id] > 0;
  // challenge rewards: per card, per suit (upgrade 7 of the suit raises it), total
  const done = T.chal.map(cs => cs.map(c => c.done)), nDone = done.map(cs => cs.filter(Boolean).length);
  const chalEff = done.map((cs, s) => cs.map((d, id) => !d ? 1 : s < 4 ? REG_REWARD[id][s] : (ARCAN_REWARD[id] || 1) * (id === 5 && A.on && A.arts[2].unl[3] ? A.arts[2].pe[3] : 1)));
  const suitEff = nDone.map((n, s) => s === 4 ? 1 + .04 * n : (1.1 + .01 * n) ** n).map((v, s) => s < 4 && T.upg[s][6] > 0 ? v ** (1 + T.upg[s][6]) : v);
  const totalDone = nDone.reduce((a, b) => a + b, 0);
  const x = T.lv.map((a, s) => a.map((lv, id) => {
    let v = xLevel(lv) * chalEff[s][id];
    if (s === 4) v *= suitEff[4];
    if (A.on && s < 4 && A.arts[s].tot > 0) v *= A.arts[s].E2;
    if (s === 4 && id === 9 && A.on && A.arts[1].unl[8]) v *= A.arts[1].pe[8];
    return v;
  }));
  // suit multipliers on effect 1: refine node 77 (×1.5, doubled by node 78), element node 9 of the suit's element, green sacrifice, relic 57
  const e8 = t => { if (!(((p.elements || {}).nodes || [])[t] || [])[8]) return 1; const a = ((p.elements || {}).amountL || [])[t] ?? NEG; return lAdd(a + (RN(90) ? 100 : 0), 0) / 1000 + 1; };
  const green = sacriE2(m, 2, l => 1 + .1 * (l - 26) ** 1.5);
  let r56 = 1.01 ** rl.x(56); for (const [T2, q] of [[100, .5], [1e6, .25], [1e10, .1], [1e100, .01]]) if (r56 > T2) r56 = T2 * (r56 / T2) ** q;
  const mSuit = [0, 1, 2, 3].map(s => (RN(76) ? 1.5 * (RN(77) ? 2 : 1) : 1) * e8(SUIT_ELEM[s]) * (green >= 1 ? green : 1) * (rl.owned(56) ? r56 : 1));
  const u5 = s => T.upg[s][5] > 0 ? tarotUpg(T, s, 5, p).eff : 1;
  const e2 = [], e1L = [], ace0L = [];
  for (let s = 0; s < 4; s++) {
    const xs = x[s], v = Array(14), page = () => unl(s, 10) ? 1 + v[10] : 1;
    for (const id of [10, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13]) {
      const k = CARD_E2[s][id], xx = xs[id];
      let e = id === 12 ? .1 * Math.sqrt(xx) : id === 13 ? 1000 ** xx : k === 'p10' ? 10 ** xx : k === 'p2' ? 2 ** xx : k * xx;
      if (s === 2 && id === 7 && unl(2, 9)) e *= 1 + v[9];
      if (id < 10 && unl(s, 10)) e = (s === 2 && id === 1) || (s === 3 && id === 2) ? e ** page() : e * page();
      if (s === 0 && id === 1) e *= u5(0);
      v[id] = e;
    }
    e2.push(v);
    // effect 1 (log10), from the King down: each card multiplies the one below it
    const w = Array(14), extra = L(T.devil) + L(mSuit[s]) + L(suitEff[s]);
    let ace0 = NEG;
    for (let id = 13; id >= 0; id--) {
      const lv = T.lv[s][id];
      let a = lv > 0 || id > 0 ? L(1 + .01 * lv) : NEG;
      if (a !== NEG) {
        if (id < 13 && unl(s, id + 1)) a += w[id + 1];
        if (id < 10 && unl(s, 10)) a += L(page());
        a += extra + L(chalEff[s][id]);
        if (s === 0 && id === 1) a += L(u5(0));
        if (A.on && A.arts[s].tot > 0) a *= A.arts[s].E1;
        if (id === 0) { a *= acePow; ace0 = a; if (A.on) a *= A.arts[s].nerf; }
      }
      w[id] = a;
    }
    e1L.push(w); ace0L.push(ace0);
  }
  // arcana
  const passive = id => unl(4, id) && done[4][id], xa = x[4], at = T.at || [];
  const arcOn = id => unl(4, id) && ((at[id] || 0) > 0 || passive(id));
  let H = arcOn(9) ? 1.04 + .01 * xa[9] : 1;
  if (rl.owned(43)) H *= 1 + .001 * rl.x(43);
  const knight = unl(1, 11) ? 1 + e2[1][11] : 1;
  const dp = sacriE2(m, 6, l => 10 + (l - 27) ** 2);
  const arc = xa.map((xx, id) => {
    const h = xx * H, r = (b, q) => b * q ** (xx - 1);
    let e1, e1L = null, cd, dur = 0, pas = null, e2b = null;
    switch (id) {
      case 0: { const B = T.blackBase; e1 = Math.min(B + Math.floor(Math.sqrt(h)), Math.max(16, B)); cd = r(10800, .4); pas = 1.1 ** (B + Math.sqrt(h)) * (1 + 60 * H / cd); break; }
      case 1: e1L = (1 + (h - 1) / 10) * L(3600); cd = r(14400, .5); pas = (1 + (h - 1) / 8) * L(3600); break;
      case 2: e1 = 2 + ((h - 1) / 2) ** 2; cd = r(7200, .5); dur = 30 ** (1 + (h - 1) / 16); pas = e1 ** .666; break;
      case 3: { let l = h; if (l >= 250) l = 250 * (l / 250) ** .4; if (l >= 400) l = 400 * (l / 400) ** .2; e1L = l + (ach(576) ? 2 : 0); cd = r(14400, .6); dur = 60; break; }
      case 4: e1 = 1 - .8 ** Math.sqrt(h); cd = r(14400, .6); dur = 30; e2b = (1 + e1 / 2 + 1 / cd) ** .04; break;
      case 5: e1 = Math.round(Math.sqrt(h)); cd = r(25200, .85); pas = 50 + Math.round(h ** .75); break;
      case 6: e1 = .1 * h; cd = r(10800, .6); dur = 40; pas = 1 + .11 * h; break;
      case 7: e1 = Math.round(1000 * h); cd = r(43200, .7); pas = e1 / cd; break;
      case 8: e1 = 3 + Math.round(10 * Math.sqrt(h)) / 10; cd = 12600 / 1.8181818 ** (xx - 1); dur = e1; pas = e1 * 1.8181818 ** (xx - 1) / 210; break;
      case 9: e1 = 1.04 + .01 * xx; cd = r(32400, .6); dur = 180 ** (1 + (xx - 1) / 20); break;
      case 10: e1 = Math.round(50 * Math.sqrt(xx) * Math.sqrt(Math.max(0, xx - .96)) * H); cd = r(1800, .4); pas = 1 - .99 ** (xx ** .7); break;
      case 11: e1 = .08 + .02 * h; cd = r(18000, .6); dur = 20; break;
      case 12: e1 = Math.round(15 + 25 * h); cd = r(19800, .4); dur = 30; break;
      case 13: e1 = 10 * 2 ** (h - 1); cd = r(10800, .7); dur = 60; break;
      case 14: e1 = Math.round(2 + h ** .32); cd = r(7200, .5); pas = 1 + (2 + h ** .32) / 60; break;
      case 15: e1 = .00666 * h * (RN(80) ? 10 : 1) * (dp >= 1 ? dp : 1) * (rl.owned(54) ? 1.01 ** rl.x(54) : 1); cd = r(666.66666, .9999); pas = e1; break;
      case 16: e1 = 1.8 + .04 * (h - 1); cd = r(28800, .5); pas = e1 ** 100; break;
      case 17: e1 = .4 + .2 * (h - 1); cd = r(9000, .6); dur = 60; pas = e1 * 2.5; break;
      case 18: e1L = 3 * Math.sqrt(h); cd = r(14400, .8); pas = e1L * .0333; break;
      case 19: e1 = Math.round(h ** 3); cd = r(36000, .85); pas = L(e1 + 1) + 1; break;
      case 20: e1 = .8 + .16 * (h - 1) / (h + 6); cd = r(36000, .75); break;
      default: e1 = 3600 + 400 * xx * H; cd = r(86400, .9);
    }
    if (e1L === null) e1L = e1 > 0 ? L(e1) : NEG; else e1 = 10 ** e1L;
    const isP = passive(id), isLog = id === 1 || id === 18;
    if (!isP) cd /= knight;
    const atv = at[id] || 0, half = dur / 2, ramp = half > 0 && atv > 0 ? Math.max(0, (half - Math.abs(half - atv)) / half) : 0;
    return { x: xx, unl: unl(4, id), e1, e1L, cd, dur, passive: isP, pas, pasL: isLog ? pas : null, e2: e2b, active: !isP && atv > 0, at: atv, cdNow: Math.min((T.cd || [])[id] || 0, cd), ramp };
  });
  const P = id => arc[id].passive;
  // what the other stages read; neutral (TM0) values when a card is locked
  const ue = (s, id, f) => unl(s, id) ? f(e2[s][id]) : null;
  const pow = (s, id) => ue(s, id, e => 1 + e) ?? 1;
  const part = (s, i) => A.on && A.arts[s].unl[i] ? A.arts[s].pe[i] : 1;
  const u = (s, i) => T.upg[s][i] > 0 ? tarotUpg(T, s, i, p) : null;
  const elemU = t => { const s = ELEM_SUIT_IDX[t], a = u(s, 1), b = u(s, 2); return [b ? b.eff : 0, a ? a.eff : 1]; };
  const n7 = t => { let v = lAdd(T.resL[ELEM_SUIT_IDX[t]], 0); for (const [a, q] of [[100, .5], [250, .2], [1000, .05]]) if (v >= a) v = a + (v - a) * q; return v; };
  const mods = {
    on: true, expMult: pow(0, 11), sdu2: pow(3, 8), mid2: pow(0, 8),
    r2Pow: pow(0, 3), r12Mul: pow(0, 4) * part(0, 3), r13Pow: pow(3, 3) * part(1, 3), r16Mul: pow(2, 8), r19Mul: pow(0, 5), r20Mul: part(0, 5),
    atkExp: (ue(0, 9, e => e) ?? 0) + (P(11) && RN(91) ? arc[11].e1 : 0), goldPow: pow(2, 0),
    r27Mul: pow(2, 5) * (P(6) ? arc[6].pas : 1), r30p: unl(2, 6) ? 1 / (1 + e2[2][6]) : 1, r31Mul: part(3, 8), r32Mul: ue(3, 2, e => e) ?? 1,
    polPow: [pow(0, 7), 1, pow(3, 5) * part(2, 2) * part(3, 5), 1, 1], hanged: P(12) ? arc[12].e1 : 0, polCost: pow(3, 9), smmf: ue(3, 11, e => e) ?? 0, yellow: part(2, 5),
    cost300: pow(2, 7), costRoot: pow(3, 8), empCost: P(4) ? 1 - arc[4].e1 : 1, hiero: P(5) ? arc[5].pas : 0, maxLvMul: P(4) ? arc[4].e2 : 1,
    f1Pow: [0, 1, 2, 3].map(t => pow(1, t) * pow(1, 4)), kingL: [0, 1, 2, 3].reduce((a, s) => a + (unl(s, 13) ? 3 * x[s][13] : 0), 0),
    f2On: [0, 1, 2, 3].map(t => unl(ELEM_SUIT_IDX[t], 13)), f2Add: [0, 1, 2, 3].map(t => elemU(t)[0]),
    f2Mul: [0, 1, 2, 3].map(t => elemU(t)[1] * (t === 3 && A.on && A.arts[1].unl[9] ? A.arts[1].pe[8] : 1)), f3Pow: part(3, 2),
    node0Mul: pow(1, 9), water0Pow: pow(1, 6), fire2Pow: pow(1, 5), n7L: [0, 1, 2, 3].map(n7), elemLsAdd: ue(1, 7, e => e) ?? 0, magicianL: P(1) ? arc[1].pasL : 0,
    r35Pow: pow(2, 2), r36Pow: pow(3, 1), luckPow: (u(2, 4) ? u(2, 4).eff : 1) * (P(14) ? arc[14].pas : 1), qualPow: pow(3, 0) * (P(14) ? arc[14].pas : 1)
  };
  return { x, e1L, e2, ace0L, arc, H, A, chalEff, suitEff, nDone, totalDone, mSuit, mods, unl, passive };
}
// the values earlier stages read from Tarot (TM0 without Tarot); cached for the last profile pieces seen
let tmLast = null;
function tarotMods(p) {
  const T = tN(p && p.tarot);
  if (!T || !T.lv || !(T.lv.some(a => a.some(v => v > 0)) || T.chal.some(a => a.some(c => c.done)) || T.art.some(a => a.level > 0) || T.resL.some(r => r > NEG))) return TM0;
  if (tmLast && tmLast.T === T && tmLast.m === p.minerals && tmLast.e === p.elements && tmLast.a === p.attacks && tmLast.ach === p.achList && tmLast.pl === p.plague) return tmLast.mods;
  const mods = tarotCalc(p, T).mods;
  tmLast = { T, m: p.minerals, e: p.elements, a: p.attacks, ach: p.achList, pl: p.plague, mods };
  return mods;
}
// LogPow(x, b) = 10^((log10(x+1)+1)^b − 1) − 1, in log10
const logPowL = (xL, b) => { const y = (lAdd(xL, 0) + 1) ** b - 1; return y > 0 ? lSub(y, 0) : NEG; };
// H29-H38: game speed bonus (log10) while a tarot challenge runs (s, id) or under the Devil's ShadowSelf debuff; null = unchanged, NaN = depends on Plague
// (H37, Pentacle 12: LogPow with the virus stealth, NaN without Plague data)
function tarotGsbL(gL, s, id, lp, debuff, stealth = NaN) {
  const ll = v => L(lAdd(v, 0));
  if (debuff) gL *= .66666;
  if (s === 0 && (id === 1 || id === 8)) return ll(ll(gL));
  if (s === 0 && id === 2) return .05 * ll(gL) - 1;
  if ((s === 0 && [3, 4, 5, 6, 9, 10, 11, 12, 13].includes(id)) || (s === 2 && id === 6) || (s === 1 && [6, 7, 8, 11].includes(id))) { const v = ll(gL); return s === 0 && id === 13 ? v * .3 : v; }
  if (s === 1 && id === 2) return ll(gL) - 3;
  const lpow = b => Math.max(-2, logPowL(gL, b));
  if (s === 1 && id === 9) return lpow(lp[1]);
  if (s === 2 && id === 9) return lpow(lp[2]);
  if (s === 2 && id === 11) return Number.isFinite(stealth) ? lpow(stealth) : NaN;
  if (s === 4 && id === 11) return lpow((lp[0] + lp[1] + lp[2] + lp[3]) / 4);
  return debuff ? gL : null;
}
// golden resources gained by one Flush with resource R (log10): softcapped base × goldMult (relic 59, refine node 112, Pentacle upgrade 10, Bonus trial)
function goldGain(RL, mult, post = 0, pp = 1) {
  let g = RL === NEG ? 0 : 10 ** (.001 * RL) * lAdd(RL, 0) / 1500;
  for (const [a, q] of [[10, .5], [100, .25], [1000, .1]]) if (g > a) g = a * (g / a) ** q;
  g *= mult;
  if (pp !== 1) g = (100 * g) ** pp / 100;   // Particles: Pent 1 power, epsilon tree node A8
  // after the first Singularity: ^1.02 with progression milestone 5, else ^0.25 (above 1) and ÷100
  return post === 1 ? g ** 1.02 : post === 2 ? (g > 1 ? g ** .25 : g) / 100 : g;
}
function goldMult(p, T) {
  const RN = k => (((p.minerals || {}).nodes) || [])[k] || 0;
  const achSet = p.achList ? new Set(p.achList) : null, rl = relicEffects(p.attacks || { relics: [] }, n => achSet ? achSet.has(n) : false);
  const pt = ptMods(p);
  let g = 1, r59 = 1 + .01 * rl.x(59); for (const [a, q] of [[2, .08], [3, .01], [5, .001]]) if (r59 > a) r59 = a * (r59 / a) ** q;
  r59 *= pt.r59Mul;   // Tier 20
  if (rl.owned(58)) g *= (1 + .01 * rl.x(58)) ** (rl.owned(59) ? r59 : 1);
  if (RN(111)) g *= Math.PI;
  if (T.upg[2][9] > 0) g *= 1.25 ** T.upg[2][9];
  if (unityLayer(p).group('B')) g *= 10;
  const pm = plagueMods(p); if (pm.on) g *= 10 ** pm.goldenL;   // Plague: Max PlP stat
  const sg = singMods(p); if (sg.on) g *= 10 ** sg.goldenL;   // Singularity: effects, tree node 4.2, Singular zodiacs
  return g * pt.goldenMul;   // Particles: Rank 20
}
// Everything the Tarot tab shows: card effects, resources per second, upgrades, artifacts with the best Flush interval, challenges
function tarotState(p, T) {
  T = tN(T || p.tarot);
  const C = tarotCalc(p, T), RN = k => (((p.minerals || {}).nodes) || [])[k] || 0;
  const k = p.minerals ? mineralState(p, p.minerals) : null, gs = p.gameSpeed || 1;
  const mlsbL = k ? L(k.LS / gs) : 0;
  const lsPow = .06 + [0, 1, 2, 3].reduce((a, s) => a + (T.upg[s][0] > 0 ? tarotUpg(T, s, 0, p).eff : 0), 0);
  let lsbL = mlsbL * lsPow; if (lsbL > 6) lsbL = 6 + (lsbL - 6) * .025; if (lsbL > 9) lsbL = 9 + (lsbL - 9) * .0075;
  const artPow = .1 + [0, 1, 2, 3].reduce((a, s) => a + (T.upg[s][7] > 0 ? tarotUpg(T, s, 7, p).eff : 0), 0);
  const lsL = L(gs) + lsbL, lsArtL = L(gs) + lsbL * artPow;
  const rateL = C.e1L.map(w => w[0] === NEG ? NEG : w[0] + lsL);
  const upgs = T.upg.map((a, s) => a.map((_, i) => tarotUpg(T, s, i, p)));
  const gm = goldMult(p, T), gp = singMods(p).goldenPost, gpp = ptMods(p).goldenPow, flush = C.A.arts.map((a, s) => C.A.on ? flushPlan(C.ace0L[s], a.mc, lsL, lsArtL, gm, gp, gpp) : null);
  const u10 = T.upg[2][10] > 0 ? tarotUpg(T, 2, 10, p).eff : 0;
  const goldNow = T.resL.map(r => goldGain(r, gm, gp, gpp)), passiveGold = C.A.arts.map((a, s) => C.A.on && u10 ? goldNow[s] / a.mc * u10 * 10 ** lsArtL * 3600 : 0);
  const U = unityLayer(p), mc = mineralCore(p), gsbL = L(U.zs(21) * U.P[8] * mc.gs);
  const lp = C.A.arts.map(a => C.A.on ? a.lp : 0);
  const unlockedChal = (RN(88) > 0 && SPECIALS.every((_, t) => (((p.minerals || {}).sacri || [])[t] || 0) >= 27)) || T.singularity >= 1;
  const chal = T.chal.map((cs, s) => cs.map((c, id) => ({ ...c, goalL: CHAL_GOAL[s][id], reward: s < 4 ? REG_REWARD[id][s] : ARCAN_REWARD[id],
    soon: s === 4 && id >= 20, locked: id > C.nDone[s] || (s === 4 && id === 19 && !RN(194)), gsbL: tarotGsbL(gsbL, s, id, lp, false, plagueMods(p).stealth) })));
  return { ...C, T, unlocked: RN(69) > 0, upgOpen: (p.achList || []).includes(390), chalOpen: unlockedChal, artOpen: C.A.on, lsbL, lsL, lsArtL, lsPow, artPow, mlsbL, rateL,
    upgs, flush, goldNow, passiveGold, gsbL, debuffGsbL: T.debuff === 1 ? tarotGsbL(gsbL, -1, -1, lp, true) : null, chal, dustBonus: 1.2 ** C.totalDone,
    chanceOldNow: T.lv.slice(0, 4).map(a => chanceOld(leadRun(a))) };
}
// Best Flush interval of one artifact: after a Flush the resource restarts at 0 and the Ace makes Ace^(t/cooldown) per second until the
// penalty is gone (closed form), then the full rate. The interval with the most golden resources per hour wins (at least 10% of the timer).
function flushPlan(aceL, mc, lsL, lsArtL, gm, post = 0, pp = 1) {
  if (aceL === NEG) return null;
  const mcReal = mc / 10 ** lsArtL;
  const RL = t => { const tp = Math.min(t, mcReal);
    let r = aceL > 1e-9 ? lsL + L(mcReal / (aceL * Math.LN10)) + lSub(aceL * tp / mcReal, 0) : lsL + L(tp);
    if (t > mcReal) r = lAdd(r, aceL + lsL + L(t - mcReal));
    return r; };
  let best = null;
  for (let j = 0; j <= 240; j++) {
    const t = .1 * mcReal * 10 ** (j / 60), g = goldGain(RL(t), gm, post, pp), rate = g / t * 3600;
    if (!best || rate > best.perHour) best = { time: t, gold: g, perHour: rate, RL: RL(t) };
  }
  return { ...best, mcReal };
}
// Expected cards from n draws: one Draw call (all at once: up to 100 random draws, above 100 an exact even split over all 78 cards), or
// calls of `batch` draws (1-100) one after another. Within a call every draw sees the same state, so a suit unlocks at most one new card.
// The total card count is followed as its expected value (it only matters below 20 cards).
function tarotDrawEV(p, T, n, batch = 0) {
  T = tN(T);
  const RN = k => (((p.minerals || {}).nodes) || [])[k] || 0;
  const achSet = p.achList ? new Set(p.achList) : null, rl = relicEffects(p.attacks || { relics: [] }, k => achSet ? achSet.has(k) : false);
  const r42 = .01 * rl.x(42) / (1 + .01 * rl.x(42)), m78 = RN(78) ? 2 : 1;
  const add = T.lv.map(a => a.map(() => 0));
  n = Math.max(0, Math.floor(n));
  if (!batch && n > 100) {
    const mult = (1 + r42) * m78, base = [77, 63, 49, 35, 21];
    add.forEach((a, s) => a.forEach((_, id) => { a[id] = Math.max(0, Math.floor((n + base[s] - id) / 78 * mult)); }));
    return { mode: 'split', n, add, perDraw: mult, ...drawSummary(T, add, null) };
  }
  const b0 = !batch ? n : Math.min(100, Math.max(1, Math.floor(batch))), E = (1 + Math.min(1, r42)) * m78;
  const owned = T.lv.map(a => a.map(v => v > 0));
  const nextLead = (s, j) => { let i = j + 1; while (i < 14 && owned[s][i]) i++; return i; };
  const dist = [0, 1, 2, 3].map(s => { const d = new Float64Array(15); d[leadRun(T.lv[s])] = 1; return d; });
  const pOwn = owned[4].map(o => o ? 1 : 0);
  let tc = T.totalCards, left = n, steps = 0;
  while (left > 0) {
    const b = Math.min(b0, left), t = Math.floor(tc + 1e-9);
    const ps = t < 4 ? [0, 1, 2, 3].map(s => s === t ? 1 : 0) : t === 4 ? [0, 0, 0, 0] : t < 20 ? [.25, .25, .25, .25] : [.2, .2, .2, .2], pa = t === 4 ? 1 : t < 20 ? 0 : .2;
    let change = 0;
    for (let s = 0; s < 4; s++) {
      if (!ps[s]) continue;
      const d = dist[s], nd = new Float64Array(15);
      let suffix = 0;
      for (let j = 14; j >= 0; j--) {
        if (j < 14) add[s][j] += suffix + d[j] * b * ps[s] * (1 - chanceOld(j)) * E;   // duplicates from higher states, the new card in state j
        if (j > 0) suffix += d[j] * b * ps[s] * chanceOld(j) / j * E;
        if (!d[j]) continue;
        const pu = j < 14 ? 1 - (1 - ps[s] * (1 - chanceOld(j))) ** b : 0;
        nd[j < 14 ? nextLead(s, j) : 14] += d[j] * pu; nd[j] += d[j] * (1 - pu);
        change += d[j] * pu;
      }
      dist[s] = nd;
    }
    if (t === 4) { add[4][7] += b * E; change += 1 - pOwn[7]; pOwn[7] = 1; }
    else if (pa) for (let id = 0; id < 22; id++) { add[4][id] += b * pa / 22 * E; const q = 1 - (1 - pOwn[id]) * (1 - pa / 22) ** b; change += q - pOwn[id]; pOwn[id] = q; }
    tc += b * E; left -= b; steps++;
    if (tc >= 5 && pOwn[7] < 1) { add[4][7] += 1 - pOwn[7]; tc += 1 - pOwn[7]; pOwn[7] = 1; change = 1; }   // the free Chariot
    if (change < 1e-12 && tc >= 20 && left > 0) {   // nothing left to unlock: the rest only adds copies at fixed rates
      const k = Math.floor(left / b0), per = b0 * E;
      for (let s = 0; s < 4; s++) for (let j = 0; j < 14; j++) {
        let r = 0; for (let q = j + 1; q <= 14; q++) r += dist[s][q] * .2 * chanceOld(q) / q; r += dist[s][j] * .2 * (1 - chanceOld(j));
        add[s][j] += k * per * r;
      }
      for (let id = 0; id < 22; id++) add[4][id] += k * per * .2 / 22;
      tc += k * per; left -= k * b0;
    }
    if (steps > 2e6) break;
  }
  return { mode: batch ? 'batch' : 'once', n, batch: b0, add, perDraw: E, truncated: left > 0, ...drawSummary(T, add, { dist, pOwn }) };
}
function drawSummary(T, add, st) {
  const suits = T.lv.map((a, s) => {
    const now = a.filter(v => v > 0).length;
    let exp;
    if (!st) exp = a.filter((v, id) => v + add[s][id] > 0).length;
    else if (s === 4) exp = st.pOwn.reduce((x, y) => x + y, 0);
    else { const own = a.map(v => v > 0); exp = 0; st.dist[s].forEach((d, j) => { exp += d * (j + own.slice(j + 1).filter(Boolean).length); }); }
    return { now, exp, newExp: exp - now, copies: add[s].reduce((x, y) => x + y, 0), pNext: !st || s === 4 ? null : 1 - st.dist[s][leadRun(a)] };
  });
  return { suits, after: T.lv.map((a, s) => a.map((v, id) => v + add[s][id])) };
}
// Upgrade advisor: every upgrade you can buy next (previous one high enough, not maxed) is scored by its simulated benefit with its cost paid:
// tarot resources per second (average over the four suits), element generation (average), golden resources per hour at the best Flush
// interval (average over the artifacts). Buy next: the affordable upgrade with the largest benefit (else the cheapest affordable one, which
// raises a max level or opens the next upgrade). Save for: the unaffordable one with the most benefit per hour of saving.
function planTarot(profile, opts = {}, onProgress) {
  const p = profile, T = tN(p.tarot), st = tarotState(p, T);
  if (!st.upgOpen) return { options: [], buy: null, goal: null, locked: true };
  const core = p.elements ? elemCore(p) : null;
  const elemOn = p.elements && st.mods.f2On.some(Boolean);
  const measure = T2 => {
    const s2 = tarotState(p, T2), q = { ...p, tarot: T2 };
    const gen = elemOn ? elementState(q, p.elements, core).els.map(x => x.genL) : null;
    return { rate: s2.rateL, gold: s2.flush.map(f => f ? L(f.perHour) : NEG), gen };
  };
  const base = measure(T), avg = (a, b) => { let t = 0, n = 0; a.forEach((v, i) => { const d = delta(v, b[i]); if (Number.isFinite(d)) { t += d; n++; } }); return n ? t / a.length : 0; };
  const cand = [];
  T.upg.forEach((a, s) => a.forEach((lv, i) => {
    const u = st.upgs[s][i];
    if (!u.open || u.maxed) return;
    const afford = T.resL[s] >= u.costL;
    const T2 = { ...T, upg: T.upg.map((x, j) => j === s ? x.map((v, q) => q === i ? v + 1 : v) : x), resL: T.resL.map((r, j) => j === s && afford ? lSub(r, u.costL) : r) };
    const m = measure(T2), parts = { res: avg(m.rate, base.rate), gold: avg(m.gold, base.gold) };
    if (m.gen) parts.gen = avg(m.gen, base.gen);
    for (const kd of Object.keys(parts)) if (!Number.isFinite(parts[kd]) || Math.abs(parts[kd]) < 1e-12) delete parts[kd];
    const r = st.rateL[s], time = afford ? 0 : r === NEG ? Infinity : 10 ** (lSub(u.costL, T.resL[s]) - r);
    const nx = i + 1 < UPG_N[s] ? st.upgs[s][i + 1] : null;
    cand.push({ s, i, lv, costL: u.costL, afford, time, parts, gain: Object.values(parts).reduce((x, y) => x + y, 0), opens: i === 3 || i === 8 || !!(nx && !nx.open && Math.round(lv + 1) >= nx.req) });
    if (onProgress) onProgress({ done: cand.length });
  }));
  const aff = cand.filter(o => o.afford);
  const buy = aff.filter(o => o.gain > 1e-9).sort((a, b) => b.gain - a.gain)[0] || aff.sort((a, b) => a.costL - b.costL)[0] || null;
  const rate = o => (Math.max(0, o.gain) + 1e-3) / (o.time / 3600 + 1 / 60);
  const goal = cand.filter(o => !o.afford && o.time < 3.15e8).sort((a, b) => rate(b) - rate(a))[0] || null;
  return { options: cand.sort((a, b) => b.gain - a.gain), buy, goal, base };
}
function tarotReport(profile, opts = {}, onProgress) { return { plan: planTarot(profile, opts, onProgress) }; }

// ---------------------------------------------------------------- Plague
const PL_TYPES = ['Houses', 'Towns', 'Islands', 'Countries', 'Planets', 'Universes'];
const PL_IMM = [1, 2, 4, 10, 160, 1e6];
const PL_POP = [[5, 7, 10, 12, 16, 20, 25, 40, 60, 100, 220, 400], [80, 92, 360, 800, 1200, 2000, 2500, 3200, 4500, 7000, 10000, 24000],
  [120, 150, 500, 1250, 3000, 5000, 11000, 25000, 42000, 67000, 100000, 125000],
  [860, 38300, 390000, 3.8e6, 1.14e7, 1.85e7, 4.1e7, 67676767, 69696969, 143676961, 342420067, 1413121110],
  [7e6, 4.5e7, 6e8, 2.8e9, 8.3e9, 1.15e10, 1.62e10, 2.25e10, 3.8e10, 6.1e10, 2.45e11, 7e11], [1.08e308]];
const PL_REWARD = [[1, 2, 4, 5, 8, 12, 16, 40, 75, 160, 420, 1000], [300, 450, 2500, 7200, 12000, 16000, 21000, 28000, 36000, 50000, 70000, 200000],
  [2500, 3500, 8000, 35000, 80000, 140000, 300000, 640000, 900000, 1.2e6, 1.8e6, 2.5e6], [1.5e5, 8e6, 7e7, 5e8, 1.4e9, 2.5e9, 5.5e9, 8.5e9, 1e10, 1.6e10, 4e10, 2e11],
  [8e11, 3e12, 8e12, 7e13, 2e14, 4e14, 1e15, 3e15, 7e15, 1e16, 2e16, 3e16], [1.08e308]];
const PL_STATS = ['MaxStage', 'MaxInfected', 'TotalInfected', 'MaxPlP', 'MaxPlG', 'UniInfected'];
const PL_STAT_USE = ['attack gold ^', 'Ace (first effect) of every Tarot suit ^', 'Black gem effect ×', 'golden resources per Flush ×', 'none known', 'PlP per PlG ×'];
const ER_TYPES = ['Outbreak', 'Virulent', 'Latent', 'Strain', 'Decay'], ER_RAR = ['F', 'D', 'C', 'B', 'A', 'S'];
const ER_UPG = ['Spread power', 'Infectivity', 'Stealth', 'ERP per second', 'Dissolve efficiency', 'Crafting luck', 'ViP per VE'];
const ER_UPG_MAX = [9900, 9500, 9500, 7996, 9990, 9900, 9998];
const ER_UPG_WIKI = [.025, .02, .02, .0025, .2, .01, .05];   // wiki effect per level (not decompiled)
function plagueFromSave(save) {
  const P = save.plague || {}, gs = P.globalStages || {}, sg = save.singularity || {};
  const reached = (a, i) => !!(((sg[a] || [])[i]) || {}).reached, n = x => { const v = Number(x); return Number.isFinite(v) ? v : num0(x); };   // exact for plain numbers
  const er = e => ({ type: Math.max(0, enumIdx(e.type, ER_TYPES)), rarity: Math.max(0, enumIdx(e.rarity, ER_RAR)), level: n(e.level), locked: !!e.locked,
    sp: n(e.spreadPower), inf: n(e.infectivity), st: n(e.stealth), essence: n(e.essence) });
  const eq = Number((P.virus || {}).equipedId);
  return {
    PlGL: bigL(P.PlG), PlPL: bigL(P.PlP), VEL: bigL(P.VE), ViPL: bigL(P.ViP), infection: !!P.infection, autoRepeat: !!P.autoRepeat, autoHighest: !!P.autoHighestStage,
    maxStage: num0(P.maxStage), selType: Math.max(0, enumIdx(P.selectedStageType, PL_TYPES)), queued: Number(P.queuedId ?? -1), cureL: bigL(P.cureProgValue),
    statL: PL_STATS.map(k => bigL(((P.plagueStats || {})[k] || {}).value)),
    equipped: Number.isFinite(eq) ? eq : -1, inv: (P.endoInventory || []).filter(Boolean).map(er),
    up: Array.from({ length: 7 }, (_, i) => num0(((P.endoUpgrades || [])[i] || {}).level)),
    craftLvl: num0(P.craftLvl), craftMaxLvl: num0(P.craftMaxLvl), craftERPL: bigL(P.craftERP), craftFlushedL: bigL(P.craftPlPFlushed), craftCd: num0(P.craftCooldown), flushPct: Number(P.flushCraftAmo) || 0,
    stages: PL_TYPES.map((k, t) => PL_POP[t].map((_, id) => { const s = ((gs[k] || {}).stages || [])[id] || {}; return { infected: num0(s.infected), beat: num0(s.beatTimes), peak: num0(s.infectedPeak) }; })),
    selected: PL_TYPES.map(k => Number((gs[k] || {}).selectedId) || 0), sing2: reached('singMilestonesSingularity', 2), atoms4: reached('singMilestonesAtoms', 4)
  };
}
const plN = P => ({ ...P, PlGL: P.PlGL ?? NEG, PlPL: P.PlPL ?? NEG, VEL: P.VEL ?? NEG, ViPL: P.ViPL ?? NEG, cureL: P.cureL ?? NEG, craftERPL: P.craftERPL ?? NEG,
  craftFlushedL: P.craftFlushedL ?? NEG, statL: P.statL.map(v => v ?? NEG) });   // log10 values come back as null from localStorage
// one plague stat effect (log10) from its value (log10); refine node 118 powers Max PlP ^1.25 (node 115 on stats 1 and 2: value not known)
function plagueStatEffL(i, vL, N = []) {
  const Lv = lAdd(vL, 0);
  switch (i) {
    case 0: return L(1 + .01 * 10 ** vL);
    case 1: return L(1 + .01 * Lv);
    case 2: return L(1 + .05 * Lv) + .25 * Lv;
    case 3: return (2.5 * L(1 + .004 * Lv * Lv) + Lv * L(1.025)) * (N[118] > 0 ? 1.25 : 1);
    case 4: return L(1 + .003 * Lv * 10 ** (.025 * Lv) / 25);
    default: return Lv > 0 ? lAdd(0, 2 * L(Lv) + Lv * L(1.15 + Lv / 75)) : 0;
  }
}
const PM0 = { on: false, goldPow: 1, acePow: 1, blackL: 0, goldenL: 0, stealth: NaN };
// what the other stages read from Plague: neutral (PM0) until refine node 103 (index 102) opens it
function plagueMods(p) {
  const P = p && p.plague, N = ((p && p.minerals) || {}).nodes || [];
  if (!P || !P.statL) return PM0;
  const stealth = plagueVirus(P).st;
  if (!(N[102] > 0)) return { ...PM0, stealth };
  const vL = P.statL.map((v, i) => i === 0 ? Math.max(v ?? NEG, P.maxStage > 0 ? L(P.maxStage) : NEG) : v ?? NEG), sm = singMods(p).statMulL;   // Singularity tree node 5.1
  const e = vL.map((v, i) => sm ? plagueStatEffL(i, v, N) + sm : plagueStatEffL(i, v, N));
  return { on: true, goldPow: 10 ** e[0], acePow: 10 ** e[1], blackL: e[2], goldenL: e[3], uniL: e[5], stealth, vL, effL: e };
}
// the equipped (or chosen) ER's stats as the virus uses them; no ER: 0.01 each
function plagueVirus(P, idx) {
  const i = idx ?? P.equipped, e = (P.inv || [])[i];
  return e ? { sp: e.sp, inf: e.inf, st: e.st, er: e, idx: i } : { sp: .01, inf: .01, st: .01, er: null, idx: -1 };
}
// everything outside the stages: local speed, PlP per PlG, cure requirement factors, crafting
function plagueCore(p) {
  const P = plN(p.plague), N = (p.minerals || {}).nodes || [], RN = k => N[k] || 0;
  const achSet = p.achList ? new Set(p.achList) : null, rl = relicEffects(p.attacks || { relics: [] }, k => achSet ? achSet.has(k) : false);
  const T = p.tarot ? tN(p.tarot) : null, ts = T ? tarotState(p, T) : null, A = T ? artState(T, p) : null;
  const part = (s, i) => A && A.on && A.arts[s].unl[i] ? A.arts[s].pe[i] : 1;
  const lsL = L(p.gameSpeed || 1) + .05 * (ts ? ts.lsbL : 0);
  const pm = plagueMods(p), e5 = pm.on ? pm.effL[5] : 0, sg = singMods(p);
  const ppg = [['base', L(.25)], ['Occipital Bone (Wand artifact part 11)', L(part(1, 10))], ['relic 61', rl.owned(60) ? L(1 + .04 * rl.x(60) * 1.01 ** rl.x(60)) : 0],
    ['refine node 109', RN(108) ? 1 : 0], ['Max Universe infected stat', e5 > 0 ? e5 : 0], ['Singular zodiacs', sg.ppgL]].filter(([, v], i) => i === 0 || v !== 0);
  let ppgL = ppg.reduce((a, [, v]) => a + v, 0);
  if (RN(153)) ppgL *= 1.5;
  const cureMul = (RN(114) ? 1.2 ** RN(114) : 1) * (rl.owned(67) ? 1 + .2 * rl.x(67) : 1);
  const upEff = P.up.map((lv, i) => 1 + ER_UPG_WIKI[i] * lv);
  const luck = upEff[5];
  const plpRateL = P.PlGL === NEG ? NEG : P.PlGL + ppgL + lsL, vipRateL = P.VEL === NEG ? NEG : P.VEL + L(upEff[6]) + lsL;
  const v = plagueVirus(P);
  const r61 = rl.owned(61) ? (1 + .1 * rl.x(61)) * (rl.owned(65) ? 1 + .6 * rl.x(65) : 1) : 1, spMul = part(0, 7) * r61 * (RN(113) ? 1.25 : 1);
  return { P, unlocked: RN(102) > 0, erOpen: RN(103) > 0, lsL, ppg, ppgL, plpRateL, vipRateL, cureMul, upEff, luck, virus: v, pm, spMul, sg, rewardMul: RN(122) ? 10 : 1, rewardPow: (RN(123) ? 1.05 : 1) * sg.rewardPow * ptMods(p).rewardPow,
    noDivide: RN(120) > 0 && P.sing2, rn110: RN(110), rn115: RN(115) > 0, rn116: RN(116) > 0 };
}
// PlG for clearing a stage that has been beaten `beat` times (log10)
function plagueRewardL(pc, t, id, beat) {
  const r = (L(PL_REWARD[t][id]) + L(pc.rewardMul)) * pc.rewardPow;
  return pc.noDivide ? r : r - L(1 + beat);
}
const plCureMax = (pop, mul) => Math.round(Math.round(1e8 / pop ** .0125) * mul);
const plNerf = (c, max) => { const q = c / max; return q < 1 ? 0 : Math.min(c, (q - 1) ** 2 * 100 * (q >= 10 ? 1.4 ** (q - 10) : 1)); };
const plCureRate = (h, I, uni) => uni ? (1e9 + I ** .88) / 1000 : h / 1000 - I ** .9 / 5000;
// One run of a standard stage (types 0-4) from 1 infected, frame by frame at `fps` like the game: each frame's plague time is split into
// sub-steps of 0.01, doubling (×1.1 from 1 on), the spread is re-evaluated after each, people are infected in whole numbers and the cure
// (Islands on) grows and decays per sub-step. While nothing changes for many frames they are skipped in one go (same result). After
// `budget` loop rounds the rest is integrated in plague time (RK4, whole people, estimate). Returns {win, lose, time (real s), peak, estimate}.
function simulatePlagueStage(pc, t, id, opts = {}) {
  const v = opts.virus || pc.virus, pop = PL_POP[t][id], imm = PL_IMM[t], cure = t >= 2, fps = opts.fps || 60;
  const el = 10 ** pc.lsL / fps, maxT = opts.maxTime || 3.15e7, cureMax = plCureMax(pop, pc.cureMul);
  const base = I => I <= 0 ? 0 : v.sp * I ** v.inf * Math.max(0, (pop - I) / pop) ** (1 - v.st) / imm;
  let I = 1, prog = 0, c = 0, peak = 1, frames = 0, rounds = 0, spread = base(1);
  const apply = () => {
    if (prog >= 1) { const f = Math.floor(prog); I += Math.min(f, pop - I); prog -= f; }
    if (prog < 0) { const k = Math.ceil(-prog); I -= Math.min(k, I); prog += k; }
    if (I > peak) peak = I;
  };
  const upd = () => { apply(); spread = base(I) - plNerf(c, cureMax); };
  const cureUpd = g => { if (!cure) return; const r = plCureRate(pop - I, I, false); c += r * g; if (r < 0) c *= .999 ** (g * L(1 - r)); if (c < 0) c = 0; };
  const steps = sign => { const out = []; let e = el, s = .01, i = 0; while (s < e && i < 256) { i++; out.push(s); e -= s; s *= (s < 1 || sign) ? 2 : 1.1; } out.push(e); return out; };
  const sub = steps(false);
  const done = () => pop - I <= 0 ? 'win' : I <= 0 ? 'lose' : null;
  const budget = opts.budget || 2e5;
  while (rounds++ < budget) {
    const time = frames / fps;
    if (time >= maxT) return { win: false, lose: false, time: maxT, peak, estimate: false, capped: true };
    // skip frames that infect nobody and leave the cure short of its requirement
    if (spread > 0 && plNerf(c, cureMax) === 0) {
      let n = Math.floor((1 - prog) / (spread * el)) - 1;
      const r = cure ? plCureRate(pop - I, I, false) : 0;
      if (cure && r > 0) n = Math.min(n, Math.floor((cureMax - c) / (r * el)) - 1);
      n = Math.min(n, Math.ceil((maxT - time) * fps));
      if (n >= 2) {
        prog += n * spread * el; frames += n;
        if (cure && r > 0) c += n * r * el;
        else if (cure && r < 0) { let a = 1, b = 0; for (const g of sub) { const d = .999 ** (g * L(1 - r)); b = (b + r * g) * d; a *= d; } c = a === 1 ? Math.max(0, c + n * b) : Math.max(0, a ** n * c + b * (1 - a ** n) / (1 - a)); }
        continue;
      }
    }
    // one exact frame
    let e = el, s = .01, i = 0;
    while (s < e && i < 256) { i++; prog += spread * s; upd(); cureUpd(s); e -= s; s *= (s < 1 || spread < 0) ? 2 : 1.1; }
    prog += spread * e; upd(); cureUpd(e);
    frames++;
    const d = done();
    if (d) return { win: d === 'win', lose: d === 'lose', time: frames / fps, peak, estimate: false };
  }
  // continuous continuation (RK4 in plague time) up to the time cap
  let y = I + prog, tp = frames / fps * 10 ** pc.lsL;
  const tMax = maxT * 10 ** pc.lsL;
  const f = (yy, cc) => { const Iy = Math.min(Math.max(Math.floor(yy), 0), pop), dy = base(Iy) - plNerf(cc, cureMax);   // whole people, as in the game
    if (!cure) return [dy, 0]; const r = plCureRate(pop - Iy, Iy, false); return [dy, r + (r < 0 ? cc * Math.log(.999) * L(1 - r) : 0)]; };
  for (let k = 0; k < 1e5 && tp < tMax; k++) {
    const [dy, dc] = f(y, c);
    let h = tMax - tp;
    if (dy !== 0) h = Math.min(h, .02 * Math.max(1, Math.min(y, pop - y)) / Math.abs(dy));
    // the cure only limits the step once it slows the spread, or while it grows towards its requirement
    if (c >= cureMax && dc !== 0) h = Math.min(h, .02 * Math.max(1, c) / Math.abs(dc));
    else if (dc > 0) h = Math.min(h, Math.max(1e-6, (cureMax - c) / dc * 1.0001));
    if (cure && c > 0) { const r = plCureRate(pop - Math.floor(y), Math.floor(y), false); if (r < 0) h = Math.min(h, .5 / (-Math.log(.999) * L(1 - r))); }   // keeps the decay stable
    const [a2, b2] = f(y + h / 2 * dy, c + h / 2 * dc), [a3, b3] = f(y + h / 2 * a2, c + h / 2 * b2), [a4, b4] = f(y + h * a3, c + h * b3);
    y += h / 6 * (dy + 2 * a2 + 2 * a3 + a4); c = Math.max(0, c + h / 6 * (dc + 2 * b2 + 2 * b3 + b4)); tp += h;
    if (y > peak) peak = Math.min(pop, Math.floor(y));
    if (y >= pop) return { win: true, lose: false, time: tp / 10 ** pc.lsL, peak: pop, estimate: true };
    if (y < 1) return { win: false, lose: true, time: tp / 10 ** pc.lsL, peak, estimate: true };
  }
  return { win: false, lose: false, time: maxT, peak, estimate: true, capped: true };
}
// The Universe stage: the game's adaptive Bogacki-Shampine 3(2) integration, frame by frame, until the infection dies out or `horizon`
// real seconds pass. Clearing it is out of reach (1.08e308 people); what counts is the peak, the Max Universe infected stat.
function simulateUniverse(pc, opts = {}) {
  const v = opts.virus || pc.virus, pop = PL_POP[5][0], imm = 1e6, fps = opts.fps || 60, el = 10 ** pc.lsL / fps, horizon = opts.horizon || 3600;
  const cureMax = plCureMax(pop, pc.cureMul), tol = 1e-5;
  const cl = y => Math.min(Math.max(y, 0), pop);
  const F = s => { const I = cl(s.y), pk = Math.max(s.peak, I);
    return [v.sp * I ** v.inf * (1e30 / (pk * pk + 1e30)) ** (1 - v.st) / imm - plNerf(s.c, cureMax), (1e9 + I ** .88) / 1000]; };
  const trial = (s0, y, c) => ({ y: cl(y), peak: Math.max(s0.peak, cl(y)), c: Math.max(0, c) });
  let s = { y: 1, peak: 1, c: 0 }, hs = 0, frames = 0, fails = 0;
  while (frames < horizon * fps) {
    let rem = el;
    while (rem > 0 && Math.floor(s.y) > 0) {
      const k1 = F(s);
      let h = hs > 0 ? Math.min(rem, hs) : rem;
      if (k1[0] !== 0) h = Math.min(h, .75 * Math.max(1, s.y) / Math.abs(k1[0]));
      if (k1[1] > 0) h = Math.min(h, .75 * Math.max(1, s.c) / k1[1]);
      const s2 = trial(s, s.y + h / 2 * k1[0], s.c + h / 2 * k1[1]), k2 = F(s2);
      const s3 = trial(s, s.y + 3 * h / 4 * k2[0], s.c + 3 * h / 4 * k2[1]), k3 = F(s3);
      const s4 = trial(s, s.y + h * (2 / 9 * k1[0] + k2[0] / 3 + 4 / 9 * k3[0]), s.c + h * (2 / 9 * k1[1] + k2[1] / 3 + 4 / 9 * k3[1])), k4 = F(s4);
      const zy = s.y + h * (7 / 24 * k1[0] + k2[0] / 4 + k3[0] / 3 + k4[0] / 8), zc = s.c + h * (7 / 24 * k1[1] + k2[1] / 4 + k3[1] / 3 + k4[1] / 8);
      const err = Math.max(Math.abs(s4.y - zy) / Math.max(.001, tol * Math.max(Math.abs(s.y), Math.abs(s4.y))), Math.abs(s4.c - zc) / Math.max(.001, tol * Math.max(s.c, s4.c)));
      if (!(h > 0) || !Number.isFinite(h) || !Number.isFinite(err)) { hs = .1 * h; if (++fails > 31) return { lost: false, failed: true, peak: s.peak, time: frames / fps }; continue; }
      hs = err <= 0 ? 5 * h : h * Math.min(5, Math.max(.1, .9 / err ** (1 / 3)));
      if (err > 1) { if (++fails > 31) return { lost: false, failed: true, peak: s.peak, time: frames / fps }; continue; }
      fails = 0;
      if (k1[0] > 0 && k4[0] < 0) s4.peak = Math.max(s4.peak, Math.min(pop, plPeakWithin(s.y, s4.y, h * k1[0], h * k4[0])));
      s = { y: s4.y, peak: Math.max(s4.peak, Math.floor(s4.y)), c: s4.c };
      rem = Math.max(0, rem - h);
    }
    frames++;
    if (Math.floor(s.y) <= 0) return { lost: true, peak: s.peak, time: frames / fps };
  }
  return { lost: false, peak: s.peak, time: horizon, infected: Math.floor(s.y) };
}
// peak of the cubic Hermite through (0, a, slope sa) and (1, b, slope sb)
function plPeakWithin(a, b, sa, sb) {
  const A = sa + sb - 2 * (b - a), B = 3 * (b - a) - 2 * sa - sb, n = Math.max(Math.abs(3 * A), Math.abs(2 * B), Math.abs(sa)) || 1;
  const g = t => (sa + 2 * B * t + 3 * A * t * t) / n;
  let lo = 0, hi = 1;
  for (let i = 0; i < 32; i++) { const m = (lo + hi) / 2; if (g(m) > 0) lo = m; else hi = m; }
  const t = (lo + hi) / 2;
  return a + t * (sa + t * (B + t * A));
}
// rarity chances of a crafted ER at crafting luck l (F, D, C, B, A, S)
function erChances(luck) {
  const l = Math.max(1, luck);
  let w;
  if (l < 2) w = [.05 * (2 - l), .75 * 2 ** (l - 1), .16 * 2.5 ** (l - 1), .03 * 3 ** (l - 1), .009 * 2 ** (l - 1), .001 * 2 ** (l - 1)];
  else if (l < 3) w = [0, .75 * (3 - l), .32 * 2 ** (l - 2), .075 * 4 ** (l - 2), .027 * 2.96296 ** (l - 2), .002 * 2.5 ** (l - 2)];
  else if (l < 4) w = [0, 0, .64, .3 * 3 ** (l - 3), .08 * 2 ** (l - 3), .005 * 2 ** (l - 3)];
  else if (l < 5) w = [0, 0, .64 * .5 ** (l - 4), .9, .16 * 2.5 ** (l - 4), .01 * 2 ** (l - 4)];
  else if (l < 6) w = [0, 0, .32 * .5 ** (l - 5), .9 * (2 / 3) ** (l - 5), .4 * 1.5 ** (l - 5), .02 * 2 ** (l - 5)];
  else if (l < 7) w = [0, 0, .16 * .625 ** (l - 6), .6 * .75 ** (l - 6), .6 * 1.25 ** (l - 6), .04 * 1.25 ** (l - 6)];
  else if (l < 8) w = [0, 0, .1 * .5 ** (l - 7), .45 * (2 / 3) ** (l - 7), .75 * 1.0666667 ** (l - 7), .05 * 1.6 ** (l - 7)];
  else if (l < 9) w = [0, 0, .05 * .4 ** (l - 8), .3 * (2 / 3) ** (l - 8), .8, .08 * 1.25 ** (l - 8)];
  else if (l < 10) w = [0, 0, .02 * .5 ** (l - 9), .2 * .25 ** (l - 9), .8, .1 * 2 ** (l - 9)];
  else if (l < 20) w = [0, 0, .01 * (20 - l) / 10, .05 * .2 ** ((l - 10) / 10), .8 * .75 ** ((l - 10) / 10), .2 * 2 ** ((l - 10) / 10)];
  else if (l < 100) w = [0, 0, 0, .01 * (100 - l) / 80, .6 * .8333 ** ((l - 20) / 80), .4 * 1.25 ** ((l - 20) / 80)];
  else if (l < 65536) w = [0, 0, 0, 0, .5 * .9999 ** (l - 100), .5 * 1.0001 ** (l - 100)];
  else w = [0, 0, 0, 0, 0, 1];
  const s = w.reduce((a, b) => a + b, 0);
  return w.map(x => x / s);
}
// log10 ERP needed to craft an ER at level lv (refine node 111 and the epsilon tree not included)
function erpNeedL(lv) { let e = 2 + lv ** .96 * L(1.5 + .08 * lv); if (lv >= 200) e *= 1 + .025 * (lv - 199); return e; }
// base stats of an ER at level lv before its type and rarity (those are not decompiled); ER upgrade effects from the wiki
function erPreview(pc, lv) {
  const soft = v => { if (v > .3) v = .3 * (v / .3) ** .67; if (v > .5) v = .5 * (v / .5) ** .25; if (v > .8) v = .8 * (v / .8) ** .04; return v; };
  const q = u => { const x = .1 + lv * u * .01; return soft(x / (.9 + x)); };
  let sp = (2 + lv) ** 1.6 * 1.1 ** lv / 75 * pc.upEff[0] * pc.spMul;
  if (pc.sg && pc.sg.on) sp = 10 ** ((L(sp) + pc.sg.spMulL) * pc.sg.spPow);   // Singularity effects, Singular zodiacs and the spread power buffs
  return { sp, inf: q(pc.upEff[1]), st: q(pc.upEff[2]) };
}
// PlG from auto-repeating one stage for `secs` real seconds (clear time `time`), starting at `beat` clears (log10)
function plagueFarmL(pc, t, id, beat, time, secs = 3600) {
  if (!(time > 0)) return NEG;
  if (time >= secs) return plagueRewardL(pc, t, id, beat) + L(secs / time);
  const n = Math.floor(secs / time), r = plagueRewardL(pc, t, id, 0);
  if (pc.noDivide) return r + L(n);
  let s = 0; for (let k = 0; k < Math.min(n, 1e6); k++) s += 1 / (1 + beat + k);
  if (n > 1e6) s += Math.log((1 + beat + n) / (1 + beat + 1e6));
  return r + L(s);
}
// The Plague tab: every stage with the chosen ER (default: equipped), the best stage to farm and the Universe run
function plagueReport(profile, opts = {}, onProgress) {
  const pc = plagueCore(profile), P = pc.P, v = plagueVirus(P, opts.er), sv = { ...pc, virus: v };
  const stages = [];
  for (let t = 0; t < 5; t++) for (let id = 0; id < 12; id++) {
    const g = t * 12 + id, beat = P.stages[t][id].beat;
    const r = simulatePlagueStage(sv, t, id, { maxTime: opts.maxTime });
    stages.push({ t, id, g, beat, open: g <= P.maxStage, ...r, rewardL: plagueRewardL(pc, t, id, beat), farmL: r.win ? plagueFarmL(pc, t, id, beat, r.time) : NEG });
    if (onProgress) onProgress({ done: stages.length });
  }
  const best = stages.filter(s => s.open && s.win).sort((a, b) => b.farmL - a.farmL)[0] || null;
  return { stages, best, universe: simulateUniverse(sv, { horizon: opts.horizon || 3600 }), er: v.idx };
}

// ---------------------------------------------------------------- Singularity (Plague layer)
// Atom thresholds (log10) where an atom gain penalty switches on; between them log10(atoms) grows linearly
const SG_TH = [10, 50, L(1.4) + 154, L(1.6) + 256, L(1.8) + 308, 500, 1000, 2000, 3000, 5000, 1e4, 25000, 5e4, 1e5, 2e5, 5e5, 1e6, 1e9, 1e10, 1e11, 1e12, 1e15];
const SG_READY = L(1.8) + 308;
const SG_MS = [1, 2, 3, 5, 8, 10, 16, 20, 32, 64, 100, 128, 160];   // wiki
const SG_MS_INFO = ['Milestones tab', 'Effects tab', 'keep Plague (PlG rewards no longer divided, with refine node 121)', 'Singularity tree', 'keep Tarot artifacts and golden resources',
  'the count requirement starts rising', 'keep Elements, Minerals and Tarot cards and resources', 'Singularities factor', 'houses and Singular zodiacs', 'Singularity mult factor',
  'particle generator and multiplier base ×(1 + Singularities/100)', 'spark mastery gain ×1.01^Singularities', 'coming soon'];
const SG_MA = [3, 9, 16, 25, 75, 225, 308, 1000, 2700, 6000, 10000];   // log10 atoms, wiki
const SG_MA_INFO = ['sacrifice dust ^1.1', 'Black gem effect ^1.1', 'element factor 1 exponent ×3', 'last node of each element tree costs ÷1e300', 'auto-select the highest Plague stage',
  'not known', 'Atoms factor', 'Singular zodiacs (they need 1e1000 atoms at Singularize)', 'not known', 'particle generator base from max atoms', 'refine points ^ (power from max atoms)'];
const SG_MP_INFO = ['SMP (relic 45)', 'element factors 1 and 2 no longer ^0.001', 'Black gem effect ^1.05 instead of ^0.01', 'sacrifice dust ^1.05 instead of ^0.02',
  'golden resources ^1.02 instead of ^0.25 ÷ 100', 'not known', 'atom gain exponent 1.02 instead of 0.02', 'not known'];
// tree: [display id, what it does, previous nodes, log10 base cost, log10 cost growth, K, p, k] with effect 1 + K·A^p + k·L/(1 + A)
const SG_TREE = [['1', 'Tree factor of the Singularity mult (not decompiled)', [], 300, 5, .1, .6, .01], ['2', 'attack gold ^', [0], 400, 6, .01, .7, .001],
  ['3.1', '1.8e308 atom penalty weaker', [1], 420, 5, 'a', .6, 'b'], ['3.2', '1e500 atom penalty weaker', [1], 420, 5, 'a', .7, 'b'], ['4.1', 'refine points ^', [2], 480, 4, .01, .8, .001],
  ['4.2', 'golden resources ×', [3], 480, 4, 2.5, .75, .25], ['5.1', 'Plague stat effects ×', [4], 520, 10, .1, .64, .01], ['5.2', 'Plague stage rewards ^', [5], 520, 10, .3, .666, .03],
  ['6.1', 'Singularity mult gain nerf weaker (÷ effect)', [6], 600, 10, .5, .6, .05], ['6.2', '1e1000 atom penalty weaker', [7], 600, 10, 'c', .65, 'd'],
  ['7.1', 'Singular zodiac level (mult part) ×', [8], 800, 10, .06, .6, .006], ['7.2', 'Singular zodiac level (count part) ×', [9], 800, 10, .06, .6, .006],
  ['8', 'every other node ×', [10, 11], 1000, 10, .01, .6, .001]];
// effects: [dict, key, what it does, wiki value (log10; null = not known), unlock (wiki/assumed), applied here, unlock text]
const SG_EFF = [
  ['sing', 'GoldGainPow', 'attack gold ^', c => L(1 + .02 * c.s), c => true, true, 'with the Effects tab'],
  ['sing', 'AtomsGainPow', 'atom gain ^', c => L(1 + .005 * c.s), c => c.RN(130) > 0, true, 'refine node 131'],
  ['sing', 'SpreadSpeedMult', 'spread power ×', c => L(sc(1 + (c.s + 1) ** 2 / 5, 1000, .1)), c => c.RN(121) > 0, true, 'refine node 122 (assumed)'],
  ['sing', 'RefinePoints', 'refine points ×', null, c => c.RN(133) > 0, false, 'refine node 134'],
  ['sing', 'GoldenResourcesMult', 'golden resources ×', c => 1.6 * L(1 + .2 * c.s), c => c.RN(131) > 0, true, 'refine node 132'],
  ['sing', 'SecondSingLevelMult', 'Singular zodiac level ×', c => .5 * L(1 + .1 * Math.max(1, c.s - 30)), c => c.ms[8], false, 'Singularity milestone 9'],
  ['sing', 'MasteryGain', 'spark mastery ×', null, c => false, false, 'Particles (not modelled)'],
  ['atoms', 'GoldenResourcesMult', 'golden resources ×', c => L(1 + lAdd(c.aL, 0) ** 2 / 1e4), c => true, true, 'with the Effects tab (assumed)'],
  ['atoms', 'BlackGemMult', 'Black gem effect × (softcap not known)', c => .025 * Math.max(0, c.aL), c => true, false, 'with the Effects tab (assumed)'],
  ['atoms', 'LuckPow', 'zodiac luck ^', c => L(Math.max(1, 1 + (c.aL - 1000) / 1e4)), c => true, true, 'with the Effects tab (assumed); above 1e1000 atoms'],
  ['atoms', 'RefinePointsPow', 'refine points ^ (from max atoms)', c => L(c.rfpMaxPow), c => c.ma[10], true, 'atoms milestone 11'],
  ['atoms', 'MaxAtomsGenBase', 'particle generator base × (from max atoms)', c => L(1 + .1 * Math.max(0, c.maxL) / 1000), c => c.ma[9], false, 'atoms milestone 10'],
  ['mult', 'SpreadSpeedMult', 'spread power ×', c => 2 * c.multL, c => true, true, 'with the Effects tab (assumed)'],
  ['mult', 'RefinePoints', 'refine points ×', null, c => c.RN(128) > 0, false, 'refine node 129'],
  ['mult', 'LuckPow', 'zodiac luck ^', c => L(1 + lAdd(c.multL, 0) / 25), c => c.RN(134) > 0, true, 'refine node 135'],
  ['mult', 'FirstSingLevelMult', 'Singular zodiac level ×', c => Math.max(0, .4 * (lAdd(c.multL, 0) - L(25))), c => c.ms[8], false, 'Singularity milestone 9'],
  ['mult', 'AlphaBetaGenBase', 'Alpha and Beta generator base ×', null, c => c.RN(145) > 0, false, 'refine node 146'],
  ['mult', 'AllGenBase', 'every particle generator base ×', null, c => c.RN(154) > 0, false, 'refine node 155']];
const SG_BUFFS = [[32, 'sacrifice dust ^1.05'], [128, 'sacrifice dust ^1.01'], [200, 'spread power ×10'], [400, 'sacrifice dust ^1.03'], [600, 'spread power ^1.01']];
const SG_ZSTAT = ['Fire factor 3 ×', 'sacrifice points gain ^', 'attack exponent ×', 'Earth factor 3 ×', 'PlP per PlG ×', 'golden resources ×', 'Wind factor 3 ×', 'VE on dissolve ×',
  'Black gem effect ^', 'Water factor 3 ×', 'base spread power ×', 'Singularity mult boost (factor not decompiled)'];
function singularityFromSave(save) {
  const g = save.singularity || {};
  const reached = (k, n) => Array.from({ length: n }, (_, i) => !!(((g[k] || [])[i]) || {}).reached);
  const dict = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, { effectL: v && v.effect !== undefined ? bigL(v.effect) : null, unlocked: v && v.unlocked !== undefined ? !!v.unlocked : null }]));
  const n = x => { const v = Number(x); return Number.isFinite(v) ? v : num0(x); };   // exact for plain numbers
  const zod = z => ({ sign: enumIdx(z.sign, SIGNS), rarity: Math.max(0, enumIdx(z.rarity, RARITIES)), level: n(z.level), locked: !!z.locked });
  return {
    count: n(g.singularity ?? 0), multL: g.singMult === undefined ? 0 : Math.max(0, bigL(g.singMult)), atomsL: g.atoms === undefined ? 0 : bigL(g.atoms),
    factorsL: Object.fromEntries(Object.entries(g.singFactors || {}).map(([k, v]) => [k, v && v.factor !== undefined ? bigL(v.factor) : null])),
    ms: reached('singMilestonesSingularity', 13), ma: reached('singMilestonesAtoms', 11), mp: reached('singMilestonesProg', 8),
    bonus: { sing: dict(g.singBonusesSing), atoms: dict(g.singBonusesAtoms), mult: dict(g.singBonusesSingMult) },
    tree: Array.from({ length: 13 }, (_, i) => { const t = (g.treeNodes || {})[i] || {}; return { level: n(t.level ?? 0), asc: n(t.ascension ?? 0) }; }),
    inv: Object.values(g.inventory || {}).filter(Boolean).map(zod).filter(z => z.sign >= 0), houses: Object.values(g.housesInventory || {}).filter(Boolean).map(zod).filter(z => z.sign >= 0),
    pity: SIGNS.map(s => !!(g.pityCounter || {})[s]), pityEst: g.pityCounterEst === undefined ? 12 : n(g.pityCounterEst),
    maxAtomsL: bigL((save.leaderboard || {}).maxAtoms)
  };
}
// count requirement (log10 atoms) for the next Singularity at count n
function singReqL(n) {
  if (n < 10) return SG_READY;
  if (n < 20) return 120 + 20 * n;
  if (n < 25) return 520 + 16 * (n - 20);
  if (n < 50) return 600 + 16 * (n - 25);
  if (n < 70) return 1000 + 10 * (n - 50);
  if (n < 100) return 1200 + n * (n - 70);
  return 4200 * 1.1 ** (n - 100);
}
// refine point power from max atoms (milestone 11 of the atoms list)
function rfpMaxAtomsPow(maxL) {
  let x = 1 + (Math.max(lAdd(maxL, 0), 1e4) - 1e4) / 1e5;
  for (const [a, q] of [[2, .25], [5, .04], [10, .01]]) if (x > a) x = a * (x / a) ** q;
  return x;
}
const SG_LVSC = [[3, .8], [5, .6], [7, .4], [10, .2], [12, .1]];
const sgSCL = xL => { for (const [a, q] of SG_LVSC) if (xL >= L(a)) xL = L(a) + q * (xL - L(a)); return xL; };   // zodiac level softcaps, in log10
// a Singular zodiac's stat value at score s
function singZodiacStat(k, s) {
  switch (k) {
    case 0: case 3: case 6: return sc(1.05 + .05 * s, 1.3, .4);
    case 1: return sc(1.02 + .01 * s, 1.2, .25);
    case 2: return sc(1.02 + .04 * s, 1.25, .3);
    case 4: return 100 ** (s - .5);
    case 5: return 5 + 7 * s;
    case 7: return sc((2 + s) ** s, 1e10, .2);
    case 8: return sc(1.03 + .02 * s, 1.12, .2);
    case 9: return sc(1.07 + .06 * s, 1.3, .5);
    case 10: return 3 + 7 * s;
    default: return sc(1.06 + .14 * s, 2, .35);
  }
}
const singZodiacScore = z => (1 + .03 * z.level) * 1.04 ** z.rarity;
// active stats: the sign's own stat, then the next ones of its element (Divine and up 2, Rainbow and up 3)
const singZodiacStats = z => { const e = z.sign % 4, st = Math.floor(z.sign / 4), n = z.rarity < 8 ? 1 : z.rarity < 13 ? 2 : 3; return Array.from({ length: n }, (_, i) => 3 * e + (st + i) % 3); };
const sgN = S => ({ ...S, multL: S.multL ?? 0, atomsL: S.atomsL ?? NEG, maxAtomsL: S.maxAtomsL ?? NEG });   // log10 values come back as null from localStorage
// Everything Singularity computes from the save: node effects and costs, effects, zodiac stats, atom gain per local second (log10)
function singCore(p) {
  const S = sgN(p.singularity || singularityFromSave({})), N = ((p.minerals || {}).nodes) || [], RN = k => N[k] || 0;
  const achSet = new Set(p.achList || []), rl = relicEffects(p.attacks || { relics: [] }, k => achSet.has(k));
  const PG = ptGrades(p), pm = ptMods(p), s = S.count, rank = PG.rank, started = s >= 1, eu = S.ms[1], tu = S.ms[3], zu = S.ms[8], ach680 = achSet.has(680);
  const rk = rank >= 11 ? 1 + .1 * rank : 1, rk2 = rank >= 17 ? 1 + .05 * rank : 1, KK = { a: .1 * rk, b: .01 * rk, c: .2 * rk2, d: .02 * rk2 }, kv = v => typeof v === 'string' ? KK[v] : v;
  const raw = (i, lv, A) => { if (lv < 1 && A < 1) return 1; const T = SG_TREE[i], Ae = A >= 150 ? 150 * (A / 150) ** .365561 : A; return 1 + kv(T[5]) * Ae ** T[6] + kv(T[7]) * lv / (1 + Ae); };
  const n12 = raw(12, S.tree[12].level, S.tree[12].asc);
  const nodeEff = (i, lv, A) => { let e = raw(i, lv, A); if (i !== 12 && n12 > 1) e *= n12; if (i === 5 && PG.tetr >= 20) e *= (1.1 + (PG.pent >= 8 ? .01 * PG.pent : 0)) ** A; return e; };
  const NE = S.tree.map((t, i) => nodeEff(i, t.level, t.asc)), Nt = i => tu && NE[i] > 1 ? NE[i] : 1;
  const r70 = rl.owned(70) ? 1 + .002 * (rank >= 35 ? 1 + .01 * rank : 1) * rl.x(70) : 1, r68 = rl.owned(68) ? 1 + .005 * rl.x(68) : 1;
  const nodeCostL = (i, lv, A) => { const Lc = RN(168) ? Math.min(5, lv) : lv; let c = SG_TREE[i][3] + SG_TREE[i][4] * Lc * (A + 1); if (A >= 100) c *= (A / 100) ** 2; return c / r70; };
  const step = RN(171) ? 5 : RN(166) ? 4 : RN(162) ? 2 : 1, nextLv = lv => Math.min(10, (Math.floor(lv / step) + 1) * step);
  const purchased = i => S.tree[i].level >= 1 || S.tree[i].asc >= 1, nodeOpen = i => SG_TREE[i][2].every(purchased);
  const maxL = Math.max(S.maxAtomsL, S.atomsL), ctx = { s, multL: S.multL, aL: S.atomsL, maxL, RN, ms: S.ms, ma: S.ma, rfpMaxPow: rfpMaxAtomsPow(maxL) };
  const eff = SG_EFF.map(([d, key, what, f, un, used, unlock]) => { const sv = (S.bonus[d] || {})[key] || {}; const valueL = sv.effectL ?? (f ? f(ctx) : null);
    return { d, key, what, valueL, fromSave: sv.effectL != null, on: eu && (sv.unlocked ?? un(ctx)), saveUnlock: sv.unlocked != null, used, unlock }; });
  const E = (d, key) => { const e = eff.find(x => x.d === d && x.key === key); return e && e.on && e.valueL > 0 ? e.valueL : 0; };
  // Singular zodiacs in houses
  const Z = Array(12).fill(1);
  if (zu) for (const z of S.houses) { const sc0 = singZodiacScore(z); for (const k of singZodiacStats(z)) Z[k] *= singZodiacStat(k, sc0); }
  const Zon = k => zu && Z[k] > 1 ? Z[k] : 1;
  const lvMult = 10 ** sgSCL(Math.max(0, .4 * (lAdd(S.multL, 0) - L(25)))) * (NE[10] > 1 ? NE[10] : 1);
  const lvSing = 10 ** sgSCL(Math.max(0, .5 * L(1 + .1 * Math.max(1, s - 30)))) * (NE[11] > 1 ? NE[11] : 1);
  // atom gain: singMult ^ 0.02 (1.02 with progression milestone 7), effects and buffs ^, penalties ^(1/v)
  const v308 = NE[2] > 1 ? 1 + 7 / NE[2] : 8, v500 = NE[3] > 1 ? 1 + 19 / NE[3] : 20, v1000 = NE[9] > 1 ? 1 + 29 / NE[9] : 30;
  const v10 = RN(127) ? 2 / (1 + 10 * RN(127) / 100) : 2;   // refine node 128: 10 % per level (wiki)
  const pens = [[10, v10, RN(127) < 10, 'refine node 128 weakens it, maxed removes it'], [50, 1.2, !RN(125), 'refine node 126 removes it'], [L(1.4) + 154, 1.18, !RN(126), 'refine node 127 removes it'],
    [L(1.6) + 256, 1.4, rank < 30, 'Rank 30 removes it'], [SG_READY, v308, true, 'tree node 3.1'], [500, v500, true, 'tree node 3.2'], [1000, v1000, true, 'tree node 6.2'], [2000, 2, true], [3000, 1.5, true],
    [5000, RN(155) ? 1 + 1 / 1.1 : 2, true, 'refine node 156'], [1e4, 1 + (RN(156) ? 49 / 1.2 : 49) / pm.blue, true, 'refine node 157, Blue spark'], [25000, pm.et16 > 1 ? 1 + 9 / pm.et16 : 10, true, 'epsilon tree node A2'], [5e4, 5, true],
    [1e5, 10, true], [2e5, 20, true], [5e5, 50, true], [1e6, 100, true], [1e9, 1000, true], [1e10, 1e4, true], [1e11, 1e5, true], [1e12, 1e6, true], [1e15, 1e100, true]].map(([th, v, on, note]) => ({ th, v, on, note }));
  // Tarot challenges that add a penalty while they run: Kings (attack level, Fire, best mineral level, best level) and the Moon (Moon quality)
  const T = p.tarot ? tN(p.tarot) : null, ci = (s2, id) => !!(T && T.chal && ((T.chal[s2] || [])[id] || {}).in);
  const moon = ((p.unity || {}).equipped || []).find(z => z.planet === 3), chal = [];
  if (ci(0, 13)) { const A = (p.attacks || {}).level || 0; chal.push(['King of Swords', (1e5 + A) / (100 + A)]); }
  if (ci(1, 13)) { const F = lAdd(((p.elements || {}).amountL || [])[0] ?? NEG, 0); chal.push(['King of Wands', (1e5 + F) / (100 + F)]); }
  if (ci(2, 13)) { const B = (p.minerals || {}).best || 0; chal.push(['King of Pentacles', (1e4 + B) / (10 + B)]); }
  if (ci(3, 13)) { const C = (T.counters || {}).bestLevel13 || 0; chal.push(['King of Cups', (1000 + C) / (10 + C)]); }
  if (ci(4, 18)) { const M = moon ? L((moon.quality || 0) + 1) : 0; chal.push(['The Moon', (5e4 + M) / (100 + M)]); }
  const chalV = chal.reduce((a, [, v]) => a * v, 1);
  const e0 = S.mp[6] ? 1.02 : .02, agp = 10 ** E('sing', 'AtomsGainPow');
  const relicOn = aL => r68 > 1 && (ach680 || aL >= 6);
  const growthL = (multL, aL) => { let G = multL * e0 * agp; if (relicOn(aL)) G *= r68; for (const q of pens) if (q.on && aL >= q.th) G /= q.v; return G / chalV; };
  const breaks = r68 > 1 && !ach680 ? [...SG_TH, 6].sort((a, b) => a - b) : SG_TH;
  const nerf = tu && NE[8] > 1 ? .5 / NE[8] : .5;
  const fl = Object.values(S.factorsL), factorPL = fl.length && fl.every(v => v !== null) ? fl.reduce((a, b) => a + b, 0) : null;
  const buffOn = th => ach680 || S.atomsL >= th;
  const mods = !started ? SG0 : {
    on: true, started, goldPow: 10 ** E('sing', 'GoldGainPow') * Nt(1), atkExp: Zon(2), f1M: S.ma[2] ? 3 : 1, f12Pow: S.mp[1] ? 1 : .001, f3Mul: [0, 3, 6, 9].map(Zon),
    ppgL: L(Zon(4)), rewardPow: Nt(7), statMulL: L(Nt(6)), spMulL: E('mult', 'SpreadSpeedMult') + E('sing', 'SpreadSpeedMult') + L(Zon(10)) + (buffOn(200) ? 1 : 0), spPow: buffOn(600) ? 1.01 : 1,
    goldenL: E('atoms', 'GoldenResourcesMult') + E('sing', 'GoldenResourcesMult') + L(Nt(5)) + L(Zon(5)), goldenPost: S.mp[4] ? 1 : 2,
    rfpPow: Nt(4) * (S.ma[10] ? ctx.rfpMaxPow : 1), luckPow: 10 ** (E('atoms', 'LuckPow') + E('mult', 'LuckPow')), elemCutL: S.ma[3] ? 300 : 0 };
  return { S, RN, rl, s, started, eu, tu, zu, ach680, NE, Nt, nodeEff, nodeCostL, nextLv, step, purchased, nodeOpen, r68, r70, eff, E, Z, lvMult, lvSing, zodiacLevel: lvMult * lvSing,
    pens, chal, chalV, e0, agp, growthL, breaks, nerf, factorPL, passive: RN(150) > 0, unlocked: RN(120) > 0, buffOn, mods, maxL };
}
// what the other stages read from Singularity: neutral (SG0) before the first Singularity
const SG0 = { on: false, started: false, goldPow: 1, atkExp: 1, f1M: 1, f12Pow: 1, f3Mul: [1, 1, 1, 1], ppgL: 0, rewardPow: 1, statMulL: 0, spMulL: 0, spPow: 1, goldenL: 0, goldenPost: 0, rfpPow: 1, luckPow: 1, elemCutL: 0 };
let sgLast = null;
function singMods(p) {
  const S = p && p.singularity;
  if (!S || !(S.count >= 1)) return SG0;
  if (sgLast && sgLast.S === S && sgLast.m === p.minerals && sgLast.a === p.attacks && sgLast.ach === p.achList) return sgLast.mods;
  const mods = singCore(p).mods;
  sgLast = { S, m: p.minerals, a: p.attacks, ach: p.achList, mods };
  return mods;
}
// Singularity local speed: Tarot local speed bonus ^ power (0.06, +0.02 refine node 136, + Rank part) × game speed (log10)
function singLocal(p, c) {
  const rank = ptGrades(p).rank, white = ptMods(p).white;
  let pow = .06 + (c.RN(135) ? .02 : 0);
  if (rank >= 10) { let x = .01 * Math.sqrt(rank); if (x > .1) x = .1 * (x / .1) ** .1; pow += x; }
  const T = p.tarot ? tN(p.tarot) : null, tl = T ? tarotState(p, T).lsbL : 0;
  const bonusL = tl * pow + (white > 1 ? L(white) : 0);   // White spark
  return { pow, tarotL: tl, white, bonusL, lsL: bonusL + L(p.gameSpeed || 1) };
}
// Grow atoms (log10) for at most maxT local seconds or until they reach targetL, exactly piecewise between the thresholds. With
// refine node 151 and pgL = log10(product of factors − 1) the multiplier also grows by its Singularize gain per second above 1.8e308.
function singGrow(c, multL, aL, targetL = Infinity, maxT = Infinity, pgL = null) {
  let t = 0;
  for (let it = 0; it < 50000 && aL < targetL && t < maxT; it++) {
    const G = c.growthL(multL, aL);
    if (!(G > 0)) return { t: maxT, aL, multL, stuck: true };
    const end = Math.min(targetL, c.breaks.find(b => b > aL) ?? Infinity);
    let dt = (end - aL) / G, full = true;
    if (dt > maxT - t) { dt = maxT - t; full = false; }
    if (c.passive && pgL !== null && aL >= SG_READY) {
      const rL = pgL - c.nerf * multL, dtM = 10 ** (multL + L(10 ** .01 - 1) - rL);
      if (dtM < dt) { aL += G * dtM; multL = lAdd(multL, rL + L(dtM)); t += dtM; continue; }
      multL = lAdd(multL, rL + L(dt));
    }
    aL = full ? end : aL + G * dt; t += dt;
  }
  return { t, aL, multL };
}
const singGainL = (c, pgL, multL) => pgL === null ? null : pgL - c.nerf * multL;   // log10 of the Singularize gain at mult multL
// The Singularity tab: status, growth, upcoming thresholds, Singularize timing (with the gain the game shows, opts.gainL, log10), tree advice
function singularityReport(profile, opts = {}) {
  const c = singCore(profile), S = c.S, ls = singLocal(profile, c), rs = 10 ** ls.lsL, n = S.count, aL = S.atomsL, mL = S.multL;
  const reqL = singReqL(n), real = t => t / rs;
  const pgL = opts.gainL != null && Number.isFinite(opts.gainL) ? opts.gainL + c.nerf * mL : c.factorPL !== null ? lSub(c.factorPL, 0) : null;
  const gainL = singGainL(c, pgL, mL);
  // upcoming events above the current atoms
  const ev = [];
  for (const q of c.pens) if (q.on) ev.push({ L: q.th, kind: 'penalty', what: 'atom gain ^1/' + (Math.round(q.v * 1e4) / 1e4) + (q.note ? ' (' + q.note + ')' : '') });
  if (c.r68 > 1 && !c.ach680) ev.push({ L: 6, kind: 'buff', what: 'relic 69: atom gain ^' + (Math.round(c.r68 * 1e4) / 1e4) });
  if (!c.ach680) for (const [th, w] of SG_BUFFS) ev.push({ L: th, kind: 'buff', what: w });
  SG_MA.forEach((th, i) => { if (!S.ma[i]) ev.push({ L: th, kind: 'milestone', what: 'atoms milestone ' + (i + 1) + ' (wiki requirement; counts at your next Singularity): ' + SG_MA_INFO[i] }); });
  if (n >= 1) { ev.push({ L: SG_READY, kind: 'ready', what: 'Singularize possible' }); if (reqL > SG_READY) ev.push({ L: reqL, kind: 'count', what: 'requirement for Singularity ' + (n + 1) }); }
  const events = ev.filter(e => e.L > aL).sort((a, b) => a.L - b.L).slice(0, 16).map(e => { const g = singGrow(c, mL, aL, e.L, Infinity, pgL); return { ...e, time: real(g.t), GL: c.growthL(g.multL, e.L) }; });
  // Singularize timing: k quick Singularities at 1.8e308 (mult only), then one run to the count requirement
  let plan = null;
  if (n >= 1) {
    const runs = [];
    let m = mL, a = aL, t = 0, worse = 0, bestT = Infinity;
    for (let k = 0; k <= (pgL === null ? 0 : 200); k++) {
      const g = singGrow(c, m, a, reqL, Infinity, pgL), tot = t + g.t;
      runs.push({ k, time: real(tot), multL: pgL === null ? g.multL : lAdd(g.multL, singGainL(c, pgL, g.multL)) });
      if (!Number.isFinite(tot) || reqL <= SG_READY) break;
      if (tot >= bestT) { if (++worse > 8) break; } else { bestT = tot; worse = 0; }
      const q = singGrow(c, m, a, SG_READY, Infinity, pgL);
      t += q.t; m = lAdd(q.multL, singGainL(c, pgL, q.multL)); a = 0;
    }
    const best = runs.reduce((b, r) => r.time < b.time ? r : b, runs[0]);
    // the next few runs when every Singularize also raises the count (count below 10) or at the requirement
    const cycles = [];
    if (pgL !== null) { let m2 = best.multL; for (let j = 1; j <= 5; j++) { const g = singGrow(c, m2, 0, singReqL(n + j), Infinity, pgL); cycles.push({ n: n + j + 1, time: real(g.t), multL: g.multL }); m2 = lAdd(g.multL, singGainL(c, pgL, g.multL)); } }
    plan = { runs, best, cycles, now: aL >= SG_READY && (best.k >= 1 || aL >= reqL) };
  }
  // tree: every node, what the next buy costs and does; nodes 3.1, 3.2 and 6.2 timed on a fresh run to the next target
  const tgtL = Math.max(SG_READY, reqL), base = singGrow(c, mL, 0, tgtL, Infinity, null).t;
  const holdL = n < 1 ? Infinity : aL >= reqL ? reqL : aL >= SG_READY ? SG_READY : Infinity;
  const tree = SG_TREE.map((T, i) => {
    const t = S.tree[i], open = c.nodeOpen(i), maxed = t.level >= 10, nl = c.nextLv(t.level), costL = maxed ? NEG : c.nodeCostL(i, t.level, t.asc);
    const o = { i, id: T[0], what: T[1], level: t.level, asc: t.asc, open, maxed, nextLevel: maxed ? null : nl, costL, effect: c.NE[i], effectNext: maxed ? null : c.nodeEff(i, nl, t.asc),
      canBuy: c.tu && open && !maxed && aL >= costL, canAscend: c.tu && open && maxed && t.asc < 1000, prev: T[2].map(j => SG_TREE[j][0]) };
    if (o.canBuy) {
      o.free = aL - costL >= holdL;
      o.regrow = o.free ? 0 : real(singGrow(c, mL, aL - costL, aL, Infinity, pgL).t);
      if ([2, 3, 9].includes(i)) {
        const q = { ...profile, singularity: { ...S, tree: S.tree.map((x, j) => j === i ? { ...x, level: nl } : x) } };
        o.saved = real(base - singGrow(singCore(q), mL, 0, tgtL, Infinity, null).t);
      }
      if (i === 8 && gainL !== null) o.gainRatioL = mL * (c.nerf - .5 / Math.max(1, o.effectNext));
    }
    return o;
  });
  const buyable = tree.filter(o => o.canBuy);
  const speed = buyable.filter(o => o.saved > 0 && (o.free || o.saved > o.regrow)).sort((a, b) => b.saved - a.saved)[0];
  const advice = speed ? { node: speed.i, why: 'speed' } : buyable.filter(o => o.free).sort((a, b) => a.costL - b.costL)[0] ? { node: buyable.filter(o => o.free).sort((a, b) => a.costL - b.costL)[0].i, why: 'free' } :
    buyable.length ? { node: buyable.slice().sort((a, b) => a.regrow - b.regrow)[0].i, why: 'cheapest' } : null;
  return { n, multL: mL, atomsL: aL, reqL, ready: n < 1 || aL >= SG_READY, countUp: n < 1 || aL >= reqL, GL: c.growthL(mL, aL), ls, rs, pgL, gainL, gainFrom: opts.gainL != null && Number.isFinite(opts.gainL) ? 'input' : c.factorPL !== null ? 'save' : null,
    nerf: c.nerf, passive: c.passive, events, plan, tree, advice, tgtL, chal: c.chal, unlocked: c.unlocked };
}

// ---------------------------------------------------------------- Particles (Singularity layer, unlocked by refine node 137)
const PT_NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'], PT_UPG = ['Generator', 'Multiplier', 'Empowerer', 'Tetrator'], PT_GRADES = ['Rank', 'Tier', 'Tetr', 'Pent'];
const PT_KEYS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'], PT_UKEYS = ['generator', 'multiplier', 'empowerer', 'tetrator'];
const PT_COST = [[0, L(1.5)], [1, L(5)], [3, L(20)], [25, 8]];   // log10 base cost and growth per level
// level scalings [from level, k, form]: cost ^(1 + k(L − from)); form 2: ^(1 + k(L − from)²); form 1: 10^(log10(cost + 1)^(1 + k(L − from)))
const PT_SCALE = [[[500, .01], [1000, .025], [1e4, .1], [2e4, .001, 1]], [[200, .02], [400, .05], [4000, .25], [7000, .002, 1]],
  [[60, .06], [120, .2], [1500, .01, 2], [2000, .005, 1]], [[5, .333], [50, .666], [100, 1], [200, .025, 1]]];
const PT_PREQ = [20, 50, 50, 50];   // log10 prestige requirement
const PT_MS = [[0, 3, 5, 8, 10, 11, 12, 14, 17, 18, 20, 30, 32, 35, 50, 80, 150, 500], [1, 2, 3, 5, 10, 20, 200], [1, 2, 3, 8, 10, 20], [1, 2, 3, 5, 8, 10, 25]];
const PT_MS_INFO = [
  ['Alpha generator base × Rank', 'Rank factor of the Singularity mult (not decompiled)', 'Alpha generator base ×(1 + 0.1 × its level), ×3 stronger with refine node 141', 'attack exponent ×(1 + 0.05 × Rank)',
    'Singularity local speed power + 0.01·√Rank', 'Singularity tree nodes 3.1 and 3.2 stronger', 'Beta generator base ×(1 + 0.25 × its level)', 'zodiac luck ^(1 + Rank/100)', 'Singularity tree node 6.2 stronger',
    'refine node 143 stronger (wiki; not found in the code)', 'golden resources ×10·(Rank + 1)·(Tier + 1)', 'removes the 1.6e256 atom penalty', 'sacrifice dust ^1.1 (not modelled)', 'relic 71 stronger with Rank',
    'the Rank attack exponent bonus ×10', 'every generator base ×1.01^(equipped reticulum level)', 'spark mastery gain ×1.01^Rank', 'epsilon tree efficiency (not decompiled)'],
  ['first Beta generator level free; Alpha generator base ×(Beta + 1)^0.2; Beta generator base × Tier', 'Alpha generator and multiplier base × Tier, Alpha multiplier ×(1 + 0.5 × its level)',
    'refine points ^(1 + 0.001·Rank + 0.01·Tier)', 'Tier factor of the Singularity mult (not decompiled)', 'relic 73 stronger with Tier', 'relic 60 ×(1 + 0.1·Tier)', 'epsilon tree efficiency (not decompiled)'],
  ['first Gamma generator level free; Beta generator base ×(Gamma + 1)^0.25; zodiac luck ^(1 + Tier/100 + Tetr/10)', 'attack gold ^(1 + 0.01·Tetr)', 'relic 72 ^(1 + 0.2·Tetr)',
    'Tetr factor of the Singularity mult (not decompiled)', 'every generator base ×1.2^Tetr', 'Singularity tree node 4.2 ×1.1^ascensions'],
  ['first Delta generator level free; Gamma generator base ×(Delta + 1)^0.25; golden resources ^(1 + 0.1·Pent + 0.04·Tetr + 0.01·Tier)', 'relics 70 and 73 stronger with Pent',
    'every generator base ×2^Pent', 'Pent factor of the Singularity mult (not decompiled)', 'the Tetr 20 bonus +0.01 per Pent', 'epsilon tree efficiency (not decompiled)', 'refine points ^(1 + 0.01·Pent)']];
const SPARK_TYPES = ['Red', 'Orange', 'Yellow', 'Green', 'Cyan', 'Blue', 'Purple', 'Pink', 'White', 'Black'];
const SPARK_RAR = ['F', 'E', 'D', 'C', 'C+', 'B', 'B+', 'A', 'A+', 'S', 'SS', 'SSS', '4S', 'Star'];
const SPARK_USE = ['Singularity mult factor (not decompiled)', 'attack exponent ×', 'attack gold ^', 'zodiac luck ^', 'particle empowerers ×', '1e10000 atom penalty weaker',
  'Plague stage rewards ^', 'spark mastery gain ×', 'Singularity local speed ×', 'refine points ^'];
// epsilon tree: id 0 = E, 1-2 = D, 3-6 = C, 7-14 = B, 15-30 = A (a binary heap); what the A nodes do (wiki names, code consumers)
const ET_NAME = i => i === 0 ? 'E' : i < 3 ? 'D' + i : i < 7 ? 'C' + (i - 2) : i < 15 ? 'B' + (i - 6) : 'A' + (i - 14);
const ET_INFO = ['Red and Blue spark base mastery ×', 'atom penalty at 1e25000 weaker', 'Orange spark base mastery ×', 'attack HP ^(1/effect)', 'Yellow spark base mastery ×', 'sacrifice dust ^',
  'Green spark base mastery ×', 'golden resources ^', 'Cyan spark base mastery ×', 'particle generator base ×effect per 67 levels', 'Purple spark base mastery ×', 'reticulum craft requirement ^(1/effect)',
  'Pink spark base mastery ×', 'spark luck ×', 'White and Black spark base mastery ×', 'spark epsilon effect ×'];
const ET_COST = i => i === 0 ? 10 : i < 3 ? 7 : i < 7 ? 4 : i < 15 ? 2 : 1;   // wiki base ETP cost per level
const sparkRarIdx = v => { if (typeof v === 'number') return v; const s = String(v ?? '').replace(/_?plus$/i, '+').replace(/^(SSSS|FourS|S4)$/i, '4S'); const i = SPARK_RAR.findIndex(r => r.toLowerCase() === s.toLowerCase()); return i >= 0 ? i : Number.isFinite(+v) ? +v : 0; };
function particlesFromSave(save) {
  const P = save.particles || {}, n = x => { const v = Number(x); return Number.isFinite(v) ? v : num0(x); };
  const spark = s => { const o = { type: enumIdx(s.type, SPARK_TYPES), rarity: sparkRarIdx(s.rarity), masteryL: bigL(s.baseMastery), locked: !!s.locked };
    if (s.effect !== undefined) o.effect = bigN(s.effect); if (s.epsilonEffect !== undefined) o.epsL = bigL(s.epsilonEffect); return o; };
  const sparks = o => Object.values(o || {}).filter(s => s && typeof s === 'object').map(spark).filter(s => s.type >= 0);
  return {
    amtL: PT_KEYS.map(k => bigL(P[k])), presL: PT_KEYS.slice(0, 4).map(k => bigL(P[k + 'Prestiged'])),
    lv: PT_KEYS.slice(0, 4).map(k => PT_UKEYS.map(u => n((((P[k + 'Production'] || {})[u]) || {}).level ?? 0))),
    rank: n(P.rank ?? 0), tier: n(P.tier ?? 0), tetr: n(P.tetr ?? 0), pent: n(P.pent ?? 0),
    capL: P.epsilonCapacity === undefined ? 4 : bigL(P.epsilonCapacity), etp: n(P.ETP ?? 0), totalEtp: n(P.totalETP ?? 0),
    masteryL: bigL(P.sparkMastery), spawned: n(P.sparksSpawned ?? 0), spawnedTotal: n(P.sparksSpawnedTotal ?? 0), inv: sparks(P.sparkInventory), eq: sparks(P.equippedSparks),
    et: Array.from({ length: 31 }, (_, i) => { const e = (P.epsilonTreeNodes || {})[i] || {}, o = { level: n(e.level ?? 0), unlocked: !!e.unlocked }; if (e.effect !== undefined) o.effect = bigN(e.effect); return o; })
  };
}
// grades: from the Particles part of the profile (profiles stored before it kept them on the Singularity part)
function ptGrades(p) {
  const P = (p && p.particles) || (p && p.singularity) || {};
  return { rank: P.rank || 0, tier: P.tier || 0, tetr: P.tetr || 0, pent: P.pent || 0 };
}
const ptSpark = (P, t) => { let e = 1; for (const s of (P && P.eq) || []) if (s.type === t && s.effect > 0) e = s.effect; return e; };   // P.sparkEffects[t]
const ptET = (P, i) => { const e = (((P && P.et) || [])[i] || {}).effect; return Number.isFinite(e) && e > 1 ? e : 1; };   // epsilon tree effects are only known when the save stores them
const spawnedSC = x => { let s = x > 1e5 ? Math.floor(1e5 * (x / 1e5) ** .75) : x; if (s > 110000) s = Math.floor(110000 * (s / 110000) ** .25); if (s > 125000) s = Math.floor(125000 * (s / 125000) ** .1); return s; };
const etpBase = t => t < 18 ? 1000 + 500 * t : 10000 + 100 * (t - 18);
const etpPrice = (t, Q) => Math.min(1e5, Math.max(1000, etpBase(t) - Q));
function sumETP(start, count, step, Q) { let s = 0; for (let i = 0; i < count; i++) s += etpPrice(start + i * step, Q); return s; }
const sparkCost = s => s <= 90 ? 1000 + 100 * s : s <= 9090 ? 1e4 + 10 * (s - 90) : 1e5;
// what the other stages read from Particles: neutral (PT0) without grades, equipped sparks or known epsilon tree effects
const PT0 = { on: false, atkExp: 1, goldPow: 1, hpDiv: 1, luckPow: 1, rfpPow: 1, goldenMul: 1, goldenPow: 1, rewardPow: 1, r59Mul: 1, r69Mul: 1, white: 1, blue: 1, et16: 1 };
let ptLast = null;
function ptMods(p) {
  const P = p && p.particles, G = ptGrades(p), N = ((p && p.minerals) || {}).nodes || [], RN = k => N[k] || 0;
  if (ptLast && ptLast.P === P && ptLast.N === N && ptLast.S === (p && p.singularity)) return ptLast.mods;
  const { rank, tier, tetr, pent } = G, sp = t => ptSpark(P, t), et = i => ptET(P, i);
  const lsc = x => x > 2 ? 2 * (x / 2) ** .2 : x, mL = P && Number.isFinite(P.masteryL) ? P.masteryL : NEG;
  const m = {
    atkExp: (rank >= 8 ? 1 + .05 * rank * (rank >= 50 ? 10 : 1) : 1) * sp(1) * (RN(187) ? Math.min(10, Math.max(1, 1 + .1 * mL)) : 1),
    goldPow: (RN(143) ? 1 + Math.min(.02, .01 + .002 * (RN(143) - 1)) * rank : 1) * (tetr >= 2 ? 1 + .01 * tetr : 1) * sp(2), hpDiv: et(18),
    luckPow: (rank >= 14 ? lsc(1 + rank / 100) : 1) * (tetr >= 1 ? lsc(1 + tier / 100 + tetr / 10) : 1) * sp(3),
    rfpPow: (tier >= 3 ? 1 + .001 * rank + .01 * tier : 1) * sp(9) * (pent >= 25 ? 1 + .01 * pent : 1) * (RN(137) ? 1 + .001 * rank : 1),
    goldenMul: rank >= 20 ? 10 * (rank + 1) * (tier + 1) : 1, goldenPow: (pent >= 1 ? 1 + .1 * pent + .04 * tetr + .01 * tier : 1) * et(22), rewardPow: sp(6),
    r59Mul: tier >= 20 ? 1 + .1 * tier : 1, r69Mul: pent >= 2 ? 1 + .01 * pent : 1, white: sp(8), blue: sp(5), et16: et(16)
  };
  const mods = Object.values(m).every(v => v === 1) ? PT0 : { on: true, ...m };
  ptLast = { P, N, S: p && p.singularity, mods };
  return mods;
}
const ptN = P => ({ ...P, amtL: P.amtL.map(v => v ?? NEG), presL: P.presL.map(v => v ?? NEG), capL: P.capL ?? 4, masteryL: P.masteryL ?? NEG });   // nulls from localStorage
// rank requirement (log10 Alpha) to go from rank n to n + 1; r72 = relic 72 effect (a root)
function rankReqL(n, r72 = 1) {
  if (n <= 0) return NEG;
  let r = n < 6 ? L([0, 1, 10, 50, 160, 500][n]) : 3 + (n - 6) ** 1.9 * LOG2;
  if (n >= 10 && n <= 14) r -= L(2 + 2 * (n - 10));
  if (n >= 15 && n <= 24) r -= L(10 - (n - 15));
  if (n >= 50) r *= 1 + .04 * (n - 49);
  if (n >= 80) r *= 1 + .1 * (n - 79);
  if (n >= 100) r *= 1 + .01 * (n - 99) ** 2;
  if (n >= 500) r *= 1 + .05 * (n - 499) ** 3;
  return r / r72;
}
// log10 price of upgrade u of particle t at 0-based level n (the level being bought); g = grades (free first generator levels)
function ptCostL(t, u, n, g) {
  if (u === 0 && n === 0 && [true, g.tier >= 1, g.tetr >= 1, g.pent >= 1][t]) return NEG;
  let c = u === 3 ? 25 + 8 * ((1.1 + .01 * n) ** n - 1) + 4 * (Math.max(2, n) - 2) * n : u === 0 && t === 0 ? (n - 1) * L(1.5) : PT_COST[u][0] + n * PT_COST[u][1];
  for (const [T, k, f] of PT_SCALE[u]) if (n >= T) c = f === 1 ? lAdd(c, 0) ** (1 + k * (n - T)) : c * (1 + k * (f === 2 ? (n - T) ** 2 : n - T));
  return c;
}
// prestige bonus (log10) of particle t with prestiged total vL (log10): t 0-2 boost the next generator, Delta (t 3) is the epsilon generation base
function ptPBL(t, vL, deltaMulL = 0) {
  if (t < 3) { const [th, a, e] = [[20, .5, 4.5], [50, .6, 4.25], [50, .75, 4]][t]; return e * L(1 + a * lAdd(lSub(vL, th) - th, 0)); }
  const v = .02 * lAdd(lSub(vL, 50), 0);
  return v > 0 ? .25 * L(v) + deltaMulL : NEG;
}
const ptState = P => ({ amtL: [...P.amtL], presL: [...P.presL], lv: P.lv.map(r => [...r]), rank: P.rank, tier: P.tier, tetr: P.tetr, pent: P.pent });
// Everything Particles computes from the profile; production, costs and requirements take a state (amounts, prestiged totals, levels, grades)
function ptCore(p) {
  const P = ptN(p.particles || particlesFromSave({})), N = (p.minerals || {}).nodes || [], RN = k => N[k] || 0;
  const achSet = new Set(p.achList || []), ach = k => achSet.has(k), rl = relicEffects(p.attacks || { relics: [] }, ach);
  const S = p.singularity ? sgN(p.singularity) : null, sMs = i => !!(S && S.ms && S.ms[i]), sMa = i => !!(S && S.ma && S.ma[i]);
  const sp = t => ptSpark(P, t), et = i => ptET(P, i), cyan = sp(4);
  const erLv = p.plague && p.plague.inv ? ((plagueVirus(p.plague).er || {}).level || 0) : 0;
  const sc0 = S && S.count >= 1 ? singCore(p) : null, sgE = key => sc0 ? sc0.E('mult', key) : 0;
  const abGenL = RN(145) ? sgE('AlphaBetaGenBase') : 0, allGenL = RN(154) ? sgE('AllGenBase') : 0, maxAtomsGenL = sMa(9) ? L(1 + Math.max(0, S.maxAtomsL) / 1e4) : 0;
  const singAB = sMs(10) ? L(1 + S.count / 100) : 0;
  const r71L = g => { if (!rl.owned(71)) return 0; const x = rl.x(71); let t = g.tetr; if (t > 10) t = 10 * (t / 10) ** .32; return (x * L(1.02) + L(1 + .25 * x)) * (g.tetr >= 3 ? 1 + .2 * t : 1); };
  const r72 = g => rl.owned(72) ? 1 + rl.x(72) * .0025 * (g.tier >= 10 ? 1 + .01 * g.tier : 1) * (g.pent >= 2 ? 1 + .01 * g.pent : 1) : 1;
  const r73 = rl.owned(73) ? 1 + .002 * rl.x(73) : 1, r74 = rl.owned(74) ? 1 + .02 * rl.x(74) : 1;
  const empK = ach(752) ? 10 : ach(739) ? 15 : 20, minus = (RN(151) ? 1 : 0) + (RN(182) ? 1 : 0);
  const genBaseL = (s, t) => {
    const lvl = s.lv[t][0];
    let b = -2;
    if (t === 0) { b += s.rank > 0 ? L(s.rank) : NEG; if (s.rank >= 5) b += L(1 + .1 * (RN(140) ? 3 : 1) * lvl); if (RN(138)) b += LOG2; if (RN(148)) b += 2;
      if (s.tier >= 1) b += (RN(146) ? .3 : .2) * lAdd(s.amtL[1], 0); if (s.tier >= 2) b += L(s.tier); }
    if (t === 1) { if (s.rank >= 12) b += L(1 + .25 * lvl); if (s.tetr >= 1) b += .25 * lAdd(s.amtL[2], 0); if (s.tier >= 1) b += L(s.tier); }
    if (t === 2 && s.pent >= 1) b += .25 * lAdd(s.amtL[3], 0);
    if (t <= 1) b += r71L(s) + singAB + abGenL;
    if (RN(141)) b += Math.floor(lvl / 10) * L(1.25);
    if (et(24) > 1) b += Math.floor(lvl / 67) * L(et(24));
    if (RN(144)) b += Math.floor(lvl / 100);
    if (RN(160)) b += 10 * Math.floor(lvl / 1000);
    if (t >= 1) b += ptPBL(t - 1, s.presL[t - 1]);
    if (s.tetr >= 10) b += s.tetr * L(1.2);
    if (s.pent >= 3) b += s.pent * LOG2;
    if (s.rank >= 80) b += erLv * L(1.01);
    if (t === 3 && RN(170)) b += 2;
    return b + allGenL + maxAtomsGenL;
  };
  const multBaseL = (s, t) => {
    const lvl = s.lv[t][1];
    let b = -1;
    if (t === 0) { if (s.tier >= 2) b += L(s.tier) + L(1 + .5 * lvl); if (RN(139)) b += L(1 + RN(139)); }
    if (t === 1 && RN(149)) b += L(1 + .5 * RN(149));
    if (t <= 1) b += singAB;
    if (RN(142)) b += Math.floor(lvl / 7) * LOG2;
    if (RN(172)) b += Math.floor(lvl / 100);
    if (t === 3 && RN(170)) b += 2;
    return b;
  };
  // upgrade effects: generator and multiplier in log10, empowerer and tetrator plain
  const effs = (s, t) => {
    const [g, m, e, q] = s.lv[t];
    let E = 1 + (.01 + (RN(147) ? .001 * Math.floor(e / empK) : 0)) * e; if (E > 5) E = 5 * (E / 5) ** .1; if (cyan > 1) E *= cyan;
    let T = 1 + .01 * q; if (T > 2) T = 2 * (T / 2) ** .25;
    return { gL: g > 0 ? genBaseL(s, t) + L(g) : NEG, mL: lAdd(0, multBaseL(s, t) + (m > 0 ? L(m) : NEG)), E, T };
  };
  // income per local second (log10): 10^(log10((G·M)^E + 1)^T) − 1
  const incL = (s, t) => { const f = effs(s, t); return lSub(lAdd(f.E * (f.gL + f.mL), 0) ** f.T, 0); };
  const r191 = s => RN(191) ? Math.min(10, 1 + .01 * 10 ** (s.amtL[4] ?? NEG) / 1e4) : 1;
  const epsSparkL = P.eq.reduce((a, x) => a + (Number.isFinite(x.epsL) ? x.epsL : 0), 0);
  const epsL = s => ptPBL(3, s.presL[3], L(r73) + (RN(186) ? s.pent * L(1.01) : 0)) + epsSparkL + L(r191(s));
  const costL = (s, t, u, n = s.lv[t][u]) => ptCostL(t, u, n, s);
  const tierReq = (n, g) => { let r = 10 + 3 * n; if (n >= 200) r = Math.ceil(r ** (1 + .05 * (n - 199))); r -= minus; if (RN(159)) r = Math.ceil(r / (1 + .02 * RN(159))); return r; };
  const tetrReq = n => 6 + 2 * n - minus, pentReq = n => 5 + Math.floor(n * (1.5 + .1 * n)) - minus;
  const req = (g, s) => g === 0 ? rankReqL(s.rank, r72(s)) : g === 1 ? tierReq(s.tier) : g === 2 ? tetrReq(s.tetr) : pentReq(s.pent);
  const have = (g, s) => g === 0 ? s.amtL[0] : g === 1 ? s.rank : g === 2 ? s.tier : s.tetr;
  const ready = (g, s) => have(g, s) >= req(g, s);
  const free = [RN(157), RN(163), RN(164), RN(190)].map(Boolean), auto = [RN(169), RN(175), RN(178), RN(192)].map(Boolean);
  const reset = (s, maxT) => { for (let k = 0; k <= maxT; k++) { s.amtL[k] = NEG; s.lv[k] = [Math.min(1, s.lv[k][0]), 0, 0, 0]; } };
  // levels of upgrade (t, u) affordable with budget bL, buying while the next price stays at or below capL (log10); returns [levels, total cost]
  const bulk = (s, t, u, bL, capL = Infinity) => {
    const n0 = s.lv[t][u], lim = Math.min(bL, capL), ok = k => costL(s, t, u, n0 + k - 1) <= lim;
    if (!ok(1)) return [0, NEG];
    let lo = 1, hi = 2; while (hi < 1e8 && ok(hi)) { lo = hi; hi *= 2; }
    while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (ok(mid)) lo = mid; else hi = mid; }
    if (free[t]) return [lo, NEG];
    const sum = k => { let tot = NEG; for (let j = k - 1; j >= 0 && j >= k - 400; j--) { const c = costL(s, t, u, n0 + j); if (c < tot - 15) break; tot = lAdd(tot, c); } return tot; };
    while (lo > 0 && sum(lo) > bL) lo--;
    return [lo, lo > 0 ? sum(lo) : NEG];
  };
  const buy = (s, t, u, k, cL) => { s.lv[t][u] += k; if (!free[t] && cL > NEG) s.amtL[t] = lSub(s.amtL[t], cL); };
  // the player policy: cheapest next level first, in bulk while it stays the cheapest
  const buyAll = s => {
    for (let t = 0; t < 4; t++) for (let it = 0; it < 64; it++) {
      const c = [0, 1, 2, 3].map(u => costL(s, t, u)), ord = [0, 1, 2, 3].sort((a, b) => c[a] - c[b]), u = ord[0];
      if (c[u] > s.amtL[t]) break;
      const [k, cL] = bulk(s, t, u, s.amtL[t], free[t] ? Infinity : c[ord[1]]);
      if (k < 1) break;
      buy(s, t, u, k, cL);
    }
  };
  // grade-ups up to grade maxG (0 Rank .. 3 Pent) when ready; returns true when something was reset
  // one grade-up of grade g if ready (Rank and Tier in bulk with achievements 700/710 or when they reset nothing); returns true when something was reset
  const gradeOne = (s, g) => {
    if (!ready(g, s)) return false;
    if (g === 0) { let n = 1; if (ach(700) || RN(152)) while (n < 1e5 && s.amtL[0] >= rankReqL(s.rank + n, r72(s))) n++; s.rank += n; if (RN(152)) return false; reset(s, 0); return true; }
    if (g === 1) { let n = 1; if (ach(710) || RN(158)) while (n < 1e5 && s.rank >= tierReq(s.tier + n)) n++; s.tier += n; if (RN(158)) return false; s.rank = 0; reset(s, 1); return true; }
    if (g === 2) { s.tetr++; s.rank = s.tier = 0; reset(s, 2); return true; }
    s.pent++; s.rank = s.tier = s.tetr = 0; reset(s, 3); return true;
  };
  const gradeUp = (s, maxG) => { let any = false; for (let g = 0; g <= maxG; g++) any = gradeOne(s, g) || any; return any; };
  const prestige = (s, t) => { if (s.amtL[t] < PT_PREQ[t]) return false; s.presL[t] = lAdd(s.presL[t], s.amtL[t]); if (!auto[t]) reset(s, t); return true; };
  const sgL = RN(165) && sc0 ? singLocal(p, sc0).bonusL : 0, lsL = .1 * sgL + L(p.gameSpeed || 1);
  const masteryGainL = s => L(sp(7)) + (RN(177) ? L(1 + s.pent / 10) : 0) + (RN(183) ? erLv * L(1.01) : 0) + RN(195) * LOG2 + (s.rank >= 150 ? s.rank * L(1.01) : 0) + L(r74) + (sMs(11) ? S.count * L(1.01) : 0);
  const deleteL = sk => RN(184) ? sk.masteryL * (.5 + (RN(189) ? .025 * sk.rarity : 0)) + L(r74) : NEG;
  const Q = spawnedSC(P.spawnedTotal);
  return { P, RN, S, rl, ach, sp, et, cyan, erLv, genBaseL, multBaseL, effs, incL, epsL, costL, bulk, buyAll, gradeUp, prestige, reset, ready, req, have, tierReq, tetrReq, pentReq, r72, r73, r74,
    gradeOne, free, auto, lsL, sgL, masteryGainL, deleteL, Q, slots: 3 + (RN(179) ? 1 : 0) + (RN(194) ? 1 : 0) + (RN(198) ? 1 : 0), unlocked: RN(136) > 0, epsOpen: RN(136) > 0 && P.presL[3] > 50,
    treeOpen: RN(136) > 0 && P.presL[3] > 50 && ach(733), abGenL, allGenL, maxAtomsGenL, singAB };
}
const ptScore = s => s.amtL.slice(0, 4).reduce((a, x) => a + lAdd(x, 0), 0);   // Σ log10(1 + amount) of Alpha..Delta
// Particles over time from state opts.st (default: the save), in local steps that restart small after each reset. opts.buy: buy upgrades
// (cheapest first); opts.grades: highest grade to take when ready (−1 none); opts.stop(state): stop early. Marks are real seconds.
function simulateParticles(profile, opts = {}) {
  const k = opts.core || ptCore(profile), s = ptState(opts.st || k.P), ls = 10 ** k.lsL, capL = k.P.capL, G = opts.grades ?? -1;
  const marks = (opts.marks || [3600]).slice().sort((a, b) => a - b), maxSteps = opts.maxSteps || 60000;
  let tau = 0, ev = 0, mi = 0, steps = 0, stopped = null;
  const out = [], snap = time => ({ time, amtL: [...s.amtL], presL: [...s.presL], lv: s.lv.map(r => [...r]), rank: s.rank, tier: s.tier, tetr: s.tetr, pent: s.pent,
    incL: [0, 1, 2, 3].map(t => k.incL(s, t) + L(ls)), score: ptScore(s) });
  if (opts.buy) k.buyAll(s);
  for (;;) {
    if (opts.stop && opts.stop(s)) { stopped = snap(tau / ls); break; }
    while (mi < marks.length && tau >= marks[mi] * ls - 1e-9) out.push(snap(marks[mi++]));
    if (mi >= marks.length || steps >= maxSteps) break;
    const dt = Math.min(Math.max(.02, .03 * (tau - ev)), marks[mi] * ls - tau), inc = [0, 1, 2, 3].map(t => k.incL(s, t));
    const eL = k.epsL(s);
    for (let t = 0; t < 4; t++) if (inc[t] > NEG) s.amtL[t] = lAdd(s.amtL[t], inc[t] + L(dt));
    if (eL > NEG && s.amtL[4] < capL) s.amtL[4] = Math.min(capL, lAdd(s.amtL[4], eL + L(dt)));
    for (let t = 0; t < 4; t++) if (k.auto[t] && s.amtL[t] >= PT_PREQ[t]) s.presL[t] = lAdd(s.presL[t], s.amtL[t] + L(60 * dt / ls));   // every frame, 60 per real second
    tau += dt; steps++;
    if (G >= 0 && k.gradeUp(s, G)) ev = tau;
    if (opts.stop && opts.stop(s)) { stopped = snap(tau / ls); break; }
    if (opts.buy) k.buyAll(s);
  }
  return { marks: out, stopped, steps, capped: steps >= maxSteps, ls };
}
const ptCopy = s => ({ ...s, amtL: [...s.amtL], presL: [...s.presL], lv: s.lv.map(r => [...r]) });
// Next step by simulated benefit: every affordable upgrade (as many levels as you can pay), each ready grade-up and each possible prestige is
// applied and the particles are left to produce for `len` seconds without further buys; the pick raises Σ log10(1 + amount) of Alpha..Delta most.
function planParticles(profile, opts = {}, onProgress) {
  const k = opts.core || ptCore(profile), len = opts.len || 3600, s0 = ptState(k.P);
  // free first generator levels are taken in every branch (they are not a choice)
  const run = st => { for (let t = 0; t < 4; t++) if (st.lv[t][0] === 0 && k.costL(st, t, 0) === NEG) st.lv[t][0] = 1; return simulateParticles(profile, { core: k, st, marks: [len] }).marks[0]; };
  const base = run(ptCopy(s0)), cand = [];
  for (let t = 0; t < 4; t++) for (let u = 0; u < 4; u++) {
    const [n, cL] = k.bulk(s0, t, u, s0.amtL[t]);
    if (n < 1 || (u === 0 && s0.lv[t][0] === 0 && n === 1 && cL === NEG)) continue;
    const st = ptCopy(s0); st.lv[t][u] += n; if (!k.free[t] && cL > NEG) st.amtL[t] = lSub(st.amtL[t], cL);
    cand.push({ kind: 'upg', t, u, n, costL: cL, st });
  }
  for (let g = 0; g < 4; g++) { const st = ptCopy(s0); if (k.gradeOne(st, g) || st[['rank', 'tier', 'tetr', 'pent'][g]] > s0[['rank', 'tier', 'tetr', 'pent'][g]]) cand.push({ kind: 'grade', g, st }); }
  for (let t = 0; t < 4; t++) { if (k.auto[t]) continue; const st = ptCopy(s0); if (k.prestige(st, t)) cand.push({ kind: 'prestige', t, st }); }
  const res = cand.map((o, i) => {
    const r = run(o.st);
    if (onProgress) onProgress({ stage: 'plan', done: i + 1, total: cand.length });
    return { kind: o.kind, t: o.t, u: o.u, g: o.g, n: o.n, costL: o.costL, score: r.score, gain: r.score - base.score, amtL: r.amtL, rank: r.rank, tier: r.tier };
  });
  res.sort((a, b) => b.gain - a.gain);
  const freeGen = [0, 1, 2, 3].filter(t => s0.lv[t][0] === 0 && k.costL(s0, t, 0) === NEG);
  return { len, base, options: res, best: res.find(o => o.gain > 1e-9) || null, freeGen };
}
// When a prestige pays off: with upgrades bought as they become affordable, the prestiged run catches up with the one that keeps going
const PT_PMARKS = [60, 300, 900, 1800, 3600, 3 * 3600, 6 * 3600, 12 * 3600, 24 * 3600];
function prestigeParticles(profile, opts = {}, onProgress) {
  const k = opts.core || ptCore(profile), s0 = ptState(k.P), marks = opts.marks || PT_PMARKS;
  const base = simulateParticles(profile, { core: k, buy: true, marks }).marks, out = [];
  for (let t = 0; t < 4; t++) {
    const o = { t, auto: k.auto[t], amtL: s0.amtL[t], reqL: PT_PREQ[t], presL: s0.presL[t], nowL: ptPBL(t, s0.presL[t]), afterL: ptPBL(t, lAdd(s0.presL[t], s0.amtL[t])) };
    if (!o.auto && s0.amtL[t] >= PT_PREQ[t]) {
      const st = ptCopy(s0); k.prestige(st, t);
      const r = simulateParticles(profile, { core: k, st, buy: true, marks }).marks;
      const i = r.findIndex((x, j) => x.score >= base[j].score - 1e-9);
      o.payoff = i >= 0 ? marks[i] : null; o.diff = r.map((x, j) => x.score - base[j].score);
    }
    out.push(o);
    if (onProgress) onProgress({ stage: 'prestige', done: t + 1, total: 4 });
  }
  return { marks, list: out };
}
// Time to the next Rank, Tier, Tetr and Pent: upgrades bought as affordable, lower grades taken as soon as they are ready
function gradeTimes(profile, opts = {}, onProgress) {
  const k = opts.core || ptCore(profile), s0 = ptState(k.P), maxT = opts.maxT || 30 * 86400;
  return [0, 1, 2, 3].map(g => {
    let o;
    if (k.ready(g, s0)) o = { g, time: 0 };
    else { const r = simulateParticles(profile, { core: k, buy: true, grades: g - 1, stop: s => k.ready(g, s), marks: [maxT], maxSteps: opts.maxSteps || 150000 });
      o = { g, time: r.stopped ? r.stopped.time : null, at: r.stopped || r.marks[0] || null, capped: r.capped }; }
    if (onProgress) onProgress({ stage: 'grades', done: g + 1, total: 4 });
    return o;
  });
}
function particlesReport(profile, opts = {}, onProgress) {
  const core = ptCore(profile), len = opts.len || 3600, G = opts.grades ?? 0;
  const marks = [60, 600, 3600, 6 * 3600, 24 * 3600].filter(x => x < len).concat([len]);
  return { len, grades: G, sim: simulateParticles(profile, { core, buy: true, grades: G, marks }), plan: planParticles(profile, { core, len }, onProgress),
    prestige: prestigeParticles(profile, { core }, onProgress), times: gradeTimes(profile, { core }, onProgress) };
}

// Objective for RP search: reaching the goal faster is better; otherwise a higher final score is better.
// EP farming runs are ranked by best EP per second (log10); runs that never reach an Eternity rank by IP reached.
const objective = res => res.peak === 'ip' ? res.stats.IPL : res.farm ? (res.farm.best ? res.farm.best.rateL : res.stats.IPL - 1e6) : res.reached ? 1e15 - res.time : res.scoreL;

const api = { EP_HORIZON, FARM_RECHECK, spendDPFor, planIP, ipOptions, infinityFromSave, IU_COL, IU_ROW, IU_INFO, particlesFromSave, ptGrades, ptMods, ptCore, ptCostL, ptPBL, rankReqL, simulateParticles, planParticles, prestigeParticles, gradeTimes, particlesReport, ptScore, ptState,
  spawnedSC, etpPrice, sumETP, sparkCost, PT_NAMES, PT_UPG, PT_GRADES, PT_MS, PT_MS_INFO, PT_PREQ, PT0, SPARK_TYPES, SPARK_RAR, SPARK_USE, ET_NAME, ET_INFO, ET_COST, singularityFromSave, singCore, singMods, singLocal, singGrow, singReqL, singularityReport, singZodiacStat, singZodiacScore, singZodiacStats, rfpMaxAtomsPow, elemCostL,
  SG_TH, SG_READY, SG_MS, SG_MS_INFO, SG_MA, SG_MA_INFO, SG_MP_INFO, SG_TREE, SG_EFF, SG_BUFFS, SG_ZSTAT, SG0, plagueFromSave, plagueMods, plagueCore, plagueStatEffL, plagueVirus, plagueRewardL, simulatePlagueStage, simulateUniverse, plPeakWithin, erChances, erpNeedL, erPreview, plagueFarmL, plagueReport,
  PL_TYPES, PL_IMM, PL_POP, PL_REWARD, PL_STATS, PL_STAT_USE, ER_TYPES, ER_RAR, ER_UPG, ER_UPG_MAX, ER_UPG_WIKI, PM0, tarotFromSave, tarotCalc, tarotMods, tarotState, tarotUpg, tarotDrawEV, planTarot, tarotReport, tarotGsbL, logPowL, goldGain, goldMult, flushPlan, artState, artPartEff, artPartCostL, chanceOld, xLevel,
  SUITS, SUIT_RES, SUIT_ELEM, CARD_NAMES, ARCANA, CARD_E2, CARD_USE, ARC_USE, REG_REWARD, ARCAN_REWARD, CHAL_GOAL, CHAL_METRIC, CHAL_RARITY, ART_MAX, ART_TH, ART_NAMES, ART_USE, UPG_N, UPG_INFO, DEVIL_DEBUFFS, TM0,
  elementsFromSave, elemNodes, elemHooks, elemCore, elementState, elemTimes, planElements, simulateElements, elementsReport, elemAvail, ELEMENTS, ELEM_PREV, ELEM_COSTL, ELEM_INFO, ELEM_LAST, mineralsFromSave, mineralState, mineralCore, mineralIncomeL, simulateMinerals, planMinerals, prestigePlan, mineralsReport, minUpgCostL, minUpgEffect, polCostL, polishEffect, specialEffects, mergeNextExp, MIN_UPG, MIN_UPG_INFO, MIN_UPG_MAX, MIN_LOGT, POLISH, POLISH_INFO, SPECIALS, simulateAttacks, planAttacks, attackHPL, attackGoldL, relicCostL, relicEffects, attacksFromSave, RELIC_DATA, RELIC_NAMES, RELIC_USE, planPlanets, unityLayer, unityFromSave, statValueL, unityBonusesL, ZODIAC_STATS, PLANET_STATS, PLANETS, SIGNS, RARITIES, PLANET_BONUS, signSeason, signStats, ETR_MIL, ANIMAL_MIL, EC_MIL, planTree, TREE_NODES, TREE_INFO, treeOpen, measureDil, farmNow, planDU, duAffordable, decideNext, duCostL, dtpCostL, dilationState, dpIncomeL, planDilation, DU_INFO, planAP, AUTO_SPACE, tuneAutomation, lpRateL, labCostL, rpCostL, bestLabPurchase, timeToNextRP, labProject, ANIMALS, animalUnlocked, apCostL, apAffordable, apStatus, adviseAnimals, simulate, simulateSupernovas, planSupernovas, nextSteps, planPath, pathMacro, macroBlocks, MACRO_ACH, MACRO_ACH_HOW, passTime, epPower, farmEP, epGainL, supernovaReqL, derive, objective, optimizeRP, activeRP, profileFromSave, settingsFromSave, bigL, animalId, DEFAULT_SETTINGS, EC_GOAL, EC_PENALTY, EC_REWARD, lAdd, lSub };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.RISim = api;
// Web Worker protocol: {id, profile, settings} -> {id, result} (and {id, progress})
if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
  root.onmessage = e => {
    const { id, kind, profile, settings, budget } = e.data;
    if (kind === 'particles') {
      root.postMessage({ id, result: particlesReport(profile, e.data.opts || {}, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'singularity') {
      root.postMessage({ id, result: singularityReport(profile, e.data.opts || {}) });
    } else if (kind === 'plague') {
      root.postMessage({ id, result: plagueReport(profile, e.data.opts || {}, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'dilation') {
      root.postMessage({ id, result: planDilation(profile, settings, e.data.cap || 60, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'tarot') {
      root.postMessage({ id, result: tarotReport(profile, e.data.opts || {}, p => root.postMessage({ id, progress: p })) });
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
    } else if (kind === 'ip') {
      root.postMessage({ id, result: planIP(profile, settings, e.data.opts || {}, p => root.postMessage({ id, progress: p })) });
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
    } else if (kind === 'path') {
      planPath(profile, settings, e.data.opts || {}, p => root.postMessage({ id, progress: p })).then(result => root.postMessage({ id, result }));
    } else if (kind === 'call') {
      if (!PATH_CALLS[e.data.fn]) throw new Error('unknown call ' + e.data.fn);
      root.postMessage({ id, result: PATH_CALLS[e.data.fn](...e.data.args) });
    } else if (kind === 'supernovas') {
      root.postMessage({ id, result: planSupernovas(profile, settings, budget || 5, p => root.postMessage({ id, progress: p })) });
    } else if (kind === 'optimize') {
      const result = optimizeRP(profile, settings, budget, p => root.postMessage({ id, progress: p }));
      root.postMessage({ id, result });
    } else root.postMessage({ id, result: simulate(profile, settings) });
  };
}
})(typeof self !== 'undefined' ? self : globalThis);
