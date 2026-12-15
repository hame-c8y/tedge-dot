/**
 * The editor's checks of one file, for the editor page and a gateway's OT connectors tab: the
 * schema of its kind, the protocol a saved library must keep, and the point libraries a connector
 * file references, with what a point's method address needs from them.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type Config, METHOD_ADDRESS_KEYS } from '../generated/config-builder';
import { type LibraryCatalog, badReferences, resolveDevice } from './libraries';
import type { FileKind } from './naming';
import { type FieldProblem, type ValidationResult, describePointer, validateConnectorFile, validateLibraryFile } from './validation';

export interface FileChecks extends ValidationResult {
  /** Problems that do not block saving or installing, but need a look first. */
  warnings: FieldProblem[];
}

export interface FileCheckOptions {
  /** The libraries a connector file may reference; without it, references are not checked. */
  catalog?: LibraryCatalog;
  /** For a library whose type is fixed: the protocol the type names. */
  protocol?: string;
  /**
   * On a gateway's tab, a library name none of the catalog knows is a warning: a package can
   * install libraries the plugin doesn't know. A path stays a problem.
   */
  unknownLibrariesAsWarnings?: boolean;
}

export function checkFile(kind: FileKind, text: string, options: FileCheckOptions = {}): FileChecks {
  if (kind === 'library') {
    const result = validateLibraryFile(text);
    if (!result.config) {
      return { ...result, warnings: [] };
    }
    return { ...result, fields: [...result.fields, ...protocolProblems(result.config, options.protocol)], warnings: methodWarnings(result.config) };
  }
  const result = validateConnectorFile(text);
  if (!result.config || !options.catalog) {
    return { ...result, warnings: [] };
  }
  const bad = badReferences(result.config, options.catalog);
  const asWarning = (b: { path: boolean }) => !!options.unknownLibrariesAsWarnings && !b.path;
  return {
    ...result,
    fields: [...result.fields, ...bad.filter(b => !asWarning(b)).map(b => b.problem), ...methodProblems(result.config, options.catalog)],
    warnings: bad.filter(asWarning).map(b => b.problem),
  };
}

/** A library whose type is fixed must keep the protocol its type and path name. */
function protocolProblems(config: Config, fixed: string | undefined): FieldProblem[] {
  const protocol = config['library']?.protocol;
  if (!fixed || protocol === undefined || protocol === fixed) {
    return [];
  }
  const path = '/library/protocol';
  return [{ path, message: `must stay "${fixed}": the library's type and its folder on gateways name it`, label: describePointer(config, path) }];
}

/**
 * Whether a point has an OPC UA method's address, and only the libraries can tell if it is a
 * method: it sets no access, and no datatype or mode, which a method can't have. The shared check
 * reports the other points.
 */
function dependsOnLibraries(point: Config | undefined): boolean {
  const address = point?.['address'];
  return (
    !!address &&
    typeof address === 'object' &&
    METHOD_ADDRESS_KEYS.some(key => key in address) &&
    ['access', 'datatype', 'mode'].every(key => point?.[key] === undefined)
  );
}

/**
 * Method addresses on a device's points that patch no method point of its libraries (contract
 * §3.4): the connector refuses the whole file. Nothing for a device that lists a library the
 * plugin doesn't know, which could have the method.
 */
function methodProblems(config: Config, catalog: LibraryCatalog): FieldProblem[] {
  const protocol = config['connector']?.protocol;
  if (protocol !== 'opcua' || !Array.isArray(config['device'])) {
    return [];
  }
  return (config['device'] as Config[]).flatMap((device, d) => {
    // Without libraries, the shared check has reported it.
    if (!Array.isArray(device?.['points_from']) || !device['points_from'].length || !Array.isArray(device['point'])) {
      return [];
    }
    const points = (device['point'] as Config[]).map((point, p) => ({ point, p })).filter(({ point }) => dependsOnLibraries(point));
    if (!points.length) {
      return [];
    }
    const { inherited, missing } = resolveDevice({ ...device, point: [] }, protocol, catalog);
    if (missing.length) {
      return [];
    }
    const methods = new Set(inherited.filter(i => i.point['access'] === 'call_method').map(i => i.point['id']));
    return points
      .filter(({ point }) => !methods.has(point['id']))
      .flatMap(({ point, p }) =>
        METHOD_ADDRESS_KEYS.filter(key => key in point['address']).map(key => {
          const path = `/device/${d}/point/${p}/address/${key}`;
          return { path, message: 'applies only to a call_method point', label: describePointer(config, path) };
        })
      );
  });
}

/**
 * The same in a library, as a warning: the point can patch a method point of a library that a
 * device lists before this one, which the library can't know.
 */
function methodWarnings(config: Config): FieldProblem[] {
  if (config['library']?.protocol !== 'opcua' || !Array.isArray(config['point'])) {
    return [];
  }
  return (config['point'] as Config[]).flatMap((point, p) => {
    const path = `/point/${p}/access`;
    return dependsOnLibraries(point) ? [{ path, message: 'is not set; a method address needs "call_method"', label: describePointer(config, path) }] : [];
  });
}
