// What the point drawer writes for a point that overrides a library's: what is in force is the
// library's point with the own one merged over it, so leaving a key out never switches anything off.
import type { Config } from '../generated/config-builder';
import { fileChanges, versionChanges } from './file-changes';
import { type PointContext, libraryValue, measurementNamesInForce } from './in-force';
import { LibraryCatalog, mergePoint } from './libraries';
import {
  type AlarmSpec,
  type CardKind,
  alarmsOf,
  alsoText,
  eventsOf,
  kindsFromSamples,
  kindsOf,
  parameterCard,
  publishesSamples,
  samplesByDefault,
  withAlarms,
  withCard,
  withEvents,
  withMeasurement,
  withOp,
  withParameter,
} from './point-meta';
import { SwitchMemory, switched } from './switch-memory';

const LIBRARY_POINT: Config = { id: 'temp', datatype: 'float32', unit: '°C', address: { node_id: 'ns=2;s=Temp' } };
const withMeta = (point: Config, meta: Config | undefined): Config => (meta && Object.keys(meta).length ? { ...point, meta } : point);
const own = (meta?: Config): Config => withMeta({ id: 'temp' }, meta);
const library = (meta?: Config, rest: Config = {}): Config => withMeta({ ...LIBRARY_POINT, ...rest }, meta);
const merged = (lib: Config | undefined, point: Config) => (lib ? mergePoint(lib, point) : mergePoint({ ...LIBRARY_POINT, id: 'temp' }, point));

/** For each card: what a file holds for none, on and off. Each way to say on or off counts. */
const VALUES: Record<CardKind, { on: unknown[]; off: unknown[] }> = {
  measurement: { on: [true, { type: 'c8y_Temperature', series: 'T' }], off: [false] },
  alarm: {
    on: [{ type: 'hot', when: { above: 80 } }, [{ when: { above: 80 } }], [{ type: 'hot', when: { above: 80 } }, { type: 'cold', when: { below: 5 } }]],
    off: [false, []],
  },
  event: { on: [{}, { text: 'Changed', every: true }, [{ type: 'a' }, { type: 'b' }]], off: [false, []] },
  parameter: { on: [true, 'pump', { group: ['control', 'service'], title: 'Temperature' }], off: [false] },
};
const KINDS = Object.keys(VALUES) as CardKind[];

describe('the cards of a point that overrides a library point', () => {
  const states = (kind: CardKind) => [undefined, ...VALUES[kind].on, ...VALUES[kind].off];
  const cases = KINDS.flatMap(kind =>
    ['read', 'read_write'].flatMap(access =>
      states(kind).flatMap(lib =>
        states(kind).map(mine => ({ kind, access, lib, mine, name: `${kind}, ${access}, library ${JSON.stringify(lib)}, own ${JSON.stringify(mine)}` }))
      )
    )
  );

  it.each(cases)('switches to what it says and back to the first file: $name', ({ kind, access, lib, mine }) => {
    const base = library(lib === undefined ? undefined : { [kind]: lib, owner: 'line 3' }, { access });
    const first = own(mine === undefined ? undefined : { [kind]: mine, note: 'mine' });
    const isOn = (point: Config) => kindsOf(merged(base, point)).includes(kind);
    const start = isOn(first);

    const memory = new SwitchMemory();
    const turned = withCard(first, kind, !start, base, memory);
    expect(isOn(turned)).toBe(!start);
    const back = withCard(turned, kind, start, base, memory);
    expect(back).toEqual(first);
    // And once more: each position keeps what it had.
    expect(withCard(back, kind, !start, base, memory)).toEqual(turned);
    // Without a memory, such as in a drawer opened again, the switch still does what it says.
    expect(isOn(withCard(turned, kind, start, base))).toBe(start);
    // Switching off stops the samples an alarm, event or parameter asks for, which `[]` wouldn't.
    if (start && kind !== 'measurement' && access === 'read') {
      expect(publishesSamples(merged(base, turned))).toBe(false);
    }
  });

  it('writes nothing where the library gives the result', () => {
    for (const kind of KINDS) {
      for (const on of VALUES[kind].on) {
        expect(withCard(own({ [kind]: false }), kind, true, library({ [kind]: on }))).toEqual(own());
      }
      expect(withCard(own({ [kind]: VALUES[kind].on[0] }), kind, false, library({ [kind]: false }))).toEqual(own());
    }
  });

  it('says true where the library says false, and false where it has one', () => {
    expect(withCard(own(), 'measurement', true, library({ measurement: false }))).toEqual(own({ measurement: true }));
    expect(withCard(own(), 'parameter', true, library({ parameter: false }, { access: 'read_write' }))).toEqual(own({ parameter: true }));
    for (const kind of KINDS) {
      expect(withCard(own(), kind, false, library({ [kind]: VALUES[kind].on[0] }))).toEqual(own({ [kind]: false }));
    }
  });

  it('reads the access of the library', () => {
    expect(withCard(own(), 'parameter', false, library({}, { access: 'read_write' }))).toEqual(own({ parameter: false }));
    const method = library({}, { access: 'call_method' });
    expect(withParameter(own(), { on: true }, method)).toEqual(own());
  });
});

describe('Enabled and Publish samples over a library point', () => {
  const SWITCH: (boolean | undefined)[] = [undefined, true, false];
  const context = (lib: Config, point: Config): PointContext => ({ config: {}, device: 0, point, libraryPoint: lib, library: 'lib' });
  const metas: (Config | undefined)[] = [undefined, { alarm: { when: { above: 80 } } }, { alarm: false }];

  it('switches Enabled', () => {
    for (const lib of SWITCH) {
      for (const mine of SWITCH) {
        const base = library(undefined, lib === undefined ? {} : { enabled: lib });
        const first: Config = mine === undefined ? own() : { ...own(), enabled: mine };
        const fallback = libraryValue(context(base, first), '/enabled')?.value !== false;
        const shown = (point: Config) => point['enabled'] ?? fallback;
        const inForce = (point: Config) => merged(base, point)['enabled'] !== false;
        const set = (value: unknown): Config => (value === undefined ? own() : { ...own(), enabled: value });
        expect(shown(first)).toBe(inForce(first));
        const memory = new SwitchMemory();
        const turned = set(switched(first['enabled'], !shown(first), fallback, memory));
        expect(inForce(turned)).toBe(!inForce(first));
        expect(set(switched(turned['enabled'], shown(first), fallback, memory))).toEqual(first);
      }
    }
  });

  it('switches Publish samples', () => {
    for (const lib of SWITCH) {
      for (const mine of SWITCH) {
        for (const libraryMeta of metas) {
          for (const access of ['read', 'READ_WRITE']) {
            for (const meta of metas) {
              const base = library(libraryMeta, { access, ...(lib === undefined ? {} : { sample: lib }) });
              const set = (value: unknown): Config => (value === undefined ? own(meta) : { ...own(meta), sample: value });
              const first = set(mine);
              const fallback = samplesByDefault(first, base);
              const inForce = (point: Config) => publishesSamples(merged(base, point));
              expect(first['sample'] ?? fallback).toBe(inForce(first));
              const memory = new SwitchMemory();
              const turned = set(switched(first['sample'], !inForce(first), fallback, memory));
              expect(inForce(turned)).toBe(!inForce(first));
              expect(set(switched(turned['sample'], inForce(first), fallback, memory))).toEqual(first);
            }
          }
        }
      }
    }
  });

  it('writes false for off where the point publishes by itself', () => {
    expect(switched(undefined, false, true, new SwitchMemory())).toBe(false);
    expect(switched(undefined, true, false, new SwitchMemory())).toBe(true);
    // A method or a measurement needs no samples.
    expect(kindsFromSamples(library({ alarm: {}, event: {} }, { access: 'read_write', sample: false }))).toEqual(['alarm', 'event', 'parameter']);
    expect(kindsFromSamples(library())).toEqual([]);
  });
});

describe('what an edit writes over a library point', () => {
  it('writes only the names that differ', () => {
    const base = library({ measurement: { type: 'c8y_Temperature', fragment: 'c8y_T', series: 'T' } });
    const named = withMeasurement(own(), { on: true, series: 'T2' }, base);
    expect(named).toEqual(own({ measurement: { series: 'T2' } }));
    // A name typed as the library has it, or cleared, is the library's.
    expect(withMeasurement(named, { on: true, series: 'T' }, base)).toEqual(own());
    expect(withMeasurement(named, { on: true, type: 'c8y_Temperature' }, base)).toEqual(own());
    const off = library({ measurement: false });
    const typed = withMeasurement(own({ measurement: true }), { on: true, type: 'x' }, off);
    expect(typed).toEqual(own({ measurement: { type: 'x' } }));
    expect(withMeasurement(typed, { on: true }, off)).toEqual(own({ measurement: true }));
  });

  it('writes only the options that differ', () => {
    const base = library({ parameter: { set: ['a', 'b'], key: 'speed', title: 'Speed' } });
    const keyed = withParameter(own(), { on: true, key: 'rate' }, base);
    expect(keyed).toEqual(own({ parameter: { key: 'rate' } }));
    expect(parameterCard(merged(base, keyed))).toMatchObject({ on: true, set: ['a', 'b'], key: 'rate' });
    expect(withParameter(keyed, { on: true, set: ['a', 'b'], key: 'speed' }, base)).toEqual(own());
    // A bare set name is replaced by a table, so it goes along.
    const bare = library({ parameter: 'pump' });
    expect(withParameter(own(), { on: true, key: 'rate' }, bare)).toEqual(own({ parameter: { set: 'pump', key: 'rate' } }));
    expect(withParameter(own({ parameter: { set: 'pump', key: 'rate' } }), { on: true, set: 'pump' }, bare)).toEqual(own());
  });

  it("writes the library's set name where it was in force before the edit, and only there", () => {
    const base = library({ parameter: 'setx' });
    const change = (point: Config, options: Omit<Parameters<typeof withParameter>[1], 'on'>) => {
      const shown = parameterCard(merged(base, point));
      return withParameter(point, { on: true, set: shown.set, group: shown.group, key: shown.key, fragment: shown.fragment, ...options }, base);
    };
    const keyed = own({ parameter: { key: 'k', min: 0 } }); // a table replaces the library's name: no set
    expect(parameterCard(merged(base, keyed)).set).toBeUndefined();
    expect(change(keyed, { group: 'control' })).toEqual(own({ parameter: { key: 'k', min: 0, group: 'control' } }));
    expect(change(keyed, { key: undefined })).toEqual(own({ parameter: { min: 0 } }));
    const named = change(keyed, { set: 'setx' });
    expect(named).toEqual(own({ parameter: { key: 'k', min: 0, set: 'setx' } }));
    expect(change(named, { group: 'control' })).toEqual(own({ parameter: { key: 'k', min: 0, set: 'setx', group: 'control' } }));
    expect(change(named, { set: undefined })).toEqual(keyed);
    // In force without a key of the point: it goes along, and nothing is written for it alone.
    expect(change(own(), { group: 'control' })).toEqual(own({ parameter: { set: 'setx', group: 'control' } }));
    expect(change(own({ parameter: { set: 'setx', group: 'control' } }), { group: undefined })).toEqual(own());
    // `true` hides the name, too. Typed there, it is the library's again.
    expect(change(own({ parameter: true }), { group: 'control' })).toEqual(own({ parameter: { group: 'control' } }));
    expect(change(own({ parameter: { group: 'control' } }), { group: undefined })).toEqual(own({ parameter: true }));
    expect(change(own({ parameter: true }), { set: 'setx' })).toEqual(own());
    // Another name of the point's.
    expect(change(own({ parameter: 'sety' }), { group: 'control' })).toEqual(own({ parameter: { set: 'sety', group: 'control' } }));
    expect(change(own({ parameter: 'sety' }), { set: undefined })).toEqual(own());
    expect(change(own(), { set: 'sety' })).toEqual(own({ parameter: { set: 'sety' } }));
  });

  const edit = (base: Config, point: Config, change: (alarms: AlarmSpec[]) => AlarmSpec[]) => {
    const wanted = change(alarmsOf(merged(base, point)));
    const next = withAlarms(point, wanted, base);
    const plain = (specs: AlarmSpec[]) => specs.map(({ problem, warning, ...spec }) => spec);
    expect(plain(alarmsOf(merged(base, next)))).toEqual(plain(wanted));
    return next;
  };

  it('writes a table with what differs, and a list where a table cannot say it', () => {
    const base = library({ alarm: { type: 'hot', severity: 'minor', when: { above: 80, hysteresis: 2 }, after: '1m' } });
    expect(edit(base, own(), ([a]) => [{ ...a, severity: 'major' }])).toEqual(own({ alarm: { severity: 'major' } }));
    expect(edit(base, own(), ([a]) => [{ ...a, when: { ...a.when, value: 90 } as AlarmSpec['when'] }])).toEqual(own({ alarm: { when: { above: 90 } } }));
    // Back to what the library has: nothing.
    expect(edit(base, own({ alarm: { severity: 'major' } }), ([a]) => [{ ...a, severity: 'minor' }])).toEqual(own());
    // A key taken away, and another operator, which takes one away.
    const withoutType = edit(base, own(), ([a]) => [{ ...a, type: undefined }].map(({ type, ...rest }) => rest));
    expect(withoutType).toEqual(own({ alarm: [{ severity: 'minor', when: { above: 80, hysteresis: 2 }, after: '1m' }] }));
    expect(edit(base, own(), ([a]) => [{ ...a, when: withOp(a.when, 'below') }])).toEqual(
      own({ alarm: [{ type: 'hot', severity: 'minor', when: { below: 80, hysteresis: 2 }, after: '1m' }] })
    );
    // Another alarm: the list replaces the library's, so it has both.
    const two = edit(base, own(), alarms => [...alarms, { type: 'cold', when: { op: 'below', value: 5 } }]);
    expect(two['meta'].alarm).toHaveLength(2);
    // One left of them: again what differs from the library.
    expect(edit(base, two, alarms => alarms.slice(0, 1))).toEqual(own());
    expect(edit(base, two, alarms => alarms.slice(1))).toEqual(own({ alarm: [{ type: 'cold', when: { below: 5 } }] }));
    expect(edit(library({ alarm: [{ type: 'a' }, { type: 'b' }] }), own(), alarms => alarms.slice(1))).toEqual(own({ alarm: { type: 'b' } }));
    expect(edit(base, own({ alarm: { severity: 'major' } }), alarms => alarms)).toEqual(own({ alarm: { severity: 'major' } }));
  });

  it('keeps every sample of an event in a table, where the connectors read it', () => {
    const base = library({ event: { type: 'e', text: 'x' } });
    const next = withEvents(own(), [{ ...eventsOf(merged(base, own()))[0], every: true }], base);
    expect(next).toEqual(own({ event: { every: true } }));
    expect(merged(base, next)['meta'].event).toEqual({ type: 'e', text: 'x', every: true });
  });
});

describe('the rest of a condition', () => {
  const band = { op: 'above', value: 80, hysteresis: 2, extra: { below: 10, note: 'x' } } as const;

  it('stays while the operator stays, and names the second limit', () => {
    expect(withOp(band, 'above')).toBe(band);
    expect(alsoText(band)).toBe('Also below 10. Also set: note');
    expect(alsoText({ op: 'above', value: 80, hysteresis: 2 })).toBeUndefined();
    expect(alsoText({ op: 'equals', values: [1], extra: { above: 80, hysteresis: 2, not_equals: [2, 3] } })).toBe('Also above 80, not equals 2, 3');
  });

  it('gives way to another operator, which takes its own value from it', () => {
    expect(withOp(band, 'below')).toEqual({ op: 'below', value: 10, hysteresis: 2, extra: { note: 'x' } });
    expect(withOp(band, 'equals')).toEqual({ op: 'equals', values: [80], extra: { below: 10, note: 'x', hysteresis: 2 } });
    expect(withOp({ op: 'equals', values: [5], extra: { above: 80, hysteresis: 2 } }, 'above')).toEqual({ op: 'above', value: 80, hysteresis: 2 });
    expect(withOp({ op: 'equals', values: [5], extra: { not_equals: [7, 8] } }, 'not_equals')).toEqual({ op: 'not_equals', values: [7, 8] });
    expect(withOp(band, 'true')).toEqual({ op: 'true' });
  });
});

describe('the library value of an empty field', () => {
  const base = library({ measurement: { type: 'c8y_T' } }, { transform: { multiplier: 0.1, offset: 5 }, access: 'read_write' });
  const at = (point: Config, path: string) => libraryValue({ config: {}, device: 0, point, libraryPoint: base, library: 'lib' }, path);

  it('is what the point gets, with its library', () => {
    expect(at(own(), '/unit')).toEqual({ value: '°C', source: 'library', library: 'lib' });
    expect(at({ ...own(), transform: { offset: 1 } }, '/transform/multiplier')?.value).toBe(0.1);
    expect(at(own(), '/name')).toBeUndefined();
    expect(at(own(), '/transform')).toBeUndefined();
  });

  it('leaves out the address when the point has one of its own', () => {
    expect(at(own(), '/address/node_id')?.value).toBe('ns=2;s=Temp');
    expect(at({ ...own(), address: { index: 1 } }, '/address/node_id')).toBeUndefined();
  });

  it('shows the names of the library where the own table is empty or on again', () => {
    const names = (point: Config) => measurementNamesInForce({ config: { connector: { protocol: 'opcua' } }, device: 0, point, libraryPoint: base, library: 'lib' });
    expect(names(own({ measurement: { series: 's' } }))).toMatchObject({ type: { value: 'c8y_T', source: 'library' }, series: { value: 's', source: 'point' } });
    expect(names(own({ measurement: true })).type).toMatchObject({ value: 'opcua', source: 'default' });
  });
});

describe('the changes of an override', () => {
  const file = (meta: string) => `[connector]
protocol = "opcua"

[[device]]
name = "Line1"
points_from = ["lib"]

[[device.point]]
id = "temp"
${meta}
`;
  const details = (before: string, after: string) => fileChanges(file(before), file(after)).flatMap(c => c.details);

  it('say what is set here, not what the point becomes', () => {
    expect(details('', 'meta.alarm = false')).toEqual(['Alarm off']);
    expect(details('meta.alarm = false', '')).toEqual(['Alarm as in the library']);
    expect(details('', 'meta.measurement = false')).toEqual(['Measurement off']);
    expect(details('', 'meta.parameter = true')).toEqual(['Parameter on']);
    expect(details('', 'meta.alarm = { severity = "minor", when = { above = 90 } }')).toEqual(['Alarm: severity minor, above 90']);
    expect(details('meta.measurement = { series = "a" }', 'meta.measurement = { series = "b" }')).toEqual(['Series b, was a']);
    expect(details('', 'meta.alarm = [{ type = "cold", when = { below = 5 } }]')).toEqual(['Alarm cold added: below 5, severity Major']);
    expect(details('', 'address = { node_id = "ns=2;s=T" }')).toEqual(['Address ns=2;s=T']);
    expect(fileChanges(file('').replace(/\n\[\[device\.point\]\]\nid = "temp"\n\n/, ''), file('meta.event = false')).flatMap(c => c.details)).toEqual(['Override added', 'Event off']);
  });

  it('say the same of one with an address of its own, when the libraries are known', () => {
    const named = (name: string, id: string) => ({ protocol: 'opcua', name, source: 'repository' as const, config: { library: { protocol: 'opcua' }, point: [{ ...LIBRARY_POINT, id }] } });
    const catalog = new LibraryCatalog([named('lib', 'temp')]);
    const known = (before: string, after: string, of = catalog) => fileChanges(file(before), file(after), of).flatMap(c => c.details);
    const at = 'address = { node_id = "ns=2;s=Temp", index = 2 }\n';
    expect(known(at, `${at}meta = { alarm = false }`)).toEqual(['Alarm off']);
    expect(known(`${at}meta = { alarm = false }`, at)).toEqual(['Alarm as in the library']);
    expect(known(at, `${at}meta = { alarm = { severity = "minor" } }`)).toEqual(['Alarm: severity minor']);
    // Also while the address comes or goes.
    expect(known('', `${at}meta.alarm = false`)).toEqual(['Address ns=2;s=Temp[2]', 'Alarm off']);
    expect(known(`${at}unit = "K"`, 'unit = "K"')).toEqual(['Address as in the library']);
    const none = file('').replace(/\n\[\[device\.point\]\]\nid = "temp"\n\n/, '');
    expect(fileChanges(none, file(`${at}meta.event = false`), catalog).flatMap(c => c.details)).toEqual(['Override added', 'Address ns=2;s=Temp[2]', 'Event off']);
    // A point of the device's own, which no library has, stays one.
    const other = new LibraryCatalog([named('lib', 'other')]);
    expect(known(at, `${at}meta = { alarm = { severity = "minor" } }`, other)).toEqual(['Alarm temp_alarm added: while true, severity Minor']);
    // Each catalog has its own answer.
    expect(known(at, `${at}meta = { alarm = { severity = "minor" } }`)).toEqual(['Alarm: severity minor']);
    expect(versionChanges(file(`${at}meta = { alarm = false }`), { text: file(at) }, catalog).changes.flatMap(c => c.details)).toEqual(['Alarm off']);
  });
});
