## Why

An alarm whose delay has no unit, such as `after = "10"`, can be installed and is then never raised
(thin-edge/tedge-dot#193). The contract says that a duration without a unit means seconds (§3.3),
and the connectors read it so, but `ot-alarm` takes no such number and skips the alarm without a
message. The editor only warns, without saying what to enter, and for an alarm or event on a point
it doesn't warn at all before the install.

The delays are new and in no release yet, so they can still change without affecting a file.

## What Changes

- **`ot-alarm` reads a duration as the connectors do.** `after`, `repeat_after` and `repeat_max`
  take a number without a unit as seconds, also one without quotes, and spaces around the number
  and the unit. `1.5ms` is no duration, as in the contract.
- **The form writes the unit.** `10` in a duration field becomes `10s` in the file and in the field,
  for every duration field of the editor.
- **A delay that is no duration keeps the file from being installed**, as any other duration does.
  Its field says *A number with ms, s, m or h*.
- **Skipped alarms and events on points are among the file's warnings**: a type, severity or
  condition that isn't valid, or a type that another one of the point has. Until now, only the
  point's drawer said so.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `device-management-ui`: the durations of an alarm, the unit that a duration field writes, and the
  warnings for skipped alarms and events on points.

## Impact

- `flows/ot-alarm/main.js` with its tests, and `flows/README.md`.
- `ui/`: `point-meta.ts`, `connection-alarm.ts`, `file-checks.ts`, `transmit.ts`, the alarm fields and
  the form's fields.
- `doc/c8y-connector-files.md`, and the highlight of the connection alarm, which isn't released yet.
- Not part of this: the config schema refuses `poll_interval = "10"`, which the connectors accept. It
  is part of the contract and of the docs site's config builder, and gets a change of its own.
