### A points-first editor for connector files

The editor's form now shows a connector file points first, on the OT connectors tab and under
Management. Pick a device, see its points in a table, and open one to change it. A point, and the
settings of a device or the whole file, open in bottom drawers.

- Devices are tabs, or a list with a filter from six devices on. A line under them says where the
  device connects, with its security and type; on the tab it also says when data last came, or
  *No device yet*.
- The points table shows each point and what it becomes in Cumulocity, with filters by kind and a
  search that also finds addresses. Edit and Delete are in each row, and Export and Delete work on
  a selection. Inherited library points are in the table too, read-only, with *Override*.
- A point's drawer has cards for Measurement, Alarm, Event, Parameter and Method that write the
  point's `meta` as the flows read it, and *Read by* and *Transmit* choices instead of `report` and
  `grouping` keys. Empty fields show the value in force and where it comes from. Arrows go to the
  next point and keep what you changed.
- For OPC UA, **Browse** picks a point's node in a namespace file of the device's server.
- **Add device** sets up a device in three steps: connect, points from a namespace file, a library
  or a pasted spreadsheet list, and review. It suggests what each point becomes, and can save the
  points as a new point library.
- **Export** writes the selected points as a list that a spreadsheet opens and that pastes back
  unchanged.
- On the OT connectors tab, each point shows its last value in Cumulocity, updated as data comes
  in, and what isn't installed yet is marked: the number of changes opens a list of them by device
  and point, changed points stand out in the table, and a new card says **New**.
- The editor fits any screen: on a wide one the file list stays narrow, and on a phone the page
  scrolls with Install at hand, and the table leaves out the last values when it has no room.
- The tab and the editor work with the keyboard alone, and a screen reader hears which point is
  open. Warning text and alarm severities are easier to read.

The file format and its checks stay the same, and a form edit still keeps the file's comments and
layout. Add device sends nothing to the gateway: a new device is installed with its file.

See [Form and TOML](https://github.com/thin-edge/tedge-dot/blob/main/doc/c8y-connector-files.md#form-and-toml).
