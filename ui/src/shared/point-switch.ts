/**
 * The point drawer's two switches, Access between a value and a method, and Read by between a
 * subscription and a cyclic read: each side has settings the other can't have. A switch takes
 * them out of the point, so that the file never keeps what no longer applies, and going back
 * brings them back: the arrow keys on a closed select run through its options, and a passing
 * choice must not cost the node ID.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { METHOD_ADDRESS_KEYS, SCHEMA, getAt, protocolInfo, setAt, type Config } from '../generated/config-builder';
import { readByOf, withReadBy } from './transmit';

export type Side = 'value' | 'method' | 'subscription' | 'cyclic';

/** What the switches took out of a point, by the side it belongs to: each value with its path below the point. */
export type TakenOut = ReadonlyMap<Side, readonly (readonly [path: string, value: unknown])[]>;

export const NOTHING_TAKEN: TakenOut = new Map();

export interface Switched {
  point: Config;
  taken: TakenOut;
}

/** The paths below `at` whose rule is `false`: the contract's way to refuse a key. */
const refused = (properties: Record<string, any> | undefined, at = ''): string[] =>
  Object.entries(properties ?? {}).flatMap(([key, rule]) => (rule === false ? [`${at}/${key}`] : refused(rule?.properties, `${at}/${key}`)));
const methodRule = (rules: any[] | undefined) => rules?.find(rule => rule?.if?.properties?.access?.const === 'call_method')?.then;

/** The settings the contract refuses for a method (contract §3.1). */
const REFUSED_PATHS = refused(methodRule(SCHEMA.$defs.point.allOf)?.properties);
/** Those, and what only a value's samples use. */
const VALUE_PATHS = [...REFUSED_PATHS, '/unit', '/meta/measurement', '/meta/alarm', '/meta/event'];

/** The address keys that only a value, or only a method, of the protocol has (OPC UA connector spec §3.10). */
function addressPaths(protocol: string, of: 'value' | 'method'): string[] {
  const rule = methodRule(protocolInfo(protocol).pointRules);
  if (!rule) {
    return [];
  }
  return of === 'value' ? refused(rule.properties?.address?.properties, '/address') : METHOD_ADDRESS_KEYS.map(key => `/address/${key}`);
}

/**
 * What a connector refuses of a library's point once a device's point, `patch`, makes it a method
 * or a value (contract §3.4): `settings` that the patch can't take away, or only the `address`,
 * which the patch can replace as a whole with its own. A key the patch sets itself doesn't count:
 * it is checked as the patch's own.
 */
export function refusedAfterPatch(protocol: string, library: Config, patch: Config, as: 'value' | 'method'): 'settings' | 'address' | undefined {
  const settings = as === 'method' ? REFUSED_PATHS.filter(path => getAt(library, path) !== undefined) : [];
  if (settings.length) {
    return settings.some(path => getAt(patch, path) === undefined) ? 'settings' : undefined;
  }
  const other = addressPaths(protocol, as === 'method' ? 'value' : 'method');
  return patch['address'] === undefined && other.some(path => getAt(library, path) !== undefined) ? 'address' : undefined;
}

/** The point without `paths`, which go to the side `from`, and with what was taken for `to`, unless it has a value there now. */
function swap(point: Config, from: Side, to: Side, paths: readonly string[], taken: TakenOut): Switched {
  const out = paths.flatMap((path): [string, unknown][] => {
    const value = getAt(point, path);
    return value === undefined ? [] : [[path, value]];
  });
  let next = out.reduce((p, [path]) => setAt(p, path, undefined), point);
  for (const [path, value] of taken.get(to) ?? []) {
    if (getAt(next, path) === undefined) {
      next = setAt(next, path, value);
    }
  }
  const left = new Map(taken).set(from, out);
  left.delete(to);
  return { point: next, taken: left };
}

/** The point, whose `access` is set already, as it can be after Access changed between a value and a method. */
export function switchAccess(protocol: string, point: Config, to: 'value' | 'method', taken: TakenOut): Switched {
  return to === 'method'
    ? swap(point, 'value', 'method', [...VALUE_PATHS, ...addressPaths(protocol, 'value')], taken)
    : swap(point, 'method', 'value', addressPaths(protocol, 'method'), taken);
}

/**
 * An error that no field of Read by shows, for the choice itself: of `subscribe`, or of the interval
 * that the other choice uses, with its key.
 */
export function readByError(errors: ReadonlyMap<string, string>, base: string, readBy: 'subscription' | 'cyclic'): string | undefined {
  const other = readBy === 'subscription' ? 'poll_interval' : 'sampling_interval';
  const message = errors.get(`${base}/${other}`);
  return errors.get(`${base}/subscribe`) ?? (message && `${other}: ${message}`);
}

/**
 * The point read the other way, without the interval only the former way uses: a connector takes
 * a `poll_interval` for the sampling interval of a subscription that has none of its own.
 * `libraryPoint` is the point it patches, as for `withReadBy`.
 */
export function switchReadBy(protocol: string, point: Config, to: 'subscription' | 'cyclic', taken: TakenOut, libraryPoint?: Config): Switched {
  const next = withReadBy(point, to, libraryPoint);
  if (readByOf(protocol, { ...libraryPoint, ...point }) === to) {
    return { point: next, taken };
  }
  return to === 'cyclic'
    ? swap(next, 'subscription', 'cyclic', ['/sampling_interval'], taken)
    : swap(next, 'cyclic', 'subscription', ['/poll_interval'], taken);
}
