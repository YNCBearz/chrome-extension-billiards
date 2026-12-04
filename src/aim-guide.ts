import type { Layout, Point, Position } from './model.ts';

export function aimGuideEnd({ table, radius }: Layout, cue: Point, angle: number, balls: readonly Position[]): Point {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  // Bound the guide even if the ray leaves through a gap in the cushion geometry.
  let distance = Math.min(
    (table.width / 2 + radius - Math.sign(dx) * cue.x) / Math.abs(dx),
    (table.length / 2 + radius - Math.sign(dy) * cue.y) / Math.abs(dy),
  );

  function checkCircle(center: Point, reach: number) {
    const x = center.x - cue.x;
    const y = center.y - cue.y;
    const forward = x * dx + y * dy;
    const offset = x * dy - y * dx;
    if (forward > 0 && Math.abs(offset) <= reach) {
      const hit = forward - Math.sqrt(reach * reach - offset * offset);
      distance = Math.min(distance, Math.max(0, hit));
    }
  }

  for (const ball of balls) {
    if (ball.id !== 0) checkCircle(ball, 2 * radius);
  }
  for (const jaw of table.circular) checkCircle(jaw.center, jaw.radius + radius);
  for (const pocket of table.pockets) checkCircle(pocket.center, pocket.radius);

  for (const { p1, p2 } of table.linear) {
    const length = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const tx = (p2.x - p1.x) / length;
    const ty = (p2.y - p1.y) / length;
    const approach = dx * ty - dy * tx;
    if (approach <= 0) continue;
    const x = cue.x - p1.x;
    const y = cue.y - p1.y;
    const clearance = y * tx - x * ty;
    if (clearance < 0) continue;
    const hit = Math.max(0, (clearance - radius) / approach);
    const along = (x + dx * hit) * tx + (y + dy * hit) * ty;
    if (along >= 0 && along <= length) distance = Math.min(distance, hit);
  }

  return { x: cue.x + dx * distance, y: cue.y + dy * distance };
}
