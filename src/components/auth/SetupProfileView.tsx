import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useProfile } from '../../hooks/useProfile';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { CreateProfileSchema } from '../../lib/validation';

export const SetupProfileView: React.FC<{ onComplete: () => void; onCancel?: () => void }> = ({ onComplete, onCancel }) => {
  const { t } = useTranslation();
  const { createProfile } = useProfile();
  const { signOut } = useAuth();
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleExit = () => {
    if (onCancel) {
      onCancel();
    } else {
      signOut();
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleExit();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      // Local validation first
      CreateProfileSchema.parse({ username });
      
      await createProfile({ username });
      onComplete();
    } catch (err: unknown) {
      if (err instanceof z.ZodError) {
        const msg = err.issues[0]?.message || t('common.error', 'Błąd walidacji');
        setError(msg);
        toast.error(msg);
      } else {
        const msg = (err as Error)?.message || t('common.error', 'Error');
        setError(msg);
        toast.error(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 w-full min-h-[calc(100dvh-6rem)] md:min-h-[calc(100vh-theme(spacing.16))] flex items-center justify-center p-4 sm:p-6 my-auto">
      <motion.div 
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", bounce: 0.15, duration: 0.35 }}
        className="max-w-md w-full bg-white dark:bg-zinc-900 rounded-2xl shadow-xl p-6 sm:p-8 border border-zinc-200/80 dark:border-zinc-800/80 my-auto"
      >
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            {t('auth.almostDone', 'Prawie gotowe!')}
          </h2>
          <button
            type="button"
            onClick={handleExit}
            className="text-sm font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
          >
            {t('common.cancel', 'Anuluj')}
          </button>
        </div>
        <p className="text-zinc-500 dark:text-zinc-400 mb-6">
          {t('auth.setupSubtitle', 'Zalogowano pomyślnie. Wybierz swój unikalny nick, który będzie widoczny dla znajomych i w rankingach.')}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="username" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              {t('auth.usernameLabel', 'Nick (nazwa użytkownika)')}
            </label>
            <input
              id="username"
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-4 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg text-zinc-900 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder={t('auth.usernamePlaceholder', 'np. testownik_ninja')}
              minLength={3}
              maxLength={30}
              pattern="^[a-zA-Z0-9_]+$"
              title={t('auth.usernameAllowedHint', 'Dozwolone są tylko litery (bez polskich znaków), cyfry i znak podkreślenia.')}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-primary-600 hover:bg-primary-700 text-white font-medium py-2 px-4 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? t('auth.saving') : t('auth.saveProfile')}
          </button>
          
          <div className="text-center pt-2">
            <button
              type="button"
              onClick={signOut}
              className="text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
            >
              {t('auth.loggedAsOther', 'Zalogowano jako inny użytkownik?')}{' '}
              <span className="underline">{t('auth.signOut', 'Wyloguj się')}</span>
            </button>
          </div>
        </form>

        <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, height: 0, marginTop: 0 }}
            animate={{ opacity: 1, height: 'auto', marginTop: 16 }}
            exit={{ opacity: 0, height: 0, marginTop: 0 }}
            className="overflow-hidden"
          >
            <div className="p-3 bg-red-900/30 border border-red-800 rounded-lg text-red-400 text-sm">
              {error}
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
};
