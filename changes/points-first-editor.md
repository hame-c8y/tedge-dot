### A points-first editor for connector files

The editor's form now shows a connector file points first, on the OT connectors tab and under
Management. Pick a device, see its points in a table, and open one to change it. A point, and the
settings of a device or the whole file, open in bottom drawers.

- Devices are tabs, or a list with a filter from six devices on. A line under them says where the
  device connects, with its security and type; on the tab it also says when data last came, or
  *No device yet*. A new device's values show some seconds after its install.
- The points table shows each point with its address and what it becomes in Cumulocity, with filters
  by kind and a search that also finds addresses. An alarm carries Cumulocity's icon for its
  severity. Edit and Delete are in each row, and Export and Delete work on a selection. Inherited
  library points are in the table too, read-only, with *Override*.
- A point's drawer has cards for Measurement, Alarm, Event, Parameter and Method that write the
  point's `meta` as the flows read it, and *Read by* and *Transmit* choices instead of `report` and
  `grouping` keys. Empty fields show the value in force and where it comes from. Arrows go to the
  next point and keep what you changed. An alarm or event offers only the conditions the point's
  value can meet, asks for a missing limit, and says when its condition can never hold.
- For OPC UA, **Browse** picks a point's node, or a structure's field, in a namespace file of the
  device's server, also in a point library that a device of the gateway uses. It offers only what
  fits the point's access.
- **Add device** sets up a device in three steps: connect, points from a namespace file, a library
  or a pasted spreadsheet list, and review. It suggests what each point becomes, and can save the
  points as a new point library. Points can also be added later, as for a server that can be scanned
  only after the install.
- **Add points** adds points to a device from the same sources: **Browse server**, **Library** and
  **Paste a list**. It leaves out pasted points the device already has. A list can also have columns
  such as Tag, Register or Factor, and the preview names the ones it doesn't use.
- A device has its own cyclic read rate, in **Advanced** of its settings, between the connector's
  defaults and a point's own.
- **Export** writes the selected points as a list that a spreadsheet opens and that you can paste
  into another device. It holds only the list's columns, so not a point's intervals, for example, or
  the alarm of a point that is also a measurement.
- On the OT connectors tab, each point shows its last value in Cumulocity, updated as data comes
  in, and what isn't installed yet is marked: the number of changes opens a list of them by device
  and point, changed points stand out in the table, and a new card says **New**.
- **History** says what changed in a version since the one before, by device and point, and **Open
  in editor** makes it a change to install.
- The TOML view can be scrolled to its last line while the install steps or a warning show above it.
- While problems keep **Install** disabled, their number stands beside it and leads to them.
- An install that waits for a gateway says so, and shows its result when the gateway connects
  and takes the file.
- The editor fits any screen: on a wide one the file list stays narrow, and on a phone the page
  scrolls with Install at hand, goes to the file you open, and the table leaves out the last values
  when it has no room.
- The tab and the editor work with the keyboard alone, and a screen reader hears which point is
  open. Warning text and alarm severities are easier to read.
- **Check data** opens the measurements of the device the form shows, and a reload of the tab keeps
  the file that is open.
- **Create from namespace** leads back to where it was opened, to the same device or the one the
  points went to, and asks before it drops ticked nodes. The scan dialog says that there is no
  gateway only once it has looked.
- A setting added to a device no longer comes between a comment and the point below it.
- What you picked, ticked or searched for ends with the file, device or gateway it was for. In the
  send and scan dialogs, a gateway or group that a search hides is no longer picked, so nothing goes
  to one you don't see, and an error says what Cumulocity answered.
- **Access** and **Read by** take out the settings the new choice can't have, such as a method's
  data type or a subscription's poll interval. A point that overrides a library's method can be read
  as a value with a node ID of its own. Where tedge-dot would refuse the new access, such as a
  method in place of a library's value, the editor says so.

- *Transmit* and *Group by* start with the duration they need or ask for it, and the editor reports
  a grouping without one before Install, where tedge-dot would refuse the whole file. The deadband
  also takes a percentage such as `2%`, and Every reading has *At most every* and *Heartbeat*, too.
  Where aggregates meet a report policy from another level, which tedge-dot refuses as well, the
  editor says what is still on and offers *Switch off*.
- An OPC UA security that isn't accepted says why at its field, and a deprecated one shows the
  switch that allows it, also in Connector settings and **Add device**.
- The point library path takes a list of folders, and AVEVA PI's sign-in and TLS settings have fields
  of their own.
- A point that overrides a library's shows the library's values, and holds only what differs from
  them. Its cards, **Enabled** and **Publish samples** can be switched off and on again. Changing
  one field of its address keeps the library's other fields.
- **Connection alarm** in Device settings raises an alarm while a device is not connected, with a
  severity, a text and a delay of your own. It needs a tedge-dot newer than 0.1.0, and the editor
  warns when the gateway's is older.
- In grouped output, a device can set one measurement series for its points. The editor warns when
  two points would overwrite each other's values, and reports it as an error where tedge-dot refuses
  the file.
- An incomplete address, such as an OPC UA index without a node ID, is an error at its field, where
  tedge-dot would refuse the whole file.

- An upload to the repository gets the same checks as a file in the editor.

The file format stays the same, and a form edit still keeps the file's comments and layout. Add
device sends nothing to the gateway: a new device is installed with its file.

See [Form and TOML](https://github.com/thin-edge/tedge-dot/blob/main/doc/c8y-connector-files.md#form-and-toml).
