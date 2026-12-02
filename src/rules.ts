import { REPLAY_FORMAT } from './model.ts';
import type { Foul, Game, Layout, Phase, Point, Position, ShotEvent, Simulation, Stroke } from './model.ts';

export const foulText: Record<Foul, string> = {
  'no-contact': '母球未碰到子球',
  'wrong-ball': '母球先碰到的不是最小號球',
  'no-rail': '首碰後未進球也未碰庫',
  'break-rails': '開球未進球，且少於四顆不同子球碰庫',
  scratch: '母球進袋',
  'off-table': '有球離桌',
};

export function newGame(layout: Layout, id: string = crypto.randomUUID()): Game {
  return {
    id, layout, format: REPLAY_FORMAT, balls: layout.objectBalls, phase: 'break',
    foulCount: 0, shots: [], finishedAt: null,
  };
}

export function headString(layout: Layout): number {
  return -layout.table.length / 4;
}

export function placementError(game: Game, point: Point): string {
  const { table, radius } = game.layout;
  const { x, y } = point;
  if (!Number.isFinite(x) || !Number.isFinite(y)
    || Math.abs(x) > table.width / 2 - radius || Math.abs(y) > table.length / 2 - radius) {
    return '請將母球放在有效桌面內';
  }
  if (game.phase === 'break' && y >= headString(game.layout)) return '開球時母球中心須在開球線後';
  if (table.pockets.some(pocket => Math.hypot(x - pocket.center.x, y - pocket.center.y) <= pocket.radius)) {
    return '母球不能放在袋口';
  }
  if (table.circular.some(jaw => Math.hypot(x - jaw.center.x, y - jaw.center.y) < jaw.radius + radius)) {
    return '母球不能與袋角重疊';
  }
  if (game.balls.some(ball => Math.hypot(x - ball.x, y - ball.y) < 2 * radius + 1e-7)) {
    return '母球與子球重疊';
  }
  return '';
}

export function lowestBall(balls: Position[]): number {
  return Math.min(...balls.filter(ball => ball.id > 0).map(ball => ball.id));
}

export function judgeStroke(lowest: number, opening: boolean, events: ShotEvent[]): Foul[] {
  const fouls: Foul[] = [];
  const first = events.findIndex(event => event.kind === 'contact' && (event.ball === 0 || event.other === 0));
  const collision = events[first];
  if (!collision) fouls.push('no-contact');
  else if (collision.kind === 'contact' && (collision.ball === 0 ? collision.other : collision.ball) !== lowest) {
    fouls.push('wrong-ball');
  }

  const pockets = events.filter(event => event.kind === 'pocket');
  const objectPocketed = pockets.some(event => event.ball !== 0);
  if (pockets.some(event => event.ball === 0)) fouls.push('scratch');
  if (events.some(event => event.kind === 'off')) fouls.push('off-table');

  if (!objectPocketed && opening) {
    const rails = new Set(events.filter(event => event.kind === 'rail' && event.ball !== 0).map(event => event.ball));
    if (rails.size < 4) fouls.push('break-rails');
  } else if (!objectPocketed && first >= 0 && !events.slice(first + 1).some(event => event.kind === 'rail')) {
    fouls.push('no-rail');
  }

  return fouls;
}

function spotNine(layout: Layout, balls: Position[]): Position {
  const { table, radius } = layout;
  const footSpot = table.length / 4;
  const separation = 2 * radius + 1e-7;
  const limit = table.length / 2 - radius;
  const intervals = balls.filter(ball => Math.abs(ball.x) < separation).map(ball => {
    const reach = Math.sqrt(separation ** 2 - ball.x ** 2);
    return [ball.y - reach, ball.y + reach];
  });
  const free = (y: number) => !intervals.some(([low, high]) => y > low && y < high);
  const towardFoot = [footSpot, ...intervals.map(([, high]) => high)].filter(y => y >= footSpot && y <= limit && free(y));
  const towardHead = intervals.map(([low]) => low).filter(y => y < footSpot && y >= -limit && free(y));
  return { id: 9, x: 0, y: towardFoot.length ? Math.min(...towardFoot) : Math.max(...towardHead) };
}

export function settleStroke(
  game: Game, balls: Position[], stroke: Stroke, placement: Point | null, simulation: Simulation, now = Date.now(),
): Game {
  const fouls = judgeStroke(lowestBall(balls), game.phase === 'break', simulation.events);
  const ninePocketed = simulation.events.some(event => event.kind === 'pocket' && event.ball === 9);
  let phase: Phase = 'aim';
  let final = simulation.final;
  if (fouls.length) {
    phase = 'ball-in-hand';
    final = final.filter(ball => ball.id !== 0);
    if (!final.some(ball => ball.id === 9)) final.push(spotNine(game.layout, final));
  } else if (ninePocketed) {
    phase = 'complete';
  }
  return {
    ...game,
    phase, balls: final, foulCount: game.foulCount + Number(fouls.length > 0),
    finishedAt: phase === 'complete' ? now : null,
    shots: [...game.shots, { stroke, placement, simulation, final, fouls, phase }],
  };
}
