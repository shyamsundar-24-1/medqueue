import React, { createContext, useContext, useState, useEffect } from 'react';
import { UserRole } from '../types/healthcare';
import { supabase } from '../lib/supabaseClient';
import { User, Session } from '@supabase/supabase-js';

interface AuthContextType {
  role: UserRole;
  setRole: (role: UserRole) => void;
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [role, setRole] = useState<UserRole>('guest');
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchUserRole = async (userId: string) => {
    try {
      const { data } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userId)
        .order('is_primary', { ascending: false })
        .limit(1)
        .single();

      if (data && data.role) {
        setRole(data.role as UserRole);
      } else {
        setRole('patient');
      }
    } catch {
      setRole('patient');
    }
  };

  useEffect(() => {
    let mounted = true;

    const isSessionExpiredOrExpiring = (s: Session | null, bufferSeconds = 30) => {
      if (!s?.expires_at) return false;
      return s.expires_at * 1000 <= Date.now() + bufferSeconds * 1000;
    };

    const applySession = async (currentSession: Session | null) => {
      if (!mounted) return;
      setSession(currentSession);
      setUser(currentSession?.user ?? null);
      if (currentSession?.user) {
        await fetchUserRole(currentSession.user.id);
      } else {
        setRole('guest');
      }
    };

    const ensureValidSession = async () => {
      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (!mounted) return;

      if (currentSession && isSessionExpiredOrExpiring(currentSession, 30)) {
        const { data: refreshed, error } = await supabase.auth.refreshSession();
        if (!mounted) return;
        if (error || !refreshed.session) {
          await supabase.auth.signOut({ scope: 'local' });
          await applySession(null);
          return;
        }
        await applySession(refreshed.session);
        return;
      }

      await applySession(currentSession);
    };

    const initSession = async () => {
      await ensureValidSession();
      if (mounted) setIsLoading(false);
    };

    initSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, currentSession) => {
      if (!mounted) return;
      if (event === 'TOKEN_REFRESHED') {
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        return;
      }
      if (event === 'SIGNED_OUT') {
        await applySession(null);
        if (mounted) setIsLoading(false);
        return;
      }
      setIsLoading(true);
      await applySession(currentSession);
      if (mounted) setIsLoading(false);
    });

    const handleVisibilityRefresh = () => {
      if (document.visibilityState === 'visible') {
        ensureValidSession();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityRefresh);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
    };
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setRole('guest');
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchUserRole(user.id);
    }
  };

  return (
    <AuthContext.Provider value={{ role, setRole, user, session, isLoading, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

// Aliased helper for backwards compatibility
export const useRole = useAuth;
export const RoleProvider = AuthProvider;
