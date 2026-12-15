## MODIFIED Requirements

### Requirement: Form view
The editor SHALL offer a form view and a TOML view of the same content. The form view of a connector
file SHALL show the file's devices and, for the selected device, a table of its points, each of
which opens in a bottom drawer, as "Devices in the editor", "Points table" and "Point drawer"
describe. Connector settings and Device settings SHALL hold the rest of the file, in bottom drawers
too, as "Drawers in the editor" describes. Between them, the form SHALL cover the keys of the docs
site's config builder: `[connector]` with `report`, `measurement` and `grouping`, `[mqtt]`,
`[connection]`, and each `[[device]]` with its settings, `protocol_address` and points, with the
builder's help text for each field. It SHALL show a schema error at the field it concerns, and SHALL
mark where that field is: the point's row, the device's tab or list entry, or the button that opens
the drawer. It SHALL add and remove devices and points, and SHALL switch the protocol in Connector
settings. Keys the form does not show SHALL be kept, and SHALL be listed read-only as "Also set,
kept as is" in the Advanced fold of the point, device or connector settings they belong to. A form
edit SHALL change only the text it concerns, keeping the file's comments and layout, and Apply in a
drawer SHALL be one such edit. When an edit cannot be written that way, the editor SHALL ask before
it rewrites the whole file in the config builder's layout. Files SHALL open in the form unless the
form cannot read them. The form SHALL be the same on a gateway's OT connectors tab and in the editor
under Management, except for what needs a gateway: last values, device states and scans.

For OPC UA, a device's security SHALL be one choice of policy and mode together, in Device
settings, and the default for all devices one such choice in Connector settings: *Not set* first,
then the pairs both connector builds accept, with the deprecated policies last and marked. A pair
the file holds that is not in the list SHALL stay selectable. The hint SHALL say which policy and
mode apply when the choice is not set. Choosing a pair SHALL write both `security_policy` and
`security_mode`, and *Not set* SHALL remove both. An error about either key SHALL be shown at the
security choice.

#### Scenario: Editing a field
- **WHEN** a user changes a Modbus device's port to `5020` in Device settings and chooses Apply
- **THEN** the TOML view holds `port = 5020` in that device's `protocol_address`

#### Scenario: Error at its field
- **WHEN** a point's `datatype` is `"float33"`
- **THEN** the point's row is marked, and its drawer shows the schema's message under the data type

#### Scenario: File with comments
- **WHEN** a user changes a point's unit in its drawer on `opcua-pump.toml`, which has comment lines, and chooses Apply
- **THEN** only that point's `unit` line changes in the TOML, and every comment line is still there

#### Scenario: New point in a commented file
- **WHEN** a user adds a point to a device of a commented file
- **THEN** the TOML holds a new `[[device.point]]` table at the end of that device's section, and
  every comment line is still there

#### Scenario: Unknown key
- **WHEN** a point's `meta` holds `owner = "line 3"`, which no card covers, and the user switches its alarm on and chooses Apply
- **THEN** the written file still holds `owner = "line 3"` in the point's `meta`

#### Scenario: Syntax error
- **WHEN** the content has an unclosed string on line 12
- **THEN** the form view shows no form and names line 12

#### Scenario: Same editor under Management
- **WHEN** a user edits the repository entry of `opcua-pump.toml` under Management
- **THEN** the form shows the devices, the points table, the point drawer and the settings drawers as on the OT connectors tab, without the Last value column or device states

#### Scenario: Address without opening anything
- **WHEN** a user opens an OPC UA file whose device has `endpoint = "opc.tcp://192.168.0.20:4840/"`
- **THEN** the line above the device's points shows `opc.tcp://192.168.0.20:4840/` without any
  drawer or section being opened

#### Scenario: Security dropdowns
- **WHEN** a user opens the security of an OPC UA device in Device settings, or the default
  security in Connector settings
- **THEN** each is one dropdown whose choices are *Not set*, `None`, then `Basic256Sha256`, `Aes128_Sha256_RsaOaep` and
  `Aes256_Sha256_RsaPss` each with Sign and with Sign and encrypt, then `Basic128Rsa15` and
  `Basic256` with each mode, marked as deprecated, and the hint says which policy and mode apply
  when it is not set

#### Scenario: None sets the mode
- **WHEN** a device has `security_policy = "Basic256Sha256"` and `security_mode = "sign"`, and the user chooses `None`
- **THEN** the device holds `security_policy = "None"` and `security_mode = "none"`

#### Scenario: Deprecated policy opens the settings
- **WHEN** a user chooses `Basic256` with Sign for a device without `allow_deprecated_security`
- **THEN** Device settings show the error at the security choice and open their Advanced fold, with the switch that allows deprecated security

### Requirement: Library references
A device's `points_from` SHALL only name libraries that exist for the file's protocol: repository
libraries and the libraries the tedge-dot packages install. A path or an unknown name SHALL be a
validation problem that prevents saving. Device settings SHALL offer the available libraries as an
ordered list, to add, move and remove, and the points table SHALL show the points a device inherits,
marked with their library and resolved with the contract's rules (§3.4). An inherited point's drawer
SHALL be read-only and SHALL offer Override, which makes its fields editable; Apply SHALL then add a
point with its id to the device, holding what the user changed. On a gateway's OT connectors tab,
the libraries the gateway manages SHALL also exist, with the points of their newest content, and an
unknown name SHALL be a warning that Install asks to confirm instead of a problem, because a package
can install libraries the plugin doesn't know. A path SHALL stay a problem there.

#### Scenario: Unknown library
- **WHEN** a Modbus device names `points_from = ["acme-meter-v3"]` and no such library exists
- **THEN** Device settings name the unknown library, the device's tab is marked, and Save stays disabled

#### Scenario: Packaged library
- **WHEN** a Modbus device names `points_from = ["demo-sim"]`
- **THEN** the reference is valid and the points table shows the points of the packaged `demo-sim` library, marked `demo-sim`

#### Scenario: Override
- **WHEN** a device references `acme-meter` and has its own point with the id of an inherited one
- **THEN** the points table shows one row for that id, marked as overriding `acme-meter`

#### Scenario: Override in the drawer
- **WHEN** a user opens the inherited point `voltageL1` of `meter07`, chooses Override, sets the unit to `kV` and chooses Apply
- **THEN** `meter07` has a point of its own with the id `voltageL1` and the unit `kV`, and its other values are still the library's

#### Scenario: Override dropped
- **WHEN** a user chooses Override in the drawer of `voltageL1` and then Cancel
- **THEN** the file is unchanged

#### Scenario: Library managed by the gateway
- **WHEN** a file on the tab of a gateway that manages `tedge-dot-points.modbus.energy-meter` names `points_from = ["energy-meter"]`, which the repository doesn't hold
- **THEN** the reference is valid and the points table shows the points of the gateway's `energy-meter.toml`

#### Scenario: Unknown library on the tab
- **WHEN** a file on the tab names `points_from = ["acme-meter-v2"]`, which neither the repository, the packages nor the gateway's managed files hold
- **THEN** the editor warns at that device, and Install asks to confirm before it sends the file

### Requirement: Point libraries
The OT connectors page SHALL list, as point libraries in a second list, the repository entries
whose configuration type starts with `tedge-dot-points.`, with their name, description, protocol,
library name and last update, and SHALL offer the same actions as for connector files. A library
entry SHALL have the type `tedge-dot-points.<protocol>.<name>`, where `<protocol>` is its
`[library] protocol` and `<name>` follows the file name rule. The editor SHALL validate a library
with the contract's point-library schema. Its form SHALL show the library's points in the points
table and point drawer, without devices, a connection line or last values, and its `[library]`
settings in Library settings, a bottom drawer. Deleting a library that connector entries reference
SHALL name those entries before it asks for confirmation.

#### Scenario: Library list
- **WHEN** the repository holds `tedge-dot-line-3` and `tedge-dot-points.modbus.acme-meter`
- **THEN** the page lists `tedge-dot-line-3` under Connector files and `acme-meter` (Modbus) under Point libraries

#### Scenario: New library
- **WHEN** a user adds the Modbus library `acme-meter` with one valid point
- **THEN** the repository holds an entry of type `tedge-dot-points.modbus.acme-meter` with that file

#### Scenario: Library in the form
- **WHEN** a user opens the OPC UA library `acme-line`
- **THEN** the form shows its points in the points table, and Library settings hold its device type, version, description and namespaces

### Requirement: Editing a file on the tab
The pane SHALL show the selected file in the editor's form and TOML views, with the editor's checks
(see "Validation before saving") and the file name fixed. A change SHALL stay unsent until Install,
SHALL be marked in the list and the pane, and SHALL survive a reload in the same browser until it is
installed or discarded; Discard SHALL drop it. When the gateway's content is no longer the one a
change started from, the pane SHALL say so. A Changes view SHALL show the change against the
gateway's content, and its button SHALL carry the number of changes not installed yet. Beside
Install, the pane SHALL show the same number as a button of its own. A click on it, and not the
pointer over it, SHALL open a popover that lists them by device and point, each with what changed in
a few words, and that names the Changes view for the full diff. The number SHALL be the same in both
places and in the tab's list of files, and SHALL be the number of entries in the popover: one for
each device added or removed; in every other device, one for each point that differs and one for the
device's settings; and one for the settings of the file or library. A file that isn't on the gateway
yet, and content that differs in none of them, such as in a comment only, or that cannot be read,
SHALL be one entry. On a screen narrower than 360 pixels, where the view's buttons have no room for
it, the Changes button MAY leave the number to the button beside Install. The popover SHALL not show
a secret's value. The points the popover lists SHALL be the ones the points table marks as changed,
and the kinds it lists as added SHALL carry New in the point's drawer, until they are installed or
discarded. The points of an added device or a new file SHALL carry neither, as the device or the
file is the change. The pane's menu SHALL offer Replace with repository entry, Replace with
uploaded file, Save to repository for users who can add repository entries, and Download. Replace
with repository entry SHALL open a dialog that lists the repository entries of the file's type for
the gateway's device type or none, newest first, with a search by name, loading more as the list
scrolls so that any number of entries works, and that shows how a picked entry differs from the
pane's content before Replace loads it. Loaded content SHALL be a change like any other. The pane
SHALL name where the content came from: the entry or uploaded file a change was loaded from, or else
the repository entry whose binary the gateway's `c8y_Configuration_<type>` links to. Points added
from a namespace scan SHALL return to the tab as a change to the file.

#### Scenario: Change kept over a reload
- **WHEN** a user changes Pump01's measurement `flow` to `flowRate` in the form and reloads the page
- **THEN** the list shows 1 change for `opcua-pump.toml`, and the form still holds `flowRate`

#### Scenario: Changes view
- **WHEN** the Changes view is open for that change
- **THEN** it shows the line with `flow` as removed and the line with `flowRate` as added

#### Scenario: List of changes
- **WHEN** `bearingTemperature` of Pump01 got the alarm `bearingHot`, above 80 with hysteresis 2 and severity Major, and a user clicks 1 change beside Install
- **THEN** a popover lists Pump01 · bearingTemperature with the alarm `bearingHot` as added, its condition and its severity, and says that the full diff is under Changes, whose button shows 1

#### Scenario: Marks until Install
- **WHEN** a user switches an alarm on for `bearingTemperature`, applies it, and opens the point again before and after Install
- **THEN** before Install, the point's row is marked and its Alarm card carries New, and after Install neither is

#### Scenario: Added device
- **WHEN** a user adds Pump02 with 12 points to `opcua-pump.toml`, which has Pump01
- **THEN** the pane shows 1 change, Pump02 with its address and 12 points, and none of Pump02's rows is marked

#### Scenario: Pointer over the counter
- **WHEN** a user moves the pointer over 1 change without a click
- **THEN** no popover opens

#### Scenario: One point in two places of the file
- **WHEN** a user changes the unit and the alarm of `bearingTemperature`, whose lines are apart in the file, and nothing else
- **THEN** the pane and the list show 1 change, and the popover has one entry, Pump01 · bearingTemperature, with both

#### Scenario: Comment only
- **WHEN** a user changes only a comment in the TOML view
- **THEN** the pane shows 1 change, and the popover says that only comments or the layout differ

#### Scenario: Password
- **WHEN** a user changes Pump01's password in Device settings
- **THEN** the popover lists Pump01's settings with the password as changed, without the old or the new value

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

## ADDED Requirements

### Requirement: Devices in the editor
The form of a connector file SHALL open on its first device. While the file has five devices or
fewer, they SHALL be tabs, each with the device's name and number of points. From six devices on,
they SHALL be a list beside the points, with a filter by name or address, and each entry SHALL
show the device's name, its address and, when the editor knows the gateway, its state. On a form
narrower than 640 pixels, the list SHALL be a select of the devices, each with its number of
points, with Add device beside it. Add device SHALL be the last tab, the last entry of the list or
beside the select, and SHALL be offered nowhere else. A file without devices SHALL show only Add
device.
Above the points, one line SHALL show where the selected device connects (for OPC UA the
endpoint, the security and the sign-in; for Modbus the host and port or the serial port, and the
unit id; for other protocols their address), the device's type, and when Cumulocity last got data
from it, with Edit, which opens Device settings. A disabled device (`enabled = false`) SHALL say
so in its tab or entry and in its line. A device's state SHALL be the time Cumulocity last got data
from its child device, a warning with that time when Cumulocity reports the child device as
unavailable, or No device yet when the gateway hasn't registered it.

#### Scenario: Where a device connects
- **WHEN** a user opens an OPC UA file whose device has `endpoint = "opc.tcp://192.168.0.20:4840/"`
- **THEN** the line above the points shows `opc.tcp://192.168.0.20:4840/` without any drawer being opened

#### Scenario: Two devices
- **WHEN** a user opens `opcua-pump.toml`, which has the devices `Pump01` with 24 points and `Pump02` with 9
- **THEN** the form shows the tabs Pump01 24 and Pump02 9, then Add device, and the points of Pump01

#### Scenario: Many devices
- **WHEN** a user opens `modbus-meters.toml`, which has 18 devices
- **THEN** the devices are a list beside the points, with a filter, and Add device is the list's last entry

#### Scenario: Many devices on a phone
- **WHEN** a user opens `modbus-meters.toml`, which has 18 devices, on a phone
- **THEN** the devices are a select with Add device beside it, and the points take the form's width

#### Scenario: Device that stopped sending
- **WHEN** Cumulocity reports the child device of `meter05` as unavailable, with its last message at 9:02 am
- **THEN** `meter05`'s entry in the list warns No data since 9:02 am

#### Scenario: Device filter
- **WHEN** a user types `10.0.0.17` into the device filter
- **THEN** the list shows only the devices whose address contains `10.0.0.17`, and Add device

### Requirement: Points table
The form SHALL show the selected device's points, its own and those it inherits, in a data grid with
the columns Point, In Cumulocity and, when the editor knows the gateway, Last value. Point SHALL
show the point's id, with its data type and unit below it. In Cumulocity SHALL show what the point
becomes, as "What a point becomes in Cumulocity" describes, each kind as a tag with the icon of the
Device Management tab where it shows up. Last value SHALL show what "Last value of a point"
describes. A disabled point (`enabled = false`) SHALL say so in its row. On a gateway's tab, a point
with changes that are not installed yet SHALL be marked in its row, with a color and for a screen
reader.

Above the grid, a toolbar SHALL hold the kind filters and Add points, which offers Add point and,
for OPC UA, points from a namespace. The filters SHALL narrow the table to what the points become in
Cumulocity, Measurement, Alarm, Event, Parameter, Method and Not sent, each with the number of
points it holds. The grid's own header SHALL hold its title and, on the right, the search, which
SHALL find points by id, name and address, although the table doesn't show the address. The title
SHALL follow the filter: All points, Measurement points, Alarm points, Event points, Parameter
points, Method points or Points not sent, with the number of points it shows and the device, or the
library in a library's form, such as "24 in Pump01". While a search leaves some out, the title SHALL
say how many of them match, such as "2 of 24 in Pump01".

Each row SHALL end in Edit, which opens the point as "Point drawer" describes, and, for a point of
the device's own, in Delete. On a wide screen, Delete SHALL show while the pointer is over the row
or the focus is on it. Inherited points SHALL carry their library's name and SHALL have Edit only.
Deleting a point that overrides an inherited one SHALL bring the library's point back.

Every point SHALL be selectable. While points are selected, a bar SHALL cover the grid's header with
their number, Export, Delete and Cancel; when the selection ends, the title and the search SHALL be
back, with the search as it was. Export SHALL download the selected points in the format "Point
lists" describes. Delete, in the bar as in a row, SHALL name the points it removes, ask for
confirmation and remove their tables as one form edit. It SHALL leave inherited points in place and
say so, and SHALL not show in the bar while only inherited points are selected. The selection SHALL
end with Cancel, after Delete, and when another device is shown.

A table too narrow for its three columns SHALL leave out Last value, and the kind filters SHALL wrap
when they don't fit on one line.

#### Scenario: Filter by kind
- **WHEN** Pump01 has 24 points and 3 of them declare an alarm
- **THEN** the filter offers Alarm 3, and choosing it shows those 3 points under the title Alarm points, 3 in Pump01

#### Scenario: Points that are not sent
- **WHEN** 2 points of Pump01 become nothing in Cumulocity, and a user chooses the filter Not sent
- **THEN** the table shows those 2 points under the title Points not sent, 2 in Pump01

#### Scenario: Methods are points
- **WHEN** Pump01 has the point `startPump` with `access = "call_method"`
- **THEN** its row shows Method under In Cumulocity, and the filter Method 1 shows it

#### Scenario: Delete a point from its row
- **WHEN** a user moves the pointer over the row of `lastCommand` and chooses Delete there
- **THEN** the editor names `lastCommand` and asks to confirm, and after the confirmation the TOML holds no table of it

#### Scenario: Delete two points
- **WHEN** a user selects `bearingTemperature` and `flow` and chooses Delete
- **THEN** the editor names both points and asks to confirm, and after the confirmation the TOML holds neither point's table

#### Scenario: Export two points
- **WHEN** a user selects `inflowTemperature` and `bearingTemperature` and chooses Export
- **THEN** the downloaded list holds those two points and no other

#### Scenario: Inherited points
- **WHEN** `meter07` inherits ten points from `em-3p-meter`
- **THEN** the ten rows carry `em-3p-meter` and end in Edit without Delete

#### Scenario: Inherited points selected
- **WHEN** a user selects the ten points `meter07` inherits from `em-3p-meter`
- **THEN** the bar shows 10 selected items with Export and Cancel, and without Delete

#### Scenario: Own and inherited points deleted
- **WHEN** a user selects an own point and an inherited point and chooses Delete
- **THEN** the confirmation names the own point and says that the library's point stays, and confirming removes only the own point

#### Scenario: Selection over a search
- **WHEN** a user searches for `Temperature`, selects one of the points found and chooses Cancel in the bar
- **THEN** no point is selected, and the header shows the title and the search for `Temperature` again, with the same points below

#### Scenario: Selection and another device
- **WHEN** a user selects two points of Pump01 and then shows Pump02
- **THEN** no point of Pump02 is selected, and the bar is gone

#### Scenario: Narrow table
- **WHEN** the points table is too narrow for Point, In Cumulocity and Last value
- **THEN** it leaves out Last value, and a point's drawer still shows it

#### Scenario: Table on a phone
- **WHEN** a user opens Pump01 on a phone
- **THEN** each row shows the point, In Cumulocity and Edit, and the kind filters wrap onto a second line

#### Scenario: Search by address
- **WHEN** a user searches for `ns=2;s=Bearing`
- **THEN** the table shows only the 2 points whose address contains `ns=2;s=Bearing`, and the title says 2 of 24 in Pump01

### Requirement: Point drawer
A click on a point's row, or Edit in it, SHALL open the point in a bottom drawer, on a screen of any
width, as "Drawers in the editor" describes. The drawer SHALL work on a copy of the point, with
Cancel and Apply in its footer: a field SHALL change the copy, and Apply SHALL write the copy into
the file as one form edit. Its header SHALL show the point's id, its device and its address in
short, with arrows to the previous and the next point. The arrows SHALL follow the order of the
table, with the filter and search it had when the drawer opened. Going to another point SHALL first
write the changes to the shown one into the file, as Apply does; Cancel and Escape SHALL then drop
only what changed on the point shown.

The drawer SHALL have two columns: On the device, Data reporting and Advanced on the left, and In
Cumulocity on the right. On a screen narrower than 992 pixels, they SHALL be one column in that
order. On the device SHALL hold the point's id, its address fields, its data type, its unit and its
access. For OPC UA, Browse SHALL show the device's namespace file, chosen as for Add points from
namespace, as a tree in the drawer, in place of the point's sections. Use node SHALL set the
picked node's address in the copy, and Back SHALL return to the point without a change. The data
type field SHALL show the node's data type on the server when a namespace file holds the node.
Advanced SHALL hold the name, the description, the scaling, the value map, whether the point is
enabled, the protocol's rarer keys and "Also set, kept as is". An inherited point's drawer SHALL be
read-only, as "Library references" describes.

Add point SHALL open the drawer on a new point, without arrows. Apply SHALL add the point at the end
of the device's own, and Cancel SHALL leave the file as it was.

#### Scenario: Open a point
- **WHEN** a user clicks the row of `bearingTemperature` of Pump01
- **THEN** a bottom drawer shows `bearingTemperature`, with Pump01 and the point's address below it, and the file is unchanged

#### Scenario: Two fields, one edit
- **WHEN** a user changes the unit and the data type of `flow` and chooses Apply
- **THEN** the TOML holds both, and one undo in the TOML view takes both back

#### Scenario: Cancel
- **WHEN** a user changes the unit of `flow` and chooses Cancel
- **THEN** the file is unchanged

#### Scenario: Next point
- **WHEN** the table shows the 3 points of the filter Alarm, and a user opens the first and chooses Next point
- **THEN** the drawer shows the second of these 3 points

#### Scenario: Next point with changes
- **WHEN** a user changes the unit of `flow`, chooses Next point and then Cancel
- **THEN** the TOML holds the new unit of `flow`, and the next point is unchanged

#### Scenario: Drawer on a phone
- **WHEN** a user opens `bearingTemperature` on a phone
- **THEN** the drawer shows On the device, Data reporting, Advanced and In Cumulocity below each other, with Cancel and Apply at the bottom of the screen

#### Scenario: New point dropped
- **WHEN** a user chooses Add point, enters an id and chooses Cancel
- **THEN** the file holds no new point

#### Scenario: Browse for a node
- **WHEN** a user chooses Browse on a point of Pump01, whose namespace file holds the node `ns=2;s=Pump01.Flow` of type `Double`, picks that node and chooses Use node
- **THEN** the drawer shows the point again, with `ns=2;s=Pump01.Flow` as its address and `Double` next to the data type, and Apply writes it

#### Scenario: No namespace file
- **WHEN** a user chooses Browse on a point of a device without a namespace file
- **THEN** the drawer says so and offers to scan the device or upload a namespace file

### Requirement: What a point becomes in Cumulocity
The In Cumulocity section of a point's drawer SHALL show the kinds that apply to the point as cards
and SHALL write the point's `meta` as the flows read it (`flows/README.md`), changing only the keys
a card sets and keeping the other keys of `meta`:
- **Measurement** SHALL be on unless `meta.measurement = false` or the point's value, after its
  map, is a text, which the flows don't send as a measurement and the card SHALL say so. It SHALL
  offer the type, fragment and series, with the names in force as placeholders, resolved as
  contract §5.5 resolves them; in single output, the placeholders SHALL say that the gateway's
  `ot-measurement` settings apply. A `group` the point sets SHALL show as its type and fragment,
  marked deprecated, and SHALL be kept. Switching the card off SHALL write `measurement = false`.
- **Alarm** SHALL offer one card per alarm the point declares, and a way to add one, each with the
  condition (above, below, equals, not equals, or while the value is true), the value, the
  hysteresis for above and below, the severity, the text, and under Advanced the type, with the
  flows' defaults as placeholders: major, `{point} is {value}` and `<point>_alarm`.
- **Event** SHALL offer one card per event the point declares, and a way to add one, each with when
  it is raised (on every change, when a condition starts to hold, or for every reading), the text,
  and under Advanced the type, with the flows' defaults as placeholders.
- **Parameter** SHALL be on by default for a point whose access lets the connector write it, and
  off for a read-only one, as contract §5.2 has it. Switching it off for a writable point SHALL
  write `parameter = false`, and switching it on for a read-only point `parameter = true`, with a
  note that Cumulocity shows its value read-only. It SHALL show the parameter set and key the point
  updates, or its fragment, with the names in force as placeholders.
- **Method** SHALL show for a `call_method` point, instead of the other cards, and SHALL say that
  Cumulocity calls it with a `c8y_CallMethod` operation.

A point that becomes none of these SHALL show Not sent in the table. On a gateway's tab, a card that
is on SHALL carry New while the installed file doesn't have that kind for the point, and with
several alarms or events, not that alarm or event.

#### Scenario: New alarm
- **WHEN** a user switches Alarm on for `bearingTemperature` and sets above `80`, hysteresis `2`, severity Critical and the text `Bearing at {value} °C`, and chooses Apply
- **THEN** the point's `meta` holds `alarm = { severity = "critical", text = "Bearing at {value} °C", when = { above = 80, hysteresis = 2 } }`, keeps its `measurement` table, and the row shows Measurement and Alarm

#### Scenario: Measurement names
- **WHEN** the point `flow` has `meta = { measurement = { group = "process", series = "flow" } }`
- **THEN** the Measurement card shows the type and fragment `process` from `group`, marked deprecated, and the series `flow`, and changing the point's id to `flowRate` keeps the series `flow`

#### Scenario: Text value
- **WHEN** a point has `datatype = "string"` and no `meta`
- **THEN** its row shows Not sent, and the Measurement card says that text is not sent as a measurement

#### Scenario: Read-only parameter
- **WHEN** a user switches Parameter on for `firmwareVersion`, which has `access = "read"`
- **THEN** the card says that Cumulocity shows its value read-only, and after Apply the point's `meta` holds `parameter = true`

#### Scenario: Parameter without a measurement
- **WHEN** a user switches Measurement off for `pumpSpeed`, which has `access = "read_write"`, and chooses Apply
- **THEN** the point's `meta` holds `measurement = false`, and its row shows Parameter only

### Requirement: Data reporting of a point
The Data reporting section of a point's drawer SHALL offer Read by and Transmit, with the values in
force as placeholders:
- **Read by**: for a point the connector can subscribe to, such as an OPC UA variable,
  Subscription (the default) with its sampling interval, or Cyclic read (`subscribe = false`) with
  its poll interval; for a point that only arrives pushed, such as an SNMP trap, Received, without
  a rate; for any other point, Cyclic read with its poll interval. The interval in force SHALL be
  resolved as the connectors resolve it: the point, the device, then the connector, the poll
  interval's default of 2 s, and for the sampling interval the poll interval in force when no level
  sets one.
- **Transmit**: Every reading, or On change (`report` with `on_change`) with the deadband, at most
  once per interval and the settle time, each with a heartbeat (`max_interval`); and in grouped
  output (`[connector] output = "group"`) one value every interval, held or as aggregates (mean;
  mean, min and max; mean, min, max and last), as `grouping` by sample. Since the connectors refuse
  aggregates with a `report` policy, choosing aggregates SHALL also switch off the report policy
  the point inherits.

The section SHALL say how many values a day the choice sends at most. The point's other grouping
keys SHALL be in its Advanced fold. A method point SHALL have no Data reporting section, since the
connectors refuse its keys there.

#### Scenario: Interval from the device
- **WHEN** Pump01 sets `sampling_interval = "2s"`, and `bearingTemperature` sets no interval
- **THEN** Read by shows Subscription with the placeholder 2 s and the hint From the device

#### Scenario: Cyclic read
- **WHEN** a user sets Read by to Cyclic read for `bearingTemperature`
- **THEN** Read by shows the poll interval in force, and after Apply the point holds `subscribe = false`

#### Scenario: Aggregates in grouped output
- **WHEN** the file sets `output = "group"` and no `report`, and a user sets Transmit for `bearingTemperature` to mean, min and max every 10 s
- **THEN** the section says up to 25,920 values a day, and after Apply the point holds `grouping = { aggregate = ["mean", "min", "max"], every = "10s" }`

#### Scenario: Aggregates under an inherited heartbeat
- **WHEN** the file sets `output = "group"` and `[connector] report = { max_interval = "30m" }`, and a user sets Transmit for `bearingTemperature` to mean every 10 s and chooses Apply
- **THEN** the point also holds `report = { max_interval = "0" }`, and the editor reports no problem

#### Scenario: Single output
- **WHEN** the file sets no `output`
- **THEN** Transmit offers Every reading and On change, and says that values every interval need grouped output

### Requirement: Values in force
In a point's drawer and the settings drawers, an empty field SHALL show as its placeholder the value
that applies: the device's, the connector's, a library's or the default, with a hint that says where
it comes from. The rarely set keys SHALL be in Advanced folds: one below Data reporting in a point's
drawer, one at the end of each settings drawer, and one in each alarm and event card. A fold SHALL
be open when a value inside it is set or has a problem, and closed otherwise; the user SHALL be able
to open and close it, and an open fold SHALL stay open while its drawer shows the same point or
settings, also after the problem is fixed. There SHALL be no switch between a basic and an advanced
form.

#### Scenario: Default as placeholder
- **WHEN** a file sets no `poll_interval` at any level
- **THEN** the poll interval in Connector settings is empty, shows 2 s as its placeholder, and says Default

#### Scenario: Advanced with a value
- **WHEN** a file sets `[connector] max_inflight = 8`
- **THEN** Connector settings open with the Advanced fold open, showing 8

#### Scenario: Advanced without a value
- **WHEN** nothing in the Advanced fold of Pump01's Device settings is set
- **THEN** the fold is closed

### Requirement: Drawers in the editor
A point, Connector settings, Device settings, Library settings and Add device SHALL open in a bottom
drawer, as the Codex describes it (`BottomDrawerService`), and not in a modal. A drawer SHALL span
the content area, and SHALL have a header with its title, a body that scrolls and a footer with its
buttons, centered as in the Codex. No drawer SHALL open over another: a namespace tree SHALL show
inside the drawer that offers it. A click outside a drawer SHALL not close it. Cancel SHALL close
the drawer and leave the file unchanged. Escape SHALL do the same, but SHALL ask first when the
drawer holds changes that are not applied, and in Browse SHALL only go back to the point.
Confirmations, such as Delete device, SHALL stay modals and open over the drawer; Escape SHALL then
close only the confirmation. An open drawer SHALL take the focus on its first field, and a closed
one SHALL give it back to the control that opened it, or after a point's drawer as "Editor by
keyboard and screen reader" describes.

#### Scenario: Settings in a drawer
- **WHEN** a user chooses Edit on Pump01's line
- **THEN** Device settings open in a bottom drawer over the editor, with Cancel and Apply in its footer

#### Scenario: Escape with changes
- **WHEN** a user changes the endpoint in Device settings and presses Escape
- **THEN** the editor asks before it drops the change, and the file is unchanged either way

#### Scenario: Confirmation over a drawer
- **WHEN** a user chooses Delete device in Device settings, then presses Escape in the confirmation
- **THEN** the confirmation closes, and Device settings stay open with Pump01 unchanged

#### Scenario: Escape in the namespace tree
- **WHEN** a user chooses Browse in the drawer of `flow` and then presses Escape
- **THEN** the drawer shows `flow` again, with the changes made before Browse

### Requirement: Connector settings
Connector settings SHALL open from the editor in a bottom drawer, with the section titles on the
left and the fields on the right, and SHALL hold what applies to the whole file: Service (the
protocol, the service name, with From the file name while it is `tedge-dot-<file name>`, and the
log level), Data reporting (the defaults of "Data reporting of a point" for every device and
point, and in grouped output how a device's readings are grouped), the protocol's shared settings
from `[connection]` (for OPC UA the client's application name and URI, the connect and request
timeouts, and the default security), and in Advanced the output, the requests in flight, the MQTT
broker, the timeouts and the measurement names of grouped output. Apply SHALL change the file in
the editor as one edit, and Cancel SHALL leave it unchanged; neither SHALL change anything in the
repository or on the gateway. Switching the protocol SHALL ask for confirmation first, as it
changes every device and point.

#### Scenario: Apply
- **WHEN** a user sets the log level to `debug` in Connector settings and chooses Apply
- **THEN** the TOML holds `log_level = "debug"` in `[connector]`, the file shows 1 change, and the gateway gets no operation

#### Scenario: Cancel
- **WHEN** a user changes the service name in Connector settings and chooses Cancel
- **THEN** the file is unchanged

### Requirement: Device settings
Device settings SHALL open from Edit on the device's line in a bottom drawer laid out like Connector
settings, with the sections Connection, Device, Data reporting and Advanced:
- **Connection**: the protocol's address. For OPC UA, the endpoint, the security as one choice,
  and the sign-in as one of Anonymous, User and password, or Certificate, showing only the chosen
  one's fields. For Modbus, the transport, then only its fields: the host and port for
  TCP, the serial port and its settings for RTU, and the unit id.
- **Device**: the name, unique in the file; the type, with the type the device inherits from its
  first library as placeholder; the point libraries; and in grouped output the measurement type,
  fragment and series of its points, with the connector's as placeholders.
- **Data reporting**: the device's defaults, with the connector's as placeholders.
- **Advanced**: for OPC UA the namespaces, the server certificate checks, deprecated security,
  plaintext passwords and the password file; the requests in flight, the default value mode and
  whether the device is enabled.

Delete device SHALL be at the end of Device settings, SHALL ask for confirmation and SHALL remove
the device's section. Apply and Cancel SHALL work as in Connector settings. Choosing a sign-in or
a transport SHALL remove the keys of the other choices on Apply.

#### Scenario: Sign-in fields
- **WHEN** a user picks User and password as the sign-in of Pump01
- **THEN** the drawer shows the user and the password, and not the certificate fields

#### Scenario: Modbus over a serial line
- **WHEN** a Modbus device has `transport = "rtu"`
- **THEN** the drawer shows the serial port, baud rate, parity, stop bits and data bits, and not the host and port

#### Scenario: Delete device
- **WHEN** a user chooses Delete device for Pump02 and confirms
- **THEN** the file holds no section for Pump02, and the form shows Pump01

### Requirement: Adding a device
Add device SHALL open a bottom drawer with three steps, Connect, Points and Review, with Back and
Next in its footer, and Next disabled until the step's required fields are set. Connect SHALL ask
for the protocol, as tiles with the preview protocols under More; the device's name, unique in the
target file; its connection, as Device settings ask for it; and the target: the open
file when it has that protocol, on the OT connectors tab also another connector file of the
gateway with that protocol, or a new file, named as Add file names one. Under Management, the
protocol SHALL be the file's and the target the open file. Points SHALL be as "Points for a new
device" describes. Review SHALL show the device's connection, its points with what each becomes in
Cumulocity, and the target. Add SHALL write the device at the end of the target file as one form
edit and open it in the editor. Nothing SHALL change on the gateway until Install, and nothing in
the repository until Save, except Save as library.

#### Scenario: Second pump
- **WHEN** a user adds `Pump02` to `opcua-pump.toml` with an endpoint and the library `pump-v2`, and chooses Add
- **THEN** the file holds a section for `Pump02` with `points_from = ["pump-v2"]`, the form shows Pump02's tab with its points, the file shows 1 change, and the gateway gets no operation

#### Scenario: Name taken
- **WHEN** a user enters the name `Pump01` for a device in a file that has `Pump01`
- **THEN** the field says that the file has a device of that name, and Next stays disabled

#### Scenario: Other protocol
- **WHEN** a user adds a device from `opcua-pump.toml` on the tab and picks Modbus
- **THEN** the target offers the gateway's Modbus connector files and a new file, and not `opcua-pump.toml`

### Requirement: Points for a new device
The Points step SHALL offer three sources: Browse server (OPC UA), Library and Paste a list.
- **Browse server** SHALL show as a tree the newest namespace file whose endpoint is the device's,
  and SHALL let the user pick another namespace file. Without a matching file, the step SHALL say
  so and SHALL offer the other namespace files, Library and Paste a list. Variables and methods
  SHALL be ticked in the tree and listed with the point each gives. Add device SHALL send no
  operation to the gateway.
- **Library** SHALL reference a library of the protocol, as Device settings do, and SHALL show its
  points.
- **Paste a list** SHALL take points as "Point lists" describes.

For points from the server or a list, what each becomes in Cumulocity SHALL be suggested by rules,
not by AI, and SHALL be changeable before Next: a method becomes a Method, a writable value a
Parameter without a measurement, a boolean whose name contains `alarm`, `fault`, `error` or `trip`
an Alarm, any other number or boolean a Measurement, and a text an Event. Save as library SHALL be
offered to users who can add repository entries: when the device is added, it SHALL save the
points as a new point library in the repository, and the device SHALL reference that library
instead of holding the points.

#### Scenario: Points from a namespace file
- **WHEN** a user picks Browse server for `Pump02`, whose endpoint matches the newest namespace file, and ticks 9 variables
- **THEN** the step lists 9 points with their In Cumulocity suggestions, and Review shows them

#### Scenario: No namespace file for the endpoint
- **WHEN** a user picks Browse server for `Pump02`, whose endpoint `opc.tcp://10.0.4.22:4840` no namespace file has
- **THEN** the step says that no namespace file matches, offers the other namespace files, Library and Paste a list, and `gw-1` gets no operation

#### Scenario: Suggestions
- **WHEN** a user ticks the nodes `Flow` (Double), `Running` (Boolean), `PumpFault` (Boolean), `Mode` (String), `SpeedSetpoint` (Double, writable) and the method `startPump`
- **THEN** their points are suggested as Measurement, Measurement, Alarm, Event, Parameter and Method, and each suggestion can be changed

#### Scenario: Save as library
- **WHEN** a user ticks Save as library with the name `pump-v2` and adds the device
- **THEN** the repository holds the entry `tedge-dot-points.opcua.pump-v2` with the points, and the device holds `points_from = ["pump-v2"]` and no points of its own

### Requirement: Point lists
Paste a list SHALL take cells copied from a spreadsheet, separated by tabs, or a CSV file, with a
header row. The columns SHALL be accepted in any order and case: Point and Address are needed, and
Type, Unit, Scale, In Cumulocity and Access are optional.
- **Point**: the point's id, unique in the device.
- **Address**: for Modbus a table and a 0-based address (`holding 9`, `input 0`, `coil 12`,
  `discrete_input 0`) or a register number of five or six digits as manuals write it (`40001` and
  `400001` are holding 0, `30001` input 0, `10001` discrete_input 0, `00001` coil 0); for OPC UA a
  node id; for SNMP an OID.
- **Type**: a data type of the contract that the protocol supports, such as `uint16` or `float32`.
- **Unit**: the point's unit. **Scale**: a factor applied to the value read
  (`transform.multiplier`).
- **In Cumulocity**: `measurement`, `alarm`, `event` or `parameter`; empty, the rules of "Points
  for a new device" suggest one.
- **Access**: `read`, `write` or `read_write`; empty, `read_write` for a parameter and `read` for
  the rest.

Each row SHALL be checked before it is added. A register number SHALL be converted, and the
preview SHALL show the number pasted below the address it became. A Modbus register row without a
type SHALL be read as `uint16`, with a warning, and a coil or discrete input as `bool`. A row that
cannot be read, or whose point an earlier row has, SHALL be left out with the reason. Nothing SHALL
be added before Next. Download template SHALL give a file with the header row and an example row
for the protocol, and Export in the points table SHALL write the selected points in the same
columns, in the table's order, so that a list can go to a spreadsheet and back. Export SHALL leave
out disabled points and the points a list cannot hold, such as methods, and SHALL not show while
the selection holds nothing else.

#### Scenario: Register number
- **WHEN** a pasted row has the address `30001`
- **THEN** the point reads input register 0, and the preview shows `30001` below its address

#### Scenario: Letter O for a zero
- **WHEN** a pasted row has the address `4OO12`
- **THEN** the row is left out with the reason that its address is neither a register number nor a table and address

#### Scenario: Register without a type
- **WHEN** a pasted Modbus row has no type
- **THEN** the point is read as `uint16`, and the row warns about it

#### Scenario: Columns in any order
- **WHEN** a list has the header `address;unit;point` in CSV
- **THEN** the rows are read by their headers

#### Scenario: Export and paste
- **WHEN** a user selects all points of `chiller1`, exports them and pastes the file into Add device for `chiller2`
- **THEN** the preview holds the same points, with the same addresses and what each becomes in Cumulocity

#### Scenario: Only methods selected
- **WHEN** a user selects only `startPump` and `stopPump`, which are methods
- **THEN** the bar offers Delete and Cancel, and not Export

### Requirement: Last value of a point
When the editor knows the gateway, the Last value column SHALL show what Cumulocity last received
for each point on the device's child device, whose external ID is
`<gateway's c8y_Serial>:device:<device name>`: the newest value of the point's measurement series
with its time, whether its alarm is active with its severity and time, its newest event's time and
text, its parameter's value from the child device's managed object, and a method's last call with
its status. When the device is shown, the editor SHALL load these with one request each: the
child device's managed object, with its latest measurements where the tenant provides them, else
one measurement query for the recent minutes, newest first; its active alarms; its recent events;
and its recent operations. It SHALL then update them from realtime notifications
while the device is shown, SHALL not poll, and SHALL read nothing on the gateway. The line above
the points SHALL show the newest of these times. Before the gateway has registered the device, the
column SHALL show No device yet. Without a gateway the column SHALL not show.

#### Scenario: Measurement
- **WHEN** the newest measurement of Pump01's child device holds `bearingTemperature` = 47.9 °C at 10:41:12 am
- **THEN** the row of `bearingTemperature` shows 47.9 °C and 10:41:12 am

#### Scenario: Realtime update
- **WHEN** a new measurement of Pump01 arrives while its points are shown
- **THEN** the row shows the new value without a reload and without another request

#### Scenario: Active alarm
- **WHEN** `bearingTemperature` declares an alarm of type `bearingHot`, and that alarm of Pump01's child device is active with severity major since 10:38 am
- **THEN** the row of `bearingTemperature` shows the active alarm, major, since 10:38 am

#### Scenario: Device not registered yet
- **WHEN** Pump02 was added but not installed
- **THEN** its points show No device yet

### Requirement: OT connectors tab on any screen
From 992 pixels wide, the OT connectors tab SHALL show the file list and the editor pane side by
side in a card as high as the screen, each scrolling inside; the list SHALL take a third of the
width up to 360 pixels, and the pane the rest. Below 992 pixels, the list SHALL sit above the pane,
the page SHALL scroll, and Discard and Install SHALL stay at the bottom of the screen. The file's
status, path and service SHALL scroll with the form.

#### Scenario: Wide screen
- **WHEN** a user opens the tab on a screen 2560 pixels wide
- **THEN** the file list is 360 pixels wide and the editor pane takes the rest

#### Scenario: Phone
- **WHEN** a user opens the tab on a phone and scrolls down Pump01's points
- **THEN** the page scrolls, and Discard and Install stay at the bottom of the screen

### Requirement: Editor by keyboard and screen reader
The OT connectors tab and the editor SHALL work with the keyboard alone and SHALL name what they
show to a screen reader. Each file in the tab's list SHALL be a tab stop that Enter or Space opens.
The device tabs SHALL be one tab stop, and the arrow keys, Home and End SHALL select another tab.

The Tab key SHALL lead from the kind filters and Add points to the search and then the points. While
the bar of a selection covers the header, it SHALL lead from Add points to the bar instead, and a
screen reader SHALL not find what the bar covers. When the bar goes away under the focus, the focus
SHALL go to the points. The search SHALL be named Search points, and after a search or another
filter, a screen reader SHALL hear how many points show.

The points SHALL be a tab stop named Points, with one row as the current one: the row of the point
opened last, or the first. The up and down arrow keys SHALL make the previous or next row the
current one without opening it, and Enter SHALL open its point. The table SHALL mark the current row
while the points have the focus, and a screen reader SHALL hear the point's id and place, such as
"status, 2 / 24". Each row's checkbox, Edit and Delete SHALL be named after its point.

In a point's drawer, the arrows SHALL be buttons named Previous point and Next point. After either,
the focus SHALL stay on the button, also at the first and the last point, and a screen reader SHALL
hear the new point's id and place. The up and down arrow keys SHALL stay with the fields. Closing
the drawer SHALL put the focus back where the point was opened, on the points or on a row's Edit,
at the row of the point the drawer showed last; when that row is gone, on the points.

The number of changes beside Install SHALL be a button that says whether its list is open. Escape
SHALL close the list and put the focus back on the button. An icon that marks a problem SHALL be
read as Has problems, and the All filter SHALL be named All when it shows only its count. Text in
the editor SHALL have a contrast of at least 4.5:1: warning and success text SHALL use the Codex's
dark variants, and an alarm's severity SHALL be dark text beside a colored mark.

#### Scenario: Open a point by keyboard
- **WHEN** a user tabs from the search to the points of Pump01, presses the down arrow and then Enter
- **THEN** a screen reader hears "status, 2 / 24", and the drawer of `status` opens with the focus on its first field

#### Scenario: Through the points and back
- **WHEN** a user opens `status` with Enter on the points, chooses Next point twice and presses Escape
- **THEN** a screen reader hears each point's id and place, and after Escape the focus is on the points, with the row of the fourth point as the current one

#### Scenario: Edit by keyboard
- **WHEN** a user tabs to Edit in the row of `status`, presses Enter and then Escape
- **THEN** the focus is back on Edit in the row of `status`

#### Scenario: Selection by keyboard
- **WHEN** a user selects two points with the Space key, goes back with Shift and Tab to Cancel in the bar and presses Enter
- **THEN** the search, which the bar covered, never had the focus, and after Cancel the focus is on the points

#### Scenario: List of changes by keyboard
- **WHEN** a user presses Enter on 2 changes beside Install and then Escape
- **THEN** the list opens and closes, and the focus is on 2 changes

#### Scenario: Drawer by keyboard
- **WHEN** a user presses Enter on Connector settings and then Escape
- **THEN** the focus is on Protocol while the drawer is open, and on Connector settings after it closes

#### Scenario: Severity on a tag
- **WHEN** the In Cumulocity column shows the alarm `pumpCommandFailed` with severity major
- **THEN** Major is dark text beside an orange mark, not orange text
