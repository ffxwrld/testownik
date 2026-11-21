import React, { useEffect, useRef, useCallback, useImperativeHandle, forwardRef } from 'react';
import { motion, AnimatePresence, useMotionValue, useTransform, PanInfo, animate } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { SessionState, Answer, Question } from '../models/types';
import { useFlashcardsEngine } from '../hooks/useFlashcardsEngine';
import { MarkdownRenderer } from './MarkdownRenderer';
import { QuestionNoteEditor } from './test-view/QuestionNoteEditor';
import { Button } from './ui/Button';
import { BackButton } from './common/BackButton';
import { Confetti, Check, ArrowCounterClockwise, Lightning } from '@phosphor-icons/react';

interface Props {
  session: SessionState;
  sessionId: string;
  onExit: () => void;
}

export interface SwipeableCardHandle {
  dismiss: (dir: 'left' | 'right') => void;
}

interface SwipeableCardProps {
  question: Question;
  currentIndex: number;
  isFlipped: boolean;
  onFlip: () => void;
  onMarkKnown: () => void;
  onMarkRepeat: () => void;
  sessionId: string;
}

const SwipeableCard = forwardRef<SwipeableCardHandle, SwipeableCardProps>(({
  question,
  currentIndex,
  isFlipped,
  onFlip,
  onMarkKnown,
  onMarkRepeat,
  sessionId,
}, ref) => {
  const { t } = useTranslation();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const opacity = useMotionValue(1);
  const isDismissingRef = useRef(false);

  // Subtle lateral tilt during drag, strictly CLAMPED at ±4.5 degrees so it never spins or rolls
  const rotate = useTransform(x, [-250, 0, 250], [-4.5, 0, 4.5], { clamp: true });
  const opacityKnown = useTransform(x, [20, 75], [0, 1]);
  const opacityRepeat = useTransform(x, [-20, -75], [0, 1]);

  const triggerDismiss = useCallback((dir: 'left' | 'right') => {
    if (isDismissingRef.current) return;
    isDismissingRef.current = true;

    const targetX = dir === 'right' ? 650 : -650;

    // 1. Smooth, crisp slide out without extra rotation
    animate(x, targetX, {
      duration: 0.22,
      ease: [0.2, 0.8, 0.2, 1],
    });

    // 2. Clean fade out
    animate(opacity, 0, {
      duration: 0.2,
      ease: 'easeOut',
      onComplete: () => {
        if (dir === 'right') {
          onMarkKnown();
        } else {
          onMarkRepeat();
        }
      },
    });
  }, [x, opacity, onMarkKnown, onMarkRepeat]);

  useImperativeHandle(ref, () => ({
    dismiss: triggerDismiss,
  }), [triggerDismiss]);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (isDismissingRef.current) return;

    const threshold = 70;
    const velocityThreshold = 250;

    if ((info.offset.x > threshold && info.velocity.x >= -40) || info.velocity.x > velocityThreshold) {
      triggerDismiss('right');
    } else if ((info.offset.x < -threshold && info.velocity.x <= 40) || info.velocity.x < -velocityThreshold) {
      triggerDismiss('left');
    } else {
      // User let go without swiping: smoothly return to center
      animate(x, 0, { type: 'spring', stiffness: 400, damping: 28 });
      animate(y, 0, { type: 'spring', stiffness: 400, damping: 28 });
    }
  };

  return (
    <motion.div
      key={`${question.id}-${currentIndex}`}
      drag={!isDismissingRef.current}
      whileDrag={{ scale: 1.015 }}
      onDragEnd={handleDragEnd}
      style={{ x, y, rotate, opacity, willChange: 'transform' }}
      className="w-full h-full relative z-10 cursor-grab active:cursor-grabbing select-none"
      onClick={() => {
        if (!isDismissingRef.current) onFlip();
      }}
    >
      {/* Swipe Badge: Znam / Umiem (Visible during right drag) */}
      <motion.div
        style={{ opacity: opacityKnown }}
        className="pointer-events-none absolute top-6 right-6 z-30 px-3.5 py-1.5 rounded-2xl border-2 border-emerald-500 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-extrabold text-sm sm:text-base tracking-wider uppercase shadow-lg rotate-6 flex items-center gap-1.5 backdrop-blur-md"
      >
        <span>{t('flashcards.knowBtn', 'Umiem')}</span>
        <Check className="w-5 h-5" weight="bold" />
      </motion.div>

      {/* Swipe Badge: Powtórz (Visible during left drag) */}
      <motion.div
        style={{ opacity: opacityRepeat }}
        className="pointer-events-none absolute top-6 left-6 z-30 px-3.5 py-1.5 rounded-2xl border-2 border-rose-500 bg-rose-500/20 text-rose-600 dark:text-rose-400 font-extrabold text-sm sm:text-base tracking-wider uppercase shadow-lg -rotate-6 flex items-center gap-1.5 backdrop-blur-md"
      >
        <ArrowCounterClockwise className="w-5 h-5" weight="bold" />
        <span>{t('flashcards.repeatBtn', 'Powtórz')}</span>
      </motion.div>

      {/* Isolated 3D Flip Viewport */}
      <div className="w-full h-full" style={{ perspective: '1200px', WebkitPerspective: '1200px' }}>
        <motion.div
          animate={{ rotateY: isFlipped ? 180 : 0 }}
          transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
          className="w-full h-full"
          style={{ transformStyle: 'preserve-3d', WebkitTransformStyle: 'preserve-3d' }}
        >
          {/* Front Face */}
          <div
            className="absolute inset-0 bg-white dark:bg-zinc-900 rounded-3xl shadow-2xl border border-zinc-200/60 dark:border-zinc-800/60 flex flex-col p-5 sm:p-8"
            style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
          >
            <div className="flex-1 flex items-center justify-center text-center overflow-y-auto hide-scrollbar">
              <MarkdownRenderer content={question.text} className="text-xl sm:text-2xl font-bold leading-snug" />
            </div>
            <div className="text-center text-xs sm:text-sm font-medium text-zinc-400 dark:text-zinc-500 pt-2 pb-1">
              {t('flashcards.flipHint')}
            </div>
          </div>

          {/* Back Face */}
          <div
            className="absolute inset-0 bg-zinc-100/90 dark:bg-zinc-900 rounded-3xl shadow-2xl border-2 border-emerald-500/30 flex flex-col p-5 sm:p-8 overflow-y-auto hide-scrollbar"
            style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
          >
            <div className="pb-3 border-b border-zinc-200/80 dark:border-zinc-800 mb-4 sm:mb-6">
              <MarkdownRenderer content={question.text} className="text-sm sm:text-base font-medium text-zinc-500 dark:text-zinc-400" />
            </div>

            <div className="flex-1 flex flex-col gap-2.5 sm:gap-3 justify-center">
              {question.answers.filter((a: Answer) => a.isCorrect).map((a: Answer, i: number) => (
                <div key={i} className="p-3.5 sm:p-4 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800/30 text-emerald-900 dark:text-emerald-100 font-semibold text-base sm:text-lg">
                  <MarkdownRenderer content={a.text} />
                </div>
              ))}
              {question.answers.filter((a: Answer) => !a.isCorrect).length === 0 && (
                <p className="text-sm text-zinc-400 text-center mt-4">{t('flashcards.definitionOnly')}</p>
              )}
            </div>

            <div className="mt-4 sm:mt-8" onClick={(e) => e.stopPropagation()}>
              <QuestionNoteEditor sessionId={sessionId} questionId={question.id} />
            </div>
          </div>
        </motion.div>
      </div>
    </motion.div>
  );
});

SwipeableCard.displayName = 'SwipeableCard';

export const FlashcardsView: React.FC<Props> = ({ session, sessionId, onExit }) => {
  const { t } = useTranslation();
  const engine = useFlashcardsEngine(session, sessionId);
  const { currentQuestion, isFlipped, flipCard, markKnown, markRepeat, state, totalUnique } = engine;

  const cardRef = useRef<SwipeableCardHandle>(null);

  const nextQuestion = state.questions[state.currentIndex + 1];

  const handleMarkRepeat = useCallback(() => {
    if (cardRef.current) {
      cardRef.current.dismiss('left');
    } else {
      markRepeat();
    }
  }, [markRepeat]);

  const handleMarkKnown = useCallback(() => {
    if (cardRef.current) {
      cardRef.current.dismiss('right');
    } else {
      markKnown();
    }
  }, [markKnown]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        flipCard();
      } else if (e.key === '1' || e.code === 'ArrowLeft') {
        if (isFlipped) handleMarkRepeat();
      } else if (e.key === '2' || e.code === 'ArrowRight') {
        if (isFlipped) handleMarkKnown();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFlipped, flipCard, handleMarkRepeat, handleMarkKnown]);

  // Completion screen
  if (state.masteredIds.size === totalUnique && totalUnique > 0) {
    const xpEarned = totalUnique * 10 + 5;
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-zinc-50 dark:bg-black p-6 text-center">
        <motion.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', bounce: 0.3, duration: 0.5 }}
          className="w-20 h-20 bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-3xl flex items-center justify-center mb-6 shadow-sm border border-emerald-500/20"
        >
          <Confetti className="w-10 h-10" weight="duotone" />
        </motion.div>

        <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white mb-2 tracking-tight">
          {t('summary.testFinished', 'Gratulacje! Wszystko opanowane!')}
        </h2>
        <p className="text-zinc-500 dark:text-zinc-400 mb-6 max-w-sm">
          {t('flashcards.finishedDesc', 'Wszystkie {{count}} fiszek zostało w pełni opanowanych w tej sesji.', { count: totalUnique })}
        </p>

        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 font-bold text-sm mb-8 shadow-xs">
          <Lightning className="w-4 h-4 fill-amber-500" />
          <span>{t('flashcards.xpEarned', '+{{count}} XP zdobyte', { count: xpEarned })}</span>
        </div>

        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={onExit} size="lg">
            {t('common.exit', 'Zakończ')}
          </Button>
          <Button variant="primary" onClick={engine.restart} size="lg">
            {t('sessionsList.startOver', 'Ucz się od nowa')}
          </Button>
        </div>
      </div>
    );
  }

  if (!currentQuestion) return null;

  const progress = totalUnique > 0 ? (state.masteredIds.size / totalUnique) * 100 : 0;

  return (
    <div className="flex flex-col h-screen bg-zinc-50 dark:bg-black overflow-hidden relative">
      {/* Header */}
      <header className="flex-shrink-0 flex items-center p-3 sm:p-4 [.electron-mac_&]:pl-20 electron-drag">
        <div className="flex items-center electron-no-drag">
          <BackButton onClick={onExit} label={t('common.exit', 'Wyjdź')} variant="ghost" className="px-2" />
        </div>
        <div className="flex-1 px-3 sm:px-4">
          <div className="h-2 bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden w-full max-w-md mx-auto">
            <div 
              className="h-full bg-emerald-500 rounded-full transition-[width] duration-200 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
        <div className="text-sm font-bold tabular-nums text-zinc-500 w-12 text-right">
          {state.masteredIds.size}/{totalUnique}
        </div>
      </header>

      {/* Main card stage - Physical Deck */}
      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 min-h-0">
        <div className="relative w-full max-w-xl aspect-[3/4] min-h-[340px] max-h-[62vh] sm:max-h-[70vh] flex items-center justify-center">
          {/* Static Background Deck Card (Rock solid, completely still) */}
          {nextQuestion && (
            <div className="absolute inset-0 rounded-3xl bg-white dark:bg-zinc-900 shadow-xl border border-zinc-200/60 dark:border-zinc-800/60 flex flex-col p-5 sm:p-8 select-none pointer-events-none z-0">
              <div className="flex-1 flex items-center justify-center text-center overflow-hidden">
                <MarkdownRenderer content={nextQuestion.text} className="text-xl sm:text-2xl font-bold leading-snug line-clamp-4" />
              </div>
              <div className="text-center text-xs sm:text-sm font-medium text-zinc-400 dark:text-zinc-500 pt-2 pb-1">
                {t('flashcards.flipHint')}
              </div>
            </div>
          )}

          {/* Active Top Card */}
          <SwipeableCard
            key={`${currentQuestion.id}-${state.currentIndex}`}
            ref={cardRef}
            question={currentQuestion}
            currentIndex={state.currentIndex}
            isFlipped={isFlipped}
            onFlip={flipCard}
            onMarkKnown={markKnown}
            onMarkRepeat={markRepeat}
            sessionId={sessionId}
          />
        </div>

        <p className="mt-4 text-xs text-zinc-400 dark:text-zinc-500 font-medium select-none text-center">
          {t('flashcards.swipeHint', 'Przesuń w prawo (Umiem) lub w lewo (Powtórz)')}
        </p>
      </div>

      {/* Action Bar (visible only when flipped) */}
      <AnimatePresence>
        {isFlipped && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ type: 'spring', bounce: 0, duration: 0.25 }}
            className="flex-shrink-0 p-3 sm:p-6 flex items-center justify-center gap-3 sm:gap-4"
          >
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', bounce: 0, duration: 0.15 }}
              onClick={(e) => { e.stopPropagation(); handleMarkRepeat(); }}
              className="flex-1 sm:flex-initial min-w-[120px] min-h-[48px] flex items-center justify-center gap-2 sm:gap-3 bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 dark:hover:bg-red-900/50 px-5 sm:px-6 py-3 sm:py-4 rounded-2xl font-bold transition-colors shadow-sm cursor-pointer select-none focus:outline-none focus:ring-2 focus:ring-red-400/50"
            >
              <kbd className="hidden sm:inline bg-red-200/80 dark:bg-red-900 px-2 py-0.5 rounded text-xs">1</kbd>
              {t('flashcards.repeatBtn')}
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', bounce: 0, duration: 0.15 }}
              onClick={(e) => { e.stopPropagation(); handleMarkKnown(); }}
              className="flex-1 sm:flex-initial min-w-[120px] min-h-[48px] flex items-center justify-center gap-2 sm:gap-3 bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:hover:bg-emerald-900/50 px-5 sm:px-6 py-3 sm:py-4 rounded-2xl font-bold transition-colors shadow-sm cursor-pointer select-none focus:outline-none focus:ring-2 focus:ring-emerald-400/50"
            >
              <kbd className="hidden sm:inline bg-emerald-200/80 dark:bg-emerald-900 px-2 py-0.5 rounded text-xs">2</kbd>
              {t('flashcards.knowBtn')}
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
