import { emitToml, newConfig, parseToml, type Config } from '../generated/config-builder';
import { alarmsOf, eventsOf, kindsOf } from './point-meta';
import { LIST_COLUMNS, type ListRow, canList, exportPointList, leaveOutTaken, listAddress, listTemplate, modbusRegister, parsePointList } from './point-list';
import { validateConnectorFile } from './validation';

/** Cells as a spreadsheet copies them: tab-separated lines. */
const tsv = (...rows: string[][]) => rows.map(row => row.join('\t')).join('\n');
const HEADER = LIST_COLUMNS.map(c => c.header);

const rowsOf = (text: string, protocol = 'modbus') => {
  const parsed = parsePointList(text, protocol);
  expect(parsed.error).toBeUndefined();
  return parsed.rows;
};
const pointsOf = (rows: readonly ListRow[]) => rows.map(row => row.point);
const reasonsOf = (rows: readonly ListRow[]) => rows.map(row => row.reason);

/** The points the editor would hold for a device, as rows of its table. */
const tableRows = (points: readonly Config[]) => points.map(point => ({ point, kinds: kindsOf(point) }));

describe('modbusRegister', () => {
  it('reads five-digit register numbers as manuals write them', () => {
    expect(modbusRegister('40001')).toEqual({ table: 'holding', address: 0 });
    expect(modbusRegister('30001')).toEqual({ table: 'input', address: 0 });
    expect(modbusRegister('10001')).toEqual({ table: 'discrete_input', address: 0 });
    expect(modbusRegister('00001')).toEqual({ table: 'coil', address: 0 });
    expect(modbusRegister('40010')).toEqual({ table: 'holding', address: 9 });
    expect(modbusRegister('49999')).toEqual({ table: 'holding', address: 9998 });
  });

  it('reads six digits with the larger range', () => {
    expect(modbusRegister('400001')).toEqual({ table: 'holding', address: 0 });
    expect(modbusRegister('300010')).toEqual({ table: 'input', address: 9 });
    expect(modbusRegister('100100')).toEqual({ table: 'discrete_input', address: 99 });
    expect(modbusRegister('465536')).toEqual({ table: 'holding', address: 65535 });
  });

  it('refuses what is not a register number', () => {
    for (const text of ['40000', '400000', '465537', '20001', '50001', '4001', '4000001', '4OO12', 'holding 9', '']) {
      expect(modbusRegister(text)).toBeUndefined();
    }
  });
});

// As on screen 8 of the research page: a chiller's register map copied from a spreadsheet.
const CHILLER = tsv(
  HEADER,
  ['supplyTemp', '30001', 'int16', '°C', '0.1', 'measurement', 'read'],
  ['returnTemp', '300002', 'int16', '°C', '0.1', '', ''],
  ['flow', '40001', '', 'm³/h', '', '', ''],
  ['setpoint', '40010', 'float32', '°C', '', 'parameter', ''],
  ['compressorOn', '00001', '', '', '', '', ''],
  ['highPressure', '10001', '', '', '', 'alarm', ''],
  ['mode', 'holding 20', 'uint16', '', '', 'event', ''],
  ['alarmCode', '4OO12', 'uint16', '', '', '', '']
);

const PUMP = tsv(
  ['Point', 'Address', 'Type', 'Unit', 'In Cumulocity', 'Access'],
  ['flow', 'ns=2;s=Pump01.Flow', 'Double', 'm³/h', '', ''],
  ['running', 'ns=2;i=1002', 'Boolean', '', '', ''],
  ['pumpFault', 'ns=2;s=Pump01.PumpFault', 'bool', '', '', ''],
  ['mode', 'ns=2;s=Pump01.Mode', 'String', '', '', ''],
  ['speedSetpoint', 'ns=2;s=Pump01.SpeedSetpoint', 'float64', 'rpm', 'parameter', ''],
  ['serverState', 'i=2259', 'int32', '', 'event', ''],
  ['guid', 'ns=3;g=72962b91-fa75-4ae6-8d28-b404dc7daf63', 'float32', '', '', 'read'],
  ['blob', 'ns=3;b=M/RbKBsRVkePCePcx24oRA==', 'bytes', '', '', '']
);

const SWITCH = tsv(
  ['Point', 'Address', 'Type', 'Unit', 'Scale', 'In Cumulocity', 'Access'],
  ['uptime', '1.3.6.1.2.1.1.3.0', 'uint32', 's', '0.01', '', ''],
  ['name', '.1.3.6.1.2.1.1.5.0', 'string', '', '', '', 'read_write'],
  ['temp', '1.3.6.1.4.1.9.9.13.1.3.1.3.1', 'float32', '°C', '', 'parameter', ''],
  ['wrong', '3.1.2', 'uint32', '', '', '', ''],
  ['wide', '1.40.1', 'uint32', '', '', '', ''],
  ['single', '1', 'uint32', '', '', '', ''],
  ['floatWrite', '1.3.6.1.4.1.9.1', 'float64', '', '', '', 'write'],
  ['raw', '1.3.6.1.4.1.9.2', 'bytes', '', '', '', '']
);

describe('parsePointList: Modbus', () => {
  it('reads cells copied from a spreadsheet', () => {
    const rows = rowsOf(CHILLER);
    expect(rows.map(r => r.line)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect(rows[0]).toEqual({
      line: 2,
      cells: { point: 'supplyTemp', address: '30001', type: 'int16', unit: '°C', scale: '0.1', kind: 'measurement', access: 'read' },
      point: {
        id: 'supplyTemp',
        datatype: 'int16',
        access: 'read',
        unit: '°C',
        address: { table: 'input', address: 0, count: 1 },
        transform: { multiplier: 0.1 },
      },
      kind: 'measurement',
      pasted: '30001',
      warnings: [],
    });
  });

  it('converts register numbers and keeps the number pasted', () => {
    const rows = rowsOf(CHILLER);
    expect(rows.slice(0, 7).map(r => [r.point?.['address'], r.pasted])).toEqual([
      [{ table: 'input', address: 0, count: 1 }, '30001'],
      [{ table: 'input', address: 1, count: 1 }, '300002'],
      [{ table: 'holding', address: 0, count: 1 }, '40001'],
      [{ table: 'holding', address: 9, count: 2 }, '40010'],
      [{ table: 'coil', address: 0, count: 1 }, '00001'],
      [{ table: 'discrete_input', address: 0, count: 1 }, '10001'],
      [{ table: 'holding', address: 20, count: 1 }, undefined],
    ]);
  });

  it('reads a register without a type as uint16, with a warning, and a coil or discrete input as bool', () => {
    const rows = rowsOf(CHILLER);
    const flow = rows.find(r => r.cells['point'] === 'flow')!;
    expect(flow.point).toMatchObject({ datatype: 'uint16', address: { table: 'holding', address: 0, count: 1 } });
    expect(flow.warnings).toEqual(['No type: read as uint16']);
    for (const id of ['compressorOn', 'highPressure']) {
      const row = rows.find(r => r.cells['point'] === id)!;
      expect(row.point?.['datatype']).toBe('bool');
      expect(row.warnings).toEqual([]);
    }
  });

  it('leaves out an address with a letter O for a zero, with the reason', () => {
    const row = rowsOf(CHILLER)[7];
    expect(row).toEqual({
      line: 9,
      cells: { point: 'alarmCode', address: '4OO12', type: 'uint16', unit: '', scale: '', kind: '', access: '' },
      reason: 'Not a register number or table and address',
      warnings: [],
    });
  });

  it('sets each point up as In Cumulocity says, or as suggested', () => {
    const rows = rowsOf(CHILLER);
    expect(rows.slice(0, 7).map(r => [r.cells['point'], r.kind, kindsOf(r.point!)])).toEqual([
      ['supplyTemp', 'measurement', ['measurement']],
      ['returnTemp', undefined, ['measurement']],
      ['flow', undefined, ['measurement']],
      ['setpoint', 'parameter', ['parameter']],
      ['compressorOn', undefined, ['measurement']],
      ['highPressure', 'alarm', ['alarm']],
      ['mode', 'event', ['event']],
    ]);
    expect(rows[3].point).toMatchObject({ access: 'read_write', meta: { measurement: false } });
    expect(alarmsOf(rows[5].point!)).toEqual([{ when: { op: 'true' } }]);
    expect(eventsOf(rows[6].point!)).toEqual([{}]);
  });

  it('reads tables and 0-based addresses as they are', () => {
    const text = tsv(
      ['Point', 'Address', 'Type'],
      ['a', 'holding 9', 'uint16'],
      ['b', 'input 0', 'uint16'],
      ['c', 'coil 12', 'bool'],
      ['d', 'discrete input 0', 'bool'],
      ['e', 'discrete_input 3', ''],
      ['f', 'Holding Register 40001', 'int32'],
      ['g', 'input registers 7', 'float64'],
      ['h', 'holding 65536', 'uint16'],
      ['i', 'register 4', 'uint16'],
      ['j', '12', 'uint16']
    );
    const rows = rowsOf(text);
    expect(rows.slice(0, 7).map(r => r.point?.['address'])).toEqual([
      { table: 'holding', address: 9, count: 1 },
      { table: 'input', address: 0, count: 1 },
      { table: 'coil', address: 12, count: 1 },
      { table: 'discrete_input', address: 0, count: 1 },
      { table: 'discrete_input', address: 3, count: 1 },
      { table: 'holding', address: 40001, count: 2 },
      { table: 'input', address: 7, count: 4 },
    ]);
    expect(rows.some(r => r.pasted)).toBe(false);
    expect(reasonsOf(rows.slice(7))).toEqual(Array(3).fill('Not a register number or table and address'));
  });

  it('counts the registers a type takes', () => {
    const types = ['bool', 'int16', 'uint16', 'int32', 'uint32', 'float32', 'int64', 'uint64', 'float64'];
    const text = tsv(['Point', 'Address', 'Type'], ...types.map((type, i) => [`p${i}`, `holding ${i * 4}`, type]));
    expect(rowsOf(text).map(r => r.point?.['address']['count'])).toEqual([1, 1, 1, 2, 2, 2, 4, 4, 4]);
  });

  it('checks the type', () => {
    const text = tsv(
      ['Point', 'Address', 'Type'],
      ['a', 'holding 0', 'Float32'],
      ['b', 'holding 1', 'real'],
      ['c', 'holding 2', 'string'],
      ['d', 'coil 3', 'uint16'],
      ['e', 'holding 4', 'Double']
    );
    const rows = rowsOf(text);
    expect(rows[0].point?.['datatype']).toBe('float32');
    expect(rows[4].point).toMatchObject({ datatype: 'float64', address: { count: 4 } });
    expect(reasonsOf(rows)).toEqual([undefined, 'Type not valid', 'Type not supported by Modbus', 'Coils and discrete inputs are bool', undefined]);
  });

  it('leaves out a point an earlier row has, with the reason', () => {
    const text = tsv(['Point', 'Address'], ['flow', '40001'], ['level', '40002'], ['flow', '40003']);
    const rows = rowsOf(text);
    expect(rows[0].point?.['address']).toEqual({ table: 'holding', address: 0, count: 1 });
    expect(rows[2]).toMatchObject({ line: 4, reason: 'Same point as line 2' });
    expect(rows[2].point).toBeUndefined();
  });

  it('checks the point', () => {
    const text = tsv(['Point', 'Address'], ['', '40001'], ['supply temp', '40002'], ['a/b', '40003'], ['tank#1', '40004'], ['ok', '']);
    expect(reasonsOf(rowsOf(text))).toEqual(['Point needed', 'Point has a space', 'Point has /, + or #', 'Point has /, + or #', 'Address needed']);
  });

  it('writes Scale as transform.multiplier', () => {
    const text = [
      'Point;Address;Type;Scale',
      'a;40001;int16;0.1',
      'b;40002;int16;0,01',
      'c;40003;int16;-2.5',
      'd;40004;int16;1e-3',
      'e;40005;int16;1,000',
      'f;40006;int16;ten',
      'g;40007;int16;0',
      'h;00001;bool;10',
    ].join('\n');
    const rows = rowsOf(text);
    expect(rows.slice(0, 4).map(r => r.point?.['transform']['multiplier'])).toEqual([0.1, 0.01, -2.5, 0.001]);
    expect(reasonsOf(rows.slice(4, 7))).toEqual(['Scale not clear', 'Scale not a number', "Scale can't be 0"]);
    expect(rows[7].point?.['transform']).toBeUndefined();
    expect(rows[7].warnings).toEqual(['Scale ignored for bool']);
  });

  it('reads Access and checks it against the table', () => {
    const text = tsv(
      ['Point', 'Address', 'Type', 'Access'],
      ['a', '40001', 'uint16', 'read'],
      ['b', '40002', 'uint16', 'write'],
      ['c', '40003', 'uint16', 'Read_Write'],
      ['d', '00004', 'bool', 'R/W'],
      ['e', '30005', 'uint16', 'write'],
      ['f', '10006', 'bool', 'read_write'],
      ['g', '40007', 'uint16', 'admin'],
      ['h', '40008', 'uint16', 'call_method'],
      ['i', '40009', 'uint16', '']
    );
    const rows = rowsOf(text);
    expect(rows.map(r => r.point?.['access'])).toEqual(['read', 'write', 'read_write', 'read_write', ...Array(4).fill(undefined), 'read']);
    expect(reasonsOf(rows.slice(4, 8))).toEqual([
      'Input registers are read-only',
      'Discrete inputs are read-only',
      'Access not valid',
      'No methods in a list',
    ]);
    // Written without a kind, so suggested: a writable point is a parameter (§5.2).
    expect(kindsOf(rows[1].point!)).toEqual(['parameter']);
  });

  it('makes a parameter writable unless Access or the table says otherwise', () => {
    const text = tsv(
      ['Point', 'Address', 'In Cumulocity', 'Access'],
      ['speed', '40001', 'parameter', ''],
      ['limit', '40002', 'parameter', 'read'],
      ['enabled', '10003', 'parameter', '']
    );
    const rows = rowsOf(text);
    expect(rows.map(r => [r.point?.['access'], r.point?.['meta']])).toEqual([
      ['read_write', { measurement: false }],
      ['read', { measurement: false, parameter: true }],
      ['read', { measurement: false, parameter: true }],
    ]);
    expect(rows.every(r => kindsOf(r.point!).join() === 'parameter')).toBe(true);
  });

  it('reads In Cumulocity in any case', () => {
    const text = tsv(
      ['Point', 'Address', 'Type', 'In Cumulocity'],
      ['a', '40001', 'uint16', 'Measurement'],
      ['b', '00002', 'bool', 'ALARM'],
      ['c', '40003', 'uint16', 'Events'],
      ['d', '40004', 'uint16', 'parameter'],
      ['e', '40005', 'uint16', 'method'],
      ['f', '40006', 'uint16', 'data preparation'],
      ['g', '40007', 'uint16', '']
    );
    const rows = rowsOf(text);
    expect(rows.map(r => r.kind)).toEqual(['measurement', 'alarm', 'event', 'parameter', undefined, undefined, undefined]);
    expect(rows.slice(0, 4).map(r => kindsOf(r.point!))).toEqual([['measurement'], ['alarm'], ['event'], ['parameter']]);
    expect(reasonsOf(rows.slice(4))).toEqual(['No methods in a list', 'In Cumulocity not valid', undefined]);
  });

  it('suggests a kind for a row without one', () => {
    const text = tsv(['Point', 'Address'], ['pumpFault', '00001'], ['pumpRunning', '00002'], ['speed', '40003']);
    expect(rowsOf(text).map(r => kindsOf(r.point!))).toEqual([['alarm'], ['measurement'], ['measurement']]);
  });
});

describe('parsePointList: separators, quotes and headers', () => {
  it('reads CSV with a comma', () => {
    const text = 'Point,Address,Type,Unit\nflow,40001,float32,m³/h\nlevel,40003,uint16,%\n';
    expect(pointsOf(rowsOf(text))).toEqual([
      { id: 'flow', datatype: 'float32', access: 'read', unit: 'm³/h', address: { table: 'holding', address: 0, count: 2 } },
      { id: 'level', datatype: 'uint16', access: 'read', unit: '%', address: { table: 'holding', address: 2, count: 1 } },
    ]);
  });

  it('reads CSV with a semicolon and columns in any order and case', () => {
    // The spec's scenario "Columns in any order".
    const rows = rowsOf('address;unit;point\n40001;°C;supplyTemp\r\n40002;bar;pressure\r\n');
    expect(rows.map(r => [r.cells, r.point?.['id'], r.point?.['unit'], r.point?.['address']])).toEqual([
      [{ point: 'supplyTemp', address: '40001', unit: '°C' }, 'supplyTemp', '°C', { table: 'holding', address: 0, count: 1 }],
      [{ point: 'pressure', address: '40002', unit: 'bar' }, 'pressure', 'bar', { table: 'holding', address: 1, count: 1 }],
    ]);
    expect(rowsOf('ADDRESS;Unit;Point;in cumulocity;DATATYPE\n00001;;pump;Alarm;Bool\n')[0].point).toMatchObject({ id: 'pump', datatype: 'bool' });
  });

  it('reads quoted cells with the separator, quotes and line breaks inside', () => {
    const semicolon = 'Point;Address;Type\nflow;"ns=2;s=Pump01.Flow";float64\nmode;"ns=2;s=Pump01.""Mode""";string\n';
    expect(rowsOf(semicolon, 'opcua').map(r => r.point?.['address']['node_id'])).toEqual(['ns=2;s=Pump01.Flow', 'ns=2;s=Pump01."Mode"']);

    const comma = [
      'Point,Address,Type,Unit',
      'level,"ns=2;s=Tank1,Level",float64,"m, from the top"',
      'flow,"ns=2;s=Flow",float64,"l/min\n(tenths)"',
      'speed,ns=2;s=Speed,float64,rpm',
    ].join('\n');
    const rows = rowsOf(comma, 'opcua');
    expect(rows.map(r => [r.line, r.point?.['address'], r.point?.['unit']])).toEqual([
      [2, { node_id: 'ns=2;s=Tank1,Level' }, 'm, from the top'],
      [3, { node_id: 'ns=2;s=Flow' }, 'l/min\n(tenths)'],
      [5, { node_id: 'ns=2;s=Speed' }, 'rpm'],
    ]);
  });

  it('takes a quote that nothing closes as text, so the rows after it stay rows', () => {
    const rows = rowsOf('Point,Address,Unit\nflow,40001,"m³/h\nlevel,40002,m\n');
    expect(rows.map(r => [r.line, r.point?.['id'], r.point?.['unit']])).toEqual([
      [2, 'flow', '"m³/h'],
      [3, 'level', 'm'],
    ]);
  });

  it('picks the separator from the header row', () => {
    // A tab wins over the commas and semicolons inside cells.
    const rows = rowsOf('Point\tAddress\tType\nflow\tns=2;s=Flow,1\tfloat64\n', 'opcua');
    expect(rows[0].point?.['address']).toEqual({ node_id: 'ns=2;s=Flow,1' });
  });

  it('skips blank lines and lines of separators, and counts lines from the top', () => {
    const rows = rowsOf('\n\nPoint;Address\n\n;;\nflow;40001\n\nlevel;40002\n');
    expect(rows.map(r => [r.line, r.point?.['id']])).toEqual([
      [6, 'flow'],
      [8, 'level'],
    ]);
  });

  it('reads a file with a byte order mark and Windows line ends', () => {
    expect(rowsOf('\uFEFFPoint,Address\r\nflow,40001\r\n')[0].point?.['id']).toBe('flow');
  });

  it('needs the Point and Address columns', () => {
    expect(parsePointList('Point;Unit\nflow;m³/h\n', 'modbus')).toEqual({ rows: [], error: 'No Address column' });
    expect(parsePointList('Address,Type\n40001,uint16\n', 'modbus')).toEqual({ rows: [], error: 'No Point column' });
    expect(parsePointList('flow\t40001\tuint16\n', 'modbus')).toEqual({ rows: [], error: 'No Point or Address column' });
  });

  it('gives no rows for blank text, and an error for a protocol without lists', () => {
    expect(parsePointList('  \n\t\n', 'modbus')).toEqual({ rows: [] });
    expect(parsePointList('Point,Address\nspeed,EngineData.EngineSpeed\n', 'canbus')).toEqual({ rows: [], error: 'No lists for CAN bus' });
  });

  it('ignores columns it does not know', () => {
    const rows = rowsOf('Point,Description,Address\nflow,"Flow, outlet",40001\n');
    expect(rows[0].cells).toEqual({ point: 'flow', address: '40001' });
    expect(rows[0].point?.['address']).toEqual({ table: 'holding', address: 0, count: 1 });
  });
});

describe('parsePointList: OPC UA and SNMP', () => {
  it('reads an OPC UA list with node ids', () => {
    const rows = rowsOf(PUMP, 'opcua');
    expect(rows.map(r => r.reason)).toEqual(Array(8).fill(undefined));
    expect(rows[0].point).toEqual({ id: 'flow', datatype: 'float64', access: 'read', unit: 'm³/h', address: { node_id: 'ns=2;s=Pump01.Flow' } });
    expect(rows.map(r => r.point?.['address']['node_id'])).toEqual([
      'ns=2;s=Pump01.Flow',
      'ns=2;i=1002',
      'ns=2;s=Pump01.PumpFault',
      'ns=2;s=Pump01.Mode',
      'ns=2;s=Pump01.SpeedSetpoint',
      'i=2259',
      'ns=3;g=72962b91-fa75-4ae6-8d28-b404dc7daf63',
      'ns=3;b=M/RbKBsRVkePCePcx24oRA==',
    ]);
    // The spec's suggestions for the same nodes, from a list.
    expect(rows.slice(0, 5).map(r => kindsOf(r.point!))).toEqual([['measurement'], ['measurement'], ['alarm'], ['event'], ['parameter']]);
    expect(rows[4].point?.['access']).toBe('read_write');
    expect(rows.every(r => !r.pasted && !r.warnings.length)).toBe(true);
  });

  it('checks OPC UA node ids and types', () => {
    const text = tsv(
      ['Point', 'Address', 'Type', 'In Cumulocity'],
      ['a', '2;s=Flow', 'float64', ''],
      ['b', 'ns=2;x=Flow', 'float64', ''],
      ['c', 'ns=70000;i=1', 'float64', ''],
      ['d', 'nsu=urn:acme;s=Flow', 'float64', ''],
      ['e', 'ns=2;s=Flow', '', ''],
      ['f', 'ns=2;s=Time', 'DateTime', ''],
      ['g', 'ns=2;s=Label', 'string', 'measurement'],
      ['h', 'ns=2;s=Cmd', 'float64', '']
    );
    expect(reasonsOf(rowsOf(text, 'opcua'))).toEqual([
      'Not a node id',
      'Not a node id',
      'Not a node id',
      'Not a node id',
      'Type needed',
      'Type not valid',
      'Text is not sent as a measurement',
      undefined,
    ]);
  });

  it('leaves out an alarm or event that a write-only point never sends', () => {
    const text = tsv(['Point', 'Address', 'Type', 'In Cumulocity', 'Access'], ['cmd', 'ns=2;s=Cmd', 'bool', 'alarm', 'write']);
    expect(reasonsOf(rowsOf(text, 'opcua'))).toEqual(['Write-only points are not read']);
  });

  it('reads an SNMP list with OIDs', () => {
    const rows = rowsOf(SWITCH, 'snmp');
    expect(rows[0].point).toEqual({
      id: 'uptime',
      datatype: 'uint32',
      access: 'read',
      unit: 's',
      address: { oid: '1.3.6.1.2.1.1.3.0' },
      transform: { multiplier: 0.01 },
    });
    expect(rows[1].point?.['address']).toEqual({ oid: '.1.3.6.1.2.1.1.5.0' });
    // A writable float needs an SNMP type a list has no column for: the parameter stays read-only.
    expect(rows[2].point).toMatchObject({ access: 'read', meta: { measurement: false, parameter: true } });
    expect(reasonsOf(rows.slice(3))).toEqual([
      'Not an OID',
      'Not an OID',
      'Not an OID',
      'Writable floats need an SNMP type',
      'Type not supported by SNMP',
    ]);
  });

  it('gives points the connector file checks accept', () => {
    for (const [protocol, text] of [
      ['modbus', CHILLER],
      ['opcua', PUMP],
      ['snmp', SWITCH],
    ] as const) {
      const config = newConfig(protocol);
      config['device'][0]['point'] = rowsOf(text, protocol).flatMap(r => (r.point ? [r.point] : []));
      expect(config['device'][0]['point'].length).toBeGreaterThan(2);
      expect(validateConnectorFile(emitToml(config)).fields).toEqual([]);
    }
  });
});

describe('leaveOutTaken', () => {
  const rows = () =>
    rowsOf(tsv(['Point', 'Address', 'Type'], ['flow', '40001', 'uint16'], ['speed', '40002', 'uint16'], ['bad', 'x', 'uint16'], ['flow', '40003', 'uint16']));

  it('leaves out a point whose id the device has, with the reason', () => {
    const left = leaveOutTaken(rows(), new Set(['flow']), 'Already on the device');
    expect(left[0]).toMatchObject({ line: 2, reason: 'Already on the device' });
    expect(left[0]).not.toHaveProperty('point');
    expect(left[1]).toEqual(rows()[1]);
  });

  it('keeps the reason of a row that is left out anyway', () => {
    const left = leaveOutTaken(rows(), new Set(['flow', 'bad']), 'Already on the device');
    expect(reasonsOf(left)).toEqual(['Already on the device', undefined, 'Not a register number or table and address', 'Same point as line 2']);
  });

  it('changes nothing when no id is taken', () => {
    expect(leaveOutTaken(rows(), new Set(['other']), 'Already on the device')).toEqual(rows());
  });
});

describe('column names', () => {
  const columns = (...header: string[]) => parsePointList(tsv(header, header.map((_, i) => ['flow', '40001', 'uint16', '0.5'][i] ?? 'x')), 'modbus');

  it('also reads the names spreadsheets use', () => {
    for (const header of [['Tag', 'Register', 'Type', 'Factor'], ['NAME', 'Address', 'Data type', 'Scale']]) {
      const { rows, unused } = columns(...header);
      expect(rows[0].point).toMatchObject({ id: 'flow', address: { table: 'holding', address: 0 }, transform: { multiplier: 0.5 } });
      expect(unused).toBeUndefined();
    }
    expect(parsePointList(tsv(['Tag', 'Node ID', 'Type'], ['flow', 'ns=2;s=Flow', 'float64']), 'opcua').rows[0].point?.['address']).toEqual({ node_id: 'ns=2;s=Flow' });
    expect(parsePointList(tsv(['Name', 'OID', 'Type'], ['up', '1.3.6.1.2.1.1.3.0', 'uint32']), 'snmp').rows[0].point?.['address']).toEqual({ oid: '1.3.6.1.2.1.1.3.0' });
  });

  it("takes the list's own name when there are two, and names the columns it does not use", () => {
    const { rows, unused } = parsePointList(tsv(['Name', 'Register', 'Point', 'Address', 'Type', 'Comment', ''], ['Oil flow', '7', 'flow', '40001', 'uint16', 'left', '']), 'modbus');
    expect(rows[0].point).toMatchObject({ id: 'flow', address: { table: 'holding', address: 0 } });
    expect(unused).toEqual(['Name', 'Register', 'Comment']);
  });
});

describe('canList', () => {
  it('leaves out methods and disabled points', () => {
    const point = { id: 'flow', datatype: 'float64', address: { node_id: 'ns=2;s=Flow' } };
    expect(canList('opcua', point)).toBe(true);
    expect(canList('opcua', { ...point, enabled: false })).toBe(false);
    expect(canList('opcua', { id: 'start', access: 'call_method', address: { object_id: 'ns=2;i=1', method_id: 'ns=2;i=2' } })).toBe(false);
  });
});

describe('exportPointList', () => {
  // chiller1 as the editor holds it after Add device took the list above.
  const CHILLER1 = parseToml(`
[[device]]
name             = "chiller1"
protocol_address = { transport = "tcp", host = "10.0.4.31", port = 502, unit_id = 1 }

  [[device.point]]
  id        = "supplyTemp"
  datatype  = "int16"
  access    = "read"
  unit      = "°C"
  address   = { table = "input", address = 0, count = 1 }
  transform = { multiplier = 0.1 }

  [[device.point]]
  id       = "setpoint"
  datatype = "float32"
  access   = "read_write"
  unit     = "°C"
  address  = { table = "holding", address = 9, count = 2 }
  meta     = { measurement = false }

  [[device.point]]
  id       = "compressorOn"
  datatype = "bool"
  access   = "read_write"
  address  = { table = "coil", address = 0, count = 1 }

  [[device.point]]
  id       = "highPressure"
  datatype = "bool"
  access   = "read"
  address  = { table = "discrete_input", address = 0, count = 1 }
  meta     = { measurement = false, alarm = {} }

  [[device.point]]
  id       = "mode"
  datatype = "uint16"
  access   = "read"
  address  = { table = "holding", address = 20, count = 1 }
  meta     = { measurement = false, event = {} }

  [[device.point]]
  id       = "limit"
  datatype = "uint16"
  access   = "read"
  address  = { table = "holding", address = 21, count = 1 }
  meta     = { measurement = false, parameter = true }
`).device[0].point as Config[];

  it('writes the columns with a comma', () => {
    expect(exportPointList('modbus', tableRows(CHILLER1))).toBe(
      [
        'Point,Address,Type,Unit,Scale,In Cumulocity,Access',
        'supplyTemp,input 0,int16,°C,0.1,measurement,read',
        'setpoint,holding 9,float32,°C,,parameter,read_write',
        'compressorOn,coil 0,bool,,,measurement,read_write',
        'highPressure,discrete_input 0,bool,,,alarm,read',
        'mode,holding 20,uint16,,,event,read',
        'limit,holding 21,uint16,,,parameter,read',
        '',
      ].join('\n')
    );
  });

  it('gives the same points when pasted back', () => {
    // The spec's scenario "Export and paste": chiller1's points into Add device for chiller2.
    const rows = rowsOf(exportPointList('modbus', tableRows(CHILLER1)));
    expect(rows.map(r => [r.reason, r.warnings])).toEqual(Array(CHILLER1.length).fill([undefined, []]));
    expect(pointsOf(rows)).toEqual(CHILLER1);
    expect(rows.map(r => kindsOf(r.point!))).toEqual(CHILLER1.map(kindsOf));
  });

  it("pastes a number's alarm without its limit, which a list has no column for", () => {
    const pressure = { id: 'pressure', datatype: 'uint16', access: 'read', address: { table: 'holding', address: 30, count: 1 }, meta: { alarm: { when: { above: 80 } }, measurement: false } };
    const [row] = rowsOf(exportPointList('modbus', tableRows([pressure])));
    expect(row.warnings).toEqual(['Value needed']);
    expect(alarmsOf(row.point!)).toEqual([{ when: { op: 'above' } }]);
  });

  it('gives the same OPC UA points when pasted back, quoting what needs it', () => {
    const pump = rowsOf(
      tsv(
        ['Point', 'Address', 'Type', 'Unit', 'Scale', 'In Cumulocity', 'Access'],
        ['flow', 'ns=2;s=Pump01.Flow', 'float64', 'm³/h', '', '', ''],
        ['level', 'ns=2;s=Tank "A", level', 'float64', 'm', '0.01', '', ''],
        ['pumpFault', 'ns=2;i=1003', 'bool', '', '', '', ''],
        ['mode', 'ns=2;s=Pump01.Mode', 'string', '', '', '', ''],
        ['speedSetpoint', 'ns=2;s=Pump01.SpeedSetpoint', 'float64', 'rpm', '', 'parameter', '']
      ),
      'opcua'
    ).map(r => r.point!);
    const text = exportPointList('opcua', tableRows(pump));
    expect(text.split('\n')[2]).toBe('level,"ns=2;s=Tank ""A"", level",float64,m,0.01,measurement,read');
    expect(pointsOf(rowsOf(text, 'opcua'))).toEqual(pump);
  });

  it('writes the factor a transform scales by', () => {
    const point = (transform: Config) => ({ id: 'p', datatype: 'uint16', address: { table: 'holding', address: 0, count: 1 }, transform });
    const scales = [{ divisor: 10 }, { decimal_shift: -3 }, { multiplier: 0.5, divisor: 100 }, { divisor: 0 }, { offset: -40 }].map(
      transform => exportPointList('modbus', [{ point: point(transform), kinds: ['measurement'] }]).split('\n')[1].split(',')[4]
    );
    expect(scales).toEqual(['0.1', '0.001', '0.005', '1', '']);
  });

  it('leaves out points a list cannot hold, and disabled points', () => {
    const modbus = [
      { id: 'bits', datatype: 'uint16', address: { table: 'holding', address: 4, count: 1, start_bit: 5, bit_count: 4 } },
      { id: 'off', datatype: 'uint16', enabled: false, address: { table: 'holding', address: 5, count: 1 } },
      { id: 'kept', address: { table: 'coil', address: 6 } },
    ];
    expect(exportPointList('modbus', tableRows(modbus)).split('\n').slice(1)).toEqual(['kept,coil 6,,,,measurement,read', '']);

    const opcua = [
      { id: 'reset', access: 'call_method', address: { object_id: 'ns=2;s=Line1', method_id: 'ns=2;s=Line1.Reset' } },
      { id: 'current', datatype: 'float64', address: { node_id: 'ns=2;s=Motor', field: 'Current' } },
      { id: 'numbered', datatype: 'float64', address: { namespace: 2, identifier: 1001 } },
      { id: 'named', datatype: 'float64', address: { namespace: 3, identifier: 'Speed' } },
    ];
    expect(exportPointList('opcua', tableRows(opcua)).split('\n').slice(1, -1).map(line => line.split(',').slice(0, 2).join(','))).toEqual([
      'numbered,ns=2;i=1001',
      'named,ns=3;s=Speed',
    ]);

    const snmp = [
      { id: 'linkDown', datatype: 'string', address: { trap: '1.3.6.1.6.3.1.1.5.3' } },
      { id: 'contact', datatype: 'string', access: 'read_write', address: { oid: '1.3.6.1.2.1.1.4.0', type: 'octet_string' } },
      { id: 'uptime', datatype: 'uint32', address: { oid: '1.3.6.1.2.1.1.3.0' } },
    ];
    expect(exportPointList('snmp', tableRows(snmp)).split('\n').slice(1)).toEqual(['uptime,1.3.6.1.2.1.1.3.0,uint32,,,measurement,read', '']);
  });

  it('writes the address of a point as a list holds it', () => {
    expect(listAddress('modbus', { address: { table: 'discrete_input', address: 3, count: 1 } })).toBe('discrete_input 3');
    expect(listAddress('opcua', { address: { node_id: 'ns=2;s=Flow' } })).toBe('ns=2;s=Flow');
    expect(listAddress('snmp', { address: { oid: '1.3.6.1.2.1.1.3.0' } })).toBe('1.3.6.1.2.1.1.3.0');
    expect(listAddress('canbus', { address: { message_name: 'EngineData', signal_name: 'EngineSpeed' } })).toBeUndefined();
    expect(listAddress('modbus', {})).toBeUndefined();
  });
});

describe('listTemplate', () => {
  it('writes the header and an example row for each protocol', () => {
    const header = 'Point,Address,Type,Unit,Scale,In Cumulocity,Access\n';
    expect(listTemplate('modbus')).toBe(header + 'temperature,holding 0,uint16,°C,0.1,measurement,read\n');
    expect(listTemplate('opcua')).toBe(header + 'temperature,ns=2;s=Temperature,float64,°C,,measurement,read\n');
    expect(listTemplate('snmp')).toBe(header + 'uptime,1.3.6.1.2.1.1.3.0,uint32,s,0.01,measurement,read\n');
  });

  it('gives an example that reads back as one point', () => {
    for (const protocol of ['modbus', 'opcua', 'snmp']) {
      const rows = rowsOf(listTemplate(protocol), protocol);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: 'measurement', warnings: [] });
      expect(rows[0].point).toBeDefined();
    }
  });

  it('writes only the header for a protocol without lists', () => {
    expect(listTemplate('canbus')).toBe('Point,Address,Type,Unit,Scale,In Cumulocity,Access\n');
  });
});
