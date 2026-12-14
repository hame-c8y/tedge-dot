import { emitToml, getAt, newConfig, parseToml, setAt, type Config } from '../generated/config-builder';
import { linkSecurity, pairHint, pairOf, securityChoices, securityPairs, withPair } from './opcua-security';
import { validateConnectorFile } from './validation';

const opcua = (address: Record<string, unknown> = {}, connection: Record<string, unknown> = {}): Config => {
  let config = newConfig('opcua');
  for (const [key, value] of Object.entries(address)) config = setAt(config, `/device/0/protocol_address/${key}`, value);
  for (const [key, value] of Object.entries(connection)) config = setAt(config, `/connection/${key}`, value);
  return config;
};
const device = '/device/0/protocol_address';

describe('securityChoices', () => {
  it('offers the policies with the deprecated ones last and marked, and the modes', () => {
    const { security_policy, security_mode } = securityChoices(opcua()).devices[0];
    expect(security_policy.options).toEqual(['None', 'Basic256Sha256', 'Aes128_Sha256_RsaOaep', 'Aes256_Sha256_RsaPss', 'Basic128Rsa15', 'Basic256']);
    expect(security_policy.notes).toEqual({ Basic128Rsa15: 'deprecated', Basic256: 'deprecated' });
    expect(security_mode.options).toEqual(['none', 'sign', 'sign_and_encrypt']);
  });

  it('says what an empty field means at the connection', () => {
    expect(securityChoices(opcua()).connection['security_policy'].hint).toBe('Empty: None');
    expect(securityChoices(opcua()).connection['security_mode'].hint).toBe('Empty: none, the default of None');
    expect(securityChoices(opcua({}, { security_policy: 'Basic256Sha256' })).connection['security_mode'].hint).toBe(
      'Empty: sign_and_encrypt, the default of Basic256Sha256'
    );
  });

  it('says what an empty field means on a device', () => {
    const hints = (config: Config) => {
      const d = securityChoices(config).devices[0];
      return [d['security_policy'].hint, d['security_mode'].hint];
    };
    expect(hints(opcua())).toEqual(['Empty: None', 'Empty: none, the default of None']);
    expect(hints(opcua({}, { security_policy: 'Basic256Sha256' }))).toEqual([
      'Empty: Basic256Sha256, the connection setting',
      'Empty: sign_and_encrypt, the default of Basic256Sha256',
    ]);
    expect(hints(opcua({}, { security_policy: 'Basic256Sha256', security_mode: 'sign' }))).toEqual([
      'Empty: Basic256Sha256, the connection setting',
      'Empty: sign, the connection setting',
    ]);
    // A device with its own policy gets that policy's default mode, not the connection's.
    expect(hints(opcua({ security_policy: 'Aes256_Sha256_RsaPss' }, { security_mode: 'sign' }))[1]).toBe(
      'Empty: sign_and_encrypt, the default of Aes256_Sha256_RsaPss'
    );
    expect(hints(opcua({ security_policy: 'basic256' }))[1]).toBe("Empty: the policy's default");
  });
});

describe('linkSecurity', () => {
  it('sets a mode next to a policy that became None to none', () => {
    const config = opcua({ security_policy: 'None', security_mode: 'sign_and_encrypt' });
    expect(linkSecurity(config, `${device}/security_policy`)['device'][0]['protocol_address']['security_mode']).toBe('none');
    const connection = opcua({}, { security_policy: 'None', security_mode: 'sign' });
    expect(linkSecurity(connection, '/connection/security_policy')['connection']['security_mode']).toBe('none');
  });

  it('changes nothing else', () => {
    const secure = opcua({ security_policy: 'Basic256Sha256', security_mode: 'none' });
    expect(linkSecurity(secure, `${device}/security_policy`)).toBe(secure);
    const unset = opcua({ security_policy: 'None' });
    expect(linkSecurity(unset, `${device}/security_policy`)).toBe(unset);
    const other = opcua({ security_policy: 'None', security_mode: 'sign' });
    expect(linkSecurity(other, `${device}/endpoint`)).toBe(other);
  });
});

describe('security checks in the editor', () => {
  const text = (address: string) => `[connector]
protocol     = "opcua"
service_name = "tedge-dot-opcua-line"

[[device]]
name             = "Pump01"
protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/", ${address} }
`;

  it('shows a mode that does not fit the policy at the mode field', () => {
    const result = validateConnectorFile(text('security_policy = "Basic256Sha256", security_mode = "none"'));
    expect(result.fields).toEqual([
      expect.objectContaining({ path: `${device}/security_mode`, label: 'device "Pump01" › protocol_address › security_mode' }),
    ]);
  });

  it('flags a deprecated policy without allow_deprecated_security', () => {
    expect(validateConnectorFile(text('security_policy = "Basic256"')).fields.map(f => f.path)).toEqual([`${device}/security_policy`]);
    expect(validateConnectorFile(text('security_policy = "Basic256", allow_deprecated_security = true')).fields).toEqual([]);
  });
});

describe('security pairs', () => {
  const pump01 = (address: string, connection = '') => `[connector]
protocol     = "opcua"
service_name = "tedge-dot-opcua-line"
${connection}
[[device]]
name             = "Pump01"
protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/"${address ? `, ${address}` : ''} }
`;
  const pair = (label: string) => securityPairs().find(p => p.label === label);

  it('offers None, the policies with Sign and with Sign and encrypt, then the deprecated ones', () => {
    expect(securityPairs().map(p => p.label)).toEqual([
      'None',
      'Basic256Sha256, Sign',
      'Basic256Sha256, Sign and encrypt',
      'Aes128_Sha256_RsaOaep, Sign',
      'Aes128_Sha256_RsaOaep, Sign and encrypt',
      'Aes256_Sha256_RsaPss, Sign',
      'Aes256_Sha256_RsaPss, Sign and encrypt',
      'Basic128Rsa15, Sign',
      'Basic128Rsa15, Sign and encrypt',
      'Basic256, Sign',
      'Basic256, Sign and encrypt',
    ]);
    expect(securityPairs().filter(p => p.deprecated).map(p => p.value)).toEqual([
      'Basic128Rsa15|sign',
      'Basic128Rsa15|sign_and_encrypt',
      'Basic256|sign',
      'Basic256|sign_and_encrypt',
    ]);
    expect(pair('None')).toEqual({ policy: 'None', mode: 'none', deprecated: false, label: 'None', value: 'None|none' });
  });

  it('offers only pairs the connectors accept', () => {
    for (const p of securityPairs()) {
      const allow = p.deprecated ? ', allow_deprecated_security = true' : '';
      const text = pump01(`security_policy = "${p.policy}", security_mode = "${p.mode}"${allow}`);
      expect(validateConnectorFile(text).fields).toEqual([]);
    }
  });

  it("reads a table's pair, with the policy's default mode when it sets none", () => {
    expect(pairOf({ security_policy: 'Basic256Sha256', security_mode: 'sign' })).toEqual(pair('Basic256Sha256, Sign'));
    expect(pairOf({ security_policy: 'Basic256Sha256' })).toEqual(pair('Basic256Sha256, Sign and encrypt'));
    expect(pairOf({ security_policy: 'None' })).toEqual(pair('None'));
    expect(pairOf({ security_policy: 'http://opcfoundation.org/UA/SecurityPolicy#Basic256', security_mode: 'SignAndEncrypt' })).toEqual(
      pair('Basic256, Sign and encrypt')
    );
  });

  it('has no pair without a policy', () => {
    expect(pairOf(undefined)).toBeUndefined();
    expect(pairOf({})).toBeUndefined();
    expect(pairOf({ endpoint: 'opc.tcp://127.0.0.1:4840/', security_mode: 'sign' })).toBeUndefined();
  });

  it('shows a value no pair has with its own label', () => {
    expect(pairOf({ security_policy: 'Basic256Sha256', security_mode: 'none' })).toEqual({
      policy: 'Basic256Sha256',
      mode: 'none',
      deprecated: false,
      label: 'Basic256Sha256, None',
      value: 'Basic256Sha256|none',
    });
    expect(pairOf({ security_policy: 'basic256' })).toEqual({
      policy: 'basic256',
      mode: '',
      deprecated: false,
      label: 'basic256',
      value: 'basic256|',
    });
    expect(pairOf({ security_policy: 'None', security_mode: 'sign' })?.label).toBe('None, Sign');
    const unknownMode = pairOf({ security_policy: 'Basic256', security_mode: 'encrypt' });
    expect(unknownMode).toMatchObject({ deprecated: true, label: 'Basic256, encrypt' });
  });

  it('writes the pair as two keys (Pump01 chooses None)', () => {
    const config = parseToml(pump01('security_policy = "Basic256Sha256", security_mode = "sign"'));
    const after = setAt(config, device, withPair(getAt(config, device), pair('None')));
    expect(getAt(after, device)).toEqual({ endpoint: 'opc.tcp://127.0.0.1:4840/', security_policy: 'None', security_mode: 'none' });
    expect(emitToml(after)).toContain('security_policy = "None", security_mode = "none"');
    expect(validateConnectorFile(emitToml(after)).fields).toEqual([]);
  });

  it('writes a mode next to a policy that had none, and removes both for Not set', () => {
    const address = { endpoint: 'opc.tcp://127.0.0.1:4840/', security_policy: 'Basic256Sha256' };
    expect(withPair(address, pair('Aes256_Sha256_RsaPss, Sign'))).toEqual({
      endpoint: 'opc.tcp://127.0.0.1:4840/',
      security_policy: 'Aes256_Sha256_RsaPss',
      security_mode: 'sign',
    });
    expect(withPair({ ...address, security_mode: 'sign' }, undefined)).toEqual({ endpoint: 'opc.tcp://127.0.0.1:4840/' });
    expect(withPair({ ...address, security_mode: 'sign' }, pairOf({ security_policy: 'basic256' }))).toEqual({
      endpoint: 'opc.tcp://127.0.0.1:4840/',
      security_policy: 'basic256',
    });
    expect(address).toEqual({ endpoint: 'opc.tcp://127.0.0.1:4840/', security_policy: 'Basic256Sha256' });
  });

  it('flags a deprecated pair without allow_deprecated_security at the policy', () => {
    const config = parseToml(pump01(''));
    const after = setAt(config, device, withPair(getAt(config, device), pair('Basic256, Sign')));
    expect(validateConnectorFile(emitToml(after)).fields.map(f => f.path)).toEqual([`${device}/security_policy`]);
  });

  it('says which pair applies when the choice is not set', () => {
    expect(pairHint(parseToml(pump01('')), 0)).toBe('Default: None');
    expect(pairHint(parseToml(pump01('')), undefined)).toBe('Default: None');
    const connection = parseToml(pump01('', '\n[connection]\nsecurity_policy = "Basic256Sha256"\nsecurity_mode = "sign"\n'));
    expect(pairHint(connection, 0)).toBe('From the connection: Basic256Sha256, Sign');
    expect(pairHint(connection, undefined)).toBe('Default: None');
    const policyOnly = parseToml(pump01('', '\n[connection]\nsecurity_policy = "Basic256Sha256"\n'));
    expect(pairHint(policyOnly, 0)).toBe('From the connection: Basic256Sha256, Sign and encrypt');
    // A mode the device sets without a policy stays when its choice is not set; one set with a policy goes.
    expect(pairHint(setAt(policyOnly, `${device}/security_mode`, 'sign'), 0)).toBe('From the connection: Basic256Sha256, Sign');
    const own = setAt(setAt(connection, `${device}/security_policy`, 'Basic256'), `${device}/security_mode`, 'sign_and_encrypt');
    expect(pairHint(own, 0)).toBe('From the connection: Basic256Sha256, Sign');
  });
});
