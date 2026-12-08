// Browser smoke test. Usage: node test/smoke.mjs <url>
// Requires the `playwright` package (e.g. run inside mcr.microsoft.com/playwright).
import { chromium } from 'playwright';

const url = process.argv[2];
if (!url) throw new Error("usage: node smoke.mjs <url>  (e.g. file:///app/index.html)");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const response = await page.goto(url.replace(/#.*$/, '') + '#challenges');
if (response && !response.ok()) throw new Error('HTTP ' + response.status());
// sections sit under stage groups: pick the stage first, then the section if the stage has several
const openTab = async id => { const g = await page.evaluate(t => groupOf(t), id); await page.click('#grp-' + g); if (await page.locator('#tab-' + id).isVisible()) await page.click('#tab-' + id); };
const check = (ok, msg) => { if (!ok) throw new Error('Smoke check failed: ' + msg); console.log('ok -', msg); };
const text = async sel => (await page.locator(sel).textContent()).trim();

check(await page.title() === 'Revolution Idle · Eternity Challenge RP Optimizer', 'page title');
check(await page.inputValue('#rp') === '358', 'default 358 RP');
check(/204 \/ 154/.test(await page.inputValue('#build')), 'EC1-D1 seed is Gen 204 / Common 154');
check(/Model seed/.test(await text('#status')), 'unmeasured build labelled "Model seed"');
check(await page.locator('#all tr').count() === 10, 'overview lists 10 challenges');
check((await page.locator('#allocation > div').count()) === 6, 'six upgrade tiles');

await page.fill('#score', 'e10000');
await page.click('#scoreForm button.primary');
check(/Measured/.test(await text('#status')), 'recorded score switches label to "Measured"');
check(/Best tested/.test(await page.locator('#all tr.active td:nth-last-child(2)').textContent()), 'overview row shows "Best tested"');
await page.reload();
await openTab('challenges');
check(/Measured/.test(await text('#status')), 'trial persists across reload (localStorage)');
await page.click('#history summary');
await page.click('#undo');
check(/Model seed/.test(await text('#status')), 'undo restores "Model seed"');

await page.selectOption('#ec', '7');
check(/358 unspent/.test(await page.inputValue('#build')), 'EC7 keeps RP unspent');
check(await page.locator('#scoreForm').isHidden(), 'EC7 hides trial form');
await page.selectOption('#ec', '9');
check(/0 \/ 0 \/ 0 \/ 0 \/ 0 \/ 358/.test(await page.inputValue('#build')), 'EC9 puts all RP in Common (Gen disabled)');
await page.selectOption('#ec', '4');
await page.selectOption('#difficulty', '5');
check(/÷50/.test(await text('#handicap')), 'EC4-D5 handicap ÷50');

await page.fill('#rp', '-1');
check(await page.locator('#settingsError').isVisible(), 'negative RP rejected');
await page.fill('#rp', '358');

await page.setViewportSize({ width: 390, height: 844 });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
check(!overflow, 'no horizontal overflow at 390px');
await page.screenshot({ path: process.env.SCREENSHOT || '/tmp/rev-smoke.png', fullPage: true });

check(errors.length === 0, 'no console/page errors' + (errors.length ? ': ' + errors.join('; ') : ''));
await browser.close();
console.log('Smoke test passed for', url);
