// When of an alarm or event: each choice keeps its condition for a choice back, until an edit.
import type { Config } from '../generated/config-builder';
import { parseToml } from '../generated/config-builder';
import { connectionAlarms, connectionWhen, ownConditionText, withConnectionWhen } from './connection-alarm';
import { mergePoint } from './libraries';
import { type AlarmSpec, type Condition, type EventSpec, type HeldWhen, alarmsOf, eventsOf, withAlarmOp, withAlarms, withEventOp, withEvents } from './point-meta';
import { ChoiceMemories, ChoiceMemory } from './switch-memory';

type Op = Condition['op'];
const OPS: Op[] = ['true', 'above', 'below', 'equals', 'not_equals'];
/** Each way to write a condition, with what else a `when` can hold. */
const WHENS: unknown[] = [
  undefined,
  { above: 80 },
  { above: 80, hysteresis: 2 },
  { above: 80, below: 10, hysteresis: 2 },
  { below: 10, note: 'x' },
  { equals: 5 },
  { equals: ['a', 'b'], above: 3 },
  { not_equals: [1, 2], equals: 7, hysteresis: 1 },
  { equals: true },
];

/** An alarm or event edited through its file, as a card does it: what is shown is read back each time. */
function card(kind: 'alarm' | 'event', library: Config | undefined, own: Config) {
  const merged = (point: Config) => (library ? mergePoint(library, point) : point);
  const memory = new ChoiceMemory<HeldWhen>();
  let point = own;
  return {
    point: () => point,
    inForce: () => merged(point)['meta']?.[kind],
    op: (): Op | 'change' => (kind === 'alarm' ? alarmsOf(merged(point))[0].when.op : (eventsOf(merged(point))[0].when?.op ?? 'change')),
    choose: (op: Op | 'change') => {
      point =
        kind === 'alarm'
          ? withAlarms(point, alarmsOf(merged(point)).map(a => withAlarmOp(a, op as Op, memory)), library)
          : withEvents(point, eventsOf(merged(point)).map(e => withEventOp(e, op, memory)), library);
    },
    edit: (change: Partial<AlarmSpec & EventSpec>) => {
      point =
        kind === 'alarm'
          ? withAlarms(point, alarmsOf(merged(point)).map(a => ({ ...a, ...change }) as AlarmSpec), library)
          : withEvents(point, eventsOf(merged(point)).map(e => ({ ...e, ...change }) as EventSpec), library);
    },
  };
}

describe('When, there and back', () => {
  const kinds = ['alarm', 'event'] as const;

  it.each(kinds.flatMap(kind => ['own', 'library'].flatMap(of => WHENS.map(when => ({ kind, of, when, name: `${kind} of the ${of}: ${JSON.stringify(when)}` })))))(
    'gives the file back: $name',
    ({ kind, of, when }) => {
      const declared: Config = { id: 'temp', meta: { [kind]: { type: 'hot', ...(when === undefined ? {} : { when }) } } };
      const choices = kind === 'alarm' ? OPS : [...OPS, 'change' as const];
      for (const there of choices) {
        for (const further of choices) {
          const c = of === 'own' ? card(kind, undefined, declared) : card(kind, declared, { id: 'temp' });
          const start = c.op();
          const before = c.point();
          c.choose(there);
          const first = c.inForce();
          c.choose(further);
          c.choose(there);
          expect(c.inForce()).toEqual(first);
          c.choose(further);
          c.choose(start);
          expect(c.point()).toEqual(before);
          expect(c.op()).toBe(start);
        }
      }
    }
  );

  it('keeps the two limits of a library alarm over Below and back', () => {
    const library = { id: 'temp', meta: { alarm: { when: { above: 80, below: 10, hysteresis: 2 } } } };
    const c = card('alarm', library, { id: 'temp' });
    c.choose('below');
    expect(c.inForce()).toEqual([{ when: { below: 10, hysteresis: 2 } }]);
    c.edit({ severity: 'minor' }); // nothing of the condition
    c.choose('above');
    expect(c.point()).toEqual({ id: 'temp', meta: { alarm: { severity: 'minor' } } });
  });

  it.each(kinds)('goes on with a limit that was typed: %s', kind => {
    const c = card(kind, undefined, { id: 'temp', meta: { [kind]: { when: { above: 80, below: 10, hysteresis: 2 } } } });
    c.choose('below');
    c.edit({ when: { op: 'below', value: 12, hysteresis: 2 } });
    c.choose('above');
    expect(c.inForce()).toEqual({ when: { above: 12, hysteresis: 2 } });
    c.choose('below');
    expect(c.inForce()).toEqual({ when: { below: 12, hysteresis: 2 } });
  });

  it('is kept for each entry, which moves up when one before it goes', () => {
    const memories = new ChoiceMemories<string>();
    expect(memories.at(1).turn('a', 'A', 'b', () => 'B')).toBe('B');
    expect(memories.at(0).recall('a', 'B')).toBeUndefined();
    memories.remove(0);
    expect(memories.at(0).recall('a', 'B')).toBe('A');
    expect(memories.at(0).recall('a', 'C')).toBeUndefined();
    memories.remove(0);
    expect(memories.at(0).recall('a', 'B')).toBeUndefined();
  });

  it('brings a condition of its own back to a connection alarm', () => {
    for (const [meta, text] of [
      ['{ equals = ["degraded", "disconnected"] }', 'Equals degraded, disconnected'],
      ['{ above = 1, note = "x" }', 'Above 1. Also set: note'],
      ['{ abve = 1 }', 'Not valid'],
    ]) {
      const config = parseToml(`[connector]\nprotocol = "modbus"\n[[device]]\nname = "plc"\nmeta = { alarm = { type = "down", repeat_max = "12h", when = ${meta} } }\n`);
      const first = config['device'][0].meta;
      const memory = new ChoiceMemory<HeldWhen>();
      const shown = () => connectionAlarms(config, 0, undefined)[0];
      const write = (alarm: AlarmSpec) => (config['device'][0] = withAlarms(config['device'][0], [alarm]));
      expect(ownConditionText(shown(), memory)).toBe(text);
      write(withConnectionWhen(shown(), 'degraded', memory));
      expect(config['device'][0].meta.alarm).toEqual({ type: 'down', repeat_max: '12h', when: { equals: 'degraded' } });
      expect(ownConditionText(shown(), memory)).toBe(text); // still on offer
      write(withConnectionWhen(shown(), 'not_connected', memory));
      expect(config['device'][0].meta.alarm).toEqual({ type: 'down', repeat_max: '12h' });
      write(withConnectionWhen(shown(), 'other', memory));
      expect(config['device'][0].meta).toEqual(first);
      expect(connectionWhen(shown())).toBe('other');
      // Once the condition is another one, there is nothing to go back to.
      write(withConnectionWhen(shown(), 'degraded', memory));
      write({ ...shown(), when: { op: 'equals', values: ['disconnected'] } });
      expect(ownConditionText(shown(), memory)).toBeUndefined();
    }
  });
});
