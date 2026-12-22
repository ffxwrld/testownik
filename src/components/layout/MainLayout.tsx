import { FC, ReactNode, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { SquaresFour, Lightning, GameController, Calendar, User, LockKey } from '@phosphor-icons/react';
import { toast } from 'sonner';

import { useLocation } from 'wouter';
import logo from '../../assets/logo.png';
import { useProfile } from '../../hooks/useProfile';
import { useUserStats, calculateLevel } from '../../hooks/useUserStats';
import { useMultiplayerContext } from '../../contexts/MultiplayerContext';
import { cn } from '../../utils/cn';

import { AppPhase } from '../../hooks/useAppOrchestrator';
import { LiquidGlassTabBar, LiquidGlassTabItem } from './LiquidGlassTabBar';

export type MainLayoutNavTarget = AppPhase | 'settings';

interface MainLayoutProps {
  onNavigate?: (phase: MainLayoutNavTarget) => void;
  children: ReactNode;
}

export const MainLayout: FC<MainLayoutProps> = ({ children, onNavigate }) => {
  const [location] = useLocation();
  const currentPhase = location === '/' ? 'dashboard' : location === '/nauka' ? 'learn' : location === '/statystyki' ? 'stats' : location === '/znajomi' ? 'friends' : location === '/profil' ? 'profile' : location === '/multiplayer' ? 'multiplayer' : location === '/harmonogram' ? 'schedule' : 'dashboard';
  const { t } = useTranslation();
  const { profile } = useProfile();
  const { stats } = useUserStats();
  const { roomCode } = useMultiplayerContext();
  const isInRoom = Boolean(roomCode);
  const mainRef = useRef<HTMLElement>(null);

  const handleTabClick = (target: MainLayoutNavTarget) => {
    if (isInRoom && target !== 'multiplayer') {
      toast.warning(t('multiplayer.navigationLocked', 'Jesteś w aktywnym pokoju. Opuść pokój, aby zmienić zakładkę.'));
      return;
    }
    if (target === currentPhase) {
      mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    onNavigate?.(target);
  };

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  }, [currentPhase]);

  const levelInfo = stats ? calculateLevel(stats.total_xp) : { level: 1, currentLevelXp: 0, nextLevelXp: 1250, progress: 0, xpToNextLevel: 1250 };

  const mainTabs: { id: MainLayoutNavTarget; icon: React.ReactNode; label: string }[] = [
    { id: 'dashboard', icon: <SquaresFour className="w-5 h-5" />, label: t('nav.dashboard', 'Pulpit') },
    { id: 'learn', icon: <Lightning className="w-5 h-5" />, label: t('nav.learn', 'Nauka') },
    { id: 'multiplayer', icon: <GameController className="w-5 h-5" />, label: t('nav.games', 'Graj') },
    { id: 'schedule', icon: <Calendar className="w-5 h-5" />, label: t('nav.schedule', 'Harmonogram') },
  ];

  const userHue = profile
    ? profile.username.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) % 360
    : 200;

  const renderProfileAvatar = (isActive: boolean) => {
    if (!profile) {
      return <User className="w-5 h-5" weight={isActive ? 'fill' : 'regular'} />;
    }

    const ringClass = isActive
      ? 'ring-2 ring-primary-500 dark:ring-primary-400 ring-offset-1 ring-offset-white/80 dark:ring-offset-zinc-900'
      : 'border border-white/80 dark:border-zinc-700';

    if (profile.avatar_url) {
      return (
        <img
          src={profile.avatar_url}
          alt={profile.username}
          className={cn('w-5 h-5 rounded-full object-cover shadow-xs transition-all', ringClass)}
        />
      );
    }

    return (
      <div
        className={cn(
          'w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] text-white shadow-xs transition-all',
          ringClass
        )}
        style={{ backgroundColor: `hsl(${userHue}, 70%, 50%)` }}
      >
        {profile.username.charAt(0).toUpperCase()}
      </div>
    );
  };

  const mobileTabs: LiquidGlassTabItem[] = [
    {
      id: 'dashboard',
      renderIcon: (isActive) => <SquaresFour className="w-5 h-5" weight={isActive ? 'fill' : 'regular'} />,
      label: t('nav.dashboard', 'Pulpit'),
    },
    {
      id: 'learn',
      renderIcon: (isActive) => <Lightning className="w-5 h-5" weight={isActive ? 'fill' : 'regular'} />,
      label: t('nav.learn', 'Nauka'),
    },
    {
      id: 'multiplayer',
      renderIcon: (isActive) => <GameController className="w-5 h-5" weight={isActive ? 'fill' : 'regular'} />,
      label: t('nav.games', 'Graj'),
    },
    {
      id: 'schedule',
      renderIcon: (isActive) => <Calendar className="w-5 h-5" weight={isActive ? 'fill' : 'regular'} />,
      label: t('nav.schedule', 'Harmonogram'),
    },
    {
      id: 'profile',
      renderIcon: renderProfileAvatar,
      label: t('nav.profile', 'Profil'),
    },
  ];

  const renderTab = (tab: { id: MainLayoutNavTarget; icon: React.ReactNode; label: string }) => {
    const isActive = currentPhase === tab.id;
    const isLocked = isInRoom && tab.id !== 'multiplayer';

    return (
      <motion.button
        whileTap={isLocked ? undefined : { scale: 0.96 }}
        key={tab.id}
        onClick={() => handleTabClick(tab.id)}
        title={isLocked ? t('multiplayer.navigationLocked', 'Jesteś w aktywnym pokoju. Opuść pokój, aby zmienić zakładkę.') : undefined}
        className={cn(
          "relative flex items-center gap-4 px-4 py-3 rounded-xl transition-colors font-semibold z-10",
          isActive 
            ? 'text-primary-700 dark:text-primary-300' 
            : isLocked
            ? 'text-zinc-400/60 dark:text-zinc-500/60 cursor-not-allowed hover:bg-transparent'
            : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100/50 hover:text-zinc-900 dark:hover:bg-zinc-800/50 dark:hover:text-zinc-100 cursor-pointer'
        )}
      >
        {isActive && (
          <motion.div
            layoutId="desktop-active-tab"
            className="absolute inset-0 bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-900/50 rounded-xl shadow-sm -z-10"
            transition={{ type: "spring" as const, bounce: 0.2, duration: 0.4 }}
          />
        )}
        <span className="text-xl opacity-80 grayscale">{tab.icon}</span>
        <span className="text-sm tracking-wide">{tab.label}</span>
        {isLocked && (
          <LockKey className="w-4 h-4 ml-auto text-zinc-400/80 dark:text-zinc-500/80" weight="bold" />
        )}
      </motion.button>
    );
  };

  return (
    <div className="flex flex-col md:flex-row h-full w-full bg-gradient-to-b from-zinc-100 to-zinc-50 dark:from-[#09090b] dark:to-[#09090b]">
      
      {/* Sidebar for Desktop — fixed to left edge */}
      <nav className="hidden md:flex flex-col w-64 fixed top-0 left-0 bottom-0 border-r border-zinc-200/50 dark:border-zinc-800/50 backdrop-blur-xl p-4 pb-14 z-30">
        
        {/* Scrollable top area */}
        <div className="flex-1 overflow-y-auto hide-scrollbar flex flex-col pb-4">
          {/* macOS Electron window drag area & traffic lights offset */}
          <div className="hidden [.electron-mac_&]:block h-8 w-full electron-drag shrink-0 select-none" />

          <div className="flex items-center gap-3 mb-8 mt-2 px-2 shrink-0 electron-drag">
            <img src={logo} alt="Logo" className="w-8 h-8 drop-shadow-md pointer-events-none select-none" />
            <span className="font-bold text-xl tracking-tight text-zinc-900 dark:text-zinc-50 select-none">Testownik</span>
          </div>
          
          {/* Main navigation tabs */}
          <div className="flex flex-col gap-1.5 shrink-0 electron-no-drag">
            {mainTabs.map(renderTab)}
          </div>
        </div>

        {/* Fixed bottom area */}
        <div className="flex-none pt-4 border-t border-zinc-200/50 dark:border-zinc-800/50">
          {/* User Profile / Settings Snippet */}
          <div 
            className={cn(
              "flex items-center gap-3 px-2 py-3 rounded-xl transition shrink-0",
              isInRoom ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-zinc-100/50 dark:hover:bg-zinc-800/50",
              currentPhase === 'profile' 
                ? 'bg-zinc-100 dark:bg-zinc-800/80 shadow-sm border border-zinc-200/50 dark:border-zinc-700/50' 
                : 'border border-transparent'
            )}
            onClick={() => handleTabClick('profile')}
            title={isInRoom ? t('multiplayer.navigationLocked', 'Jesteś w aktywnym pokoju. Opuść pokój, aby zmienić zakładkę.') : undefined}
          >
            {profile ? (
              <>
                <div 
                  className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-inner shrink-0"
                  style={{ backgroundColor: `hsl(${profile.username.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) % 360}, 70%, 50%)` }}
                >
                  {profile.username.charAt(0).toUpperCase()}
                </div>
                <div className="flex flex-col overflow-hidden min-w-0 flex-1">
                  <span className="text-sm font-bold text-zinc-900 dark:text-zinc-50 truncate">
                    {profile.username}
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 font-medium truncate">
                    {t('nav.level', 'Poz.')} {levelInfo.level} • {stats?.total_xp || 0} XP
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 shrink-0">
                  <User className="w-5 h-5" />
                </div>
                <div className="flex flex-col overflow-hidden min-w-0 flex-1">
                  <span className="text-sm font-bold text-zinc-900 dark:text-zinc-50 truncate">
                    {t('auth.login', 'Zaloguj się')}
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 font-medium truncate">
                    {t('nav.settings', 'Ustawienia i profil')}
                  </span>
                </div>
              </>
            )}
            {isInRoom && (
              <LockKey className="w-4 h-4 text-zinc-400/80 dark:text-zinc-500/80 shrink-0 ml-auto" weight="bold" />
            )}
          </div>
        </div>
      </nav>

      {/* macOS Electron window drag strip across the top of main content */}
      <div 
        className="hidden [.electron-mac_&]:block fixed top-0 left-0 md:left-64 right-0 h-9 z-20 electron-drag pointer-events-auto select-none" 
        aria-hidden="true"
      />

      {/* Main Content Area — offset by sidebar width on desktop */}
      <main ref={mainRef} className="flex-1 md:ml-64 flex flex-col min-h-0 overflow-y-auto relative [.electron-mac_&]:pt-6 md:[.electron-mac_&]:pt-3 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0 hide-scrollbar h-full">
        {children}
      </main>

      {/* Mobile Liquid Glass Floating TabBar (Drag-to-Scrub Glass Lens) */}
      <LiquidGlassTabBar
        tabs={mobileTabs}
        activeId={currentPhase}
        isLockedTab={(id) => isInRoom && id !== 'multiplayer'}
        lockedTooltip={t('multiplayer.navigationLocked', 'Jesteś w aktywnym pokoju. Opuść pokój, aby zmienić zakładkę.')}
        ariaLabel={t('nav.mainNavigation', 'Nawigacja')}
        onSelect={handleTabClick}
      />
    </div>
  );
};
