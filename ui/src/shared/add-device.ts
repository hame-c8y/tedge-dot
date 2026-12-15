/**
 * Add device (spec "Adding a device" and "Points for a new device", design "Add device"): the
 * [[device]] table the drawer's steps Connect, Points and Review build, the check of its name, the
 * files it can go to, and Save as library.
 *
 * A device name is the device's MQTT topic level, `te/device/<name>` (contract §3.1), so it holds
 * no `/`, `+` or `#`, and it is unique in its connector file, a disabled device's included
 * (contract §3.3). A library name follows naming.ts, as Add file names a library; the device
 * references it by name in `points_from` (contract §3.4) and the library holds only `[library]`
 * and its points. A new file is the config builder's template (`newConfig`) with the device in
 * place of the template's.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { newConfig, type Config, type ProtocolId } from '../generated/config-builder';
import { type ManagedFile, isValidConnectorName, isValidName, libraryFile, normalizeName } from './naming';
import { LIST_PROTOCOLS } from './point-list';
import { serviceNameOf } from './service-name';

/** Where new points come from. */
export type PointSource = 'server' | 'library' | 'list';

/** The sources of a protocol, in the order Add device and Add points offer them; a list needs an address in one cell. */
export function pointSources(protocol: string): PointSource[] {
  return [...(protocol === 'opcua' ? (['server'] as const) : []), 'library', ...(LIST_PROTOCOLS.includes(protocol) ? (['list'] as const) : [])];
}

/** What the drawer's steps collect for a new device. */
export interface NewDeviceDraft {
  protocol: string;
  name: string;
  protocolAddress: Config;
  /** Where the points come from. */
  source: PointSource;
  library?: string;
  points: readonly Config[];
  saveAsLibrary?: { name: string; type?: string };
}

/** Characters a topic level can't hold: the level separator and the wildcards. */
const NOT_IN_A_NAME = /[/+#]/;

/** The longest file name naming.ts allows. */
const MAX_NAME = 100;

const devicesOf = (config: Config | undefined): Config[] => (Array.isArray(config?.['device']) ? config['device'] : []);

/**
 * "Name needed", "The file has a device of that name" (`config` is the target file, undefined
 * for a new one), or the character the name can't have. Surrounding spaces don't count, as
 * `deviceTable` drops them.
 */
export function deviceNameProblem(config: Config | undefined, name: string): string | undefined {
  const trimmed = name.trim();
  if (!trimmed) {
    return 'Name needed';
  }
  const bad = NOT_IN_A_NAME.exec(trimmed);
  if (bad) {
    return `A name can't have "${bad[0]}"`;
  }
  return devicesOf(config).some(d => d?.['name'] === trimmed) ? 'The file has a device of that name' : undefined;
}

/**
 * The library the device references: the chosen one for the source Library, else the one Save as
 * library creates; undefined when the device holds its points itself.
 */
function referencedLibrary(draft: NewDeviceDraft): string | undefined {
  const name = draft.source === 'library' ? draft.library : draft.saveAsLibrary?.name;
  return name === undefined ? undefined : normalizeName(name) || undefined;
}

/**
 * The [[device]] table: name, protocol_address, then `points_from = [library]` (source library,
 * or saveAsLibrary) or the points. The address keeps only keys with a value, and a device without
 * points gets no `point` key.
 */
export function deviceTable(draft: NewDeviceDraft): Config {
  const address = Object.fromEntries(
    Object.entries(draft.protocolAddress ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '')
  );
  const device: Config = { name: draft.name.trim(), protocol_address: structuredClone(address) };
  const library = referencedLibrary(draft);
  if (library) {
    device['points_from'] = [library];
  } else if (draft.source !== 'library' && draft.points.length) {
    device['point'] = draft.points.map(p => structuredClone(p));
  }
  return device;
}

/** The config with the device appended (a new last device). */
export function withNewDevice(config: Config, device: Config): Config {
  return { ...config, device: [...devicesOf(config), structuredClone(device)] };
}

export type TargetKind = 'open' | 'file' | 'new';

export interface AddTarget {
  kind: TargetKind;
  /** file name without .toml, for open and file */
  name?: string;
}

/**
 * On the tab: the open file when it has the protocol, the gateway's other connector files of the
 * protocol (in the order given, once each), a new file. Under Management: the open file only.
 */
export function targetsFor(
  host: 'tab' | 'management',
  protocol: string,
  open: { name: string; protocol: string | undefined },
  gatewayFiles: readonly { name: string; protocol: string | undefined }[]
): AddTarget[] {
  if (host === 'management') {
    return [{ kind: 'open', name: open.name }];
  }
  const targets: AddTarget[] = open.protocol === protocol ? [{ kind: 'open', name: open.name }] : [];
  const listed = new Set([open.name]);
  for (const file of gatewayFiles) {
    if (file.protocol === protocol && !listed.has(file.name)) {
      listed.add(file.name);
      targets.push({ kind: 'file', name: file.name });
    }
  }
  targets.push({ kind: 'new' });
  return targets;
}

/**
 * A point library holding the points: [library] with the protocol and type, then the points
 * without per-device keys. `namespaces` is the OPC UA namespace table the points' node ids were
 * written against (OPC UA connector spec §3.9); other protocols have none.
 */
export function libraryFromPoints(protocol: string, points: readonly Config[], type?: string, namespaces?: readonly string[]): Config {
  const library: Config = { protocol };
  const declared = type?.trim();
  if (declared) {
    library['type'] = declared;
  }
  if (protocol === 'opcua' && namespaces?.length) {
    library['namespaces'] = [...namespaces];
  }
  return { library, point: points.map(p => structuredClone(p)) };
}

/**
 * What Save as library creates on Add: the repository entry's file (`tedge-dot-points.<protocol>.<name>`)
 * and the library, with the device's OPC UA namespace table; undefined without Save as library
 * or with the source Library. Its name is the one `deviceTable` references.
 */
export function savedLibrary(draft: NewDeviceDraft): { file: ManagedFile; library: Config } | undefined {
  const name = draft.source === 'library' ? undefined : referencedLibrary(draft);
  if (!name) {
    return undefined;
  }
  const namespaces = draft.protocolAddress?.['namespaces'];
  return {
    file: libraryFile(draft.protocol, name),
    library: libraryFromPoints(draft.protocol, draft.points, draft.saveAsLibrary?.type, Array.isArray(namespaces) ? namespaces : undefined),
  };
}

/**
 * Library names as the repository allows them (naming.ts): "Name needed", the rule for the
 * characters, "Up to 100 characters", or "A point library has that name" when `taken` (the
 * protocol's known libraries) has it. A trailing `.toml` and surrounding spaces don't count.
 */
export function libraryNameProblem(name: string, taken: readonly string[]): string | undefined {
  const normalized = normalizeName(name);
  if (!normalized) {
    return 'Name needed';
  }
  if (!isValidName(normalized)) {
    return normalized.length > MAX_NAME
      ? `Up to ${MAX_NAME} characters`
      : 'Letters, digits, ".", "_" and "-", starting with a letter or digit';
  }
  return taken.includes(normalized) ? 'A point library has that name' : undefined;
}

/**
 * A new connector file of the protocol holding only the device (newConfig without its template
 * device). With the new file's name, the service name follows it (`tedge-dot-<name>`), as Add
 * file names a new file's service.
 */
export function newFileWith(protocol: string, device: Config, fileName?: string): Config {
  const config = newConfig(protocol as ProtocolId);
  const name = fileName === undefined ? undefined : normalizeName(fileName);
  const connector =
    name && isValidConnectorName(name) ? { ...config['connector'], service_name: serviceNameOf(name) } : config['connector'];
  return { ...config, connector, device: [structuredClone(device)] };
}
