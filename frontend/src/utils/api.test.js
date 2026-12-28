import { apiFetch, getSessionToken, setSessionToken } from './api';
beforeEach(() => { sessionStorage.clear(); global.fetch = jest.fn().mockResolvedValue({ ok: true }); });
afterEach(() => { delete global.fetch; });
test('attaches the verified session token only to local API requests', async () => {
  setSessionToken('test-token');
  await apiFetch('/api/users/7/preferences', { method: 'PUT', headers: { 'Content-Type': 'application/json' } });
  const [url, options] = global.fetch.mock.calls[0];
  expect(url).toBe('/api/users/7/preferences');
  expect(options.headers.get('Authorization')).toBe('Bearer test-token');
  expect(options.headers.get('Content-Type')).toBe('application/json');
  expect(() => apiFetch('https://example.com/api/users')).toThrow();
  expect(() => apiFetch('//example.com/api/users')).toThrow();
});
test('clearing the session prevents subsequent authentication headers', async () => {
  setSessionToken('test-token'); setSessionToken(null); expect(getSessionToken()).toBeNull();
  await apiFetch('/api/auth/me'); expect(global.fetch.mock.calls[0][1].headers.has('Authorization')).toBe(false);
});
