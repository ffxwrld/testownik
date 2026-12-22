import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Trophy, Sword, Users, Lightning, Timer } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { Player, TugSyncPayload, assignTugOfWarTeams } from '@/hooks/useMultiplayer';
import { playGameOverSound } from '@/utils/sound';
import { cn } from '@/utils/cn';
import { Button } from '@/components/ui/Button';

interface TugOfWarSummaryProps {
  players: Player[];
  currentUserId?: string;
  isHost?: boolean;
  tugState: TugSyncPayload;
  onBackToLobby: () => void;
  className?: string;
}

const SummaryTeamAvatar: React.FC<{
  player: Player;
  accent: 'blue' | 'amber';
}> = ({ player, accent }) => {
  const [imgError, setImgError] = useState(false);
  const label = player.username || 'Gracz';
  const initial = label.charAt(0).toUpperCase();

  if (player.avatarUrl && !imgError) {
    return (
      <img
        src={player.avatarUrl}
        alt={label}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-8 h-8 rounded-full object-cover border border-zinc-200 dark:border-zinc-700 shrink-0"
      />
    );
  }

  return (
    <span
      className={cn(
        'w-8 h-8 rounded-full inline-flex items-center justify-center font-bold text-xs shrink-0 select-none',
        accent === 'blue'
          ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
          : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
      )}
    >
      {initial}
    </span>
  );
};

export const TugOfWarSummary: React.FC<TugOfWarSummaryProps> = ({
  players,
  currentUserId,
  isHost = false,
  tugState,
  onBackToLobby,
  className = '',
}) => {
  const { t } = useTranslation();

  const { teamA, teamB, myTeam } = useMemo(() => {
    const { teamA: a, teamB: b, teamByUserId } = assignTugOfWarTeams(players);
    const my: 'A' | 'B' = currentUserId ? (teamByUserId[currentUserId] ?? 'A') : 'A';
    return { teamA: a, teamB: b, myTeam: my };
  }, [players, currentUserId]);

  const { winner, winReason, ropePosition } = tugState;
  const didIWin = winner === myTeam;
  const isTie = winner === 'tie' || !winner;
  const markerPercent = Math.max(0, Math.min(100, (ropePosition + 100) / 2));

  useEffect(() => {
    playGameOverSound(didIWin);
  }, [didIWin]);

  const winnerTeamName =
    winner === 'A'
      ? t('multiplayer.tug.teamA', 'Drużyna Niebieska')
      : winner === 'B'
      ? t('multiplayer.tug.teamB', 'Drużyna Bursztynowa')
      : t('multiplayer.tug.tie', 'Remis');

  return (
    <div
      className={cn(
        'relative w-full max-w-3xl mx-auto rounded-3xl p-6 sm:p-8 backdrop-blur-2xl bg-white/85 dark:bg-zinc-900/85 border border-zinc-200/80 dark:border-zinc-800/80 shadow-2xl overflow-hidden',
        className
      )}
    >
      {/* Header */}
      <div className="text-center mb-6">
        <motion.div
          initial={{ scale: 0.9, opacity: 0, y: -8 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          transition={{ type: 'spring', damping: 22, stiffness: 280 }}
          className={cn(
            'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider mb-3 border',
            winner === 'A'
              ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20'
              : winner === 'B'
              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
              : 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-300 border-zinc-500/20'
          )}
        >
          <Sword className="w-3.5 h-3.5" weight="duotone" />
          <span>{t('multiplayer.tug.modeTitle', 'Przeciąganie Liny')}</span>
        </motion.div>

        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 flex items-center justify-center gap-2.5">
          <Trophy
            className={cn(
              'w-7 h-7 shrink-0',
              didIWin ? 'text-amber-500' : isTie ? 'text-zinc-400' : 'text-zinc-400'
            )}
            weight="fill"
          />
          <span>
            {didIWin
              ? t('multiplayer.tug.youWin', 'Twoja drużyna zwyciężyła!')
              : isTie
              ? t('multiplayer.tug.tie', 'Koniec czasu! Remis!')
              : t('multiplayer.tug.otherWin', 'Przeciwnik przeciągnął linę!')}
          </span>
        </h2>

        <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 flex items-center justify-center gap-1.5">
          {winReason === 'knockout' ? (
            <>
              <Lightning className="w-4 h-4 text-amber-500 shrink-0" weight="fill" />
              <span>{t('multiplayer.tug.reasonKnockout', 'Zwycięstwo przez K.O. (przeciągnięcie do bazy)!')}</span>
            </>
          ) : (
            <>
              <Timer className="w-4 h-4 text-zinc-400 shrink-0" weight="bold" />
              <span>{t('multiplayer.tug.reasonTimeout', 'Zwycięstwo na punkty po upływie czasu')}</span>
            </>
          )}
          {!isTie && (
            <span className="font-semibold text-zinc-700 dark:text-zinc-200">
              • {winnerTeamName} ({Math.abs(ropePosition)}%)
            </span>
          )}
        </p>
      </div>

      {/* Final Rope Position Bar */}
      <div className="mb-6">
        <div className="relative h-4 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/70 overflow-hidden">
          {ropePosition < 0 && (
            <div
              className="absolute inset-y-0 bg-blue-500/80"
              style={{ left: `${markerPercent}%`, width: `${50 - markerPercent}%` }}
            />
          )}
          {ropePosition > 0 && (
            <div
              className="absolute inset-y-0 bg-amber-500/80"
              style={{ left: '50%', width: `${markerPercent - 50}%` }}
            />
          )}
          <div className="absolute left-1/2 -translate-x-1/2 inset-y-0 w-0.5 bg-zinc-400 dark:bg-zinc-500" />
        </div>
      </div>

      {/* Team Rosters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Team A */}
        <div
          className={cn(
            'rounded-2xl p-4 border transition-colors',
            winner === 'A'
              ? 'bg-blue-500/10 border-blue-400/50 dark:border-blue-500/40 ring-1 ring-blue-400/30'
              : 'bg-zinc-50/70 dark:bg-zinc-800/40 border-zinc-200/70 dark:border-zinc-700/60'
          )}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="font-bold text-sm text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
              <span>{t('multiplayer.tug.teamA', 'Drużyna Niebieska')}</span>
              {myTeam === 'A' && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 font-extrabold">
                  {t('multiplayer.race.youBadge', 'Ty')}
                </span>
              )}
            </span>
            {winner === 'A' && <Trophy className="w-4 h-4 text-amber-500" weight="fill" />}
          </div>
          <div className="space-y-2">
            {teamA.map((p) => (
              <div key={p.userId} className="flex items-center gap-2.5 text-sm text-zinc-800 dark:text-zinc-200">
                <SummaryTeamAvatar player={p} accent="blue" />
                <span className="truncate font-medium">
                  {p.username}
                  {p.userId === currentUserId && ` ${t('multiplayer.podium.youTag', '(Ty)')}`}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Team B */}
        <div
          className={cn(
            'rounded-2xl p-4 border transition-colors',
            winner === 'B'
              ? 'bg-amber-500/10 border-amber-400/50 dark:border-amber-500/40 ring-1 ring-amber-400/30'
              : 'bg-zinc-50/70 dark:bg-zinc-800/40 border-zinc-200/70 dark:border-zinc-700/60'
          )}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="font-bold text-sm text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
              <span>{t('multiplayer.tug.teamB', 'Drużyna Bursztynowa')}</span>
              {myTeam === 'B' && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-extrabold">
                  {t('multiplayer.race.youBadge', 'Ty')}
                </span>
              )}
            </span>
            {winner === 'B' && <Trophy className="w-4 h-4 text-amber-500" weight="fill" />}
          </div>
          <div className="space-y-2">
            {teamB.map((p) => (
              <div key={p.userId} className="flex items-center gap-2.5 text-sm text-zinc-800 dark:text-zinc-200">
                <SummaryTeamAvatar player={p} accent="amber" />
                <span className="truncate font-medium">
                  {p.username}
                  {p.userId === currentUserId && ` ${t('multiplayer.podium.youTag', '(Ty)')}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Action Controls */}
      <div className="flex justify-center mt-8 pt-4 border-t border-black/[0.06] dark:border-white/[0.08]">
        <Button
          variant="primary"
          size="lg"
          className="w-full sm:w-auto px-8 py-3.5 rounded-2xl shadow-lg shadow-primary-600/20 flex items-center justify-center gap-2 active:scale-[0.97]"
          onClick={onBackToLobby}
        >
          <Users className="w-5 h-5" />
          <span>
            {isHost
              ? t('multiplayer.podium.backToLobbyHost', 'Wróć z drużyną do lobby')
              : t('multiplayer.podium.backToLobby', 'Wróć do lobby')}
          </span>
        </Button>
      </div>
    </div>
  );
};
