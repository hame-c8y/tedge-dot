## MODIFIED Requirements

### Requirement: What a point becomes in Cumulocity
The In Cumulocity section of a point's drawer SHALL show the kinds that apply to the point as cards
and SHALL write the point's `meta` as the flows read it (`flows/README.md`), changing only the keys
a card sets and keeping the other keys of `meta`. For a point that overrides a library's, the cards
SHALL start from what the point has in the end and write against the library's point, as "Override
of a library's point" describes:
- **Measurement** SHALL be on unless `meta.measurement = false` or the point's value, after its
  map, is a text, which the flows don't send as a measurement and the card SHALL say so. It SHALL
  offer the type, fragment and series, with the names in force as placeholders, resolved as
  contract §5.5 resolves them; in single output, the placeholders SHALL say that the gateway's
  `ot-measurement` settings apply. A `group` the point sets SHALL show as its type and fragment,
  marked deprecated, and SHALL be kept. Switching the card off SHALL write `measurement = false`.
- **Alarm** SHALL offer one card per alarm the point declares, and a way to add one, each with the
  condition, its limit or values, the hysteresis for above and below, the severity, the text, and
  under Advanced the type, with the flows' defaults as placeholders: major, `{point} is {value}` and
  `<point>_alarm`. A second limit the condition has SHALL show below it, such as Also below 10.
- **Event** SHALL offer one card per event the point declares, and a way to add one, each with when
  it is raised (on every change, with which a new one starts, when a condition starts to hold, or
  for every reading), the text, and under Advanced the type, with the flows' defaults as
  placeholders: `<point>_event`, and the text `{point} changed to {value}`, or `{point} is {value}`
  with a condition.
- **Parameter** SHALL be on by default for a point whose access lets the connector write it, and off
  for a read-only one, as contract §5.2 has it. Switching it off for a writable point SHALL write
  `parameter = false`, and switching it on for a read-only point `parameter = true`, with a note
  that Cumulocity shows its value read-only. It SHALL show the parameter set and key the point
  updates, or its fragment, with the names in force as placeholders. The set and the group SHALL
  take several names, separated by commas, written as a list; one name SHALL stay text.
- **Method** SHALL show for a `call_method` point, instead of the other cards, and SHALL say that
  Cumulocity calls it with a `c8y_CallMethod` operation.

An alarm or event SHALL offer the conditions the point's value, after its map, can meet: while true,
equals and not equals for a boolean; above, below, equals and not equals for a number; equals and
not equals for a text; and all of them when the value's type isn't known. Another limit or value
SHALL keep the rest of the condition, such as a second limit, the hysteresis and keys the editor
doesn't know. Another comparison SHALL take out the former one's limit or values, and take the limit
the rest has for it. Going back to a former choice of When SHALL give its condition back while
nothing of the condition was edited in between, for an alarm and for an event. A condition the file
has SHALL show in any case. A new alarm SHALL start with the first of these, without a limit or
value. A missing limit or value SHALL be a problem at its field, Value needed, which keeps Install
and Save disabled as any other. A condition that can never hold for the value's type, such as while
true for a number, or that always holds SHALL be a warning at its card and among the file's
warnings, such as Never raised: the value is a number, and SHALL not keep the file from being
installed. An event is raised when its condition starts to hold, so one whose condition always holds
SHALL say that it is never raised, unless it is raised for every reading. A card SHALL also say why
the flows skip its alarm or event: a type, a severity or a condition that isn't valid, or a type
another one of the point has. The file's warnings SHALL say the same, and that the alarm or event is
skipped. A delay of the alarm that is no duration SHALL be a problem instead, as "Alarm on a
device's connection" has it; as the card has no field for it, the card SHALL name its key. None of
this SHALL be among the file's problems and warnings for a point with `enabled = false`, its own or
its library's, or for the points of a device with `enabled = false`, as the connectors leave them
out.

A card that is on while the file has no entry for it SHALL say why: that a measurement is on by
default, and a parameter because of the point's access, such as `read_write`. Opening the point
SHALL not change the file.

A point that becomes none of these SHALL show Not sent in the table. On a gateway's tab, a card that
is on SHALL carry New while the installed file doesn't have that kind for the point, and with
several alarms or events, not that alarm or event.

#### Scenario: New alarm
- **WHEN** a user switches Alarm on for `bearingTemperature` and sets above `80`, hysteresis `2`, severity Critical and the text `Bearing at {value} °C`, and chooses Apply
- **THEN** the point's `meta` holds `alarm = { severity = "critical", text = "Bearing at {value} °C", when = { above = 80, hysteresis = 2 } }`, keeps its `measurement` table, and the row shows Measurement and Alarm

#### Scenario: Alarm on a number
- **WHEN** a user switches Alarm on for `flow`, which has `datatype = "float64"`
- **THEN** the card starts with Above and an empty limit that says Value needed, offers Above, Below, Equals and Not equals, and Install stays disabled until the limit is set

#### Scenario: Condition that never holds
- **WHEN** the file on the gateway has `alarm = { severity = "major" }`, which is raised while the value is true, for the number `flow`
- **THEN** the Alarm card shows While true and warns Never raised: the value is a number, the file's warnings name it, and a change to another point can be installed

#### Scenario: Skipped alarm
- **WHEN** the point `flow` has `alarm = { severity = "urgent", when = { above = 80 } }`
- **THEN** its card says Severity not valid, the file's warnings name the alarm and say that it is skipped, and the file can be installed

#### Scenario: Delay of a point's alarm
- **WHEN** the point `flow` has `alarm = { when = { above = 80 }, after = "soon" }`
- **THEN** its card says `after`: A number with ms, s, m or h, and Install is disabled until it is one

#### Scenario: Delay of an alarm that is switched off
- **WHEN** the point `flow` has `alarm = { when = { above = 80 }, after = "soon" }`, and the point or its device has `enabled = false`
- **THEN** the file has no problem, and a change to another point can be installed

#### Scenario: Measurement names
- **WHEN** the point `flow` has `meta = { measurement = { group = "process", series = "flow" } }`
- **THEN** the Measurement card shows the type and fragment `process` from `group`, marked deprecated, and the series `flow`, and changing the point's id to `flowRate` keeps the series `flow`

#### Scenario: Cards on by default
- **WHEN** a user opens `pumpSpeed`, which has `datatype = "uint16"`, `access = "read_write"` and no `meta`
- **THEN** the Measurement card says that it is on by default, the Parameter card that it is on because access is `read_write`, and the file stays unchanged

#### Scenario: Text value
- **WHEN** a point has `datatype = "string"` and no `meta`
- **THEN** its row shows Not sent, and the Measurement card says that text is not sent as a measurement

#### Scenario: Read-only parameter
- **WHEN** a user switches Parameter on for `firmwareVersion`, which has `access = "read"`
- **THEN** the card says that Cumulocity shows its value read-only, and after Apply the point's `meta` holds `parameter = true`

#### Scenario: Parameter without a measurement
- **WHEN** a user switches Measurement off for `pumpSpeed`, which has `access = "read_write"`, and chooses Apply
- **THEN** the point's `meta` holds `measurement = false`, and its row shows Parameter only

#### Scenario: Condition with two limits
- **WHEN** the point's alarm has `when = { above = 80, below = 10 }` and a user chooses Below
- **THEN** the limit is 10, and after Apply the condition is `{ below = 10 }`

#### Scenario: Comparison there and back
- **WHEN** the point's alarm has `when = { above = 80, below = 10, hysteresis = 2 }`, and a user chooses Below and then Above without changing a limit
- **THEN** the card shows Above 80 and Also below 10 again, and the point is as it was

#### Scenario: Event that is never raised
- **WHEN** the event of `count`, a number, has `when = { not_equals = "1" }`
- **THEN** its card warns Never raised: the condition always holds, and with Every sample on, Always raised: the value is a number

#### Scenario: Parameter in two sets
- **WHEN** a user types `control, maintenance` into Set
- **THEN** the text stays as typed, and after Apply the parameter has `set = ["control", "maintenance"]`

### Requirement: Data reporting of a point
The Data reporting section of a point's drawer SHALL offer Read by and Transmit, with the values in
force as placeholders:
- **Read by**: for a point the connector can subscribe to, such as an OPC UA variable, Subscription
  (the default) with its sampling interval, or Cyclic read (`subscribe = false`) with its poll
  interval; for a point that only arrives pushed, such as an SNMP trap, Received, without a rate;
  for any other point, Cyclic read with its poll interval. The interval in force SHALL be resolved
  as the connectors resolve it: the point, the device, then the connector, the poll interval's
  default of 2 s, and for the sampling interval the poll interval in force when no level sets one.
  Changing Read by SHALL take the interval of the former choice out of the point, as the connector
  would still use it, and changing it back before Apply SHALL bring it back.
- **Transmit**: Every reading, or On change (`report` with `on_change`) with the deadband and the
  settle time, both with At most every (`min_interval`) and a heartbeat (`max_interval`); and in
  grouped output (`[connector] output = "group"`) one value every interval, held or as aggregates
  (mean; mean, min and max; mean, min, max and last), as `grouping` by sample. Transmit SHALL show
  Every interval whenever the grouping in force is by sample, with or without a duration, and the
  duration SHALL be the one the file sets, also when it uses the older key `batch`. Choosing Every
  interval SHALL keep the duration in force and, without one, SHALL start with 1m. Until the drawer
  closes or shows another point, a choice taken back SHALL bring back what it held, and At most
  every and the heartbeat, which the choices share, SHALL stay as they were last set. At most every
  also holds back what Every interval sends: without aggregates its field SHALL show there while the
  table sets it or a value is in force, so that it can be seen and switched off. Since the
  connectors refuse aggregates with a `report` policy, choosing aggregates SHALL also switch off the
  report policy, own or inherited, and leaving them SHALL bring it back.

Every field for a duration, also in the settings drawers, SHALL drop spaces and add the unit to a
number without one, which means seconds, so that `10 s` and `10` become `10s` in the file. `0` SHALL
stay as it is. Once the field is left, it SHALL show what the file has. For anything that is no
duration, it SHALL say A number with ms, s, m or h, except in the two timeouts of the connector
settings, for which the connectors then use their defaults.

The deadband SHALL take a number from 0 or a percentage such as `2%`; a number SHALL stay a number
in the file, and other text SHALL be a problem at the field. Grouping by sample needs `every`, and
grouping by frame needs `window`; the connectors refuse a file where a point has neither its own nor
an inherited one. The editor SHALL check this on the grouping in force for each enabled point and
SHALL report it once, at the level that chose the policy, and at the field there. Clearing the
duration where one is inherited SHALL go back to that one, and where none is inherited it SHALL be
this problem, which keeps Install and Save disabled. In a point library, whose device may set the
duration, it SHALL be a warning. A key that the policy at its level refuses, and a duration out of
the connectors' range, SHALL be problems, too. The same goes for what only the levels together
decide about `report`: aggregates with a report policy in force at an enabled point, unless the
point's event is raised on every sample, SHALL be a problem, once, at the level that set the later
of the two. The drawer SHALL then name the report settings that are still on below the aggregates,
with a button that switches them off there. A heartbeat that is not longer than At most every in the
same table SHALL be a problem at the heartbeat. Where the two come from different levels, the
connectors accept the file and use twice At most every; the editor SHALL only warn, and the
heartbeat's field SHALL say which value is used. A problem of a `report` or `grouping` key without a
field in the drawer SHALL be shown at Transmit, with the key. The section SHALL say how many values
a day the choice sends at most. The point's other grouping keys SHALL be in its Advanced fold. A
method point SHALL have no Data reporting section, since the connectors refuse its keys there.

#### Scenario: Interval from the device
- **WHEN** Pump01 sets `sampling_interval = "2s"`, and `bearingTemperature` sets no interval
- **THEN** Read by shows Subscription with the placeholder 2 s and the hint From the device

#### Scenario: Cyclic read
- **WHEN** a user sets Read by to Cyclic read for `bearingTemperature`
- **THEN** Read by shows the poll interval in force, and after Apply the point holds `subscribe = false`

#### Scenario: Aggregates in grouped output
- **WHEN** the file sets `output = "group"` and no `report`, and a user sets Transmit for `bearingTemperature` to mean, min and max every 10 s
- **THEN** the section says up to 25,920 values a day, and after Apply the point holds `grouping = { aggregate = ["mean", "min", "max"], every = "10s" }`

#### Scenario: Interval with a space
- **WHEN** a user enters `10 s` as the poll interval of `flow` and chooses Apply
- **THEN** the point holds `poll_interval = "10s"`, and the editor reports no problem

#### Scenario: Older key for grouping
- **WHEN** a point has `batch = { group_by = "sample", every = "30s" }`
- **THEN** Transmit shows Every interval with 30s

#### Scenario: Aggregates under an inherited heartbeat
- **WHEN** the file sets `output = "group"` and `[connector] report = { max_interval = "30m" }`, and a user sets Transmit for `bearingTemperature` to mean every 10 s and chooses Apply
- **THEN** the point also holds `report = { max_interval = "0" }`, and the editor reports no problem

#### Scenario: Single output
- **WHEN** the file sets no `output`
- **THEN** Transmit offers Every reading and On change, and says that values every interval need grouped output

#### Scenario: Interval of the other way to read
- **WHEN** a point has `subscribe = false` and `poll_interval = "1m"`, and a user sets Read by to Subscription and chooses Apply
- **THEN** the point holds neither key, and Read by shows the sampling interval in force for the device

#### Scenario: Subscription with a poll interval
- **WHEN** a point without `subscribe` has `poll_interval = "5s"` in the file, and no level sets a sampling interval
- **THEN** Read by shows Subscription with the placeholder 5 s and the hint From the poll interval

#### Scenario: First choice of Every interval
- **WHEN** the file sets `output = "group"` and no grouping, and a user sets Transmit of `flow` to Every interval and chooses Apply
- **THEN** the drawer shows Every with 1m, and the point holds `grouping = { by = "sample", every = "1m" }`

#### Scenario: Duration without a unit
- **WHEN** a user types `10` into the cyclic read rate and leaves the field
- **THEN** the field shows `10s`, the file has `poll_interval = "10s"`, and typing `10` again shows `10s` again

#### Scenario: Duration cleared
- **WHEN** a user clears Every of a point, and no other level sets `every`
- **THEN** the field says Duration needed, such as 1m, and Install is disabled until it has one

#### Scenario: Duration cleared with one inherited
- **WHEN** a point holds `every = "7s"`, its device holds `every = "20s"`, and a user clears Every in the point's drawer
- **THEN** the field shows 20 s as its placeholder, and the editor reports no problem

#### Scenario: Policy without a duration
- **WHEN** the file sets `[connector] grouping = { by = "sample" }`, and none of its 24 points has an `every`
- **THEN** the editor reports one problem, `connector › grouping › every`, and Connector settings show it at Every

#### Scenario: Duration at the device
- **WHEN** the file sets `[connector] grouping = { by = "sample" }`, and each device sets `grouping = { every = "10s" }`
- **THEN** the editor reports no problem

#### Scenario: Choice taken back
- **WHEN** a user sets a deadband of 2% under On change, then chooses Every interval and then On change again
- **THEN** the deadband shows 2% again

#### Scenario: Deadband as a percentage
- **WHEN** a user enters `2 %` as the deadband of `flow` and chooses Apply
- **THEN** the point holds `deadband = "2%"`, and for `5` it holds the number `5`

#### Scenario: Every reading with limits
- **WHEN** a point has `report = { min_interval = "10s", max_interval = "1h" }`
- **THEN** Transmit shows Every reading with At most every 10s and Heartbeat 1h, and the section says up to 8,640 values a day

#### Scenario: At most every under Every interval
- **WHEN** the connector sets `report = { min_interval = "10s" }`, and a user sets Transmit of `flow` to Every interval
- **THEN** At most every shows with the placeholder 10 s, and `0` there switches it off for the point

#### Scenario: Report policy after aggregates
- **WHEN** `flow` holds `grouping = { aggregate = "mean", every = "10s" }`, and a user then sets At most every of its device to 10s
- **THEN** the editor reports one problem, `device "Pump01" › point "flow" › grouping › aggregate`, Install is disabled, and the drawer of `flow` says that At most every is still on, with Switch off

#### Scenario: Last aggregate taken out
- **WHEN** a point under Every interval has At most every 20s, and a user ticks mean and then unticks it
- **THEN** At most every shows 20s again

#### Scenario: Heartbeat shorter than At most every
- **WHEN** a user sets At most every to 1h and Heartbeat to 30m for `flow`
- **THEN** Heartbeat says Must be longer than At most every, and Install is disabled

#### Scenario: Shorter heartbeat from the connector
- **WHEN** the connector sets `report = { max_interval = "30m" }`, and a user sets At most every of `flow` to 1h
- **THEN** Heartbeat shows 30 min as its placeholder and says that 2 h is used, and the editor warns and keeps Install enabled

### Requirement: Alarm on a device's connection
Device settings SHALL offer an alarm on the device's connection, in the section Connection alarm and
for every protocol, as `flows/README.md` describes it. It SHALL be off unless the device's
`meta.alarm` declares one. Switching it on SHALL write `alarm = {}`, with which the flow uses all its
defaults; switching it off SHALL take the key out, and a `meta` that is empty then. Each alarm SHALL
have:
- **When**: Not connected, which writes no `when`, Disconnected only or Degraded only. Another
  condition in the file SHALL show as one more choice, with its text, which SHALL stay on offer
  after another one is chosen, until the condition is edited.
- the severity, the text and the type, and *Raise after* and *Repeat after*, where 0 means off, with
  the flow's defaults as placeholders: major, `Connection to {device} is {value}: {reason}`,
  `link_alarm`, 1m and 10m.

Several alarms SHALL show one below the other, with Another alarm and Remove alarm as on a point.
`repeat_max` and other keys SHALL stay and be named.

The flow skips an alarm it can't use without a message. The card and the file's warnings SHALL
therefore say when a type, severity or condition isn't valid, when the condition can never hold, and
when the type is also that of another alarm of the device or of one of its points. These SHALL be
warnings and not keep the file from being installed. `after`, `repeat_after` and `repeat_max` SHALL
be durations as the connectors read them, where a number without a unit means seconds, also one
without quotes. Anything else SHALL be a problem, which keeps Install and Save disabled, and its
field SHALL say A number with ms, s, m or h. For `repeat_max`, which has no field, the card SHALL
say so below the fields. The alarm of a device with `enabled = false` SHALL not be among the file's
problems and warnings. On a gateway's tab, the pane SHALL also warn when the file declares such an
alarm and the gateway's software list shows tedge-dot 0.1.0 or older, which doesn't raise it.

#### Scenario: Switched on
- **WHEN** a user switches Connection alarm on for Pump01 and chooses Apply
- **THEN** the device has `meta = { alarm = {} }`, and the flow raises `link_alarm` with severity major once Pump01 was not connected for a minute

#### Scenario: Only when disconnected
- **WHEN** a user chooses Disconnected only, the severity critical and Raise after `5m`
- **THEN** the alarm is `{ severity = "critical", when = { equals = "disconnected" }, after = "5m" }`

#### Scenario: Duration without a unit
- **WHEN** a user types `30` into Raise after and leaves the field
- **THEN** the field shows `30s`, the alarm has `after = "30s"`, and the flow raises it after 30 seconds

#### Scenario: Duration without a unit in the file
- **WHEN** the file has `alarm = { after = "30" }`
- **THEN** nothing is reported, and the flow raises the alarm after 30 seconds

#### Scenario: No duration
- **WHEN** Raise after is `soon`
- **THEN** the field says A number with ms, s, m or h, the file's problems name it, and Install is disabled until it is one or the field is empty

#### Scenario: Type of a point's alarm
- **WHEN** the connection alarm and the alarm of the point `temp` have the type `hot`
- **THEN** a warning names `temp`

#### Scenario: Switched off
- **WHEN** a user switches the alarm off, and the device's `meta` has `owner` as well
- **THEN** `meta` keeps `owner` and has no `alarm`

#### Scenario: Older tedge-dot
- **WHEN** the file declares a connection alarm and the gateway reports tedge-dot 0.1.0
- **THEN** the pane and Install warn that tedge-dot 0.1.0 has no connection alarms yet
