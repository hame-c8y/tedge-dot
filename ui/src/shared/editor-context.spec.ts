import { entryRoute, fromTabParams, gatewayTabRoute, isTabOf, newFileRoute, originDevice, pickerOrigin, readEditorContext } from './editor-context';
import { connectorFile, libraryFile } from './naming';

const params = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

describe('editor context', () => {
  it('reads the gateway, and a fixed file only with a gateway', () => {
    expect(readEditorContext('connector', params({}))).toEqual({});
    expect(readEditorContext('connector', params({ gateway: '12345' }))).toEqual({ gatewayId: '12345' });
    expect(readEditorContext('connector', params({ gateway: '12345', file: 'opcua2' }))).toEqual({
      gatewayId: '12345',
      file: connectorFile('opcua2'),
    });
    expect(readEditorContext('connector', params({ file: 'opcua2' }))).toEqual({});
  });

  it('reads a library with its protocol', () => {
    expect(readEditorContext('library', params({ gateway: '7', file: 'opcua-demo-pump', protocol: 'opcua' }))).toEqual({
      gatewayId: '7',
      file: libraryFile('opcua', 'opcua-demo-pump'),
    });
    // Without a valid protocol, a library name is not fixed.
    expect(readEditorContext('library', params({ gateway: '7', file: 'opcua-demo-pump' }))).toEqual({ gatewayId: '7' });
  });

  it('leaves out what is not valid', () => {
    expect(readEditorContext('connector', params({ gateway: '12a' }))).toEqual({});
    expect(readEditorContext('connector', params({ gateway: '../x' }))).toEqual({});
    expect(readEditorContext('connector', params({ gateway: '1', file: '../tedge' }))).toEqual({ gatewayId: '1' });
    expect(readEditorContext('connector', params({ gateway: '1', file: 'points.meter' }))).toEqual({ gatewayId: '1' });
    expect(readEditorContext('connector', params({ gateway: '1', file: 'opcua2.toml' }))).toEqual({ gatewayId: '1' });
  });

  it('builds the routes it reads back', () => {
    const library = libraryFile('modbus', 'meter');
    const route = newFileRoute('library', '42', library);
    expect(route).toEqual({
      commands: ['/ot-connectors', 'new-library'],
      queryParams: { gateway: '42', file: 'meter', protocol: 'modbus' },
    });
    expect(readEditorContext('library', params(route.queryParams))).toEqual({ gatewayId: '42', file: library });
    expect(newFileRoute('connector', '42')).toEqual({ commands: ['/ot-connectors', 'new'], queryParams: { gateway: '42' } });
    expect(entryRoute(9001, '42')).toEqual({ commands: ['/ot-connectors', '9001'], queryParams: { gateway: '42' } });
    expect(gatewayTabRoute('42')).toEqual({ commands: ['/device', '42', 'ot-connectors'], queryParams: {} });
    expect(gatewayTabRoute('42', 'tedge-dot-line1').queryParams).toEqual({ file: 'tedge-dot-line1' });
  });

  it('leads from Create from namespace back to where it was opened', () => {
    const tab = { commands: ['/device', '42', 'ot-connectors'], queryParams: { file: 'tedge-dot-line1' } };
    expect(pickerOrigin(params(fromTabParams('42', 'tedge-dot-line1')))).toEqual(tab);
    expect(pickerOrigin(params(fromTabParams('42', null)))).toEqual({ ...tab, queryParams: {} });
    const page = { commands: ['/ot-connectors'], queryParams: {} };
    expect(pickerOrigin(params(fromTabParams(undefined, 'tedge-dot-line1')))).toEqual(page);
    expect(pickerOrigin(params({ gateway: '../x', file: 'a' }))).toEqual(page);
  });

  it('keeps the device shown on the tab, for the way back to that file only', () => {
    const address = fromTabParams('42', 'tedge-dot-line1', 'Line 2 & 3');
    const from = originDevice(params(address))!;
    expect(from).toEqual({ gatewayId: '42', tabType: 'tedge-dot-line1', device: 'Line 2 & 3' });
    expect(pickerOrigin(params(address)).queryParams).toEqual({ file: 'tedge-dot-line1' });
    expect(isTabOf(from, '/device/42/ot-connectors?file=tedge-dot-line1')).toBe(true);
    expect(isTabOf(from, '/device/42/ot-connectors?file=tedge-dot-line2')).toBe(false);
    expect(isTabOf(from, '/device/42/ot-connectors')).toBe(false);
    expect(isTabOf(from, '/device/421/ot-connectors?file=tedge-dot-line1')).toBe(false);
    expect(isTabOf(from, '/ot-connectors?file=tedge-dot-line1')).toBe(false);
  });

  it('keeps no device without a gateway, a file or a device', () => {
    expect(originDevice(params(fromTabParams('42', 'tedge-dot-line1')))).toBeUndefined();
    expect(fromTabParams('42', null, 'Line2')).toEqual({ gateway: '42' });
    expect(fromTabParams(undefined, 'tedge-dot-line1', 'Line2')).toEqual({});
    expect(originDevice(params({ file: 'tedge-dot-line1', device: 'Line2' }))).toBeUndefined();
  });
});
