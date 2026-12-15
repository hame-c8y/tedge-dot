import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getAt, parseToml, setAt, type Config } from '../generated/config-builder';
import {
  addDevice,
  addPoint,
  commentLines,
  newLibrary,
  removeDevice,
  removeLibraryPoint,
  removePoint,
  switchProtocol,
} from './form-model';
import { emitLibraryToml, sameConfig, writeKeepingLayout } from './toml-write';
import { validateConnectorFile } from './validation';

const repo = join(__dirname, '..', '..', '..');
const read = (...path: string[]) => readFileSync(join(repo, ...path), 'utf8');
const demo = (name: string) => read('demo', 'config', name);
const packaged = (name: string) => read('packaging', 'config', name);

/** Applies a form edit and checks the written text: same values as the edit, comments kept. */
function edit(text: string, change: (config: Config) => Config, keptComments = commentLines(text)): string {
  const next = change(parseToml(text));
  const written = writeKeepingLayout(text, next);
  expect(written).toBeDefined();
  expect(sameConfig(parseToml(written!), next)).toBe(true);
  expect(commentLines(written!)).toBe(keptComments);
  return written!;
}

const changedLines = (a: string, b: string) => {
  const before = a.split('\n');
  return b.split('\n').filter(l => !before.includes(l));
};

describe('writeKeepingLayout', () => {
  for (const name of ['opcua.toml', 'modbus.toml', 'snmp.toml', 'canbus.toml']) {
    describe(`demo/config/${name}`, () => {
      const text = demo(name);

      it('changes one value in place', () => {
        const written = edit(text, c => setAt(c, '/connector/poll_interval', '7s'));
        expect(changedLines(text, written)).toEqual([expect.stringMatching(/poll_interval\s*=\s*"7s"/)]);
      });

      it('adds and removes a key', () => {
        const added = edit(text, c => setAt(c, '/connector/max_inflight', 8));
        expect(getAt(parseToml(added), '/connector/max_inflight')).toBe(8);
        expect(edit(added, c => setAt(c, '/connector/max_inflight', undefined))).toBe(text);
      });

      it('adds a point to the device', () => {
        const written = edit(text, c => addPoint(c, 0));
        expect(validateConnectorFile(written).syntax).toBeUndefined();
      });

      it('adds a device', () => {
        const written = edit(text, c => addDevice(c));
        expect(parseToml(written)['device']).toHaveLength(2);
      });

      it('changes a value in a point', () => {
        edit(text, c => setAt(c, '/device/0/point/0/unit', 'test-unit'));
      });
    });
  }

  it('removes a point and a device', () => {
    const text = demo('opcua.toml');
    const twoPoints = edit(text, c => addPoint(c, 0));
    const onePointLess = writeKeepingLayout(twoPoints, removePoint(parseToml(twoPoints), 0, 1));
    expect(onePointLess).toBeDefined();
    const twoDevices = edit(text, c => addDevice(c));
    const back = writeKeepingLayout(twoDevices, removeDevice(parseToml(twoDevices), 1));
    expect(back).toBeDefined();
    expect(parseToml(back!)['device']).toHaveLength(1);
  });

  describe('comments around a new key', () => {
    const file = (between: string) =>
      `[connector]\nprotocol = "modbus"\n\n[[device]]\nname = "a"\n${between}[[device.point]]\nid = "t"\ndatatype = "float32"\n\n# the second\n[[device.point]]\nid = "u"\n`;
    const withKeys = (text: string, ...keys: string[]) => edit(text, c => keys.reduce((n, k) => setAt(n, `/device/0/${k}`, '30s'), c));
    const between = (text: string) => text.slice(text.indexOf('name = "a"\n') + 11, text.indexOf('[[device.point]]'));

    it('leaves a comment right above a point with the point', () => {
      const text = file('\n# the first\n# two lines\n');
      expect(between(withKeys(text, 'poll_interval'))).toBe('poll_interval = "30s"\n\n# the first\n# two lines\n');
      expect(withKeys(text, 'poll_interval')).toContain('\n\n# the second\n[[device.point]]\nid = "u"');
      expect(between(withKeys(file('# the first\n'), 'poll_interval'))).toBe('poll_interval = "30s"\n# the first\n');
    });

    it('does so for several keys, and for one after the other', () => {
      const text = file('\n# the first\n');
      const both = 'poll_interval = "30s"\nsampling_interval = "30s"\n\n# the first\n';
      expect(between(withKeys(text, 'poll_interval', 'sampling_interval'))).toBe(both);
      expect(between(withKeys(withKeys(text, 'poll_interval'), 'sampling_interval'))).toBe(both);
    });

    it.each([
      ['no comment', '\n'],
      ["the point's own comment", '\n# the first\n'],
      ["a divider and the point's own comment", '\n# --- Points ---\n\n# the first\n'],
      ["a divider right below the last key and the point's own comment", '# --- Points ---\n\n# the first\n'],
      ['a divider', '\n# --- Points ---\n\n'],
      ['a comment right below the last key', '# about the device\n\n'],
    ])('gives the original text when a key is set and then cleared: %s', (_, lines) => {
      const text = file(lines);
      for (const key of ['poll_interval', 'default_status_mode', 'enabled']) {
        const set = edit(text, c => setAt(c, `/device/0/${key}`, key === 'enabled' ? false : '30s'));
        expect(between(set)).toMatch(new RegExp(`^${key} = `));
        expect(edit(set, c => setAt(c, `/device/0/${key}`, undefined))).toBe(text);
      }
    });

    it('does so at the end of the file', () => {
      const text = `${file('\n')}# the end\n`;
      const set = edit(text, c => setAt(c, '/device/0/point/1/unit', 'rpm'));
      expect(set).toContain('id = "u"\nunit = "rpm"\n# the end\n');
      expect(edit(set, c => setAt(c, '/device/0/point/1/unit', undefined))).toBe(text);
    });

    it('does so for a new key of a point and of the connector', () => {
      const text = file('\n# the first\n');
      const point = edit(text, c => setAt(c, '/device/0/point/0/unit', 'rpm'));
      expect(point).toContain('datatype = "float32"\nunit = "rpm"\n\n# the second\n[[device.point]]');
      const connector = edit('[connector]\nprotocol = "modbus"\n\n# line 1\n[[device]]\nname = "a"\n', c => setAt(c, '/connector/poll_interval', '5s'));
      expect(connector).toBe('[connector]\nprotocol = "modbus"\npoll_interval = "5s"\n\n# line 1\n[[device]]\nname = "a"\n');
    });
  });

  it('adds a new top-level table above the devices, not after the last point', () => {
    const text = [
      '[connector]',
      'protocol = "opcua"',
      '',
      '# The pump on line 3',
      '[[device]]',
      'name = "Pump01"',
      'protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/" }',
      '',
      '  [[device.point]]',
      '  id = "flow"',
      '  datatype = "float64"',
      '  address = { node_id = "ns=2;i=9" }',
      '',
    ].join('\n');
    const written = edit(text, c => setAt(c, '/connection/security_policy', 'None'));
    expect(written).toBe(
      [
        '[connector]',
        'protocol = "opcua"',
        '',
        '[connection]',
        'security_policy = "None"',
        '',
        '# The pump on line 3',
        '[[device]]',
        'name = "Pump01"',
        'protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/" }',
        '',
        '  [[device.point]]',
        '  id = "flow"',
        '  datatype = "float64"',
        '  address = { node_id = "ns=2;i=9" }',
        '',
      ].join('\n')
    );
  });

  it('adds new top-level tables in the builder order, separated from what is above', () => {
    const text = ['[connector]', 'protocol = "opcua"', '[[device]]', 'name = "Pump01"', ''].join('\n');
    const written = edit(text, c => setAt(setAt(c, '/connection/security_mode', 'None'), '/mqtt/port', 1884));
    expect(written).toBe(
      ['[connector]', 'protocol = "opcua"', '', '[mqtt]', 'port = 1884', '', '[connection]', 'security_mode = "None"', '', '[[device]]', 'name = "Pump01"', ''].join(
        '\n'
      )
    );
  });

  it('removes the last point and the last device without leaving an empty list', () => {
    const text = demo('opcua.toml');
    let config = parseToml(text);
    while (config['device'][0]['point']?.length) {
      config = removePoint(config, 0, 0);
    }
    const noPoints = writeKeepingLayout(text, config);
    expect(noPoints).toBeDefined();
    expect(noPoints).not.toMatch(/^\s*point\s*=/m);
    expect(noPoints).not.toMatch(/^\s*\[\[device\.point\]\]/m);
    const noDevices = writeKeepingLayout(text, removeDevice(parseToml(text), 0));
    expect(noDevices).toBeDefined();
    expect(noDevices).not.toMatch(/^\s*device\s*=/m);
    expect(noDevices).not.toMatch(/^\s*\[\[device\]\]/m);
  });

  it('removes the last point of a point library without leaving an empty list', () => {
    const text = emitLibraryToml(newLibrary('modbus'));
    const written = writeKeepingLayout(text, removeLibraryPoint(parseToml(text), 0));
    expect(written).toBeDefined();
    expect(written).not.toMatch(/^\s*point\s*=/m);
    expect(written).not.toMatch(/^\s*\[\[point\]\]/m);
  });

  it('adds the first device to a file without devices', () => {
    const text = packaged('modbus.toml');
    const written = edit(text, c => addDevice(c));
    expect(parseToml(written)['device']).toHaveLength(1);
    expect(written.startsWith(text.trimEnd().split('\n')[0])).toBe(true);
  });

  it('switches the protocol and keeps the comments', () => {
    edit(demo('modbus.toml'), c => switchProtocol(c, 'opcua'));
  });

  it('gives up on text that is not TOML', () => {
    expect(writeKeepingLayout('[connector\n', { connector: { protocol: 'modbus' } })).toBeUndefined();
  });
});

describe('sameConfig', () => {
  it('ignores key order and undefined values', () => {
    expect(sameConfig({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1, d: undefined })).toBe(true);
    expect(sameConfig({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });
});
