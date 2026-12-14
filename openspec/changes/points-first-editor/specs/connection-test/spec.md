## Purpose

Defines how a gateway tests the connection to an OPC UA server on request from Cumulocity and
reports the server and the endpoints it offers, so that a user can choose a security setting that
works before a device is installed.

## ADDED Requirements

### Requirement: Connection test operation
The gateway SHALL accept a `c8y_TestConnection` operation with `protocol` and `endpoint`. For
`protocol = "opcua"` it SHALL ask the server at `endpoint`, from the gateway, for its endpoints
with the OPC UA discovery service, over a channel without security, and SHALL complete the
operation with the result in its fragment: the server's application name and application URI,
and for each endpoint, in the server's order, its URL, security policy, security mode and the
sign-in types it accepts (`anonymous`, `user_name`, `certificate`).

#### Scenario: Server reachable
- **WHEN** Cumulocity sends `{"c8y_TestConnection": {"protocol": "opcua", "endpoint": "opc.tcp://10.0.4.21:4840"}}` to gateway `gw-1`, and the server offers `None` with `none`, and `Basic256Sha256` with `sign` and with `sign_and_encrypt`
- **THEN** the operation is SUCCESSFUL, and its fragment holds the server's application name and URI and three endpoints, each with its policy, mode and sign-in types

### Requirement: Nothing but the endpoints
The operation SHALL NOT accept credentials, a security policy or a mode. The gateway SHALL NOT
sign in, open a session or read anything else from the server, and SHALL neither need nor change
a connector file.

#### Scenario: Password in the operation
- **WHEN** the operation carries a `password` or `security_policy` field
- **THEN** the gateway ignores it, and the result is the same as without it

### Requirement: Test failures
The operation SHALL fail with a reason a user can act on, naming the endpoint: when `endpoint` is
missing or not an `opc.tcp://` URL, when `protocol` is not `opcua`, when the host name does not
resolve, when the connection is refused, when nothing answers within 10 seconds, and when the
answer is not OPC UA.

#### Scenario: Nothing listening
- **WHEN** the operation names `opc.tcp://10.0.4.21:4841` and the host refuses the connection
- **THEN** the operation FAILS with a reason that names `opc.tcp://10.0.4.21:4841` and says the connection was refused

#### Scenario: Other protocol
- **WHEN** the operation has `protocol = "modbus"`
- **THEN** the operation FAILS and says that the test supports only OPC UA

### Requirement: Test announced on gateways
A gateway with either tedge-dot package installed, `tedge-dot-c` or `tedge-dot-rs`, SHALL support
`c8y_TestConnection` and announce it with its supported operations, and SHALL run the test with
the package's own `tedge-dot` command, without another tool to install.

#### Scenario: Gateway with the C build
- **WHEN** `tedge-dot-c` is installed on gateway `gw-1`
- **THEN** `c8y_TestConnection` is among `gw-1`'s supported operations
