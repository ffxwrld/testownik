import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Timer, Trophy, Lightning, Sword } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { Player, TugSyncPayload, assignTugOfWarTeams } from '../../hooks/useMultiplayer';
import { cn } from '../../utils/cn';

const TeamAvatar: React.FC<{
  player: Player;
  isCurrentUser: boolean;
  accent: 'blue' | 'amber';
}> = ({ player, isCurrentUser, accent }) => {
  const [imgError, setImgError] = useState(false);
  const initial = (player.username || '?').trim().charAt(0).toUpperCase() || '?';
  const ringClass = isCurrentUser
    ? accent === 'blue'
      ? 'ring-blue-500 scale-105 z-10'
      : 'ring-amber-500 scale-105 z-10'
    : 'ring-zinc-200 dark:ring-zinc-700';

  if (player.avatarUrl && !imgError) {
    return (
      <img
        src={player.avatarUrl}
        alt={player.username}
        title={player.username}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={cn('inline-block h-6 w-6 rounded-full ring-2 object-cover', ringClass)}
      />
    );
  }

  return (
    <span
      title={player.username}
      className={cn(
        'inline-flex h-6 w-6 items-center justify-center rounded-full ring-2 text-[10px] font-bold select-none',
        accent === 'blue'
          ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
          : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
        ringClass
      )}
    >
      {initial}
    </span>
  );
};

interface TugOfWarTrackProps {
  players: Player[];
  currentUserId?: string;
  tugState: TugSyncPayload;
  className?: string;
}

export const TugOfWarTrack: React.FC<TugOfWarTrackProps> = ({
  players,
  currentUserId,
  tugState,
  className = '',
}) => {
  const { t } = useTranslation();

  // Deterministyczny podział na Drużynę A i B (sortowanie kanoniczne po userId)
  const { teamA, teamB, myTeam } = useMemo(() => {
    const { teamA: a, teamB: b, teamByUserId } = assignTugOfWarTeams(players);
    const my: 'A' | 'B' = currentUserId ? (teamByUserId[currentUserId] ?? 'A') : 'A';
    return { teamA: a, teamB: b, myTeam: my };
  }, [players, currentUserId]);

  const { ropePosition, timeLeftSeconds, winner, winReason } = tugState;

  // Normalizacja do procentów dla wskaźnika liny:
  // ropePosition: -100 (lewo/A) do +100 (prawo/B)
  // % lewo: 0% (skrajne A) do 100% (skrajne B), środek to 50%
  const markerPercent = Math.max(0, Math.min(100, (ropePosition + 100) / 2));

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const isLowTime = timeLeftSeconds <= 15 && !winner;

  return (
    <div className={cn("w-full pt-1 select-none", className)}>
      {/* Top Bar: Team A vs Timer vs Team B */}
      <div className="flex items-center justify-between mb-2 px-1 text-xs">
        {/* Team A Info */}
        <div className="flex items-center gap-2 max-w-[38%] truncate">
          <div className="flex -space-x-1.5 overflow-hidden shrink-0">
            {teamA.map((p) => (
              <TeamAvatar
                key={p.userId}
                player={p}
                isCurrentUser={p.userId === currentUserId}
                accent="blue"
              />
            ))}
          </div>
          <div className="flex flex-col truncate">
            <span className="font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
              <span>{t('multiplayer.tug.teamA', 'Drużyna Niebieska')}</span>
              {myTeam === 'A' && (
                <span className="text-[9px] bg-blue-500/15 text-blue-700 dark:text-blue-300 font-extrabold px-1 rounded-sm">
                  {t('multiplayer.race.youBadge', 'Ty')}
                </span>
              )}
            </span>
            <span className="text-[10px] text-zinc-500 truncate">
              {teamA.map(p => p.username).join(', ')}
            </span>
          </div>
        </div>

        {/* Center: Timer & Mode */}
        <div className="flex flex-col items-center shrink-0">
          <div className={cn(
            "flex items-center gap-1 px-2.5 py-0.5 rounded-full font-mono text-xs font-bold transition-colors",
            isLowTime
              ? "bg-red-500/15 text-red-600 dark:text-red-400 animate-pulse border border-red-500/30"
              : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200/60 dark:border-zinc-700/60"
          )}>
            <Timer className="w-3.5 h-3.5" weight="bold" />
            <span>{formatTimer(timeLeftSeconds)}</span>
          </div>
          <span className="text-[9px] uppercase tracking-wider text-zinc-400 font-semibold mt-0.5 flex items-center gap-0.5">
            <Sword className="w-2.5 h-2.5 text-zinc-400" />
            <span>{t('multiplayer.tug.modeTitle', 'Przeciąganie Liny')}</span>
          </span>
        </div>

        {/* Team B Info */}
        <div className="flex items-center justify-end gap-2 max-w-[38%] truncate text-right">
          <div className="flex flex-col truncate items-end">
            <span className="font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
              {myTeam === 'B' && (
                <span className="text-[9px] bg-amber-500/15 text-amber-700 dark:text-amber-300 font-extrabold px-1 rounded-sm">
                  {t('multiplayer.race.youBadge', 'Ty')}
                </span>
              )}
              <span>{t('multiplayer.tug.teamB', 'Drużyna Bursztynowa')}</span>
            </span>
            <span className="text-[10px] text-zinc-500 truncate">
              {teamB.map(p => p.username).join(', ')}
            </span>
          </div>
          <div className="flex -space-x-1.5 overflow-hidden shrink-0">
            {teamB.map((p) => (
              <TeamAvatar
                key={p.userId}
                player={p}
                isCurrentUser={p.userId === currentUserId}
                accent="amber"
              />
            ))}
          </div>
        </div>
      </div>

      {/* The Rope Track (outer container stays overflow-visible so the tension pill is never clipped) */}
      <div className="relative h-13 w-full mb-3 bg-zinc-100/80 dark:bg-zinc-900/80 backdrop-blur-md rounded-2xl flex items-center overflow-visible border border-black/[0.06] dark:border-white/[0.08] shadow-inner px-4">
        {/* Clipped decorative track surface */}
        <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none">
          {/* Team A advantage fill (grows from center 50% leftward to markerPercent) */}
          {ropePosition < 0 && (
            <div
              className="absolute inset-y-0 bg-blue-500/15 dark:bg-blue-500/20 transition-all duration-300"
              style={{ left: `${markerPercent}%`, width: `${50 - markerPercent}%` }}
            />
          )}
          {/* Team B advantage fill (grows from center 50% rightward to markerPercent) */}
          {ropePosition > 0 && (
            <div
              className="absolute inset-y-0 bg-amber-500/15 dark:bg-amber-500/20 transition-all duration-300"
              style={{ left: '50%', width: `${markerPercent - 50}%` }}
            />
          )}

          {/* Center Neutral Zero Line */}
          <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-0.5 bg-zinc-300/80 dark:bg-zinc-700/80 flex flex-col justify-between py-1.5 items-center z-0 opacity-70">
            <span className="w-1 h-1 rounded-full bg-zinc-400 dark:bg-zinc-500" />
            <span className="w-1 h-1 rounded-full bg-zinc-400 dark:bg-zinc-500" />
          </div>

          {/* Left KO Goal Area */}
          <div className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex items-center gap-1">
            <div className="px-2 py-0.5 rounded-lg bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[9px] font-mono font-bold tracking-tight uppercase border border-blue-500/25 backdrop-blur-xs">
              K.O. A
            </div>
          </div>

          {/* Right KO Goal Area */}
          <div className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex items-center gap-1">
            <div className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9px] font-mono font-bold tracking-tight uppercase border border-amber-500/25 backdrop-blur-xs">
              K.O. B
            </div>
          </div>
        </div>

        {/* The Rope Line Graphic */}
        <div className="w-full h-2 rounded-full relative z-10 bg-gradient-to-r from-blue-400 via-zinc-300 dark:via-zinc-600 to-amber-400 shadow-xs">
          {/* Subtle rope stripe texture */}
          <div className="absolute inset-0 opacity-40 bg-[linear-gradient(45deg,transparent_25%,rgba(0,0,0,0.2)_25%,rgba(0,0,0,0.2)_50%,transparent_50%,transparent_75%,rgba(0,0,0,0.2)_75%)] [background-size:8px_8px]" />
        </div>

        {/* Central Moving Knot & Marker */}
        <motion.div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20"
          animate={{ left: `${markerPercent}%` }}
          transition={{ type: 'spring', bounce: 0.12, duration: 0.45 }}
        >
          <div className="relative flex flex-col items-center">
            {/* Knot Badge */}
            <div className={cn(
              "w-8 h-8 rounded-full flex items-center justify-center shadow-md border-2 transition-transform duration-200",
              ropePosition < -5
                ? "bg-blue-500 text-white border-blue-300 shadow-blue-500/30 scale-105"
                : ropePosition > 5
                ? "bg-amber-500 text-white border-amber-300 shadow-amber-500/30 scale-105"
                : "bg-zinc-800 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-500/60 shadow-black/20"
            )}>
              {ropePosition < -15 ? (
                <Lightning className="w-4 h-4" weight="fill" />
              ) : ropePosition > 15 ? (
                <Lightning className="w-4 h-4" weight="fill" />
              ) : (
                <div className="w-2.5 h-2.5 rounded-full bg-current opacity-90" />
              )}
            </div>

            {/* Tension Indicator Tooltip */}
            <div className="absolute -bottom-4.5 bg-zinc-900/90 dark:bg-zinc-100/90 text-white dark:text-zinc-900 text-[9px] font-mono font-bold tabular-nums px-2 py-0.2 rounded-full whitespace-nowrap shadow-xs pointer-events-none border border-white/10 dark:border-black/10">
              {Math.abs(ropePosition)}%
            </div>
          </div>
        </motion.div>
      </div>

      {/* Winner Overlay Banner */}
      <AnimatePresence>
        {winner && (
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ type: 'spring', bounce: 0.1, duration: 0.35 }}
            className={cn(
              "mt-3 p-3.5 rounded-2xl text-center shadow-md flex items-center justify-center gap-3 border backdrop-blur-md",
              winner === myTeam
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-900 dark:text-emerald-200"
                : winner === 'tie'
                ? "bg-zinc-500/15 border-zinc-500/30 text-zinc-900 dark:text-zinc-200"
                : "bg-amber-500/15 border-amber-500/30 text-amber-900 dark:text-amber-200"
            )}
          >
            <Trophy className="w-5 h-5 text-amber-500 shrink-0" weight="fill" />
            <div className="flex flex-col text-left">
              <span className="font-extrabold text-sm tracking-tight">
                {winner === myTeam
                  ? t('multiplayer.tug.youWin', 'Twoja drużyna zwyciężyła!')
                  : winner === 'tie'
                  ? t('multiplayer.tug.tie', 'Koniec czasu! Remis!')
                  : t('multiplayer.tug.otherWin', 'Przeciwnik przeciągnął linę!')}
              </span>
              <span className="text-xs opacity-80 mt-0.5">
                {winReason === 'knockout'
                  ? t('multiplayer.tug.reasonKnockout', 'Zwycięstwo przez K.O. (przeciągnięcie do bazy)!')
                  : t('multiplayer.tug.reasonTimeout', 'Zwycięstwo na punkty po upływie czasu')}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
