import { type InstallInput, type InstallSteps, type Step, followPending, install } from './install-flow';
import { connectorFile, libraryFile } from './naming';

const PUMP = connectorFile('opcua-pump');
const METER = libraryFile('modbus', 'acme-meter');
const instant = { intervalMs: 1, timeoutMs: 50, sleep: () => Promise.resolve() };

/** A gateway whose operations finish as `outcomes` says, by operation id. */
function fakeSteps(
  options: {
    supported?: string[];
    outcomes?: Record<string, { status: string; failureReason?: string }>;
    confirm?: boolean;
    libraries?: boolean;
    /** The library's send that is still running, if one is. */
    runningLibrary?: string;
  } = {}
) {
  const calls: string[] = [];
  let next = 0;
  const supported = new Set(options.supported ?? [PUMP.type]);
  const steps: InstallSteps = {
    missingTypes: async types => types.filter(t => !supported.has(t)),
    missingLibraries: async () =>
      options.libraries
        ? [{ file: METER, entry: { id: '7', name: 'Acme meter', url: '/inventory/binaries/700' }, ...(options.runningLibrary ? { running: options.runningLibrary } : {}) }]
        : [],
    declare: async (files, confirm) => {
      calls.push(`declare ${files.map(f => f.type).join(',')}`);
      await confirm('[[files]]');
      files.forEach(f => supported.add(f.type));
    },
    confirm: async q => {
      calls.push(['confirm', q.block ? 'block' : '', q.measurementChanges.length ? 'measurements' : '', q.warnings.length ? 'warnings' : ''].filter(Boolean).join(' '));
      return options.confirm ?? true;
    },
    upload: async file => {
      calls.push(`upload ${file.name}`);
      return '/inventory/binaries/900';
    },
    send: async (file, url) => {
      const id = `send-${++next}`;
      calls.push(`send ${file.name} ${url} ${id}`);
      return id;
    },
    operation: async id => options.outcomes?.[id] ?? { status: 'SUCCESSFUL' },
    requestSnapshot: async file => {
      calls.push(`read ${file.name}`);
      return 'read-1';
    },
    cleanUp: async file => {
      calls.push(`clean ${file.name}`);
    },
  };
  return { steps, calls };
}

const input = (over: Partial<InstallInput> = {}): InstallInput => ({
  file: PUMP,
  text: 'x',
  problems: [],
  warnings: [],
  measurementChanges: [],
  ...over,
});

async function run(steps: InstallSteps, i: InstallInput) {
  const reports: Step[][] = [];
  const result = await install(steps, i, s => reports.push(s), { sendWait: instant, readWait: instant });
  return { result, last: reports[reports.length - 1] ?? [] };
}

const stateOf = (steps: Step[], id: string) => steps.find(s => s.id === id)?.state;

describe('install', () => {
  it('sends a changed file, asks about renamed measurements once, and reads it back', async () => {
    const { steps, calls } = fakeSteps();
    const { result, last } = await run(steps, input({ measurementChanges: [{ device: 'Pump01', from: 'flow', to: 'flowRate' }] }));
    expect(result).toEqual({ kind: 'written' });
    expect(calls).toEqual(['confirm measurements', 'upload opcua-pump', 'send opcua-pump /inventory/binaries/900 send-1', 'clean opcua-pump', 'read opcua-pump']);
    expect(last.map(s => s.state)).toEqual(['done', 'skipped', 'skipped', 'done', 'done']);
  });

  it('declares a new file and asks only in the declaration', async () => {
    const { steps, calls } = fakeSteps({ supported: [] });
    const { result, last } = await run(steps, input({ warnings: ['acme-v2 unknown'] }));
    expect(result).toEqual({ kind: 'written' });
    expect(calls.slice(0, 2)).toEqual(['declare tedge-dot-opcua-pump', 'confirm block warnings']);
    expect(stateOf(last, 'declare')).toBe('done');
  });

  it('declares and installs a missing repository library first', async () => {
    const { steps, calls } = fakeSteps({ libraries: true });
    const { result, last } = await run(steps, input());
    expect(result).toEqual({ kind: 'written' });
    expect(calls.slice(0, 4)).toEqual([
      'declare tedge-dot-points.modbus.acme-meter',
      'confirm block',
      'send acme-meter /inventory/binaries/700 send-1',
      'upload opcua-pump',
    ]);
    expect(stateOf(last, 'libraries')).toBe('done');
  });

  it('installs a library declared before but not on the gateway, without declaring it again', async () => {
    // A Retry after the library's send failed: the gateway supports its type, but lacks its file.
    const { steps, calls } = fakeSteps({ libraries: true, supported: [PUMP.type, METER.type] });
    const { result, last } = await run(steps, input());
    expect(result).toEqual({ kind: 'written' });
    expect(calls.slice(0, 2)).toEqual(['send acme-meter /inventory/binaries/700 send-1', 'upload opcua-pump']);
    expect(calls.some(c => c.startsWith('declare'))).toBe(false);
    expect(stateOf(last, 'libraries')).toBe('done');
  });

  it("follows a library's send that is still running instead of sending it again", async () => {
    const { steps, calls } = fakeSteps({ libraries: true, supported: [PUMP.type, METER.type], runningLibrary: 'lib-9' });
    const { result, last } = await run(steps, input());
    expect(result).toEqual({ kind: 'written' });
    expect(calls.some(c => c.startsWith('send acme-meter'))).toBe(false);
    expect(last.find(s => s.id === 'libraries')).toEqual({ id: 'libraries', state: 'done', detail: 'acme-meter' });
  });

  it("stops before the connector file while a library's send is pending", async () => {
    const { steps, calls } = fakeSteps({ libraries: true, supported: [PUMP.type, METER.type], runningLibrary: 'lib-9', outcomes: { 'lib-9': { status: 'PENDING' } } });
    const { result, last } = await run(steps, input());
    expect(result).toEqual({ kind: 'pending' });
    expect(last.find(s => s.id === 'libraries')).toEqual({ id: 'libraries', state: 'pending', detail: 'acme-meter', operationId: 'lib-9' });
    expect(calls).not.toContain('upload opcua-pump');
  });

  it("sends an unchanged repository entry with its own binary", async () => {
    const { steps, calls } = fakeSteps();
    await run(steps, input({ entry: { id: '5', name: 'Press controller', url: '/inventory/binaries/500' } }));
    expect(calls).not.toContain('upload opcua-pump');
    expect(calls).toContain('send opcua-pump /inventory/binaries/500 send-1');
  });

  it('reports a failed send with its reason, cleans up, and still reads back', async () => {
    const { steps, calls } = fakeSteps({ outcomes: { 'send-1': { status: 'FAILED', failureReason: 'No space left on device (os error 28)' } } });
    const { result, last } = await run(steps, input());
    expect(result).toEqual({ kind: 'failed', reason: 'No space left on device (os error 28)' });
    expect(last.find(s => s.id === 'send')).toEqual({ id: 'send', state: 'failed', detail: 'No space left on device (os error 28)', operationId: 'send-1' });
    expect(calls).toEqual(expect.arrayContaining(['clean opcua-pump', 'read opcua-pump']));
  });

  it('leaves a send the gateway has not picked up pending, not failed', async () => {
    const { steps, calls } = fakeSteps({ outcomes: { 'send-1': { status: 'PENDING' } } });
    const { result, last } = await run(steps, input());
    expect(result).toEqual({ kind: 'pending' });
    expect(stateOf(last, 'send')).toBe('pending');
    expect(calls).not.toContain('clean opcua-pump');
  });

  it('lets a pending send follow its operation once the gateway picks it up', async () => {
    const { steps } = fakeSteps({ outcomes: { 'send-1': { status: 'PENDING' } } });
    const { result, last } = await run(steps, input());
    const after = (op: { status: string; failureReason?: string }) => followPending(last, result, [{ id: 'send-1', ...op }]);

    expect(after({ status: 'PENDING' }).result).toEqual({ kind: 'pending' });
    expect(after({ status: 'EXECUTING' }).steps.find(s => s.id === 'send')).toMatchObject({ state: 'pending', detail: 'EXECUTING' });
    const done = after({ status: 'SUCCESSFUL' });
    expect(done.result).toEqual({ kind: 'written' });
    expect(stateOf(done.steps, 'send')).toBe('done');
    const failed = after({ status: 'FAILED', failureReason: 'No space left on device' });
    expect(failed.result).toEqual({ kind: 'failed', reason: 'No space left on device' });
    expect(failed.steps.find(s => s.id === 'send')).toMatchObject({ state: 'failed', detail: 'No space left on device' });
  });

  it('shows a running step as its operation ended, and leaves the result to the flow', () => {
    const running: Step[] = [
      { id: 'send', state: 'running', detail: 'PENDING', operationId: '7' },
      { id: 'readBack', state: 'waiting' },
    ];
    const done = followPending(running, undefined, [{ id: '7', status: 'SUCCESSFUL' }]);
    expect(done).toEqual({ steps: [{ id: 'send', state: 'done', detail: 'SUCCESSFUL', operationId: '7' }, running[1]], result: undefined });
    const failed = followPending(running, undefined, [{ id: '7', status: 'FAILED', failureReason: 'No space left on device' }]);
    expect(failed.steps[0]).toMatchObject({ state: 'failed', detail: 'No space left on device' });
    expect(failed.result).toBeUndefined();
    // More libraries may follow the one whose send ended.
    const libraries: Step[] = [{ id: 'libraries', state: 'running', detail: 'acme-meter: PENDING', operationId: '8' }];
    expect(followPending(libraries, undefined, [{ id: '8', status: 'SUCCESSFUL' }]).steps).toEqual(libraries);
  });

  it("says why the server refused a step, not only that it did", async () => {
    const { steps } = fakeSteps();
    // What the platform's client throws: no Error.
    steps.upload = () => Promise.reject({ res: { status: 403 }, data: { error: 'security/Forbidden', message: 'Access is denied' } });
    const { result, last } = await run(steps, input());
    expect(result).toEqual({ kind: 'stopped', reason: 'Access is denied' });
    expect(last.find(s => s.id === 'send')).toMatchObject({ state: 'failed', detail: 'Access is denied' });
  });

  it('stops on a problem without changing anything', async () => {
    const { steps, calls } = fakeSteps();
    const { result } = await run(steps, input({ problems: ['service name in use'] }));
    expect(result).toEqual({ kind: 'stopped', reason: 'service name in use' });
    expect(calls).toEqual([]);
  });

  it('changes nothing when the user cancels', async () => {
    const { steps, calls } = fakeSteps({ confirm: false });
    const { result } = await run(steps, input({ measurementChanges: [{ device: 'Pump01', from: 'flow' }] }));
    expect(result).toEqual({ kind: 'cancelled' });
    expect(calls).toEqual(['confirm measurements']);
  });

  it('changes nothing when the user cancels the declaration', async () => {
    const { steps, calls } = fakeSteps({ supported: [], confirm: false });
    const { result } = await run(steps, input());
    expect(result).toEqual({ kind: 'cancelled' });
    expect(calls).toEqual(['declare tedge-dot-opcua-pump', 'confirm block']);
  });
});
