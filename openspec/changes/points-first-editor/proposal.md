# Proposal

## Why

The connector file editor's form follows the TOML file from top to bottom: connector, MQTT,
connection, device, points. Measured in the plugin at 1440 px wide, a new OPC UA file has 30 inputs,
31 help buttons and 16 hint lines before its only point. In the OPC UA demo pump file, the first of
24 points sits 1,304 px down, after 25 inputs, in a form 2,350 px tall. Broker, request limits and
log level open the form, although they are set once per gateway or never.

What matters most, what a point becomes in Cumulocity, can only be written in TOML: the form lists
`meta` under "Also set, kept as is", 26 lines of it in that file. Raising an alarm when a bearing
runs hot means finding the point among 24 expanders and extending an inline table by hand. Points
have no overview, search or filter, and inherited values show as hints such as "Empty: the device
setting" instead of the value that applies.

A UX review on 12 to 14 December 2026 turned the editor around: points first, settings out of the
way, a guided flow only for the first minutes with a new device, and TOML one click away. It
checked the concept against the Codex and other products, and took the decisions this change
specifies. The first review of this change moved the settings from modals into the Codex's bottom
drawers.

## What Changes

- **A table of points per device.** The form opens on the file's first device with its points in a
  data grid: Point, Address, In Cumulocity, Data reporting and Last value. It filters by what the
  points become in Cumulocity, with counts, and searches by point or address. Methods are points,
  with a filter of their own. Delete is the only action on several points at once.
- **One panel per point.** Selecting a point opens its panel beside the table: *On the device*
  (address, Browse for OPC UA, data type, unit), *In Cumulocity* (a card each for measurement,
  alarm, event, parameter and method), *Data reporting* (Read by, Transmit) and *Advanced*. The
  cards write the point's `meta`, which today needs TOML. The measurement card names the
  measurement's type, fragment and series (hame-c8y/tedge-dot#12).
- **Settings in bottom drawers.** *Connector settings* holds what is set once per file; *Device
  settings* holds a device's connection, name, type, point libraries and data reporting, and
  Delete device. Both open in a bottom drawer, as the Codex describes, with section titles on the
  left. Apply changes the file in the editor; Install, or Save under Management, stores it as
  before. An *Advanced* fold opens by itself when a value inside is set, and an empty field shows
  the value that applies.
- **Many devices.** Up to five devices are tabs. From six on, they are a list beside the points,
  with a filter and each device's state, so a device that stopped sending stands out.
- **Add device**, at the end of the tabs or the list, in a bottom drawer with three steps: Connect,
  Points, Review. Points come from the server (OPC UA), a library or a pasted list. What each point
  becomes in Cumulocity is suggested by rules and can be changed; Save as library keeps the points
  for the next device of the type. The device then opens in the editor, and nothing changes on the
  gateway until Install.
- **Test** in Add device and Device settings asks the gateway to connect to an OPC UA endpoint and
  report what the server offers, so the security choice lists only what works. *Scan*, in Browse
  server, scans a new device before it is installed.
- **Last value** of each point, from Cumulocity: a few requests when a device opens, then realtime
  updates while it stays open. Nothing is read on the gateway.
- **The same editor** on the gateway's OT connectors tab and under Management, in one pull request
  without a staged rollout.

Not part of this change:

- **Data Preparation.** Handing points to Cumulocity Data Preparation, whose AI assistant writes
  their mapping, is a later change (hame-c8y/tedge-dot#14). The editor itself has no AI, and
  nothing in this change uses AI.
- Points from a document, and points from a pasted list for a device that exists (paste stays in
  Add device).
- Changing several points at once, other than deleting them.
- Test for protocols other than OPC UA.

## Capabilities

### New Capabilities

- `connection-test`: the `c8y_TestConnection` operation, with which a gateway connects to an OPC
  UA endpoint without credentials and reports the server and the endpoints it offers.

### Modified Capabilities

- `device-management-ui`: the form becomes devices and a points table with a point panel, settings
  drawers, a device list and Add device; new requirements for what a point becomes in Cumulocity,
  its data reporting and last value, pasted point lists and the connection test.
- `namespace-scan` (from the open change `opcua-namespace-browser`): a scan can take its device from
  an uploaded connector file, for a device that the gateway's files don't define yet; the scan
  operation and its connection settings say so.

## Impact

- `ui/`: the connector form's sections give way to new components for the devices, the points
  table, the point panel, the settings drawers, the device list and Add device, with plain,
  tested modules for the points, what they become in Cumulocity, data reporting, last values,
  suggestions and pasted lists. The text-preserving writes, the checks, the TOML view, the device
  tab's pane and the install flow stay.
- `operations/` and both builds: the `c8y_TestConnection` operation, run by a new
  `tedge-dot endpoints` command in the C and the Rust build, and the `file` parameter of
  `c8y_ScanAddressSpace`.
- Docs: the form sections of `doc/c8y-connector-files.md`, which the docs site publishes, and the
  site's guides where they describe the editor; a release highlight.
