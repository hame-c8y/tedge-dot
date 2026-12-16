# device-management-ui Specification

## Purpose

Defines the Device Management plugin that keeps connector files in the configuration repository,
checks and edits them in one place, registers them on gateways and installs them, without changes
on the gateways.

## Requirements

### Requirement: OT connectors page
The plugin SHALL add "OT connectors" to the Management menu, after "Configuration repository". The
page SHALL list, as connector files, the configuration repository entries whose configuration type
starts with `tedge-dot-` but not with `tedge-dot-points.`, and no other entries. Each row SHALL
show the entry's name, description, file name (the type without the prefix), device type and last
update.

#### Scenario: Mixed repository
- **WHEN** the repository holds entries of the types `tedge-dot-opcua-pump`, `tedge.toml` and `mosquitto.conf`
- **THEN** the page lists only the `tedge-dot-opcua-pump` entry

### Requirement: Create and edit entries
Users SHALL be able to add an entry with a name, a description, a file name, an optional device
type and content, and to edit an entry's content in a code editor with TOML highlighting or in a
form. The file
name SHALL match `[A-Za-z0-9][A-Za-z0-9._-]*` and SHALL NOT start with `points.`, which point
libraries use. A saved entry SHALL have the configuration type `tedge-dot-<file name>` and point to
an uploaded binary with the content.

#### Scenario: New entry
- **WHEN** a user adds the file name `line-3` with valid content
- **THEN** the repository holds an entry of type `tedge-dot-line-3` whose binary is that content

#### Scenario: Invalid file name
- **WHEN** a user enters the file name `../tedge`
- **THEN** the form refuses it and nothing is saved

### Requirement: Form view
The editor SHALL offer a form view and a TOML view of the same content. The form SHALL cover the
sections of the docs site's config builder: `[connector]` with `report`, `measurement` and
`grouping`, `[mqtt]`, `[connection]`, and each `[[device]]` with its settings, `protocol_address`
and points, with the builder's help text for each field. It SHALL show a schema error at the field
it concerns, add and remove devices and points, and switch the protocol. Keys the form does not
show SHALL be kept. A form edit SHALL change only the text it concerns, keeping the file's comments
and layout. When an edit cannot be written that way, the editor SHALL ask before it rewrites the
whole file in the config builder's layout. Files SHALL open in the form unless the form cannot
read them.

A device's `protocol_address` SHALL be shown after the device's name, poll interval and point
libraries, outside any collapsed section, and the device's heading SHALL show where it connects.
Only the address options of a protocol that most devices leave alone (for OPC UA: the password
file, the user certificate and key, and the plaintext-password, deprecated-security and
trust-any-certificate switches) SHALL be in the device's collapsed settings, with its type,
default mode and requests in flight. The collapsed settings SHALL open by themselves when one of
their fields has an error, or when an OPC UA device uses a deprecated policy without
`allow_deprecated_security`, and SHALL stay open when that is fixed.

For OPC UA, `security_policy` and `security_mode` in `[connection]` and in each device SHALL be
dropdowns: *Not set*, then the values both connector builds accept, with the deprecated policies
last and marked. The hint under each SHALL say what applies when it is not set. A value the
dropdown does not list SHALL stay selectable. Choosing the policy `None` SHALL set a `sign` or
`sign_and_encrypt` mode in the same table to `none`.

#### Scenario: Editing a field
- **WHEN** a user changes a Modbus device's `port` to `5020` in the form
- **THEN** the TOML view holds `port = 5020` in that device's `protocol_address`

#### Scenario: Error at its field
- **WHEN** a point's `datatype` is `"float33"`
- **THEN** the form shows the schema's message under that point's datatype field

#### Scenario: File with comments
- **WHEN** a user changes a point's `unit` in the form on `opcua-pump.toml`, which has comment lines
- **THEN** only that point's `unit` line changes in the TOML, and every comment line is still there

#### Scenario: New point in a commented file
- **WHEN** a user adds a point to the device of a commented file in the form
- **THEN** the TOML holds a new `[[device.point]]` table at the end of that device's section, and
  every comment line is still there

#### Scenario: Unknown key
- **WHEN** a point has a `meta` table the form has no field for, and the user changes its `unit`
- **THEN** the written file still holds the `meta` table

#### Scenario: Syntax error
- **WHEN** the content has an unclosed string on line 12
- **THEN** the form view shows no form and names line 12

#### Scenario: Address without opening anything
- **WHEN** a user opens an OPC UA file whose device has `endpoint = "opc.tcp://192.168.0.20:4840/"`
- **THEN** the endpoint field shows that value without any section being opened, and the device's
  heading shows `opc.tcp://192.168.0.20:4840/`

#### Scenario: Security dropdowns
- **WHEN** a user opens the security policy of an OPC UA device
- **THEN** the choices are *Not set*, `None`, `Basic256Sha256`, `Aes128_Sha256_RsaOaep`,
  `Aes256_Sha256_RsaPss`, then `Basic128Rsa15` and `Basic256` marked as deprecated, and the hint
  says which policy applies when it is not set

#### Scenario: None sets the mode
- **WHEN** a device has `security_policy = "Basic256Sha256"` and `security_mode = "sign"`, and the
  user chooses the policy `None`
- **THEN** the device holds `security_policy = "None"` and `security_mode = "none"`

#### Scenario: Deprecated policy opens the settings
- **WHEN** a user chooses `Basic256` for a device without `allow_deprecated_security`
- **THEN** the device's settings open with the deprecated-security switch, and stay open after the
  user turns it on

### Requirement: Upload a connector file
The OT connectors page SHALL add an existing `.toml` file to the repository, one file per upload.
The file SHALL be checked like the editor checks a file before saving, and SHALL become an entry
whose file name is the uploaded name without `.toml`. A valid file SHALL be added with an optional
device type. A file with a syntax or schema problem, or a file name the connector directory cannot
hold, SHALL NOT be added, and SHALL be openable in the editor as a new entry. A point library SHALL
be checked as a library and added as a library entry. Another TOML file without `[connector]` or
`[library]` SHALL be refused with its reason.

#### Scenario: Valid file
- **WHEN** a user uploads `line-3.toml`, a valid connector file
- **THEN** the repository holds an entry of type `tedge-dot-line-3` whose binary is that file

#### Scenario: File with a problem
- **WHEN** a user uploads `pump.toml` with `log_level = "loud"`
- **THEN** the dialog names the problem, does not add the file, and offers to open it in the editor

#### Scenario: Point library
- **WHEN** a user uploads `acme-meter.toml`, a valid Modbus point library
- **THEN** the repository holds a library entry of type `tedge-dot-points.modbus.acme-meter`

### Requirement: Point libraries
The OT connectors page SHALL list, as point libraries in a second list, the repository entries
whose configuration type starts with `tedge-dot-points.`, with their name, description, protocol,
library name and last update, and SHALL offer the same actions as for connector files. A library
entry SHALL have the type `tedge-dot-points.<protocol>.<name>`, where `<protocol>` is its
`[library] protocol` and `<name>` follows the file name rule. The editor SHALL validate a library
with the contract's point-library schema, and its form SHALL show the `[library]` settings and the
points. Deleting a library that connector entries reference SHALL name those entries before it
asks for confirmation.

#### Scenario: Library list
- **WHEN** the repository holds `tedge-dot-line-3` and `tedge-dot-points.modbus.acme-meter`
- **THEN** the page lists `tedge-dot-line-3` under Connector files and `acme-meter` (Modbus) under Point libraries

#### Scenario: New library
- **WHEN** a user adds the Modbus library `acme-meter` with one valid point
- **THEN** the repository holds an entry of type `tedge-dot-points.modbus.acme-meter` with that file

### Requirement: Library references
A device's `points_from` SHALL only name libraries that exist for the file's protocol: repository
libraries and the libraries the tedge-dot packages install. A path or an unknown name SHALL be a
validation problem that prevents saving. The form SHALL offer the available libraries in a
dropdown, keep their order, and show the points a device inherits, read-only and with their
library, resolved with the contract's rules (§3.4). On a gateway's OT connectors tab, the libraries
the gateway manages SHALL also exist, with the points of their newest content, and an unknown name
SHALL be a warning that Install asks to confirm instead of a problem, because a package can
install libraries the plugin doesn't know. A path SHALL stay a problem there.

#### Scenario: Unknown library
- **WHEN** a Modbus device names `points_from = ["acme-meter-v3"]` and no such library exists
- **THEN** the editor names the unknown library at that device and Save stays disabled

#### Scenario: Packaged library
- **WHEN** a Modbus device names `points_from = ["demo-sim"]`
- **THEN** the reference is valid and the form shows the points of the packaged `demo-sim` library

#### Scenario: Override
- **WHEN** a device references `acme-meter` and has its own point with the id of an inherited one
- **THEN** the form shows that point as overriding the library's

#### Scenario: Library managed by the gateway
- **WHEN** a file on the tab of a gateway that manages `tedge-dot-points.modbus.energy-meter` names `points_from = ["energy-meter"]`, which the repository doesn't hold
- **THEN** the reference is valid and the form shows the points of the gateway's `energy-meter.toml`

#### Scenario: Unknown library on the tab
- **WHEN** a file on the tab names `points_from = ["acme-meter-v2"]`, which neither the repository, the packages nor the gateway's managed files hold
- **THEN** the editor warns at that device, and Install asks to confirm before it sends the file

### Requirement: Sending with libraries
Sending a connector file to a gateway SHALL first add the repository libraries its devices
reference and the gateway does not offer: register them together with the file in one confirmed
edit, send them, and send the connector file only after they succeeded. Libraries the gateway
already offers SHALL not be sent again.

#### Scenario: Missing library
- **WHEN** a user sends `line-3`, whose device references `acme-meter`, to a gateway that offers neither
- **THEN** one confirmation shows both `[[files]]` blocks, the gateway offers both types, `acme-meter` is installed first and then `line-3`

### Requirement: Validation before saving
Before saving, the editor SHALL validate the content with the docs site's config builder
validation and the contract schema. It SHALL mark syntax errors at their line and column, and list
schema errors with the key they concern. Content with errors SHALL not be saved. The UI and the
config builder SHALL give the same verdict for the same content.

For OPC UA, the validation SHALL also make the security checks both connector builds make: a
policy that is neither a known name nor a policy's full URI, a mode other than `none`, `sign` or
`sign_and_encrypt` (in any case, or `signandencrypt`), a deprecated policy without
`allow_deprecated_security`, the mode `none` with a secure policy, and `sign` or
`sign_and_encrypt` with the policy `None`. A device with its own policy and no mode SHALL be
checked with that policy's default mode. Each error SHALL be reported at the field that sets the
value, in the device or in `[connection]`.

#### Scenario: Syntax error
- **WHEN** a user saves content with an unclosed string on line 12
- **THEN** the editor marks line 12 and nothing is uploaded

#### Scenario: Schema error
- **WHEN** the fourth point of the first device declares `datatype = "float33"`
- **THEN** the editor lists the schema's message for that point's `datatype`, and nothing is uploaded

#### Scenario: Mode that does not fit the policy
- **WHEN** a device declares `security_policy = "Basic256Sha256"` and `security_mode = "none"`
- **THEN** the editor reports the error at that device's `security_mode`, and nothing is uploaded

#### Scenario: Mode from the connection
- **WHEN** `[connection]` declares `security_policy = "Basic256Sha256"` and `security_mode = "none"`,
  and a device sets neither
- **THEN** the editor reports the error at `[connection]`'s `security_mode`

#### Scenario: What the connectors accept
- **WHEN** a device declares the full URI of `Aes256_Sha256_RsaPss` as its policy, or
  `security_policy = "None"` with `security_mode = "None"`
- **THEN** the editor reports no security error

### Requirement: Duplicate entries
Users SHALL be able to duplicate a connector file or point library entry. The copy SHALL open in
the editor as a new entry that is not saved yet, with the original's content, description and
device type, the name `<name> copy` and the file name `<file name>-copy` (with a number when that
is taken). The copy of a connector file SHALL get the service name `tedge-dot-<file name>-copy`,
written into the text without changing anything else in it.

#### Scenario: Duplicating a connector file
- **WHEN** a user duplicates the entry of `line-3.toml`, whose service name is `tedge-dot-line-3`
- **THEN** the editor opens a new entry with the file name `line-3-copy` and the service name
  `tedge-dot-line-3-copy`, and the repository is unchanged until the user saves

### Requirement: Delete entries
Deleting an entry SHALL ask for confirmation, then remove the entry and its binary.

#### Scenario: Confirmed delete
- **WHEN** a user confirms deleting an entry
- **THEN** the entry and its binary are gone from the repository

### Requirement: Send to a gateway or a group
Users SHALL be able to send an entry to one gateway, as a `c8y_DownloadConfigFile` operation with
the entry's type and binary URL, after registering the file if the gateway lacks the type. They
SHALL also be able to send it to a group, as a bulk operation with the same operation. Before a
group send, the UI SHALL list the gateways in the group that do not offer the type, or a repository
library the connector file references. A group send SHALL never register files.

#### Scenario: Send to a group
- **WHEN** a user sends an entry to a group of 12 gateways, 3 of which do not offer its type
- **THEN** the UI names those 3 gateways before sending, and one bulk operation is created for the group

### Requirement: Registering a file on a gateway
To register a connector file `<name>` on a gateway, the UI SHALL request a fresh snapshot of
`tedge-configuration-plugin`, append one `[[files]]` entry with the path
`/etc/tedge/plugins/ot/<name>.toml`, the type `tedge-dot-<name>`, user and group `tedge` and mode
`0o644`, and send the result back. A point library `<protocol>.<name>` SHALL get the path
`/etc/tedge/plugins/ot/points.d/<protocol>/<name>.toml`, the type
`tedge-dot-points.<protocol>.<name>`, and additionally `parent_user` and `parent_group` `tedge` and
`parent_mode` `0o755`. Files registered in one send SHALL be appended in one edit. It SHALL keep the rest of the file unchanged, byte for byte. It
SHALL show the entry for confirmation before sending. It SHALL refuse when the path is already
registered under another type. The UI SHALL delete the temporary binary when the send of the list
succeeded or failed, and SHALL keep it while that send is pending, so that a gateway that picks it
up later still finds it.

#### Scenario: Adding a connector file
- **WHEN** a user adds the entry `tedge-dot-line-3` to a gateway that does not offer that type
- **THEN** the gateway's list gains one entry for `/etc/tedge/plugins/ot/line-3.toml`, the gateway offers `tedge-dot-line-3`, and a `c8y_DownloadConfigFile` operation installs the file

#### Scenario: Path registered under another type
- **WHEN** the gateway's list already has `/etc/tedge/plugins/ot/line-3.toml` with the type `line3`
- **THEN** the UI refuses to register it, names the existing type, and sends nothing

#### Scenario: File already on the gateway
- **WHEN** a user registers `modbus` on a gateway with the packaged `modbus.toml`
- **THEN** the gateway offers `tedge-dot-modbus`, and its snapshot holds the packaged file

#### Scenario: Gateway not picking up the list
- **WHEN** the gateway doesn't pick up the send of the list while the UI waits
- **THEN** the temporary binary stays, and the gateway can still download it when it connects

### Requirement: OT connectors device tab
Devices whose `c8y_SupportedConfigurations` contains `tedge-configuration-plugin` SHALL get an "OT
connectors" tab. Other devices SHALL not get it. The tab SHALL list the files the gateway manages,
its `tedge-dot-` types: connector files, then point libraries, each with its file name, protocol
and status. It SHALL open the selected file in an editor pane beside the list, the way Device
Management's Configuration tab shows a device's file, without a repository half. The tab SHALL
offer Add file and Reload, and SHALL keep the namespaces card below the list and the pane. It SHALL
work on this gateway only: sending a file to several gateways stays on the OT connectors page, and
the tab SHALL offer no action that removes a file from the gateway.

#### Scenario: Device without thin-edge.io
- **WHEN** a device's supported configurations do not contain `tedge-configuration-plugin`
- **THEN** the device has no "OT connectors" tab

#### Scenario: Gateway without connector files
- **WHEN** a thin-edge.io gateway supports no `tedge-dot-` type
- **THEN** the tab shows an empty list with Add file

#### Scenario: Files and pane
- **WHEN** a gateway supports `tedge-dot-opcua-pump` and `tedge-dot-points.modbus.energy-meter`, and a user selects `opcua-pump.toml`
- **THEN** the list shows `opcua-pump.toml` under Connector files and `energy-meter.toml` under Point libraries, and the pane shows `opcua-pump.toml` with the path `/etc/tedge/plugins/ot/opcua-pump.toml`

### Requirement: Creating a file for a gateway
When the editor page is opened for a gateway, with the gateway's id in its URL as a namespace scan
of that gateway opens it, it SHALL know that gateway. Save SHALL then open the send dialog for the
saved entry and that gateway, which registers the file if needed and sends it, and the editor SHALL
return to the gateway's OT connectors tab when the dialog closes. Cancel SHALL return to that tab.
When the URL names a file, the editor SHALL fix the file name, and for a library its protocol, to
that file's. The editor SHALL ignore a gateway id, file name or protocol that is not valid. It
SHALL not prefill the device type.

#### Scenario: New file for a gateway
- **WHEN** the editor is opened for `gw-1`, and a user saves the connector file `line-4` and sends it in the dialog that opens
- **THEN** the repository holds an entry of type `tedge-dot-line-4`, `gw-1` gets a `c8y_DownloadConfigFile` operation for it, and the user is on the tab of `gw-1`

#### Scenario: Cancel for a gateway
- **WHEN** a user opens the editor for `gw-1` and chooses Cancel
- **THEN** the user is on the tab of `gw-1` and nothing is saved

### Requirement: Service name of a new connector file
In a new connector file, the editor SHALL set `[connector] service_name` to
`tedge-dot-<file name>` whenever the file name changes, a template is applied, or the protocol is
switched, as long as the current service name is missing, a template's `tedge-dot-<protocol>`, or
the one the editor set last. It SHALL keep a service name the user set, the service name of an
uploaded file, and that of an existing entry. It SHALL keep the rest of the file's text.

#### Scenario: New file from a template
- **WHEN** a user starts a new connector file from the `opcua` template and enters the file name `opcua2`
- **THEN** the service name is `tedge-dot-opcua2`, not the packaged example's `tedge-dot-opcua`

#### Scenario: The user's own service name
- **WHEN** a user sets the service name `line-4-pumps` and then changes the file name to `line-5`
- **THEN** the service name stays `line-4-pumps`

### Requirement: Warning for a packaged service name
The editor SHALL warn when a connector file's service name is that of an example connector file
the tedge-dot packages install in `/etc/tedge/plugins/ot`, unless the file has the example's file
name. The warning SHALL name the example file, SHALL offer to set `tedge-dot-<file name>`, and SHALL
not block saving.

#### Scenario: Example's service name in another file
- **WHEN** the connector file `line-4` has the service name `tedge-dot-opcua`
- **THEN** the editor warns that the packaged `opcua.toml` uses that name, and offers `tedge-dot-line-4`

#### Scenario: A file that replaces the example
- **WHEN** the connector file `opcua` has the service name `tedge-dot-opcua`
- **THEN** the editor shows no warning

### Requirement: Registered file missing on the gateway
When the newest `c8y_UploadConfigFile` or `c8y_DownloadConfigFile` operation of a file's type is a
failed snapshot request whose failure reason contains "Config file not found", the tab SHALL show
the file as Not on gateway. When the file is selected, the pane SHALL show its path and offer Add
file's starts, except *On the gateway*, to give it content; Install SHALL then create the file.

#### Scenario: Snapshot of a missing file
- **WHEN** the snapshot request for `tedge-dot-opcua2` failed with `Config file not found: /etc/tedge/plugins/ot/opcua2.toml`
- **THEN** the list shows `opcua2.toml` as Not on gateway, and the pane shows `/etc/tedge/plugins/ot/opcua2.toml` and the starts of Add file

#### Scenario: File sent afterwards
- **WHEN** a file of type `tedge-dot-opcua2` was sent successfully after that failed request
- **THEN** the list shows it as Written

### Requirement: Status of a file on the gateway
The tab SHALL show, for each file, where its content comes from and when: Written with the time of
the last successful send, from the gateway's `c8y_Configuration_<type>`, or Read with the time of
the newest snapshot, when no send is newer, or a snapshot taken after the send holds other content
or the sent file can't be read. It SHALL compare times as times. It SHALL show Reading while a
snapshot request runs, Installing while an install runs, Install failed after a failed send until
the next one, the number of unsent changes, and Not on gateway as "Registered file missing on the
gateway" describes. The pane SHALL show the content the status names, with the file's path and
service, and SHALL show the gateway's reason when the newest operation of the file is a snapshot
request that failed for another reason. The tab SHALL request a snapshot of a file only when the
file is selected and the tab has no content for it, right after each install, and on Sync from
gateway. It SHALL update the statuses when the gateway's operations change, also when a realtime
message is missed, and SHALL show an install that ran or still runs while the tab was closed when
it opens again.

#### Scenario: Last install
- **WHEN** `opcua-pump.toml` was sent successfully at 10:33 and read back right after
- **THEN** the list shows Written 10:33, and the pane shows the file that was sent

#### Scenario: File only read
- **WHEN** `modbus-press.toml` has no send record and a snapshot from 09:12
- **THEN** the list shows Read 09:12, and the tab requests no snapshot

#### Scenario: File without content
- **WHEN** a user selects `snmp-switches.toml`, which has neither a send record nor a snapshot
- **THEN** the tab requests one snapshot and shows Reading until it arrives

#### Scenario: Changed on the gateway
- **WHEN** a snapshot that Sync from gateway took after the last send holds other content
- **THEN** the list shows Read with that snapshot's time, and the pane shows the snapshot

#### Scenario: Sent file gone
- **WHEN** the binary of the last send of `modbus-press.toml` was deleted with its repository entry, and Sync from gateway reads the file
- **THEN** the list shows Read with the snapshot's time, and the pane shows the snapshot

#### Scenario: Read failed
- **WHEN** a snapshot request for `opcua-pump.toml` fails with `Config plugin 'nosuch' error: Plugin not found`
- **THEN** the pane stops showing Reading and shows that reason

### Requirement: Editing a file on the tab
The pane SHALL show the selected file in the editor's form and TOML views, with the editor's checks
(see "Validation before saving") and the file name fixed. A change SHALL stay unsent until Install,
SHALL be marked in the list and the pane, and SHALL survive a reload in the same browser until it
is installed or discarded; Discard SHALL drop it. When the gateway's content is no longer the one a
change started from, the pane SHALL say so. A Changes view SHALL show the change against the
gateway's content. The pane's menu SHALL offer Replace with repository entry, Replace with uploaded
file, Save to repository for users who can add repository entries, and Download. Replace with
repository entry SHALL open a dialog that lists the repository entries of the file's type for the
gateway's device type or none, newest first, with a search by name, loading more as the list
scrolls so that any number of entries works, and that shows how a picked entry differs from the
pane's content before Replace loads it. Loaded content SHALL be a change like any other. The pane
SHALL name where the content came from: the entry or uploaded file
a change was loaded from, or else the repository entry whose binary the gateway's
`c8y_Configuration_<type>` links to. Points added from a namespace scan SHALL return to the tab as
a change to the file.

#### Scenario: Change kept over a reload
- **WHEN** a user changes Pump01's measurement `flow` to `flowRate` in the form and reloads the page
- **THEN** the list shows 1 change for `opcua-pump.toml`, and the form still holds `flowRate`

#### Scenario: Changes view
- **WHEN** the Changes view is open for that change
- **THEN** it shows the line with `flow` as removed and the line with `flowRate` as added

#### Scenario: Replace with repository entry
- **WHEN** a user chooses Replace with repository entry and picks the entry "Press controller, hall 2"
- **THEN** the dialog shows how the entry differs from the pane's content, Replace puts it in the editor as an unsent change, and the gateway gets no operation

#### Scenario: Many repository entries
- **WHEN** the repository holds 100 entries of `tedge-dot-modbus-press` and a user types "hall 2" in the dialog's search
- **THEN** the dialog lists only the entries whose name contains "hall 2", newest first

#### Scenario: Replace with uploaded file after an entry
- **WHEN** a user replaces the file with the entry "Press controller, hall 2", then chooses Replace with uploaded file and picks `press.toml`
- **THEN** the editor holds `press.toml`'s content as an unsent change, the pane says "From uploaded file press.toml", and Install uploads the file

#### Scenario: Source of the file
- **WHEN** `c8y_Configuration_tedge-dot-modbus-press` links to the binary of the entry "Press controller, hall 2"
- **THEN** the pane says "From entry Press controller, hall 2"

#### Scenario: Points from a namespace scan
- **WHEN** a user adds points to Pump01 from a namespace scan in the pane of `opcua-pump.toml` and chooses Open in editor
- **THEN** the tab shows `opcua-pump.toml` with the points in the editor, and Install sends them

### Requirement: History of a file
The History view SHALL list the file's snapshots on this gateway, newest first, with their times,
SHALL show each one, and SHALL load one into the editor as an unsent change, to be installed like
any other.

#### Scenario: Back to an earlier version
- **WHEN** a user opens History for `opcua-pump.toml` and loads the snapshot of 3 Dec
- **THEN** the editor holds that content as a change, and Install puts it on the gateway

### Requirement: Adding a file on the tab
Add file SHALL ask for the kind, connector file or point library, the name, the protocol, and where
to start: *<Protocol> example*, *Repository entry* (entries of that kind, for the gateway's device
type or none, listed and searched as in Replace with repository entry), *Upload a file*, *Copy from
another gateway*, or *On the gateway*. It SHALL show the path the name gives, SHALL refuse a name
that is not valid, and SHALL refuse a name the gateway already manages, naming that file. Create
SHALL add the file to the list and open it in the pane as an unsent change, with nothing changed on
the gateway until Install, and SHALL say that Install declares the file first. *Copy from another
gateway* SHALL offer the files of that kind that another thin-edge.io gateway has a snapshot of, and
SHALL request nothing from that gateway. *On the gateway* SHALL instead declare the file, after the
confirmation "Registering a file on a gateway" describes, and request a snapshot of it, sending
nothing else. A new connector file's service name SHALL follow its name, as "Service name of a new
connector file" describes, also when it starts as `tedge-dot-<file name>` of the file it was copied
from.

#### Scenario: New file from the example
- **WHEN** a user adds the connector file `line2-press` with the protocol Modbus, starting from the Modbus example
- **THEN** the list shows `line2-press.toml` with 1 change, the pane holds the example with the service name `tedge-dot-line2-press`, and the gateway gets no operation

#### Scenario: File already on the gateway
- **WHEN** a user adds `modbus` *On the gateway* on a gateway that has the packaged `modbus.toml` but doesn't manage it
- **THEN** after the confirmation the gateway supports `tedge-dot-modbus`, and the pane shows the packaged file as read from the gateway

#### Scenario: Copy from another gateway
- **WHEN** a user adds `opcua-pump` as a copy of `line1-gateway`'s `opcua-pump.toml`, whose newest snapshot is from 3 Dec
- **THEN** the pane holds that snapshot's content, and `line1-gateway` gets no operation

#### Scenario: Name already managed
- **WHEN** a user enters the name `opcua-pump` on a gateway that supports `tedge-dot-opcua-pump`
- **THEN** Add file refuses it and names `opcua-pump.toml`

### Requirement: Installing a file
Install SHALL put the pane's content on the gateway in steps, each shown with its state and its
operation:
- check the content with the editor's checks and "Checks against the gateway"; a problem stops the
  install;
- declare the file when the gateway doesn't support its type, as "Registering a file on a gateway"
  describes, together with the repository libraries the file references and the gateway doesn't
  support, which are then installed first, as "Sending with libraries" describes;
- install first, also, a referenced repository library the gateway supports but that neither a
  send nor a snapshot shows on it, or that is Not on gateway, such as after a failed library send,
  following a send of it that hasn't finished instead of sending it again;
- ask once to confirm, naming them, when the change renames or removes measurements, compared with
  the gateway's current content;
- send the file as a `c8y_DownloadConfigFile` operation, with the binary of a repository entry when
  the content is that entry's unchanged, otherwise with an upload of the content, and follow the
  operation through PENDING, EXECUTING, and SUCCESSFUL or FAILED with the gateway's failure reason;
- request a snapshot of the file right after the send.

The send's status SHALL be the install's result. After SUCCESSFUL the status SHALL be Written, with
a link to check the data on the gateway's devices, and the installed change SHALL be done; an edit
made while the install ran SHALL stay as a change to the installed content. After FAILED the
status SHALL be Install failed, the step SHALL show the failure reason as the operation reports it,
and the change SHALL stay for Retry or Edit. A file SHALL have one install at a time, and the tab
SHALL run one install at a time. An install's steps, result and confirmation SHALL stay with its
file when another file is selected. An operation the gateway hasn't picked up SHALL show as
pending, not as failed, and leaving the tab SHALL not stop it. While a library's send is pending,
the file SHALL not be sent, and the pane SHALL say to install again once the gateway has the
library. When Cumulocity reports the gateway as unavailable, the pane SHALL say since when.

#### Scenario: Changed measurement
- **WHEN** a user installs the change of Pump01's `flow` to `flowRate` in `opcua-pump.toml`
- **THEN** Install asks to confirm the renamed measurement, the gateway gets one `c8y_DownloadConfigFile` operation of type `tedge-dot-opcua-pump`, and after SUCCESSFUL and the read-back the list shows Written with the send's time

#### Scenario: New file
- **WHEN** a user installs the new connector file `line2-press`
- **THEN** Install shows its `[[files]]` entry for confirmation, the gateway supports `tedge-dot-line2-press`, and then gets the file

#### Scenario: Failed send
- **WHEN** the send fails with `No space left on device (os error 28)`
- **THEN** the step shows that reason, the list shows Install failed, the read-back shows the gateway's previous file, and the change stays in the editor

#### Scenario: Unchanged repository entry
- **WHEN** a user replaces the file with the entry "Press controller, hall 2" and installs it unchanged
- **THEN** the operation links to the entry's binary, and nothing is uploaded

#### Scenario: Gateway not reachable
- **WHEN** the gateway doesn't pick up the send while the tab waits
- **THEN** the step stays PENDING, and after a reload the list still shows Installing

#### Scenario: Retry after a failed library
- **WHEN** Install declared the library `tedge-dot-points.modbus.acme-meter` with `line2-press.toml`, the library's send failed, and the user chooses Retry
- **THEN** the library is sent again before `line2-press.toml`, without declaring it again

#### Scenario: Library pending
- **WHEN** the gateway doesn't pick up the send of a library that Install declared with `line2-press.toml` while the tab waits
- **THEN** `line2-press.toml` isn't sent, the pane says to install again once the gateway has the library, and the next Install follows that send instead of repeating it

#### Scenario: Edit during an install
- **WHEN** a user changes `opcua-pump.toml` again while its install runs, and the install succeeds
- **THEN** the list shows the newer edit as a change against the installed file

#### Scenario: Another file selected during an install
- **WHEN** a user selects `modbus-press.toml` while `opcua-pump.toml` installs
- **THEN** the pane of `modbus-press.toml` shows no install steps and keeps Install disabled until that install ends, and `opcua-pump.toml` shows its steps when selected again

### Requirement: Uploads of installed files
An upload for an install SHALL be a binary of type `tedge-dot-install`. When a send is SUCCESSFUL or
FAILED, the tab SHALL delete the `tedge-dot-install` binaries that the gateway's earlier sends of
that type used, except the last successful send's and a failed send after it. It SHALL delete
nothing when it only stops waiting, and SHALL never delete a binary of another type.

#### Scenario: Second successful install
- **WHEN** `opcua-pump.toml` was installed with upload A and is then installed successfully with upload B
- **THEN** A is deleted, B is kept, and `c8y_Configuration_tedge-dot-opcua-pump` links to B

#### Scenario: Failed install
- **WHEN**, after A was installed successfully, an install with upload B fails
- **THEN** A and B are kept, and a later successful install with upload C deletes both

#### Scenario: Repository entry's binary
- **WHEN** an earlier send of the type used a repository entry's binary
- **THEN** that binary stays

### Requirement: Checks against the gateway
Install SHALL first load the newest content in Cumulocity of the gateway's other connector files,
leaving out those Not on gateway, and SHALL then compare the file with them. A service name
another one uses SHALL stop the install, and the tab SHALL offer `tedge-dot-<file name>`. A device
name another one uses SHALL be a warning, and so SHALL another file whose content can't be loaded,
naming it.
The pane SHALL warn when the gateway's software list shows tedge-dot older than 0.0.13, which
applies a changed file only after a restart, and when Install would declare the first point library
of a protocol on a gateway whose thin-edge.io is older than 2.1, which doesn't create the library's
folder.

#### Scenario: Service name in use
- **WHEN** `line2-press.toml` has the service name `tedge-dot-modbus-press`, which the gateway's `modbus-press.toml` uses
- **THEN** Install stops, names `modbus-press.toml`, and offers `tedge-dot-line2-press`, also when the user chose Install before the content of `modbus-press.toml` was loaded

#### Scenario: Other file not readable
- **WHEN** the content of the gateway's `modbus-press.toml` can't be loaded
- **THEN** Install warns that it didn't check `line2-press.toml` against `modbus-press.toml`, and asks to confirm

#### Scenario: Old tedge-dot
- **WHEN** the gateway's software list shows tedge-dot 0.0.12
- **THEN** the pane warns that a changed file applies only after a restart
