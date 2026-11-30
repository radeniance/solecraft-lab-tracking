import React, { createContext, useContext, useEffect, useState } from 'react';
import { authApi, getStaffToken, setStaffToken } from '../../api/client';
import type { StaffUser } from '../../types';

interface AuthContextValue {
  user: StaffUser | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<StaffUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<StaffUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const token = getStaffToken();
    if (!token) {
      setLoading(false);
      return;
    }

    authApi
      .me()
      .then((res) => setUser(res.user))
      .catch(() => {
        setStaffToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (username: string, password: string): Promise<StaffUser> => {
    const res = await authApi.login(username, password);
    setStaffToken(res.token);
    setUser(res.user);
    return res.user;
  };

  const logout = () => {
    setStaffToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
