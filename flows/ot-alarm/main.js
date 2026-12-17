// ot-alarm: raise and clear thin-edge.io alarms from OT signals.
//
// Direction: OT protocol format / thin-edge.io data model -> thin-edge.io data model.
//   in:  te/device/<device>/ot/<protocol>/sample/<point>  (samples: alarms declared per point)
//        te/device/<device>/ot/<protocol>/status/link     (retained: the device's connection, its
//                                                          meta and its configured points)
//        te/device/<device>//                             (retained: the device is registered)
//   out: te/device/<device>///a/<alarm_type>              (retained: the alarm, or "" to clear)
//
// Per-signal alarms (from samples): the connector echoes the point's free-form `meta` table in
// every sample, so an alarm is declared next to the signal's address. It works on whatever the
// sample carries — a number, a boolean or a string — whether or not the signal is also a
// measurement (meta.measurement = false):
//
//   meta = { alarm = { type = "pump_fault", severity = "critical", when = { equals = "FAULT" } } }
//
//   type        alarm type, a single topic level; default "<point>_alarm". Unique per device:
//               when two points declare one type, the first to declare it keeps it, and the
//               other declaration is ignored until the first point stops declaring it.
//   severity    "critical" | "major" | "minor" | "warning"; default "major"
//   text        {point}, {value}, {unit} and {device} are filled in; default "{point} is {value}"
//   when        what the alarm is raised for; it stands while ANY of these holds:
//                 equals      the value is this value, or one of this list of values
//                 not_equals  the value is neither this value nor any of this list
//                 above       the value is a number greater than this
//                 below       the value is a number less than this
//               hysteresis   with above/below: once a limit raised the alarm, it only clears at
//                            that limit moved back by this much (<= above - hysteresis, >= below
//                            + hysteresis), so a value hovering at the limit does not flap it
//               Without `when`, the alarm stands while the value is `true` (a coil, a flag).
//   after        raise the alarm only once the condition has held for this long without a break
//                ("30s", "5m", "1h"; "30" is 30 seconds); default "0", at once. Its time is when
//                the condition began.
//   repeat_after  after raising the alarm, do not raise it AGAIN for this long, and for twice as
//                long after every further raise, up to repeat_max; default "0", no limit. This
//                keeps a condition that comes and goes from raising an alarm each time. A repeat
//                that is held back is raised when the gap ends, if the condition still holds then.
//                Once the condition has stayed away for the length of the gap, it starts over.
//   repeat_max   the longest such gap; default "24h"
//
// An alarm that stands is never raised again, however long it stands: after and the repeat gap
// only delay raising it, and clearing it is never delayed. Both are kept in memory: a mapper
// restart starts them over.
//
// `alarm` may also be a list of such tables. An entry the flow cannot use — a type that is not a
// topic level, an unknown severity, a `when` with no condition it knows, a duration that is none —
// is skipped. Only good
// samples are evaluated: a failed read changes no alarm.
//
// Connection alarms (from the link status): the connector echoes the device's own `meta` table in
// its link status, so a device declares an alarm on its connection with the same table. The value
// it is evaluated on is the link status: "connected", "degraded" or "disconnected" (contract §8).
//
//   [[device]]
//   name = "plc1"
//   meta = { alarm = { type = "plc_offline", severity = "critical" } }
//
// The keys are those above, with other defaults: type "link_alarm", text "Connection to {device}
// is {value}: {reason}", after "1m", repeat_after "10m" (then 20m, 40m, ... 24h), and without
// `when` the alarm stands while the link is not "connected": "degraded" is a lost connection too,
// and how long it takes to become "disconnected", if it does, depends on the connector's timeouts.
// {reason} is the connector's reason, empty when it gives none. A device with no `meta.alarm` has no connection alarm.
//
// A connection alarm waits until the device is registered: thin-edge.io would otherwise register
// the device itself on receiving the alarm, with a generic type that stays in the cloud. For a
// device that was never reachable, ot-registration registers it because it declares the alarm.
//
// The measurement-series alarm (one series with a threshold, set in params) is the separate flow
// ot-alarm-series: subscribing to the measurements here would wake this flow on every batch a
// connector publishes in measurement output (contract §5.5).
//
// Alarms are retained, so they outlive this flow's in-memory state. After a mapper restart an
// alarm's state is first taken from its retained message, which the companion flow
// alarm-state.js records: an alarm still standing is not raised again (Cumulocity counts every
// repeat of an active alarm as a new occurrence). An alarm with no retained message is UNKNOWN —
// a cleared alarm leaves none — and the first reading settles it by publishing it, raised OR
// cleared, so an alarm whose condition went away while the mapper was down is cleared rather than
// left standing; a cleared alarm thus gets one more, harmless, clear after a restart. After that
// only changes are published. A reading inside a hysteresis band settles nothing: it is
// consistent with both. (A sample handled before the broker's retained alarm raises the alarm
// again, as if the companion flow were not there.) The retained record is only a starting point:
// once this flow has published or pruned an alarm it goes by its own state, because the record
// lags behind what it publishes until the message comes back from the broker.
//
// A declared alarm is also cleared when its declaration goes away: when its point's sample no
// longer declares it (the meta changed) or the link status no longer lists the point (it was
// removed from the configuration). The alarm type is then free for another point, which starts
// from that clear. That relies on the flow having seen the declaration since it started: a
// declaration removed while the mapper was down, or a whole device removed (no link status of it
// is published any more), leaves its alarm standing.
//
// State:
//   context.script "alarms:<device>"        -> { <type>: { point, protocol, active } } per
//                                              declared alarm; active is what the condition held
//                                              by ("equals", "above", ...), false, or absent
//                                              while unknown. A pruned alarm is kept as
//                                              { active: false }, without an owner. The point
//                                              of a connection alarm is "" (LINK).
//                                              An alarm waiting to be raised also has `pending`
//                                              { since, by, due, gap, payload }, and one raised
//                                              before has `raised` / `cleared` (the times of the
//                                              last ones, ms) and `gap` (from that raise to the
//                                              next, ms).
//   context.script "pending"                -> { <device>: true } for devices with such alarms
//   context.script "registered:<device>"    -> true once its registration was seen
//   context.script "held:<device>"          -> { <protocol>: link status } until then
//   context.mapper "ot-alarm-retained:<alarm topic>" -> true / false, from alarm-state.js

const decoder = new TextDecoder();

const SEVERITIES = ["critical", "major", "minor", "warning"];

// The owner of a device's connection alarms in the state, where a point's alarms have its id.
const LINK = "";

// A value usable as one topic level.
function isTopicLevel(s) {
  return typeof s === "string" && /^[^/+#]+$/.test(s);
}

function listOf(v) {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

// A stored true/false, or undefined when unknown (a missing key reads back as undefined or null
// depending on the runtime).
function knownBool(v) {
  return typeof v === "boolean" ? v : undefined;
}

// A stored condition state — what it held by, true (held, for a reason not known), false — or
// undefined when unknown.
function knownState(v) {
  return typeof v === "string" || typeof v === "boolean" ? v : undefined;
}

// Whether the retained alarm on `topic` is standing, as alarm-state.js saw it: undefined when it
// has seen nothing for the topic.
function retainedState(context, topic) {
  return knownBool(context.mapper.get(`ot-alarm-retained:${topic}`));
}

// Parse a `when` table into a condition, or null when it names no condition this flow knows.
// Kept identical in ot-event/main.js: flows cannot share modules.
function conditionOf(when) {
  if (!when || typeof when !== "object" || Array.isArray(when)) return null;
  const c = { hysteresis: 0 };
  if (when.equals !== undefined) c.equals = listOf(when.equals);
  if (when.not_equals !== undefined) c.not_equals = listOf(when.not_equals);
  if (typeof when.above === "number" && isFinite(when.above)) c.above = when.above;
  if (typeof when.below === "number" && isFinite(when.below)) c.below = when.below;
  if (typeof when.hysteresis === "number" && when.hysteresis > 0) c.hysteresis = when.hysteresis;
  const usable = c.equals || c.not_equals || c.above !== undefined || c.below !== undefined;
  return usable ? c : null;
}

// Whether condition `c` holds for `value`, and by what: "equals", "not_equals", "above" or "below"
// when it holds (the first of these that does), false when it does not, undefined when the value
// is inside a hysteresis band and the previous state is unknown. `was` is the previous result, or
// true when the condition held for a reason not known. A band only keeps the condition holding
// when its own limit (or an unknown reason) raised it: a value recovering from below the low
// limit is not held by the high limit's band.
// Kept identical in ot-event/main.js: flows cannot share modules.
function evaluate(c, value, was) {
  const listed = (list) => list.some((v) => v === value);
  if (c.equals && listed(c.equals)) return "equals";
  if (c.not_equals && !listed(c.not_equals)) return "not_equals";
  let unknown = false;
  if (typeof value === "number" && isFinite(value)) {
    const limit = (side, beyond, inBand) => {
      if (beyond) return side;
      if (inBand && (was === side || was === true)) return side;
      if (inBand && was === undefined) unknown = true;
      return false;
    };
    if (c.above !== undefined) {
      const held = limit("above", value > c.above, value > c.above - c.hysteresis);
      if (held) return held;
    }
    if (c.below !== undefined) {
      const held = limit("below", value < c.below, value < c.below + c.hysteresis);
      if (held) return held;
    }
  }
  return unknown ? undefined : false;
}

// `source` is a sample, or the link status in the form of one (which also has a `reason`).
function render(text, source, point, device) {
  const vars = {
    point,
    value: typeof source.value === "string" ? source.value : JSON.stringify(source.value),
    unit: typeof source.unit === "string" ? source.unit : "",
    device,
    reason: source.reason,
  };
  return text.replace(/\{(point|value|unit|device|reason)\}/g, (m, key) => vars[key] ?? m);
}

// A duration in milliseconds, as the connectors read one (contract §3.3): "500ms", "30s", "1.5m",
// "1h", or in seconds without a unit, "30"; ms takes whole numbers only. A number, 30, is in
// seconds too. Undefined when it is none. [ \t-\r] is C's isspace(): \s and trim() would also take a
// non-breaking space, which the connectors refuse.
const DURATION = /^[ \t-\r]*(?:(\d+)[ \t-\r]*ms|(\d+(?:\.\d+)?)[ \t-\r]*([smh]?))[ \t-\r]*$/;
function durationOf(v) {
  if (typeof v === "number") return isFinite(v) && v >= 0 ? v * 1000 : undefined;
  const m = typeof v === "string" ? v.match(DURATION) : null;
  if (!m) return undefined;
  return m[1] !== undefined ? Number(m[1]) : Number(m[2]) * { s: 1000, m: 60000, h: 3600000 }[m[3] || "s"];
}

// The usable alarms a `meta` table declares, deduplicated by type (the first declaration wins).
// `defaults` has the type, text, (parsed) when, after and repeat_after of a declaration that
// leaves them out.
function alarmsOf(meta, defaults) {
  const out = [];
  for (const entry of listOf(meta?.alarm)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const type = entry.type === undefined ? defaults.type : entry.type;
    const severity = entry.severity === undefined ? "major" : entry.severity;
    const when = entry.when === undefined ? defaults.when : conditionOf(entry.when);
    if (!isTopicLevel(type) || !SEVERITIES.includes(severity) || !when) continue;
    const after = durationOf(entry.after ?? defaults.after);
    const repeatAfter = durationOf(entry.repeat_after ?? defaults.repeat_after);
    const repeatMax = durationOf(entry.repeat_max ?? "24h");
    if (after === undefined || repeatAfter === undefined || repeatMax === undefined) continue;
    if (out.some((a) => a.type === type)) continue;
    const text = typeof entry.text === "string" ? entry.text : defaults.text;
    out.push({ type, severity, text, when, after, repeatAfter, repeatMax });
  }
  return out;
}

function clearMessage(topic) {
  return { topic, payload: "", mqtt: { retain: true, qos: 1 } };
}

function raiseMessage(topic, payload) {
  return { topic, payload: JSON.stringify(payload), mqtt: { retain: true, qos: 1 } };
}

// When an alarm whose condition holds since `since` may be raised, and the gap to keep after that
// raise. `known` has the last raise and clear, and the gap that followed that raise.
function raisePlan(alarm, known, since) {
  const due = since + alarm.after;
  const longest = Math.max(alarm.repeatAfter, alarm.repeatMax);
  const startOver = known.raised === undefined || since - known.cleared >= known.gap;
  return startOver
    ? { due, gap: alarm.repeatAfter }
    : { due: Math.max(due, known.raised + known.gap), gap: Math.min(known.gap * 2, longest) };
}

// Prune a declared alarm: clear it unless it is known to be clear, and keep it as cleared with no
// owner, so the next point to declare the type starts from what was published rather than from
// the retained record, which has not caught up with that clear yet.
function prune(state, type, topic, out) {
  if (knownState(state[type].active) !== false) out.push(clearMessage(topic));
  state[type] = { active: false };
}

function onSample(parts, sample, now, context) {
  const device = parts[2];
  const protocol = parts[4];
  const point = typeof sample.point === "string" && sample.point ? sample.point : parts[6];
  const alarms = alarmsOf(sample.meta, {
    type: `${point}_alarm`,
    text: "{point} is {value}",
    when: { equals: [true], hysteresis: 0 },
    after: "0",
    repeat_after: "0",
  });
  // Only a sample that describes the point says which alarms it declares: one without `access` or
  // `meta` (from a connector outside the SDKs, which always echo `access`) says nothing.
  const describes = sample.access !== undefined || sample.meta !== undefined;
  const readable = sample.quality === "good" && sample.value !== undefined;
  return applyAlarms({ device, protocol, point }, alarms, sample, describes, readable, now, context);
}

// Raise, hold or clear the `alarms` that `point` (LINK: the device's connection) declares, from
// the value of `source`. `describes`: the source is the authority on which alarms are declared, so
// one declared before and no longer is cleared. `readable`: it has a value to evaluate.
function applyAlarms({ device, protocol, point }, alarms, source, describes, readable, now, context) {
  const alarmTopic = (type) => `te/device/${device}///a/${type}`;
  const key = `alarms:${device}`;
  const state = context.script.get(key) || {};
  const owns = (known) => known.point === point && known.protocol === protocol;
  // Most points declare no alarm: leave the state alone for them.
  if (!alarms.length && !Object.values(state).some(owns)) return [];
  const out = [];

  if (describes) {
    for (const [type, known] of Object.entries(state)) {
      if (!owns(known) || alarms.some((a) => a.type === type)) continue;
      prune(state, type, alarmTopic(type), out);
    }
  }

  for (const alarm of alarms) {
    const topic = alarmTopic(alarm.type);
    const known = state[alarm.type];
    // Another point declared this type on the device first: it keeps the alarm.
    if (known && known.point !== undefined && !owns(known)) continue;
    // Unknown means this flow has neither published nor pruned the alarm since it started (a
    // pruned alarm is kept as cleared), so the retained record cannot be behind it yet.
    let was = knownState(known?.active);
    if (was === undefined) was = retainedState(context, topic);
    const next = { ...known, point, protocol };
    if (was !== undefined) next.active = was;
    // While the alarm waits to be raised, its condition holds although the alarm does not stand.
    const pending = was ? undefined : known?.pending;
    delete next.pending;
    const holds = readable ? evaluate(alarm.when, source.value, pending ? pending.by : was) : undefined;
    if (holds === undefined) {
      if (pending) next.pending = pending;
    } else if (!holds) {
      // Published on a change, and when the state was unknown: this reading settles it.
      if (was !== false) out.push(clearMessage(topic));
      if (was) next.cleared = now;
      next.active = false;
    } else if (was) {
      next.active = holds;
    } else {
      const since = pending ? pending.since : now;
      const payload = {
        severity: alarm.severity,
        text: render(alarm.text, source, point, device),
        time: pending ? pending.payload.time : source.ts,
      };
      const { due, gap } = raisePlan(alarm, next, since);
      if (due <= now) {
        out.push(raiseMessage(topic, payload));
        Object.assign(next, { active: holds, raised: now, gap });
      } else {
        // The alarm is raised later, so it has to say when its condition began.
        payload.time ??= new Date(since).toISOString();
        next.pending = { since, by: holds, due, gap, payload };
        context.script.set("pending", { ...context.script.get("pending"), [device]: true });
      }
    }
    state[alarm.type] = next;
  }

  context.script.set(key, state);
  return out;
}

// Raise the alarms whose waiting time is over.
function raiseDue(now, context) {
  const devices = context.script.get("pending") || {};
  const waiting = {};
  const out = [];
  for (const device of Object.keys(devices)) {
    const key = `alarms:${device}`;
    const state = context.script.get(key) || {};
    let changed = false;
    for (const [type, known] of Object.entries(state)) {
      const pending = known.pending;
      if (!pending) continue;
      const topic = `te/device/${device}///a/${type}`;
      // The broker's retained alarm may have come after the reading: it stands already.
      const stands = knownState(known.active) === undefined && retainedState(context, topic);
      if (!stands && pending.due > now) {
        waiting[device] = true;
        continue;
      }
      if (!stands) {
        out.push(raiseMessage(topic, pending.payload));
        Object.assign(known, { raised: now, gap: pending.gap });
      }
      known.active = pending.by;
      delete known.pending;
      changed = true;
    }
    if (changed) context.script.set(key, state);
  }
  if (Object.keys(devices).length) context.script.set("pending", waiting);
  return out;
}

// The link status lists the device's configured points (contract §8) and is republished on every
// configuration change, so an alarm declared by a point missing from it belongs to a removed
// point. A status without a list is from a connector that does not report one: nothing is known.
function pruneRemovedPoints(parts, status, context) {
  if (!Array.isArray(status.points)) return [];
  const device = parts[2];
  const protocol = parts[4];
  const listed = new Set(status.points.filter((p) => typeof p === "string"));
  const key = `alarms:${device}`;
  const state = context.script.get(key) || {};
  const out = [];
  for (const [type, known] of Object.entries(state)) {
    if (known.point === undefined || known.point === LINK) continue;
    if (known.protocol !== protocol || listed.has(known.point)) continue;
    prune(state, type, `te/device/${device}///a/${type}`, out);
  }
  context.script.set(key, state);
  return out;
}

// The alarms a device declares on its own connection, evaluated on the link status.
function connectionAlarms(device, protocol, status, now, context) {
  const reason = typeof status.reason === "string" ? status.reason : "";
  const alarms = alarmsOf(status.meta, {
    type: "link_alarm",
    text: reason ? "Connection to {device} is {value}: {reason}" : "Connection to {device} is {value}",
    when: { not_equals: ["connected"], hysteresis: 0 },
    after: "1m",
    repeat_after: "10m",
  });
  // `since` is optional; without it thin-edge.io stamps the alarm.
  const source = { value: status.status, reason, ts: status.since };
  // A status that lists the points comes from a connector that also echoes the device's meta.
  const describes = status.meta !== undefined || Array.isArray(status.points);
  const readable = typeof status.status === "string";
  return applyAlarms({ device, protocol, point: LINK }, alarms, source, describes, readable, now, context);
}

function onLinkStatus(parts, status, now, context) {
  const device = parts[2];
  const protocol = parts[4];
  const out = pruneRemovedPoints(parts, status, context);
  if (device === "main" || context.script.get(`registered:${device}`)) {
    return out.concat(connectionAlarms(device, protocol, status, now, context));
  }
  const held = context.script.get(`held:${device}`) || {};
  held[protocol] = status;
  context.script.set(`held:${device}`, held);
  return out;
}

// A device's registration (te/device/<device>//): from now on its connection alarms may be
// published, starting with those of the link statuses that came before it. An empty payload is a
// deregistration.
function onRegistration(device, registered, now, context) {
  context.script.set(`registered:${device}`, registered);
  if (!registered) return [];
  const held = context.script.get(`held:${device}`) || {};
  context.script.set(`held:${device}`, {});
  return Object.entries(held).flatMap(([protocol, status]) =>
    connectionAlarms(device, protocol, status, now, context)
  );
}

export function onInterval(time, context) {
  return raiseDue(time.getTime(), context);
}

export function onMessage(message, context) {
  const now = message.time.getTime();
  const parts = message.topic.split("/");
  if (parts.length === 5 && parts[3] === "" && parts[4] === "") {
    return onRegistration(parts[2], message.payload.length > 0, now, context);
  }
  let payload;
  try {
    payload = JSON.parse(decoder.decode(message.payload));
  } catch (_e) {
    return [];
  }
  if (!payload || typeof payload !== "object") return [];
  if (parts[3] === "ot" && parts[5] === "sample") return onSample(parts, payload, now, context);
  if (parts[3] === "ot" && parts[5] === "status") return onLinkStatus(parts, payload, now, context);
  return [];
}
