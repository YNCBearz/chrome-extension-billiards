import { LEADERBOARD_SIZE } from './model.ts';
import type { Game, Rank } from './model.ts';

export interface Progress { game: Game; submitted: boolean }

const ACTIVE = 'active';
const RANKS = 'ranks';
const REPLAYS = 'replays';
const ACTIVE_KEY = 'current';

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB 交易中止'));
  });
}

export function compareRanks(a: Rank, b: Rank): number {
  return a.foulCount - b.foulCount || a.shotCount - b.shotCount
    || a.finishedAt - b.finishedAt || a.id.localeCompare(b.id);
}

export function rankFor(game: Game, name: string): Rank {
  if (game.finishedAt === null) throw new Error('這局尚未完成');
  return { id: game.id, name, finishedAt: game.finishedAt, shotCount: game.shots.length, foulCount: game.foulCount };
}

function matches(stored: Progress | undefined, expected: Game | undefined): boolean {
  return stored?.game.id === expected?.id && stored?.game.shots.length === expected?.shots.length;
}

export async function openStorage(factory: IDBFactory = indexedDB, databaseName = 'nine-ball-practice') {
  const request = factory.open(databaseName, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(ACTIVE);
    request.result.createObjectStore(RANKS, { keyPath: 'id' });
    request.result.createObjectStore(REPLAYS);
  };
  const db = await result(request);

  async function load(): Promise<Progress | undefined> {
    return result(db.transaction(ACTIVE).objectStore(ACTIVE).get(ACTIVE_KEY));
  }

  async function save(game: Game, preceding?: Game): Promise<boolean> {
    const transaction = db.transaction(ACTIVE, 'readwrite');
    const done = committed(transaction);
    const store = transaction.objectStore(ACTIVE);
    const stored: Progress | undefined = await result(store.get(ACTIVE_KEY));
    const accepted = matches(stored, preceding);
    if (accepted) store.put({ game, submitted: false } satisfies Progress, ACTIVE_KEY);
    await done;
    return accepted;
  }

  async function ranks(): Promise<Rank[]> {
    const list: Rank[] = await result(db.transaction(RANKS).objectStore(RANKS).getAll());
    return list.sort(compareRanks);
  }

  async function replay(id: string): Promise<Game | undefined> {
    return result(db.transaction(REPLAYS).objectStore(REPLAYS).get(id));
  }

  async function submit(game: Game, name: string): Promise<'ranked' | 'outside' | 'stale'> {
    const candidate = rankFor(game, name);
    const transaction = db.transaction([ACTIVE, RANKS, REPLAYS], 'readwrite');
    const done = committed(transaction);
    const active = transaction.objectStore(ACTIVE);
    const rankStore = transaction.objectStore(RANKS);
    const replayStore = transaction.objectStore(REPLAYS);
    const [stored, list] = await Promise.all([
      result<Progress | undefined>(active.get(ACTIVE_KEY)), result<Rank[]>(rankStore.getAll()),
    ]);
    const existing = list.some(rank => rank.id === candidate.id);
    let outcome: 'ranked' | 'outside' | 'stale' = 'stale';
    if (matches(stored, game) && stored && !stored.submitted) {
      const order = [...list.filter(rank => rank.id !== candidate.id), candidate].sort(compareRanks);
      const top = order.slice(0, LEADERBOARD_SIZE);
      outcome = top.some(rank => rank.id === candidate.id) ? 'ranked' : 'outside';
      if (outcome === 'ranked' && !existing) {
        rankStore.put(candidate);
        replayStore.put(stored.game, candidate.id);
      }
      for (const evicted of order.slice(LEADERBOARD_SIZE)) {
        rankStore.delete(evicted.id);
        replayStore.delete(evicted.id);
      }
      active.put({ game: stored.game, submitted: true } satisfies Progress, ACTIVE_KEY);
    } else if (existing) {
      outcome = 'ranked';
    }
    await done;
    return outcome;
  }

  return { load, save, ranks, replay, submit };
}
