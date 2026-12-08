// Round-trip test for the save decoder with a random key (the real key is never in this repo).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const key = crypto.randomBytes(24).toString('base64').slice(0, 32);
process.env.SAVE_KEY = key;
const { decode, server } = require('../server/save-decoder.js');
const save = { timeFlux: 5, playerId: 'secret-id', profile: { name: 'x' }, version: 300, eternity: { eters: '1.2e3', ownedAnimals: [0, 5], banReason: 'x' }, automation: { autoAll: true }, leaderboard: { maxAtoms: 'e400', rankScore: '71', leaderboards: { General: { rank: 5 } } } };
const iv = crypto.randomBytes(16);
const c = crypto.createCipheriv('aes-256-cbc', Buffer.from(key), iv);
const text = Buffer.concat([iv, c.update(JSON.stringify(save)), c.final()]).toString('base64');
const out = decode(text);
assert.equal(out.playerId, undefined);
assert.equal(out.profile, undefined);
assert.equal(out.eternity.banReason, undefined);
assert.deepEqual(out.eternity.ownedAnimals, [0, 5]);
assert.equal(out.version, 300);
assert.equal(out.timeFlux, 5);
assert.deepEqual(out.leaderboard, { maxAtoms: 'e400' });
assert.throws(() => decode('bm90IGEgc2F2ZQ=='));
const srv = server().listen(0, async () => {
  const url = `http://127.0.0.1:${srv.address().port}/api/save`;
  const ok = await (await fetch(url, { method: 'POST', body: text })).json();
  assert.equal(ok.save.eternity.eters, '1.2e3');
  const bad = await fetch(url, { method: 'POST', body: 'garbage' });
  assert.equal(bad.status, 400);
  srv.close();
  console.log('Passed save decoder round trip, field allowlist and HTTP errors.');
});
