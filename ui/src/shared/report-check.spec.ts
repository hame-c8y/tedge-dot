import { parseToml } from '../generated/config-builder';
import { checkFile } from './file-checks';
import { groupingInForce, reportInForce } from './in-force';
import { LibraryCatalog } from './libraries';
import { contextOf } from './point-views';
import { deviceRows } from './points-model';
import { aggregateConflict, raisedHeartbeat, reportNames } from './report-check';

const file = (connector = '', device = '', point = '') => `[connector]
protocol = "opcua"
service_name = "tedge-dot-x"
output = "group"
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
const MEAN = 'grouping = { aggregate = "mean", every = "10s" }';
const NOT_WITH_AGGREGATES = 'Not with aggregates, which need every reading';
const TOO_SHORT = 'Must be longer than At most every';
const POINT = '/device/0/point/0';

const library = (point: string) =>
  new LibraryCatalog([{ protocol: 'opcua', name: 'pump', source: 'repository', config: parseToml(`[library]\nprotocol = "opcua"\n${['b', 'c'].map(id => `[[point]]\nid = "${id}"\ndatatype = "float64"\naddress = { node_id = "ns=2;s=${id}" }\n${point}\n`).join('')}`) }]);
const run = (text: string, catalog?: LibraryCatalog) => {
  const r = checkFile('connector', text, { catalog });
  return { fields: r.fields.map(f => [f.path, f.message]), warnings: r.warnings.map(f => [f.path, f.message]) };
};

describe('aggregates with a report policy', () => {
  it('are a problem at the level that sets the later value', () => {
    expect(run(file('', '', `${MEAN}\nreport = { min_interval = "10s" }`)).fields).toEqual([[`${POINT}/report/min_interval`, NOT_WITH_AGGREGATES]]);
    expect(run(file('', 'report = { min_interval = "10s" }', MEAN)).fields).toEqual([[`${POINT}/grouping/aggregate`, 'Not with At most every from the device']]);
    expect(run(file('report = { max_interval = "30m" }', MEAN)).fields).toEqual([['/device/0/grouping/aggregate', 'Not with Heartbeat from the connector']]);
    expect(run(file(MEAN, 'report = { min_interval = "10s" }')).fields).toEqual([['/device/0/report/min_interval', NOT_WITH_AGGREGATES]]);
    expect(run(file(MEAN, '', 'report = { deadband = "2%" }')).fields).toEqual([[`${POINT}/report/deadband`, NOT_WITH_AGGREGATES]]);
    expect(run(file('report = { on_change = true, max_interval = "30m" }', '', 'batch = { group_by = "sample", aggregate = "mean", every = "10s" }')).fields).toEqual([
      [`${POINT}/batch/aggregate`, 'Not with On change and Heartbeat from the connector'],
    ]);
  });

  it('are reported once, however many points have them', () => {
    const points = ['x', 'y', 'z'].map(id => `[[device.point]]\nid = "${id}"\ndatatype = "float64"\naddress = { node_id = "ns=2;s=${id}" }\n`).join('');
    expect(run(`${file(`${MEAN}\nreport = { debounce = "5s" }`)}\n${points}`).fields).toEqual([['/connector/report/debounce', NOT_WITH_AGGREGATES]]);
  });

  it('are fine when every report value is off, another policy is in force or the point is raised on every sample', () => {
    for (const point of [
      `${MEAN}\nreport = { on_change = false, deadband = 0, min_interval = "0", max_interval = "0s", debounce = "0" }`,
      `${MEAN}\nreport = { on_change = false, deadband = "0%", max_interval = "0", debounce = "0", min_interval = "0" }`,
      'grouping = { by = "time" }',
      `${MEAN}\nmeta = { event = { every = true } }`,
      `${MEAN}\nenabled = false`,
    ]) {
      expect(run(file('report = { on_change = true, deadband = 1, min_interval = "5s", max_interval = "30m", debounce = "1s" }', '', point)).fields).toEqual([]);
    }
    expect(run(file(`${MEAN}\nreport = { max_interval = "30m" }`, 'enabled = false')).fields).toEqual([]);
    // Every interval without aggregates goes with a report policy.
    expect(run(file('report = { max_interval = "30m" }', '', 'grouping = { by = "sample", every = "10s" }')).fields).toEqual([]);
  });

  it('of a library\'s points are named at the device, or shown at the point that patches them', () => {
    const own = (text: string) => file('report = { max_interval = "30m" }', 'points_from = ["pump"]', '') + text;
    expect(run(own(''), library(MEAN)).fields).toEqual([['/device/0/points_from', 'point "b" (and 1 more) of "pump" has aggregates: not with Heartbeat from the connector']]);
    expect(run(own('[[device.point]]\nid = "b"\nunit = "bar"\n[[device.point]]\nid = "c"\nenabled = false\n'), library(MEAN)).fields).toEqual([
      ['/device/0/point/1/grouping/aggregate', 'Not with Heartbeat from the connector'],
    ]);
    expect(run(own('[[device.point]]\nid = "b"\nreport = { max_interval = "0" }\n[[device.point]]\nid = "c"\ngrouping = { by = "time" }\n'), library(MEAN)).fields).toEqual([]);
    expect(run(file('', 'points_from = ["pump"]'), library(`${MEAN}\nreport = { deadband = 1 }`)).fields).toEqual([['/device/0/points_from', 'point "b" (and 1 more) of "pump" has aggregates: not with its Deadband']]);
  });

  it('are only a warning in a library, and while a library of the device is not known', () => {
    const r = checkFile('library', `[library]\nprotocol = "opcua"\n[[point]]\nid = "b"\ndatatype = "float64"\naddress = { node_id = "ns=2;s=b" }\n${MEAN}\nreport = { deadband = 1 }\n`);
    expect(r.fields).toEqual([]);
    expect(r.warnings.map(f => [f.path, f.message])).toEqual([['/point/0/report/deadband', NOT_WITH_AGGREGATES]]);
    const unknown = run(file('report = { max_interval = "30m" }', 'points_from = ["gone"]', MEAN));
    expect(unknown.fields).toEqual([]);
    expect(unknown.warnings).toContainEqual([`${POINT}/grouping/aggregate`, 'Not with Heartbeat from the connector']);
  });
});

describe('a Heartbeat that is not longer than At most every', () => {
  const BOTH = 'report = { min_interval = "10s", max_interval = "10s" }';

  it('is a problem in one table, also at a switched off point, which the connectors read too', () => {
    expect(run(file(BOTH)).fields).toEqual([['/connector/report/max_interval', TOO_SHORT]]);
    expect(run(file('', BOTH)).fields).toEqual([['/device/0/report/max_interval', TOO_SHORT]]);
    expect(run(file('', '', BOTH)).fields).toEqual([[`${POINT}/report/max_interval`, TOO_SHORT]]);
    expect(run(file('', '', `${BOTH}\nenabled = false`)).fields).toEqual([[`${POINT}/report/max_interval`, TOO_SHORT]]);
    expect(run(file('', `${BOTH}\nenabled = false`)).fields).toEqual([]);
    expect(checkFile('library', `[library]\nprotocol = "opcua"\n[[point]]\nid = "b"\ndatatype = "float64"\naddress = { node_id = "ns=2;s=b" }\n${BOTH}\n`).fields.map(f => f.path)).toEqual(['/point/0/report/max_interval']);
  });

  it('is fine when longer, or when either is off', () => {
    for (const report of ['min_interval = "10s", max_interval = "11s"', 'min_interval = "10s", max_interval = "0"', 'min_interval = "0", max_interval = "10s"']) {
      expect(run(file('', '', `report = { ${report} }`))).toEqual({ fields: [], warnings: [] });
    }
  });

  it('is only a warning when it comes from two levels: tedge-dot accepts that and raises it', () => {
    // library.rs, report_tables_are_validated_where_they_are: this very file resolves.
    const merged = run(file('report = { max_interval = "30m" }', '', 'report = { min_interval = "1h" }'));
    expect(merged.fields).toEqual([]);
    expect(merged.warnings).toEqual([[`${POINT}/report/min_interval`, 'Heartbeat (30 min) is not longer than At most every (1 h): tedge-dot uses 2 h']]);
    expect(run(file('report = { min_interval = "1h" }', 'report = { max_interval = "30m" }')).warnings.map(w => w[0])).toEqual(['/device/0/report/max_interval']);
    expect(run(file('report = { min_interval = "1h" }', 'report = { max_interval = "30m" }', 'report = { max_interval = "2h" }'))).toEqual({ fields: [], warnings: [] });
  });
});

describe('what the Transmit fields say', () => {
  const inForce = (text: string) => {
    const config = parseToml(text);
    const ctx = contextOf(config, 0, deviceRows(config, 0, undefined)[0]);
    return { report: reportInForce(ctx), grouping: groupingInForce(ctx) };
  };

  it('names what is still on under aggregates', () => {
    const { report, grouping } = inForce(file('report = { deadband = 1, min_interval = "5s", max_interval = "30m" }', '', MEAN));
    const conflict = aggregateConflict(report, grouping)!;
    expect(reportNames(conflict.keys)).toBe('Deadband, At most every and Heartbeat');
    expect(conflict.later).toEqual({ path: 'grouping/aggregate', source: 'point' });
  });

  it('gives the Heartbeat that tedge-dot uses', () => {
    expect(raisedHeartbeat(inForce(file('report = { max_interval = "30m" }', '', 'report = { min_interval = "1h" }')).report)).toBe('2 h');
    expect(raisedHeartbeat(inForce(file('report = { max_interval = "2h" }', '', 'report = { min_interval = "1h" }')).report)).toBeUndefined();
  });
});
