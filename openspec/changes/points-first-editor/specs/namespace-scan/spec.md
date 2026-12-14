## MODIFIED Requirements

### Requirement: Scan operation
The gateway SHALL accept a `c8y_ScanAddressSpace` operation that names an OPC UA device in
`device`: a device of its connector files, or with `file` the device of an uploaded connector
file, as "Scan of a device before it is installed" describes. The other parameters SHALL be
optional: `root` (default `i=85`), `depth` (number or `unlimited`, default `unlimited`), `include`
and `exclude` (lists of browse-path globs), `type` (node classes, default `Variable,Method`, with
the objects above them), `max_children` and `file`.

#### Scenario: Scan with a scope
- **WHEN** Cumulocity sends `{"c8y_ScanAddressSpace": {"device": "plc-7", "include": ["Objects/Factory/Line1/**"]}}` to gateway `gw-1`
- **THEN** `gw-1` scans only the branches of `plc-7`'s server that match the pattern

#### Scenario: Scan without a scope
- **WHEN** Cumulocity sends `{"c8y_ScanAddressSpace": {"device": "plc-7"}}` to `gw-1`
- **THEN** `gw-1` scans `plc-7`'s server from `Objects` with unlimited depth

#### Scenario: No device
- **WHEN** the operation has no `device`
- **THEN** the operation FAILS and says that `device` is required

### Requirement: Device connection settings
The scan SHALL connect with the settings of the device in the connector file that defines it, on
the gateway or uploaded with `file`: the endpoint, security policy and mode, user name and
password file, and the gateway's application certificate. The operation SHALL NOT
accept connection settings or credentials in its fields.

#### Scenario: Secured server
- **WHEN** `plc-7` connects with `Basic256Sha256`, `SignAndEncrypt` and a user with a password file
- **THEN** the scan connects with the same policy, mode, user and password file

#### Scenario: Connection fields in the operation
- **WHEN** the operation carries an `endpoint` or `password` field
- **THEN** the gateway ignores it and connects with the connector file's settings

## ADDED Requirements

### Requirement: Scan of a device before it is installed
The `c8y_ScanAddressSpace` operation SHALL accept an optional `file`: the id of a connector file
uploaded to Cumulocity that defines the device named in `device`. With `file`, the gateway SHALL
download that file through its Cumulocity proxy and connect with the device's settings in it, as
it does for a device of its own connector files, and SHALL leave its connector files and running
connectors unchanged. It SHALL delete the uploaded file from Cumulocity once it has read it, and
its own copy when the scan ends, whatever the outcome. `pause_connector` SHALL have no effect with
`file`, as no connector runs the device. Without `file`, the device SHALL come from the gateway's
connector files as before.

#### Scenario: New device
- **WHEN** Cumulocity sends `{"c8y_ScanAddressSpace": {"device": "Pump02", "file": "8812"}}` to `gw-1`, whose connector files don't define `Pump02`, and binary `8812` is a connector file that does
- **THEN** `gw-1` scans `Pump02`'s server with the endpoint, security and sign-in from binary `8812`, uploads the namespace file as a child addition of `gw-1`, and binary `8812` is gone

#### Scenario: File without the device
- **WHEN** the file that `file` names doesn't define the device named in `device`
- **THEN** the operation FAILS and says that the uploaded file has no device of that name, and nothing is scanned
