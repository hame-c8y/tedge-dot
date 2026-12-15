# Design

## Context

`FileEditorComponent` (`tdot-file-editor`) is the editing core of both hosts: the editor page under
Management (`ConnectorEditorComponent`, `/ot-connectors/:id`) and the file pane of a gateway's OT
connectors tab (`FilePaneComponent`). It holds the Form and TOML views, takes the checks its host
passes (`file-checks.ts`, `validation.ts`) and emits the text. The form of a connector file is
`connector-form.component.ts`, which stacks the file's tables in its order: protocol, connector
(with reporting, measurement names and grouping), MQTT, connection, then a fieldset per device
with its address, its collapsed device settings, a read-only table of inherited points and its
points as expanders. A library's form is `library-form.component.ts`.

Every form edit takes the same path: `FormState.set(path, value)` changes a copy of the parsed
config, and `writeKeepingLayout` (`toml-write.ts`) writes it into the text with toml-patch,
appending new tables, and returns text only if that text parses to exactly the new config.
Otherwise the editor asks before it rewrites the file. The model behind the form is untyped
(`Config = Record<string, any>`); its helpers (`form-model.ts`, `libraries.ts`,
`opcua-security.ts`, `measurement-changes.ts`, `namespace-points.ts`) are plain modules with Jest
tests. There are no component tests.

What a point becomes in Cumulocity is decided by the flows from the point's `meta`
(`flows/README.md`): `meta.measurement`, `meta.alarm`, `meta.event` and `meta.parameter`, with
`access = "call_method"` for methods. No form field writes `meta` today. The child device of a
connector device has the external ID `<gateway's c8y_Serial>:device:<name>`, which the namespace
scan already relies on.

## Goals and non-goals

Goals: points first, with what each becomes in Cumulocity in plain fields; settings in bottom
drawers; the values in force where a field is empty; a short way to add a device; the last values
from Cumulocity next to each point; one editor for both hosts; text-preserving writes as today.

Non-goals: Data Preparation and anything that uses AI (hame-c8y/tedge-dot#14); points from a
document; pasting points into a device that exists; changing several points at once other than
deleting them; reading data on the gateway; a staged rollout behind a switch; any change on the
gateway. Testing an OPC UA endpoint from the gateway and scanning a device before it is installed
need new operations there, so they come in a later change with their parts of the editor; the
user decided this on 14 December 2026.

## Decisions

### Layout

The form of a connector file has, from top to bottom: the device tabs, or from six devices on a
device list on the left; the selected device's line (where it connects, its type, the time of its
newest data, Edit); and the points table, with the panel of the selected point on its right. A
toolbar above the devices holds Connector settings, in both hosts. A file without devices shows
only Add device. Five as the limit for tabs is the UX review's decision: a few tabs show every
device at once, and a list scales to many devices and has room for each one's state.

### Small screens

The form measures its own width, so it behaves the same on the tab and under Management. Under
600 pixels, a panel beside the table or the 260-pixel device list leaves neither enough room: the
table's two narrow columns need about 300 pixels and the panel's fields as much again. There the
panel takes the table's place, hiding the table rather than removing it so its filters, search and
selection stay, and the device list becomes a select with Add device beside it. Opening a point
scrolls to the panel; closing it scrolls back to the point's row.

A table narrower than its columns' minimums leaves out Last value first, then Data reporting, then
Address: the address identifies the point on the device and stays longest, and the last value is
also on the device's own tabs. Point and In Cumulocity always show. The kind filters wrap rather
than overflow; they turn to icons before they wrap, as before.

On the gateway tab the file list and the pane sit side by side from 992 pixels (Codex's md), the
list a third of the width but at most 360 pixels, so a wide screen goes to the editor. Below 992
pixels the list sits above the pane and the page scrolls instead of the card, with Discard and
Install pinned to the bottom of the screen and headers that stick below the shell's header. The
file's status, path and service scroll with the form at every width: on a laptop they took a third
of the pane's height.

### One form for both hosts

The new form replaces `connector-form.component.ts` inside `FileEditorComponent`, which keeps its
inputs and outputs and gets one more: the gateway, when the host knows it. The pane passes its
gateway; the editor page passes none. Everything that needs a gateway (last values, device states
and scans) is shown only with one. The namespace picker's handback (`PickerContextService`,
`PendingFileService`) and the pane's drafts (`DraftStore`) stay as they are.

The new components are the device tabs and device list, the device line, the points table, the point
panel with its cards, and the drawers: Connector settings, Device settings, Library settings, Add
device and the namespace tree of Browse. The logic they need goes into plain modules, each with Jest
tests:

| Module | Holds |
| --- | --- |
| `points-model.ts` | The rows of a device's table: own and inherited points (`resolveDevice`), their kinds, address in short, filter counts, search |
| `point-meta.ts` | Reading and writing the cards of In Cumulocity to and from `meta`, keeping the keys no card covers |
| `in-force.ts` | The value in force of each field with its source: point, device, connector, library or default |
| `transmit.ts` | Read by and Transmit to and from `subscribe`, the intervals, `report` and `grouping`; values a day |
| `point-list.ts` | Parsing pasted or uploaded lists, Modbus register numbers, row checks, Export and the template |
| `suggest.ts` | The rules that suggest what a point from a scan or a list becomes |
| `last-values.ts` | The requests for a device's last values, matching them to points, realtime updates |
| `add-device.ts` | The device table built from the three steps, target choices, Save as library |

### Writes keep the file's layout

Every change goes through `FormState.set` and `writeKeepingLayout`, as today. A panel field writes
when it changes. A drawer works on a copy of the config, and Apply writes the copy as one edit, so
one Apply is one change in the Changes view and one step of undo in the TOML view. Delete of
several points, Delete device and Add are one edit each. A new device is a new table, which
`writeKeepingLayout` appends at the end of the file; a new point is appended at the end of its
device, as today. When the edit cannot keep the layout, the editor asks before it rewrites the
file, as today.

### What a point becomes in Cumulocity

The panel reads the kinds from the point and writes only the keys a card sets:

| Card | On when | Writes |
| --- | --- | --- |
| Measurement | `meta.measurement` is not `false` and the value is a number or a boolean, or a text with a numeric map | `meta.measurement.type`, `.fragment`, `.series`; off writes `meta.measurement = false` |
| Alarm | `meta.alarm` is set | `meta.alarm`: a table for one alarm, a list for more; `severity`, `text`, `when`, `type` |
| Event | `meta.event` is set | `meta.event`: a table or a list; `text`, `when`, `every`, `type` |
| Parameter | the point is writable and `meta.parameter` is not `false`, or `meta.parameter` is set | `meta.parameter`: `false`, `true`, or a table with `set`, `key`, `group` or `fragment` |
| Method | `access = "call_method"` | nothing; the other cards don't show |

A card leaves a key empty unless the user sets it, so the flows' defaults keep applying and show as
placeholders. Removing the last key of a table removes the table, and an empty `meta` goes, as
`setAt` already prunes empty tables. `group` in `meta.measurement` is shown as the type and
fragment it sets, marked deprecated, and is kept unless the user sets a type or fragment, which
writes those keys and removes `group`, as the flows read them first. Alarm conditions map to
`when` as `above` and `below` with `hysteresis`, `equals` and `not_equals`, and "while the value is
true" as no `when`. The deprecated reporting keys in `meta` (`on_change`, `deadband`,
`min_interval`, `debounce`) are listed under Also set, with the deprecation.

### Data reporting

Read by maps to `subscribe` and the intervals. For a point the protocol can subscribe to (OPC UA
variables today), Subscription is `subscribe` absent or `true` and shows the sampling interval;
Cyclic read is `subscribe = false` and shows the poll interval. Points the protocol only pushes
(SNMP traps, CAN frames) show Received. `form-model.ts`'s `isPushed`, which knows only OPC UA, is
extended to these cases.

Transmit maps to `report` and `grouping`, resolved key by key as the connectors do. Every reading
is no `report` policy in force; On change is `report.on_change = true` with `deadband`,
`min_interval` and `debounce`; the heartbeat is `max_interval` in both. Every interval, in grouped
output only, is `grouping = { every = …, aggregate = … }` with `by = "sample"` implied. As the
connectors refuse a point whose effective policy has both an aggregate and a report policy, the
panel writes an off value (`"0"`, `false`, `0`) for each `report` key the point inherits when the
user chooses aggregates, and removes those off values when the user leaves aggregates. Values a day
are 86,400 s divided by the shortest interval that bounds the choice (the sampling or poll
interval, `min_interval`, or `every`), times the number of aggregates; a heartbeat adds nothing to
the maximum.

### Values in force

`in-force.ts` resolves each field with the rules the connectors use (`sdk/config.rs` and the
contract): poll interval point, device, connector, 2 s; sampling interval point, device,
connector, then the poll interval in force; `report` and `grouping` key by key over connector,
device, library point and point; measurement names in grouped output by contract §5.5
(`resolveName` in `site/src/lib/batch.ts`); the device type from the first library that declares
one; OPC UA security with `opcua-security.ts`. Each result carries its source, which the hint
under the field names: From the device, From the connector, From `<library>`, or Default. In
single output, the measurement names come from the gateway's `ot-measurement` settings, which the
editor cannot see: the placeholders show the flow's defaults and the hint says so.

An Advanced fold opens when the panel or drawer opens if a key inside it is set or has a problem.
Its open state then belongs to the user until the panel or drawer closes, so fixing a problem
doesn't close it under the cursor.

### Drawers

Connector settings, Device settings, Library settings, Add device and the namespace tree of
Browse open with `BottomDrawerService.openDrawer` from `@c8y/ngx-components`, which the plugin's
SDK 1025.12 has. The Codex offers the bottom drawer as the alternative to a modal when the content
needs more room; it slides up over the view and spans the content area, so these editors need no
width of their own. Each drawer component uses the Codex's markup: a `card-header` with the title,
which carries `id="drawerTitle"`, an `inner-scroll` body, and a `card-footer` with the buttons,
centered as in the Codex example. In the settings drawers, each section's title and description
sit on the left of its fields, as the research page draws them. Delete device sits at the end of
Device settings, as the centered footer holds only Cancel and Apply. The research page draws the
drawers of Connector settings, Device settings and Add device; Library settings and the Browse
tree follow the same pattern, as the user confirmed on 14 December 2026.

The editor opens a drawer with the working copy in `initialState` and gets the result back as the
Codex example does, through a promise the drawer resolves on Apply; it then writes the copy as one
edit. The drawers open with `disableClickOutside: true`, so a click outside neither closes a
drawer nor reaches the editor behind it, and with `closeOnEscape: false`: the drawer handles
Escape itself, as the Codex describes for drawers with side effects, and asks before it drops
changes that are not applied. Cancel drops them without asking. Navigating away closes the drawer,
the service's default. Add device shows the namespace tree inside its Points step, so no drawer
opens over another.

The drawers check their copy with the host's checks as the user types and show errors at the
fields. Apply is always enabled, and the errors it carries stay at the fields and at the button
that opens the drawer, as they block Save and Install anyway.

### Confirmations stay modals

Delete device, Delete of points, the protocol switch, rewriting a file and dropping changes ask
with `ModalService.confirm`, as today. A confirmation opens over the drawer, and the drawer leaves
Escape to it, as `BottomDrawerComponent` does for a modal on top. This reading of the review
feedback is the plugin's choice, and the user can overturn it.

### The tab's dialogs stay

The dialogs the OT connectors tab got in thin-edge/tedge-dot#184 (Add file, Replace with
repository entry, the install confirmation and the others) stay modals; this change doesn't touch
them. This is also a reading of the review feedback that the user can overturn, in this change or
a later one.

### Settings choices

The protocol switch in Connector settings asks for confirmation and uses `switchProtocol`, as
today. Sign-in and transport are choices whose fields replace each other. On Apply, the keys of the
choices not taken are removed: Anonymous removes `user`, `password`, `password_file`,
`user_certificate` and `user_private_key`; a Modbus transport removes the other transport's keys.
Device settings show the password as a password field; the secret mask of the TOML view stays.

### Many devices

The list from six devices on shows each device's name, its address in short and its state. The
filter matches the name and the address. The state comes from the child device's managed object,
which the last values read anyway: a warning with the time when `c8y_Availability.status` is
`UNAVAILABLE`, else the newest of `c8y_Availability.lastMessage` and the latest measurements, else
No device yet when the external ID is unknown. Without a gateway, the list shows no state.

### Last values

`last-values.ts` reads the gateway's `c8y_Serial` once (`/identity/globalIds/<id>/externalIds`),
then each device's child by its external ID, cached while the editor is open. A 404 is No device
yet. For the shown devices, it reads the child's managed object with `withLatestValues=true`,
which carries `c8y_Availability`, the latest measurements and the parameter fragments; where the
tenant doesn't provide latest values, one measurement query for the last 10 minutes, newest first.
For the selected device it also reads active alarms, the newest 50 events and the newest 20
`c8y_CallMethod` operations. That is five requests for a device, then realtime subscriptions
(measurements, alarms, events, operations and the managed object of the child) while it is shown,
dropped when the user leaves it or the editor closes. Nothing polls. The device list's states read
at most six devices at a time.

A point's measurement is matched by the fragment and series in force; when the gateway renames
measurements in single output, the match falls back to a series named as the point's id in any
fragment, then shows nothing. Alarms and events match by type in force, parameters by set and key
in force, and methods by `c8y_CallMethod.point`.

### Add device

The drawer holds Cumulocity's stepper (`C8yStepper`) with the steps Connect, Points and Review, with
Back, Next and Add in its footer. Its draft lives in the drawer until Add. Connect reuses the fields
of Device settings' Connection section. The targets are the open file when it has the protocol, on
the tab the gateway's other connector files of the protocol and a new file, which goes through Add
file's naming. Add on another file opens that file in the pane with the device as its draft; Add on
a new file creates the draft file first. Under Management, the protocol is the file's and the target
is the open file.

Points come from one source per device:

-  **Browse server** opens the newest namespace file whose `server.endpoint` matches the device's
  endpoint, in the namespace picker's tree, and lets the user pick another namespace file, such as
  one scanned from a device of the same model. Without a matching file, the step says so. A scan
  needs a device the gateway's files define, so a device whose server no file covers takes its
  points from a library or a list, or is scanned from the tab after Install, as today.
-  **Library** adds a `points_from` entry, as Device settings do.
-  **Paste a list** parses with `point-list.ts` and shows a checked preview.

`suggest.ts` proposes the kinds: a method a Method; a writable node or row a Parameter, with
`meta.measurement = false` so that setpoints don't fill the measurements; a boolean whose name
contains `alarm`, `fault`, `error` or `trip` an Alarm on `true`; another number or boolean a
Measurement; a text an Event on change. The rules work on names and types only, so they are
predictable and need no service.

Save as library, for users who may add repository entries, creates the library entry
`tedge-dot-points.<protocol>.<name>` on Add, before it writes the device; if that fails, nothing is
added and the drawer says why. The device then holds `points_from = ["<name>"]` and no points. On
the tab, Install declares and sends the new library before the file, as "Installing a file" does
for every referenced repository library the gateway doesn't support.

### Pasted lists

The parser takes tab-separated cells or CSV with `,` or `;`, picked from the header row, with
quotes as RFC 4180 has them. Headers match case-insensitively. Modbus register numbers of five
digits map 0xxxx to coils, 1xxxx to discrete inputs, 3xxxx to input and 4xxxx to holding
registers, each minus 1; six digits work the same way with the larger range. A table and a
0-based address are taken as they are. Scale becomes `transform.multiplier`. Export writes the
same columns with a comma, so a list goes to a spreadsheet and back unchanged; Download template
writes the header row and one example row for the protocol.

### Libraries in the editor

A library's form is the points table and the point panel without devices, the device line or
last values, with Library settings (protocol, device type, version, description, namespaces) in
the header. In a connector file, inherited points are rows marked with their library, read-only in
the panel, with Override, which copies the point into the device with the same id. The read-only
table "From point libraries" goes.

### Keyboard and screen text

Up and down in the table move the selection and the panel; Enter opens the panel; Escape closes the
panel, and in a drawer works as "Drawers" says. The rows are one tab stop, the grid's container:
the Codex data grid makes no row focusable, and a tab stop per row would add one more for each
point next to its checkbox. Enter on an open point goes to the panel, so the keyboard doesn't pass
every checkbox to get there, and closing the panel from inside puts the focus back on the rows. A
polite live region reads the open point's id and place, as the focus stays on the rows while the
arrows move the panel; where the panel takes the table's place, the focus goes to the panel, a
region named after the point. The bottom drawer neither takes the focus nor gives it back, so
`EditorDrawer` does both. The grid names every row's checkbox "Selected", so the table names each
after its point once the rows render. Codex's warning and success colors are 2.4:1 and 3.1:1 as
text on white; text uses their dark variants, and the alarm severity on a tag is dark text beside
a colored mark. Labels stay a few words: Points, In Cumulocity, Data
reporting, Read by, Transmit, Advanced, Apply, Add device, Browse server, Library, Paste a
list, Save as library, Export, Download template, No device yet, Not sent. Hints name a source or a
value (From the device, Default: 2 s). Explanations of the flows, the resolution rules and the list
format go into `doc/c8y-connector-files.md`. Times use Cumulocity's date pipe in the user's locale.

### What goes away

The stacked sections of `connector-form.component.ts` (connector, reporting, measurement names,
grouping, MQTT, connection, device fieldsets, Device settings collapse, From point libraries) and
the Add device button below the last device. Their fields move into the drawers and the panel.
`library-form.component.ts` keeps its `[library]` fields in Library settings and loses its list of
point expanders.

### Order with the open changes

`editor-protocol-address` is done but not archived; its "Form view" text is the base this change's
MODIFIED "Form view" replaces, so it is archived first. `opcua-namespace-browser` stays open, by
the user's decision on 14 December 2026, as four of its tasks (bench tests and checks) are still
open. This change modifies none of its requirements, and none of its requirement names collide
with this change's; its picker is what Browse server and Add points from namespace open, as it
is. The keys the cards and Transmit write (`meta.measurement.type` and
`.fragment`, `output = "group"`, `grouping`) came with `measurement-type-fragment`, merged in
thin-edge/tedge-dot#129 but not archived; this change touches none of its specs.

## Risks

- **Measurement names in single output.** The gateway's `ot-measurement` settings can rename
  measurements, which the editor cannot see; placeholders and last-value matches may then differ
  from Cumulocity. The hint says so, and the match falls back to the point's id.
- **Latest values are a feature preview.** Without them, one measurement query per device covers
  the last 10 minutes; a point that sends less often shows no value until it sends.
- **External IDs.** The lookup assumes thin-edge.io's default child ID. A device registered with
  another ID shows No device yet, as a device that never connected does.
- **Availability.** `c8y_Availability` is there only when the child has a required interval; the
  state then falls back to the time of the newest data.
- **No scan before install.** A new OPC UA device whose server no namespace file covers can't be
  browsed in Add device. Its points come from a library or a list, or from a scan after Install;
  the later change with the gateway's new operations closes this gap.
- **Inline tables.** `meta` is often inline, and alarms and events can be lists of inline tables.
  If toml-patch cannot write a change in place, the editor asks before it rewrites the file, which
  drops comments; the tests cover the shapes in the packaged files and the flows' README.
- **One pull request.** The change is large. The modules land with their tests first in the
  branch's history, and the components on top, so the review can go in that order.
