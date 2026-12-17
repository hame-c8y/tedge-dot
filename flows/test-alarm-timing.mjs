// The delay (after) and the growing gap between repeats (repeat_after, repeat_max) of ot-alarm,
// stepped through a simulated clock: `tedge flows test` gives every message one processing time.
// Run by test-flows.sh, or on its own: node flows/test-alarm-timing.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("./ot-alarm/main.js", import.meta.url), "utf8");
const flow = await import(`data:text/javascript,${encodeURIComponent(source)}`);

const store = () => {
  const values = new Map();
  return { get: (k) => structuredClone(values.get(k) ?? null), set: (k, v) => values.set(k, structuredClone(v)) };
};

// A mapper with one device: `at(minute)` runs the interval each second up to then.
function mapper() {
  const context = { script: store(), mapper: store(), config: {} };
  const log = [];
  let now = 0;
  const record = (messages) => {
    for (const m of messages) log.push([now / 60000, m.payload ? "raise" : "clear", m.payload]);
  };
  const send = (topic, payload) =>
    record(flow.onMessage({ topic, payload: new TextEncoder().encode(payload), time: new Date(now) }, context));
  send("te/device/plc//", "{}");
  return {
    at(minute) {
      while (now < minute * 60000) {
        now += 1000;
        record(flow.onInterval(new Date(now), context));
      }
      return this;
    },
    link(status, alarm = {}) {
      send("te/device/plc/ot/opcua/status/link", JSON.stringify({ status, points: [], meta: { alarm } }));
      return this;
    },
    sample(value, alarm) {
      send("te/device/plc/ot/opcua/sample/p", JSON.stringify({ value, quality: "good", access: "read", meta: { alarm } }));
      return this;
    },
    retained(type, stands) {
      context.mapper.set(`ot-alarm-retained:te/device/plc///a/${type}`, stands);
      return this;
    },
    raises: () => log.filter((e) => e[1] === "raise").map((e) => e[0]),
    log,
  };
}

const tests = {
  "a permanently lost connection raises one alarm, after the delay, dated when it began"() {
    const m = mapper().link("connected").at(5).link("disconnected").at(7 * 24 * 60);
    assert.deepEqual(m.raises(), [6]);
    assert.equal(JSON.parse(m.log.at(-1)[2]).time, new Date(5 * 60000).toISOString());
  },
  "degraded turning into disconnected is one outage"() {
    const m = mapper().link("degraded").at(0.5).link("disconnected").at(60);
    assert.deepEqual(m.raises(), [1]);
    assert.match(m.log.at(-1)[2], /is disconnected/);
  },
  "a break in the condition restarts the delay"() {
    const m = mapper().link("disconnected", { after: "5m" }).at(4).link("connected", { after: "5m" });
    m.at(5).link("disconnected", { after: "5m" }).at(60);
    assert.deepEqual(m.raises(), [10]);
  },
  "a flapping connection raises with a doubling gap, up to repeat_max"() {
    const alarm = { after: "0", repeat_after: "10m", repeat_max: "1h" };
    const m = mapper();
    for (let t = 0; t < 300; t += 2) m.at(t).link("disconnected", alarm).at(t + 1).link("connected", alarm);
    // Down in every even minute. Gaps of 10, 20, 40, 60, 60, ... minutes.
    assert.deepEqual(m.raises(), [0, 10, 30, 70, 130, 190, 250]);
  },
  "a day of flapping with the defaults raises a handful of alarms"() {
    const m = mapper();
    for (let t = 0; t < 1440; t += 5) m.at(t).link("disconnected").at(t + 3).link("connected");
    assert.ok(m.raises().length <= 8, `${m.raises()}`);
    assert.ok(m.raises().length >= 5, `${m.raises()}`);
  },
  "a repeat held back is raised when the gap ends, if the connection is still lost"() {
    const alarm = { after: "0", repeat_after: "10m" };
    const m = mapper().link("disconnected", alarm).at(1).link("connected", alarm).at(2).link("disconnected", alarm).at(60);
    assert.deepEqual(m.raises(), [0, 10]);
  },
  "a connection that stayed up for the length of the gap starts over"() {
    const alarm = { after: "0", repeat_after: "10m" };
    const m = mapper().link("disconnected", alarm).at(1).link("connected", alarm);
    m.at(20).link("disconnected", alarm).at(21).link("connected", alarm).at(22).link("disconnected", alarm).at(60);
    assert.deepEqual(m.raises(), [0, 20, 30]);
  },
  "a duration without a unit is in seconds, with or without quotes"() {
    for (const after of ["90", 90, "1.5m", " 90 s ", "\t90\v\f s\r\n"]) {
      assert.deepEqual(mapper().link("disconnected", { after }).at(60).raises(), [1.5], JSON.stringify(after));
    }
    const alarm = { after: 0, repeat_after: "600", repeat_max: 1200 };
    const m = mapper();
    for (let t = 0; t < 60; t += 2) m.at(t).link("disconnected", alarm).at(t + 1).link("connected", alarm);
    assert.deepEqual(m.raises(), [0, 10, 30, 50]);
  },
  "what the connectors take for no duration skips the alarm"() {
    for (const bad of ["soon", "", "1h30m", "-5", -5, "1.5ms", ".5s", "5.", "1e3s", "10 sec", "10\u00a0s", "10s\u00a0", true, [10]]) {
      for (const key of ["after", "repeat_after", "repeat_max"]) {
        const m = mapper().link("disconnected", { after: "0", [key]: bad }).at(48 * 60);
        assert.deepEqual(m.log, [], `${key} = ${JSON.stringify(bad)}`);
      }
    }
  },
  "repeat_after = 0 raises every time"() {
    const alarm = { after: "0", repeat_after: "0" };
    const m = mapper();
    for (let t = 0; t < 5; t++) m.at(t).link("disconnected", alarm).link("connected", alarm);
    assert.deepEqual(m.raises(), [0, 1, 2, 3, 4]);
  },
  "a retained alarm that arrives during the delay is not raised again, and clears"() {
    const m = mapper().link("disconnected").retained("link_alarm", true).at(10).link("connected");
    assert.deepEqual(m.log.map((e) => e[1]), ["clear"]);
  },
  "no longer declared while it waits, it is not raised"() {
    const m = mapper().link("connected").link("disconnected").link("disconnected", false).at(10);
    assert.deepEqual(m.raises(), []);
  },
  "a point's alarm takes the delay too, and waits through its hysteresis band"() {
    const alarm = { after: "5m", when: { above: 70, hysteresis: 5 } };
    const m = mapper().sample(60, alarm).sample(75, alarm).at(3).sample(67, alarm).at(10);
    assert.deepEqual(m.raises(), [5]);
  },
  "a point's alarm has no delay and no gap unless it asks for them"() {
    const m = mapper();
    for (let t = 0; t < 3; t++) m.at(t).sample(true, {}).sample(false, {});
    assert.deepEqual(m.raises(), [0, 1, 2]);
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try {
    run();
    console.log(`ok   - alarm timing: ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL - alarm timing: ${name}\n       ${e.message}`);
  }
}
process.exit(failed ? 1 : 0);
