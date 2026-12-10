# Revolution Idle · Eternity Challenge RP Optimizer

A static web app for splitting Laboratory Research Points (RP) across the six Lab upgrades (IP Gain, Ascend Power,
Star Base Multiplier, EP Gain, Generator Power Exponent, Common Exponent) for each Eternity Challenge, plus a
run simulator that estimates how long a challenge takes with your real progression.

Live: https://rev.home.etma.dk

The page groups its sections by stage: **Next step**; **Infinity** (IP spending); **Eternity** (Challenges, Supernova,
EP farming, Animals, Laboratory, Dilation, Milestones); **Unity** (Unity, Attacks, Minerals, Elements, Tarot, Plague,
Singularity, Particles); **Save**; **About**. The sections: **Next step** (the fastest path: a chain of
simulated steps toward Unity, each picked for the most EP-per-second gain per second spent, with Dilation Point
spending, both completion orders tried, and DP income, Lab Points and Lab purchases carried from step to step; an
in-game macro (Macro Builder import text) for the steps your unlocked blocks can run, or which achievement unlocks them; plus a
one-step comparison of every unlocked challenge and the next Supernova), **Challenges** (RP builds per challenge), **Supernova**
(Supernova plan), **EP farming** (RP build and Eternity length with the most EP per second in ordinary
Eternities, optionally capped in length, compared with your current setup), **Animals** (grid, AP status and prices, how many AP the best Score and IP peaks of a run buy, and which
animals to buy for a chosen goal, by simulation),
**Laboratory** (LP rate, time to next RP, best EP purchase and an RP projection from your EP income),
**IP spending** (simulates your next Infinity with each Infinity upgrade, generator, Star and Star upgrade you can buy or
nearly afford, and orders them by how fast they pay back in IP; the early game is not yet checked against an Infinity-stage
save). Challenges, Supernova and EP farming each end with **automation settings for that goal** (searches prestige,
promotion, auto-slowdown and auto-Infinity settings),
**Dilation** (Dilation Upgrades, Dilation Tree, penalties, DP income and the best Dilated run; EC10 is simulated with the
cubed penalties), **Save** (import, plus the game speed used by every simulation, with how long your stored Time Flux lasts at that
speed) and **About**.

## Evidence levels shown on the page

- **Simulated** (with an imported save). `sim.js` reimplements the game's per-frame update for the Eternity stage:
  circles, prestige, promotions, Infinity (IP, generators, stars, stardust, upgrades), Eternity bonuses, animals,
  Supernova, Lab RP upgrades, challenge penalties and rewards, and the player's own automation settings. "Find
  fastest build" searches RP splits by simulated time to clear (coarse grid, probes, then pairwise transfers down
  to 1 RP). Validation so far: simulating a real player's ordinary Eternity reproduced IP, Infinities, generator
  power and stardust within 0.3% and score within 4%, and a predicted clear of an uncleared challenge (EC6 D3)
  succeeded in the game. Assumes 60 fps and the chosen game speed; Dilation and EC10 follow the game's formulas but are not yet checked against a Dilated save; the later stages (Unity with zodiacs, planets and trials; Attacks and relics; Minerals; Elements; Tarot; Plague; Singularity; Particles) each have their own tab and feed their effects into the core simulation, built from the game's formulas but not yet checked against a save that has reached them.
- **Supernova plan** (with an imported save). For each next Supernova level, the fastest RP build found by
  simulating an ordinary Eternity until the Supernova Score requirement, chained level by level (stronger bonuses,
  higher requirement) until a level is not reachable with the current progression. Assumes auto-Eternity off during the
  attempt and does not spend the AP that Supernovas give.
- **Measured · best tested**: builds you tested in game and scored, searched with the probe/transfer method.
- **Model seed · provisional**: a fixed-snapshot exponent model, `log10(income/rev) = (B + log10(GP)·ΔG) × (C + ΔC)`,
  solved exactly over every Gen/Common split. Used when there is no save and no measurement.

Challenge restrictions are respected everywhere: EC7 disables the Lab (verified tie), EC3 locks stars, EC9 breaks
the generator chain, and penalties/rewards follow the selected difficulty. The default budget is 358 RP; an
imported save sets it to your RP.

## Save import

The game keeps its save in the Windows registry (`HKCU\Software\Oni Gaming\Revolution Idle`, value `game_data_h…`)
as `base64(IV ‖ AES-256-CBC(JSON))`. The page shows a PowerShell command that writes it to a text file. The file is
sent once to `/api/save` (`server/save-decoder.js`), which decrypts it in memory with a key held as a server secret,
returns only progression and automation fields, and stores and logs nothing. The decoder never re-encrypts saves and
the key is not in this repository.

## Develop

`index.html` and `sim.js` need no build step. `sim.js` runs in a Web Worker in the browser and in Node.

```sh
node test/unit.test.js          # RP model and measured search (DOM stub)
node test/sim.test.js           # save parsing, simulator invariants, optimizer
node test/save-decoder.test.js  # decoder round trip with a random key
SAVE_KEY=... node server/dev-server.js 8080   # page + decoder locally
```

Browser smoke tests (Playwright):

```sh
docker run --rm --ipc=host -v "$PWD":/app mcr.microsoft.com/playwright:v1.65.1-noble \
  sh -c 'cd /tmp && npm i -s playwright@1.65.1 && cp /app/test/*.mjs . && node smoke.mjs https://rev.home.etma.dk/'
# with a save file:  node smoke-import.mjs https://rev.home.etma.dk/ ri-save.txt
```

Formulas were obtained from the game for interoperability; this repository contains only our own
reimplementation, no game code or assets.
