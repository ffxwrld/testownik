import { FC, ReactNode, useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useSpring } from 'framer-motion';
import { LockKey } from '@phosphor-icons/react';
import { cn } from '@/utils/cn';
import type { MainLayoutNavTarget } from './MainLayout';

export interface LiquidGlassTabItem {
  id: MainLayoutNavTarget;
  label: string;
  renderIcon: (isActive: boolean) => ReactNode;
}

interface LiquidGlassTabBarProps {
  tabs: LiquidGlassTabItem[];
  activeId: MainLayoutNavTarget;
  isLockedTab?: (id: MainLayoutNavTarget) => boolean;
  lockedTooltip?: string;
  ariaLabel: string;
  onSelect: (id: MainLayoutNavTarget) => void;
}

const TAB_WIDTH = 48;
const TAB_GAP = 4;
const PADDING = 6;
const SLOT_STEP = TAB_WIDTH + TAB_GAP;
const DRAG_THRESHOLD_PX = 6;

export const LiquidGlassTabBar: FC<LiquidGlassTabBarProps> = ({
  tabs,
  activeId,
  isLockedTab,
  lockedTooltip,
  ariaLabel,
  onSelect,
}) => {
  const navRef = useRef<HTMLElement>(null);
  const pointerStateRef = useRef<{
    pointerId: number;
    startX: number;
    dragging: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const activeIndex = Math.max(
    0,
    tabs.findIndex((t) => t.id === activeId)
  );

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);

  const rawX = useMotionValue(activeIndex * SLOT_STEP);
  const springX = useSpring(rawX, {
    stiffness: 460,
    damping: 34,
    mass: 0.75,
  });

  useEffect(() => {
    if (!isScrubbing) {
      rawX.set(activeIndex * SLOT_STEP);
    }
  }, [activeIndex, isScrubbing, rawX]);

  const maxOffset = Math.max(0, (tabs.length - 1) * SLOT_STEP);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointerStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      dragging: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const state = pointerStateRef.current;
    if (!state || state.pointerId !== e.pointerId || !navRef.current) return;

    if (!state.dragging) {
      if (Math.abs(e.clientX - state.startX) < DRAG_THRESHOLD_PX) return;
      state.dragging = true;
      setIsScrubbing(true);
      try {
        navRef.current.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    }

    const rect = navRef.current.getBoundingClientRect();
    const relativeX = e.clientX - rect.left - PADDING - TAB_WIDTH / 2;
    const clampedX = Math.max(0, Math.min(maxOffset, relativeX));
    rawX.set(clampedX);

    const nearestIndex = Math.max(
      0,
      Math.min(tabs.length - 1, Math.round(clampedX / SLOT_STEP))
    );
    setScrubIndex(nearestIndex);
  };

  const finishScrub = (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
    const state = pointerStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    const wasDragging = state.dragging;
    pointerStateRef.current = null;

    if (wasDragging && navRef.current) {
      try {
        if (navRef.current.hasPointerCapture(e.pointerId)) {
          navRef.current.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore if already released
      }
    }

    if (wasDragging) {
      suppressClickRef.current = true;
      const targetIndex = !cancelled && scrubIndex !== null ? scrubIndex : activeIndex;
      const targetTab = tabs[targetIndex];

      setIsScrubbing(false);
      setScrubIndex(null);

      if (targetTab && !cancelled) {
        if (isLockedTab?.(targetTab.id)) {
          rawX.set(activeIndex * SLOT_STEP);
          onSelect(targetTab.id);
        } else {
          rawX.set(targetIndex * SLOT_STEP);
          onSelect(targetTab.id);
        }
      } else {
        rawX.set(activeIndex * SLOT_STEP);
      }
    }
  };

  const highlightedIndex = isScrubbing && scrubIndex !== null ? scrubIndex : activeIndex;

  return (
    <div className="md:hidden fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-0 right-0 z-40 flex justify-center px-3 pointer-events-none">
      <nav
        ref={navRef}
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishScrub(e, false)}
        onPointerCancel={(e) => finishScrub(e, true)}
        className={cn(
          'pointer-events-auto relative flex items-center gap-1 p-1.5 rounded-full touch-none select-none',
          'bg-white/65 dark:bg-zinc-900/60 backdrop-blur-2xl backdrop-saturate-180',
          'border border-white/75 dark:border-white/15',
          'shadow-[0_14px_38px_rgba(0,0,0,0.14),0_2px_8px_rgba(0,0,0,0.06),inset_0_1px_1px_rgba(255,255,255,0.92),inset_0_-1px_1px_rgba(0,0,0,0.05)]',
          'dark:shadow-[0_18px_48px_rgba(0,0,0,0.62),0_2px_10px_rgba(0,0,0,0.35),inset_0_1px_1px_rgba(255,255,255,0.2),inset_0_-1px_1px_rgba(0,0,0,0.45)]'
        )}
      >
        {/* Top specular rim highlight */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-[1px] h-[1px] rounded-full bg-gradient-to-r from-transparent via-white/90 dark:via-white/35 to-transparent"
        />

        {/* Sliding Liquid Glass Lens */}
        <motion.div
          aria-hidden="true"
          style={{ x: springX }}
          animate={{
            scale: isScrubbing ? 1.12 : 1,
          }}
          transition={{ type: 'spring', stiffness: 520, damping: 28 }}
          className={cn(
            'pointer-events-none absolute left-1.5 top-1.5 w-12 h-11 rounded-full z-0',
            'bg-gradient-to-b from-white/90 via-white/75 to-white/65',
            'dark:from-white/22 dark:via-white/14 dark:to-white/10',
            'border border-white/95 dark:border-white/25',
            'shadow-[0_4px_14px_rgba(0,0,0,0.09),inset_0_1px_1px_rgba(255,255,255,1),inset_0_-1px_2px_rgba(0,0,0,0.05)]',
            'dark:shadow-[0_6px_18px_rgba(0,0,0,0.42),inset_0_1px_1px_rgba(255,255,255,0.38),inset_0_-1px_2px_rgba(0,0,0,0.25)]'
          )}
        >
          <span className="absolute inset-0 rounded-full bg-gradient-to-b from-primary-500/12 to-primary-500/4 dark:from-primary-400/20 dark:to-primary-400/5" />
        </motion.div>

        {tabs.map((tab, index) => {
          const isHighlighted = highlightedIndex === index;
          const isCurrent = activeId === tab.id;
          const isLocked = Boolean(isLockedTab?.(tab.id));

          return (
            <motion.button
              key={tab.id}
              type="button"
              whileTap={isLocked || isScrubbing ? undefined : { scale: 0.9 }}
              onClick={() => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                onSelect(tab.id);
              }}
              aria-label={tab.label}
              aria-current={isCurrent ? 'page' : undefined}
              title={isLocked ? lockedTooltip : tab.label}
              className={cn(
                'relative z-10 flex items-center justify-center w-12 h-11 rounded-full transition-colors duration-150 select-none [-webkit-tap-highlight-color:transparent]',
                isHighlighted && !isLocked
                  ? 'text-primary-600 dark:text-primary-300 cursor-pointer'
                  : isLocked
                  ? 'text-zinc-300 dark:text-zinc-600 cursor-not-allowed'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer'
              )}
            >
              <span
                className={cn(
                  'shrink-0 flex items-center justify-center transition-transform duration-150',
                  isHighlighted && !isLocked ? 'scale-110' : 'opacity-85'
                )}
              >
                {tab.renderIcon(isHighlighted && !isLocked)}
              </span>
              {isLocked && (
                <span className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-zinc-200/90 dark:bg-zinc-800/90 flex items-center justify-center border border-zinc-300 dark:border-zinc-700">
                  <LockKey className="w-2.5 h-2.5 text-zinc-500 dark:text-zinc-400" weight="bold" />
                </span>
              )}
            </motion.button>
          );
        })}
      </nav>
    </div>
  );
};
