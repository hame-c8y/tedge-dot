import { type Config, emitToml, parseToml, setAt } from '../generated/config-builder';
import { checkFile } from './file-checks';
import { inheritedProblem } from './grouping-check';
import { groupingInForce } from './in-force';
import { LibraryCatalog } from './libraries';
import { contextOf } from './point-views';
import { deviceRows } from './points-model';

/** A file with one point and a grouping at each level, as tedge-dot 0.1.0 was run with them. */
const file = (connector = '', device = '', point = '', output = 'group') => `[connector]
protocol = "opcua"
service_name = "tedge-dot-x"
output = "${output}"
${connector}

[[device]]
name = "M"
${device}
protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840" }

[[device.point]]
id = "a"
datatype = "float64"
address = { node_id = "ns=2;s=A" }
${point}
`;
const problems = (text: string, catalog?: LibraryCatalog) => checkFile('connector', text, { catalog }).fields.map(f => [f.path, f.message]);
const EVERY = 'Duration needed, such as 1m';
const WINDOW = 'Duration needed, such as 500ms';

describe('the duration of a grouping', () => {
  it('is complete when any level sets it (files tedge-dot accepts)', () => {
    expect(problems(file('grouping = { by = "sample" }', '', 'grouping = { every = "30s" }'))).toEqual([]);
    expect(problems(file('grouping = { by = "sample" }', 'grouping = { every = "30s" }'))).toEqual([]);
    expect(problems(file('', '', 'grouping = { every = "30s" }'))).toEqual([]);
    expect(problems(file('grouping = { every = "30s" }', '', 'grouping = { aggregate = "mean" }'))).toEqual([]);
  });

  it('is missing where the policy is chosen (files tedge-dot refuses)', () => {
    expect(problems(file('grouping = { by = "sample" }'))).toEqual([['/connector/grouping/every', EVERY]]);
    expect(problems(file('', 'grouping = { by = "sample" }'))).toEqual([['/device/0/grouping/every', EVERY]]);
    expect(problems(file('', '', 'grouping = { by = "frame" }'))).toEqual([['/device/0/point/0/grouping/window', WINDOW]]);
    expect(problems(file('grouping = { by = "frame" }'))).toEqual([['/connector/grouping/window', WINDOW]]);
    expect(problems(file('', '', 'grouping = { aggregate = "mean" }'))).toEqual([['/device/0/point/0/grouping/every', EVERY]]);
  });

  it('is needed in single output, too', () => {
    expect(problems(file('', '', 'grouping = { by = "sample" }', 'single'))).toEqual([['/device/0/point/0/grouping/every', EVERY]]);
    expect(problems(file('grouping = { by = "sample" }', '', '', 'single'))).toEqual([['/connector/grouping/every', EVERY]]);
  });

  it('is reported once, however many points lack it', () => {
    const many = parseToml(file('grouping = { by = "sample" }'));
    const point: Config = many['device'][0].point[0];
    many['device'][0].point = ['a', 'b', 'c'].map(id => ({ ...point, id }));
    many['device'].push({ ...structuredClone(many['device'][0]), name: 'N' });
    expect(problems(emitToml(many))).toEqual([['/connector/grouping/every', EVERY]]);
    many['device'][0].point[0] = { ...point, grouping: { aggregate: 'mean' } };
    many['device'][0].point[1] = { ...point, id: 'b', grouping: { every: '10s' } };
    expect(problems(emitToml(many))).toEqual([
      ['/device/0/point/0/grouping/every', EVERY],
      ['/connector/grouping/every', EVERY],
    ]);
  });

  it('counts for nothing at a switched off device or point', () => {
    expect(problems(file('', 'enabled = false\ngrouping = { by = "sample" }'))).toEqual([]);
    expect(problems(file('', '', 'enabled = false\ngrouping = { by = "sample" }'))).toEqual([]);
  });

  it('is reported under the older name batch where the file uses it', () => {
    expect(problems(file('', '', 'batch = { group_by = "frame" }'))).toEqual([['/device/0/point/0/batch/window', WINDOW]]);
  });

  it('of a library point is the device\'s to set', () => {
    const library = (grouping: string) => ({
      protocol: 'opcua',
      name: 'pump',
      source: 'repository' as const,
      config: parseToml(`[library]\nprotocol = "opcua"\n\n[[point]]\nid = "b"\ndatatype = "float64"\naddress = { node_id = "ns=2;s=B" }\n${grouping}\n`),
    });
    const catalog = new LibraryCatalog([library('grouping = { aggregate = "mean" }')]);
    const uses = (device = '', point = '') => file('', `points_from = ["pump"]\n${device}`, point);
    expect(problems(uses(), catalog)).toEqual([['/device/0/points_from', 'point "b" of "pump" needs grouping.every, such as 1m']]);
    expect(problems(uses('grouping = { every = "1m" }'), catalog)).toEqual([]);
    // Its patch in the file has the field.
    const patch = '\n[[device.point]]\nid = "b"\nunit = "bar"\n';
    expect(problems(uses('', patch), catalog)).toEqual([['/device/0/point/1/grouping/every', EVERY]]);
    expect(problems(uses('', `${patch}grouping = { every = "1m" }\n`), catalog)).toEqual([]);
    // The library itself is a warning: it can be used with a device that sets the duration.
    const checks = checkFile('library', '[library]\nprotocol = "opcua"\n\n[[point]]\nid = "b"\ngrouping = { by = "sample" }\n', { protocol: 'opcua' });
    expect(checks.fields).toEqual([]);
    expect(checks.warnings.map(w => w.path)).toEqual(['/point/0/grouping/every']);
  });

  it('is only a warning while a library of the device is not known', () => {
    const checks = checkFile('connector', file('grouping = { by = "sample" }', 'points_from = ["gone"]'), { catalog: new LibraryCatalog([]), unknownLibrariesAsWarnings: true });
    expect(checks.fields).toEqual([]);
    expect(checks.warnings.map(w => w.path)).toContain('/connector/grouping/every');
  });
});

describe('a grouping table as written', () => {
  it('has durations in range (files tedge-dot refuses)', () => {
    const at = '/device/0/point/0/grouping';
    expect(problems(file('', '', 'grouping = { by = "sample", every = "50ms" }'))).toEqual([[`${at}/every`, 'From 100 ms to 1 h']]);
    expect(problems(file('', '', 'grouping = { by = "sample", every = "2h" }'))).toEqual([[`${at}/every`, 'From 100 ms to 1 h']]);
    expect(problems(file('', '', 'grouping = { by = "frame", window = "2m" }'))).toEqual([[`${at}/window`, 'From 1 ms to 60 s']]);
    expect(problems(file('', '', 'grouping = { by = "sample", every = "100ms" }'))).toEqual([]);
    expect(problems(file('', '', 'grouping = { by = "sample", every = "1h" }'))).toEqual([]);
  });

  it('has no key of another policy', () => {
    expect(problems(file('grouping = { by = "time", every = "1m" }'))).toEqual([['/connector/grouping/every', 'does not apply to by = "time"']]);
    expect(problems(file('grouping = { by = "sample", every = "1m", window = "1s" }'))).toEqual([['/connector/grouping/window', 'does not apply to by = "sample"']]);
    expect(problems(file('', 'grouping = { by = "time", aggregate = "mean" }'))).toEqual([['/device/0/grouping/aggregate', 'does not apply to by = "time"']]);
  });

  it('leaves what is no duration to the schema, once', () => {
    expect(problems(file('grouping = { by = "sample", every = "x" }'))).toEqual([['/connector/grouping/every', 'A number with ms, s, m or h']]);
  });
});

describe('inheritedProblem', () => {
  it('shows a point\'s or device\'s missing duration where another level chose the policy', () => {
    const config = parseToml(file('grouping = { by = "sample" }'));
    const errors = new Map(checkFile('connector', emitToml(config), {}).fields.map(f => [f.path, f.message]));
    const inForce = (c: Config) => groupingInForce(contextOf(c, 0, deviceRows(c, 0, undefined)[0]));
    expect(inheritedProblem(errors, inForce(config), 'every', 0)).toBe(EVERY);
    expect(inheritedProblem(errors, inForce(setAt(config, '/device/0/grouping', { every: '1m' })), 'every', 0)).toBeUndefined();
    expect(inheritedProblem(new Map(), inForce(config), 'every', 0)).toBeUndefined();
  });
});
