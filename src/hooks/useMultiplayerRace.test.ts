import { describe, it, expect, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({
  supabase: {
    channel: vi.fn(),
    removeChannel: vi.fn(),
  },
}));

vi.mock('./useProfile', () => ({
  useProfile: () => ({ profile: null }),
}));

import {
  mergeRacePresencePlayers,
  compareFinishedRacePlayers,
  rankRacePlayers,
  type Player,
} from './useMultiplayer';

describe('useMultiplayer Race helpers', () => {
  describe('mergeRacePresencePlayers', () => {
    it('preserves broadcast progress and finish stats when presence sync arrives with progress 0', () => {
      const prev: Player[] = [
        {
          userId: 'u1',
          username: 'Alice',
          avatarUrl: 'https://example.com/a.png',
          isHost: true,
          status: 'ready',
          progress: 65,
        },
        {
          userId: 'u2',
          username: 'Bob',
          avatarUrl: '',
          isHost: false,
          status: 'ready',
          progress: 100,
          accuracy: 92,
          timeSeconds: 48,
          finishedAt: 1700000000000,
        },
      ];

      const presenceSnapshot: Player[] = [
        {
          userId: 'u1',
          username: 'Alice',
          avatarUrl: 'https://example.com/a.png',
          isHost: true,
          status: 'joined',
          progress: 0,
        },
        {
          userId: 'u2',
          username: 'Bob',
          avatarUrl: '',
          isHost: false,
          status: 'joined',
          progress: 0,
        },
      ];

      const merged = mergeRacePresencePlayers(prev, presenceSnapshot);
      const alice = merged.find(p => p.userId === 'u1');
      const bob = merged.find(p => p.userId === 'u2');

      expect(alice?.progress).toBe(65);
      expect(alice?.status).toBe('ready');
      expect(bob?.progress).toBe(100);
      expect(bob?.accuracy).toBe(92);
      expect(bob?.timeSeconds).toBe(48);
      expect(bob?.finishedAt).toBe(1700000000000);
    });

    it('marks unfinished disconnected player as DNF but keeps already-finished player intact', () => {
      const prev: Player[] = [
        {
          userId: 'u1',
          username: 'Alice',
          avatarUrl: '',
          isHost: true,
          status: 'ready',
          progress: 40,
        },
        {
          userId: 'u2',
          username: 'Bob',
          avatarUrl: '',
          isHost: false,
          status: 'ready',
          progress: 100,
          accuracy: 95,
          timeSeconds: 32,
          finishedAt: 1700000000000,
        },
        {
          userId: 'u3',
          username: 'Charlie',
          avatarUrl: '',
          isHost: false,
          status: 'ready',
          progress: 25,
        },
      ];

      // Only Alice remains in presence; Bob (finished) and Charlie (mid-race) left
      const presenceSnapshot: Player[] = [
        {
          userId: 'u1',
          username: 'Alice',
          avatarUrl: '',
          isHost: true,
          status: 'joined',
          progress: 0,
        },
      ];

      const merged = mergeRacePresencePlayers(prev, presenceSnapshot);
      const bob = merged.find(p => p.userId === 'u2');
      const charlie = merged.find(p => p.userId === 'u3');

      expect(bob?.isDNF).toBe(false);
      expect(bob?.status).toBe('ready');
      expect(bob?.progress).toBe(100);
      expect(bob?.finishedAt).toBe(1700000000000);

      expect(charlie?.isDNF).toBe(true);
      expect(charlie?.status).toBe('disconnected');
      expect(charlie?.progress).toBe(25);
    });

    it('clears DNF and restores progress when a disconnected player reconnects', () => {
      const prev: Player[] = [
        {
          userId: 'u1',
          username: 'Alice',
          avatarUrl: '',
          isHost: false,
          status: 'disconnected',
          isDNF: true,
          progress: 55,
        },
      ];

      const presenceSnapshot: Player[] = [
        {
          userId: 'u1',
          username: 'Alice',
          avatarUrl: '',
          isHost: false,
          status: 'joined',
          progress: 0,
        },
      ];

      const merged = mergeRacePresencePlayers(prev, presenceSnapshot);
      expect(merged[0].isDNF).toBe(false);
      expect(merged[0].status).toBe('ready');
      expect(merged[0].progress).toBe(55);
    });
  });

  describe('compareFinishedRacePlayers & rankRacePlayers', () => {
    it('ranks by elapsed timeSeconds regardless of skewed finishedAt wall clocks', () => {
      const fasterWithLateClock: Player = {
        userId: 'u-fast',
        username: 'Fast',
        avatarUrl: '',
        isHost: false,
        status: 'ready',
        progress: 100,
        timeSeconds: 38,
        accuracy: 85,
        finishedAt: 1700000005000, // 5s later wall clock
      };
      const slowerWithEarlyClock: Player = {
        userId: 'u-slow',
        username: 'Slow',
        avatarUrl: '',
        isHost: true,
        status: 'ready',
        progress: 100,
        timeSeconds: 42,
        accuracy: 100,
        finishedAt: 1700000000000, // 5s earlier wall clock
      };

      const sorted = [slowerWithEarlyClock, fasterWithLateClock].sort(compareFinishedRacePlayers);
      expect(sorted.map(p => p.userId)).toEqual(['u-fast', 'u-slow']);
    });

    it('breaks equal timeSeconds ties by higher accuracy', () => {
      const lowAcc: Player = {
        userId: 'u1',
        username: 'LowAcc',
        avatarUrl: '',
        isHost: true,
        status: 'ready',
        progress: 100,
        timeSeconds: 45,
        accuracy: 70,
        finishedAt: 1700000000000,
      };
      const highAcc: Player = {
        userId: 'u2',
        username: 'HighAcc',
        avatarUrl: '',
        isHost: false,
        status: 'ready',
        progress: 100,
        timeSeconds: 45,
        accuracy: 95,
        finishedAt: 1700000001000,
      };

      const sorted = [lowAcc, highAcc].sort(compareFinishedRacePlayers);
      expect(sorted.map(p => p.userId)).toEqual(['u2', 'u1']);
    });

    it('orders finished players first, then active racers by progress, then DNF last', () => {
      const players: Player[] = [
        { userId: 'dnf', username: 'DNF', avatarUrl: '', isHost: false, status: 'disconnected', isDNF: true, progress: 80 },
        { userId: 'active-low', username: 'Low', avatarUrl: '', isHost: false, status: 'ready', progress: 30 },
        { userId: 'fin-2', username: 'Second', avatarUrl: '', isHost: false, status: 'ready', progress: 100, timeSeconds: 50, accuracy: 90, finishedAt: 200 },
        { userId: 'active-high', username: 'High', avatarUrl: '', isHost: false, status: 'ready', progress: 75 },
        { userId: 'fin-1', username: 'First', avatarUrl: '', isHost: true, status: 'ready', progress: 100, timeSeconds: 40, accuracy: 85, finishedAt: 300 },
      ];

      const ranked = rankRacePlayers(players);
      expect(ranked.map(p => p.userId)).toEqual(['fin-1', 'fin-2', 'active-high', 'active-low', 'dnf']);
    });
  });
});
