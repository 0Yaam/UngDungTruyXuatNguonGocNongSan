import React, { createContext, useState, useEffect, useCallback } from 'react';
import type { User, AuthResponse } from '../types';
import axiosClient from '../api/axiosClient';

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: {
    first_name: string;
    last_name: string;
    email: string;
    password: string;
  }) => Promise<void>;
  updateUser: (user: User) => void;
  logout: () => void;
  isAuthenticated: boolean;
}

export const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const savedToken = localStorage.getItem('token');
    const savedUser = localStorage.getItem('user');
    if (savedToken && savedUser) {
      try {
        const parsedUser = JSON.parse(savedUser) as User;
        if (
          !parsedUser ||
          typeof parsedUser.email !== 'string' ||
          !['admin', 'manager', 'farmer', 'consumer'].includes(parsedUser.role)
        ) {
          throw new Error('Invalid saved user');
        }
        setToken(savedToken);
        setUser(parsedUser);

        axiosClient
          .get<{ user?: User }>('/auth/me')
          .then((res) => {
            if (!active) return;
            const fresh = res.data?.user;
            if (
              fresh &&
              typeof fresh.email === 'string' &&
              ['admin', 'manager', 'farmer', 'consumer'].includes(fresh.role)
            ) {
              localStorage.setItem('user', JSON.stringify(fresh));
              setUser(fresh);
            }
          })
          .catch((err) => {
            if (!active) return;
            if (err?.response?.status === 401) {
              localStorage.removeItem('token');
              localStorage.removeItem('user');
              setToken(null);
              setUser(null);
            }
          });
      } catch {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
      }
    } else if (savedToken || savedUser) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    }
    setLoading(false);
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const response = await axiosClient.post<AuthResponse>('/auth/login', { email, password });
    const data = (response.data || response) as AuthResponse;
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
  }, []);

  const register = useCallback(
    async (body: { first_name: string; last_name: string; email: string; password: string }) => {
      const response = await axiosClient.post<AuthResponse>('/auth/register', body);
      const data = (response.data || response) as AuthResponse;
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
    },
    []
  );

  const logout = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setToken(null);
    setUser(null);
  }, []);

  const updateUser = useCallback((nextUser: User) => {
    localStorage.setItem('user', JSON.stringify(nextUser));
    setUser(nextUser);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, token, loading, login, register, updateUser, logout, isAuthenticated: !!token && !!user }}
    >
      {children}
    </AuthContext.Provider>
  );
};
