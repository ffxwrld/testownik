import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '../test/hookTester';
import { useMultiplayer } from './useMultiplayer';

let broadcastListeners: Record<string, (arg: { payload: unknown }) => void> = {};
let presenceSyncListener: (() => void) | null = null;
let mockPresenceState: Record<string, Array<Record<string, unknown>>> = {};

vi.mock('../utils/webrtc', () => ({
  WebRTCManager: class MockWebRTCManager {
    isConnected = vi.fn(() => false);
    createOffer = vi.fn().mockResolvedValue({ type: 'offer', sdp: 'mock' });
    handleOffer = vi.fn().mockResolvedValue({ type: 'answer', sdp: 'mock' });
    handleAnswer = vi.fn().mockResolvedValue(undefined);
    handleIceCandidate = vi.fn().mockResolvedValue(undefined);
    sendFile = vi.fn().mockResolvedValue(undefined);
    close = vi.fn();
  },
}));

const channelMock = {
  on: vi.fn((type: string, filter: { event: string }, callback: (arg: { payload: unknown }) => void) => {
    if (type === 'broadcast') {
      broadcastListeners[filter.event] = callback;
    } else if (type === 'presence' && filter.event === 'sync') {
      presenceSyncListener = callback as unknown as () => void;
    }
    return channelMock;
  }),
  subscribe: vi.fn((cb?: (status: string) => void) => {
    if (cb) cb('SUBSCRIBED');
    return { unsubscribe: vi.fn() };
  }),
  send: vi.fn().mockResolvedValue('ok'),
  track: vi.fn().mockResolvedValue('ok'),
  presenceState: vi.fn(() => mockPresenceState),
};

vi.mock('../lib/supabase', () => ({
  supabase: {
    channel: vi.fn(() => channelMock),
    removeChannel: vi.fn(),
  },
}));

vi.mock('./useProfile', () => ({
  useProfile: () => ({
    profile: {
      id: 'host-1',
      username: 'HostOne',
      avatar_url: 'https://example.com/avatar.png',
    },
    loading: false,
    updateProfile: vi.fn(),
  }),
}));

describe('useMultiplayer security hardening (NV-19, NV-22, NV-23)', () => {
  it('prevents spoofed host_migrated from demoting an active host and ignores null sync payloads (NV-19)', async () => {
    broadcastListeners = {};
    const { result } = renderHook(() => useMultiplayer());

    await act(async () => {
      await result.current.joinRoom('123456', true);
    });
    expect(result.current.isHost).toBe(true);

    act(() => {
      broadcastListeners['host_migrated']?.({
        payload: { newHostId: 'attacker-99', newHostUsername: 'Evil' },
      });
      broadcastListeners['tug_sync']?.({ payload: null });
      broadcastListeners['poker_sync']?.({ payload: null });
    });

    expect(result.current.isHost).toBe(true);
    expect(result.current.tugState.ropePosition).toBe(0);
    expect(result.current.pokerState.phase).toBe('wager');
  });

  it('clamps extreme tug_pull delta and ignores NaN (NV-22)', async () => {
    broadcastListeners = {};
    const { result } = renderHook(() => useMultiplayer());

    await act(async () => {
      await result.current.joinRoom('123456', true);
    });

    act(() => {
      broadcastListeners['tug_pull']?.({ payload: { delta: -200 } });
    });
    expect(result.current.tugState.ropePosition).toBe(-25);
    expect(result.current.tugState.winner).toBeNull();

    act(() => {
      broadcastListeners['tug_pull']?.({ payload: { delta: Number.NaN } });
    });
    expect(result.current.tugState.ropePosition).toBe(-25);
  });

  it('clamps negative poker wagers and rejects oversized chunk overflow without throwing (NV-22, NV-23)', async () => {
    broadcastListeners = {};
    const { result } = renderHook(() => useMultiplayer());

    await act(async () => {
      await result.current.joinRoom('123456', false);
    });

    act(() => {
      broadcastListeners['poker_wager']?.({ payload: { userId: 'attacker', amount: -500 } });
    });
    expect(result.current.pokerState.wagers['attacker']).toBe(10);

    // Attempt buffer overflow via forged totalSize = 1 with 4-byte chunk
    act(() => {
      broadcastListeners['pkg_transfer_start']?.({
        payload: { sender: 'evil', target: 'all', totalChunks: 1, totalSize: 1 },
      });
      broadcastListeners['pkg_transfer_chunk']?.({
        payload: { sender: 'evil', target: 'all', chunkIndex: 0, totalChunks: 1, data: btoa('AAAA') },
      });
    });
    expect(result.current.receivedFile).toBeNull();
  });

  it('sends a single shared Realtime broadcast for multiple relay guests instead of N sequential copies', async () => {
    broadcastListeners = {};
    channelMock.send.mockClear();
    mockPresenceState = {
      'host-1': [{ userId: 'host-1', username: 'HostOne', isHost: true, status: 'joined' }],
      'guest-1': [{ userId: 'guest-1', username: 'G1', isHost: false, status: 'joined' }],
      'guest-2': [{ userId: 'guest-2', username: 'G2', isHost: false, status: 'joined' }],
      'guest-3': [{ userId: 'guest-3', username: 'G3', isHost: false, status: 'joined' }],
    };

    const { result } = renderHook(() => useMultiplayer());

    await act(async () => {
      await result.current.joinRoom('123456', true);
    });
    act(() => {
      presenceSyncListener?.();
    });

    const dummyBlob = new Blob(['test-zip-data'], { type: 'application/zip' });
    await act(async () => {
      await result.current.sendFileToAll(dummyBlob);
    });

    const startEvents = channelMock.send.mock.calls
      .map(c => c[0])
      .filter((m: { event?: string }) => m?.event === 'pkg_transfer_start');

    expect(startEvents).toHaveLength(1);
    expect(startEvents[0].payload.target).toBe('all');
    expect(startEvents[0].payload.targetUserIds).toEqual(['guest-1', 'guest-2', 'guest-3']);
  });
});
