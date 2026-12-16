import { type Config, parseToml } from '../generated/config-builder';
import { checkFile } from './file-checks';
import { Findings } from './findings';
import { LibraryCatalog } from './libraries';

const connector = (rest = '') => `[connector]\nprotocol = "opcua"\nservice_name = "tedge-dot-x"\noutput = "group"\n${rest}\n`;
const device = (name: string, rest = '', points: [string, string?][] = [['a'], ['b']]) =>
  `[[device]]\nname = "${name}"\nprotocol_address = { endpoint = "opc.tcp://127.0.0.1:4840" }\n${rest}\n${points
    .map(([id, extra = '']) => `[[device.point]]\nid = "${id}"\n${extra.includes('datatype') ? '' : 'datatype = "float64"\n'}address = { node_id = "ns=2;s=${id}" }\n${extra}\n`)
    .join('\n')}`;
const run = (text: string, catalog = new LibraryCatalog([])) => {
  const r = checkFile('connector', text, { catalog });
  return { fields: r.fields.map(f => [f.path, f.message]), warnings: r.warnings.map(f => [f.path, f.message]) };
};
const MEAN = 'grouping = { aggregate = "mean", every = "10s" }';
const OVERWRITE = 'the values overwrite each other';
const REFUSED = 'not possible with aggregates';

describe('two points with the same series', () => {
  it('overwrite each other: a warning where the series is named', () => {
    expect(run(connector() + device('M', 'measurement = { series = "T" }'))).toEqual({
      fields: [],
      warnings: [['/device/0/measurement/series', `"a" and "b" get the same series "T": ${OVERWRITE}`]],
    });
    expect(run(connector('measurement = { series = "T" }') + device('M') + device('N')).warnings).toEqual([
      ['/connector/measurement/series', `"a" and "b" get the same series "T": ${OVERWRITE}`],
    ]);
    expect(run(connector() + device('M', '', [['a'], ['b', 'meta.measurement.series = "a"']])).warnings).toEqual([
      ['/device/0/point/1/meta/measurement/series', `Same series "a" as "a": ${OVERWRITE}`],
    ]);
  });

  it('are refused when one of them is aggregated', () => {
    expect(run(connector() + device('M', 'measurement = { series = "T" }', [['a'], ['b', MEAN]]))).toEqual({
      fields: [['/device/0/measurement/series', `"a" and "b" get the same series "T": ${REFUSED}`]],
      warnings: [],
    });
    // The names of a list of aggregates: temp_mean is also another point's id.
    const list = 'grouping = { aggregate = ["mean", "max"], every = "10s" }';
    expect(run(connector() + device('M', '', [['temp', list], ['temp_mean']])).fields).toEqual([
      ['/device/0/point/1/meta/measurement/series', `Same series "temp_mean" as "temp": ${REFUSED}`],
    ]);
    expect(run(connector() + device('M', '', [['temp', 'grouping = { aggregate = "mean", every = "10s" }'], ['temp_mean']]))).toEqual({ fields: [], warnings: [] });
    // The connectors count a text, too, although no measurement comes from it.
    expect(run(connector() + device('M', 'measurement = { series = "T" }', [['a', MEAN], ['b', 'datatype = "string"']])).fields).toHaveLength(1);
  });

  it('are fine with another type or fragment, in single output, on two devices, or when only one is sent', () => {
    const fine = { fields: [], warnings: [] };
    expect(run(connector() + device('M', 'measurement = { series = "T" }', [['a'], ['b', 'meta.measurement.fragment = "other"']]))).toEqual(fine);
    expect(run(connector().replace('output = "group"\n', '') + device('M', '', [['a', 'meta.measurement.series = "T"'], ['b', 'meta.measurement.series = "T"']]))).toEqual(fine);
    expect(run(connector() + device('M', '', [['a']]) + device('N', '', [['a']]))).toEqual(fine);
    for (const other of ['meta.measurement = false', 'enabled = false', 'datatype = "string"', 'mode = "raw"\naccess = "read"']) {
      expect(run(connector() + device('M', 'measurement = { series = "T" }', [['a'], ['b', other]]))).toEqual(fine);
    }
    expect(run(connector() + device('M', 'enabled = false\nmeasurement = { series = "T" }', [['a', MEAN], ['b']]))).toEqual(fine);
  });

  it('say so once for the device, as an error whatever the order of the points', () => {
    const orders: [string, string?][][] = [
      [['a'], ['b'], ['c', MEAN]],
      [['c', MEAN], ['a'], ['b']],
      [['a'], ['c', MEAN], ['b']],
    ];
    for (const points of orders) {
      const found = run(connector() + device('M', 'measurement = { series = "T" }', points));
      expect(found.fields.map(([path]) => path)).toEqual(['/device/0/measurement/series']);
      expect(found.fields[0][1]).toContain(REFUSED);
      expect(found.warnings).toEqual([]);
    }
  });

  it('come from a library: at the point that patches it, else where the device names it, and only as a warning while one is not known', () => {
    const config: Config = parseToml(
      `[library]\nprotocol = "opcua"\n${['a', 'b'].map(id => `[[point]]\nid = "${id}"\ndatatype = "float64"\naddress = { node_id = "ns=2;s=${id}" }\nmeta.measurement.series = "T"\n${MEAN}\n`).join('')}`
    );
    const catalog = new LibraryCatalog([{ protocol: 'opcua', name: 'pump', source: 'repository', config }]);
    const uses = (refs: string, points: [string, string?][] = []) => connector() + device('M', `points_from = [${refs}]`, points);
    expect(run(uses('"pump"'), catalog).fields).toEqual([['/device/0/points_from', `point "b" of "pump" has the same series "T" as "a": ${REFUSED}`]]);
    const patched = `${connector()}${device('M', 'points_from = ["pump"]', [])}[[device.point]]\nid = "b"\nunit = "x"\n`;
    expect(run(patched, catalog).fields).toEqual([['/device/0/point/0/meta/measurement/series', `Same series "T" as "a": ${REFUSED}`]]);
    const unsure = checkFile('connector', uses('"pump", "other"'), { catalog, unknownLibrariesAsWarnings: true });
    expect(unsure.fields).toEqual([]);
    expect(unsure.warnings.map(w => w.message)).toContain(`point "b" of "pump" has the same series "T" as "a": ${REFUSED}`);
  });
});

describe('problems and warnings at one place', () => {
  const at = (message: string, path = '/x') => ({ path, label: path, message });

  it('keep the problem, whatever came first', () => {
    for (const order of [
      [true, false],
      [false, true],
    ]) {
      const found = new Findings();
      order.forEach(blocks => found.add(blocks, at(blocks ? 'problem' : 'warning')));
      expect([found.fields, found.warnings]).toEqual([[at('problem')], []]);
    }
  });

  it('keep the first of two, both kinds of warning, and what another place says', () => {
    const found = new Findings();
    found.add(false, at('first'));
    found.add(false, at('second'));
    found.add(false, at('of another kind'), '/x', 'kind');
    found.add(true, at('of a library'), '/x library');
    expect(found.fields).toEqual([at('of a library')]);
    expect(found.warnings).toEqual([at('first'), at('of another kind')]);
    found.add(true, at('problem'));
    expect(found.warnings).toEqual([]);
  });

  // Device "known" has a problem at the connector's table. With a library that isn't known, the
  // same is a warning of device "unsure", which the order of the devices must not let win.
  const unsure = device('unsure', 'points_from = ["other"]');
  const orders = (known: string) => [known + unsure, unsure + known];

  it('tell a missing duration in both orders of the devices', () => {
    for (const devices of orders(device('known'))) {
      const r = checkFile('connector', connector('grouping = { by = "sample" }') + devices, { catalog: new LibraryCatalog([]), unknownLibrariesAsWarnings: true });
      expect(r.fields.map(f => [f.path, f.message])).toEqual([['/connector/grouping/every', 'Duration needed, such as 1m']]);
      expect(r.warnings.filter(w => w.path.startsWith('/connector'))).toEqual([]);
    }
  });

  it('tell aggregates with a report policy in both orders of the devices', () => {
    for (const devices of orders(device('known'))) {
      const r = checkFile('connector', connector(`${MEAN}\nreport = { debounce = "5s" }`) + devices, { catalog: new LibraryCatalog([]), unknownLibrariesAsWarnings: true });
      expect(r.fields.map(f => f.path)).toEqual(['/connector/report/debounce']);
      expect(r.warnings.filter(w => w.path.startsWith('/connector'))).toEqual([]);
    }
  });

  it('tell aggregates with a Heartbeat that another device raises, in both orders', () => {
    // M takes the connector's Heartbeat below its own At most every; N has aggregates with it.
    const raises = device('M', 'report = { min_interval = "10s" }');
    const refused = device('N', MEAN);
    const from = connector('report = { max_interval = "5s" }');
    for (const devices of [raises + refused, refused + raises]) {
      const r = checkFile('connector', from + devices, { catalog: new LibraryCatalog([]) });
      expect(r.fields).toHaveLength(1);
      expect(r.warnings).toHaveLength(1);
    }
    // At the same path: the Heartbeat of a point that has aggregates, too, and one that only raises it.
    const own = (aggregate: string) => `${connector('report = { min_interval = "10s" }')}${device('M', '', [['a', `report = { max_interval = "5s" }\n${aggregate}`]])}`;
    expect(run(own('')).warnings.map(([path]) => path)).toEqual(['/device/0/point/0/report/max_interval']);
    expect(run(own(MEAN))).toEqual({ fields: [['/device/0/point/0/report/max_interval', 'Not with aggregates, which need every reading']], warnings: [] });
    // And at the device's table, which one point raises first and another can't have.
    for (const points of [[['a'], ['b', MEAN]], [['b', MEAN], ['a']]] as [string, string?][][]) {
      const both = run(connector('report = { min_interval = "10s" }') + device('M', 'report = { max_interval = "5s" }', points.map(([id, g]) => (g ? [id, g] : [id]))));
      expect(both.fields).toHaveLength(1);
    }
  });
});
