const TOKEN_KEY = 'urecaSessionToken';
export function setSessionToken(token) { if (token) sessionStorage.setItem(TOKEN_KEY, token); else sessionStorage.removeItem(TOKEN_KEY); }
export function getSessionToken() { return sessionStorage.getItem(TOKEN_KEY); }
export function apiFetch(path, options = {}) {
  if (typeof path !== 'string' || !path.startsWith('/api/') || path.startsWith('//')) throw new Error('Expected a local API path');
  const headers = new Headers(options.headers || {});
  const token = getSessionToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(path, { ...options, headers });
}
