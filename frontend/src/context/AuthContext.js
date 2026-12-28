import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, getSessionToken, setSessionToken } from '../utils/api';
const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(!!getSessionToken());
  useEffect(() => {
    if (!getSessionToken()) return;
    let active = true;
    apiFetch('/api/auth/me').then(async r => { if (!r.ok) throw new Error('Session unavailable'); return r.json(); })
      .then(data => { if (active) setCurrentUser(data.user); })
      .catch(() => { if (active) { setSessionToken(null); setCurrentUser(null); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const login = async invitation => {
    const response = await fetch('/api/auth/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invitation }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Unable to enroll');
    setSessionToken(data.token);
    try { const me = await apiFetch('/api/auth/me'); if (!me.ok) throw new Error('Unable to verify session'); const result = await me.json(); setCurrentUser(result.user); return result.user; }
    catch (error) { setSessionToken(null); throw error; }
  };
  const logout = async () => { try { await apiFetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } finally { setSessionToken(null); setCurrentUser(null); } };
  const savePreferences = async preferredIds => {
    const response = await apiFetch(`/api/users/${currentUser.id}/preferences`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preferredIds }) });
    const data = await response.json(); if (!response.ok) throw new Error(data.message || 'Failed to save preferences'); setCurrentUser(data.user); return data.user;
  };
  return <AuthContext.Provider value={{ currentUser, loading, login, logout, savePreferences }}>{children}</AuthContext.Provider>;
}
export function useAuth() { return useContext(AuthContext); }
