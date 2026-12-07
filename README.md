# Revolution Idle · Eternity Challenge RP Optimizer

A single-file static web app for splitting Laboratory Research Points (RP) across the six
Lab upgrades (IP Gain, Ascend Power, Star Base Multiplier, EP Gain, Generator Power Exponent,
Common Exponent) for each Eternity Challenge and difficulty.

Live: https://rev.home.etma.dk

## How it works

- **Model seed (provisional).** A fixed-snapshot exponent model,
  `log10(income/rev) = (B + log10(GP)·ΔG) × (C + ΔC)`, is solved exactly over every Gen/Common
  split, including the level-500 Common softcap. Builds from it are labelled *Model seed*.
- **Measured best.** You test suggested builds in-game and enter the peak Score. The search covers
  endpoint and mixed builds across all enabled upgrades, then pairwise RP transfers that halve
  down to 1 RP around the best result. Builds backed by a recorded score are labelled
  *Measured · best tested*. A finished search proves only a tested one-transfer neighbourhood,
  not a global optimum.
- **Challenge restrictions.** EC7 disables the Lab (verified tie, RP left unspent). EC3 removes
  Star Base and EC9 removes Generator Power. EC2 and EC4 penalties change the seed, and EC5 and EC8
  change the probe order. Score targets follow the selected difficulty.
- The default budget is 358 RP. Everything runs in the browser. Trials and calibration are stored in
  `localStorage`, keyed by RP, challenge and difficulty.

Formulas and handicaps come from the [Revolution Idle wiki](https://revolutionidle.wiki.gg/wiki/Laboratory).
The page lists the full source set.

## Develop

Open `index.html` in a browser. It has no build step and no dependencies.

```sh
node test/unit.test.js          # DOM-stub workflow, 500 brute-force seed checks, 60 search contexts
```

Browser smoke test (Playwright):

```sh
docker run --rm --ipc=host -v "$PWD":/app mcr.microsoft.com/playwright:v1.65.1-noble \
  sh -c 'cd /tmp && npm i -s playwright@1.65.1 && cp /app/test/smoke.mjs . && node smoke.mjs file:///app/index.html'
# or against a deployment:  node smoke.mjs https://rev.home.etma.dk/
```
