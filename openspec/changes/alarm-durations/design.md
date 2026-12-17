## Context

See proposal.md for the reason. `ot-alarm` can't share code with the connectors or with other flows,
so it has its own `durationOf`. The editor has `parseDuration`, which reads what the connectors read
and is tested against their cases.

## Goals / Non-Goals

**Goals:**
- One meaning of a duration in the connectors, the flow and the editor.
- Nobody installs an alarm from the form that is never raised because of its delay.

**Non-Goals:**
- A log message of the flow for a skipped alarm. It would see the declaration with every sample and
  would have to remember what it reported, and the log stays on the gateway.
- Fields for the delays of a point's alarm. The file can have them; the card names them.

## Decisions

**The flow follows the contract, and takes a number too.** `after = 10` without quotes means the same
as `"10"`. `meta` is free-form, so the connectors don't refuse it, and `0` was accepted already. The
alternative, skipping it, would keep the silent failure for a likely way to write it.

**The form adds the `s`.** A user who types `10` may mean minutes. With `10s` in the field, the unit is
visible before the install. It also helps where the schema wants a unit, such as the poll interval.
`0` stays, as it switches a setting off.

**A delay that is no duration is a problem, whoever wrote it.** Blocking only what was entered in the
form would need to know where a value came from, while the checks see only the file. Other durations
and a condition without its value keep the file from being installed as well. The connectors would
accept the file, but no released version has the delays, so no file in use is affected. Devices and
points with `enabled = false` are left out, as in the other checks: the connectors don't load them,
so nothing in them may stand in the way of a change elsewhere.

**Type, severity and condition stay warnings.** Files in use can have such an alarm on a point, and
must still be installable after a change elsewhere.

## Risks / Trade-offs

- [A file in use gets warnings it didn't have before] → They are true, and don't block.
- [`1.5ms` worked in the unreleased flow] → It follows the contract now, and the editor says so.
