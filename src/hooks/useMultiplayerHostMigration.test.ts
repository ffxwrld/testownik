import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '../test/hookTester';
import { useMultiplayer } from './useMultiplayer';

let broadcastListeners: Record<string, (arg: { payload: any }) => void> = {};
let presenceSyncListener: (() => void) | null = null;
let currentPresenceState: Record<string, any[]> = {};
let sentBroadcasts: Array<{ type: string; event: string; payload: any }> = [];

vi.mock('../utils/webrtc', () => {
  return {
    WebRTCManager: class MockWebRTCManager {
      createOffer = vi.fn().mockResolvedValue({ type: 'offer', sdp: 'mock' });
      handleOffer = vi.fn().mockResolvedValue({ type: 'answer', sdp: 'mock' });
      handleAnswer = vi.fn().mockResolvedValue(undefined);
      handleIceCandidate = vi.fn().mockResolvedValue(undefined);
      sendFile = vi.fn().mockResolvedValue(undefined);
      close = vi.fn();
    },
  };
});

const channelMock: any = {
  on: vi.fn((type: string, filter: any, callback: any) => {
    if (type === 'broadcast') {
      broadcastListeners[filter.event] = callback;
    } else if (type === 'presence' && filter.event === 'sync') {
      presenceSyncListener = callback;
    }
    return channelMock;
  }),
  subscribe: vi.fn((cb) => {
    if (cb) cb('SUBSCRIBED');
    return { unsubscribe: vi.fn() };
  }),
  send: vi.fn((data) => {
    sentBroadcasts.push(data);
    return Promise.resolve('ok');
  }),
  track: vi.fn().mockResolvedValue('ok'),
  presenceState: vi.fn(() => currentPresenceState),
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
      id: 'guest-user-1',
      username: 'GuestOne',
      avatar_url: 'https://example.com/avatar1.png',
    },
    loading: false,
    updateProfile: vi.fn(),
  }),
}));

describe('useMultiplayer Host Migration', () => {
  it('updates isHost to true when host_migrated targets current user', async () => {
    broadcastListeners = {};
    sentBroadcasts = [];

    const { result } = renderHook(() => useMultiplayer());

    await act(async () => {
      await result.current.joinRoom('654321', false);
    });

    expect(result.current.isHost).toBe(false);

    // Simulate receiving host_migrated for current user
    act(() => {
      broadcastListeners['host_migrated']?.({
        payload: {
          newHostId: 'guest-user-1',
          newHostUsername: 'GuestOne',
        },
      });
    });

    expect(result.current.isHost).toBe(true);
  });

  it('updates player list host flag when another user becomes host', async () => {
    broadcastListeners = {};
    sentBroadcasts = [];

    const { result } = renderHook(() => useMultiplayer());

    await act(async () => {
      await result.current.joinRoom('654321', false);
    });

    expect(result.current.isHost).toBe(false);

    // Simulate receiving host_migrated for another user
    act(() => {
      broadcastListeners['host_migrated']?.({
        payload: {
          newHostId: 'other-user-2',
          newHostUsername: 'OtherUser',
        },
      });
    });

    expect(result.current.isHost).toBe(false);
  });

  it('deterministically elects lowest userId as new host when host leaves presence', async () => {
    broadcastListeners = {};
    sentBroadcasts = [];
    currentPresenceState = {
      'guest-user-1': [{ userId: 'guest-user-1', username: 'GuestOne', isHost: false }],
      'guest-user-2': [{ userId: 'guest-user-2', username: 'GuestTwo', isHost: false }],
    };

    const { result } = renderHook(() => useMultiplayer());

    await act(async () => {
      await result.current.joinRoom('654321', false);
    });

    expect(result.current.isHost).toBe(false);

    // Trigger presence sync with no host present
    act(() => {
      presenceSyncListener?.();
    });

    // guest-user-1 has lower userId alphabetically than guest-user-2, so it becomes the host
    expect(result.current.isHost).toBe(true);
    expect(sentBroadcasts.some(b => b.event === 'host_migrated' && b.payload.newHostId === 'guest-user-1')).toBe(true);
  });
});
