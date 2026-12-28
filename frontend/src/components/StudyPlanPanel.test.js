import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import StudyPlanPanel from './StudyPlanPanel';

beforeAll(() => { global.IS_REACT_ACT_ENVIRONMENT = true; });
afterAll(() => { delete global.IS_REACT_ACT_ENVIRONMENT; });

it('shows scheduled tasks without displaying the experimental condition', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ study: { status: 'active', studyDay: 2, group: 'ADAPTIVE_TMR' }, configuration: { status: 'ready' }, video: { required: true, item: { lectureId: 12, position: 2 } }, preSleepQuizzes: { required: true, items: [{ lectureId: 12, position: 2 }] }, postSleepQuizzes: { required: true, items: [{ lectureId: 11, position: 1 }] }, dailyQuizzes: { required: false } }) });
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
  await act(async () => { root.render(<MemoryRouter><StudyPlanPanel participantId={7} /></MemoryRouter>); });
  expect(host.textContent).toContain('Study day 2'); expect(host.textContent).toContain('Open video 2'); expect(host.textContent).toContain('First post-sleep quiz'); expect(host.textContent).not.toContain('ADAPTIVE_TMR');
  expect(host.querySelector('a[href="/lecture/12/pre-sleep-quiz"]')).not.toBeNull();
  await act(async () => root.unmount()); host.remove(); delete global.fetch;
});


it('links only the scheduled revised delayed quiz', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ study: { status: 'active', studyDay: 8, protocolVersion: 'ureca-12-day-v2' }, configuration: { status: 'ready' }, dailyQuizzes: { required: true, items: [{ lectureId: 11, position: 1 }] } }) });
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
  await act(async () => { root.render(<MemoryRouter><StudyPlanPanel participantId={7} /></MemoryRouter>); });
  expect(host.textContent).toContain('Delayed quiz');
  expect(host.querySelector('a[href="/lecture/11/delayed-post-sleep-quiz"]')).not.toBeNull();
  await act(async () => root.unmount()); host.remove(); delete global.fetch;
});
