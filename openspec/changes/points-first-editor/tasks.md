## 1. Before starting

- [ ] 1.1 Archive `editor-protocol-address` and `opcua-namespace-browser` (or confirm they were), so that this change's "Form view" and `namespace-scan` deltas apply to their text

## 2. Plain modules

- [ ] 2.1 `shared/points-model.ts`: a device's rows, own and inherited (`resolveDevice`), with library and override marks, kinds, the address in short, disabled points, filter counts per kind and search by id, name and address; tests
- [ ] 2.2 `shared/point-meta.ts`: the Measurement, Alarm, Event, Parameter and Method cards read from and written to `meta` as the flows read it, one alarm or event as a table and several as a list, keeping keys no card covers and removing empty tables; `group` shown as type and fragment; deprecated reporting keys listed; tests
- [ ] 2.3 `shared/in-force.ts`: the value in force and its source for the intervals, `report` and `grouping` key by key, measurement names (contract §5.5, `resolveName`), the device type from libraries and OPC UA security; tests against the connectors' resolution examples in the contract
- [ ] 2.4 `shared/transmit.ts`: Read by (Subscription, Cyclic read, Received) and Transmit (Every reading, On change, Every interval with aggregates) to and from the point's keys; off values for inherited `report` keys with aggregates and their removal; values a day; tests
- [ ] 2.5 Extend `isPushed` in `form-model.ts` to SNMP trap and varbind points and CAN frames; tests
- [ ] 2.6 `shared/point-list.ts`: tab-separated and CSV parsing with the header in any order and case, Modbus register numbers of five and six digits, `uint16` for a register row without a type and `bool` for coils and discrete inputs, Scale as `transform.multiplier`, Access defaults, reasons for rows left out, Export and the template per protocol; tests, including an Export pasted back unchanged
- [ ] 2.7 `shared/suggest.ts`: the rules for Method, Parameter without a measurement, Alarm, Measurement and Event from namespace nodes and list rows; tests
- [ ] 2.8 `shared/connection-test.ts`: the `c8y_TestConnection` fragment, and its result as policy and mode pairs and sign-in types, with the pair a file holds kept; tests
- [ ] 2.9 `shared/last-values.ts`: the gateway's `c8y_Serial`, the child's external ID, the five requests, the fallback without latest values, matching to points by names in force with the id fallback, merging realtime updates, the device state from `c8y_Availability` and the newest data; tests with recorded responses
- [ ] 2.10 `shared/add-device.ts`: the device table from the three steps, unique names, targets per host and protocol, the scan source file with only the shared tables and the new device, Save as library; tests

## 3. Form

- [ ] 3.1 Replace the stacked sections of `connector-form.component.ts` with the device tabs (up to five) and the device list (from six, with filter and states), the device line with Edit, and Connector settings in the form's header
- [ ] 3.2 Points table on `c8y-data-grid`: columns, kind filters with counts, search, selection, Delete with confirmation as one edit, Add point, Add points from namespace for OPC UA, Export; inherited rows not selectable
- [ ] 3.3 Point panel: On the device (id, address fields, data type, unit, access; Browse for OPC UA, in a drawer, with the node's data type), the In Cumulocity cards, Data reporting (none for methods) and Advanced with Also set; read-only with Override for inherited points; the table narrows while it is open; up and down, Enter and Escape
- [ ] 3.4 Placeholders and source hints from `in-force.ts`; Advanced folds open when a value inside is set or has a problem, and stay open until the panel or drawer closes
- [ ] 3.5 Errors at their field, marked at the point's row, the device's tab or list entry and the button that opens the drawer
- [ ] 3.6 `FileEditorComponent` takes the gateway when the host knows it; the pane passes it, the editor page doesn't; Last value, states, Test and Scan show only with a gateway

## 4. Drawers

- [ ] 4.1 A drawer frame on `BottomDrawerService.openDrawer`, with the Codex markup (`card-header` with the title as `id="drawerTitle"`, `inner-scroll` body, centered `card-footer`), the section list on the left, the working copy in `initialState`, live checks, Apply as one edit through the returned promise, Cancel, Escape that asks when changes are not applied (`closeOnEscape: false`), and no close on a click outside (`disableClickOutside: true`)
- [ ] 4.2 Connector settings: Service (protocol with confirmation, service name with From the file name, log level), Data reporting defaults, the protocol's `[connection]` settings with the default security choice, Advanced (output, requests in flight, MQTT broker, timeouts, measurement names of grouped output)
- [ ] 4.3 Device settings: Connection (OPC UA endpoint with Test, security pair choice, sign-in choice; Modbus transport with only its fields; other protocols' address), Device (name, type, point libraries in order, measurement names in grouped output), Data reporting, Advanced; Delete device at the end, with confirmation; keys of the choices not taken removed on Apply
- [ ] 4.4 Library settings in a drawer, and the library form as points table and panel without devices or last values

## 5. Add device

- [ ] 5.1 Add device as the last tab or list entry; a three-step bottom drawer on `C8yStepper` (Connect, Points, Review) with Back and Next in its footer, Next disabled until the step is complete
- [ ] 5.2 Connect: protocol tiles with previews under More, unique name, connection fields with Test, target (open file, the gateway's other files of the protocol, new file); under Management the file's protocol and the open file
- [ ] 5.3 Points: Browse server on the newest matching namespace file, Scan with `file` on the tab, Library, Paste a list with the checked preview and Download template; suggestions changeable per point; Save as library
- [ ] 5.4 Review, then Add as one form edit on the target, opening the device; another file of the gateway opens with the device as its draft, a new file through Add file's naming
- [ ] 5.5 The scan's uploaded connector file is deleted when the operation ends if the gateway hasn't

## 6. Last values

- [ ] 6.1 Last value column for measurements, alarms, events, parameters and methods, the newest time on the device line, No device yet
- [ ] 6.2 Realtime subscriptions for the shown device, dropped when it changes or the editor closes; the list's states read at most six devices at a time

## 7. Gateway

- [ ] 7.1 `tedge-dot endpoints --endpoint <url> [--timeout <duration>]` in the C and the Rust build: GetEndpoints over a channel without security, JSON with the application name and URI and each endpoint's URL, policy, mode and sign-in types; the failures of "Test failures"; tests in both builds against the conformance server
- [ ] 7.2 `operations/c8y_TestConnection` and `operations/ot-test-connection`: check the fragment, ignore any credentials or security fields, run the command with a 10 s timeout, put the result into the operation through the Cumulocity proxy, one line as the failure reason; in both packages (`.goreleaser.yaml`, `impl/c/packaging/nfpm.yaml`)
- [ ] 7.3 `ot-scan-address-space` with `file`: download the binary into a private temporary folder, check that it defines the device and is OPC UA, delete the binary, scan with that file, ignore `pause_connector`, remove the folder on exit; the namespace file goes to the gateway when the device isn't registered
- [ ] 7.4 Shell tests in `operations/tests/` for the test script and the scan with `file`, in the style of `test_scan_address_space.sh`

## 8. Docs and release

- [ ] 8.1 Rewrite "Form and TOML" and the editor's parts of "Point libraries" and "Points from a namespace scan" in `doc/c8y-connector-files.md`: devices, the points table, the panel and what each card writes, data reporting, values in force, the drawers, Add device, the list format with an example and the register numbers, last values and what they need
- [ ] 8.2 Document `c8y_TestConnection` in `operations/README.md`, the `file` parameter in `doc/namespace-files.md`, and `tedge-dot endpoints` in `doc/connectors/opcua-connector-spec.md`
- [ ] 8.3 Update the site's guides and overview where they describe the editor, such as `site/src/content/docs/guides/fleet-point-libraries.mdx`; the reference pages sync from `doc/`, and no new `doc/` file needs a place in `site/docs-map.yaml`
- [ ] 8.4 Check that the config builder and the playgrounds need no change: the contract and the checks stay the same, so their verdict on a file doesn't change
- [ ] 8.5 Release highlight `changes/points-first-editor.md`

## 9. Check

- [ ] 9.1 `tsc --noEmit`, `jest` and `ng build` pass in `ui/`; the C and Rust builds and their tests pass
- [ ] 9.2 Open the demo gateway's files in the editor read-only: points table, panel, drawers, last values and realtime updates, the device list with a file of six or more devices in a draft; install nothing on the demo device
- [ ] 9.3 `TESTING.md` lists only what Claude cannot test: installing the plugin build, a test and a scan against a gateway other than the demo device, users without repository rights, and other browsers
