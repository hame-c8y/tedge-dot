/**
 * The namespace files a device's points can come from: the scans of the protocol, those of the
 * device's endpoint first, newest first (design.md "Add device", Browse server).
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { getAt, setAt, type Config } from '../generated/config-builder';
import { scanProtocol } from './namespace-context';
import type { NamespaceMetadata } from './namespace-file';
import { translatePoint } from './namespace-points';

export interface StoredScan {
  id: string;
  meta?: NamespaceMetadata;
  lastUpdated?: string;
}

export interface ScanChoice {
  id: string;
  /** The scanned device, or the server's product name. */
  name: string;
  endpoint: string;
  scannedAt?: string;
  /** Whether the scan is of the device's endpoint. */
  matches: boolean;
}

/** An endpoint as servers are compared: no case in the scheme and host, no trailing slash. */
export function sameEndpoint(a: string | undefined, b: string | undefined): boolean {
  const norm = (e: string | undefined) => (e ?? '').trim().replace(/\/+$/, '').replace(/^([a-z.]+:\/\/[^/]+)/i, m => m.toLowerCase());
  return !!a && !!b && norm(a) === norm(b);
}

/** The scans of `protocol`, those of `endpoint` first, each group newest first. */
export function scanChoices(stored: readonly StoredScan[], protocol: string, endpoint: string | undefined): ScanChoice[] {
  const time = (s: StoredScan) => s.meta?.scannedAt ?? s.lastUpdated ?? '';
  return stored
    .filter(s => scanProtocol(s.meta) === protocol)
    .map(s => ({ s, matches: sameEndpoint(s.meta?.endpoint, endpoint) }))
    .sort((a, b) => Number(b.matches) - Number(a.matches) || time(b.s).localeCompare(time(a.s)))
    .map(({ s, matches }) => ({
      id: s.id,
      name: s.meta?.device ?? s.meta?.productName ?? s.id,
      endpoint: s.meta?.endpoint ?? '',
      scannedAt: s.meta?.scannedAt ?? s.lastUpdated,
      matches,
    }));
}

/**
 * The point at `pointPath` with the node Browse picked: the node's address and data type, the
 * unit only when the point has none. With a namespace table at `namespacesPath`, the address is
 * written in its numbering, and a namespace the table lacks is appended to it; without one, the
 * scan's numbering is the server's.
 */
export function withBrowsedNode(config: Config, pointPath: string, namespacesPath: string, picked: Config, scanNamespaces: readonly string[] | undefined): Config {
  const table: unknown = getAt(config, namespacesPath);
  const to = Array.isArray(table) ? table.map(String) : undefined;
  const point = to && scanNamespaces ? translatePoint(picked, scanNamespaces, to) : picked;
  let next = setAt(config, `${pointPath}/address`, point['address']);
  if (point['datatype'] !== undefined) {
    next = setAt(next, `${pointPath}/datatype`, point['datatype']);
  }
  if (point['unit'] !== undefined && getAt(config, `${pointPath}/unit`) === undefined) {
    next = setAt(next, `${pointPath}/unit`, point['unit']);
  }
  return to && Array.isArray(table) && to.length !== table.length ? setAt(next, namespacesPath, to) : next;
}
