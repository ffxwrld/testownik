import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Session, User } from '@supabase/supabase-js';
import { toast } from 'sonner';
import i18n from '../i18n/config';
import { clearAllLocalUserData } from '../utils/session';

let currentSession: Session | null = null;
let currentUser: User | null = null;
let isInitialized = false;
const listeners = new Set<() => void>();

function checkEmailConfirmationRedirect(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash || '';
  const search = window.location.search || '';

  // Distinguish Supabase PKCE auth codes (long tokens/UUIDs) from 6-digit multiplayer ?code=XXXXXX invites
  let isAuthPkceCode = false;
  try {
    const codeParam = new URLSearchParams(search).get('code');
    if (codeParam) {
      const trimmed = codeParam.trim();
      isAuthPkceCode = !/^\d{6}$/.test(trimmed) && trimmed.length >= 16;
    }
  } catch {
    // ignore malformed query string
  }

  return (
    hash.includes('access_token=') ||
    isAuthPkceCode ||
    hash.includes('type=signup') ||
    hash.includes('type=magiclink') ||
    hash.includes('type=email_change') ||
    hash.includes('type=recovery')
  );
}

let pendingEmailConfirmationToast = checkEmailConfirmationRedirect();

function triggerEmailConfirmedToast() {
  if (!pendingEmailConfirmationToast) return;
  pendingEmailConfirmationToast = false;
  try {
    const cleanPath = window.location.pathname;
    window.history.replaceState(null, '', cleanPath);
  } catch {}

  toast.success(i18n.t('auth.emailConfirmed', 'Adres e-mail został pomyślnie potwierdzony!'), {
    description: i18n.t('auth.emailConfirmedDesc', 'Zalogowano pomyślnie. Witaj w aplikacji!'),
    id: 'email-confirmed-toast'
  });
}

function notifyAuthListeners() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.error(e);
    }
  });
}

function updateGlobalAuth(session: Session | null) {
  const previousUserId = currentUser?.id ?? null;
  currentSession = session;
  currentUser = session?.user ?? null;
  isInitialized = true;
  if (session?.user?.email) {
    try {
      localStorage.setItem('testownik_user_email', session.user.email);
    } catch {
      // ignore
    }
  } else if (!session && previousUserId) {
    // Passive SIGNED_OUT / token expiration: notify listeners & clear email/multiplayer session (NV-25)
    try {
      localStorage.removeItem('testownik_user_email');
      sessionStorage.removeItem('testownik_multiplayer_session');
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('testownik-auth-logout'));
    }
  }
  notifyAuthListeners();
}

// Global listener for auth state changes
supabase.auth.onAuthStateChange((event, session) => {
  updateGlobalAuth(session);
  if (session && (event === 'SIGNED_IN' || event === 'USER_UPDATED')) {
    triggerEmailConfirmedToast();
  }
});

// Initial session check at module load
supabase.auth.getSession().then(async ({ data: { session } }) => {
  updateGlobalAuth(session);
  if (session) {
    triggerEmailConfirmedToast();
  }
  if (session?.user && !session.user.email) {
    try {
      const { data } = await supabase.auth.getUser();
      if (data?.user?.email) {
        currentUser = data.user;
        try {
          localStorage.setItem('testownik_user_email', data.user.email);
        } catch {
          // ignore
        }
        notifyAuthListeners();
      }
    } catch {
      // ignore
    }
  }
});

export function useAuth() {
  const [session, setSession] = useState<Session | null>(currentSession);
  const [user, setUser] = useState<User | null>(currentUser);
  const [loading, setLoading] = useState(!isInitialized);

  useEffect(() => {
    const handleAuthChange = () => {
      setSession(currentSession);
      setUser(currentUser);
      setLoading(!isInitialized);
    };

    listeners.add(handleAuthChange);

    // If state changed between initial render and mount, sync immediately
    if (session !== currentSession || user !== currentUser || loading !== !isInitialized) {
      handleAuthChange();
    }

    return () => {
      listeners.delete(handleAuthChange);
    };
  }, [session, user, loading]);

  const sendOtp = async (email: string) => {
    const { error } = await supabase.auth.signInWithOtp({
      email,
    });
    if (error) throw error;
  };

  const verifyOtp = async (email: string, token: string) => {
    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'email',
    });
    if (error) throw error;
    try {
      localStorage.setItem('testownik_user_email', email);
    } catch {
      // ignore
    }
    return data;
  };

  const signOut = async () => {
    await clearAllLocalUserData();
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  };

  const signInAnonymously = async () => {
    try {
      localStorage.removeItem('testownik_user_email');
    } catch {
      // ignore
    }
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    return data;
  };

  const deleteAccount = async () => {
    const { error } = await supabase.rpc('delete_user');
    if (error) throw error;
    await signOut();
  };

  return {
    session,
    user,
    loading,
    sendOtp,
    verifyOtp,
    signInAnonymously,
    signOut,
    deleteAccount,
  };
}
