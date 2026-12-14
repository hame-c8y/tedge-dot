import type { NamespaceMetadata } from './namespace-file';
import { sameEndpoint, scanChoices, withBrowsedNode } from './namespace-match';

const meta = (endpoint: string, scannedAt: string, extra: Partial<NamespaceMetadata> = {}) =>
  ({ formatVersion: 1, protocol: 'opcua', endpoint, scannedAt, namespaces: [], tool: 'tedge-dot-opcua-scan', nodes: 1, points: 1, truncated: false, scope: { root: 'i=85', include: [], exclude: [], types: [] }, ...extra }) as NamespaceMetadata;

describe('sameEndpoint', () => {
  it('ignores the case of the scheme and host and a trailing slash', () => {
    expect(sameEndpoint('opc.tcp://Pump01:4840/', 'OPC.TCP://pump01:4840')).toBe(true);
    expect(sameEndpoint('opc.tcp://pump01:4840/Path', 'opc.tcp://pump01:4840/path')).toBe(false);
    expect(sameEndpoint('opc.tcp://pump01:4840', undefined)).toBe(false);
  });
});

describe('scanChoices', () => {
  const stored = [
    { id: '1', meta: meta('opc.tcp://10.0.4.21:4840', '2026-12-01T09:00:00Z', { device: 'Pump01' }) },
    { id: '2', meta: meta('opc.tcp://10.0.4.30:4840', '2026-12-10T09:00:00Z', { device: 'Mixer' }) },
    { id: '3', meta: meta('opc.tcp://10.0.4.21:4840', '2026-12-12T09:00:00Z', { device: 'Pump01' }) },
    { id: '4', meta: meta('udp://10.0.4.40:161', '2026-12-13T09:00:00Z', { protocol: 'snmp' }) },
  ];

  it('lists the scans of the endpoint first, newest first, then the others', () => {
    expect(scanChoices(stored, 'opcua', 'opc.tcp://10.0.4.21:4840').map(c => [c.id, c.matches])).toEqual([
      ['3', true],
      ['1', true],
      ['2', false],
    ]);
  });

  it('says when no scan is of the endpoint', () => {
    const choices = scanChoices(stored, 'opcua', 'opc.tcp://10.0.4.22:4840');
    expect(choices.some(c => c.matches)).toBe(false);
    expect(choices.map(c => c.id)).toEqual(['3', '2', '1']);
  });

  it('names a scan by its device', () => {
    expect(scanChoices(stored, 'opcua', undefined)[1]).toMatchObject({ name: 'Mixer', endpoint: 'opc.tcp://10.0.4.30:4840', matches: false });
  });
});

describe('withBrowsedNode', () => {
  const picked = { id: 'Flow', datatype: 'float64', unit: 'l/s', address: { node_id: 'ns=2;s=Pump01.Flow' } };

  it('sets the address and data type, and the unit only when the point has none', () => {
    const config = { device: [{ point: [{ id: 'flow', unit: 'm³/h' }] }] };
    const next = withBrowsedNode(config, '/device/0/point/0', '/device/0/protocol_address/namespaces', picked, ['http://opcfoundation.org/UA/', 'urn:pump']);
    expect(next['device'][0]['point'][0]).toEqual({ id: 'flow', unit: 'm³/h', datatype: 'float64', address: { node_id: 'ns=2;s=Pump01.Flow' } });
  });

  it('writes the address in the numbering of the namespace table, appending a namespace it lacks', () => {
    const config = { device: [{ protocol_address: { namespaces: ['http://opcfoundation.org/UA/', 'urn:other'] }, point: [{ id: 'flow' }] }] };
    const scan = ['http://opcfoundation.org/UA/', 'urn:other-server', 'urn:pump', 'urn:other'];
    const next = withBrowsedNode(config, '/device/0/point/0', '/device/0/protocol_address/namespaces', picked, scan);
    expect(next['device'][0]['protocol_address']['namespaces']).toEqual(['http://opcfoundation.org/UA/', 'urn:other', 'urn:pump']);
    expect(next['device'][0]['point'][0]['address']).toEqual({ node_id: 'ns=2;s=Pump01.Flow' });
    const other = withBrowsedNode(config, '/device/0/point/0', '/device/0/protocol_address/namespaces', { address: { node_id: 'ns=3;i=7' } }, scan);
    expect(other['device'][0]['point'][0]['address']).toEqual({ node_id: 'ns=1;i=7' });
    expect(other['device'][0]['protocol_address']['namespaces']).toHaveLength(2);
  });

  it('leaves the input unchanged', () => {
    const config = Object.freeze({ device: Object.freeze([Object.freeze({ point: Object.freeze([Object.freeze({ id: 'flow' })]) })]) });
    expect(() => withBrowsedNode(config, '/device/0/point/0', '/device/0/protocol_address/namespaces', picked, undefined)).not.toThrow();
  });
});
