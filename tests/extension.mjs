import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const source = resolve(process.env.BILLIARDS_EXTENSION_DIR ?? 'dist');
const sandbox = await mkdtemp(join(tmpdir(), 'doremi-billiards-chrome-'));
const profiles = join(sandbox, 'profile');
const unpacked = join(sandbox, 'extension');
const screenshotDirectory = process.env.BILLIARDS_SCREENSHOT_DIR;
if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true });

const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf-8'));
const signature = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32);
const id = [...signature].map(character => 'abcdefghijklmnop'[parseInt(character, 16)]).join('');
const url = `chrome-extension://${id}/index.html`;
let context;
const problems = [];
const remote = [];

async function launch() {
  context = await chromium.launchPersistentContext(profiles, {
    channel: 'chromium', headless: true, viewport: { width: 1440, height: 980 },
    args: [`--disable-extensions-except=${unpacked}`, `--load-extension=${unpacked}`, '--enable-unsafe-swiftshader'],
  });
  context.on('request', request => {
    if (/^https?:/.test(request.url())) remote.push(request.url());
  });
  await context.addInitScript(() => {
    window.collisionSamples = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const result = start.apply(this, args);
      if (this.buffer) window.collisionSamples.push(this.buffer.duration);
      return result;
    };
  });
  await context.setOffline(true);
  return openGame();
}

async function openGame() {
  const page = await context.newPage();
  page.on('pageerror', error => problems.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error') problems.push(message.text());
  });
  await page.goto(url);
  await page.locator('#viewport canvas').waitFor();
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  return page;
}

async function screenshot(page, name) {
  if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, `${name}.png`) });
}

async function placeCue(page) {
  await page.locator('#viewport').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#stage').textContent === '準備開球');
}

async function chargeFull(page, selectedView) {
  await page.locator('#viewport').focus();
  await page.keyboard.down('Space');
  await page.waitForFunction(() => document.querySelector('#power-readout').textContent === '100%');
  await page.keyboard.up('Space');
  await page.waitForFunction(() => document.querySelector('#stage').textContent === '擊球中');
  const camera = page.locator(`#${selectedView}-view`);
  assert.equal(await camera.getAttribute('aria-pressed'), 'true');
  assert.equal(await camera.isDisabled(), true);
}

async function savedGame(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('doremi-billiards');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const progress = db.transaction('active').objectStore('active').get('current');
      progress.onerror = () => { db.close(); reject(progress.error); };
      progress.onsuccess = () => {
        db.close();
        resolve(progress.result.game);
      };
    };
  }));
}

try {
  await cp(source, unpacked, { recursive: true });
  let page = await launch();
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 10000 });
  assert.equal(worker.url(), `chrome-extension://${id}/background.js`);
  assert.equal(await page.evaluate(() => chrome.runtime.getManifest().name), 'DoReMi 撞球');
  assert.equal(await page.title(), 'DoReMi 撞球');
  assert.equal(await page.locator('#stage').textContent(), '擺放母球');
  await screenshot(page, 'placing');
  const table = await page.locator('#viewport').boundingBox();
  await page.mouse.click(table.x + table.width * .43, table.y + table.height * .5);
  assert.equal(await page.locator('#stage').textContent(), '擺放母球');
  assert.match(await page.locator('#status').textContent(), /中心須在開球線後/);
  await page.mouse.click(table.x + table.width * .21, table.y + table.height * .5);
  assert.equal(await page.locator('#stage').textContent(), '準備開球');
  await page.locator('#replace-cue').click();
  await placeCue(page);
  await screenshot(page, 'aim');
  const guide = page.locator('#aim-guide');
  const canvas = page.locator('#viewport canvas');
  for (const camera of ['low-view', 'top-view']) {
    await page.locator(`#${camera}`).click();
    assert.equal(await guide.getAttribute('aria-pressed'), 'true');
    const withGuide = await canvas.screenshot();
    await guide.click();
    assert.equal(await guide.getAttribute('aria-pressed'), 'false');
    assert.notDeepEqual(await canvas.screenshot(), withGuide);
    await guide.click();
  }
  await page.locator('#top-view').click();
  await page.locator('#replace-cue').click();
  await placeCue(page);
  await page.locator('#tip').press('ArrowUp');
  assert.equal(await page.locator('#tip-readout').textContent(), '高桿');
  await page.locator('#reset-tip').click();
  await page.locator('#top-view').click();
  await screenshot(page, 'top-before-shot');
  await chargeFull(page, 'top');
  await screenshot(page, 'shot-from-top');
  await page.close();

  page = await openGame();
  assert.equal(await page.locator('#shot-count').textContent(), '0');
  assert.equal(await page.locator('#stage').textContent(), '擺放母球');
  await page.locator('#viewport').focus();
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowLeft');
  await placeCue(page);
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#low-view').getAttribute('aria-pressed'), 'true');
  await screenshot(page, 'aim-before-shot');
  await chargeFull(page, 'low');
  if (screenshotDirectory) {
    await page.waitForTimeout(650);
    await screenshot(page, 'aim-after-pullback');
  }
  await page.locator('#finish-dialog').waitFor({ timeout: 20000 });
  assert.ok(await page.evaluate(() => new Set(window.collisionSamples).size >= 2));
  assert.equal(await page.locator('#shot-count').textContent(), '1');
  assert.equal(await page.locator('#foul-count').textContent(), '0');
  await page.locator('#player-name').fill('離線球手');
  await page.getByRole('button', { name: '儲存成績' }).click();
  await page.waitForFunction(() => document.querySelector('#name-status').textContent.includes('已儲存'));

  await context.close();
  const version = manifest.version.split('.').map(Number);
  version[2]++;
  await writeFile(join(unpacked, 'manifest.json'), JSON.stringify({ ...manifest, version: version.join('.') }));
  page = await launch();
  assert.equal(await page.evaluate(() => chrome.runtime.getManifest().version), version.join('.'));
  await page.locator('#finish-dialog').waitFor();
  assert.equal(await page.locator('#name-form').isVisible(), false);
  await page.locator('#close-finish').click();
  await page.locator('#leaderboard').click();
  assert.equal(await page.locator('#ranking .rank strong').textContent(), '離線球手');
  await screenshot(page, 'ranking');
  await page.getByRole('button', { name: '回放', exact: true }).click();
  await page.locator('#replay').waitFor();
  await page.waitForFunction(() => document.querySelector('#status').textContent === '九號球入袋，球局完成。');
  assert.ok(await page.evaluate(() => new Set(window.collisionSamples).size >= 2));
  await screenshot(page, 'replay');
  await page.getByRole('button', { name: '整局連播' }).click();
  assert.match(await page.locator('#status').textContent(), /回放第 1 桿/);
  await page.getByRole('button', { name: '返回球局' }).click();
  await page.locator('#new-game').click();
  await page.waitForFunction(() => document.querySelector('#stage').textContent === '擺放母球');
  assert.equal(await page.locator('#shot-count').textContent(), '0');
  await page.locator('#viewport').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  await placeCue(page);
  await page.locator('#top-view').click();
  await chargeFull(page, 'top');
  await page.waitForFunction(() => document.querySelector('#stage').textContent === '瞄準', { timeout: 15000 });
  assert.equal(await page.locator('#top-view').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#top-view').isEnabled(), true);
  const afterBreak = await savedGame(page);
  const { placement, stroke: opening } = afterBreak.shots[0];
  const one = afterBreak.layout.objectBalls.find(ball => ball.id === 1);
  assert.ok(Math.abs(opening.phi - Math.atan2(one.y - placement.y, one.x - placement.x)) < 1e-10);
  await page.close();
  page = await openGame();
  assert.equal(await page.locator('#stage').textContent(), '瞄準');
  assert.equal(await page.locator('#shot-count').textContent(), '1');
  const cue = afterBreak.balls.find(ball => ball.id === 0);
  const targetId = Math.min(...afterBreak.balls.filter(ball => ball.id > 0).map(ball => ball.id));
  const target = afterBreak.balls.find(ball => ball.id === targetId);
  const defaultAngle = Math.atan2(target.y - cue.y, target.x - cue.x);
  assert.equal(await page.locator('#target').textContent(), String(targetId));
  await page.locator('#viewport').focus();
  await page.keyboard.press('ArrowRight');
  const aimTable = await page.locator('#viewport').boundingBox();
  const x = Math.round(aimTable.x + aimTable.width / 2);
  const y = Math.round(aimTable.y + aimTable.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y);
  await page.mouse.up();
  await screenshot(page, 'aim-before-tap');
  await page.keyboard.press('Space');
  if (screenshotDirectory) {
    await page.waitForFunction(() => document.querySelector('#stage').textContent === '擊球中');
    await page.waitForTimeout(500);
    await screenshot(page, 'aim-tap-pullback');
  }
  await page.waitForFunction(() => document.querySelector('#shot-count').textContent === '2');
  const { stroke } = (await savedGame(page)).shots.at(-1);
  assert.ok(Math.abs(stroke.phi - (defaultAngle - .018)) < 1e-10, `Saved heading: ${stroke.phi}`);
  assert.ok(stroke.v0 >= .1 && stroke.v0 < .3, `Tap speed: ${stroke.v0}`);
  assert.deepEqual(remote, []);
  assert.deepEqual(problems, []);
  console.log('Offline extension, interrupted shot recovery, win, leaderboard, update, replay and settled progress passed.');
} finally {
  if (context) await context.close();
  await rm(sandbox, { recursive: true, force: true });
}
