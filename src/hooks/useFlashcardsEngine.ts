import { useState, useCallback, useRef } from 'react';
import { Question, SessionState } from '../models/types';
import { shuffle } from '../utils/shuffle';
import { saveSession } from '../utils/session/storage';
import { syncStatsToServer } from '../utils/sync';

export interface FlashcardsState {
  questions: Question[];
  currentIndex: number;
  masteredIds: Set<string>;
  reviewIds: Set<string>;
  isFinished: boolean;
}

export function useFlashcardsEngine(initialSession: SessionState, sessionId?: string) {
  const sessionRef = useRef<SessionState>(initialSession);
  sessionRef.current = initialSession;

  const [state, setState] = useState<FlashcardsState>(() => {
    const existingDone = new Set(initialSession.done || []);
    // If all cards were already marked as done, start fresh; otherwise resume unmastered
    const isAllDone = existingDone.size >= initialSession.questions.length && initialSession.questions.length > 0;
    const initialMastered = isAllDone ? new Set<string>() : existingDone;

    const unmastered = initialSession.questions.filter(q => !initialMastered.has(q.id));
    const startingQuestions = unmastered.length > 0 ? shuffle([...unmastered]) : shuffle([...initialSession.questions]);

    return {
      questions: startingQuestions,
      currentIndex: 0,
      masteredIds: initialMastered,
      reviewIds: new Set(),
      isFinished: false,
    };
  });

  const [isFlipped, setIsFlipped] = useState(false);

  const flipCard = useCallback(() => {
    setIsFlipped(prev => !prev);
  }, []);

  const persistSession = useCallback((updatedMastered: Set<string>, isFinished: boolean) => {
    if (!sessionId) return;
    const s = sessionRef.current;
    s.done = Array.from(updatedMastered);
    s.totalFirstCorrect = updatedMastered.size;
    s.totalFirstAttempts = Math.max(s.totalFirstAttempts || 0, updatedMastered.size);
    if (isFinished) {
      s.phase = 'summary';
      s.updatedAt = new Date().toISOString();
    }
    saveSession(s, sessionId).then(() => {
      if (isFinished) {
        syncStatsToServer().catch(() => {});
      }
    });
  }, [sessionId]);

  const markKnown = useCallback(() => {
    let newMastered: Set<string> | null = null;
    let isFinished = false;

    setState(prev => {
      const currentQ = prev.questions[prev.currentIndex];
      if (!currentQ) return prev;
      newMastered = new Set(prev.masteredIds).add(currentQ.id);

      const nextIndex = prev.currentIndex + 1;
      isFinished = nextIndex >= prev.questions.length;

      return {
        ...prev,
        masteredIds: newMastered,
        currentIndex: nextIndex,
        isFinished
      };
    });

    if (newMastered) {
      persistSession(newMastered, isFinished);
    }
    setIsFlipped(false);
  }, [persistSession]);

  const markRepeat = useCallback(() => {
    let currentMastered: Set<string> | null = null;

    setState(prev => {
      const currentQ = prev.questions[prev.currentIndex];
      if (!currentQ) return prev;
      currentMastered = prev.masteredIds;
      const newReview = new Set(prev.reviewIds).add(currentQ.id);

      const newQuestions = [...prev.questions];
      newQuestions.push(newQuestions[prev.currentIndex]);

      const nextIndex = prev.currentIndex + 1;

      return {
        ...prev,
        questions: newQuestions,
        reviewIds: newReview,
        currentIndex: nextIndex,
        isFinished: false
      };
    });

    if (currentMastered) {
      persistSession(currentMastered, false);
    }
    setIsFlipped(false);
  }, [persistSession]);

  const restart = useCallback(() => {
    const s = sessionRef.current;
    s.done = [];
    s.phase = 'test';
    s.synced = false;
    if (sessionId) {
      saveSession(s, sessionId);
    }

    setState({
      questions: shuffle([...initialSession.questions]),
      currentIndex: 0,
      masteredIds: new Set(),
      reviewIds: new Set(),
      isFinished: false,
    });
    setIsFlipped(false);
  }, [initialSession.questions, sessionId]);

  const currentQuestion = state.questions[state.currentIndex];

  return {
    state,
    currentQuestion,
    isFlipped,
    flipCard,
    markKnown,
    markRepeat,
    restart,
    totalUnique: initialSession.questions.length
  };
}
