/**
 * Where Create from namespace comes from and where it goes back to: the editor's file (its
 * current, possibly unsaved text) and device, and which stored namespace file and repository
 * entry fit a device.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is; PickerContextService
 * (picker-context.service.ts) holds the context between the editor and the picker.
 */
import { timeOf } from './gateway-files';
import type { NamespaceMetadata } from './namespace-file';
import type { FileKind } from './naming';

/** The editor's file, handed to the picker so the points land in it and the editor gets it back. */
export interface PickerContext {
  kind: FileKind;
  /** The file's protocol: only scans of that protocol fit. */
  protocol: string;
  /** The saved entry's id; undefined for a file not saved yet. */
  entryId?: string;
  /** The editor's fields, so a new file comes back as it was. */
  name: string;
  description: string;
  fileName: string;
  deviceType: string;
  /** The editor's current text, unsaved edits included. */
  text: string;
  /** For a connector file: the device the points go to. */
  device?: string;
  /** The gateway the editor was opened for, so it comes back with it. */
  gatewayId?: string;
  /** Opened from that gateway's OT connectors tab for the file of this type: the picker returns there. */
  tabType?: string;
}

/** The part of a stored namespace file these helpers need. */
export interface StoredNamespace {
  id: string;
  meta?: NamespaceMetadata;
  lastUpdated?: string;
}

/**
 * The namespace files that fit an editor's file, best first: only scans of the file's protocol.
 * For a device: the scans of that device, those of the same connector file first, newest first.
 * For a library: every scan of the protocol, newest first.
 */
export function scansFor(stored: readonly StoredNamespace[], context: Pick<PickerContext, 'kind' | 'device' | 'fileName' | 'protocol'>): StoredNamespace[] {
  const sameProtocol = stored.filter(s => scanProtocol(s.meta) === context.protocol);
  const fits = context.kind === 'connector' && context.device ? sameProtocol.filter(s => s.meta?.device === context.device) : sameProtocol;
  const rank = (s: StoredNamespace) => (context.kind === 'connector' && s.meta?.connectorFile === context.fileName ? 0 : 1);
  return [...fits].sort((a, b) => rank(a) - rank(b) || timeOf(b.lastUpdated) - timeOf(a.lastUpdated));
}

/** The protocol of a stored namespace file; files without metadata are OPC UA scans (format 1). */
export function scanProtocol(meta: Pick<NamespaceMetadata, 'protocol'> | undefined): string {
  return meta?.protocol ?? 'opcua';
}

/** A repository connector entry as the picker knows it: its file name and its devices. */
export interface ConnectorCandidate {
  id: string;
  fileName: string;
  devices: string[];
}

/**
 * The connector entry and device a scan belongs to, from its metadata: the entry whose file name
 * is the scan's connector file and that defines the scanned device. Undefined when none fits.
 */
export function targetForScan(
  meta: Pick<NamespaceMetadata, 'connectorFile' | 'device'> | undefined,
  candidates: readonly ConnectorCandidate[]
): { entryId: string; device: number } | undefined {
  if (!meta?.connectorFile || !meta.device) {
    return undefined;
  }
  for (const c of candidates) {
    const device = c.devices.indexOf(meta.device);
    if (c.fileName === meta.connectorFile && device >= 0) {
      return { entryId: c.id, device };
    }
  }
  return undefined;
}

/** The editor page's address for the context's file: its saved entry, or the new file. */
export function editorPath(context: Pick<PickerContext, 'kind' | 'entryId'>): string[] {
  return ['/ot-connectors', context.entryId ?? (context.kind === 'library' ? 'new-library' : 'new')];
}

/**
 * Where an address leads from Create from namespace: to the page itself with another namespace
 * file, to the editor page the context came from, or elsewhere. The context stays for the first,
 * the second takes its text, and any other ends it, so that no file gets it later. A gateway's tab
 * is elsewhere: it has the text as its draft, and a newer one if the file was edited since.
 */
export function leadsTo(context: PickerContext, url: string): 'picker' | 'editor' | 'elsewhere' {
  const [path, query] = url.split('#')[0].split('?');
  if (path === '/ot-connectors/namespace' || path.startsWith('/ot-connectors/namespace/')) {
    return new URLSearchParams(query).get('from') === 'editor' ? 'picker' : 'elsewhere';
  }
  return !context.tabType && path === editorPath(context).join('/') ? 'editor' : 'elsewhere';
}
