export const FRAME_RATE = 60;
export const FRAME_STRIDE = 8;
export const POCKETED = 4;
export const REPLAY_FORMAT = 1;
export const LEADERBOARD_SIZE = 10;
export const BALL_COLORS = ['#f5ecdc', '#e7ad2d', '#396db1', '#be453e', '#765496',
  '#e38940', '#36765f', '#813d45', '#262621', '#dba437'];

export interface Point { x: number; y: number }
export interface Position extends Point { id: number }

export interface Table {
  width: number;
  length: number;
  linear: { p1: Point; p2: Point; height: number }[];
  circular: { center: Point; radius: number; height: number }[];
  pockets: { center: Point; radius: number }[];
}

export interface Layout {
  table: Table;
  radius: number;
  objectBalls: Position[];
  kernel: string;
  tableId: string;
  tilt: number;
  tipContactLimit: number;
  tipOffsetScale: number;
}

export function headString(layout: Layout): number {
  return -layout.table.length / 4;
}

export interface Stroke {
  phi: number;
  v0: number;
  theta: number;
  a: number;
  b: number;
  seed: number;
}

export type ShotEvent =
  | { kind: 'contact'; time: number; ball: number; other: number; speed?: number; updatedBalls?: number }
  | { kind: 'rail' | 'pocket' | 'off'; time: number; ball: number };

export interface Trajectory {
  duration: number;
  ballIds: number[];
  frames: Float32Array;
}

export interface Simulation {
  events: ShotEvent[];
  final: Position[];
  trajectory: Trajectory;
  kernel: string;
}

export type Phase = 'break' | 'ball-in-hand' | 'aim' | 'complete';
export type Foul = 'no-contact' | 'wrong-ball' | 'no-rail' | 'break-rails' | 'scratch' | 'off-table';

export interface Shot {
  stroke: Stroke;
  placement: Point | null;
  simulation: Simulation;
  final: Position[];
  fouls: Foul[];
  phase: Phase;
}

export interface Game {
  id: string;
  format: typeof REPLAY_FORMAT;
  layout: Layout;
  balls: Position[];
  phase: Phase;
  foulCount: number;
  shots: Shot[];
  finishedAt: number | null;
}

export interface Rank {
  id: string;
  name: string;
  finishedAt: number;
  shotCount: number;
  foulCount: number;
}
