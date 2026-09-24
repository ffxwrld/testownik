import { type FC, useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { SignOut, Clock, Stack, CaretDown, SidebarSimple, SpeakerHigh, SpeakerSlash } from '@phosphor-icons/react';
import { ProgressBar } from '../ui/ProgressBar';
import { formatTime } from '../../utils/session';
import { cn } from '../../utils/cn';
import { isSoundMuted, toggleSoundMuted } from '../../utils/sound';

interface TestHeaderProps {
  onOpenSettings?: () => void;
  progressPercent: number;
  doneCount: number;
  totalQuestions: number;
  elapsed: number;
  confirmQuit: boolean;
  onQuitToggle: () => void;
  onQuitConfirm: () => void;
  chunkLabel?: string;
  onOpenChunkSelector?: () => void;
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  hideProgressBar?: boolean;
  children?: React.ReactNode;
}

export const TestHeader: FC<TestHeaderProps> = ({
  onOpenSettings,
  progressPercent,
  doneCount,
  totalQuestions,
  elapsed,
  confirmQuit,
  onQuitToggle,
  onQuitConfirm,
  chunkLabel,
  onOpenChunkSelector,
  isSidebarCollapsed = false,
  onToggleSidebar,
  hideProgressBar = false,
  children,
}) => {
  const { t, i18n } = useTranslation();
  
  const [muted, setMuted] = useState(() => isSoundMuted());

  useEffect(() => {
    const handleSoundToggle = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setMuted(custom.detail);
      } else {
        setMuted(isSoundMuted());
      }
    };
    window.addEventListener('testownik-sound-toggle', handleSoundToggle);
    return () => window.removeEventListener('testownik-sound-toggle', handleSoundToggle);
  }, []);

  const handleToggleMute = () => {
    const next = toggleSoundMuted();
    setMuted(next);
  };

  return (
    <header className="sticky top-0 z-20 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-800 shadow-sm dark:shadow-zinc-900">
      <div className="w-full max-w-5xl mx-auto px-4 md:px-8 py-2.5 sm:py-3">
        <div className={cn("flex items-center justify-between gap-2 sm:gap-4", (!hideProgressBar || Boolean(children)) && "mb-2")}>
          <div className="flex items-center gap-2">
            {confirmQuit ? (
              <>
                <span className="text-xs text-zinc-500 dark:text-zinc-400 mr-1 hidden sm:inline-block animate-fadeIn">
                  {t('test.quitConfirmPrompt')}
                </span>
                <button
                  onClick={onQuitConfirm}
                  className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-xl bg-red-500 text-white hover:bg-red-600 transition-colors text-sm font-medium animate-fadeIn shadow-sm shadow-red-500/20"
                >
                  <SignOut className="w-4 h-4" />
                  {t('test.yes')}
                </button>
                <button
                  onClick={onQuitToggle}
                  className="px-2 sm:px-3 py-1.5 rounded-xl text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors text-sm font-medium animate-fadeIn"
                >
                  {t('test.no')}
                </button>
              </>
            ) : (
              <button
                onClick={onQuitToggle}
                className="group p-2 rounded-xl text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                title={t('test.quit')}
              >
                <SignOut className="w-5 h-5 group-hover:-translate-x-0.5 transition-transform" />
              </button>
            )}

            {chunkLabel && onOpenChunkSelector && !confirmQuit && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                whileHover={{ scale: 1.02 }}
                transition={{ type: 'spring', bounce: 0, duration: 0.18 }}
                onClick={onOpenChunkSelector}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-100/90 dark:bg-zinc-800/90 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70 text-zinc-800 dark:text-zinc-200 text-xs font-semibold transition-colors border border-zinc-200/80 dark:border-zinc-700/80 cursor-pointer shadow-xs select-none tabular-nums"
                title={t('test.chunkSelectorModal.title', 'Wybierz część')}
              >
                <Stack className="w-3.5 h-3.5 text-primary-500 flex-shrink-0" />
                <span>{chunkLabel}</span>
                <CaretDown className="w-3 h-3 text-zinc-400" />
              </motion.button>
            )}
          </div>


          <div className="flex items-center gap-2 sm:gap-4">
            <button
              onClick={handleToggleMute}
              className="p-1.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
              title={muted ? (i18n.language === 'en' ? 'Unmute sound' : 'Włącz dźwięk') : (i18n.language === 'en' ? 'Mute sound' : 'Wycisz dźwięk')}
              aria-label={muted ? (i18n.language === 'en' ? 'Unmute sound' : 'Włącz dźwięk') : (i18n.language === 'en' ? 'Mute sound' : 'Wycisz dźwięk')}
            >
              {muted ? (
                <SpeakerSlash className="w-5 h-5 text-red-400" />
              ) : (
                <SpeakerHigh className="w-5 h-5 text-emerald-500" />
              )}
            </button>
            <button 
              onClick={onOpenSettings}
              className="md:hidden p-1.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>

            <span className="text-sm font-medium text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              <span className="hidden sm:inline">{t('test.completed')} </span>
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                {doneCount}
              </span>
              /{totalQuestions}
            </span>

            <div className="flex items-center gap-1 sm:gap-1.5 bg-zinc-100 dark:bg-zinc-800 px-2 sm:px-3 py-1.5 rounded-xl">
              <Clock className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
              <span className="font-mono text-sm font-bold text-zinc-700 dark:text-zinc-200 tabular-nums">
                {formatTime(elapsed)}
              </span>
            </div>

            {onToggleSidebar && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                whileHover={{ scale: 1.05 }}
                onClick={onToggleSidebar}
                className="hidden md:flex p-1.5 rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer border border-transparent hover:border-zinc-200 dark:hover:border-zinc-700"
                title={isSidebarCollapsed ? t('test.expandSidebar') : t('test.collapseSidebar')}
                aria-label={isSidebarCollapsed ? t('test.expandSidebar') : t('test.collapseSidebar')}
              >
                {isSidebarCollapsed ? (
                  <SidebarSimple className="w-4 h-4" />
                ) : (
                  <SidebarSimple className="w-4 h-4" />
                )}
              </motion.button>
            )}
          </div>
        </div>

        {!hideProgressBar && (
          <ProgressBar value={progressPercent} size="sm" color="emerald" />
        )}

        {children}
      </div>
    </header>
  );
};
