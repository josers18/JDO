import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { ToastProvider } from '@shared/components/Toast';
import type { VoiceLine } from './voiceDesk';
import { RetailActions } from './retailUi';
import { LIVE_CALL } from './retailLiveAssistLogic';
import Workbench from './retailWorkbench';

const actor = '005000000000001';
const owner = '005000000000002';

const voice = vi.hoisted(() => ({
  current: { mode: 'scripted', lines: [] as VoiceLine[], notice: '', answer: vi.fn(async () => undefined) },
}));

vi.mock('./voiceDesk', () => ({ useVoiceDesk: () => voice.current }));
vi.mock('./retailData', async importOriginal => {
  const source = await importOriginal<typeof import('./retailData')>();
  return {
    ...source,
    readBook: vi.fn(async (object: string) => {
      const rows = object === 'Account' ? [{ Id: '001am00002AYQkoAAH', Name: { value: 'Joshua U James' } }] : [];
      return { rows, totalCount: rows.length, next: null };
    }),
  };
});
vi.mock('./retailCustomerData', () => ({
  readCustomerHoldings: vi.fn(async () => ({ rows: [] })),
  readCustomerCrm: vi.fn(async () => ({ rows: [] })),
}));
vi.mock('@shared/data/dataCloudClient', () => ({
  queryDataCloudForBook: vi.fn(async (build: (filter: string) => string) => {
    if (!build("IN ('x')").includes('Loan Payment')) return { rows: [] };
    const loan = (dt: string, amt: number) => ({ dt, fa: 'a1', typ: 'Debit', descr: 'Loan Payment', cat: 'Payment', amt });
    return { rows: [loan('2026-05-01', 1000), loan('2026-06-01', 1000), loan('2026-07-01', 1200)] };
  }),
}));

const line = (id: string, role: VoiceLine['role'], text: string, at: number): VoiceLine => ({ id, role, text, at });
const setVoice = (mode: string, lines: VoiceLine[] = []) => { voice.current = { ...voice.current, mode, lines }; };

function renderDesk(path = '/work?view=desk') {
  return render(<MemoryRouter initialEntries={[path]}>
    <ToastProvider>
      <RetailActions actor={actor} owner={owner}>
        <Routes><Route path="/work" element={<Workbench ownerId={owner} />} /></Routes>
      </RetailActions>
    </ToastProvider>
  </MemoryRouter>);
}

afterEach(() => { cleanup(); setVoice('scripted'); voice.current.answer.mockClear(); });

it('scriptedModeUnchanged', async () => {
  renderDesk();
  expect(await screen.findByText(/Incoming call · Joshua U James/)).toBeTruthy();
  expect(screen.queryByText(/Open the Service Console/)).toBeNull();
});

it('noConsoleDisablesAnswer', async () => {
  setVoice('no-console');
  renderDesk();
  expect(await screen.findByText(/Open the Service Console to take calls/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Answer call' }) as HTMLButtonElement).disabled).toBe(true);
});

it('offerAnswerCallsVoiceAnswer', async () => {
  setVoice('offer');
  renderDesk();
  fireEvent.click(await screen.findByRole('button', { name: 'Answer call' }));
  await waitFor(() => expect(voice.current.answer).toHaveBeenCalledTimes(1));
});

it('answerShowsConnectingNotScripted', async () => {
  setVoice('offer');
  const { container } = renderDesk();
  fireEvent.click(await screen.findByRole('button', { name: 'Answer call' }));
  expect(await screen.findByText('Connecting…')).toBeTruthy();
  expect(container.querySelector('[data-line="q1"]')).toBeNull();
  expect(screen.queryByText('Recording-safe simulation')).toBeNull();
});

it('endCallClosesRealPanel', async () => {
  setVoice('ended', [line('1', 'Caller', 'Bye', 1)]);
  renderDesk();
  fireEvent.click(await screen.findByRole('button', { name: 'End call' }));
  expect(await screen.findByText(/Incoming call · Joshua U James/)).toBeTruthy();
  expect(screen.queryByText('Bye')).toBeNull();
});

it('realLinesRender', async () => {
  setVoice('live', [line('1', 'Caller', 'Why did my payment change?', 1), line('2', 'Agent', 'Let me check.', 2), line('3', 'Caller', 'Will it happen again?', 3)]);
  const { container } = renderDesk();
  expect(await screen.findByText('Why did my payment change?')).toBeTruthy();
  const rows = [...container.querySelectorAll('.cx-line')].map(p => p.textContent);
  expect(rows).toEqual(['Joshua Why did my payment change?', 'Sarah Let me check.', 'Joshua Will it happen again?']);
  expect(screen.queryByText('Play caller line')).toBeNull();
  expect(screen.getByText('Live call')).toBeTruthy();
});

it('realModeWinsOverScriptedCall', async () => {
  setVoice('live', [line('1', 'Caller', 'Real caller words', 1)]);
  const { container } = renderDesk('/work?view=desk&call=' + LIVE_CALL.accountId);
  expect(await screen.findByText('Real caller words')).toBeTruthy();
  expect(container.querySelector('[data-line="q1"]')).toBeNull();
});

it('endedShowsCallEnded', async () => {
  setVoice('ended', [line('1', 'Caller', 'Bye', 1)]);
  renderDesk();
  expect(await screen.findByText('Call ended')).toBeTruthy();
});

it('suggestEnabledAfterTwoCallerLines', async () => {
  setVoice('live', [line('1', 'Caller', 'First', 1), line('2', 'Caller', 'Second', 2)]);
  renderDesk();
  const button = await screen.findByRole('button', { name: 'Suggest a reply' });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
});
