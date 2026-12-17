## 1. Flow

- [x] 1.1 `durationOf` in `flows/ot-alarm/main.js`: a number without a unit is seconds, spaces are allowed, `ms` takes whole numbers; describe it in the header
- [x] 1.2 Tests in `flows/test-alarm-timing.mjs` and `flows/test-flows.sh`
- [x] 1.3 `flows/README.md`, which is also a page of the docs site

## 2. Editor

- [x] 2.1 `isAlarmDuration` uses `parseDuration`; an alarm says which of its durations aren't valid
- [x] 2.2 A delay that isn't valid is a problem at its path, for connection and point alarms; the other reasons for skipping are warnings for points too
- [x] 2.3 The alarm fields show the problem at the field; a duration without a field shows below
- [x] 2.4 Duration fields write `s` for a number without a unit, and show it when they are left
- [x] 2.5 Unit tests, including the flow's and the editor's answers compared
- [x] 2.6 Leave out devices and points with `enabled = false`

## 3. Documentation

- [x] 3.1 `doc/c8y-connector-files.md`
- [x] 3.2 The highlight `changes/connection-alarm.md`; the alarm isn't released yet, so no highlight of its own

## 4. Checks

- [x] 4.1 Flow tests, UI tests, type check and build
- [x] 4.2 Walk through the editor: connection alarm and point alarm, form and TOML
- [x] 4.3 On a test gateway: an alarm with `after = "10"` is raised after 10 seconds and cleared
