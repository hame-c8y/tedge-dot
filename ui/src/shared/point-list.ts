/**
 * Point lists: points pasted from a spreadsheet or read from a CSV file in Add device, and a
 * device's points exported in the same columns, so that a list can go to a spreadsheet and back
 * (spec "Point lists", design.md "Pasted lists").
 *
 * A list has a header row naming its columns, in any order and case: Point and Address are
 * needed; Type, Unit, Scale, In Cumulocity and Access are optional. Some are also known by other
 * names, such as Tag or Register, and a column no point uses is named in `unused`. Cells are separated by tabs
 * (cells copied from a spreadsheet), commas or semicolons, whichever splits the header row into
 * Point and Address, and quoted as RFC 4180 has it. Each row is checked as the connector checks a
 * point: the address as its spec has it (doc/connectors/modbus-connector-spec.md §3.3, with the
 * register counts of §4.2; opcua-connector-spec.md §3.4; snmp-connector-spec.md §3.3), the type
 * among the contract's datatypes (§4) that the protocol's capability descriptor lists, and the
 * access against tables that cannot be written. A row that fails is left out with the reason;
 * a warning keeps it. What a point becomes in Cumulocity is written with suggest.ts's `withKind`.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type Config, SCHEMA, protocolInfo } from '../generated/config-builder';
import { type PointKind, VALUE_NEEDED, alarmNeedsValue, isMethod, measurable, measurementCard } from './point-meta';
import { suggestForPoint, withKind } from './suggest';

type ColumnKey = 'point' | 'address' | 'type' | 'unit' | 'scale' | 'kind' | 'access';

/** The columns of a list, in the order Export and the template write them. */
export const LIST_COLUMNS: readonly { key: ColumnKey; header: string }[] = [
  { key: 'point', header: 'Point' },
  { key: 'address', header: 'Address' },
  { key: 'type', header: 'Type' },
  { key: 'unit', header: 'Unit' },
  { key: 'scale', header: 'Scale' },
  { key: 'kind', header: 'In Cumulocity' },
  { key: 'access', header: 'Access' },
];

export interface ListRow {
  /** 1-based line of the pasted text. */
  line: number;
  /** The row's cells by column key (`point`, `address`, ...), trimmed; '' for an empty cell. */
  cells: Record<string, string>;
  /** The point, or undefined when the row is left out. */
  point?: Config;
  /** From the In Cumulocity column, when given. */
  kind?: PointKind;
  /** The address as pasted, when it was converted (30001 became input 0). */
  pasted?: string;
  /** Why the row is left out. */
  reason?: string;
  warnings: string[];
}

export interface ParsedList {
  rows: ListRow[];
  /** The headers of the columns no point uses, as pasted. */
  unused?: string[];
  /** a problem with the whole text, such as no Point or Address column */
  error?: string;
}

/**
 * The datatypes each protocol's capability descriptor lists (doc/connectors/<protocol>-connector-
 * spec.md §2). Lists take these protocols: an address in one cell is what their specs define.
 */
const DATATYPES: Readonly<Record<string, readonly string[]>> = {
  modbus: ['bool', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'float32', 'float64'],
  opcua: ['bool', 'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'float32', 'float64', 'string', 'bytes'],
  snmp: ['bool', 'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'float32', 'float64', 'string'],
};

/** The protocols lists are read for. */
export const LIST_PROTOCOLS: readonly string[] = Object.keys(DATATYPES);

/** The contract's datatypes (§4), from the schema. */
const CONTRACT_DATATYPES: readonly string[] = SCHEMA.$defs.point.properties.datatype.enum;

/** OPC UA's names of the contract's datatypes, as a server or a tool such as UaExpert lists them, in lower case. */
const DATATYPE_NAMES: Readonly<Record<string, string>> = {
  boolean: 'bool',
  sbyte: 'int8',
  byte: 'uint8',
  float: 'float32',
  double: 'float64',
  bytestring: 'bytes',
  localizedtext: 'string',
};

const NUMBER_DATATYPES = ['int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'float32', 'float64'];

/**
 * The names each column goes by, in lower case without spaces: its header, the keys files use and
 * what spreadsheets often say. In a list with two of them, the earlier one here counts.
 */
const HEADERS: Readonly<Record<ColumnKey, readonly string[]>> = {
  point: ['point', 'pointid', 'id', 'tag', 'name'],
  address: ['address', 'nodeid', 'oid', 'register'],
  type: ['type', 'datatype'],
  unit: ['unit'],
  scale: ['scale', 'multiplier', 'factor'],
  kind: ['incumulocity'],
  access: ['access'],
};

/** Separators in the order they are tried on the header row. */
const SEPARATORS = ['\t', ';', ','];

// --- Modbus -----------------------------------------------------------------------------------

/** The table a register number's first digit names. */
const REGISTER_TABLES: Readonly<Record<string, string>> = { '0': 'coil', '1': 'discrete_input', '3': 'input', '4': 'holding' };

/** A table as a list may name it, without plural `s` and with `_` as a space. */
const TABLE_NAMES: Readonly<Record<string, string>> = {
  coil: 'coil',
  'discrete input': 'discrete_input',
  input: 'input',
  'input register': 'input',
  holding: 'holding',
  'holding register': 'holding',
};

/** Bit-addressed tables: a bool, one coil or input each. */
const BIT_TABLES = ['coil', 'discrete_input'];

/** Tables the connector cannot write (modbus-connector-spec.md §1). */
const READ_ONLY_TABLES: Readonly<Record<string, string>> = {
  input: 'Input registers are read-only',
  discrete_input: 'Discrete inputs are read-only',
};

/** Modbus addresses are 16 bits. */
const MAX_ADDRESS = 65535;

/**
 * Modbus register numbers as manuals write them: 5 digits 0xxxx coil, 1xxxx discrete_input, 3xxxx
 * input, 4xxxx holding, minus 1; 6 digits the same with the larger range.
 */
export function modbusRegister(text: string): { table: string; address: number } | undefined {
  const m = /^([0134])(\d{4,5})$/.exec(text.trim());
  if (!m) {
    return undefined;
  }
  const address = Number(m[2]) - 1;
  return address >= 0 && address <= MAX_ADDRESS ? { table: REGISTER_TABLES[m[1]], address } : undefined;
}

/** A table and a 0-based address, taken as they are: `holding 9`, `discrete input 0`, `Input registers 3`. */
function modbusTableAddress(text: string): { table: string; address: number } | undefined {
  const m = /^([A-Za-z_ ]+?)\s+(\d+)$/.exec(text.trim());
  const table = m ? TABLE_NAMES[m[1].toLowerCase().replace(/[_\s]+/g, ' ').replace(/s\b/g, '')] : undefined;
  const address = m ? Number(m[2]) : NaN;
  return table && address <= MAX_ADDRESS ? { table, address } : undefined;
}

/** Registers a value of the datatype takes (modbus-connector-spec.md §4.2). */
function registerCount(datatype: string): number {
  return datatype.endsWith('64') ? 4 : datatype.endsWith('32') ? 2 : 1;
}

// --- OPC UA and SNMP --------------------------------------------------------------------------

/** A node id as the connector parses one: an optional `ns=<index>;` and a numeric, string, GUID or opaque identifier. */
const NODE_ID = /^(?:ns=(\d+);)?(?:i=(\d+)|s=.+|g=[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}|b=[A-Za-z0-9+/]+={0,2})$/s;

function isNodeId(text: string): boolean {
  const m = NODE_ID.exec(text);
  // A namespace index is 16 bits, a numeric identifier 32.
  return !!m && (m[1] === undefined || Number(m[1]) <= 0xffff) && (m[2] === undefined || Number(m[2]) <= 0xffffffff);
}

/**
 * An OID as snmp-connector-spec.md §3.3 has it: dotted decimal, an optional leading dot, 2 to 128
 * arcs, the first 0 to 2, the second below 40 unless the first is 2, each 32 bits.
 */
function isOid(text: string): boolean {
  if (!/^\.?\d+(\.\d+)+$/.test(text)) {
    return false;
  }
  const arcs = text.replace(/^\./, '').split('.').map(Number);
  return arcs.length <= 128 && arcs[0] <= 2 && (arcs[0] === 2 || arcs[1] < 40) && arcs.every(arc => arc <= 0xffffffff);
}

// --- reading cells ----------------------------------------------------------------------------

interface RawRecord {
  /** 1-based line the record starts on. */
  line: number;
  cells: string[];
}

/** The index of the quote closing a quoted cell that starts at `from`, or -1 when none does. */
function closingQuote(text: string, from: number): number {
  for (let i = from; ; ) {
    const q = text.indexOf('"', i);
    if (q < 0 || text[q + 1] !== '"') {
      return q;
    }
    i = q + 2;
  }
}

/**
 * The records of a text with `\n` line ends, as RFC 4180 reads them: a cell that starts with a
 * quote runs to its closing quote, with `""` for a quote and separators and line breaks taken as
 * text. A quote that no other quote closes is taken as text, so one typo doesn't swallow the
 * rows after it, and text after a closing quote is added to the cell.
 */
function readRecords(text: string, separator: string): RawRecord[] {
  const records: RawRecord[] = [];
  let cells: string[] = [];
  let cell = '';
  let line = 1;
  let start = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' && !cell.trim()) {
      const close = closingQuote(text, i + 1);
      if (close >= 0) {
        const quoted = text.slice(i + 1, close);
        cell = quoted.replace(/""/g, '"');
        line += quoted.split('\n').length - 1;
        i = close;
        continue;
      }
    }
    if (c === separator) {
      cells.push(cell);
      cell = '';
    } else if (c === '\n') {
      cells.push(cell);
      records.push({ line: start, cells });
      cells = [];
      cell = '';
      line++;
      start = line;
    } else {
      cell += c;
    }
  }
  if (cell || cells.length) {
    cells.push(cell);
    records.push({ line: start, cells });
  }
  return records;
}

/** The column each known header is in; the first of two with the same header counts. */
function columnsOf(cells: readonly string[]): Map<ColumnKey, number> {
  const headers = cells.map(cell => cell.toLowerCase().replace(/[^a-z]/g, ''));
  const columns = new Map<ColumnKey, number>();
  for (const [key, names] of Object.entries(HEADERS) as [ColumnKey, readonly string[]][]) {
    const name = names.find(n => headers.includes(n));
    if (name) {
      columns.set(key, headers.indexOf(name));
    }
  }
  return columns;
}

/** The separator that splits the header row into Point and Address, else the one that finds the most columns. */
function headerOf(line: string): { separator: string; columns: Map<ColumnKey, number> } {
  let best: { separator: string; columns: Map<ColumnKey, number> } | undefined;
  for (const separator of SEPARATORS) {
    const columns = columnsOf(readRecords(line, separator)[0]?.cells ?? []);
    if (columns.has('point') && columns.has('address')) {
      return { separator, columns };
    }
    if (!best || columns.size > best.columns.size) {
      best = { separator, columns };
    }
  }
  return best!;
}

// --- checking a row ---------------------------------------------------------------------------

type Checked<T> = T | { reason: string };

const failed = <T>(value: Checked<T>): value is { reason: string } => typeof value === 'object' && value !== null && 'reason' in value;

function readAddress(protocol: string, text: string): Checked<{ address: Config; pasted?: string }> {
  if (!text) {
    return { reason: 'Address needed' };
  }
  if (protocol === 'modbus') {
    const register = modbusRegister(text);
    if (register) {
      return { address: register, pasted: text };
    }
    const named = modbusTableAddress(text);
    return named ? { address: named } : { reason: 'Not a register number or table and address' };
  }
  if (protocol === 'opcua') {
    return isNodeId(text) ? { address: { node_id: text } } : { reason: 'Not a node id' };
  }
  return isOid(text) ? { address: { oid: text } } : { reason: 'Not an OID' };
}

/** The datatype of a row: the Type cell's, else for Modbus the one the table implies, uint16 with a warning for a register. */
function readType(protocol: string, address: Config, text: string, warnings: string[]): Checked<string> {
  const bits = BIT_TABLES.includes(address['table']);
  if (text) {
    const name = DATATYPE_NAMES[text.toLowerCase()] ?? text.toLowerCase();
    if (!CONTRACT_DATATYPES.includes(name)) {
      return { reason: 'Type not valid' };
    }
    if (!DATATYPES[protocol].includes(name)) {
      return { reason: `Type not supported by ${protocolInfo(protocol).label}` };
    }
    return bits && name !== 'bool' ? { reason: 'Coils and discrete inputs are bool' } : name;
  }
  if (protocol !== 'modbus') {
    return { reason: 'Type needed' };
  }
  if (!bits) {
    warnings.push('No type: read as uint16');
  }
  return bits ? 'bool' : 'uint16';
}

/** A number as a cell may hold it, also with a decimal comma (`0,1`) as spreadsheets in many locales write it. */
function readScale(text: string): Checked<number> {
  let number = text;
  if (/^[+-]?\d+,\d+$/.test(number)) {
    if (/^[+-]?[1-9]\d{0,2},\d{3}$/.test(number)) {
      return { reason: 'Scale not clear' }; // 1,000: a thousand, or one with a decimal comma
    }
    number = number.replace(',', '.');
  }
  const value = Number(number);
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(number) || !Number.isFinite(value)) {
    return { reason: 'Scale not a number' };
  }
  return value === 0 ? { reason: "Scale can't be 0" } : value;
}

const LIST_KINDS: readonly PointKind[] = ['measurement', 'alarm', 'event', 'parameter'];

function readKind(text: string): Checked<PointKind> {
  const name = text.toLowerCase().replace(/s$/, '');
  if (name === 'method') {
    return { reason: 'No methods in a list' };
  }
  return LIST_KINDS.find(kind => kind === name) ?? { reason: 'In Cumulocity not valid' };
}

/** How a list may write an access, in lower case; `readwrite` as the SDK also reads it. */
const ACCESS_NAMES: Readonly<Record<string, string>> = {
  read: 'read',
  r: 'read',
  write: 'write',
  w: 'write',
  read_write: 'read_write',
  readwrite: 'read_write',
  'read write': 'read_write',
  'read/write': 'read_write',
  'read-write': 'read_write',
  rw: 'read_write',
  'r/w': 'read_write',
};

/** Why the connector refuses to write the point, or undefined when it may. */
function writeProblem(protocol: string, address: Config, datatype: string): string | undefined {
  if (protocol === 'modbus') {
    return READ_ONLY_TABLES[address['table']];
  }
  // A SET needs the SNMP type, which a float does not imply (snmp-connector-spec.md §3.3).
  return protocol === 'snmp' && datatype.startsWith('float') ? 'Writable floats need an SNMP type' : undefined;
}

/** The access of a row: the Access cell's, else read_write for a parameter the connector can write, else read. */
function readAccess(protocol: string, address: Config, datatype: string, text: string, kind: PointKind | undefined): Checked<string> {
  if (!text) {
    return kind === 'parameter' && !writeProblem(protocol, address, datatype) ? 'read_write' : 'read';
  }
  const name = text.toLowerCase().replace(/\s+/g, ' ');
  if (name === 'call_method') {
    return { reason: 'No methods in a list' };
  }
  const access = ACCESS_NAMES[name];
  if (!access) {
    return { reason: 'Access not valid' };
  }
  const problem = access === 'read' ? undefined : writeProblem(protocol, address, datatype);
  return problem ? { reason: problem } : access;
}

/** One row checked and, when it passes, its point set up as its In Cumulocity cell says or as suggested. */
function readRow(protocol: string, line: number, cells: Record<string, string>, seen: Map<string, number>): ListRow {
  const leftOut = (reason: string): ListRow => ({ line, cells, reason, warnings: [] });
  const id = cells['point'] ?? '';
  if (!id) {
    return leftOut('Point needed');
  }
  // The id is a topic level and a series name: a plain identifier (contract §3.1).
  if (/\s/.test(id)) {
    return leftOut('Point has a space');
  }
  if (/[/+#]/.test(id)) {
    return leftOut('Point has /, + or #');
  }
  const earlier = seen.get(id);
  if (earlier !== undefined) {
    return leftOut(`Same point as line ${earlier}`);
  }
  seen.set(id, line);

  const where = readAddress(protocol, cells['address'] ?? '');
  if (failed(where)) {
    return leftOut(where.reason);
  }
  const address = { ...where.address };
  const warnings: string[] = [];
  const datatype = readType(protocol, address, cells['type'] ?? '', warnings);
  if (failed(datatype)) {
    return leftOut(datatype.reason);
  }
  if (protocol === 'modbus') {
    address['count'] = BIT_TABLES.includes(address['table']) ? 1 : registerCount(datatype);
  }

  let transform: Config | undefined;
  if (cells['scale']) {
    const scale = readScale(cells['scale']);
    if (failed(scale)) {
      return leftOut(scale.reason);
    }
    // The transform applies to numbers only (contract §4.2).
    if (NUMBER_DATATYPES.includes(datatype)) {
      transform = { multiplier: scale };
    } else {
      warnings.push(`Scale ignored for ${datatype}`);
    }
  }

  const kind = cells['kind'] ? readKind(cells['kind']) : undefined;
  if (failed(kind)) {
    return leftOut(kind.reason);
  }
  const access = readAccess(protocol, address, datatype, cells['access'] ?? '', kind);
  if (failed(access)) {
    return leftOut(access.reason);
  }

  const unit = cells['unit'];
  const point: Config = { id, datatype, access, ...(unit ? { unit } : {}), address, ...(transform ? { transform } : {}) };
  if (kind === 'measurement' && !measurable(point)) {
    return leftOut(measurementCard(point).reason ?? 'No measurement');
  }
  if ((kind === 'alarm' || kind === 'event') && access === 'write') {
    return leftOut('Write-only points are not read');
  }
  const setUp = withKind(point, kind ?? suggestForPoint(point));
  // A list has no column for an alarm's limit: the point's drawer takes it.
  if (alarmNeedsValue(setUp)) {
    warnings.push(VALUE_NEEDED);
  }
  return {
    line,
    cells,
    point: setUp,
    ...(kind ? { kind } : {}),
    ...(where.pasted ? { pasted: where.pasted } : {}),
    warnings,
  };
}

/**
 * The rows of a pasted list or CSV file, each with its point or the reason it is left out. Blank
 * lines are skipped; a point an earlier row has is left out, the earlier row kept; a row without
 * In Cumulocity is set up as `suggestForPoint` suggests. Blank text gives no rows and no error.
 */
export function parsePointList(text: string, protocol: string): ParsedList {
  if (!LIST_PROTOCOLS.includes(protocol)) {
    return { rows: [], error: `No lists for ${protocolInfo(protocol).label}` };
  }
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex(line => /[^\s,;]/.test(line));
  if (first < 0) {
    return { rows: [] };
  }
  const { separator, columns } = headerOf(lines[first]);
  const missing = LIST_COLUMNS.filter(c => (c.key === 'point' || c.key === 'address') && !columns.has(c.key)).map(c => c.header);
  if (missing.length) {
    return { rows: [], error: `No ${missing.join(' or ')} column` };
  }
  const used = new Set(columns.values());
  const headers = readRecords(lines[first], separator)[0].cells.map(cell => cell.trim());
  const unused = headers.filter((header, i) => header && !used.has(i));
  const seen = new Map<string, number>();
  const rows: ListRow[] = [];
  for (const record of readRecords(lines.slice(first).join('\n'), separator).slice(1)) {
    if (record.cells.every(cell => !cell.trim())) {
      continue;
    }
    const cells: Record<string, string> = {};
    for (const { key } of LIST_COLUMNS) {
      const at = columns.get(key);
      if (at !== undefined) {
        cells[key] = (record.cells[at] ?? '').trim();
      }
    }
    rows.push(readRow(protocol, first + record.line, cells, seen));
  }
  return { rows, ...(unused.length ? { unused } : {}) };
}

/**
 * The rows with those left out whose point's id is in `taken`, the ids the device or library has
 * already: a list adds points and never replaces one. `reason` says so at the row; a row that is
 * left out for another reason keeps that one.
 */
export function leaveOutTaken(rows: readonly ListRow[], taken: ReadonlySet<string>, reason: string): ListRow[] {
  return rows.map(({ point, ...row }) => (point && taken.has(String(point['id'])) ? { ...row, reason } : { ...row, ...(point ? { point } : {}) }));
}

// --- writing a list ---------------------------------------------------------------------------

const isTable = (value: unknown): value is Config => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The point's address as a list writes it, or undefined when a list cannot hold it: a Modbus table
 * and address (the register count follows from the type), an OPC UA node id, an SNMP object's OID.
 * Methods, Modbus bit fields, OPC UA structure fields and array elements, and SNMP traps and
 * points with an SNMP type have no cell of their own.
 */
export function listAddress(protocol: string, point: Config): string | undefined {
  const address = point['address'];
  if (!isTable(address) || isMethod(point)) {
    return undefined;
  }
  if (protocol === 'modbus') {
    const known = Object.values(TABLE_NAMES).includes(address['table']) && Number.isInteger(address['address']);
    const bits = address['start_bit'] !== undefined || address['bit_count'] !== undefined;
    return known && !bits ? `${address['table']} ${address['address']}` : undefined;
  }
  if (protocol === 'opcua') {
    if (address['field'] !== undefined || address['index'] !== undefined) {
      return undefined;
    }
    if (typeof address['node_id'] === 'string') {
      return address['node_id'];
    }
    const { namespace, identifier } = address;
    if (Number.isInteger(namespace) && (typeof identifier === 'string' || Number.isInteger(identifier))) {
      return `ns=${namespace};${typeof identifier === 'string' ? 's' : 'i'}=${identifier}`;
    }
    return undefined;
  }
  if (protocol === 'snmp') {
    const object = typeof address['oid'] === 'string' && address['trap'] === undefined && address['type'] === undefined;
    return object ? address['oid'] : undefined;
  }
  return undefined;
}

/** The factor a transform scales by, as the Scale cell writes it; '' without one. An offset has no cell. */
export function scaleOf(transform: unknown): string {
  if (!isTable(transform)) {
    return '';
  }
  const { multiplier, divisor, decimal_shift: shift } = transform;
  if (divisor === undefined && shift === undefined) {
    return typeof multiplier === 'number' ? String(multiplier) : '';
  }
  const m = typeof multiplier === 'number' ? multiplier : 1;
  const d = typeof divisor === 'number' && divisor !== 0 ? divisor : 1; // a 0 divisor is 1 (§4.2)
  const s = typeof shift === 'number' ? shift : 0;
  return String(Number(((m * 10 ** s) / d).toPrecision(15)));
}

/** A cell as RFC 4180 writes it: quoted when it holds a comma, a quote or a line break. */
function csvCell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Whether a list can hold the point: Export leaves the others out. */
export function canList(protocol: string, point: Config): boolean {
  return point['enabled'] !== false && listAddress(protocol, point) !== undefined;
}

/**
 * CSV with a comma and a header, in the columns a pasted list has. In Cumulocity is the point's
 * first kind; Scale is its transform's factor. Other kinds and settings have no column, so they are
 * not in the list. Points a list cannot hold (`listAddress` undefined) and disabled points are left
 * out. A file for a spreadsheet should start with a byte order mark, so that Excel reads `°C` as
 * UTF-8.
 */
export function exportPointList(protocol: string, rows: readonly { point: Config; kinds: readonly PointKind[] }[]): string {
  const lines = [LIST_COLUMNS.map(c => c.header)];
  for (const { point, kinds } of rows) {
    if (!canList(protocol, point)) {
      continue;
    }
    const address = listAddress(protocol, point)!;
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    lines.push([
      String(point['id'] ?? ''),
      address,
      text(point['datatype']),
      text(point['unit']),
      scaleOf(point['transform']),
      kinds.find(kind => kind !== 'method') ?? '',
      text(point['access']) || 'read',
    ]);
  }
  return lines.map(cells => cells.map(csvCell).join(',')).join('\n') + '\n';
}

/** What the template's example point has beyond the protocol's new point (protocols.json `newPoint`). */
const EXAMPLES: Readonly<Record<string, Config>> = {
  modbus: { unit: '°C', transform: { multiplier: 0.1 } },
  opcua: { unit: '°C' },
  snmp: { unit: 's', transform: { multiplier: 0.01 } },
};

/**
 * The header row and one example row for the protocol: its new point, with a unit and a scale
 * where they fit, as Export writes it. Only the header for a protocol without lists.
 */
export function listTemplate(protocol: string): string {
  const extra = EXAMPLES[protocol];
  const point = extra && { ...structuredClone(protocolInfo(protocol).newPoint), ...structuredClone(extra) };
  return exportPointList(protocol, point ? [{ point, kinds: ['measurement'] }] : []);
}
