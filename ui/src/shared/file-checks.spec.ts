import { parseToml } from '../generated/config-builder';
import { checkFile } from './file-checks';
import { LibraryCatalog, type LibrarySource } from './libraries';

const PUMP = (refs: string) => `[connector]
protocol     = "opcua"
service_name = "tedge-dot-opcua-pump"

[[device]]
name             = "Pump01"
protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/" }
points_from      = ${refs}

  [[device.point]]
  id       = "flow"
  mode     = "typed"
  datatype = "float64"
  address  = { node_id = "ns=2;s=Pump01.Flow" }
`;

const LIBRARY = `[library]
protocol = "modbus"

[[point]]
id = "energy"
`;

const catalog = new LibraryCatalog([{ protocol: 'opcua', name: 'pump-base', source: 'repository' }]);

describe('checkFile', () => {
  it('accepts a known library reference', () => {
    const r = checkFile('connector', PUMP('["pump-base"]'), { catalog });
    expect(r.fields).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('makes an unknown library a problem on the editor page', () => {
    const r = checkFile('connector', PUMP('["acme-v2"]'), { catalog });
    expect(r.fields.map(f => f.message)).toEqual(['no opcua point library is named "acme-v2"']);
    expect(r.warnings).toEqual([]);
  });

  it('makes an unknown library a warning on the tab, but keeps a path a problem', () => {
    const r = checkFile('connector', PUMP('["acme-v2", "/opt/libs/x.toml"]'), { catalog, unknownLibrariesAsWarnings: true });
    expect(r.warnings.map(f => f.message)).toEqual(['no opcua point library is named "acme-v2"']);
    expect(r.fields.map(f => f.message)).toEqual(['"/opt/libs/x.toml" is a path; reference a point library by its name']);
  });

  it('knows a library the gateway manages', () => {
    const withGateway = catalog.with([{ protocol: 'opcua', name: 'acme-v2', source: 'gateway' }]);
    expect(checkFile('connector', PUMP('["acme-v2"]'), { catalog: withGateway }).fields).toEqual([]);
  });

  it('does not check references without a catalog', () => {
    expect(checkFile('connector', PUMP('["acme-v2"]')).fields).toEqual([]);
  });

  it("keeps a library's fixed protocol", () => {
    expect(checkFile('library', LIBRARY, { protocol: 'modbus' }).fields).toEqual([]);
    expect(checkFile('library', LIBRARY, { protocol: 'opcua' }).fields.map(f => f.path)).toEqual(['/library/protocol']);
  });

  describe('alarm and event conditions', () => {
    const library = (points: string) => parseToml(`[library]\nprotocol = "opcua"\n\n${points}`);
    const withBase = new LibraryCatalog([
      {
        protocol: 'opcua',
        name: 'pump-base',
        source: 'repository',
        config: library('[[point]]\nid = "flow"\ndatatype = "float64"\naddress = { node_id = "ns=2;s=Flow" }\nmeta.alarm = { when = { above = "" } }\n'),
      },
    ]);

    it('asks for a missing value and warns of a condition that never holds', () => {
      const text = PUMP('[]').trimEnd() + '\n  meta = { alarm = [{ when = { above = "" } }, { type = "stopped" }] }\n';
      const r = checkFile('connector', text, { catalog });
      expect(r.fields).toEqual([
        { path: '/device/0/point/0/meta/alarm/0/when/above', message: 'Value needed', label: 'device "Pump01" › point "flow" › meta › alarm › 0 › when › above' },
      ]);
      expect(r.warnings.map(w => [w.path, w.message])).toEqual([['/device/0/point/0/meta/alarm/1', 'Never raised: the value is a number']]);
      // Without a catalog, too.
      expect(checkFile('connector', text).fields).toEqual(r.fields);
    });

    it('checks a library, and in a device only what the file itself declares', () => {
      const text = '[library]\nprotocol = "opcua"\n\n[[point]]\nid = "flow"\ndatatype = "float64"\naddress = { node_id = "ns=2;s=Flow" }\nmeta.event = { when = { equals = true } }\n';
      const r = checkFile('library', text);
      expect(r.fields).toEqual([]);
      expect(r.warnings.map(w => w.path)).toEqual(['/point/0/meta/event']);
      expect(checkFile('connector', PUMP('["pump-base"]'), { catalog: withBase }).fields).toEqual([]);
    });

    it("reads a point that patches a library's as the device gets it", () => {
      const patch = PUMP('["pump-base"]').replace(/ {2}mode[^]*$/, '  meta = { event = { when = { equals = true } } }\n');
      const r = checkFile('connector', patch, { catalog: withBase });
      expect(r.fields).toEqual([]);
      expect(r.warnings.map(w => [w.path, w.message])).toEqual([['/device/0/point/0/meta/event', 'Never raised: the value is a number']]);
    });
  });

  it('reports a syntax error', () => {
    const r = checkFile('connector', '[connector', { catalog });
    expect(r.syntax).toBeDefined();
    expect(r.warnings).toEqual([]);
  });
});

describe('LibraryCatalog.with', () => {
  it("lets a gateway's library shadow the repository's and a packaged one", () => {
    const base = new LibraryCatalog([
      { protocol: 'modbus', name: 'meter', source: 'packaged' },
      { protocol: 'modbus', name: 'meter', source: 'repository' },
    ]);
    expect(base.get('modbus', 'meter')?.source).toBe('repository');
    expect(base.with([{ protocol: 'modbus', name: 'meter', source: 'gateway' }]).get('modbus', 'meter')?.source).toBe('gateway');
  });
});

// A point without access is read, unless it patches a library's method point (contract §3.4).
describe("a method's address on a point without access", () => {
  const METHOD = 'address = { object_id = "ns=2;s=Machine", method_id = "ns=2;s=Machine.Fail" }';
  const lib = (points: string) => `[library]\nprotocol = "opcua"\n\n${points}`;
  const known = (name: string, text: string) => ({ protocol: 'opcua', name, source: 'repository' as LibrarySource, config: parseToml(text) });
  const libraries = new LibraryCatalog([
    known('machine', lib(`[[point]]\nid = "fail"\naccess = "call_method"\n${METHOD}\n\n[[point]]\nid = "running"\ndatatype = "bool"\naddress = { node_id = "ns=2;s=Running" }\n`)),
    known('site', lib('[[point]]\nid = "fail"\nname = "Simulate a failure"\n')),
    { protocol: 'opcua', name: 'unread', source: 'gateway' },
  ]);
  const device = (refs: string, id: string) =>
    `[connector]\nprotocol = "opcua"\nservice_name = "tedge-dot-m"\n\n[[device]]\nname = "M1"\nprotocol_address = { endpoint = "opc.tcp://m:4840" }\npoints_from = ${refs}\n\n[[device.point]]\nid = "${id}"\n${METHOD}\n`;
  const check = (refs: string, id: string) => checkFile('connector', device(refs, id), { catalog: libraries, unknownLibrariesAsWarnings: true });
  const problems = ['object_id', 'method_id'].map(key => ({ path: `/device/0/point/0/address/${key}`, message: 'applies only to a call_method point' }));

  it("accepts a patch of a library's method point", () => {
    expect(check('["machine"]', 'fail').fields).toEqual([]);
    expect(check('["machine", "site"]', 'fail').fields).toEqual([]);
  });

  it('refuses a patch of a point that reads a value, and a point of its own', () => {
    expect(check('["machine"]', 'running').fields).toEqual(problems.map(p => expect.objectContaining(p)));
    expect(check('["machine"]', 'reset').fields).toEqual(problems.map(p => expect.objectContaining(p)));
    expect(check('["site"]', 'fail').fields).toEqual(problems.map(p => expect.objectContaining(p)));
    expect(check('["machine"]', 'reset').fields[0].label).toBe('device "M1" › point "reset" › address › object_id');
  });

  it('says nothing while it does not know one of the libraries', () => {
    expect(check('["machine", "unread"]', 'reset').fields).toEqual([]);
    expect(check('["machine", "elsewhere"]', 'reset').fields).toEqual([]);
    expect(checkFile('connector', device('["machine"]', 'reset')).fields).toEqual([]);
  });

  it('reports it once on a device without libraries', () => {
    expect(check('[]', 'reset').fields).toEqual(problems.map(p => expect.objectContaining(p)));
  });

  it('warns in a library, which cannot know the others a device lists', () => {
    const r = checkFile('library', lib(`[[point]]\nid = "fail"\n${METHOD}\n`));
    expect(r.fields).toEqual([]);
    expect(r.warnings).toEqual([{ path: '/point/0/access', message: 'is not set; a method address needs "call_method"', label: 'point "fail" › access' }]);
    expect(checkFile('library', lib(`[[point]]\nid = "fail"\naccess = "call_method"\n${METHOD}\n`)).warnings).toEqual([]);
    expect(checkFile('library', lib(`[[point]]\nid = "fail"\ndatatype = "bool"\n${METHOD}\n`)).warnings).toEqual([]);
  });
});
