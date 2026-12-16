/**
 * Where the editor was opened from, carried in its URL so that a reload keeps it. Opened from a
 * gateway's OT connectors tab, the editor offers to send the saved entry to that gateway and then
 * returns to the tab. For a type the gateway already offers, the new file's name, and a library's
 * protocol, are fixed to that type's.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type FileKind, type ManagedFile, managedFile } from './naming';

export interface EditorContext {
  /** The gateway whose OT connectors tab opened the editor. */
  gatewayId?: string;
  /** For a new entry: the file it has to be, because the gateway already offers its type. */
  file?: ManagedFile;
}

/** Query parameters, as the router's `ParamMap` gives them. */
export interface ParamReader {
  get(name: string): string | null;
}

/** A route as `Router.navigate` takes it. */
export interface Route {
  commands: string[];
  queryParams: Record<string, string>;
}

const ID = /^[0-9]+$/;

/** The editor's context for a file of `kind`; a parameter that is not valid is left out. */
export function readEditorContext(kind: FileKind, params: ParamReader): EditorContext {
  const gatewayId = params.get('gateway') ?? '';
  if (!ID.test(gatewayId)) {
    return {};
  }
  const name = params.get('file');
  const file = name ? managedFile(kind, name, params.get('protocol') ?? '') : undefined;
  // Only the plain file name the tab sends, not one the editor would have to normalize.
  return file && file.name === name ? { gatewayId, file } : { gatewayId };
}

/** The editor for a new file of `kind`, opened from the tab of `gatewayId`, fixed to `file` if given. */
export function newFileRoute(kind: FileKind, gatewayId: string, file?: ManagedFile): Route {
  const queryParams: Record<string, string> = { gateway: gatewayId };
  if (file) {
    queryParams['file'] = file.name;
    if (file.protocol) {
      queryParams['protocol'] = file.protocol;
    }
  }
  return { commands: ['/ot-connectors', kind === 'library' ? 'new-library' : 'new'], queryParams };
}

/** The editor for the entry `entryId`, opened from the tab of `gatewayId`. */
export function entryRoute(entryId: string | number, gatewayId: string): Route {
  return { commands: ['/ot-connectors', String(entryId)], queryParams: { gateway: gatewayId } };
}

/** The OT connectors tab of `gatewayId`, with the file of the configuration type `type` open if given. */
export function gatewayTabRoute(gatewayId: string, type?: string): Route {
  return { commands: ['/device', gatewayId, 'ot-connectors'], queryParams: type ? { file: type } : {} };
}

/** What Create from namespace's address keeps of the gateway's tab it was opened from: the file open there and its device shown. */
export function fromTabParams(gatewayId: string | undefined, type?: string | null, device?: string): Record<string, string> {
  return gatewayId ? { gateway: gatewayId, ...(type ? { file: type, ...(device ? { device } : {}) } : {}) } : {};
}

/** Where Create from namespace was opened: a gateway's tab, by its address, else the OT connectors page. */
export function pickerOrigin(params: ParamReader): Route {
  const gatewayId = params.get('gateway') ?? '';
  return ID.test(gatewayId) ? gatewayTabRoute(gatewayId, params.get('file') ?? undefined) : { commands: ['/ot-connectors'], queryParams: {} };
}

/** A file on a gateway's tab, and the device its form showed. */
export interface TabDevice {
  gatewayId: string;
  tabType: string;
  device: string;
}

/** The device shown on the tab where Create from namespace was opened, by its address. */
export function originDevice(params: ParamReader): TabDevice | undefined {
  const [gatewayId, tabType, device] = ['gateway', 'file', 'device'].map(name => params.get(name) ?? '');
  return ID.test(gatewayId) && tabType && device ? { gatewayId, tabType, device } : undefined;
}

/** Whether `url` is the tab of that gateway with that file open. */
export function isTabOf({ gatewayId, tabType }: TabDevice, url: string): boolean {
  const [path, query] = url.split('#')[0].split('?');
  return path === gatewayTabRoute(gatewayId).commands.join('/') && new URLSearchParams(query).get('file') === tabType;
}
