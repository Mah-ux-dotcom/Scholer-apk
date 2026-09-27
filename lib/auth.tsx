import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { clearPendingSession } from './activeSession';
import { markDataChanged } from './useStudentData';
import { actionMessage } from './errors';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  /** True while a stored session is being restored at startup. */
  initializing: boolean;
  /** Shown on the sign-in screen, e.g. when a session expired. */
  notice: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  /** Resolves with `needsConfirmation` when the project requires email confirmation. */
  signUp: (email: string, password: string, displayName: string) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  /** Permanently deletes the signed-in account (server-side), then signs out locally. */
  deleteAccount: () => Promise<void>;
  clearNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Clears per-user in-memory state so nothing leaks between accounts. */
function resetUserState() {
  clearPendingSession();
  markDataChanged();
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const signingOut = useRef(false);
  const currentUserId = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        // A corrupt or revoked stored session: drop it locally.
        supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setSession(null);
      } else {
        setSession(data.session);
        currentUserId.current = data.session?.user.id ?? null;
      }
      setInitializing(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      if (!mounted) return;
      const nextUserId = next?.user.id ?? null;
      if (nextUserId !== currentUserId.current) {
        resetUserState();
        currentUserId.current = nextUserId;
      }
      if (event === 'SIGNED_OUT' && !signingOut.current) {
        setNotice('Your session has ended. Please sign in again.');
      }
      signingOut.current = false;
      setSession(next);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setNotice(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (email: string, password: string, displayName: string) => {
    setNotice(null);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: displayName.trim() } },
    });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    signingOut.current = true;
    const { error } = await supabase.auth.signOut();
    if (error) {
      // Still clear the local session so the device is signed out.
      await supabase.auth.signOut({ scope: 'local' });
    }
    resetUserState();
  }, []);

  const deleteAccount = useCallback(async () => {
    const { error } = await supabase.rpc('delete_my_account', { p_confirm: 'DELETE' });
    if (error) throw new Error(actionMessage('Could not delete your account', error));
    // The auth user no longer exists: clear the local session only.
    signingOut.current = true;
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    resetUserState();
    setNotice('Your SCHOLAR account and its data have been deleted.');
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      initializing,
      notice,
      signIn,
      signUp,
      signOut,
      deleteAccount,
      clearNotice: () => setNotice(null),
    }),
    [session, initializing, notice, signIn, signUp, signOut, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
