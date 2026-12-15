### A points-first editor for connector files

The editor's form now shows a connector file points first, on the OT connectors tab and under
Management. Pick a device, see its points in a table, and open one to change it in a panel beside
the table. The settings of a device or the whole file are in bottom drawers.

- Devices are tabs, or a list with a filter from six devices on. A line under them says where the
  device connects, with its security and type; on the tab it also says when data last came, or
  *No device yet*.
- The points table shows each point's address, what it becomes in Cumulocity, and how it is read
  and sent, with filters by kind, search, selection and Delete. Inherited library points are in it
  too, read-only, with *Override*.
- The point panel has cards for Measurement, Alarm, Event, Parameter and Method that write the
  point's `meta` as the flows read it, and *Read by* and *Transmit* choices instead of `report` and
  `grouping` keys. Empty fields show the value in force and where it comes from.
- For OPC UA, **Browse** picks a point's node in a namespace file of the device's server.
- **Add device** sets up a device in three steps: connect, points from a namespace file, a library
  or a pasted spreadsheet list, and review. It suggests what each point becomes, and can save the
  points as a new point library.
- **Export** writes a device's points as a list that a spreadsheet opens and that pastes back
  unchanged.
- On the OT connectors tab, each point shows its last value in Cumulocity, updated as data comes
  in.
- The editor fits any screen: on a wide one the file list stays narrow, and on a phone the page
  scrolls with Install at hand, the panel takes the table's place, and the table leaves out the
  columns it has no room for.
- The tab and the editor work with the keyboard alone, and a screen reader hears which point is
  open. Warning text and alarm severities are easier to read.

The file format and its checks stay the same, and a form edit still keeps the file's comments and
layout. Add device sends nothing to the gateway: a new device is installed with its file.

See [Form and TOML](https://github.com/thin-edge/tedge-dot/blob/main/doc/c8y-connector-files.md#form-and-toml).
