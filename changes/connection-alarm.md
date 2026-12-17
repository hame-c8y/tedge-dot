### Alarm when the connection to a device is lost

The `ot-alarm` flow can raise an alarm while a device is unreachable, for every protocol. Declare
it on the device, with the same table as an alarm on a point:

```toml
[[device]]
name = "plc1"
meta = { alarm = { type = "plc_offline", severity = "critical", after = "5m", repeat_after = "30m" } }
```

- The alarm is raised once the connection has been lost for `after` (default `1m`), and cleared
  when the device delivers again. A connection that is lost for good raises one alarm.
- A connection that keeps dropping raises the next alarm after `repeat_after` at the earliest
  (default `10m`), a gap that doubles with every alarm up to `repeat_max` (default `24h`).
- Alarms on points accept `after`, `repeat_after` and `repeat_max` too; they are off by default.
- A duration without a unit is in seconds: `after = "10"` is 10 seconds.
- **Nothing changes for a device without `meta.alarm`.**
- A device that declares the alarm is registered in the cloud even if it has never been
  reachable. Other devices are still registered when they first connect.

See [flows/README.md](../flows/README.md).
