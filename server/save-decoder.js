// Decrypt-only Revolution Idle save decoder for the calculator.
// POST /api/save  body: the encrypted save text (base64)  ->  JSON with the progression fields the calculator uses.
// The key comes from the SAVE_KEY environment variable and is never sent to clients. Saves are not stored or logged.
// No dependencies: node >= 18.
'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 8081);
const MAX_BODY = 16 * 1024 * 1024;
const KEY = Buffer.from(process.env.SAVE_KEY || '', 'utf8');

// Only these parts of the save leave the server. Everything else (player id, profile, account, analytics,
// leaderboard ranks, macros, purchase data) is dropped.
const PICK = {
  version: true, score: true, expon: true, pMult: true, fastestInf: true, fastestEter: true, unlockedAch: true,
  slowdownPower: true, buyAmmoBuyable: true, gameSpeedBonus: true, infBroken: true, eterBroken: true,
  revolutions: true, promotions: true, prestigeExp: true, prestigeMult: true,
  timeFlux: true, tfCustomSpeed: true, tfCapacityLevel: true, tfGainLevel: true,
  // later stages: whole game-state subtrees (no account or device data in them)
  unityBroken: true, fastestUnity: true, scoreUnity: true, scoreEquality: true, timeUnity: true, timeEquality: true, timeInf: true, timeEtr: true,
  checkpoints: true,
  unity: true, attacks: true, minerals: true, elements: true, tarot: true, plague: true, singularity: true, particles: true,
  leaderboard: { maxAtoms: true },   // the best atoms ever reached (Singularity: max-atoms effects); no ranks or sync dates
  automation: {
    autoAll: true, autoPrestige: true, autoInfinity: true, autoInfinityIP: true, autoEternity: true, autoInfTree: true, autoSlowdown: true,
    autoPromote: true, buyables: true, ascends: true, promotions: true, generators: true, stars: true, prestigeMinExpGain: true,
    prestigeMinTime: true, prestigeMinMultGain: true, ipMultGain: true, infIpGain: true, infTimeWait: true, etrEpGain: true, etrTimeWait: true,
    slowdownMult: true, autoMinMerge: true, autoSetMineralLvl: true
  },
  infinity: { IP: true, infs: true, ownedInfUpgrades: true, challenges: true, stars: true, starUpgrades: true, stardustUpgrades: true, generators: true },
  eternity: {
    EP: true, eters: true, ownedAnimals: true, maxOwnedAnimalsCount: true, challenges: true, maxChalDiff: true, labPtsNow: true,
    spendRP: true, maximumRP: true, laboratoryUpgrades: true, RsPUpgrades: true, supernovaLv: true, slowdown: true,
    APFromEP: true, APFromIP: true, APFromSC: true, inDilation: true,
    DP: true, maxDP: true, dilationMaxScore: true, dilationUpgrades: true, dilationTree: true, dtpBought: true, dtpSpent: true
  }
};

function pick(src, spec) {
  if (spec === true || src === null || typeof src !== 'object') return src;
  const out = {};
  for (const [k, sub] of Object.entries(spec)) if (k in src) out[k] = pick(src[k], sub);
  return out;
}

function decrypt(text) {
  const raw = Buffer.from(text.replace(/\s+/g, ''), 'base64');
  if (raw.length < 32 || raw.length % 16) throw new Error('not a save');
  const decipher = crypto.createDecipheriv('aes-256-cbc', KEY, raw.subarray(0, 16));
  return Buffer.concat([decipher.update(raw.subarray(16)), decipher.final()]).toString('utf8');
}

function decode(text) {
  const json = JSON.parse(decrypt(text));
  return pick(json, PICK);
}

const send = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

function server() {
  return http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/healthz') return send(res, 200, { ok: true });
    if (req.method !== 'POST' || req.url !== '/api/save') return send(res, 404, { error: 'not found' });
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { send(res, 413, { error: 'save too large' }); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      try { send(res, 200, { ok: true, save: decode(Buffer.concat(chunks).toString('utf8')) }); }
      catch { send(res, 400, { error: 'Could not read this save. Paste the whole encrypted save text.' }); }
    });
  });
}

if (require.main === module) {
  if (KEY.length !== 32) { console.error('SAVE_KEY must be 32 bytes'); process.exit(1); }
  server().listen(PORT, () => console.log('save decoder listening on', PORT));
}
module.exports = { decode, decrypt, pick, PICK, server };
