## 1. Before starting

- [x] 1.1 Archive `editor-protocol-address`, so that this change's "Form view" delta applies to its text; `opcua-namespace-browser` stays open, by the user's decision, as this change modifies none of its requirements

## 2. Plain modules

- [x] 2.1 `shared/points-model.ts`: a device's rows, own and inherited (`resolveDevice`), with library and override marks, kinds, the address in short, disabled points, filter counts per kind and search by id, name and address; tests
- [x] 2.2 `shared/point-meta.ts`: the Measurement, Alarm, Event, Parameter and Method cards read from and written to `meta` as the flows read it, one alarm or event as a table and several as a list, keeping keys no card covers and removing empty tables; `group` shown as type and fragment; deprecated reporting keys listed; tests
- [x] 2.3 `shared/in-force.ts`: the value in force and its source for the intervals, `report` and `grouping` key by key, measurement names (contract §5.5, `resolveName`), the device type from libraries and OPC UA security; tests against the connectors' resolution examples in the contract
- [x] 2.4 `shared/transmit.ts`: Read by (Subscription, Cyclic read, Received) and Transmit (Every reading, On change, Every interval with aggregates) to and from the point's keys; off values for inherited `report` keys with aggregates and their removal; values a day; tests
- [x] 2.5 Extend `isPushed` in `form-model.ts` to SNMP trap and varbind points and CAN frames; tests
- [x] 2.6 `shared/point-list.ts`: tab-separated and CSV parsing with the header in any order and case, Modbus register numbers of five and six digits, `uint16` for a register row without a type and `bool` for coils and discrete inputs, Scale as `transform.multiplier`, Access defaults, reasons for rows left out, Export and the template per protocol; tests, including an Export pasted back unchanged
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
