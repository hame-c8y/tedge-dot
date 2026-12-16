## 1. Before starting

- [x] 1.1 Archive `editor-protocol-address`, so that this change's "Form view" delta applies to its text; `opcua-namespace-browser` stays open, by the user's decision, as this change modifies none of its requirements

## 2. Plain modules

- [x] 2.1 `shared/points-model.ts`: a device's rows, own and inherited (`resolveDevice`), with library and override marks, kinds, the address in short, disabled points, filter counts per kind and search by id, name and address; tests
- [x] 2.2 `shared/point-meta.ts`: the Measurement, Alarm, Event, Parameter and Method cards read from and written to `meta` as the flows read it, one alarm or event as a table and several as a list, keeping keys no card covers and removing empty tables; `group` shown as type and fragment; deprecated reporting keys listed; tests
- [x] 2.3 `shared/in-force.ts`: the value in force and its source for the intervals, `report` and `grouping` key by key, measurement names (contract §5.5, `resolveName`), the device type from libraries and OPC UA security; tests against the connectors' resolution examples in the contract
- [x] 2.4 `shared/transmit.ts`: Read by (Subscription, Cyclic read, Received) and Transmit (Every reading, On change, Every interval with aggregates) to and from the point's keys; off values for inherited `report` keys with aggregates and their removal; values a day; tests
- [x] 2.5 Extend `isPushed` in `form-model.ts` to SNMP trap and varbind points and CAN frames; tests
- [x] 2.6 `shared/point-list.ts`: tab-separated and CSV parsing with the header in any order and case, Modbus register numbers of five and six digits, `uint16` for a register row without a type and `bool` for coils and discrete inputs, Scale as `transform.multiplier`, Access defaults, reasons for rows left out, Export and the template per protocol; tests, including an Export pasted back
- [x] 2.7 `shared/suggest.ts`: the rules for Method, Parameter without a measurement, Alarm, Measurement and Event from namespace nodes and list rows; tests
- [x] 2.8 `shared/last-values.ts`: the gateway's `c8y_Serial`, the child's external ID, the five requests, the fallback without latest values, matching to points by names in force with the id fallback, merging realtime updates, the device state from `c8y_Availability` and the newest data; tests with recorded responses
- [x] 2.9 `shared/add-device.ts`: the device table from the three steps, unique names, targets per host and protocol, Save as library; tests

## 3. Form

- [x] 3.1 Replace the stacked sections of `connector-form.component.ts` with the device tabs (up to five) and the device list (from six, with filter and states), the device line with Edit, and Connector settings in the form's header
- [x] 3.2 Points table on `c8y-data-grid`: columns, kind filters with counts, search, selection, Delete with confirmation as one edit, Add point, Add points from namespace for OPC UA, Export; inherited rows not selectable
- [x] 3.3 Point panel: On the device (id, address fields, data type, unit, access; Browse for OPC UA, in a drawer, with the node's data type), the In Cumulocity cards, Data reporting (none for methods) and Advanced with Also set; read-only with Override for inherited points; the table narrows while it is open; up and down, Enter and Escape
- [x] 3.4 Placeholders and source hints from `in-force.ts`; Advanced folds open when a value inside is set or has a problem, and stay open until the panel or drawer closes
- [x] 3.5 Errors at their field, marked at the point's row, the device's tab or list entry and the button that opens the drawer
- [x] 3.6 `FileEditorComponent` takes the gateway when the host knows it; the pane passes it, the editor page doesn't; Last value, device states and scans show only with a gateway

## 4. Drawers

- [x] 4.1 A drawer frame on `BottomDrawerService.openDrawer`, with the Codex markup (`card-header` with the title as `id="drawerTitle"`, `inner-scroll` body, centered `card-footer`), each section's title on the left of its fields, the working copy in `initialState`, live checks, Apply as one edit through the returned promise, Cancel, Escape that asks when changes are not applied (`closeOnEscape: false`), and no close on a click outside (`disableClickOutside: true`)
- [x] 4.2 Connector settings: Service (protocol with confirmation, service name with From the file name, log level), Data reporting defaults, the protocol's `[connection]` settings with the default security choice, Advanced (output, requests in flight, MQTT broker, timeouts, measurement names of grouped output)
- [x] 4.3 Device settings: Connection (OPC UA endpoint, security pair choice, sign-in choice; Modbus transport with only its fields; other protocols' address), Device (name, type, point libraries in order, measurement names in grouped output), Data reporting, Advanced; Delete device at the end, with confirmation; keys of the choices not taken removed on Apply
- [x] 4.4 Library settings in a drawer, and the library form as points table and panel without devices or last values

## 5. Add device

- [x] 5.1 Add device as the last tab or list entry; a three-step bottom drawer on `C8yStepper` (Connect, Points, Review) with Back and Next in its footer, Next disabled until the step is complete
- [x] 5.2 Connect: protocol tiles with previews under More, unique name, connection fields, target (open file, the gateway's other files of the protocol, new file); under Management the file's protocol and the open file
- [x] 5.3 Points: Browse server on the newest matching namespace file or another one, with a note when none matches, Library, Paste a list with the checked preview and Download template; suggestions changeable per point; Save as library
- [x] 5.4 Review, then Add as one form edit on the target, opening the device; another file of the gateway opens with the device as its draft, a new file through Add file's naming

## 6. Last values

- [x] 6.1 Last value column for measurements, alarms, events, parameters and methods, the newest time on the device line, No device yet
- [x] 6.2 Realtime subscriptions for the shown device, dropped when it changes or the editor closes; the list's states read at most six devices at a time

## 7. Docs and release

- [x] 7.1 Rewrite "Form and TOML" and the editor's parts of "Point libraries" and "Points from a namespace scan" in `doc/c8y-connector-files.md`: devices, the points table, the panel and what each card writes, data reporting, values in force, the drawers, Add device, the list format with an example and the register numbers, last values and what they need
- [x] 7.2 Update the site's guides and overview where they describe the editor, such as `site/src/content/docs/guides/fleet-point-libraries.mdx`; the reference pages sync from `doc/`, and no new `doc/` file needs a place in `site/docs-map.yaml`
- [x] 7.3 Check that the config builder and the playgrounds need no change: the contract and the checks stay the same, so their verdict on a file doesn't change
- [x] 7.4 Release highlight `changes/points-first-editor.md`

## 8. Check

- [x] 8.1 `tsc --noEmit`, `jest` and `ng build` pass in `ui/`
- [x] 8.2 Open the demo gateway's files in the editor read-only: points table, panel, drawers, last values and realtime updates, the device list with a file of six or more devices in a draft; install nothing on the demo device
- [x] 8.3 `TESTING.md` lists only what Claude cannot test: installing the plugin build, a gateway other than the demo device, users without repository rights, and other browsers

## 9. Screen sizes

- [x] 9.1 Gateway tab: the file list at most 360 px from 992 px; below, the list above the pane, the page scrolls, Discard and Install pinned to the bottom; status, path and service scroll with the form
- [x] 9.2 Compact form under 600 px: the panel in the table's place, back to the point's row on close; the device list from six on as a select
- [x] 9.3 Points table leaves out Last value, then Data reporting, then Address; the kind filters wrap; `shared/layout.ts` with tests
- [x] 9.4 Check on the dev server at 2560, 1920, 1440, 1280, 1024, 768 and 375 px wide, read-only on the demo gateway

## 10. Keyboard and screen readers

- [x] 10.1 Points as one tab stop: Enter opens the last or first point and goes into an open point's panel; a live region reads the id and place; the open row is current; row checkboxes named after their points
- [x] 10.2 Focus: the panel takes it where it replaces the table and gives it back to the rows on close; drawers take it on their first field and give it back to their opener
- [x] 10.3 The tab's file list and the device tabs by keyboard: files as tab stops with Enter and Space, tabs with arrows, Home, End and a tab panel
- [x] 10.4 Names and contrast: Has problems icons as images, the All filter's name, the panel title as a heading, warning and success text in Codex's dark variants, severity as a mark beside dark text, the device line wraps on a phone
- [x] 10.5 Check on the dev server with the keyboard alone, read-only on the demo gateway, at 1440, 1024 and 320 px

## 11. Rework: the point's drawer

Sections 11 to 14 replace the panel and the table that 3.2, 3.3, 7.1, 9.2, 9.3, 10.1 and 10.2 describe as built.

- [x] 11.1 The design's open questions answered by the user on 15 December 2026: no added columns, selectable inherited points, arrows that keep changes; the number on the Changes button, the mark on changed rows and New on a card belong to the rework
- [x] 11.2 A point's drawer on the settings drawers' frame and working copy, checked as the user types: On the device, Data reporting and Advanced on the left, the In Cumulocity cards and the last value on the right, one column below 992 px; Cancel, and Apply as one edit; the header with id, device and address
- [x] 11.3 Previous and next point in the order the table had on opening, also after a change takes the point out of the filter; changes to the shown point written first as one edit; the drawer stays on the point when the user refuses a rewrite of the file (`FileEditorComponent` says whether an edit went in)
- [x] 11.4 Browse inside the drawer, in place of the sections, with Back and Use node; Escape goes back to the point; Scan and Upload a namespace file as dialogs over it
- [x] 11.5 Add point opens the drawer on a new point in the copy, without arrows; Cancel leaves the file as it was
- [x] 11.6 Inherited points read-only, with Override in the copy; the same drawer for a point library
- [x] 11.7 Remove `point-panel.component.ts`, `PanelPlacement` and `BrowseDrawerComponent` once nothing uses them

## 12. Rework: the points table

- [x] 12.1 Columns Point, In Cumulocity and Last value, the first two under Management
- [x] 12.2 Edit and Delete at the end of a row as the grid's built-in actions, Delete on hover or focus, inherited rows with Edit only; a click on the row opens the point
- [x] 12.3 The grid's selection bar with Export, Delete and Cancel: Export of the selected points in the table's order, hidden when a list can hold none of them; Delete for own points only, hidden without any; Export leaves the toolbar; tests for what each action takes
- [x] 12.4 Delete names the points in its confirmation, and the inherited ones that stay; today it says only how many leave
- [x] 12.5 The selection ends when another device is shown and after every Delete; today points selected in one device stay selected, by position, in the next
- [x] 12.6 `shared/layout.ts` for Last value as the only column to leave out and the width of the row's actions; check that a phone's row and the table beside a 260 px device list at 600 px have room, else raise the width from which the list shows, in the spec too (raised to 640 px); tests
- [x] 12.7 The search in the grid's header in place of the toolbar's: one path with id, name and address; the table keeps the text from `onBeforeSearch` and matches as the grid does, for the title, the current row and the drawer's arrows; tests that both agree
- [x] 12.8 The grid's title from the kind filter, with the number of points and the device or library, and 2 of 24 under a search; `displayOptions.filter` stays off; the styles that hide the grid's title, search and empty header go; the header on a phone

## 13. Rework: changes not installed yet

- [x] 13.1 `shared/file-changes.ts`: the differences between two versions by device and point, in the form's words, their number, renamed devices and points, a device added or removed as one entry, no secret values, a comment-only change and unreadable content as one entry each; tests
- [x] 13.2 The number in the pane and in the tab's list from `file-changes.ts`; remove `line-diff.ts`
- [x] 13.3 The number beside Install as a button with a popover on click, not on hover, that lists the changes and names Changes; closes on Escape and on a click outside; scrolls when long; fits a phone above the pinned footer
- [x] 13.4 From the same entries: the number on the Changes button, the mark on the rows of changed points, and New on a card until its kind is installed, also after the drawer was closed; none under Management; tests

## 14. Rework: keyboard, docs and checks

- [x] 14.1 Points as one tab stop with a current row that the arrow keys move and Enter opens, its id and place read out; checkbox, Edit and Delete named after their point
- [x] 14.2 Tab order kind filters, Add points, search, points, with the stop on the grid's `table`; what the selection's bar covers is `inert`, and the focus goes to the points when the bar goes; the search named Search points, the number of points read out after a search or another filter
- [x] 14.3 In the drawer, Previous point and Next point keep the focus, also at either end, and a live region there reads the new point; closing returns the focus to the rows or the row's Edit, at the point shown last
- [x] 14.4 `doc/c8y-connector-files.md`: the points table with its title and search, the point's drawer in place of the panel, Browse, Export of a selection, the list of changes; the release note `changes/points-first-editor.md`
- [x] 14.5 `TESTING.md` of the next build: VoiceOver or NVDA through the points, the drawer and the list of changes, next to what it lists today
- [x] 14.6 `tsc --noEmit`, `jest` and `ng build` pass in `ui/`; check on the dev server, read-only on the demo gateway, with mouse and keyboard, at 1920, 1440, 1024, 768, 375 and 320 px, with a draft of two devices, a draft with a point library and a library file

## 15. Review of thin-edge/tedge-dot#185

- [x] 15.1 Add device: the protocol in a dropdown with all protocols, the preview ones marked; one list of options for all dropdowns that choose a protocol
- [x] 15.2 File list at most 270 px, with tooltips for names and statuses that are cut off
- [x] 15.3 TOML view, diff and a version's text take the height left in the pane, with a minimum height; at the end of the file the wheel scrolls the pane or page
- [x] 15.4 History: what changed in a version since the one before it, above its text; Open in editor in place of Load; Changes without a change says Nothing to install and leads to History; tests
- [x] 15.5 Measurement and Parameter cards say why they are on while the file has no entry for them; tests
- [x] 15.6 Add file: File already on the gateway, with the line that nothing is created or sent; Create file as the main button of a file that is Not on gateway
- [x] 15.7 Browse: in a library the namespace file of a device on the gateway that uses it; next to the node ID; a click on a folder opens it; uploaded namespace files and those of other gateways in the list; tests
- [x] 15.8 Walk through the tab as a new user, with mouse, wheel and keyboard, at 1440 and 2560 px: a new file, a changed point, a library, a new device per protocol, a file in each state; fix what comes up
- [x] 15.9 From the walk, Add device: every protocol can be added, also without points and with a Modbus `transport`; connection fields at a usable width; Next enabled while typing; Paste a list only where lists work; tests
- [x] 15.10 From the walk, install: a pending step follows its operation, and an offline gateway is named; a declared file's read is followed; tests
- [x] 15.11 From the walk, small screens: opening a file and picking a version bring them into view; Discard and Install stay above the table's header
- [x] 15.12 User doc, release note and `TESTING.md` of the next build; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`

## 16. After the review: explanations, read interval, Add points, severity

- [x] 16.1 Bring three explanations back: an example of a name that fits the kind and the start in Add file, *Added to tedge-configuration-plugin.toml* in the confirmation of a declaration, *Declared, but no file at this path* for Not on gateway
- [x] 16.2 Read interval: *Data reporting defaults* in Connector settings with the line that each point can set its own, and a device's own at the start of Advanced in Device settings, which names its fields while closed
- [x] 16.3 **Add points** above the table with the sources of Add device: Browse server, Library and Paste a list beside Add point; IDs the device has are marked and, in a list, left out; no Library in a library's own form; each is one edit; tests
- [x] 16.4 Add device goes on without points, with the way to scan the server after Install in Review; a gateway accepts a device without points (checked on a real one)
- [x] 16.5 Cumulocity's icon for an alarm's severity in the points table, its word in the tooltip and for screen readers, at least 3:1 in light and dark
- [x] 16.6 Walk the journeys on a real gateway: every start of Add file, changed points, a library used by two devices, a scan of two servers, Modbus and OPC UA devices that connect, every state of a file, a failed install and one while the gateway is offline
- [x] 16.7 From the walk: a device that registers after an install gets its values without a reload; an install the gateway doesn't pick up says so after 15 seconds; why Install is disabled stands in sight; why a node has no point; layout of the facts, the drawers' arrows and the wizard's rows
- [x] 16.8 Spec, design, user doc, release note and `TESTING.md` of the next build; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`

## 17. From the first look at the test build

- [x] 17.1 Device tabs 36 px high, 44 on a phone; Delete shows in every own point's row without hovering
- [x] 17.2 The address below the point's id, before the data type and unit, with the Point column as the widest; tests

## 18. From the second look: what Browse picks, No current value

- [x] 18.1 Browse picks only what fits the point's access in force: methods grayed out with the reason for a point that reads a value, all but methods for a `call_method` point; tests
- [x] 18.2 In Browse, a node that gives several points opens like a folder and lists its fields to pick; the node or field the point has is marked Current; the search finds fields; ticking in Add device and Add points unchanged; tests
- [x] 18.3 No current value in place of No value for a measurement; how last values load stays as it is
- [x] 18.4 Spec, design, user doc and release note
- [x] 18.5 Walk 18.1 and 18.2 in the app with the mouse, and look at the new text at 1440 px with the main menu open and on a phone; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`

## 19. From a test in the role of a first-time user: the pages merged before

- [x] 19.1 Scan dialog: loading while it looks for gateways; "No gateway announces…" only after a finished search without a term, "No gateway found." with one
- [x] 19.2 Create from namespace leads back to where it was opened, with Cancel and the breadcrumb, also after a reload; a link to the Namespaces list when no namespace file is chosen; tests
- [x] 19.3 "No node matches." in Create from namespace
- [x] 19.4 Cancel and Back to the editor ask the drawers' question when ticked nodes or changed points would be lost; tests
- [x] 19.5 Check data opens the measurements of the shown device, looked up on the click; the child devices for a library and an unknown device
- [x] 19.6 `?file=` in the address follows the open file, without entries in the browser's history
- [x] 19.7 A new key goes below its table's last key, above the comments before the next table; set and cleared, it gives the original text; tests
- [x] 19.8 Spec, design, user doc and release note
- [x] 19.9 Walk 19.1 to 19.7 in the app with mouse and wheel, at 1440 x 900 and 390 px; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`

## 20. From a test in the role of a first-time user: this change's own parts

- [x] 20.1 Alarms and events offer the conditions the value can meet and start without a limit; a missing limit or value is a problem, a condition that never or always holds a warning; the model's problem texts at their card; the same start in Add device and pasted lists, with the number of alarms that need a value in Review; tests
- [x] 20.2 Point lists: Name, Tag, Register, Node ID, OID and Factor as column names, the columns not used, the columns the field takes, and type, unit and scale in each row; tests
- [x] 20.3 A scan from Browse starts with the point's device, or with none when the gateway doesn't have it or several devices use the library; tests
- [x] 20.4 No current value, No alarm, No event, Not set and Not called only once that kind was read, with no added request
- [x] 20.5 Add file: "Declares the file. Its content stays as it is." for a file already on the gateway
- [x] 20.6 Every shows the interval of the older key `batch`; tests
- [x] 20.7 Duration fields drop spaces and say what fits; the contract's schema stays; tests
- [x] 20.8 No empty room below the TOML view's last line after a change of size
- [x] 20.9 The node list reaches down to the footer in Browse and Add device
- [x] 20.10 The selection ends with the file, for connector files and point libraries; another file opens on its first device; the device Add device put in another file opens once and not after every edit
- [x] 20.11 Spec, design, user doc and release note
- [x] 20.12 Walk 20.1 to 20.10 in the app with mouse and wheel, at 1440 x 900 and 390 px; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`

## 21. Values that outlive their file, device, gateway or target: can do harm

- [x] 21.1 Send to a gateway, Send to a group, the scan dialog and Add file's repository entry: a pick the search takes out of the list is dropped and the button is disabled; a failed search empties the list and says why; the group dialog names the group it checked and sends to that one; tests
- [x] 21.2 The selection ends when the file's text is replaced from outside the form: Discard, Sync from gateway, Open in editor, Replace content, points from a namespace, a newer file from the gateway
- [x] 21.3 Show passwords is off for another file or entry, on the tab and under Management
- [x] 21.4 Create from namespace: what the page ticked for a target goes with it, with its marks, and the new target's points are ticked; the user's ticks and edits stay; tests
- [x] 21.5 Create from namespace: the browser's Back hands the editor its text under Management; leaving the page ends its context, so that it never writes an older text; tests
- [x] 21.6 Browse: a unit equal to the former node's goes with that node; tests
- [x] 21.7 Add device: the namespace table only with points from that namespace file
- [x] 21.8 Read by takes out the other choice's interval, and a subscription shows the point's own poll interval as the one in force; tests
- [x] 21.9 A late answer never replaces a later choice: Add device, Browse, both send dialogs and the group's check, the scan dialog, Create from namespace, Add file, the editor under Management; tests
- [x] 21.10 Add file: the next upload replaces the name an upload set; another start or an emptied field clears the upload; tests
- [x] 21.11 Spec, design, user doc and release note
- [x] 21.12 Walk 21.1 to 21.10 in the app, from A to B and back to A, also with slow and failed answers; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`

## 22. Values that outlive their file, device, gateway or target: confusing only, and small bugs

- [x] 22.1 Another file starts without search, kind filter and device filter, on the first page, with nothing announced; another device keeps search and kind filter and starts on the first page
- [x] 22.2 Discard closes the steps of an install that has ended; the server's data type belongs to the node and not to the row; tests
- [x] 22.3 Access between value and method takes out what the other kind can't have, and brings it back until Apply; an access that the connectors refuse, as the library's settings stay, is a problem (23.1); tests
- [x] 22.4 Scan dialog: another gateway empties the list of devices and shows that it is loading; a failed request says why
- [x] 22.5 The error of a namespace file goes with that file, and Browse still offers the others
- [x] 22.6 Create from namespace: a point unticked in the tree loses its mark
- [x] 22.7 Add file: the files to copy and the choice are cleared at once for another gateway, none, or another kind of file
- [x] 22.8 The tab follows `?file=` when the address changes, and closes an open drawer
- [x] 22.9 Errors show the server's message or the HTTP status in place of "[object Object]"; tests
- [x] 22.10 The browser's Back leaves Create from namespace also after the page opened a fitting namespace file by itself
- [x] 22.11 The type hint of a structure's field shows the field's type; the open namespace file is in its list; tests
- [x] 22.12 A handed file is only for its gateway; an entry's text only for the entry that is open; a new scan starts with its own status, and a scope problem goes when the scope changes; tests
- [x] 22.13 Spec, design, user doc and release note
- [x] 22.14 Walk 22.1 to 22.11 in the app as in 21.12, except the steps of an install, which need one; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`
- [x] 22.15 Spec, design, user doc and release note say what an exported list holds and what it leaves out; the export itself stays as it is

## 23. Found when the fixes were tried in the app

- [x] 23.1 The access of a point that patches a library's point is checked against the address the point has in the end; a method read without an address of its own says that it needs a node ID; the contract's refusal of `meta.parameter` counts, too; tests
- [x] 23.2 Unsaved edits handed back to an entry that can't be read wait for its next opening; an editor for another file still ends them; tests
- [x] 23.3 From Create from namespace, the file opens on the device the points went to, else on the one the page was opened from, on the tab and under Management; tests
- [x] 23.4 Spec, design, user doc and release note
- [x] 23.5 Walk 23.1 to 23.3 in the app, with every way back; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`

## 24. Review comments of PR 185, and the same mistakes elsewhere
- [x] 24.1 Every interval follows `by` in force, starts with 1m when no level sets a duration, and stays in the list once left; clearing goes back to an inherited duration; tests
- [x] 24.2 Check of the grouping in force: `every` for sample, `window` for frame, once at the level that chose the policy; keys another policy has, and durations out of range; a warning in a library; tests with the cases of twelve files that tedge-dot 0.1.0 was run with
- [x] 24.3 Group by in Connector settings: Window and Every with their errors, the former policy's keys go, a policy taken back comes back; tests
- [x] 24.4 Security shows the errors of policy and mode; the switch for deprecated security is in reach in Device settings, Connector settings and Add device; tests
- [x] 24.5 Deadband takes a number or a percentage; At most every and Heartbeat also for Every reading; tests
- [x] 24.6 Node checkboxes, the filters of Create from namespace and the upload in Add file have names; a test reads the templates for fields without one
- [x] 24.7 The protocol of a connector file and the kind of an uploaded file come from the parsed file; tests
- [x] 24.8 Scans are sorted by parsed time, without a time last; tests
- [x] 24.9 An error of a key without a field shows at Transmit or Read by; tests
- [x] 24.10 Spec, design, user doc and release note
- [x] 24.11 Walk 24.1 to 24.6 and 24.9 in the app: first choice, there and back, cleared, applied and reopened, at connector, device, point and library; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`

## 25. Rules that only the levels together decide, and field types
- [x] 25.1 Check of the report policy in force: aggregates with a report policy once at the level of the later value, Heartbeat against At most every as an error in one table and a warning between levels; tests, and the answers of tedge-dot 0.1.0 for 900 generated files
- [x] 25.2 The drawer names the report settings that are still on under aggregates, with Switch off; Heartbeat says the value used when it is raised
- [x] 25.3 At most every shows under Every interval while it is set or in force; it and Heartbeat keep their last edit over other choices and aggregates; tests
- [x] 25.4 Fields for lists and for tables in a protocol's table; the point library path is a list; a test compares every field with the schema's type
- [x] 25.5 Allow deprecated security goes and comes back with the default pair in Connector settings; tests
- [x] 25.6 Spec, design, user doc and release note
- [x] 25.7 Walk 25.1 to 25.5 in the app at connector, device, point and a library's point; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`

## 26. Second review of PR 185, and an alarm on the connection
- [x] 26.1 The cards write against the library's point: `false` for off, `true` or the table for on, a table with the differences or a list, nothing where the library gives the same; switching back gives the first text; tests with the library's and the own value at none, on and off for every card, Enabled and Publish samples
- [x] 26.2 The rest of a condition stays, a second limit shows, and another comparison takes its value; Set and Group take several names; tests
- [x] 26.3 Enabled, Publish samples and the other fields of an override show the library's value; Publish samples names what needs it
- [x] 26.4 Measurement series in place of Point separator in Device settings; a check for points with the same series; a test that every field's path is a key of the schema; tests, and the answers of tedge-dot 0.1.0 for 500 generated files
- [x] 26.5 A problem wins over a warning at the same place, in either order of the devices; tests
- [x] 26.6 Aggregates' endings only with `by = "sample"` in force and without `every = true`; uploads to the repository are checked as the editor checks a file; last values of a former device never arrive, also after no device; tests
- [x] 26.7 Alarm on the connection in Device settings with the fields of the Alarm card, its warnings and its line in the list of changes; a warning for tedge-dot 0.1.0 and older; tests that run the flow itself
- [x] 26.8 Spec, design, user doc and release note
- [x] 26.9 Walk 26.1 to 26.4 and 26.7 in the app; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`
- [x] 26.10 When goes there and back without losing the condition, for alarms, events and the connection alarm; after an edit the typed value goes along; tests
- [x] 26.11 The address of an override starts from the library's, in the numbering of the device's namespaces, and goes when it says nothing new; tests
- [x] 26.12 Incomplete addresses are problems at their fields for all seven protocols, in connector files and libraries; tests, and the answers of tedge-dot 0.1.0 for 3,080 generated files
- [x] 26.13 A library's set name comes along only when it was in force; the list of changes knows an override with an address of its own; an event whose condition always holds says Never raised; the placeholder of an event's text; tests
- [x] 26.14 Spec, design, user doc and release note
- [x] 26.15 Walk 26.10 to 26.13 in the app; `tsc --noEmit`, `jest` and `ng build` pass in `ui/`
- [x] 26.16 Add device has no Protocol and no File field: the device goes into the open file with its protocol, which stands at the Connection heading; a file without a protocol or with an unknown one can't take a device there; the code for other targets goes; tests, spec, design and user doc
- [x] 26.17 An emptied field of an override's address gets the library's value again; a missing address is Required at the fields it needs, and a group's error always has a name; Add device says where a file without a protocol gets one; tests, spec, design and user doc; walked in the app
- [x] 26.18 Protocol in Connector and Library settings shows when a file has none, and the one chosen is written without touching addresses; Device settings say where to choose it, as Add device does; tests, spec, design and user doc; walked in the app
