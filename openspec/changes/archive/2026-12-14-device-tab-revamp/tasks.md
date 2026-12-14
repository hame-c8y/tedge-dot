## 1. Plain modules

- [x] 1.1 `shared/drafts.ts`: unsent changes in `localStorage`, keyed by tenant, user, gateway and type, with the content each started from; save, read, drop, and whether the gateway's content moved on; tests
- [x] 1.2 `shared/gateway-files.ts`: the gateway's managed files from `c8y_SupportedConfigurations`, each with its status (Written, Read, Reading, Installing, Install failed, changes, Not on gateway) from `c8y_Configuration_<type>`, the newest snapshot, the newest operations and the drafts; which content the pane shows; tests
- [x] 1.3 `shared/uploads.ts`: the `tedge-dot-install` binaries to delete after a send of a type finishes, keeping the last successful send's and a failed one after it; tests
- [x] 1.4 `shared/measurement-changes.ts`: renamed and removed measurements between two versions of a connector file; tests
- [x] 1.5 `shared/gateway-checks.ts`: service names and device names another connector file of the gateway uses, the tedge-dot and thin-edge.io version warnings, the gateway's availability; tests
- [x] 1.6 `shared/install-flow.ts`: check, declare with libraries, confirm measurement changes, send (an unchanged entry's binary or an upload), read back; step states and operation ids reported as they change; a pending send is never a failure; tests
- [x] 1.7 `ConnectorOperationsService`: delete the registration list's upload only when its send succeeded or failed; test

## 2. Shared editor

- [x] 2.1 Move the form and TOML views, the checks and markers, the secret mask and the service-name warning from `ConnectorEditorComponent` into `FileEditorComponent` (`tdot-file-editor`), with inputs for the kind, the text, the catalog, a fixed protocol and unknown libraries as warnings
- [x] 2.2 The editor page uses it and behaves as before; its tests pass unchanged
- [x] 2.3 The library catalog can add a gateway's managed libraries with the points of their newest content

## 3. Device tab

- [x] 3.1 Replace the tab's split with the file list (Connector files, Point libraries, Add file, Reload) and the pane, keeping the namespaces card below
- [x] 3.2 Pane header (file name, type, Form, TOML, Changes, History), facts (status with Sync from gateway, path, service, source, availability and version warnings) and footer (change count, Discard, Install)
- [x] 3.3 Load the newest content per file; request a snapshot only for a selected file without content, after an install and on Sync from gateway; update statuses from realtime operations
- [x] 3.4 Drafts: keep changes over reloads, mark them in the list, say when the gateway's content moved on, Discard
- [x] 3.5 Changes view with Monaco's diff editor; History view of the file's snapshots, each loadable as a change
- [x] 3.6 Pane menu: Replace with repository entry, Replace with uploaded file, Save to repository, Download; the entry dialog searches by name, lists the newest first with paging from the server, and shows the diff before Replace; Add file's *Repository entry* uses the same list
- [x] 3.7 Install steps in the pane with each operation's state and link, the confirmation of measurement changes, Retry and Edit after a failure, one install per file, a running install shown again after a reload
- [x] 3.8 After each send, delete the uploads `uploads.ts` picks; also for finished sends the tab finds later
- [x] 3.9 Not on gateway: the pane shows the path and the starts of Add file

## 4. Add file

- [x] 4.1 `AddFileComponent` dialog: kind, name with path and type, protocol, start (example, repository entry, upload, copy from another gateway, on the gateway); refuse a name that is not valid or already managed
- [x] 4.2 Create adds the file to the list as a draft; *On the gateway* declares the file and requests a snapshot
- [x] 4.3 *Copy from another gateway*: find a thin-edge.io gateway by name, offer its files of the kind that have a snapshot, request nothing from it
- [x] 4.4 A new connector file's service name follows its name, also from a copied file's `tedge-dot-<file name>`

## 5. Namespace scans and old paths

- [x] 5.1 Adding points from a namespace scan in the pane returns to the tab with the change as a draft
- [x] 5.2 Remove the device-tab choices from `SendToGatewayComponent` and the tab's routes to the editor; keep the editor's gateway context for namespace scans

## 6. Docs and release

- [x] 6.1 Rewrite "The OT connectors tab" and "Adding a file to a gateway" in `doc/c8y-connector-files.md`, adjust "Moving from a file registered by hand", and list the roles each tab action needs
- [x] 6.2 Update the site's guides and overview where they describe the tab (the reference page syncs from `doc/`)
- [x] 6.3 Release highlight `changes/device-tab-revamp.md`

## 7. Check

- [x] 7.1 `tsc --noEmit`, `jest` and `ng build` pass
- [x] 7.2 Try the tab on the demo gateway: edit and install a change, add a file, History, Changes, Sync from gateway (a failed install needs a change on the gateway, so it is in `TESTING.md`)
- [x] 7.3 `TESTING.md` lists what only a person can test

## 8. Review fixes

- [x] 8.1 Install waits for the other connector files' content before the service-name and device-name checks; a file it can't read is a warning, and files Not on gateway are left out
- [x] 8.2 An edit made while an install runs stays, as a change to the installed content
- [x] 8.3 A declared library that no send or snapshot shows on the gateway, or that is Not on gateway, is sent again before the connector file, and a running send of it is followed (`libraryNeed`); tests
- [x] 8.4 Reading ends with the snapshot request; a read that fails for another reason than a missing file shows the gateway's reason (`readFailure`); Sync from gateway polls its operation; tests
- [x] 8.5 The editor follows a draft changed outside it, such as points handed back from a namespace scan
- [x] 8.6 Measurement changes compare the edit with the gateway's current content, as the Changes view does
- [x] 8.7 Install steps, result and confirmation stay with their file (`GatewayFilesService.installs`); the tab runs one install at a time
- [x] 8.8 An operation that ended, polled or from realtime, updates the gateway, snapshots and texts once
- [x] 8.9 Times compared as times (`isAfter`), also in History's order; tests
- [x] 8.10 A newer snapshot replaces a sent file that can't be read; the pane says Not read instead of Loading
- [x] 8.11 A pending library send says to install again once the gateway has the library, as the file isn't sent yet
