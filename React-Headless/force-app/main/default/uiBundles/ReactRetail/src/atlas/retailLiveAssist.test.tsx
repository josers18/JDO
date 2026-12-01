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
  current: { mode: 'scripted', lines: [] as VoiceLine[], notice: '', caller: null as null | { accountId: string; name: string; caseId: string | null; caseNumber: string | null }, answer: vi.fn(async () => undefined) },
}));

vi.mock('./voiceDesk', async importOriginal => ({ ...await importOriginal<typeof import('./voiceDesk')>(), useVoiceDesk: () => voice.current }));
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
vi.mock('@shared/data/dataCloudClient', () => ({ queryDataCloudForBook: vi.fn(async () => ({ rows: [] })) }));
const loan = (dt: string, amt: number) => ({ dt, fa: 'a1', typ: 'Debit', descr: 'Loan Payment', cat: 'Payment', amt });
const assist = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('./liveCallAssist', () => ({
  assistLine: vi.fn(async (_id: string, text: string) => {
    assist.calls.push(text);
    if (/payment|First/.test(text)) return { topic: 'payment_change', heard: 'payment came out higher', why: 'Asks why the payment changed', sessionId: 's1',
      evidence: { txns: [loan('2026-05-01', 1000), loan('2026-06-01', 1000), loan('2026-07-01', 1200)] } };
    if (/overdraft|Second/.test(text)) return { topic: 'fee_overdraft', heard: 'overdraft fee', why: 'Mentions an overdraft fee', sessionId: 's1',
      evidence: { flow: [], fees: [], interactions: [{ dt: '2026-11-24', name: 'Online banking: reviewed overdraft fee' }], cases: [] } };
    return { topic: 'none', heard: '', why: 'No banking question', evidence: null, sessionId: 's1' };
  }),
}));

const line = (id: string, role: VoiceLine['role'], text: string, at: number): VoiceLine => ({ id, role, text, at });
const joshua = { accountId: '001am00002AYQkoAAH', name: 'Joshua U James', caseId: null, caseNumber: '00009189' };
const setVoice = (mode: string, lines: VoiceLine[] = [], caller: typeof voice.current.caller = joshua) => { voice.current = { ...voice.current, mode, lines, caller }; };

function renderDesk(path = '/work?view=desk') {
  return render(<MemoryRouter initialEntries={[path]}>
    <ToastProvider>
      <RetailActions actor={actor} owner={owner}>
        <Routes><Route path="/work" element={<Workbench ownerId={owner} />} /></Routes>
      </RetailActions>
    </ToastProvider>
  </MemoryRouter>);
}

afterEach(() => { assist.calls = []; cleanup(); setVoice('scripted', [], null); voice.current.answer.mockClear(); });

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
  expect(screen.queryByText('Play next line')).toBeNull();
  expect(screen.getByText('Live call · Service Cloud Voice')).toBeTruthy();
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
  setVoice('live', [line('1', 'Caller', 'First', 1), line('2', 'Caller', 'Second', 10000)]);
  renderDesk();
  const button = await screen.findByRole('button', { name: 'Suggest a reply' });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
});

it('unmatchedCallerShowsNoClientData', async () => {
  setVoice('live', [line('1', 'Caller', 'Hello?', 1)], null);
  renderDesk();
  expect(await screen.findByText('Live call · caller not matched')).toBeTruthy();
  expect(screen.getByText('Hello?')).toBeTruthy();
  expect(screen.queryByText(/Joshua/)).toBeNull();
});

it('realCallerNameComesFromVoiceState', async () => {
  setVoice('offer', [], { ...joshua, name: 'Joshua U James' });
  renderDesk();
  expect(await screen.findByText(/Incoming call · Joshua U James/)).toBeTruthy();
});

it('scriptedCallStreamsBothSidesAtTheVoicePace', async () => {
  const { container } = renderDesk('/work?view=desk&call=' + LIVE_CALL.accountId);
  await screen.findByText('Live call');
  expect(screen.queryByText('Recording-safe simulation')).toBeNull();
  const play = (key: string, ms: number) => window.dispatchEvent(new CustomEvent('cx:listen', { detail: { key, ms } }));
  await waitFor(() => expect(container.querySelector('[data-listen="a1"]')).toBeTruthy());
  play('a1', 300);
  await waitFor(() => expect(container.querySelector('[data-line="a1"][data-complete="true"]')).toBeTruthy(), { timeout: 2000 });
  expect(container.querySelector('[data-line="a1"]')?.textContent).toBe('Sarah ' + LIVE_CALL.lines[0].text);
  play('q1', 300);
  await waitFor(() => expect(container.querySelector('[data-line="q1"][data-complete="true"]')).toBeTruthy(), { timeout: 2000 });
  expect(container.querySelector('[data-line="q1"]')?.getAttribute('data-role')).toBe('caller');
  expect(container.querySelector('[data-line="q1"] b')?.textContent).toBe('Joshua');
});

it('eachCallerLineIsRoutedByAgentforce', async () => {
  setVoice('live', [line('1', 'Caller', 'Why did my payment change?', 1), line('2', 'Agent', 'Let me check.', 2), line('3', 'Caller', 'I got an overdraft fee.', 3), line('4', 'Caller', 'Thanks.', 20000)]);
  const { container } = renderDesk();
  await waitFor(() => expect(container.querySelectorAll('.cx-route[data-status="done"]').length).toBe(3));
  expect(assist.calls).toEqual(['Why did my payment change?', 'I got an overdraft fee.', 'Thanks.']);
  const routes = [...container.querySelectorAll('.cx-route')].map(li => li.textContent);
  expect(routes[0]).toContain('Payment change');
  expect(routes[1]).toContain('Fee or overdraft');
  expect(routes[2]).toContain('Listening… no matching evidence yet');
  expect(container.querySelector('article.cx-reason .cx-amount')?.textContent).toBe('$1,200.00');
  expect(container.querySelector('li.cx-fact[data-fact="interaction"]')?.textContent).toContain('reviewed overdraft fee');
  expect(container.querySelector('.cx-assist')?.getAttribute('aria-busy')).toBe('false');
});

it('mergesTranscriptPiecesIntoOneThoughtBeforeAgentforce', async () => {
  setVoice('live', [line('1', 'Caller', 'Hi.', 1000), line('2', 'Caller', 'My payment came out higher.', 3000), line('3', 'Caller', 'Why did it change?', 4700)]);
  const { container } = renderDesk();
  await waitFor(() => expect(assist.calls).toEqual(['Hi. My payment came out higher. Why did it change?']));
  expect(container.querySelectorAll('.cx-transcript .cx-line').length).toBe(1);
  expect(container.querySelector('img.cx-fin-mark')).toBeTruthy();
});
