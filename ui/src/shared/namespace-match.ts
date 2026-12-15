/**
 * The namespace files a device's or library's points can come from: the scans of the protocol,
 * those of the device's endpoint first, newest first (design.md "Add device", Browse server, and
 * "The point's drawer", Browse).
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { getAt, setAt, type Config } from '../generated/config-builder';
import { referencedLibraries } from './libraries';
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
  /** Whether the scan is of an endpoint asked for. */
  matches: boolean;
}

/** An endpoint as servers are compared: no case in the scheme and host, no trailing slash. */
export function sameEndpoint(a: string | undefined, b: string | undefined): boolean {
  const norm = (e: string | undefined) => (e ?? '').trim().replace(/\/+$/, '').replace(/^([a-z.]+:\/\/[^/]+)/i, m => m.toLowerCase());
  return !!a && !!b && norm(a) === norm(b);
}

/**
 * The scans of `protocol`: those of the first of `endpoints` first, then of the second and so on,
 * then the others, each group newest first. With `gatewayId`, a scan another gateway made matches
 * no endpoint: the same address can be another server there. A file uploaded by hand names none.
 */
export function scanChoices(stored: readonly StoredScan[], protocol: string, endpoints: readonly string[], gatewayId?: string): ScanChoice[] {
  const time = (s: StoredScan) => s.meta?.scannedAt ?? s.lastUpdated ?? '';
  const rank = (s: StoredScan) => {
    const elsewhere = gatewayId !== undefined && s.meta?.gatewayId !== undefined && s.meta.gatewayId !== gatewayId;
    const at = elsewhere ? -1 : endpoints.findIndex(e => sameEndpoint(s.meta?.endpoint, e));
    return at < 0 ? endpoints.length : at;
  };
  return stored
    .filter(s => scanProtocol(s.meta) === protocol)
    .map(s => ({ s, at: rank(s) }))
    .sort((a, b) => a.at - b.at || time(b.s).localeCompare(time(a.s)))
    .map(({ s, at }) => ({
      id: s.id,
      name: s.meta?.device ?? s.meta?.productName ?? s.id,
      endpoint: s.meta?.endpoint ?? '',
      scannedAt: s.meta?.scannedAt ?? s.lastUpdated,
      matches: at < endpoints.length,
    }));
}

/** A device that uses a point library. */
export interface LibraryUser {
  name: string;
  endpoint?: string;
}

/** The devices that use the library `name` of `protocol`, in the order of the connector files `configs` and their devices. */
export function devicesUsing(configs: readonly Config[], protocol: string | undefined, name: string): LibraryUser[] {
  return configs
    .filter(c => c['connector']?.['protocol'] === protocol)
    .flatMap(c => (Array.isArray(c['device']) ? (c['device'] as Config[]) : []))
    .filter(d => referencedLibraries({ device: [d] }).includes(name))
    .map(d => {
      const endpoint = d['protocol_address']?.['endpoint'];
      return { name: String(d['name'] ?? ''), ...(typeof endpoint === 'string' && endpoint ? { endpoint } : {}) };
    });
}

/** The devices' endpoints, in their order and without repeats. */
export function endpointsOf(devices: readonly LibraryUser[]): string[] {
  return [...new Set(devices.flatMap(d => d.endpoint ?? []))];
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
