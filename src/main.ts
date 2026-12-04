import './style.css';
import { CollisionAudio } from './collision-audio.ts';
import { CHARGE_TIME_MS, KEYBOARD_AIM_STEP, POINTER_AIM_STEP, cueSpeed } from './controls.ts';
import { BALL_COLORS, LEADERBOARD_SIZE, headString } from './model.ts';
import type { Game, Layout, Point, Position, Simulation, Stroke, Trajectory } from './model.ts';
import type { PhysicsReply, PhysicsRequest } from './physics.ts';
import { foulText, lowestBall, newGame, placementError, settleStroke } from './rules.ts';
import { compareRanks, openStorage, rankFor } from './storage.ts';
import { TableView } from './table-view.ts';

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const viewport = element('viewport');
const status = element('status');
const stage = element('stage');
const targetBadge = element('target');
const saveStatus = element('save-status');
const tableHelp = element('table-help');
const shootButton = element<HTMLButtonElement>('shoot');
const lockButton = element<HTMLButtonElement>('lock');
const aimGuideButton = element<HTMLButtonElement>('aim-guide');
const tipButton = element<HTMLButtonElement>('tip');
const lowView = element<HTMLButtonElement>('low-view');
const topView = element<HTMLButtonElement>('top-view');
const replaceCue = element<HTMLButtonElement>('replace-cue');
const resultButton = element<HTMLButtonElement>('result');
const newButton = element<HTMLButtonElement>('new-game');
const rankButton = element<HTMLButtonElement>('leaderboard');
const rankDialog = element<HTMLDialogElement>('rank-dialog');
const finishDialog = element<HTMLDialogElement>('finish-dialog');
const nameForm = element<HTMLFormElement>('name-form');
const nameInput = element<HTMLInputElement>('player-name');
const replayPanel = element('replay');
const shotSelect = element<HTMLSelectElement>('shot-select');
const trails = element<HTMLInputElement>('trails');

async function start() {
  const worker = new Worker(new URL('./physics.worker.ts', import.meta.url), { type: 'module' });
  let resolvePhysics: ((response: PhysicsReply) => void) | undefined;
  let workerFailure = '';
  const failWorker = () => {
    workerFailure = '無法啟動物理核心。請重新載入遊戲。';
    resolvePhysics?.({ error: workerFailure });
  };
  worker.addEventListener('error', failWorker);
  worker.addEventListener('messageerror', failWorker);
  worker.addEventListener('message', ({ data }: MessageEvent<PhysicsReply>) => resolvePhysics?.(data));

  async function requestPhysics(request: PhysicsRequest): Promise<PhysicsReply> {
    if (workerFailure) throw new Error(workerFailure);
    const response = await new Promise<PhysicsReply>(resolve => {
      resolvePhysics = resolve;
      worker.postMessage(request);
    });
    resolvePhysics = undefined;
    if ('error' in response) throw new Error(response.error);
    return response;
  }

  const [current, storage] = await Promise.all([requestPhysics({ kind: 'layout' }), openStorage()]);
  if (!('layout' in current)) throw new Error('無法讀取球桌');
  const layout: Layout = current.layout;
  let progress = await storage.load();
  if (!progress) {
    await storage.save(newGame(layout));
    progress = await storage.load();
  }
  if (!progress) throw new Error('無法建立本機球局');

  let game = progress.game;
  let submitted = progress.submitted;
  let tableLayout = game.layout;
  let view = new TableView(viewport, tableLayout);
  let top = false;
  let aimLocked = false;
  let showAimGuide = true;
  let angle = Math.PI / 2;
  let tip: Point = { x: 0, y: 0 };
  let placement: Point | null = null;
  let hover: Point | undefined;
  let hoverError = '';
  let placingByKeyboard = false;
  let chargeAt: number | undefined;
  let input: 'key' | 'pointer' | undefined;
  let chargeFrame = 0;
  let busy = false;
  let rolling = false;
  let saving = false;
  let message = '';
  let replay: Game | undefined;
  let replayIndex = 0;
  let replayToken = 0;
  let replayShot: Trajectory | undefined;
  const collisionAudio = new CollisionAudio();

  function placing() {
    return !replay && !placement && (game.phase === 'break' || game.phase === 'ball-in-hand');
  }

  function cuePosition(): Point | undefined {
    return placement ?? game.balls.find(ball => ball.id === 0);
  }

  function canShoot() {
    return !busy && !replay && game.phase !== 'complete' && !placing() && !!cuePosition();
  }

  function displayLayout(next: Layout) {
    if (tableLayout.tableId === next.tableId) return;
    view.dispose();
    tableLayout = next;
    view = new TableView(viewport, tableLayout);
  }

  function aimAtTarget() {
    const cue = cuePosition();
    const targetId = lowestBall(game.balls);
    const target = game.balls.find(ball => ball.id === targetId);
    angle = cue && target ? Math.atan2(target.y - cue.y, target.x - cue.x) : Math.PI / 2;
  }

  function resetStroke(resetView = false) {
    tip = { x: 0, y: 0 };
    aimLocked = false;
    placement = null;
    hover = undefined;
    hoverError = '';
    placingByKeyboard = false;
    aimAtTarget();
    if (resetView) top = false;
  }

  function power(at = performance.now()) {
    return chargeAt === undefined ? 0 : Math.min(Math.max((at - chargeAt) / CHARGE_TIME_MS, 0), 1);
  }

  function updateCharge(at = performance.now()) {
    const force = power(at);
    element<HTMLMeterElement>('power').value = force;
    element('power-readout').textContent = `${Math.floor(force * 100)}%`;
    if (chargeAt !== undefined) {
      view.aim(cuePosition(), angle, tip.x, tip.y, force);
      view.render();
    }
  }

  function update() {
    const isPlacing = placing();
    const overview = !!replay || game.phase === 'complete' || isPlacing || top;
    const active = canShoot();
    if (!rolling && !saving && !replay) {
      const balls = placement ? [...game.balls, { id: 0, ...placement }] : game.balls;
      view.setPositions(balls);
    }
    if (!rolling && !saving) view.setCamera(overview, cuePosition(), angle);
    view.aim(active ? cuePosition() : undefined, angle, tip.x, tip.y, power());
    view.setAimGuide(active && showAimGuide ? cuePosition() : undefined, angle, game.balls);
    view.placement(isPlacing ? hover : undefined, !hoverError, isPlacing && game.phase === 'break');
    view.render();

    viewport.classList.toggle('placing', isPlacing && !busy);
    viewport.classList.toggle('aiming', active && !aimLocked);
    lowView.setAttribute('aria-pressed', String(!overview));
    topView.setAttribute('aria-pressed', String(overview));
    lowView.disabled = busy || isPlacing || !!replay || game.phase === 'complete';
    topView.disabled = lowView.disabled;
    lockButton.hidden = !active || (!top && !aimLocked);
    aimGuideButton.disabled = !active;
    aimGuideButton.setAttribute('aria-pressed', String(showAimGuide));
    replaceCue.hidden = !placement || !!replay || busy;
    replaceCue.disabled = chargeAt !== undefined;
    resultButton.hidden = game.phase !== 'complete' || !!replay;
    resultButton.disabled = busy;
    lockButton.textContent = aimLocked ? '解除瞄準鎖定' : '鎖定瞄準';
    lockButton.setAttribute('aria-pressed', String(aimLocked));

    shootButton.disabled = !active;
    shootButton.textContent = chargeAt === undefined ? '按住蓄力，放開出桿' : '放開出桿';
    tipButton.disabled = !active || chargeAt !== undefined;
    element<HTMLButtonElement>('reset-tip').disabled = tipButton.disabled;
    const marker = element('tip-dot');
    marker.style.left = `${50 + 50 * tip.x}%`;
    marker.style.top = `${50 - 50 * tip.y}%`;
    element('tip-readout').textContent = [
      tip.y === 0 ? '' : (tip.y > 0 ? '高桿' : '低桿'),
      tip.x === 0 ? '' : (tip.x > 0 ? '右塞' : '左塞'),
    ].filter(Boolean).join(' · ') || '中心擊球';

    const scoreGame = replay ?? game;
    const replayed = replay?.shots[replayIndex];
    const target = lowestBall(replayed?.final ?? scoreGame.balls);
    const shots = replayed ? scoreGame.shots.slice(0, replayIndex + 1) : scoreGame.shots;
    element('shot-count').textContent = String(shots.length);
    element('foul-count').textContent = String(replayed ? shots.filter(shot => shot.fouls.length).length : scoreGame.foulCount);
    const targetColor = (replayed?.phase ?? scoreGame.phase) === 'complete' ? undefined : BALL_COLORS[target];
    targetBadge.textContent = targetColor ? String(target) : '–';
    targetBadge.style.setProperty('--target-surface', target === 9 && targetColor
      ? `linear-gradient(${BALL_COLORS[0]} 30%, ${targetColor} 30% 70%, ${BALL_COLORS[0]} 70%)`
      : targetColor ?? '');
    stage.textContent = replay ? `回放 · ${replayIndex + 1} / ${replay.shots.length}`
      : rolling ? '擊球中' : saving ? '儲存中' : game.phase === 'complete' ? '完賽'
      : isPlacing ? '擺放母球' : game.phase === 'break' ? '準備開球' : '瞄準';
    tableHelp.hidden = !isPlacing;
    tableHelp.textContent = game.phase === 'break' ? '點選淺色區域擺放母球，球心須在白色開球線後方' : '點選桌面擺放自由球';
    replayPanel.hidden = !replay;
    newButton.disabled = busy || !!replay;
    rankButton.disabled = busy;
    saveStatus.textContent = saving ? '儲存球局中…' : replay || busy ? '' : '已儲存在本機';
    if (isPlacing && hoverError) status.textContent = hoverError;
    else if (message) status.textContent = message;
    else if (isPlacing) status.textContent = '點擊桌面，或用方向鍵移動母球、Enter 確認。';
    else if (game.phase === 'complete') status.textContent = '九號球入袋，球局完成。';
    else if (aimLocked) status.textContent = '已鎖定瞄準方向。';
    else if (top) status.textContent = '用左右方向鍵瞄準，也可點擊桌面指定方向。';
    else status.textContent = '用左右方向鍵瞄準，在桌面左右拖曳微調。';
    updateCharge();
  }

  function setTip(x: number, y: number) {
    if (tipButton.disabled) return;
    const length = Math.hypot(x, y);
    const scale = length > layout.tipContactLimit ? layout.tipContactLimit / length : 1;
    tip = { x: x * scale, y: y * scale };
    update();
  }

  function movePlacement(point: Point | undefined) {
    hover = point;
    hoverError = point ? placementError(game, point) : '';
    view.placement(point, !hoverError, game.phase === 'break');
    view.render();
    status.textContent = hoverError || message || '點擊桌面，或用方向鍵移動母球、Enter 確認。';
  }

  function place(point: Point) {
    const error = placementError(game, point);
    if (error) {
      movePlacement(point);
      return;
    }
    placement = point;
    aimAtTarget();
    hover = undefined;
    hoverError = '';
    message = '';
    update();
  }

  function changeAngle(amount: number) {
    if (!canShoot() || aimLocked || chargeAt !== undefined) return;
    angle = Math.atan2(Math.sin(angle + amount), Math.cos(angle + amount));
    message = '';
    update();
  }

  function setView(value: boolean) {
    if (lowView.disabled) return;
    top = value;
    message = '';
    update();
  }

  function beginCharge(source: 'key' | 'pointer') {
    if (!canShoot() || chargeAt !== undefined) return;
    collisionAudio.prepare();
    chargeAt = performance.now();
    input = source;
    message = '';
    update();
    function step(at: number) {
      updateCharge(at);
      if (power(at) < 1 && chargeAt !== undefined) chargeFrame = requestAnimationFrame(step);
    }
    chargeFrame = requestAnimationFrame(step);
  }

  function cancelCharge() {
    if (chargeAt === undefined) return;
    chargeAt = undefined;
    input = undefined;
    cancelAnimationFrame(chargeFrame);
    update();
  }

  function animate(
    simulation: Simulation, valid: () => boolean, moveCamera?: (time: number) => void,
  ): Promise<boolean> {
    const { trajectory, events } = simulation;
    const audio = collisionAudio.forShot(events);
    const started = performance.now();
    return new Promise(resolve => {
      function frame(now: number) {
        if (!valid()) {
          audio.cancel();
          resolve(false);
          return;
        }
        const time = Math.min(trajectory.duration, Math.max(0, (now - started) / 1000));
        audio.advance(time);
        view.setFrame(trajectory, time);
        moveCamera?.(time);
        view.render();
        if (time < trajectory.duration) requestAnimationFrame(frame);
        else resolve(true);
      }
      frame(started);
    });
  }

  async function restoreLatest() {
    const latest = await storage.load();
    if (!latest) throw new Error('找不到目前球局');
    displayLayout(latest.game.layout);
    game = latest.game;
    submitted = latest.submitted;
    resetStroke(true);
  }

  function outcomeText(shot: Game['shots'][number]): string {
    if (shot.fouls.length) return `犯規 · ${shot.fouls.map(foul => foulText[foul]).join('、')}`;
    if (shot.phase === 'complete') return '九號球入袋，球局完成。';
    const pockets = shot.simulation.events.filter(event => event.kind === 'pocket').map(event => event.ball);
    return pockets.length ? `進袋球號 ${pockets.join('、')}` : '合法擊球。';
  }

  async function release(source: 'key' | 'pointer') {
    if (chargeAt === undefined || input !== source) return;
    collisionAudio.prepare();
    const force = power();
    chargeAt = undefined;
    input = undefined;
    cancelAnimationFrame(chargeFrame);
    const stroke: Stroke = {
      phi: angle, v0: cueSpeed(force, game.phase === 'break'), theta: layout.tilt,
      a: tip.x * layout.tipOffsetScale, b: tip.y * layout.tipOffsetScale,
      seed: game.shots.length,
    };
    const balls: Position[] = placement ? [{ id: 0, ...placement }, ...game.balls] : game.balls;
    busy = true;
    message = '正在計算球路…';
    update();
    try {
      const reply = await requestPhysics({ kind: 'shot', balls, stroke });
      if (!('shot' in reply)) throw new Error('未收到模擬結果');
      rolling = true;
      message = '等待全桌停球…';
      update();
      const pullback = top ? undefined : view.shotPullback(reply.shot.trajectory.duration, force);
      await animate(reply.shot, () => true, pullback);
      rolling = false;
      const next = settleStroke(game, balls, stroke, placement, reply.shot);
      saving = true;
      update();
      if (await storage.save(next, game)) {
        game = next;
        submitted = false;
        resetStroke(next.phase === 'ball-in-hand');
        message = outcomeText(next.shots.at(-1)!);
        if (game.phase === 'complete') await showFinish();
      } else {
        await restoreLatest();
        message = '另一個分頁已更新球局，已載入最近存檔。';
      }
    } catch (error) {
      message = `這一桿未能結算。 ${String(error)}`;
    } finally {
      rolling = false;
      saving = false;
      busy = false;
      update();
    }
  }

  function refreshTrails() {
    view.setTrails(trails.checked ? replayShot : undefined);
    view.render();
  }

  async function play(index: number, continuous: boolean) {
    const selected = replay;
    if (!selected) return;
    collisionAudio.prepare();
    const token = ++replayToken;
    for (let cursor = index; cursor < selected.shots.length; cursor++) {
      replayIndex = cursor;
      shotSelect.value = String(cursor);
      const shot = selected.shots[cursor];
      replayShot = undefined;
      message = `回放第 ${cursor + 1} 桿…`;
      view.setTrails();
      update();
      if (!await animate(shot.simulation, () => token === replayToken)) return;
      view.setPositions(shot.final);
      message = outcomeText(shot);
      replayShot = shot.simulation.trajectory;
      refreshTrails();
      update();
      if (!continuous || cursor === selected.shots.length - 1) return;
      await new Promise(resolve => setTimeout(resolve, 700));
      if (token !== replayToken) return;
    }
  }

  function viewReplay(selected: Game) {
    if (!selected.shots.length) return;
    if (rankDialog.open) rankDialog.close();
    if (finishDialog.open) finishDialog.close();
    cancelCharge();
    displayLayout(selected.layout);
    replay = selected;
    shotSelect.replaceChildren(...selected.shots.map((_, i) => new Option(`第 ${i + 1} 桿`, String(i))));
    void play(0, false);
  }

  function exitReplay() {
    replayToken++;
    replay = undefined;
    replayShot = undefined;
    displayLayout(game.layout);
    view.setTrails();
    message = '';
    update();
  }

  async function showFinish() {
    const finished = game;
    if (finished.finishedAt === null) return;
    const ranks = await storage.ranks();
    const candidate = rankFor(finished, '');
    const threshold = ranks.at(LEADERBOARD_SIZE - 1);
    const listed = ranks.some(rank => rank.id === finished.id);
    const eligible = !submitted && !listed && (!threshold || compareRanks(candidate, threshold) < 0);
    element('finish-summary').textContent = `${finished.shots.length} 桿 · ${finished.foulCount} 次犯規`;
    element('name-status').textContent = '';
    nameForm.hidden = !eligible;
    nameForm.querySelector('button')!.disabled = false;
    nameInput.value = '';
    if (!finishDialog.open) finishDialog.showModal();
  }

  async function showRanks() {
    cancelCharge();
    const list = await storage.ranks();
    const container = element('ranking');
    container.replaceChildren();
    if (!list.length) {
      const empty = document.createElement('p');
      empty.textContent = '完成第一局後，成績會出現在這裡。';
      container.append(empty);
    } else {
      const ordered = document.createElement('ol');
      ordered.className = 'ranks';
      list.forEach((rank, index) => {
        const row = document.createElement('li');
        row.className = 'rank';
        const number = document.createElement('span');
        number.textContent = String(index + 1);
        const detail = document.createElement('div');
        const name = document.createElement('strong');
        name.textContent = rank.name;
        const meta = document.createElement('p');
        const date = new Date(rank.finishedAt);
        meta.textContent = `${rank.shotCount} 桿 · ${rank.foulCount} 犯規 · ${date.toLocaleString('zh-TW')}`;
        detail.append(name, meta);
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = '回放';
        button.onclick = async () => {
          const selected = await storage.replay(rank.id);
          if (selected) viewReplay(selected);
          else await showRanks();
        };
        row.append(number, detail, button);
        ordered.append(row);
      });
      container.append(ordered);
    }
    if (!rankDialog.open) rankDialog.showModal();
  }

  async function restart() {
    cancelCharge();
    if (game.phase !== 'complete' && (game.shots.length || placement)
      && !window.confirm('開始新的一局會結束目前球局。要繼續嗎？')) return;
    busy = true;
    update();
    try {
      await storage.save(newGame(layout), game);
      await restoreLatest();
      message = '';
    } catch (error) {
      message = `無法儲存新球局。 ${String(error)}`;
    } finally {
      busy = false;
      update();
    }
  }

  let drag: { id: number; x: number } | undefined;
  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || busy || replay || chargeAt !== undefined) return;
    const point = view.pointAt(event.clientX, event.clientY);
    viewport.focus({ preventScroll: true });
    if (placing() && point) place(point);
    else if (top && point && canShoot() && !aimLocked) {
      const cue = cuePosition()!;
      if (Math.hypot(point.y - cue.y, point.x - cue.x) < layout.radius) return;
      angle = Math.atan2(point.y - cue.y, point.x - cue.x);
      message = '';
      update();
    } else if (!top && canShoot() && !aimLocked) {
      drag = { id: event.pointerId, x: event.clientX };
      viewport.setPointerCapture(event.pointerId);
    }
  });
  viewport.addEventListener('pointermove', event => {
    if (placing() && !busy) {
      placingByKeyboard = false;
      movePlacement(view.pointAt(event.clientX, event.clientY));
    } else if (drag?.id === event.pointerId) {
      const delta = event.clientX - drag.x;
      drag.x = event.clientX;
      changeAngle(-delta * POINTER_AIM_STEP);
    }
  });
  viewport.addEventListener('lostpointercapture', () => { drag = undefined; });
  viewport.addEventListener('pointerleave', () => {
    if (placing() && !placingByKeyboard) movePlacement(undefined);
  });

  lowView.onclick = event => {
    setView(false);
    if (event.detail) viewport.focus({ preventScroll: true });
  };
  topView.onclick = event => {
    setView(true);
    if (event.detail) viewport.focus({ preventScroll: true });
  };
  replaceCue.onclick = event => {
    if (chargeAt !== undefined) return;
    placement = null;
    top = false;
    message = '';
    update();
    if (event.detail) viewport.focus({ preventScroll: true });
  };
  lockButton.onclick = event => {
    if (chargeAt !== undefined) return;
    aimLocked = !aimLocked;
    message = '';
    update();
    if (event.detail) viewport.focus({ preventScroll: true });
  };
  aimGuideButton.onclick = event => {
    showAimGuide = !showAimGuide;
    update();
    if (event.detail) viewport.focus({ preventScroll: true });
  };

  function pointTip(event: PointerEvent) {
    const bounds = tipButton.getBoundingClientRect();
    setTip((event.clientX - bounds.left) * 2 / bounds.width - 1,
      1 - (event.clientY - bounds.top) * 2 / bounds.height);
  }
  tipButton.onpointerdown = event => {
    if (event.button !== 0 || tipButton.disabled) return;
    event.preventDefault();
    tipButton.setPointerCapture(event.pointerId);
    pointTip(event);
    viewport.focus({ preventScroll: true });
  };
  tipButton.onpointermove = event => {
    if (tipButton.hasPointerCapture(event.pointerId)) pointTip(event);
  };
  tipButton.onkeydown = event => {
    const x = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
    const y = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown');
    if (!x && !y && event.key !== 'Home') return;
    event.stopPropagation();
    event.preventDefault();
    if (event.key === 'Home') setTip(0, 0);
    else setTip(tip.x + x * .025, tip.y + y * .025);
  };
  element('reset-tip').onclick = event => {
    setTip(0, 0);
    if (event.detail) viewport.focus({ preventScroll: true });
  };
  shootButton.onpointerdown = event => {
    if (event.button !== 0 || !canShoot()) return;
    event.preventDefault();
    shootButton.setPointerCapture(event.pointerId);
    beginCharge('pointer');
  };
  shootButton.onpointerup = () => { void release('pointer'); };
  shootButton.onpointercancel = cancelCharge;
  shootButton.onlostpointercapture = () => { if (input === 'pointer') cancelCharge(); };

  window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || rankDialog.open || finishDialog.open
      || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (event.code === 'Space' && (canShoot() || input === 'key')
      && (!(event.target instanceof HTMLButtonElement) || event.target === shootButton)) {
      event.preventDefault();
      if (!event.repeat) beginCharge('key');
    } else if (event.code === 'KeyV' && !event.repeat) {
      setView(!top);
    } else if (event.code === 'Escape') {
      cancelCharge();
    } else if (placing() && (event.key.startsWith('Arrow') || event.key === 'Enter') && event.target === viewport) {
      event.preventDefault();
      const point = hover ?? { x: 0, y: game.phase === 'break' ? headString(game.layout) - .09 : 0 };
      if (event.key === 'Enter') place(point);
      else {
        placingByKeyboard = true;
        const step = event.shiftKey ? .01 : .04;
        const x = point.x + (Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown')) * -step;
        const y = point.y + (Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')) * step;
        movePlacement({ x, y });
      }
    } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && canShoot()) {
      event.preventDefault();
      changeAngle(event.key === 'ArrowLeft' ? KEYBOARD_AIM_STEP : -KEYBOARD_AIM_STEP);
    }
  });
  window.addEventListener('keyup', event => {
    if (event.code === 'Space' && input === 'key') {
      event.preventDefault();
      void release('key');
    }
  });
  window.addEventListener('blur', cancelCharge);
  rankButton.onclick = () => { void showRanks().catch(error => {
    message = `無法讀取排行。 ${String(error)}`;
    update();
  }); };
  newButton.onclick = () => { void restart(); };
  resultButton.onclick = () => { void showFinish().catch(error => {
    message = `無法讀取本局結果。 ${String(error)}`;
    update();
  }); };
  element('close-ranks').onclick = () => rankDialog.close();
  element('close-finish').onclick = () => finishDialog.close();
  element('watch-finish').onclick = () => viewReplay(game);
  element('play-all').onclick = () => { void play(0, true); };
  element('exit-replay').onclick = exitReplay;
  shotSelect.onchange = () => { void play(Number(shotSelect.value), false); };
  trails.onchange = refreshTrails;

  nameForm.onsubmit = async event => {
    event.preventDefault();
    const name = nameInput.value.trim();
    const feedback = element('name-status');
    if (!name) {
      feedback.textContent = '請輸入姓名或暱稱。';
      return;
    }
    const button = nameForm.querySelector('button')!;
    button.disabled = true;
    try {
      const outcome = await storage.submit(game, name);
      submitted = outcome !== 'stale';
      feedback.textContent = outcome === 'ranked' ? '已儲存至本機排行。'
        : outcome === 'outside' ? '已有更高順位的成績，這局未進前十名。' : '另一個分頁已更新球局。';
    } catch (error) {
      feedback.textContent = `無法儲存成績。 ${String(error)}`;
    } finally {
      button.disabled = submitted;
    }
  };

  resetStroke();
  update();
  if (game.phase === 'complete') await showFinish();
}

void start().catch(error => {
  stage.textContent = '載入失敗';
  status.textContent = String(error);
  newButton.disabled = true;
  rankButton.disabled = true;
});
