/**
 * The editor's checks of one file, for the editor page and a gateway's OT connectors tab: the
 * schema of its kind, the protocol a saved library must keep, the point libraries a connector file
 * references, and the conditions of alarms and events.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type Config, getAt } from '../generated/config-builder';
import { type LibraryCatalog, badReferences } from './libraries';
import type { FileKind } from './naming';
import { conditionFindings } from './point-meta';
import { type PointRow, deviceRows, libraryRows } from './points-model';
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
    const conditions = conditionProblems(result.config, libraryRows(result.config));
    return { ...result, fields: [...result.fields, ...protocolProblems(result.config, options.protocol), ...conditions.fields], warnings: conditions.warnings };
  }
  const result = validateConnectorFile(text);
  if (!result.config) {
    return { ...result, warnings: [] };
  }
  const config = result.config;
  const bad = options.catalog ? badReferences(config, options.catalog) : [];
  const asWarning = (b: { path: boolean }) => !!options.unknownLibrariesAsWarnings && !b.path;
  const devices: Config[] = Array.isArray(config['device']) ? config['device'] : [];
  const conditions = conditionProblems(config, devices.flatMap((device, d) => (hasConditions(device) ? deviceRows(config, d, options.catalog) : [])));
  return {
    ...result,
    fields: [...result.fields, ...bad.filter(b => !asWarning(b)).map(b => b.problem), ...conditions.fields],
    warnings: [...bad.filter(asWarning).map(b => b.problem), ...conditions.warnings],
  };
}

/** Whether a point of the device declares an alarm or event itself: most files need no second look. */
function hasConditions(device: Config): boolean {
  const points: Config[] = Array.isArray(device?.['point']) ? device['point'] : [];
  return points.some(p => p?.['meta']?.['alarm'] !== undefined || p?.['meta']?.['event'] !== undefined);
}

/**
 * The alarm and event conditions of the file's own points: one without its value is a problem, one
 * that never or always holds a warning. A point that patches a library's is read as the device gets
 * it, for its value's type, and only what this file declares counts.
 */
function conditionProblems(config: Config, rows: readonly PointRow[]): { fields: FieldProblem[]; warnings: FieldProblem[] } {
  const fields: FieldProblem[] = [];
  const warnings: FieldProblem[] = [];
  for (const row of rows) {
    for (const { path: at, message, blocks } of row.path ? conditionFindings(row.point) : []) {
      const path = `${row.path}${at}`;
      if (getAt(config, path) !== undefined) {
        (blocks ? fields : warnings).push({ path, message, label: describePointer(config, path) });
      }
    }
  }
  return { fields, warnings };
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
