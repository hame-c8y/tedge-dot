/**
 * The OPC UA security fields of the form: `security_policy` and `security_mode` in `[connection]`
 * and in each device's `protocol_address` as dropdowns, with what an empty field means there, and
 * the edit that keeps a mode valid when its policy becomes None. The settings drawers offer both
 * keys as one choice of a policy and a mode (`securityPairs`), written as two keys, with a hint
 * that says which pair applies when the choice is not set.
 *
 * The checks themselves are the config builder's (src/generated/config-builder.ts), the same the
 * connectors make, so the form shows them at the field like any other check error.
 */
import { getAt, opcuaDefaultMode, opcuaMode, opcuaPolicy, setAt, type Config } from '../generated/config-builder';
import { OPCUA_SECURITY_MODES, OPCUA_SECURITY_POLICIES } from '../generated/form-options';
import { type FieldChoice } from './form-model';

export type ChoiceMap = Readonly<Record<string, FieldChoice>>;

export interface SecurityChoices {
  connection: ChoiceMap;
  /** By device index. */
  devices: readonly ChoiceMap[];
}

const POLICIES = OPCUA_SECURITY_POLICIES.map(p => p.name);
const DEPRECATED: Readonly<Record<string, string>> = Object.fromEntries(
  OPCUA_SECURITY_POLICIES.filter(p => p.deprecated).map(p => [p.name, 'deprecated'])
);
const POLICY_PATH = /^(\/connection|\/device\/\d+\/protocol_address)\/security_policy$/;

const table = (value: unknown): Config =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Config) : {};

/** "Empty: sign_and_encrypt, the default of Basic256Sha256", for a policy value or no policy. */
function defaultModeHint(policyValue: unknown): string {
  const policy = policyValue === undefined ? 'None' : opcuaPolicy(policyValue)?.name;
  return policy ? `Empty: ${opcuaDefaultMode(policy)}, the default of ${policy}` : "Empty: the policy's default";
}

/** The dropdowns of the security fields, for `[connection]` and for each device. */
export function securityChoices(config: Config): SecurityChoices {
  const connection = table(config['connection']);
  const devices: unknown[] = Array.isArray(config['device']) ? config['device'] : [];
  const policyHint =
    connection['security_policy'] !== undefined ? `Empty: ${String(connection['security_policy'])}, the connection setting` : 'Empty: None';
  return {
    connection: {
      security_policy: { options: POLICIES, notes: DEPRECATED, hint: 'Empty: None' },
      security_mode: { options: OPCUA_SECURITY_MODES, hint: defaultModeHint(connection['security_policy']) },
    },
    devices: devices.map(device => {
      const own = table(table(device)['protocol_address']);
      let modeHint: string;
      if (own['security_policy'] !== undefined) {
        // A device with its own policy gets that policy's default mode, not the connection's.
        modeHint = defaultModeHint(own['security_policy']);
      } else if (connection['security_mode'] !== undefined) {
        modeHint = `Empty: ${String(connection['security_mode'])}, the connection setting`;
      } else {
        modeHint = defaultModeHint(connection['security_policy']);
      }
      return {
        security_policy: { options: POLICIES, notes: DEPRECATED, hint: policyHint },
        security_mode: { options: OPCUA_SECURITY_MODES, hint: modeHint },
      };
    }),
  };
}

/** A policy and a mode, chosen together as the security of a device or of `[connection]`. */
export interface SecurityPair {
  policy: string;
  mode: string;
  deprecated: boolean;
  /** "Basic256Sha256, Sign and encrypt" */
  label: string;
  /** "policy|mode" */
  value: string;
}

const MODE_LABELS: Readonly<Record<string, string>> = { none: 'None', sign: 'Sign', sign_and_encrypt: 'Sign and encrypt' };
const SIGNING_MODES = ['sign', 'sign_and_encrypt'];

function securityPair(policy: string, mode: string, deprecated: boolean): SecurityPair {
  const label = policy === 'None' && mode === 'none' ? 'None' : mode ? `${policy}, ${MODE_LABELS[mode] ?? mode}` : policy;
  return { policy, mode, deprecated, label, value: `${policy}|${mode}` };
}

/** None with none, the non-deprecated policies with sign and with sign_and_encrypt, then the deprecated ones with each mode. */
export function securityPairs(): SecurityPair[] {
  const signed = (deprecated: boolean) =>
    OPCUA_SECURITY_POLICIES.filter(p => p.name !== 'None' && p.deprecated === deprecated).flatMap(p =>
      SIGNING_MODES.map(mode => securityPair(p.name, mode, deprecated))
    );
  return [securityPair('None', 'none', false), ...signed(false), ...signed(true)];
}

/**
 * The pair a table (a device's protocol_address or [connection]) sets itself: its policy and its
 * mode, or the policy's default mode; undefined when it sets no policy. A value no pair has comes
 * back as a pair with that label, so the choice can still show it: a policy the connectors don't
 * know, a mode that doesn't fit the policy.
 */
export function pairOf(table: Config | undefined): SecurityPair | undefined {
  const values = table && typeof table === 'object' && !Array.isArray(table) ? table : {};
  const rawPolicy = values['security_policy'];
  if (rawPolicy === undefined) {
    return undefined;
  }
  const policy = opcuaPolicy(rawPolicy);
  const rawMode = values['security_mode'];
  const mode = rawMode === undefined ? (policy ? opcuaDefaultMode(policy.name) : undefined) : opcuaMode(rawMode);
  const known = securityPairs().find(p => p.policy === policy?.name && p.mode === mode);
  if (known) {
    return known;
  }
  const modeText = mode ?? (rawMode === undefined ? '' : String(rawMode));
  return securityPair(policy?.name ?? String(rawPolicy), modeText, policy?.deprecated ?? false);
}

/** The error of the pair set in the table at `base`, the policy's before the mode's. */
export function pairError(errors: ReadonlyMap<string, string>, base: string): string | undefined {
  return errors.get(`${base}/security_policy`) ?? errors.get(`${base}/security_mode`);
}

/** Whether the pair set in the table at `base` only waits for `allow_deprecated_security`. */
export function needsDeprecatedAllowed(errors: ReadonlyMap<string, string>, base: string): boolean {
  return !!errors.get(`${base}/security_policy`)?.includes('allow_deprecated_security');
}

/** The table with both keys written for `pair`, or both removed for undefined. */
export function withPair(table: Config, pair: SecurityPair | undefined): Config {
  const { security_policy: _policy, security_mode: _mode, ...rest } = table;
  if (!pair) {
    return rest;
  }
  const next: Config = { ...table, security_policy: pair.policy, security_mode: pair.mode };
  if (!pair.mode) {
    delete next['security_mode'];
  }
  return next;
}

/**
 * `[connection]` with another default pair. Allow deprecated security counts for every device, so
 * when it was switched on for a deprecated pair it goes with that pair (`left`), and comes back with
 * one; `saved` is its value in the file, which stays.
 */
export function switchDefaultPair(connection: Config, pair: SecurityPair | undefined, saved: unknown, left: boolean): { table: Config; left: boolean } {
  const table = withPair(connection, pair);
  const on = connection['allow_deprecated_security'] === true;
  if (pair?.deprecated) {
    return { table: left && !on ? { ...table, allow_deprecated_security: true } : table, left: false };
  }
  if (!on || saved === true || !pairOf(connection)?.deprecated) {
    return { table, left };
  }
  const { allow_deprecated_security: _on, ...rest } = table;
  return { table: saved === undefined ? rest : { ...rest, allow_deprecated_security: saved }, left: true };
}

/**
 * What applies when the choice of device d, or of `[connection]` (d undefined), is not set: "From
 * the connection: Basic256Sha256, Sign" when `[connection]` sets a policy for the device, else
 * "Default: None". The mode is one the table sets without a policy (Not set removes a mode set
 * with one), else the connection's, else the policy's default, as opcuaDeviceSecurity resolves them.
 */
export function pairHint(config: Config, d: number | undefined): string {
  const connection = table(config['connection']);
  const devices: unknown[] = Array.isArray(config['device']) ? config['device'] : [];
  const own = d === undefined ? connection : table(table(devices[d])['protocol_address']);
  const ownMode = own['security_policy'] === undefined ? own['security_mode'] : undefined;
  const policy = d === undefined ? undefined : connection['security_policy'];
  const mode = ownMode ?? (d === undefined ? undefined : connection['security_mode']);
  const applies = pairOf({ security_policy: policy ?? 'None', ...(mode !== undefined ? { security_mode: mode } : {}) });
  return policy !== undefined ? `From the connection: ${applies?.label}` : `Default: ${applies?.label}`;
}

/**
 * After an edit at `path`: when it set a policy to None, a mode set next to it to sign or
 * sign_and_encrypt becomes none, which is the only mode None allows.
 */
export function linkSecurity(config: Config, path: string): Config {
  const match = POLICY_PATH.exec(path);
  if (!match || config['connector']?.protocol !== 'opcua' || opcuaPolicy(getAt(config, path))?.name !== 'None') {
    return config;
  }
  const modePath = `${match[1]}/security_mode`;
  const mode = opcuaMode(getAt(config, modePath));
  return mode && mode !== 'none' ? setAt(config, modePath, 'none') : config;
}
