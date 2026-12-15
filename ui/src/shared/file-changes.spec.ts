import { parseToml } from '../generated/config-builder';
import { changedKeys, deviceBefore, fileChanges, installedOf, newKinds, versionChanges } from './file-changes';
import { deviceRows } from './points-model';

const FILE = `# The pump skid
[connector]
protocol = "opcua"
poll_interval = "2s"

[[device]]
name = "Pump01"
protocol_address = { endpoint = "opc.tcp://10.20.4.20:4840/", user = "operator", password = "old-secret" }

[[device.point]]
id = "flow"
datatype = "float64"
unit = "l/min"
address = { node_id = "ns=2;s=Flow" }
meta = { measurement = { series = "flow" } }

[[device.point]]
id = "bearingTemperature"
datatype = "float64"
unit = "K"
address = { node_id = "ns=2;s=Bearing" }

[[device]]
name = "Pump02"
protocol_address = { endpoint = "opc.tcp://10.20.4.21:4840/" }

[[device.point]]
id = "flow"
datatype = "float64"
address = { node_id = "ns=2;s=Flow" }
`;
const BEARING = 'address = { node_id = "ns=2;s=Bearing" }\n';
const ALARM = 'meta = { alarm = { type = "bearingHot", severity = "critical", when = { above = 80, hysteresis = 2 } } }\n';
const edit = (...pairs: [string, string][]) =>
  pairs.reduce((text, [from, to]) => {
    expect(text).toContain(from);
    return text.replace(from, to);
  }, FILE);

describe('fileChanges', () => {
  it('finds none in equal texts', () => {
    expect(fileChanges(FILE, FILE)).toEqual([]);
  });

  it('lists a point with the alarm it got', () => {
    expect(fileChanges(FILE, edit([BEARING, BEARING + ALARM]))).toEqual([
      {
        id: '0/point/1',
        place: 'point',
        state: 'changed',
        title: 'Pump01 · bearingTemperature',
        details: ['Alarm bearingHot added: above 80, hysteresis 2, severity Critical'],
        device: 0,
        point: 1,
      },
    ]);
  });

  it('counts a point once, however many of its keys differ', () => {
    const changes = fileChanges(FILE, edit(['unit = "K"', 'unit = "°C"'], [BEARING, BEARING + ALARM]));
    expect(changes).toHaveLength(1);
    expect(changes[0].details).toEqual(['Unit °C, was K', 'Alarm bearingHot added: above 80, hysteresis 2, severity Critical']);
  });

  it('counts neighbouring points as two', () => {
    const changes = fileChanges(FILE, edit(['unit = "l/min"', 'unit = "m3/h"'], ['unit = "K"', 'unit = "°C"']));
    expect(changes.map(c => c.title)).toEqual(['Pump01 · flow', 'Pump01 · bearingTemperature']);
  });

  it('says what a renamed point was called, and keeps it one change', () => {
    const [change, ...rest] = fileChanges(FILE, edit(['id = "bearingTemperature"', 'id = "bearing"']));
    expect(rest).toEqual([]);
    expect(change).toMatchObject({ title: 'Pump01 · bearing', state: 'changed', details: ['Renamed, was bearingTemperature'] });
  });

  it('takes a point with another id and another address as deleted and added', () => {
    const changes = fileChanges(FILE, edit(['id = "bearingTemperature"', 'id = "runHours"'], ['"ns=2;s=Bearing"', '"ns=2;s=RunHours"']));
    expect(changes.map(c => [c.title, c.state, c.details[0]])).toEqual([
      ['Pump01 · runHours', 'added', 'Added: float64, K'],
      ['Pump01 · bearingTemperature', 'removed', 'Deleted'],
    ]);
    expect(changes[1].point).toBeUndefined();
  });

  it('names the address, the series and the interval as the form shows them', () => {
    const changes = fileChanges(
      FILE,
      edit(['"ns=2;s=Flow" }\nmeta = { measurement = { series = "flow" } }', '"ns=2;s=Flow2" }\nmeta = { measurement = { series = "flowRate" } }\nsubscribe = false\npoll_interval = "5s"'])
    );
    expect(changes[0].details).toEqual(['Address ns=2;s=Flow2, was ns=2;s=Flow', 'Series flowRate, was flow', 'Cyclic read', 'Cyclic read rate 5 s']);
  });

  it('says when a measurement goes and comes', () => {
    const off = edit([BEARING, `${BEARING}meta = { measurement = false }\n`]);
    expect(fileChanges(FILE, off)[0].details).toEqual(['Measurement removed']);
    expect(fileChanges(off, FILE)[0].details).toEqual(['Measurement added']);
  });

  it('says what of an alarm changed', () => {
    const with80 = edit([BEARING, BEARING + ALARM]);
    expect(fileChanges(with80, with80.replace('above = 80', 'above = 90'))[0].details).toEqual(['Alarm bearingHot: above 90, hysteresis 2']);
    expect(fileChanges(with80, FILE)[0].details).toEqual(['Alarm bearingHot removed']);
  });

  it('keeps an alarm whose default type follows the renamed point', () => {
    const was = edit([BEARING, `${BEARING}meta = { alarm = { severity = "minor" } }\n`]);
    expect(fileChanges(was, was.replace('id = "bearingTemperature"', 'id = "bearing"'))[0].details).toEqual(['Renamed, was bearingTemperature']);
  });

  it('shows no secret', () => {
    const changes = fileChanges(FILE, edit(['old-secret', 'new-secret']));
    expect(changes).toEqual([expect.objectContaining({ title: 'Pump01 · Device settings', place: 'settings', device: 0, details: ['Password changed'] })]);
    expect(JSON.stringify(changes)).not.toContain('secret');
  });

  it('keeps settings and points of a device apart', () => {
    const changes = fileChanges(FILE, edit(['user = "operator"', 'user = "pump"'], ['unit = "K"', 'unit = "°C"']));
    expect(changes.map(c => [c.title, c.details])).toEqual([
      ['Pump01 · Device settings', ['User pump, was operator']],
      ['Pump01 · bearingTemperature', ['Unit °C, was K']],
    ]);
  });

  it('counts a new device once, with its points', () => {
    const added = `${FILE}\n[[device]]\nname = "Pump03"\nprotocol_address = { endpoint = "opc.tcp://10.20.4.22:4840/" }\n\n[[device.point]]\nid = "flow"\naddress = { node_id = "ns=2;s=Flow" }\n`;
    expect(fileChanges(FILE, added)).toEqual([
      { id: '2', place: 'device', state: 'added', title: 'Pump03', details: ['Device added: opc.tcp://10.20.4.22:4840/, 1 point'], device: 2 },
    ]);
    expect(fileChanges(added, FILE)).toEqual([expect.objectContaining({ place: 'device', state: 'removed', title: 'Pump03', details: ['Device deleted with 1 point'] })]);
  });

  it('names the libraries an added device gets points from', () => {
    const added = (rest: string) =>
      fileChanges(FILE, `${FILE}\n[[device]]\nname = "Pump09"\nprotocol_address = { endpoint = "opc.tcp://10.0.0.9:4840/" }\npoints_from = ["pump-v2"]\n${rest}`)[0].details;
    expect(added('')).toEqual(['Device added: opc.tcp://10.0.0.9:4840/, points from pump-v2']);
    expect(added('[[device.point]]\nid = "level"\n')).toEqual(['Device added: opc.tcp://10.0.0.9:4840/, 1 point, more from pump-v2']);
  });

  it('keeps a renamed device one change, its points without one', () => {
    const changes = fileChanges(FILE, edit(['name = "Pump02"', 'name = "Pump2"']));
    expect(changes).toEqual([expect.objectContaining({ title: 'Pump2 · Device settings', details: ['Renamed, was Pump02'] })]);
  });

  it('lists the connector settings', () => {
    const changes = fileChanges(FILE, edit(['poll_interval = "2s"', 'poll_interval = "5s"']));
    expect(changes).toEqual([expect.objectContaining({ place: 'file', title: 'Connector settings', details: ['Cyclic read rate 5 s, was 2 s'] })]);
  });

  it('is one change for a comment only', () => {
    expect(fileChanges(FILE, edit(['# The pump skid', '# Pump skid 2']))).toEqual([
      expect.objectContaining({ place: 'text', details: ['Only comments or the layout differ'] }),
    ]);
  });

  it('is one change for a text that cannot be read', () => {
    expect(fileChanges(FILE, `${FILE}[[`)).toEqual([expect.objectContaining({ place: 'text', details: ['Not readable yet, see Changes'] })]);
  });

  it('is one change for a new file', () => {
    expect(fileChanges('', FILE)).toEqual([expect.objectContaining({ place: 'file', state: 'added', title: 'New file', details: ['2 devices, 3 points'] })]);
  });

  it('lists the points and settings of a library', () => {
    const library = '[library]\nprotocol = "modbus"\nversion = "1"\n\n[[point]]\nid = "voltage"\ndatatype = "float32"\naddress = { table = "input", address = 0 }\n';
    const changes = fileChanges(library, library.replace('version = "1"', 'version = "2"').replace('address = 0', 'address = 2'));
    expect(changes.map(c => [c.title, c.details])).toEqual([
      ['Library settings', ['Version 2, was 1']],
      ['voltage', ['Address input 2, was input 0']],
    ]);
    expect(changedKeys(changes, undefined)).toEqual(new Set(['own:0']));
  });
});

describe('the marks in the form', () => {
  it('compare with content that can be read', () => {
    expect(installedOf(FILE, [])).toEqual({ config: parseToml(FILE), changes: [] });
    expect(installedOf('', [])).toBeUndefined();
    expect(installedOf('[device', [])).toBeUndefined();
  });

  it('marks the points the list names, per device', () => {
    const changes = fileChanges(FILE, edit([BEARING, BEARING + ALARM]));
    expect(changedKeys(changes, 0)).toEqual(new Set(['own:1']));
    expect(changedKeys(changes, 1)).toEqual(new Set());
  });

  it('finds the device a device was', () => {
    const now = parseToml(edit(['name = "Pump02"', 'name = "Pump2"']));
    expect(deviceBefore(parseToml(FILE), now, 1)).toBe(1);
    now['device'].push({ name: 'Pump03', protocol_address: { endpoint: 'opc.tcp://10.20.4.22:4840/' } });
    expect(deviceBefore(parseToml(FILE), now, 2)).toBeUndefined();
  });

  const rows = (text: string) => deviceRows(parseToml(text), 0, undefined);
  const kindsAt = (text: string, index: number, installed = FILE) => newKinds(rows(text)[index], rows(installed), rows(text));

  it('is New for an alarm that is not installed, until it is', () => {
    const text = edit([BEARING, BEARING + ALARM]);
    expect(kindsAt(text, 1)).toEqual({ kinds: new Set(['alarm']), alarms: new Set(['bearingHot']), events: new Set() });
    expect(kindsAt(text, 1, text)).toEqual({ kinds: new Set(), alarms: new Set(), events: new Set() });
  });

  it('is New only for the second alarm', () => {
    const one = edit([BEARING, BEARING + ALARM]);
    const two = edit([BEARING, `${BEARING}meta = { alarm = [{ type = "bearingHot", when = { above = 80 } }, { type = "bearingWarm", when = { above = 60 } }] }\n`]);
    expect(kindsAt(two, 1, one)).toEqual({ kinds: new Set(), alarms: new Set(['bearingWarm']), events: new Set() });
  });

  it('is not New for what a renamed point had', () => {
    const was = edit([BEARING, `${BEARING}meta = { alarm = { severity = "minor" } }\n`]);
    expect(kindsAt(was.replace('id = "bearingTemperature"', 'id = "bearing"'), 1, was)).toEqual({ kinds: new Set(), alarms: new Set(), events: new Set() });
  });

  it('is New for every kind of a new point, also at the address of another', () => {
    const text = edit([BEARING, `${BEARING}\n[[device.point]]\nid = "bearing2"\ndatatype = "float64"\n${BEARING}`]);
    expect(kindsAt(text, 2).kinds).toEqual(new Set(['measurement']));
  });
});

describe('versionChanges', () => {
  const earlier = { text: FILE };

  it('lists what changed since the version before, in the words of the changes', () => {
    const { changes, note } = versionChanges(edit(['unit = "l/min"', 'unit = "m³/h"']), earlier);
    expect(note).toBeUndefined();
    expect(changes).toEqual([expect.objectContaining({ title: 'Pump01 · flow', details: ['Unit m³/h, was l/min'] })]);
  });

  it('says when there is nothing to list', () => {
    expect(versionChanges(FILE, earlier)).toEqual({ changes: [], note: 'Same as the version before' });
    expect(versionChanges(FILE, undefined)).toEqual({ changes: [], note: 'Oldest version kept' });
    expect(versionChanges(edit(['# The pump skid', '# Pump skid 2']), earlier).note).toBe('Only comments or the layout differ');
  });

  it('says why two versions are not compared', () => {
    expect(versionChanges(undefined, earlier).note).toBe('Not readable');
    expect(versionChanges(FILE, { text: undefined }).note).toBe('The version before is not readable');
    expect(versionChanges(`${FILE}[[`, earlier).note).toBe('Not compared: a syntax error in this version or the one before');
    expect(versionChanges(FILE, { text: `${FILE}[[` }).note).toBe('Not compared: a syntax error in this version or the one before');
  });

  it("never shows a changed password's value", () => {
    const { changes } = versionChanges(edit(['old-secret', 'new-secret']), earlier);
    expect(JSON.stringify(changes)).not.toMatch(/old-secret|new-secret/);
    expect(changes).toHaveLength(1);
  });
});
