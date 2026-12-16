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

Reworked on 15 December 2026: in the first build, a point opened in a panel beside a table of five
columns. The user's review replaced the panel with a bottom drawer, made the table slimmer, moved
Export into the grid's selection bar and asked for a list of the changes not installed yet. This
design describes the rework; tasks 3.2, 3.3, 7.1, 9.2, 9.3, 10.1 and 10.2 describe the panel as
built, and sections 11 to 14 of the tasks replace it.

## Goals and non-goals

Goals: points first, with what each becomes in Cumulocity in plain fields; points and settings in
bottom drawers; the values in force where a field is empty; a short way to add a device; the last
values from Cumulocity next to each point; one editor for both hosts; text-preserving writes as
today.

Non-goals: Data Preparation and anything that uses AI (hame-c8y/tedge-dot#14); points from a
document; pasting points into a device that exists; changing several points at once other than
deleting them; reading data on the gateway; a staged rollout behind a switch; any change on the
gateway. Testing an OPC UA endpoint from the gateway and scanning a device before it is installed
need new operations there, so they come in a later change with their parts of the editor; the
user decided this on 14 December 2026. Removing a declared file or its entry in the
gateway's list is out of scope, decided on 16 December 2026.

## Decisions

### Layout

The form of a connector file has, from top to bottom: the device tabs, or from six devices on a
device list on the left; the selected device's line (where it connects, its type, the time of its
newest data, Edit); a toolbar with the kind filters and Add points; and the points table over the
full width, whose own header holds its title and the search. A point opens in a bottom drawer over
all of it (see "The point's drawer"). A toolbar above the devices holds Connector settings, in both
hosts. A file without devices shows only Add device. Five as the limit for tabs is the UX review's
decision: a few tabs show every device at once, and a list scales to many devices and has room for
each one's state. The tabs are 36 pixels high, and 44 on a phone: Codex's 48 and 64 are made for a
page's tabs and took too much room between small buttons.

### Points table

The table shows Point, In Cumulocity and, with a gateway, Last value: which point it is, what it
becomes, and whether it arrives. Under Management it has the first two. Address and Data reporting
are set once and read in the point's drawer, so they are no columns; the user decided on 15 December
2026 not to offer them as added columns in the first version either. The address came back the same
day, on the user's request, in the small line below the point's id and before the data type and the
unit: without it, comparing points with a device's documentation, or seeing that two points read the
same node, meant opening them one by one. Data reporting stays in the drawer, as most points use the
defaults. Where a narrow column has no room for both, the data type goes to a line of its own, and
an address longer than the column is cut off with a tooltip. The Point column gets the largest share
of the width for this. The point's name is in the drawer's Advanced fold, and the search finds it.

The header, the rows and the selection use what `c8y-data-grid` of SDK 1025.12 has:

- **The search** is the grid's own, on the right of its header, in place of the toolbar's. It shows
  without `serverSideDataCallback` and matches its text in the values of the columns' paths. The
  table has one path, on the Point column, whose value becomes a text of the point's id, name and
  address. So the search finds these three and nothing else. The grid searches half a second after
  the last key, or at once on Enter, and gives the text out through `onBeforeSearch`. The table
  keeps that text and applies the same match to its rows, as the title's count, the current row's
  place and the neighbours in a point's drawer need the rows that show. `filterRows` follows the
  grid's match for this: it ignores case, but no longer spaces at the ends.
- **The title** is the grid's `title`, a plain text: All points · 24 in Pump01. So the count stands
  in the size of the title, where the screen has it smaller and gray. The grid's own count, x of y
  items, comes only with the label No filters and a help button, and a control in the header has its
  place on the right, away from the title. The text is translated as a whole with the number and the
  device in it. With a search it reads 2 of 24, as All points and 2 alone would contradict each
  other. A device without a name is Device 2, as in the select.
- **Row actions** are `actionControls` of the built-in types Edit and Delete. The grid draws Delete
  with Codex's `showOnHover`, which from 1200 pixels on hides it until the row is hovered. The table
  overrides that and always shows it: hidden, it looked as if Delete existed only on small screens.
  `showIf` leaves Delete out of inherited rows. The pencil replaces the chevron at the end of a row,
  and a click anywhere else in the row, except on the checkbox, opens the point as well.
- **The selection bar** is the grid's own, with `bulkActionControls` of the built-in types Export
  and Delete, and its Cancel. `showIf` hides Delete while only inherited points are selected, and
  Export while a list can hold none of the selected points: from three methods it would write a file
  with only a header. To export a whole device, the user selects all rows first. The bar lies over
  the header and leaves the title and the search in the page below it, so they come back unchanged
  when the selection ends.
- **Confirmations** name the points. The build says only how many leave the device.
- **Pages** hold 100 points. The grid's pager shows only above that, as the title has the number.

The grid keeps its selection as row keys, and the keys of own points are their positions
(`own:<index>`), as ids can be missing or double while a file is edited. The same keys exist in the
next device, and after a Delete they stand for other points. So the table clears the selection when
another device is shown, after every Delete, also one from a row, and when the file's text is
replaced from outside the form. For the last, `FileEditorComponent` counts the texts the form didn't
write itself (`revision`), so that an edit in a drawer keeps the selection and Discard doesn't. The
build clears it only after the bar's Delete, so points selected in one device are still selected, by
position, in the next.

### Small screens

The form measures its own width, so it behaves the same on the tab and under Management. Under 640
pixels, the 260-pixel device list leaves the table too little room, and becomes a select with Add
device beside it. Point, In Cumulocity and the rows' actions take 352 pixels. A point needs no rule
of its own: its drawer spans the content area at any width. From 992 pixels it has two columns;
below, one, in the order the columns have in the page, so that the order of the fields, of the Tab
key and of a screen reader is the same at any width.

A table narrower than its columns' minimums leaves out Last value, which is also on the device's own
tabs and in the point's drawer. Point, In Cumulocity and the row's actions always show. The kind
filters wrap rather than overflow; they turn to icons before they wrap, as before. On a phone, Codex
wraps the grid's header, with the search below the title. The bar of a selection lies over that
header and wraps too, its number above its actions, or its Cancel would be cut off. Below 992
pixels, Codex stacks a row's cells, so the row and not its cells carries the mark of a change.

On the gateway tab the file list and the pane sit side by side from 992 pixels (Codex's md), the
list a third of the width but at most 270 pixels, so a wide screen goes to the editor. It stays a
list and not a dropdown, as it shows the status and the unsent changes of every file; a name cut off
shows in full in a tooltip. Below 992 pixels the list sits above the pane and the page scrolls
instead of the card, with Discard and Install pinned to the bottom of the screen, above the table's
header, and headers that stick below the shell's header. With more than a few files the pane starts
below the fold, and a click on a file seemed to do nothing, so opening a file scrolls to the pane,
and on a phone picking a date in History scrolls to the version. The file's status, path and service
scroll with the form at every width: on a laptop they took a third of the pane's height.

The TOML view had a height of its own, the screen's minus a fixed 520 pixels for what stands around
it. With the steps of an install above it, that was more than the pane had left, and Monaco kept the
mouse wheel, so the last lines were out of reach. The pane's content is now a flex column, and the
TOML view, the diff and a version's text take what is left in it, at least 320 pixels (240 for a
version), or below 992 pixels 60% of the screen. When the minimum applies, the pane scrolls. The
anchor that brings the cursor into view sits at the cursor's place in the text only while it is
used: left there, it kept the old height after the window got smaller, and the pane scrolled into
empty room. Monaco gets `alwaysConsumeMouseWheel: false`, so the wheel goes on to the pane, or below
992 pixels to the page, at the end of the file. Under Management, where the page scrolls, the editor
keeps its own height.

### One form for both hosts

The new form replaces `connector-form.component.ts` inside `FileEditorComponent`, which keeps its
inputs and outputs and gets one more: the gateway, when the host knows it. The pane passes its
gateway; the editor page passes none. Everything that needs a gateway (last values, device states
and scans) is shown only with one. The namespace picker's handback (`PickerContextService`,
`PendingFileService`) and the pane's drafts (`DraftStore`) stay as they are.

The new components are the device tabs and device list, the device line, the points table, and the
drawers: the point with its cards, Connector settings, Device settings, Library settings and Add
device. The namespace tree is a part that the point's drawer and Add device share. The logic they
need goes into plain modules, each with Jest tests:

| Module | Holds |
| --- | --- |
| `points-model.ts` | The rows of a device's table: own and inherited points (`resolveDevice`), their kinds, address in short, filter counts, search |
| `point-meta.ts` | Reading and writing the cards of In Cumulocity to and from `meta`, keeping the keys no card covers |
| `in-force.ts` | The value in force of each field with its source: point, device, connector, library or default |
| `transmit.ts` | Read by and Transmit to and from `subscribe`, the intervals, `report` and `grouping`; values a day |
| `point-list.ts` | Parsing pasted or uploaded lists, Modbus register numbers, row checks, Export and the template |
| `suggest.ts` | The rules that suggest what a point from a scan or a list becomes |
| `last-values.ts` | The requests for a device's last values, matching them to points, realtime updates |
| `add-device.ts` | The device table built from the three steps, the check of its name, Save as library |
| `layout.ts` | Whether Last value fits the table's width, and the width from which the device list shows |
| `file-changes.ts` | The changes between two versions of a file by device and point, in a few words each, and their number |

The tab shows one file after another in the same form, and a row, like the shown device, is known by
its position. Without the file in it, `deviceKey` was the same for two files with as many devices,
and a selection went on to another file's points, ready for Delete. The pane therefore passes the
file's type, and with another one the form starts over. The form itself stays, so that the child
devices it looked up for last values need no second request. The way back from Create from namespace
names the device to open; the form reports when it shows it, and the pane drops the name, or every
later edit would open that device again.

### Writes keep the file's layout

Every change goes through `FormState.set` and `writeKeepingLayout`, as today. Every drawer works on
a copy of the config, and Apply writes the copy as one edit, so one Apply is one step of undo in the
TOML view. Delete of several points, Delete device and Add are one edit each. A new device is a new
table, which `writeKeepingLayout` appends at the end of the file; a new point is appended at the end
of its device, as today. When the edit cannot keep the layout, the editor asks before it rewrites
the file, as today.

toml-patch appends a new key at the end of its table, below the comments there, and TOML doesn't say
whose comment stands between two tables. It also takes a comment right above a key as the key's own,
and removes it with the key. A comment above a point belongs to the point, and one that ends a
section, such as a divider, must not get lost when a setting is tried and taken back.
`separateInsertedKeys` therefore moves the new key up to the table's last key, above all comments
and blank lines there. Clearing the key then gives the text back byte for byte, which the tests
check for each place a comment can have.

### What a point becomes in Cumulocity

The point's drawer reads the kinds from the point and writes only the keys a card sets:

| Card | On when | Writes |
| --- | --- | --- |
| Measurement | `meta.measurement` is not `false` and the value is a number or a boolean, or a text with a numeric map | `meta.measurement.type`, `.fragment`, `.series`; off writes `meta.measurement = false` |
| Alarm | `meta.alarm` is set | `meta.alarm`: a table for one alarm, a list for more; `severity`, `text`, `when`, `type` |
| Event | `meta.event` is set | `meta.event`: a table or a list; `text`, `when`, `every`, `type` |
| Parameter | the point is writable and `meta.parameter` is not `false`, or `meta.parameter` is set | `meta.parameter`: `false`, `true`, or a table with `set`, `key`, `group` or `fragment` |
| Method | `access = "call_method"` | nothing; the other cards don't show |

A card leaves a key empty unless the user sets it, so the flows' defaults keep applying and show as
placeholders. Removing the last key of a table removes the table, and an empty `meta` goes, as
`setAt` already prunes empty tables. `group` in `meta.measurement` is shown as the type and fragment
it sets, marked deprecated, and is kept unless the user sets a type or fragment, which writes those
keys and removes `group`, as the flows read them first. Alarm conditions map to `when` as `above`
and `below` with `hysteresis`, `equals` and `not_equals`, and "while the value is true" as no
`when`. The deprecated reporting keys in `meta` (`on_change`, `deadband`, `min_interval`,
`debounce`) are listed under Also set, with the deprecation.

**Conditions a value can meet.** The flows compare with `===` and take limits only for numbers, so
"while true" on a number never raises an alarm, and "not equals" without a value raises one at once.
The first build offered every condition for every point and started a limit at 0, which the first
positive value passes. `conditionOps` now gives the conditions for the value's kind (`valueKind`),
and the limit starts empty. `withKind` in `suggest.ts` starts an alarm the same way, so a list and
Add device give what the card gives.

An empty limit has to be somewhere between two sessions: the drawer's copy is a config, and the form
reads the card back from it. It is written as `above = ""`. The contract doesn't check `meta`, the
flows skip such a condition, and the editor's own check makes it a problem, so it never reaches a
gateway through the plugin. Leaving the key out would lose the choice Above, and an empty `when`
would read as no condition the form knows. Values typed into Equals get the type the point's value
has, as `"1"` never equals 1.

`conditionFindings` in `point-meta.ts` gives a missing value as a problem and a condition that never
or always holds as a warning. For an event the second means the same as the first: the flow takes
the first reading as the baseline and raises an event when the condition starts to hold, so without
`every = true` one that always holds is never raised. A warning doesn't block, since files with such
an alarm are on gateways today and everything else in them must stay installable. Only conditions
the file itself declares count: an alarm of a library is fixed in the library. `checkFile` reads a
point that patches a library's as the device gets it, for the type of its value. What was already a
`problem` of an alarm in the model, such as a severity that isn't valid, shows at its card only, as
the flows' README covers it and the file's other checks don't.

**Points that override a library's.** A device's point with the id of a library's is merged over it:
`meta`, `transform`, `report` and `grouping` key by key, everything else as a whole. The cards first
wrote the device's table as if it stood alone. There a removed key means "take the library's", so a
switch did nothing, and one changed name copied the library's other names into the device.

Each writer in `point-meta.ts` now gets the library's point and writes against it. Off is `false`,
also for alarm and event: an empty list would turn the flows off as well, but `publishes_sample` in
`measure.rs` takes only `false` as off, and grouped output would go on sending samples. An alarm or
event is written as a table with the differences if merging it gives exactly what the card shows. A
list comes second, since the connectors read `every` of an event only from a table. `SwitchMemory`
keeps what each position of a switch held, so that switching back gives the first text; where the
library already gives the result, nothing is written.

A name or option of the library can be replaced but not taken out: the merge has no word for "not
set". An alarm or event can, as the list replaces it.

*Enabled* and *Publish samples* had a fixed default, so a point the library disables showed On and
couldn't be switched on. Their default is now what applies without the key. The other fields show
the library's value as the placeholder, from `libraryValue` in `in-force.ts`.

A parameter set can also be a plain name, `parameter = "setx"`. A table of the point hides it as a
whole, so another option has to take the name along, but only where it was in force. With a table
that had no set, the next edit of Group would otherwise have brought the library's set back.

**The address of an override.** An address is one of the keys the merge replaces as a whole. Typing
an index on an override wrote `address = { index = 2 }`, the library's node ID was gone, and
tedge-dot refused the file. `override-address.ts` now starts the point's own address from the
library's, and takes it out again when it says nothing the library's doesn't. An emptied field means
"as in the library", as everywhere on an override. Where the rest of the address stays the point's
own, the library's value is written there again, as tedge-dot takes the address as a whole. It isn't
while another way names the point, also one typed only in part, nor in an address the file had
without that field. An override that leaves out a field the library has, such as its index, is
therefore written in the TOML view. The keys of another way to name the point stay behind: `node_id`
would win over a typed `identifier`, and AVEVA PI takes only one of its three.

The two addresses can be numbered differently. A library's node IDs count in `[library] namespaces`,
the point's own in the device's table, so they are translated, and the device's table gets what it
lacks. Without a table, the device's own points have the server's numbers, which the editor doesn't
know. The device then gets the library's table, as long as no other point of it depends on the
server's numbers. Otherwise the ID is taken as it is, and the connector logs its warning about such
points. A namespace that only this address needed goes with it.

A typed text can pass the library's value on its way to another one, and the key then leaves the
file in the middle of the word. So a field keeps what is typed until it is left.

**The rest of a condition.** `when` can hold two limits, and either raises the alarm. The card shows
one comparison and names the second below it. It kept only what it showed, so an edit of the limit
dropped the other one. Now the rest stays, and choosing the comparison of the second limit takes its
value over. That alone would lose the first limit for good when someone only looks at the other
choice, so `ChoiceMemory` keeps the condition of each choice of When, as `SwitchMemory` does for a
switch. It forgets them once the condition is edited: what was typed last then goes on into the next
choice. The memory belongs to the open drawer.

### Alarm on the connection

`flows/ot-alarm` raises an alarm from a device's link status when the device's `meta.alarm` declares
one. It is the table of a point's alarm with other defaults, and the status is a text with three
values. So `connection-alarm.ts` builds on the functions for a point's alarm, and
`alarm-fields.component.ts` holds the fields of both: the point's card gives it the conditions for
the value and projects the limit, Device settings give it three choices for the status. *Raise
after* and *Repeat after* show only there: a point's alarm can have them too, but the card names them
under Also set, as before.

On writes `alarm = {}`. `true` would read better, but the flow skips anything that isn't a table. A
test runs the flow's own `main.js` with the empty table and with each entry the editor calls not
valid. The flow's durations need a unit, unlike the connectors', so they have a check of their own.
A condition of its own, such as two statuses, is one more choice of When and stays one after another
is chosen, with the same memory.

A type that a point's alarm uses too is a warning without a winner: the flow keeps the one it sees
first, which depends on what arrives first. tedge-dot 0.1.0 is the last release without the flow's
part, so `versionWarnings` says so for it and older ones. The package's revision doesn't count.

### Measurement series of a device

Device settings offered *Point separator* for a device, which the schema and tedge-dot know only for
`[connector]`, so the field broke the file. `field-types.spec.ts` skipped a path the schema doesn't
know; now each path of the device's, the connector's, the library's and the point's drawer has to be
a key there. The place holds *Measurement series*, which a device can have.

One series for a device with several measurements makes them overwrite each other, so
`series-check.ts` makes the second half of `check_resolved` in `measure.rs`. tedge-dot refuses the
file when one of the two points is aggregated and otherwise says nothing. The editor makes the first
a problem and the second a warning. It stands at the table that gives the second point its series.
500 generated files gave the same answer as tedge-dot 0.1.0: of 150 refused ones, the editor refused
all, and of 350 accepted ones none.

### Incomplete addresses

The schema asks for an address but not for what is in it, and one incomplete address makes
tedge-dot refuse the whole file. `address-check.ts` has the keys each protocol needs, read from the
address parsers of both connectors. They are in the editor and not in the site's `protocols.json`:
its form shapes have no room for "one of these", and only the editor knows the point in the end,
with its library.

Both connectors drop a point or device with `enabled = false` before they read its address, so it
isn't checked. An address of a library shows at the point that patches it, whose fields can complete
it. The C connector takes an empty `node_id`, which no server has, and the Rust one refuses it, so
the editor does too. An empty `identifier` is a valid one for both. A point without any address
needs the same keys as one with half of it, so the problem stands at those fields too, in place of
the schema's, which names the address as a whole. The drawer has no field for that. It has none for
a method's IDs either, which Browse gives, so a method without an address keeps the one message,
which the drawer shows as *Address: is required*.

Of 3,080 generated files with addresses of all seven protocols, with and without libraries, the
editor and tedge-dot 0.1.0 (the C build) agree on 3,068. The other 12 are nine empty node IDs and
three points that are switched off, whose keys the schema checks all the same.

### Order of the checks

The checks of several levels report a place once. They took the first finding, so a warning from one
device could hide the problem from the next, and Install was enabled for a file tedge-dot refuses.
`findings.ts` collects them for all these checks: a problem takes the place of a warning.

### Data reporting

Read by maps to `subscribe` and the intervals. For a point the protocol can subscribe to (OPC UA
variables today), Subscription is `subscribe` absent or `true` and shows the sampling interval;
Cyclic read is `subscribe = false` and shows the poll interval. Points the protocol only pushes
(SNMP traps, CAN frames) show Received. `form-model.ts`'s `isPushed`, which knows only OPC UA, is
extended to these cases.

Transmit maps to `report` and `grouping`, resolved key by key as the connectors do. On change is a
`report` in force with `on_change`, `deadband` or `debounce`; Every reading is one without them, and
both have `min_interval` (At most every) and `max_interval` (Heartbeat). Every interval is
`grouping.by = "sample"` in force, also where an `aggregate` without `by` implies it, and with or
without `every`. It is offered in grouped output, and wherever the file already has it. As the
connectors refuse a point whose effective policy has both an aggregate and a report policy, the
drawer writes an off value (`"0"`, `false`, `0`) for each `report` key the point inherits when the
user chooses aggregates, and puts the table's `report` back when the user leaves aggregates in the
same drawer. Values a day are 86,400 s divided by the shortest interval that bounds the choice (the
sampling or poll interval, `min_interval`, or `every`), times the number of aggregates; a heartbeat
adds nothing to the maximum.

**A policy needs its duration.** Every interval first wrote `by = "sample"` alone. The drawer then
fell back to another choice, no field appeared, the checks found nothing, and tedge-dot refused the
whole file. Now the choice follows `by`, and starts with 1m when no level sets a duration. A value
that shows is better than an empty field with an error on the first choice.

`grouping-check.ts` makes the connectors' check (`GroupBy::from_table`, `check_values`) on the
grouping in force for each enabled point. The contract schema can't: whether `every` is missing
depends on all levels. The problem stands at the level that chose the policy, since that is where
the duration is usually meant, and once for all its points. A library point's choice is reported at
the device's point that patches it, or else at `points_from`. In a library it is a warning, as the
device may set the duration. The check is in the plugin and not in `site/src/lib`, which the plugin
copies: the docs site's config builder uses that, too, and this change leaves it alone.

A choice taken back before Apply brings back what it held, as Read by does. Leaving On change for
Every interval switches the change filters off, since they would go on holding values back without a
field that says so. At most every isn't left behind: it limits Every interval as well, so its field
shows there while a value is set or in force. It stays visible while it is edited, until another
choice or point, as a field that vanishes when it is cleared can't be corrected. At most every and
Heartbeat belong to every choice that shows them, so the last edit counts. Aggregates take both out;
what they held is kept apart (`switchAggregates`) and comes back with the last aggregate or another
choice. A key the policy refuses is never brought back. Group by in Connector settings works the
same way.

**A report policy and aggregates.** The drawer switches the report policy off when the user chooses
aggregates, but a level above can set one later, and tedge-dot then refuses the whole file.
`report-check.ts` makes the two checks that need the levels together: aggregates with a report
policy (`check_resolved` in `measure.rs`) and Heartbeat against At most every (`report.rs`). The
first stands at the level that set the later of the two values, since that edit made the conflict
and that drawer can undo it. The drawer names the settings still on and offers Switch off, as under
aggregates no field shows them.

For the second, the connectors make a difference: in one table a Heartbeat that isn't longer is
refused, but between levels they accept the file and raise the Heartbeat to twice At most every
(contract §5.3). An error would block files that run, such as a connector with a Heartbeat of 30m
and one slow point with At most every 1h. So that is a warning, and Heartbeat says the value used.

**Errors without a field.** The drawer shows one choice's fields, but an error can be about another
key, such as `window` at a point. `otherPolicyError` shows it at Transmit with its key.

**Deadband** is a text field, as the contract takes a number or a percentage. The estimate leaves it
out, as it can't know how often a value changes.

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

An Advanced fold opens when its drawer opens if a key inside it is set or has a problem. Its open
state then belongs to the user until the drawer closes or shows another point, so fixing a problem
doesn't close it under the cursor.

**Durations.** The form shows `1 s` in its hints and the connectors accept a space, but the
contract's pattern doesn't. The contract stays, as other tools read it. The fields drop the spaces
instead (`tidyDuration`), and the schema's message, which quotes the pattern, gets words in
`validation.ts`. Every reads `grouping` and the older `batch`, as `withTransmit` already wrote them:
the field was empty before and looked as if nothing was set.

### The point's drawer

The drawer gives a point the room the panel lacked: *On the device*, *Data reporting* and
*Advanced* on the left, the cards of *In Cumulocity* on the right, with the last value below them.
It opens the same way for a click on the row, for Edit and for Enter, and at every width, so there
is one way to edit a point. The id and the access stay in On the device; the screens show the
address, the data type and the unit.

It builds on the frame and the working copy of the settings drawers (`SettingsDrawer`): a copy of
the file's config with its own `FormState`, the path of the point in it, and the host's checks as
the user types. Override and Browse change the copy, so Cancel takes them back too. The last values
come as a signal, so they stay live while the drawer is open.

**Previous and next.** The arrows sit at the right end of the header: next to the point's id, they
moved with its length, and the next click missed them. They follow the rows the table showed when
the drawer opened. The list of keys is taken then, so a change that takes the point out of the
filter, such as switching its alarm off under the filter Alarms, doesn't move the neighbours. If the
shown point has changes, going to another one writes them first as one edit, as Apply does, and the
drawer takes a new copy of the file. When that edit would rewrite the file, the editor asks, as for
every edit; if the user keeps the file, the drawer stays on the point with its changes. For this the
drawer gets a function from the form that writes an edit and says whether it went in; today
`FileEditorComponent.onFormChange` doesn't say so. An overridden point changes its key from `lib:…`
to `own:…`, and the list follows.

**Browse** stands next to the node ID, which it sets, and not below the address fields. It opens the
newest namespace file of the device's endpoint. A library has no endpoint, so the tab gives the
editor the endpoints of the gateway's devices that use the library, read from the connector files
with their unsent changes, and Browse opens the file of the first that has one. Without any, it
opens the newest of the protocol. It lists every namespace file in the tenant, also the uploaded
ones, which name no gateway, and those of other gateways, such as of a device of the same model. A
scan of another gateway is never taken for the device's own, as the same address can be another
server there. Add device's Browse server follows the same rules. A click on a folder opens it: only
a node that gives a point can be picked.

What can be picked depends on the point's access in force, since Use node sets the address and data
type but never the access. A method picked for a point that reads a value would leave `object_id`
and `method_id` on a point that isn't `call_method`. The connector refuses such a file as a whole,
so every device in it would stop. The editor's checks can't always report it, as a point without
access can patch a library's method point and inherit its access. So methods are grayed out for such
a point, as arrays are, with the reason in a tooltip, and for a `call_method` point everything but
methods is. Browse doesn't change the access to fit the node instead: that would turn a measurement
into an action with one click. A user who wants that sets Access first.

A structure gives a point per field, and Browse used to take the first one without saying so. For a
point that reads a value, it opens like a folder now, and its fields are rows to pick, in the file's
order, before any nodes below it. The node or field the point has now is marked *Current*,
compared by namespace URI and not by index, as the file and the scan can number namespaces
differently. The search finds fields, too, and a structure found by its own name keeps all its
fields, or the search would lead to a row that can't be picked. Ticking in Add device and the
namespace picker of Add points stay as they are: there, a structure takes all its fields.

Browse would open a drawer over the point's drawer, and no drawer opens over another. The content of
`BrowseDrawerComponent` becomes a view of the point's drawer instead, in place of the two columns
and with Back and Use node in the footer, as the Points step of Add device holds the same tree. The
tree needs the full width, and beside the fields it would leave them too little. Use node puts the
address, and the data type and unit as today, into the copy. Escape goes back to the point. Scan and
the upload of a namespace file stay dialogs over the drawer, as the tab's other dialogs do. The scan
dialog gets the point's device. It used to take the gateway's first device when it didn't know the
one asked for, so Scan would have scanned another server; now nothing is selected in that case
(`chooseDevice`). The namespaces card still starts with the first one, as no device is asked for
there.

**Add point** opens the drawer on a copy that has the new point at its end, with the template and
the free id of `addPoint`. Nothing is in the file before Apply, so Cancel leaves nothing behind. The
point isn't in the table yet, so the drawer shows no arrows. Escape asks only when the user changed
something after the point was added to the copy.

**Switches.** Access between a value and a method, and Read by between a subscription and a cyclic
read, change which settings the point can have. A switch takes the others out (`point-switch.ts`):
left in, they blocked Install with problems at fields the drawer no longer shows, and a subscription
was sampled at the poll interval of the cyclic read before it. What a method refuses comes from the
contract's schema, so that the list follows the contract. What a switch took out is kept until Apply
or another point, because the arrow keys on a closed select run through its options, and a passing
choice must not cost the node ID.

A device's point can also patch a library's point. There, a switch can't take the library's settings
away: a patch replaces the address as a whole, and nothing else goes (contract §3.4). So a method
can become a value with a node ID of its own, as a method has only an address, but a value with a
data type can't become a method. `checkFile` now reports an access that leaves such a rest, which it
accepted before: without that, the switch would have removed the problem that kept Install disabled
so far, and left one only the gateway finds. The message names the missing address when that is all
that is wrong. A key the point sets itself is left to the check of the keys, so that nothing shows
twice. tedge-dot 0.1.0 (`describe` and `read`) accepts a library's method read at a node ID of its
own, and refuses it without one, as it refuses a method in place of a library's value.

**The unit of the former node.** Use node fills in the node's unit when the point has none, so a
second pick kept the first node's unit. The file doesn't say who set a unit. `withBrowsedNode`
compares it with the one the namespace file has for the node the point had: the same unit goes with
the node, any other is the user's. A user who typed just that unit loses it, which is rare, and the
unit stands next to the node ID.

**The server's data type** is kept by endpoint and node ID, and not by the row. So it goes with a
node ID typed by hand, a deleted point and Discard, without anything to clear.

### Drawers

The point, Connector settings, Device settings, Library settings and Add device open with
`BottomDrawerService.openDrawer` from `@c8y/ngx-components`, which the plugin's SDK 1025.12 has. The
Codex offers the bottom drawer as the alternative to a modal when the content needs more room; it
slides up over the view and spans the content area, so these editors need no width of their own.
Each drawer component uses the Codex's markup: a `card-header` with the title, which carries
`id="drawerTitle"`, an `inner-scroll` body, and a `card-footer` with the buttons, centered as in the
Codex example. In the settings drawers, each section's title and description sit on the left of its
fields, as the research page draws them. Delete device sits at the end of Device settings, as the
centered footer holds only Cancel and Apply. The research page draws the drawers of a point,
Connector settings, Device settings and Add device; Library settings follow the same pattern, as the
user confirmed on 14 December 2026.

The editor opens a drawer with the working copy in `initialState` and gets the result back as the
Codex example does, through a promise the drawer resolves on Apply; it then writes the copy as one
edit. The point's drawer can write more than once, when the user goes from point to point. The
drawers open with `disableClickOutside: true`, so a click outside neither closes a drawer nor
reaches the editor behind it, and with `closeOnEscape: false`: the drawer handles Escape itself, as
the Codex describes for drawers with side effects, and asks before it drops changes that are not
applied. Cancel drops them without asking. Navigating away closes the drawer, the service's default.
Add device shows the namespace tree inside its Points step and a point shows it in place of its
sections, so no drawer opens over another. The tree had half the screen's height, which left a gap
above the footer that grew with the window, and a list that ends above a gap looks complete.
`FillDrawerDirective` measures the room down to the footer and gives it to the list. In Add device,
what stands below the list, such as Save as library, stays in view where both fit. Where the points
table stacks below the tree, up to 40 pixels of it show, so that a user sees that something follows.

**Defaults and a point's own reading.** Connector settings call their section *Data reporting
defaults* and say that each point can set its own, as users took it for the only place to set a read
interval. In Device settings the section moved into Advanced on 15 December 2026, by the user's
decision: a device rarely has defaults of its own between the connector's and the point's. Advanced
names the fields while it is closed, and opens when one of them is set, also by any key that
Transmit writes.

The drawers check their copy with the host's checks as the user types and show errors at the
fields. Apply is always enabled, and the errors it carries stay at the fields and at the button
that opens the drawer, as they block Save and Install anyway.

### Create from namespace

The page belongs to the first version of the namespace browser, and this change adds only what was
missing on the way back. Where it was opened is in its address (`?gateway=…&file=…`), not in a
service, so it survives a reload, which the editor's context doesn't. `fromTabParams` writes it and
`pickerOrigin` reads it, with the same check of the ID as for the editor. The SDK's breadcrumb takes a
path without a query, so it leads to the tab with its first file; Cancel opens the file.

Cancel compares what is ticked with what the chosen targets gave (`selectionChanged`), as a target's
own points start ticked. Without that, Back to the editor would ask every time.

**Who has the newest text.** The page gets the file's text when it opens and gives it back with Back
to the editor. With the browser's Back and Forward, it could do so again later, with an older text
than the editor's. So the page's context ends when the user leaves the page, whatever the way, and
Forward shows the page as after a reload. On a gateway's tab, the draft has the text already. Under
Management it exists nowhere else: the browser's Back therefore hands it to the editor the page was
opened from, as the page says "Your unsaved changes in the editor are kept." A text handed to an
editor is for the next one that opens, and only for its file (`PendingFile`). The editor takes it
before it reads the entry, so that a slow answer can't take what a later editor was handed. When the
entry can't be read, the editor gives the text back (`Handover.giveBack`), unless another editor
opened meanwhile.

**Another target.** What the page ticked for a target (`given`) goes with it, and what the user
ticked or changed stays, as the nodes of one server often go into two devices. Dropping the user's
ticks too would be simpler, but would lose work with one look at another target.

**Back to the device.** The form opens a file on its first device, so a point added to the second one
was out of view. The page now hands the editor a device with the text: the one the points went to,
else the one the page was opened from. A tab has its text as a draft, so it can get a device without
a text. For the tab, the device is also in the page's address, next to the gateway and the file:
Cancel, the breadcrumb and the browser's Back then also work after a reload and from the Namespaces
card, where the page has no context. It isn't in the tab's own address: there, it would have to
follow every click on a device. The form drops a device it was given as soon as the user chooses one,
so a device the file doesn't have leaves the first one open and can't take over later.

### The open file in the address

The tab reads `?file=` when it opens, for the links that lead to a file, and now also writes it when
another file is selected. `replaceUrl` keeps the browser's history as it was: with one entry per
file, Back would walk through the files before it leaves the tab. The tab marks these navigations as
its own, so the new address neither rebuilds it nor touches a draft. Any other change of the
address, such as a link or an edited address, opens the file it names, and closes a drawer, which
belongs to the file before. A file the gateway doesn't have changes nothing, and the address names
the open file again.

### Check data

Check data led to the list of child devices, where the user had to find the one they had just
changed. It now opens the measurements of the device the form shows. The child device is looked up on
the click, by the external ID "Last values" describes, so the tab sends nothing for a link nobody
uses. It is therefore a button and no link.

### Changes not installed yet

The pane's footer counts the changes today with `changeCount` of `line-diff.ts`: runs of changed
lines. A list by point can't match that number. One point changed in two places of the file counts
as two, and two neighbouring points can count as one. The number and the list get one source,
`file-changes.ts`, which compares the two versions as parsed configs and returns one entry for each
place that differs: a point, a device's settings, the settings of the file (`[connector]`,
`[mqtt]`, `[connection]`) or library. The number is the count of entries, in the pane, in the tab's
list of files and in the popover's title. An entry is a place and not a single key, so the number
doesn't grow while a user works on one alarm, and three points changed are three changes.

- A device added or removed is one entry, with its number of points, and its points have none. The
  points it gets from a library are named by the library, as their number isn't in the file. A file
  that isn't on the gateway yet is one entry as well.
- Devices match by name, then by address. Points match by id, then by address, as
  `measurement-changes.ts` matches them; a renamed one says what its name was.
- The words come from what the form shows: Alarm bearingHot added, with its condition and severity;
  Unit °C, was K; Cyclic read every 2 s. An override has the words of one, Alarm off or Alarm:
  severity minor. The libraries tell which points are overrides; while one isn't known, a point
  without an address is taken for one, as every other point needs it. A key the form has no field
  for shows its name. A password, token or community shows as changed, without a value, as the
  Changes view masks it.
- When the configs are equal but the text isn't, the one entry says Comments or layout. When a
  version can't be parsed, such as during an edit in the TOML view, the one entry says so. A comment
  changed next to other changes has no entry; the full diff is under Changes.

`changeCount` goes, and with it `line-diff.ts`, which nothing else uses. A change is compared with
what the gateway has now, as in the Changes view, or with the content it started from while that
isn't loaded. Comparing parses both versions, so the result is kept per draft until its text
changes.

The number is a button that opens an ngx-bootstrap popover on click, `container="body"`, above the
footer. It doesn't open on hover: on the way to Install it would cover the table, and a touch screen
or a keyboard has no hover. A click outside or Escape closes it. A long list scrolls inside. It ends
with Not installed yet. The full diff is under Changes. The editor under Management has no such
number, as it saves instead of installing.

The same entries also give the number on the Changes button, the mark on the rows of changed points
and New on a card, so the four always agree. The pane passes the installed file's config and the
entries to the form. A card is New while the installed point doesn't have its kind, also after the
drawer was closed and opened again; with several alarms or events, the one with a type that isn't
installed. The drawer compares its copy, so New shows as soon as a card is switched on. All cards of
a new point are New, but the points of an added device or a new file carry no mark and no New: the
device or the file is the change, and marks on every row would say nothing. A row's mark is an
orange edge and tint with words for a screen reader, Not installed yet; a card that is New has the
tag and an orange frame. Under Management, there are no marks.

The grid's own color for the row clicked last would cover the mark, so it is off. On a screen
narrower than 360 pixels, the number on the Changes button gives way, as the view's buttons would
push the pane's menu off the screen; the button beside Install is pinned and shows it there.

### History

History shows what a version changed before its text, as a user looking for a version knows the
change and not the date. `versionChanges` in `file-changes.ts` compares the picked snapshot with the
one before it, in the words of the list of changes, and says when they are the same or can't be
compared. Only these two are read: each is a download. The oldest one says "Oldest version kept" and
not "First version", as Cumulocity deletes old events by its retention rules. The list asks for one
snapshot more than the 50 it shows, so that the last one shown has one to be compared with.

The button says Open in editor and not Load, which said neither where to nor that nothing happens on
the gateway. Changes without a change says Nothing to install and leads to History, where a user
who looks for the last install finds it.

### Values of a former choice

When the user tried the build, the selection in the points table went over to the next file. A check
of all values the plugin keeps then found 18 that outlived their file, device, gateway or target.
Four rules cover them:

- **Another file starts over.** The points table and the device list are rendered anew for another
  file (`@for` over the file's name), so a filter added later starts over too. Show passwords is a
  `linkedSignal` on the file.
- **A place in a list ends with the list.** See "Points table" for the selection.
- **A pick that shows no more is none.** `stillListed` drops a pick its list no longer has. Before,
  a search could hide the picked gateway while Send stayed on and went to it. Showing the pick
  above the list would also have worked, but two places for one choice are harder to read in a small
  dialog. Replace with repository entry does show its pick, with the changes it makes, and keeps it.
- **A late answer never replaces a later choice.** `Latest` numbers the choices, as the scan
  dialog's search did, and an answer that isn't the latest choice's is ignored.

The group dialog checks a group before it sends. The group is fixed with its check and named in the
next step, and a group picked during the check ends it.

`@c8y/client` throws an object with the response and its data, which the plugin showed as
"[object Object]". `errorText` takes the server's message, or the HTTP status, for every error the
plugin shows.

### Values read from the file, not from its text

The protocol of a file decides its icon, its checks and what Add device asks for. A search for
`protocol = ` also found a comment or a device's key, so `connectorProtocol` reads
`[connector].protocol` from the parsed file. A file that doesn't parse keeps its icon: there, the
line inside its `[connector]` table counts, and nothing outside it. Whether an uploaded file is a
library or a connector file is decided in the same way.

Scan times come with and without milliseconds or a time zone offset, which sort wrong as text. The
newest scan is found by the parsed time (`timeOf`), with a missing or unreadable time last.

### Confirmations stay modals

Delete device, Delete of points, the protocol switch, rewriting a file and dropping changes ask
with `ModalService.confirm`, as today. A confirmation opens over the drawer, and the drawer leaves
Escape to it, as `BottomDrawerComponent` does for a modal on top. This reading of the review
feedback is the plugin's choice, and the user can overturn it.

### The tab's dialogs stay

The dialogs the OT connectors tab got in thin-edge/tedge-dot#184 (Add file, Replace with
repository entry, the install confirmation and the others) stay modals. This is also a reading of
the review feedback that the user can overturn, in this change or a later one.

Two labels of Add file changed after the review of thin-edge/tedge-dot#185. *On the gateway* became
*File already on the gateway*, as it was read as "put it on the gateway". It says below *Declares
the file. Its content stays as it is.* The first version of that line was "Nothing is created or
sent", as in the dialog before the tab's revamp, but declaring sends the gateway its list of files.
For a file that is Not on gateway, Start from… became *Create file*, the pane's main button, as
Install stays disabled until the file has content.

Three short explanations the dialogs had before the tab's revamp come back, the user's decision on
15 December 2026. The example of a name in Add file fits the kind and the start: a file that is
already on the gateway has a name somebody else gave it, such as `modbus`, a new connector file is
named after a line or machine, and a point library after a device type. The confirmation of a
declaration names the file it changes, `tedge-configuration-plugin.toml`, as the block alone doesn't
say where it goes. And Not on gateway says what it means, *Declared, but no file at this path*. What
declaring is for stays in the docs.

### An install the gateway takes later

An install waits 5 minutes for each operation, then shows the step as pending. That was the last the
pane said about it: when the gateway connected and took the file, the list said Written and the pane
still Install pending. `followPending` in `install-flow.ts` now takes the state of a pending step
from the operations the tab loads and follows anyway, so nothing new is requested. While the gateway
is offline the steps say that they wait for it to connect, as a turning spinner alone looked stuck.

A gateway that just went offline is another case: Cumulocity reports it as unavailable only after
its response interval, 60 minutes by default. Until then the pane can't name the gateway as offline,
but after 15 seconds without an answer it says that it waits for the gateway. The time a user takes
to answer Install's question doesn't count.

### Why Install is disabled

Two reasons stood below the file's content: a service name another file uses, and the problems of
the file. With some points in the table they are out of sight, and the pane shows a disabled Install
without a reason. The service name's notice, with the button that fixes it, moved to the pane's
other notices above the content. The problems stay where they are, in the form and in the TOML view,
and the footer names their number beside Install and leads to them.

### Settings choices

The protocol switch in Connector settings asks for confirmation and uses `switchProtocol`, as today.
Sign-in and transport are choices whose fields replace each other. On Apply, the keys of the choices
not taken are removed: Anonymous removes `user`, `password`, `password_file`, `user_certificate` and
`user_private_key`; a Modbus transport removes the other transport's keys. Device settings show the
password as a password field; the secret mask of the TOML view stays.

In a file without a protocol, the list showed Modbus, its first option, and choosing Modbus changed
nothing. Now it shows Choose a protocol, which can't be chosen itself, and says Required. The
protocol chosen is written without a question and changes nothing else: the file's addresses are
those of the protocol it lacks, and replacing them by a template would lose them. Whether the file
has a protocol is asked of the file the drawer opened with, so another choice before Apply replaces
nothing either. Library settings do the same, for a saved library as well: its protocol is fixed, so
when its file has none, the list offers the one its type names and no other. A protocol the form
doesn't know stands in both lists by its own name, and choosing another one switches as usual. After
Cancel in the question, the list kept the refused choice; now it shows the file's protocol again.

The security is one field for two keys, so it shows the errors of both, the policy's first
(`pairError`). A deprecated pair also needs `allow_deprecated_security`. Device settings have that
switch in Advanced, which opens for it. Connector settings and Add device had none, so the error
named a key the user couldn't set there; they show the switch below the choice.

The switch counts for every device, so one turned on for a default that was only tried must not stay
in the file unseen. `switchDefaultPair` takes it out with the pair and puts it back with another
deprecated one. What the file had before stays, since a device may rely on it. Device settings
always show the switch, so there it stays as the user set it.

The fields of a protocol's table come from its shape (`shapeFields`). It knew only text, numbers,
choices and switches, so a list or a table got a text field, and every entry broke the file. Lists
are now fields with commas, and a table gives its own fields, such as Auth method. A list that the
protocol also takes as one text, as SNMP's `trap`, is written as text with one entry. A table whose
keys the shape doesn't say, Modbus' `serial`, has no field and is listed under Also set.
`field-types.spec.ts` compares every field of the drawers and of the protocols with the schema.

### Many devices

The list from six devices on shows each device's name, its address in short and its state. The
filter matches the name and the address. The state comes from the child device's managed object,
which the last values read anyway: a warning with the time when `c8y_Availability.status` is
`UNAVAILABLE`, else the newest of `c8y_Availability.lastMessage` and the latest measurements, else
No device yet when the external ID is unknown. Without a gateway, the list shows no state.

### Last values

`last-values.ts` reads the gateway's `c8y_Serial` once (`/identity/globalIds/<id>/externalIds`),
then each device's child by its external ID, cached while the editor is open. A 404 is No device
yet. It isn't kept: the gateway registers a new device only some seconds after it took the file, so
the editor asks again when the device is shown, and six times within a minute after an install that
adds one. For the shown devices, it reads the child's managed object with `withLatestValues=true`,
which carries `c8y_Availability`, the latest measurements and the parameter fragments; where the
tenant doesn't provide latest values, one measurement query for the last 10 minutes, newest first.
For the selected device it also reads active alarms, the newest 50 events and the newest 20
`c8y_CallMethod` operations. That is five requests for a device, then realtime subscriptions
(measurements, alarms, events, operations and the managed object of the child) while it is shown,
dropped when the user leaves it or the editor closes. Nothing else polls. The device list's states
read at most six devices at a time.

A point's measurement is matched by the fragment and series in force; when the gateway renames
measurements in single output, the match falls back to a series named as the point's id in any
fragment, then shows nothing. Alarms and events match by type in force, parameters by set and key in
force, and methods by `c8y_CallMethod.point`. The service notes which of the requests were answered
for a device. Only then does the table say No alarm, No event, Not set, Not called or No current
value; it said so before while the values were loading, for a device Cumulocity doesn't know and
after a failed request. No request is added for this. The point's drawer shows the same values below
the cards, also where the table is too narrow for Last value.

### Add device

A device goes into the open file, with that file's protocol. The first builds asked for the protocol
and the file, so that a device could also go to another file of the gateway or to a new one. That
made the protocol look like a setting of the device. It is set once per file, though, in
`[connector]`, and picking another one sent the device to another file without saying so. Since 16
December 2026, by the user's decision, both fields are gone: another protocol or a new file starts
with Add file. The protocol stands as text at the Connection heading, since it decides the fields.

A file without a protocol was taken for OPC UA. Now Connect shows No protocol there, as the form of
a point library does, and for a protocol the form doesn't know its name as the file has it. In place
of the fields, Connect and Device settings send the user to Connector settings for the protocol. For
one the form doesn't know, both name the TOML view instead. Next stays disabled in both, as the form
can't write an address. A protocol the form doesn't know is valid in a file, so it isn't an error; a
missing one is, and the file's problems name it.

The drawer holds Cumulocity's stepper (`C8yStepper`) with the steps Connect, Points and Review, with
Back, Next and Add in its footer. Its draft lives in the drawer until Add. Connect reuses the fields
of Device settings' Connection section. Review names the file once more.

Points are optional. The first build needed at least one, so a device of AVEVA PI, which has no
packaged library, no list and no server to browse, could not be added at all; the same holds for a
CAN bus, CANopen or PROFIBUS device of a type without a library. Since 15 December 2026, by the
user's decision, this holds for every source, not only where there is nothing to choose: a library
that isn't picked, an empty list or a tree without a tick doesn't stop Next. Only what would give a
wrong file does: an id used twice, a list without a readable row, a library name that can't be used.
Where a source has nothing to offer, the step says how to go on, and Review repeats it next to None
yet. A gateway takes a device without points, connects to it and can scan its server, as a run on a
test gateway with tedge-dot-c 0.1.0 showed on the same day. The namespace table of a namespace file
goes into the device only with points from it: a user can look at another server's file and go on
without a tick. A choice the drawer shows as made is written also when nobody touched it: Modbus
needs its `transport`, which was shown as TCP and left out of the file.

Points come from one source per device, and the choice of the source shows only when there are two:

-  **Browse server** opens the newest namespace file whose `server.endpoint` matches the device's
   endpoint, in the namespace picker's tree, and lets the user pick another namespace file, such as
   one scanned from a device of the same model. Without a matching file, the step says so and names
   the way on: go on without points, install, scan the server from the tab, and add the points with
   Add points, Browse server. A scan needs a device the gateway's files define.
-  **Library** adds a `points_from` entry, as Device settings do.
-  **Paste a list** parses with `point-list.ts` and shows a checked preview, for the protocols a
   list has an address for: Modbus, OPC UA and SNMP.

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

### Add points

The points table's menu offers Add point and the sources of Add device under the same names, by the
user's decision on 15 December 2026. *From namespace* became *Browse server*, and Library and Paste
a list are new. `pointSources` in `add-device.ts` gives the sources of a protocol to both, so they
can't drift apart, and `NewPointsComponent` and `PointListFieldComponent` show the points and the
list in both.

Library and Paste a list open one drawer, `AddPointsDrawerComponent`, with the source chosen in the
menu; Browse server opens the namespace picker, as before. The drawer returns the library or the
points, and the form writes them as one edit, then shows and focuses the first point that is new in
the table.

An existing device has points, which a new one doesn't, so the ids can clash:

- A pasted row whose id the device has, of its own or from a library, is left out and says so.
  Adding it would give an id twice, or override the library's point without a word.
- A library may hold ids the device has. That is valid in the file, so the drawer adds the library
  and says at each such point what happens: the device's own point goes on top of the library's, and
  the new library's on top of that of a library referenced before (contract §3.4).

A library's form has no Library, as a library can't reference another one.

### Pasted lists

The parser takes tab-separated cells or CSV with `,` or `;`, picked from the header row, with quotes
as RFC 4180 has them. Headers match case-insensitively, also by the names spreadsheets use: Name and
Tag, Register, Node ID and OID, Factor. Of two columns with the same meaning, the one with the
spec's name counts, and the preview names every column it doesn't use: a factor that was dropped
without a word gave values ten times too high. Modbus register numbers of five digits map 0xxxx to
coils, 1xxxx to discrete inputs, 3xxxx to input and 4xxxx to holding registers, each minus 1; six
digits work the same way with the larger range. A table and a 0-based address are taken as they are.
Scale becomes `transform.multiplier`. Export writes the selected points, in the table's order and
not in the order they were selected, in the same columns with a comma. A list is for editing points
in a spreadsheet and for taking them to another device, and not a copy of them: it has no column for
intervals, measurement names or the settings of an alarm or event, and In Cumulocity holds one kind,
the first of measurement, alarm, event and parameter. So a measurement with an alarm comes back as a
measurement only, without a warning, as the row doesn't tell that there was more. A writable
parameter comes back also when measurement stands first, as its access makes it one. A point that
isn't sent has an empty cell, for which the rules suggest a kind again. Download template writes the
header row and one example row for the protocol.

### Libraries in the editor

A library's form is the points table and the point's drawer without devices, the device line or
last values, with Library settings (protocol, device type, version, description, namespaces) in
the header. In a connector file, inherited points are rows marked with their library. Edit opens
them read-only in the drawer, with Override, which adds a point with the same id to the copy and
makes the fields editable: what the user then sets is the device's own, the rest stays the
library's. The read-only table "From point libraries" goes.

### Keyboard and screen text

The rows stay one tab stop: the Codex data grid makes no row focusable, and with a checkbox, Edit
and Delete in each row, 24 points are 72 more stops. The stop moves from the element around the grid
to the grid's `table`: the header with the search is inside that element, and would come after the
points in the Tab order. Without a panel to move, up and down move a current row instead, and Enter
opens its point. The mark of the current row shows only while the rows have the focus, so a mouse
user sees no second kind of selection. A polite live region beside the grid reads the current row's
id and place.

An open drawer is a modal dialog to a screen reader, which then doesn't read the live region behind
it, so the point's drawer has its own, for Previous point and Next point. These have no keys of
their own: up and down belong to the fields, where they change a number or a choice. At the first
and last point, the button is `aria-disabled` and not disabled, as a disabled button loses the
focus. The bottom drawer neither takes the focus nor gives it back, so `EditorDrawer` does both. It
remembers the control that opened it; the point's drawer can end on another point than it began
with, so the form says where the focus goes: the rows, or Edit in the row of the point shown last.

The selection's bar covers the header only to the eye: the search below it would still take the
focus, unseen. It is `inert` while points are selected. Cancel and Delete remove the bar with the
button that has the focus, so the table puts the focus on the points then.

The grid names every row's checkbox "Selected" and its buttons "Edit" and "Delete", so the table
names each after its point once the rows render. Its search has only the placeholder Search…, which
can't be changed, and gets its name the same way. The live region beside the grid also reads the
number of points after a search or another filter. Codex's warning and success colors are 2.4:1 and
3.1:1 as text on white; text uses their dark variants.

An alarm's severity on a tag is Cumulocity's own icon, from `AlarmSeverityToIconPipe` with the
classes of the alarm list, in place of a word beside a colored dot. It stays when the alarm's type
is cut off, and the word is in the tooltip and in the text for a screen reader. The icon is a
graphic, so it needs 3:1 (WCAG 1.4.11). On the tag's background, critical has 4.4:1 and warning
4.3:1 in the light theme, 3.7:1 and 4.0:1 in the dark one. Minor and major pass with their outlines,
9.1:1 in the light theme; major's fill alone has 2.0:1, so the table sets its outline to the
palette's darkest orange. Labels stay a few words: Points, In Cumulocity, Data reporting, Read by,
Transmit, Advanced, Apply, Add device, Browse server, Library, Paste a list, Save as library,
Export, Download template, Previous point, Next point, Back, Use node, Comments or layout, No device
yet, Not sent, All points, Measurement points, Alarm points, Event points, Parameter points, Method
points, Points not sent. Hints name a source or a value (From the device, Default: 2 s).
Explanations of the flows, the resolution rules and the list format go into
`doc/c8y-connector-files.md`. Times use Cumulocity's date pipe in the user's locale.

### What goes away

The stacked sections of `connector-form.component.ts` (connector, reporting, measurement names,
grouping, MQTT, connection, device fieldsets, Device settings collapse, From point libraries) and
the Add device button below the last device. Their fields move into the drawers.
`library-form.component.ts` keeps its `[library]` fields in Library settings and loses its list of
point expanders.

Of the first build of this change, these go: the panel beside the table (`point-panel.component.ts`,
whose sections move into the point's drawer), `PanelPlacement`, which put it in the table's place
under 600 pixels and moved the focus, the table's narrow form beside the panel, the toolbar's search
and Export, the styles that hide the grid's own title, search and empty header,
`BrowseDrawerComponent` as a drawer, and `line-diff.ts`.

### Order with the open changes

`editor-protocol-address` is done but not archived; its "Form view" text is the base this change's
MODIFIED "Form view" replaces, so it is archived first. `opcua-namespace-browser` stays open, by the
user's decision on 14 December 2026, as four of its tasks (bench tests and checks) are still open.
This change modifies none of its requirements, and none of its requirement names collide with this
change's; its picker is what Browse server in Add points opens, still titled Create from namespace.
What this change adds to the picker and the scan dialog are two requirements of its own. The keys
the cards and Transmit write (`meta.measurement.type` and `.fragment`, `output = "group"`,
`grouping`) came with `measurement-type-fragment`, merged in thin-edge/tedge-dot#129 but not
archived; this change touches none of its specs.

## Risks

- **Measurement names in single output.** The gateway's `ot-measurement` settings can rename
  measurements, which the editor cannot see; placeholders and last-value matches may then differ
  from Cumulocity. The hint says so, and the match falls back to the point's id.
- **Latest values are a feature preview.** Without them, one measurement query per device takes the
  newest 100 measurements of the last 10 minutes. A point with none among them shows *No current
  value* until it sends, even when Cumulocity holds an older one. That also holds for an OPC UA
  value that is read by subscription and doesn't change, as its measurement carries the time of the
  last change. Fetching the newest value per point was considered and rejected by the user on 15
  December 2026: it takes up to one request per visible point whenever a device opens. The text says
  *current* instead, so that nobody reads it as no data at all.
- **External IDs.** The lookup assumes thin-edge.io's default child ID. A device registered with
  another ID shows No device yet, as a device that never connected does.
- **Availability.** `c8y_Availability` is there only when the child has a required interval; the
  state then falls back to the time of the newest data.
- **No scan before install.** A new OPC UA device whose server no namespace file covers can't be
  browsed in Add device. The user goes on without points, installs, scans and adds the points, which
  takes two installs; or the points come from a library or a list. The later change with the
  gateway's new operations closes this gap.
- **Inline tables.** `meta` is often inline, and alarms and events can be lists of inline tables.
  If toml-patch cannot write a change in place, the editor asks before it rewrites the file, which
  drops comments; the tests cover the shapes in the packaged files and the flows' README.
- **Built-in grid parts.** The row actions, the selection bar and the search come from the SDK's
  grid, whose texts and places the plugin doesn't set. Names for a screen reader are set after
  the rows render, as for the checkboxes today, and a later SDK can change the markup they rely on.
- **One pull request.** The change is large. The modules land with their tests first in the
  branch's history, and the components on top, so the review can go in that order.

## Answers to the rework's questions

The user answered these on 15 December 2026:

1. **Address and Data reporting** are no columns in the first version, also not added ones. The
   address shows below the point's id since a later request of that day.
2. **A narrow table** leaves out only Last value, as a consequence of the first answer.
3. **Inherited points can be selected**, so that Export reaches them; Delete skips them and says so.
   Otherwise a device whose points all come from a library has nothing to export.
4. **The arrows keep changes.** Going to another point writes the changes of the shown one into the
   file, as Apply does.
5. **The number on the Changes button, the mark on changed rows and New on a card** belong to the
   rework.
