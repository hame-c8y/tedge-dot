### A lost connection is reported the same way by both builds

The retained link status (`te/device/<device>/ot/<protocol>/status/link`) now follows the same
rules, with the same timing, in the Rust and the C build:

- **OPC UA outages show within seconds.** When the server goes away, a device is `degraded` at
  once and `disconnected` about a second later, when the first reconnect is refused. The Rust
  build used to stay `connected` or `degraded` while its OPC UA library retried on its own.
- **A connect that times out is `disconnected`.** When `operation_timeout` cut off a connect or a
  reconnect, the Rust build published nothing.
- **One unreachable device no longer affects the others.** The Rust build connects each device on
  its own, at startup and after a reload. One that does not answer used to hold back, or fail, the
  status of every device in the file. `operation_timeout` now bounds the connect of one device.
- **A device that stops answering during a poll is `degraded` at once.** With Modbus and SNMP the
  Rust build stayed `connected` until the next poll when some points had been read. A Modbus
  register that never answers (an exception is an answer) now keeps the device `degraded`, as in
  the C build: remove or disable that point.
- **A silent CAN bus is `degraded`.** The Rust build reported `connected` as soon as the CAN
  interface opened. A device is now `degraded` until the first frame of one of its messages
  arrives, about a second after the start.
- **Write-only devices recover.** A device with only write-only points or methods is `connected`
  again once it has reconnected, and an OPC UA one also reports a lost connection.
- **`since` and `reason` are always there.** `since` is when the device entered its status, kept
  when the same status is published again, so it tells how long a device has been down. `reason`
  comes with every status but `connected`.

Nothing has to be configured. A consumer that read `since` as the time of the last publish should
use the message's arrival instead. See section 8 of the
[OT Connector Contract](../doc/contract/ot-connector-contract.md).
