import { useState, useRef, useCallback, useEffect } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase';
import { WebRTCManager } from '../utils/webrtc';
import { useProfile } from './useProfile';

export interface Player {
  userId: string;
  username: string;
  avatarUrl: string;
  isHost: boolean;
  status: 'joined' | 'downloading' | 'ready' | 'disconnected';
  progress: number;
  accuracy?: number;
  timeSeconds?: number;
  finishedAt?: number;
  isDNF?: boolean;
}

/**
 * Deterministic Tug-of-War team assignment sorted canonically by userId
 * so every peer computes identical Team A / Team B membership regardless of Presence key order.
 */
export function assignTugOfWarTeams(players: Player[]): {
  teamA: Player[];
  teamB: Player[];
  teamByUserId: Record<string, 'A' | 'B'>;
} {
  const sorted = [...players].sort((a, b) => a.userId.localeCompare(b.userId));
  const teamA: Player[] = [];
  const teamB: Player[] = [];
  const teamByUserId: Record<string, 'A' | 'B'> = {};

  sorted.forEach((player, idx) => {
    const team: 'A' | 'B' = idx % 2 === 0 ? 'A' : 'B';
    teamByUserId[player.userId] = team;
    if (team === 'A') teamA.push(player);
    else teamB.push(player);
  });

  return { teamA, teamB, teamByUserId };
}

/**
 * Merges Supabase Presence sync snapshots into active race state without regressing
 * broadcast progress/finish metadata or marking already-finished players as DNF.
 */
export function mergeRacePresencePlayers(prev: Player[], presentPlayers: Player[]): Player[] {
  const dedupedPresent = new Map<string, Player>();
  presentPlayers.forEach(np => {
    dedupedPresent.set(np.userId, np);
  });

  const activeIds = new Set(dedupedPresent.keys());
  const merged: Player[] = [];

  dedupedPresent.forEach(np => {
    const existing = prev.find(ep => ep.userId === np.userId);
    if (existing) {
      merged.push({
        ...existing,
        username: np.username || existing.username,
        avatarUrl: np.avatarUrl || existing.avatarUrl,
        isHost: np.isHost,
        progress: Math.max(existing.progress ?? 0, np.progress ?? 0),
        isDNF: false,
        status: existing.status === 'disconnected' ? 'ready' : (existing.status || np.status),
      });
    } else {
      merged.push(np);
    }
  });

  prev.forEach(ep => {
    if (!activeIds.has(ep.userId)) {
      const alreadyFinished = ep.progress >= 100 || ep.finishedAt !== undefined;
      if (alreadyFinished) {
        merged.push({ ...ep, isDNF: false });
      } else {
        merged.push({ ...ep, status: 'disconnected', isDNF: true });
      }
    }
  });

  return merged;
}

/**
 * Deterministic comparator for finished Race players.
 * Ranks by actual elapsed solve time (immune to client wall-clock skew),
 * breaks ties by accuracy (higher wins), then local arrival timestamp, then userId.
 */
export function compareFinishedRacePlayers(a: Player, b: Player): number {
  const aHasTime = typeof a.timeSeconds === 'number' && Number.isFinite(a.timeSeconds);
  const bHasTime = typeof b.timeSeconds === 'number' && Number.isFinite(b.timeSeconds);

  if (aHasTime && bHasTime && a.timeSeconds !== b.timeSeconds) {
    return a.timeSeconds! - b.timeSeconds!;
  }

  if (aHasTime && bHasTime) {
    const aAcc = a.accuracy ?? -1;
    const bAcc = b.accuracy ?? -1;
    if (aAcc !== bAcc) {
      return bAcc - aAcc;
    }
  }

  const aFin = a.finishedAt ?? Infinity;
  const bFin = b.finishedAt ?? Infinity;
  if (aFin !== bFin) {
    return aFin - bFin;
  }

  return a.userId.localeCompare(b.userId);
}

/**
 * Ranks all players on the live Race track consistently with the Podium:
 * Finished players first (ordered via compareFinishedRacePlayers),
 * then active racers by progress descending, then DNF players last.
 */
export function rankRacePlayers(players: Player[]): Player[] {
  return [...players].sort((a, b) => {
    const aFinished = a.progress >= 100 || a.finishedAt !== undefined;
    const bFinished = b.progress >= 100 || b.finishedAt !== undefined;
    const aDNF = !aFinished && (a.status === 'disconnected' || Boolean(a.isDNF));
    const bDNF = !bFinished && (b.status === 'disconnected' || Boolean(b.isDNF));

    if (aDNF && !bDNF) return 1;
    if (!aDNF && bDNF) return -1;

    if (aFinished && bFinished) {
      return compareFinishedRacePlayers(a, b);
    }
    if (aFinished && !bFinished) return -1;
    if (!aFinished && bFinished) return 1;

    if (b.progress !== a.progress) {
      return b.progress - a.progress;
    }

    return a.userId.localeCompare(b.userId);
  });
}

/**
 * Returns userIds of currently connected (non-DNF) players for Poker phase gating
 * so a disconnected player never stalls wager/answering transitions.
 */
export function getActivePokerUserIds(players: Player[], fallbackUserId?: string): string[] {
  const active = players
    .filter((p) => p.status !== 'disconnected' && !p.isDNF)
    .map((p) => p.userId);
  if (active.length > 0) return active;
  return fallbackUserId ? [fallbackUserId] : [];
}

interface PresenceUser {
  userId: string;
  username: string;
  avatarUrl?: string;
  isHost?: boolean;
  status?: Player['status'];
  progress?: number;
}

interface SignalingPayload {
  target: string;
  sender: string;
  type: 'offer' | 'answer' | 'ice-candidate';
  offer?: RTCSessionDescriptionInit;
  answer?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface ProgressUpdatePayload {
  userId: string;
  progress: number;
  status?: Player['status'];
}

interface TestProgressPayload {
  userId: string;
  progress: number;
  accuracy?: number;
  timeSeconds?: number;
  finishedAt?: number;
}

export type MultiplayerGameMode = 'race' | 'tug_of_war' | 'poker';

export interface TugPullPayload {
  userId: string;
  team: 'A' | 'B';
  delta: number;
  streak: number;
  isCorrect: boolean;
}

export interface TugSyncPayload {
  ropePosition: number; // -100 (Baza A) do +100 (Baza B)
  timeLeftSeconds: number;
  winner: 'A' | 'B' | 'tie' | null;
  winReason: 'knockout' | 'timeout' | null;
}

export interface PokerState {
  currentRound: number;
  totalRounds: number;
  phase: 'wager' | 'answering' | 'showdown' | 'ended';
  questionIndex: number;
  timeLeftSeconds: number;
  chips: Record<string, number>;
  wagers: Record<string, number>;
  answers: Record<string, number[]>;
  roundResults: Record<string, { isCorrect: boolean; chipDelta: number }> | null;
}

interface PackageTransferStartPayload {
  sender: string;
  target: string;
  targetUserIds?: string[];
  totalChunks: number;
  totalSize: number;
}

interface PackageTransferChunkPayload {
  sender: string;
  target: string;
  targetUserIds?: string[];
  chunkIndex: number;
  totalChunks: number;
  data: string;
}

const MULTIPLAYER_SESSION_KEY = 'testownik_multiplayer_session';

interface StoredMultiplayerSession {
  userId?: string;
  roomCode: string;
  isHost: boolean;
  raceStarted: boolean;
  gameMode?: MultiplayerGameMode;
}

function getStoredMultiplayerSession(): StoredMultiplayerSession | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(MULTIPLAYER_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setStoredMultiplayerSession(data: StoredMultiplayerSession): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const existing = getStoredMultiplayerSession();
      const merged: StoredMultiplayerSession = {
        ...data,
        userId: data.userId ?? existing?.userId,
      };
      sessionStorage.setItem(MULTIPLAYER_SESSION_KEY, JSON.stringify(merged));
    }
  } catch {}
}

function clearStoredMultiplayerSession(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(MULTIPLAYER_SESSION_KEY);
    }
  } catch {}
}

export const useMultiplayer = () => {
  const { t } = useTranslation();
  const { profile } = useProfile();
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const playersRef = useRef<Player[]>([]);
  playersRef.current = players;
  const [isHost, setIsHost] = useState(false);
  const isHostRef = useRef(false);
  const updateIsHost = useCallback((val: boolean) => {
    isHostRef.current = val;
    setIsHost(val);
  }, []);
  const [isSendingPackage, setIsSendingPackage] = useState(false);
  const [rematchEventCount, setRematchEventCount] = useState(0);
  const [returnToLobbyCount, setReturnToLobbyCount] = useState(0);
  
  // Maps a userId to their WebRTCManager
  const peersRef = useRef<Map<string, WebRTCManager>>(new Map());
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastBroadcastTimeRef = useRef(0);
  const lastBroadcastPercentRef = useRef<number | null>(null);
  const hasReconnectedRef = useRef(false);

  // Buffer for Supabase Realtime package chunks
  const incomingSupabasePkgRef = useRef<{
    totalChunks: number;
    totalSize: number;
    chunks: Map<number, Uint8Array>;
  } | null>(null);

  // Zwraca plik pobrany przez gościa
  const [receivedFile, setReceivedFile] = useState<Blob | null>(null);
  const [raceStarted, setRaceStarted] = useState(false);
  const raceStartedRef = useRef(false);
  raceStartedRef.current = raceStarted;

  // Game mode & Tug of War state
  const [gameMode, setGameModeState] = useState<MultiplayerGameMode>('race');
  const gameModeRef = useRef<MultiplayerGameMode>('race');
  gameModeRef.current = gameMode;

  const [tugState, setTugState] = useState<TugSyncPayload>({
    ropePosition: 0,
    timeLeftSeconds: 90,
    winner: null,
    winReason: null,
  });
  const tugStateRef = useRef(tugState);
  tugStateRef.current = tugState;
  const tugTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Poker state
  const [pokerState, setPokerState] = useState<PokerState>({
    currentRound: 1,
    totalRounds: 5,
    phase: 'wager',
    questionIndex: 0,
    timeLeftSeconds: 10,
    chips: {},
    wagers: {},
    answers: {},
    roundResults: null,
  });
  const pokerStateRef = useRef(pokerState);
  pokerStateRef.current = pokerState;
  const pokerTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pokerAnswersCorrectRef = useRef<Record<string, boolean>>({});

  const [debugLogs, setDebugLogs] = useState<string[]>([]);
  const addLog = useCallback((msg: string) => setDebugLogs(p => [...p, msg].slice(-10)), []);

  const cleanup = useCallback(() => {
    clearStoredMultiplayerSession();
    updateIsHost(false);
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    peersRef.current.forEach(pc => pc.close());
    peersRef.current.clear();
    setRoomCode(null);
    setPlayers([]);
    setReceivedFile(null);
    setRaceStarted(false);
    raceStartedRef.current = false;
    incomingSupabasePkgRef.current = null;
    if (tugTimerRef.current) {
      clearInterval(tugTimerRef.current);
      tugTimerRef.current = null;
    }
    const resetTug: TugSyncPayload = {
      ropePosition: 0,
      timeLeftSeconds: 90,
      winner: null,
      winReason: null,
    };
    tugStateRef.current = resetTug;
    setTugState(resetTug);
    if (pokerTimerRef.current) {
      clearInterval(pokerTimerRef.current);
      pokerTimerRef.current = null;
    }
    pokerAnswersCorrectRef.current = {};
    const resetPoker: PokerState = {
      currentRound: 1,
      totalRounds: 5,
      phase: 'wager',
      questionIndex: 0,
      timeLeftSeconds: 10,
      chips: {},
      wagers: {},
      answers: {},
      roundResults: null,
    };
    pokerStateRef.current = resetPoker;
    setPokerState(resetPoker);
    setGameModeState('race');
    gameModeRef.current = 'race';
  }, []);

  const initWebRTCForPeer = useCallback((peerId: string) => {
    if (peersRef.current.has(peerId)) return peersRef.current.get(peerId)!;

    const manager = new WebRTCManager({
      onIceCandidate: (candidate) => {
        channelRef.current?.send({
          type: 'broadcast',
          event: 'signaling',
          payload: { target: peerId, sender: profile?.id, type: 'ice-candidate', candidate }
        });
      },
      onConnectionStateChange: (state) => {
        addLog(`WebRTC [${peerId}]: ${state}`);
        if (state === 'failed' || state === 'disconnected' || state === 'closed') {
          peersRef.current.delete(peerId);
        }
      },
      onDataChannel: () => {
        addLog(`Data Channel Open [${peerId}]`);
      }
    });

    let lastSentWebRTCPercent = 0;
    manager.onProgress = (percent) => {
      setPlayers(prev => prev.map(p => p.userId === profile?.id ? { ...p, progress: percent, status: 'downloading' } : p));
      if (percent === 100 || percent - lastSentWebRTCPercent >= 10) {
        lastSentWebRTCPercent = percent;
        channelRef.current?.send({
          type: 'broadcast',
          event: 'progress_update',
          payload: { userId: profile?.id, progress: percent, status: 'downloading' }
        });
      }
    };

    manager.onFileReceived = (blob) => {
      // Set received file; status 'ready' is deferred until unzip/import finishes
      setReceivedFile(blob);
      setPlayers(prev => prev.map(p => p.userId === profile?.id ? { ...p, progress: 100, status: 'downloading' } : p));
    };

    peersRef.current.set(peerId, manager);
    return manager;
  }, [profile?.id, addLog]);

  const sendPackageViaSupabase = async (
    blob: Blob,
    targetUserId: string,
    targetUserIds?: string[]
  ) => {
    if (!channelRef.current || !profile) return;
    const buffer = await blob.arrayBuffer();
    const uint8 = new Uint8Array(buffer);

    // 24KB binary -> ~32KB base64 per chunk (safely below 256KB Supabase message limit)
    const CHUNK_BINARY_SIZE = 24 * 1024;
    const totalChunks = Math.ceil(uint8.byteLength / CHUNK_BINARY_SIZE);
    const trackedIds = new Set(targetUserIds && targetUserIds.length > 0 ? targetUserIds : [targetUserId]);

    await channelRef.current.send({
      type: 'broadcast',
      event: 'pkg_transfer_start',
      payload: {
        sender: profile.id,
        target: targetUserId,
        ...(targetUserIds ? { targetUserIds } : {}),
        totalChunks,
        totalSize: uint8.byteLength,
      }
    });

    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_BINARY_SIZE;
      const end = Math.min(start + CHUNK_BINARY_SIZE, uint8.byteLength);
      const slice = uint8.subarray(start, end);

      let binary = '';
      for (let j = 0; j < slice.length; j++) {
        binary += String.fromCharCode(slice[j]);
      }
      const base64Data = btoa(binary);

      await channelRef.current.send({
        type: 'broadcast',
        event: 'pkg_transfer_chunk',
        payload: {
          sender: profile.id,
          target: targetUserId,
          ...(targetUserIds ? { targetUserIds } : {}),
          chunkIndex: i,
          totalChunks,
          data: base64Data,
        }
      });

      const percent = Math.min(99, Math.round(((i + 1) / totalChunks) * 100));
      setPlayers(prev => prev.map(p => trackedIds.has(p.userId) ? { ...p, progress: percent, status: 'downloading' } : p));

      if (i % 2 === 0) {
        await new Promise(r => setTimeout(r, 15));
      }
    }
  };

  const markPlayerReady = useCallback(() => {
    if (!profile) return;
    setPlayers(prev => prev.map(p => p.userId === profile.id ? { ...p, progress: 100, status: 'ready' } : p));
    channelRef.current?.send({
      type: 'broadcast',
      event: 'progress_update',
      payload: { userId: profile.id, progress: 100, status: 'ready' }
    });
  }, [profile]);

  const joinRoom = useCallback(async (code: string, hostMode: boolean = false) => {
    cleanup();
    if (!profile) return;
    
    updateIsHost(hostMode);
    setRoomCode(code);
    setStoredMultiplayerSession({ userId: profile.id, roomCode: code, isHost: hostMode, raceStarted: false });
    
    const channel = supabase.channel(`room:${code}`, {
      config: { presence: { key: profile.id }, broadcast: { ack: true } }
    });
    channelRef.current = channel;

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const presentPlayers: Player[] = [];
        
        Object.keys(state).forEach(key => {
          const presences = (state[key] || []) as unknown as PresenceUser[];
          presences.forEach(p => {
            presentPlayers.push({
              userId: p.userId,
              username: p.username,
              avatarUrl: p.avatarUrl || '',
              isHost: Boolean(p.isHost),
              status: p.status || 'joined',
              progress: p.progress || 0
            });
          });
        });
        
        setPlayers(prev => {
          if (raceStartedRef.current) {
            return mergeRacePresencePlayers(prev, presentPlayers);
          }
          return presentPlayers;
        });

        // ── Host Migration Check ──────────────────────────────────────
        const activeHost = presentPlayers.find(p => p.isHost && p.status !== 'disconnected');
        if (!activeHost && presentPlayers.length > 0) {
          // Deterministic election: pick the player with lexicographically lowest userId
          const sorted = [...presentPlayers]
            .filter(p => p.status !== 'disconnected')
            .sort((a, b) => a.userId.localeCompare(b.userId));
          const electedHost = sorted[0];

          if (electedHost && electedHost.userId === profile.id && !isHostRef.current) {
            updateIsHost(true);
            setStoredMultiplayerSession({ roomCode: code, isHost: true, raceStarted: raceStartedRef.current, gameMode: gameModeRef.current });

            channel.track({
              userId: profile.id,
              username: profile.username,
              avatarUrl: profile.avatar_url,
              isHost: true,
              status: 'joined',
              progress: 0
            });

            channel.send({
              type: 'broadcast',
              event: 'host_migrated',
              payload: { newHostId: profile.id, newHostUsername: profile.username }
            });

            toast.success(t('multiplayer.lobby.youAreHostNow', 'Gospodarz opuścił pokój. Zostałeś nowym gospodarzem!'));

            sorted.forEach(async (p) => {
              if (p.userId !== profile.id && !peersRef.current.has(p.userId)) {
                addLog(`Nowy gospodarz - inicjalizacja WebRTC dla: ${p.userId}`);
                const manager = initWebRTCForPeer(p.userId);
                const offer = await manager.createOffer();
                channel.send({
                  type: 'broadcast',
                  event: 'signaling',
                  payload: { target: p.userId, sender: profile.id, type: 'offer', offer }
                });
              }
            });
          }
        }

        if (isHostRef.current) {
          presentPlayers.forEach(async (p) => {
            if (p.userId !== profile.id && !peersRef.current.has(p.userId)) {
              addLog(`Inicjalizacja WebRTC dla: ${p.userId}`);
              const manager = initWebRTCForPeer(p.userId);
              const offer = await manager.createOffer();
              channel.send({
                type: 'broadcast',
                event: 'signaling',
                payload: { target: p.userId, sender: profile.id, type: 'offer', offer }
              }).then(res => addLog(`Status oferty: ${res === 'ok' ? 'OK' : JSON.stringify(res)}`));
            }
          });
        }
      })
      .on('presence', { event: 'leave' }, ({ leftPresences }) => {
        const leftIds = new Set((leftPresences as unknown as PresenceUser[]).map(lp => lp.userId));
        leftIds.forEach(id => {
          const peer = peersRef.current.get(id);
          if (peer) {
            peer.close();
            peersRef.current.delete(id);
          }
        });
        setPlayers(prev => prev.map(p => {
          if (leftIds.has(p.userId)) {
            return {
              ...p,
              status: 'disconnected',
              isDNF: true,
            };
          }
          return p;
        }));
      })
      .on('broadcast', { event: 'host_migrated' }, ({ payload }: { payload: { newHostId: string; newHostUsername: string } }) => {
        if (!payload || typeof payload.newHostId !== 'string' || !payload.newHostId) return;
        // Active connected host cannot be unilaterally demoted by a spoofed broadcast (NV-19)
        if (isHostRef.current && payload.newHostId !== profile.id) return;

        const amINewHost = payload.newHostId === profile.id;
        updateIsHost(amINewHost);
        setStoredMultiplayerSession({ roomCode: code, isHost: amINewHost, raceStarted: raceStartedRef.current, gameMode: gameModeRef.current });

        if (!amINewHost) {
          const safeName = typeof payload.newHostUsername === 'string' ? payload.newHostUsername.slice(0, 60) : 'Host';
          toast.info(t('multiplayer.lobby.newHostNotification', 'Host opuścił pokój. Nowym gospodarzem jest {{username}}.', { username: safeName }));
        }

        setPlayers(prev => prev.map(p => ({
          ...p,
          isHost: p.userId === payload.newHostId
        })));
      })
      .on('broadcast', { event: 'request_offer' }, async ({ payload }: { payload: { sender: string } }) => {
        if (!isHostRef.current || !payload || typeof payload.sender !== 'string' || payload.sender === profile.id) return;
        // Cap concurrent peer connections & ignore unknown senders when room roster is populated (NV-24)
        const MAX_PEERS = 32;
        const knownMember = playersRef.current.length === 0 || playersRef.current.some(p => p.userId === payload.sender);
        if (!knownMember) return;
        if (!peersRef.current.has(payload.sender) && peersRef.current.size >= MAX_PEERS) return;

        addLog(`Otrzymano prośbę o ofertę od: ${payload.sender}`);
        const existing = peersRef.current.get(payload.sender);
        if (existing) {
          existing.close();
          peersRef.current.delete(payload.sender);
        }
        const manager = initWebRTCForPeer(payload.sender);
        const offer = await manager.createOffer();
        channel.send({
          type: 'broadcast',
          event: 'signaling',
          payload: { target: payload.sender, sender: profile.id, type: 'offer', offer }
        });
        // Prześlij nowemu graczowi aktualnie wybrany tryb gry
        channel.send({
          type: 'broadcast',
          event: 'change_game_mode',
          payload: { mode: gameModeRef.current }
        });
      })
      .on('broadcast', { event: 'signaling' }, async ({ payload }: { payload: SignalingPayload }) => {
        if (!payload || payload.target !== profile.id || typeof payload.sender !== 'string' || !payload.sender) return;
        const MAX_PEERS = 32;
        if (!peersRef.current.has(payload.sender) && peersRef.current.size >= MAX_PEERS) return;
        addLog(`Sygnalizacja: ${payload.type} od ${payload.sender}`);
        const manager = initWebRTCForPeer(payload.sender);
        if (payload.type === 'offer' && payload.offer) {
          const answer = await manager.handleOffer(payload.offer);
          channel.send({
            type: 'broadcast',
            event: 'signaling',
            payload: { target: payload.sender, sender: profile.id, type: 'answer', answer }
          }).then(res => addLog(`Status odpowiedzi: ${res === 'ok' ? 'OK' : JSON.stringify(res)}`));
        } else if (payload.type === 'answer' && payload.answer) {
          await manager.handleAnswer(payload.answer);
        } else if (payload.type === 'ice-candidate' && payload.candidate) {
          await manager.handleIceCandidate(payload.candidate);
        }
      })
      .on('broadcast', { event: 'pkg_transfer_start' }, ({ payload }: { payload: PackageTransferStartPayload }) => {
        // Host should never accept package injections from guests (NV-19)
        if (isHostRef.current) return;
        const isTargeted =
          payload &&
          (payload.target === profile.id ||
            (payload.target === 'all' &&
              (!Array.isArray(payload.targetUserIds) || payload.targetUserIds.includes(profile.id))));
        if (!isTargeted) return;
        const MAX_PKG_BYTES = 50 * 1024 * 1024; // 50 MB
        const MAX_PKG_CHUNKS = 4000;
        if (
          !Number.isInteger(payload.totalSize) || payload.totalSize <= 0 || payload.totalSize > MAX_PKG_BYTES ||
          !Number.isInteger(payload.totalChunks) || payload.totalChunks <= 0 || payload.totalChunks > MAX_PKG_CHUNKS
        ) {
          addLog(`Odrzucono paczkę: nieprawidłowe metadane transferu.`);
          incomingSupabasePkgRef.current = null;
          return;
        }
        addLog(`Pobieranie paczki przez relay (${Math.round(payload.totalSize / 1024)} KB)...`);
        incomingSupabasePkgRef.current = {
          totalChunks: payload.totalChunks,
          totalSize: payload.totalSize,
          chunks: new Map(),
        };
        setPlayers(prev => prev.map(p => p.userId === profile.id ? { ...p, progress: 0, status: 'downloading' } : p));
      })
      .on('broadcast', { event: 'pkg_transfer_chunk' }, ({ payload }: { payload: PackageTransferChunkPayload }) => {
        if (isHostRef.current) return;
        const isTargeted =
          payload &&
          (payload.target === profile.id ||
            (payload.target === 'all' &&
              (!Array.isArray(payload.targetUserIds) || payload.targetUserIds.includes(profile.id))));
        if (!isTargeted) return;
        const current = incomingSupabasePkgRef.current;
        if (!current) return;
        if (
          !Number.isInteger(payload.chunkIndex) ||
          payload.chunkIndex < 0 ||
          payload.chunkIndex >= current.totalChunks ||
          typeof payload.data !== 'string'
        ) {
          return;
        }

        let bytes: Uint8Array;
        try {
          const binaryStr = atob(payload.data);
          const len = binaryStr.length;
          bytes = new Uint8Array(len);
          for (let i = 0; i < len; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
        } catch {
          return;
        }

        // Enforce declared totalSize bound to prevent OOM / TypedArray RangeError (NV-23)
        let accumulated = bytes.byteLength;
        for (const [idx, existing] of current.chunks.entries()) {
          if (idx !== payload.chunkIndex) accumulated += existing.byteLength;
        }
        if (accumulated > current.totalSize) {
          addLog('Odrzucono paczkę: przekroczono deklarowany rozmiar.');
          incomingSupabasePkgRef.current = null;
          return;
        }
        current.chunks.set(payload.chunkIndex, bytes);

        const percent = Math.min(100, Math.round((current.chunks.size / current.totalChunks) * 100));
        setPlayers(prev => prev.map(p => p.userId === profile.id ? { ...p, progress: percent, status: 'downloading' } : p));
        
        if (current.chunks.size === current.totalChunks || current.chunks.size % 5 === 0) {
          channelRef.current?.send({
            type: 'broadcast',
            event: 'progress_update',
            payload: { userId: profile.id, progress: percent, status: 'downloading' }
          });
        }

        if (current.chunks.size === current.totalChunks) {
          const completeArray = new Uint8Array(current.totalSize);
          let offset = 0;
          for (let i = 0; i < current.totalChunks; i++) {
            const chunkBytes = current.chunks.get(i);
            if (!chunkBytes || offset + chunkBytes.byteLength > completeArray.byteLength) {
              incomingSupabasePkgRef.current = null;
              return;
            }
            completeArray.set(chunkBytes, offset);
            offset += chunkBytes.byteLength;
          }
          const blob = new Blob([completeArray.subarray(0, offset)]);
          incomingSupabasePkgRef.current = null;
          setReceivedFile(blob);
        }
      })
      .on('broadcast', { event: 'progress_update' }, ({ payload }: { payload: ProgressUpdatePayload }) => {
        if (!payload || typeof payload.userId !== 'string') return;
        const safeProgress = typeof payload.progress === 'number' && Number.isFinite(payload.progress)
          ? Math.max(0, Math.min(100, payload.progress))
          : 0;
        const validStatuses = new Set(['joined', 'downloading', 'ready', 'disconnected']);
        const safeStatus = payload.status && validStatuses.has(payload.status) ? payload.status : undefined;
        setPlayers(prev => prev.map(p => 
          p.userId === payload.userId 
            ? { ...p, progress: safeProgress, status: safeStatus || p.status } 
            : p
        ));
      })
      .on('broadcast', { event: 'change_game_mode' }, ({ payload }: { payload: { mode: MultiplayerGameMode } }) => {
        const validModes = new Set<MultiplayerGameMode>(['race', 'tug_of_war', 'poker']);
        if (payload?.mode && validModes.has(payload.mode)) {
          setGameModeState(payload.mode);
          gameModeRef.current = payload.mode;
        }
      })
      .on('broadcast', { event: 'tug_pull' }, ({ payload }: { payload: TugPullPayload & { isCorrect?: boolean } }) => {
        if (isHostRef.current) {
          if (!payload || typeof payload !== 'object') return;
          const current = tugStateRef.current;
          if (current.winner) return;

          let resolvedDelta: number;
          if (typeof payload.userId === 'string' && typeof payload.isCorrect === 'boolean') {
            // Host authoritatively derives team & pull force from canonical roster + answer result
            const { teamByUserId } = assignTugOfWarTeams(playersRef.current);
            const authorTeam: 'A' | 'B' | undefined = teamByUserId[payload.userId];
            if (!authorTeam && playersRef.current.length > 0) return;
            const team: 'A' | 'B' = authorTeam ?? 'A';
            const safeStreak = typeof payload.streak === 'number' && Number.isFinite(payload.streak) ? Math.max(0, payload.streak) : 0;
            const baseDelta = payload.isCorrect ? (safeStreak >= 3 ? 15 : 10) : -12;
            resolvedDelta = team === 'A' ? -baseDelta : baseDelta;
          } else {
            if (typeof payload.delta !== 'number' || !Number.isFinite(payload.delta)) return;
            // Clamp pull delta to valid per-question range to prevent instant-knockout spoofing (NV-22)
            resolvedDelta = Math.max(-25, Math.min(25, payload.delta));
          }

          const newPos = Math.max(-100, Math.min(100, current.ropePosition + resolvedDelta));
          let winner: 'A' | 'B' | null = null;
          let winReason: 'knockout' | null = null;
          if (newPos <= -100) {
            winner = 'A';
            winReason = 'knockout';
          } else if (newPos >= 100) {
            winner = 'B';
            winReason = 'knockout';
          }
          const updated: TugSyncPayload = {
            ...current,
            ropePosition: newPos,
            winner,
            winReason,
          };
          tugStateRef.current = updated;
          setTugState(updated);
          channelRef.current?.send({
            type: 'broadcast',
            event: 'tug_sync',
            payload: updated,
          });
        }
      })
      .on('broadcast', { event: 'tug_sync' }, ({ payload }: { payload: TugSyncPayload }) => {
        if (!payload || typeof payload !== 'object' || typeof payload.ropePosition !== 'number' || !Number.isFinite(payload.ropePosition)) return;
        tugStateRef.current = payload;
        setTugState(payload);
      })
      .on('broadcast', { event: 'poker_sync' }, ({ payload }: { payload: PokerState }) => {
        if (!payload || typeof payload !== 'object' || typeof payload.phase !== 'string' || !payload.chips || typeof payload.chips !== 'object') return;
        setPokerState(payload);
        pokerStateRef.current = payload;
      })
      .on('broadcast', { event: 'poker_wager' }, ({ payload }: { payload: { userId: string; amount: number } }) => {
        if (!payload || typeof payload.userId !== 'string' || typeof payload.amount !== 'number' || !Number.isFinite(payload.amount)) return;
        const current = pokerStateRef.current;
        if (current.phase !== 'wager') return;
        if (current.wagers[payload.userId] !== undefined) return;
        const balance = current.chips[payload.userId] ?? 1000;
        const safeAmount = Math.max(10, Math.min(balance, Math.round(payload.amount)));
        const nextWagers = { ...current.wagers, [payload.userId]: safeAmount };
        const wagerUpdated: PokerState = {
          ...current,
          wagers: nextWagers,
        };
        pokerStateRef.current = wagerUpdated;
        setPokerState(wagerUpdated);

        if (isHostRef.current) {
          const activeUserIds = getActivePokerUserIds(playersRef.current, profile?.id);
          const allWagered = activeUserIds.length > 0 && activeUserIds.every(uid => nextWagers[uid] !== undefined);
          if (allWagered) {
            const nextState: PokerState = {
              ...wagerUpdated,
              phase: 'answering',
              timeLeftSeconds: 15,
              wagers: nextWagers,
            };
            pokerStateRef.current = nextState;
            setPokerState(nextState);
            channelRef.current?.send({
              type: 'broadcast',
              event: 'poker_sync',
              payload: nextState,
            });
          }
        }
      })
      .on('broadcast', { event: 'poker_answer' }, ({ payload }: { payload: { userId: string; selectedIndices: number[]; isCorrect: boolean } }) => {
        if (
          !payload ||
          typeof payload.userId !== 'string' ||
          !Array.isArray(payload.selectedIndices) ||
          typeof payload.isCorrect !== 'boolean'
        ) return;
        const current = pokerStateRef.current;
        if (current.phase !== 'answering') return;
        if (current.answers[payload.userId] !== undefined) return;
        const nextAnswers = { ...current.answers, [payload.userId]: payload.selectedIndices };
        const answerUpdated: PokerState = {
          ...current,
          answers: nextAnswers,
        };
        pokerStateRef.current = answerUpdated;
        setPokerState(answerUpdated);

        if (isHostRef.current) {
          pokerAnswersCorrectRef.current[payload.userId] = payload.isCorrect;
          const activeUserIds = getActivePokerUserIds(playersRef.current, profile?.id);
          const allAnswered = activeUserIds.length > 0 && activeUserIds.every(uid => nextAnswers[uid] !== undefined);
          if (allAnswered) {
            const roundResults: Record<string, { isCorrect: boolean; chipDelta: number }> = {};
            const newChips = { ...answerUpdated.chips };
            activeUserIds.forEach(uid => {
              const rawWager = answerUpdated.wagers[uid] ?? 50;
              const currentBal = newChips[uid] ?? 1000;
              const wager = Math.max(10, Math.min(currentBal, Number.isFinite(rawWager) ? rawWager : 50));
              const isCorrect = pokerAnswersCorrectRef.current[uid] ?? false;
              const chipDelta = isCorrect ? wager : -wager;
              const nextBal = Math.max(0, currentBal + chipDelta);
              newChips[uid] = nextBal === 0 ? 100 : nextBal;
              roundResults[uid] = { isCorrect, chipDelta };
            });
            const nextState: PokerState = {
              ...answerUpdated,
              phase: 'showdown',
              timeLeftSeconds: 6,
              chips: newChips,
              answers: nextAnswers,
              roundResults,
            };
            pokerStateRef.current = nextState;
            setPokerState(nextState);
            channelRef.current?.send({
              type: 'broadcast',
              event: 'poker_sync',
              payload: nextState,
            });
          }
        }
      })
      .on('broadcast', { event: 'start_race' }, () => {
        setRaceStarted(true);
        raceStartedRef.current = true;
        setStoredMultiplayerSession({ roomCode: code, isHost: isHostRef.current, raceStarted: true, gameMode: gameModeRef.current });
      })
      .on('broadcast', { event: 'reset_race' }, () => {
        setRaceStarted(false);
        raceStartedRef.current = false;
        setStoredMultiplayerSession({ roomCode: code, isHost: isHostRef.current, raceStarted: false, gameMode: gameModeRef.current });
        setReceivedFile(null);
        if (tugTimerRef.current) {
          clearInterval(tugTimerRef.current);
          tugTimerRef.current = null;
        }
        const resetTug: TugSyncPayload = {
          ropePosition: 0,
          timeLeftSeconds: 90,
          winner: null,
          winReason: null,
        };
        tugStateRef.current = resetTug;
        setTugState(resetTug);
        if (pokerTimerRef.current) {
          clearInterval(pokerTimerRef.current);
          pokerTimerRef.current = null;
        }
        pokerAnswersCorrectRef.current = {};
        const resetPoker: PokerState = {
          currentRound: 1,
          totalRounds: 5,
          phase: 'wager',
          questionIndex: 0,
          timeLeftSeconds: 10,
          chips: {},
          wagers: {},
          answers: {},
          roundResults: null,
        };
        pokerStateRef.current = resetPoker;
        setPokerState(resetPoker);
        setPlayers(prev => prev.map(p => ({
          ...p,
          progress: 0,
          status: 'ready',
          accuracy: undefined,
          timeSeconds: undefined,
          finishedAt: undefined,
          isDNF: false,
        })));
        setRematchEventCount(c => c + 1);
        setReturnToLobbyCount(c => c + 1);
      })
      .on('broadcast', { event: 'return_to_lobby' }, () => {
        setRaceStarted(false);
        raceStartedRef.current = false;
        setStoredMultiplayerSession({ roomCode: code, isHost: isHostRef.current, raceStarted: false, gameMode: gameModeRef.current });
        setReceivedFile(null);
        if (tugTimerRef.current) {
          clearInterval(tugTimerRef.current);
          tugTimerRef.current = null;
        }
        const resetTug: TugSyncPayload = {
          ropePosition: 0,
          timeLeftSeconds: 90,
          winner: null,
          winReason: null,
        };
        tugStateRef.current = resetTug;
        setTugState(resetTug);
        if (pokerTimerRef.current) {
          clearInterval(pokerTimerRef.current);
          pokerTimerRef.current = null;
        }
        pokerAnswersCorrectRef.current = {};
        const resetPoker: PokerState = {
          currentRound: 1,
          totalRounds: 5,
          phase: 'wager',
          questionIndex: 0,
          timeLeftSeconds: 10,
          chips: {},
          wagers: {},
          answers: {},
          roundResults: null,
        };
        pokerStateRef.current = resetPoker;
        setPokerState(resetPoker);
        setPlayers(prev => prev.map(p => ({
          ...p,
          progress: 0,
          status: 'ready',
          accuracy: undefined,
          timeSeconds: undefined,
          finishedAt: undefined,
          isDNF: false,
        })));
        setReturnToLobbyCount(c => c + 1);
        setRematchEventCount(c => c + 1);
      })
      .on('broadcast', { event: 'test_progress' }, ({ payload }: { payload: TestProgressPayload }) => {
        if (!payload || typeof payload.userId !== 'string') return;
        const safeProgress = typeof payload.progress === 'number' && Number.isFinite(payload.progress)
          ? Math.max(0, Math.min(100, payload.progress))
          : 0;
        const safeAccuracy = typeof payload.accuracy === 'number' && Number.isFinite(payload.accuracy)
          ? Math.max(0, Math.min(100, payload.accuracy))
          : undefined;
        const safeTime = typeof payload.timeSeconds === 'number' && Number.isFinite(payload.timeSeconds)
          ? Math.max(0, Math.min(86400, payload.timeSeconds))
          : undefined;

        setPlayers(prev => prev.map(p => 
          p.userId === payload.userId 
            ? { 
                ...p, 
                progress: raceStartedRef.current ? Math.max(p.progress, safeProgress) : safeProgress,
                accuracy: safeAccuracy !== undefined ? safeAccuracy : p.accuracy,
                timeSeconds: safeTime !== undefined ? safeTime : p.timeSeconds,
                // Always stamp finish time locally instead of trusting spoofable caller finishedAt (NV-22)
                finishedAt: safeProgress >= 100 && !p.finishedAt ? Date.now() : p.finishedAt,
              } 
            : p
        ));
      });

    await channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({
          userId: profile.id,
          username: profile.username,
          avatarUrl: profile.avatar_url,
          isHost: hostMode,
          status: 'joined',
          progress: 0
        });

        // Jeśli jestem gościem, poproś gospodarza o ofertę WebRTC
        if (!hostMode) {
          channel.send({
            type: 'broadcast',
            event: 'request_offer',
            payload: { sender: profile.id }
          });
        }
      }
    });
  }, [profile, cleanup, initWebRTCForPeer, addLog]);

  // Auto-reconnect to room after unexpected page refresh — strictly scoped to same userId (NV-25)
  useEffect(() => {
    if (!profile || hasReconnectedRef.current || roomCode) return;

    const stored = getStoredMultiplayerSession();
    if (stored?.roomCode) {
      if (!stored.userId || stored.userId !== profile.id) {
        clearStoredMultiplayerSession();
        return;
      }
      hasReconnectedRef.current = true;
      if (stored.gameMode) {
        setGameModeState(stored.gameMode);
        gameModeRef.current = stored.gameMode;
      }
      if (stored.raceStarted) {
        setRaceStarted(true);
        raceStartedRef.current = true;
      }
      joinRoom(stored.roomCode, stored.isHost);
    }
  }, [profile, roomCode, joinRoom]);

  // Teardown active room, channels, and stored session immediately on logout (NV-25)
  useEffect(() => {
    const handleLogout = () => {
      cleanup();
      clearStoredMultiplayerSession();
      hasReconnectedRef.current = false;
      setRoomCode(null);
      setPlayers([]);
      updateIsHost(false);
      setReceivedFile(null);
      setRaceStarted(false);
      raceStartedRef.current = false;
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('testownik-auth-logout', handleLogout);
      return () => window.removeEventListener('testownik-auth-logout', handleLogout);
    }
  }, [cleanup, updateIsHost]);

  // Prevent accidental page refresh / tab close during active room or race
  useEffect(() => {
    if (!roomCode) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [roomCode]);

  // Teardown WebRTC peer connections and Supabase realtime channels on unmount
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  const setGameMode = useCallback((mode: MultiplayerGameMode) => {
    setGameModeState(mode);
    gameModeRef.current = mode;
    if (roomCode) {
      setStoredMultiplayerSession({ roomCode, isHost, raceStarted: raceStartedRef.current, gameMode: mode });
    }
    if (channelRef.current && isHost) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'change_game_mode',
        payload: { mode }
      });
    }
  }, [isHost, roomCode]);

  const resetRace = useCallback(() => {
    if (tugTimerRef.current) {
      clearInterval(tugTimerRef.current);
      tugTimerRef.current = null;
    }
    const initialTug: TugSyncPayload = {
      ropePosition: 0,
      timeLeftSeconds: 90,
      winner: null,
      winReason: null,
    };
    tugStateRef.current = initialTug;
    setTugState(initialTug);
    if (pokerTimerRef.current) {
      clearInterval(pokerTimerRef.current);
      pokerTimerRef.current = null;
    }
    pokerAnswersCorrectRef.current = {};
    const initialPoker: PokerState = {
      currentRound: 1,
      totalRounds: 5,
      phase: 'wager',
      questionIndex: 0,
      timeLeftSeconds: 10,
      chips: {},
      wagers: {},
      answers: {},
      roundResults: null,
    };
    setPokerState(initialPoker);
    pokerStateRef.current = initialPoker;
    setRaceStarted(false);
    raceStartedRef.current = false;
    setReceivedFile(null);
    if (roomCode) {
      setStoredMultiplayerSession({ roomCode, isHost, raceStarted: false, gameMode: gameModeRef.current });
    }
    setPlayers(prev => prev.map(p => ({
      ...p,
      progress: 0,
      status: 'joined',
      accuracy: undefined,
      timeSeconds: undefined,
      finishedAt: undefined,
      isDNF: false,
    })));
  }, [roomCode, isHost]);

  const returnToLobby = useCallback(() => {
    if (tugTimerRef.current) {
      clearInterval(tugTimerRef.current);
      tugTimerRef.current = null;
    }
    const initialTug: TugSyncPayload = {
      ropePosition: 0,
      timeLeftSeconds: 90,
      winner: null,
      winReason: null,
    };
    tugStateRef.current = initialTug;
    setTugState(initialTug);
    if (pokerTimerRef.current) {
      clearInterval(pokerTimerRef.current);
      pokerTimerRef.current = null;
    }
    pokerAnswersCorrectRef.current = {};
    const initialPoker: PokerState = {
      currentRound: 1,
      totalRounds: 5,
      phase: 'wager',
      questionIndex: 0,
      timeLeftSeconds: 10,
      chips: {},
      wagers: {},
      answers: {},
      roundResults: null,
    };
    setPokerState(initialPoker);
    pokerStateRef.current = initialPoker;

    if (isHost) {
      channelRef.current?.send({
        type: 'broadcast',
        event: 'return_to_lobby',
      });
    }

    setRaceStarted(false);
    raceStartedRef.current = false;
    if (roomCode) {
      setStoredMultiplayerSession({ roomCode, isHost, raceStarted: false, gameMode: gameModeRef.current });
    }
    setPlayers(prev => prev.map(p => ({
      ...p,
      progress: 0,
      status: 'ready',
      accuracy: undefined,
      timeSeconds: undefined,
      finishedAt: undefined,
      isDNF: false,
    })));
    setReturnToLobbyCount(c => c + 1);
    setRematchEventCount(c => c + 1);
  }, [roomCode, isHost]);

  const triggerRematch = returnToLobby;

  const startRace = useCallback((pokerRounds?: number) => {
    if (!isHost) return;
    if (gameModeRef.current === 'tug_of_war') {
      const initialTug: TugSyncPayload = {
        ropePosition: 0,
        timeLeftSeconds: 90,
        winner: null,
        winReason: null,
      };
      tugStateRef.current = initialTug;
      setTugState(initialTug);
      channelRef.current?.send({
        type: 'broadcast',
        event: 'tug_sync',
        payload: initialTug
      });
    } else if (gameModeRef.current === 'poker') {
      const initialChips: Record<string, number> = {};
      playersRef.current.forEach(p => {
        initialChips[p.userId] = 1000;
      });
      if (profile?.id && !initialChips[profile.id]) {
        initialChips[profile.id] = 1000;
      }
      let startQuestionIndex = Math.floor(Math.random() * 10000);
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        startQuestionIndex = buf[0] % 10000;
      }
      const initialPoker: PokerState = {
        currentRound: 1,
        totalRounds: pokerRounds ?? 5,
        phase: 'wager',
        questionIndex: startQuestionIndex,
        timeLeftSeconds: 10,
        chips: initialChips,
        wagers: {},
        answers: {},
        roundResults: null,
      };
      setPokerState(initialPoker);
      pokerStateRef.current = initialPoker;
      pokerAnswersCorrectRef.current = {};
      channelRef.current?.send({
        type: 'broadcast',
        event: 'poker_sync',
        payload: initialPoker,
      });
    }
    channelRef.current?.send({
      type: 'broadcast',
      event: 'start_race'
    });
    setRaceStarted(true);
    raceStartedRef.current = true;
    if (roomCode) {
      setStoredMultiplayerSession({ roomCode, isHost: true, raceStarted: true, gameMode: gameModeRef.current });
    }
  }, [isHost, roomCode, profile]);

  // Host timer for Tug of War match
  useEffect(() => {
    if (!isHost || !raceStarted || gameMode !== 'tug_of_war') {
      if (tugTimerRef.current) {
        clearInterval(tugTimerRef.current);
        tugTimerRef.current = null;
      }
      return;
    }

    tugTimerRef.current = setInterval(() => {
      const prev = tugStateRef.current;
      if (prev.winner || prev.timeLeftSeconds <= 0) {
        if (tugTimerRef.current) {
          clearInterval(tugTimerRef.current);
          tugTimerRef.current = null;
        }
        return;
      }

      const newTime = prev.timeLeftSeconds - 1;
      let winner: 'A' | 'B' | 'tie' | null = prev.winner;
      let winReason: 'knockout' | 'timeout' | null = prev.winReason;

      if (newTime <= 0) {
        winReason = 'timeout';
        if (prev.ropePosition < 0) {
          winner = 'A';
        } else if (prev.ropePosition > 0) {
          winner = 'B';
        } else {
          winner = 'tie';
        }
      }

      const updated: TugSyncPayload = {
        ...prev,
        timeLeftSeconds: Math.max(0, newTime),
        winner,
        winReason,
      };

      tugStateRef.current = updated;
      setTugState(updated);

      channelRef.current?.send({
        type: 'broadcast',
        event: 'tug_sync',
        payload: updated,
      });
    }, 1000);

    return () => {
      if (tugTimerRef.current) {
        clearInterval(tugTimerRef.current);
        tugTimerRef.current = null;
      }
    };
  }, [isHost, raceStarted, gameMode]);

  // Host timer for Poker match
  useEffect(() => {
    if (!isHost || !raceStarted || gameMode !== 'poker') {
      if (pokerTimerRef.current) {
        clearInterval(pokerTimerRef.current);
        pokerTimerRef.current = null;
      }
      return;
    }

    pokerTimerRef.current = setInterval(() => {
      const prev = pokerStateRef.current;
      if (prev.phase === 'ended') {
        if (pokerTimerRef.current) {
          clearInterval(pokerTimerRef.current);
          pokerTimerRef.current = null;
        }
        return;
      }

      const newTime = prev.timeLeftSeconds - 1;
      let updated: PokerState;

      if (newTime > 0) {
        updated = { ...prev, timeLeftSeconds: newTime };
      } else {
        // Time expired for current phase!
        const activeUserIds = getActivePokerUserIds(playersRef.current, profile?.id);

        if (prev.phase === 'wager') {
          const wagers = { ...prev.wagers };
          activeUserIds.forEach(uid => {
            if (wagers[uid] === undefined) {
              const bal = prev.chips[uid] ?? 1000;
              wagers[uid] = Math.min(50, Math.max(10, bal));
            }
          });
          updated = {
            ...prev,
            phase: 'answering',
            timeLeftSeconds: 15,
            wagers,
          };
        } else if (prev.phase === 'answering') {
          const roundResults: Record<string, { isCorrect: boolean; chipDelta: number }> = {};
          const newChips = { ...prev.chips };
          activeUserIds.forEach(uid => {
            const rawWager = prev.wagers[uid] ?? 50;
            const currentBal = newChips[uid] ?? 1000;
            const wager = Math.max(10, Math.min(currentBal, Number.isFinite(rawWager) ? rawWager : 50));
            const isCorrect = pokerAnswersCorrectRef.current[uid] ?? false;
            const chipDelta = isCorrect ? wager : -wager;
            const nextBal = Math.max(0, currentBal + chipDelta);
            newChips[uid] = nextBal === 0 ? 100 : nextBal;
            roundResults[uid] = { isCorrect, chipDelta };
          });
          updated = {
            ...prev,
            phase: 'showdown',
            timeLeftSeconds: 6,
            chips: newChips,
            roundResults,
          };
        } else if (prev.phase === 'showdown') {
          if (prev.currentRound >= prev.totalRounds) {
            updated = {
              ...prev,
              phase: 'ended',
              timeLeftSeconds: 0,
            };
          } else {
            pokerAnswersCorrectRef.current = {};
            updated = {
              ...prev,
              currentRound: prev.currentRound + 1,
              questionIndex: prev.questionIndex + 1,
              phase: 'wager',
              timeLeftSeconds: 10,
              wagers: {},
              answers: {},
              roundResults: null,
            };
          }
        } else {
          updated = prev;
        }
      }

      pokerStateRef.current = updated;
      setPokerState(updated);
      channelRef.current?.send({
        type: 'broadcast',
        event: 'poker_sync',
        payload: updated,
      });
    }, 1000);

    return () => {
      if (pokerTimerRef.current) {
        clearInterval(pokerTimerRef.current);
        pokerTimerRef.current = null;
      }
    };
  }, [isHost, raceStarted, gameMode, profile]);

  const submitPokerWager = useCallback((amount: number) => {
    if (!profile || !channelRef.current || !raceStartedRef.current) return;
    const current = pokerStateRef.current;
    if (current.phase !== 'wager') return;
    if (current.wagers[profile.id] !== undefined) return;
    const balance = current.chips[profile.id] ?? 1000;
    const safeAmount = Math.max(10, Math.min(balance, Math.round(amount)));

    channelRef.current.send({
      type: 'broadcast',
      event: 'poker_wager',
      payload: { userId: profile.id, amount: safeAmount }
    });

    const nextWagers = { ...current.wagers, [profile.id]: safeAmount };
    const optimistic: PokerState = { ...current, wagers: nextWagers };
    pokerStateRef.current = optimistic;
    setPokerState(optimistic);

    if (isHost) {
      const activeUserIds = getActivePokerUserIds(playersRef.current, profile.id);
      const allWagered = activeUserIds.length > 0 && activeUserIds.every(uid => nextWagers[uid] !== undefined);
      if (allWagered) {
        const nextState: PokerState = {
          ...optimistic,
          phase: 'answering',
          timeLeftSeconds: 15,
          wagers: nextWagers,
        };
        pokerStateRef.current = nextState;
        setPokerState(nextState);
        channelRef.current.send({
          type: 'broadcast',
          event: 'poker_sync',
          payload: nextState,
        });
      }
    }
  }, [profile, isHost]);

  const submitPokerAnswer = useCallback((selectedIndices: number[], isCorrect: boolean) => {
    if (!profile || !channelRef.current || !raceStartedRef.current) return;
    const current = pokerStateRef.current;
    if (current.phase !== 'answering') return;
    if (current.answers[profile.id] !== undefined) return;

    channelRef.current.send({
      type: 'broadcast',
      event: 'poker_answer',
      payload: { userId: profile.id, selectedIndices, isCorrect }
    });

    const nextAnswers = { ...current.answers, [profile.id]: selectedIndices };
    const optimistic: PokerState = { ...current, answers: nextAnswers };
    pokerStateRef.current = optimistic;
    setPokerState(optimistic);

    if (isHost) {
      pokerAnswersCorrectRef.current[profile.id] = isCorrect;
      const activeUserIds = getActivePokerUserIds(playersRef.current, profile.id);
      const allAnswered = activeUserIds.length > 0 && activeUserIds.every(uid => nextAnswers[uid] !== undefined);
      if (allAnswered) {
        const roundResults: Record<string, { isCorrect: boolean; chipDelta: number }> = {};
        const newChips = { ...optimistic.chips };
        activeUserIds.forEach(uid => {
          const rawWager = optimistic.wagers[uid] ?? 50;
          const currentBal = newChips[uid] ?? 1000;
          const wager = Math.max(10, Math.min(currentBal, Number.isFinite(rawWager) ? rawWager : 50));
          const correct = pokerAnswersCorrectRef.current[uid] ?? false;
          const chipDelta = correct ? wager : -wager;
          const nextBal = Math.max(0, currentBal + chipDelta);
          newChips[uid] = nextBal === 0 ? 100 : nextBal;
          roundResults[uid] = { isCorrect: correct, chipDelta };
        });
        const nextState: PokerState = {
          ...optimistic,
          phase: 'showdown',
          timeLeftSeconds: 6,
          chips: newChips,
          answers: nextAnswers,
          roundResults,
        };
        pokerStateRef.current = nextState;
        setPokerState(nextState);
        channelRef.current.send({
          type: 'broadcast',
          event: 'poker_sync',
          payload: nextState,
        });
      }
    }
  }, [profile, isHost]);

  const pullRope = useCallback((isCorrect: boolean, streak: number) => {
    if (!profile || !channelRef.current || !raceStartedRef.current) return;
    if (tugStateRef.current.winner) return;

    const { teamByUserId } = assignTugOfWarTeams(players);
    const team: 'A' | 'B' = teamByUserId[profile.id] ?? 'A';
    const baseDelta = isCorrect ? (streak >= 3 ? 15 : 10) : -12;
    // Team A: poprawna odpowiedź ciągnie ku -100
    // Team B: poprawna odpowiedź ciągnie ku +100
    const directionalDelta = team === 'A' ? -baseDelta : baseDelta;

    channelRef.current.send({
      type: 'broadcast',
      event: 'tug_pull',
      payload: {
        userId: profile.id,
        team,
        delta: directionalDelta,
        streak,
        isCorrect
      }
    });

    if (isHost) {
      const current = tugStateRef.current;
      const newPos = Math.max(-100, Math.min(100, current.ropePosition + directionalDelta));
      let winner: 'A' | 'B' | null = null;
      let winReason: 'knockout' | null = null;
      if (newPos <= -100) {
        winner = 'A';
        winReason = 'knockout';
      } else if (newPos >= 100) {
        winner = 'B';
        winReason = 'knockout';
      }
      const updated: TugSyncPayload = {
        ...current,
        ropePosition: newPos,
        winner,
        winReason,
      };
      tugStateRef.current = updated;
      setTugState(updated);
      channelRef.current.send({
        type: 'broadcast',
        event: 'tug_sync',
        payload: updated
      });
    }
  }, [profile, players, isHost]);

  const broadcastTestProgress = useCallback((
    percent: number,
    extra?: { accuracy?: number; timeSeconds?: number; finishedAt?: number }
  ) => {
    if (!roomCode || !profile) return;
    const now = Date.now();
    const isFinish = percent >= 100 || (extra && extra.finishedAt !== undefined);

    if (!isFinish) {
      if (lastBroadcastPercentRef.current === percent) return;
      if (
        now - lastBroadcastTimeRef.current < 200 &&
        Math.abs(percent - (lastBroadcastPercentRef.current ?? 0)) < 3
      ) {
        return;
      }
    }

    lastBroadcastTimeRef.current = now;
    lastBroadcastPercentRef.current = percent;

    const resolvedFinishedAt = extra?.finishedAt !== undefined
      ? extra.finishedAt
      : (percent >= 100 ? now : undefined);

    const fullExtra = {
      ...extra,
      ...(resolvedFinishedAt !== undefined ? { finishedAt: resolvedFinishedAt } : {}),
    };

    channelRef.current?.send({
      type: 'broadcast',
      event: 'test_progress',
      payload: { 
        userId: profile.id, 
        progress: percent,
        ...fullExtra,
      }
    });

    setPlayers(prev => prev.map(p => 
      p.userId === profile.id 
        ? { 
            ...p, 
            progress: percent, 
            ...fullExtra,
            finishedAt: fullExtra.finishedAt !== undefined
              ? (p.finishedAt ? Math.min(p.finishedAt, fullExtra.finishedAt) : fullExtra.finishedAt)
              : p.finishedAt,
          } 
        : p
    ));
  }, [roomCode, profile]);

  const sendFileToAll = useCallback(async (file: File | Blob) => {
    if (!isHost) return;
    const targetGuests = players.filter(p => !p.isHost && p.status !== 'disconnected');
    if (targetGuests.length === 0) {
      toast.error('Brak innych graczy w pokoju');
      return;
    }

    setIsSendingPackage(true);
    toast.info('Wysyłanie paczki z pytaniami...');

    try {
      const relayGuests: Player[] = [];

      for (const guest of targetGuests) {
        const peer = peersRef.current.get(guest.userId);
        let sentViaWebRTC = false;

        if (peer && peer.isConnected()) {
          try {
            addLog(`Wysyłanie WebRTC do: ${guest.username}`);
            setPlayers(prev => prev.map(p => p.userId === guest.userId ? { ...p, status: 'downloading', progress: 0 } : p));
            await peer.sendFile(file, {}, (percent) => {
              setPlayers(prev => prev.map(p => p.userId === guest.userId ? { ...p, progress: percent } : p));
            });
            sentViaWebRTC = true;
          } catch (err) {
            addLog(`Błąd WebRTC dla ${guest.username}, przełączanie na relay Supabase: ${(err as Error).message}`);
          }
        }

        if (!sentViaWebRTC) {
          relayGuests.push(guest);
        }
      }

      // Send ONE shared broadcast over Supabase Realtime for all relay guests instead of N sequential copies
      if (relayGuests.length > 0) {
        const relayIds = relayGuests.map(g => g.userId);
        const relayIdSet = new Set(relayIds);
        setPlayers(prev => prev.map(p => relayIdSet.has(p.userId) ? { ...p, status: 'downloading', progress: 0 } : p));

        if (relayGuests.length === 1) {
          addLog(`Wysyłanie przez relay do: ${relayGuests[0].username}`);
          await sendPackageViaSupabase(file, relayGuests[0].userId, relayIds);
        } else {
          addLog(`Wysyłanie jednego wspólnego pakietu relay do ${relayGuests.length} graczy`);
          await sendPackageViaSupabase(file, 'all', relayIds);
        }
      }

      toast.success('Paczka została wysłana do wszystkich graczy!');
    } catch (globalErr) {
      toast.error('Błąd podczas wysyłania paczki: ' + ((globalErr as Error).message || globalErr));
    } finally {
      setIsSendingPackage(false);
    }
  }, [isHost, players, addLog]);

  return {
    roomCode,
    isHost,
    isSendingPackage,
    players,
    profile,
    currentUserId: profile?.id,
    joinRoom,
    cleanup,
    sendFileToAll,
    markPlayerReady,
    startRace,
    resetRace,
    returnToLobby,
    returnToLobbyCount,
    triggerRematch,
    rematchEventCount,
    raceStarted,
    broadcastTestProgress,
    receivedFile,
    debugLogs,
    gameMode,
    setGameMode,
    tugState,
    pullRope,
    pokerState,
    submitPokerWager,
    submitPokerAnswer,
  };
};
