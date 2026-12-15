//! The link model on a lost connection (contract §8.1) under the real SDK runtime and the
//! harness's broker, as the C runtime's `link-model` test checks it (impl/c/tests/link_model.c):
//! a read that fails at the transport publishes its points bad and takes a connected device to
//! `degraded` -- never `disconnected`, which means a connect failed -- and the device is not read
//! again until its reconnect is due. A reconnect that succeeds does not publish `connected`: only
//! a healthy read does, and until then the backoff keeps doubling, so a device whose connects
//! succeed but whose reads fail does not flap.
//!
//! Reads 2 and 3 fail at the transport, every reconnect succeeds, and the poll interval (500 ms)
//! is shorter than any backoff:
//!
//! ```text
//! 0.0  read 1 good                 connected (the initial connect)
//! 0.5  read 2 fails                degraded, reconnect due at 1.5
//! 1.5  reconnect, read 3 fails     still degraded, next attempt at 3.5
//! 3.5  reconnect, read 4 good      connected
//! ```
//!
//! A device with nothing to read (a write-only point) has no read to wait for: the reconnect
//! itself publishes `connected`.
//!
//! ```text
//! 0.0  the initial connect fails   disconnected, reconnect due at 1.0
//! 1.0  reconnect                   connected
//! 1.x  the module's check fails    degraded, reconnect due 1 s later
//! 2.x  reconnect                   connected
//! ```

use async_trait::async_trait;
use ot_conformance::broker::BrokerHandle;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tedge_dot_sdk::concurrency::InFlight;
use tedge_dot_sdk::{
    Capabilities, ConfigError, Connector, ConnectorConfig, ConnectorError, DataType, DeviceId,
    DeviceReader, LinkReport, LinkStatus, Mode, PointRef, Quality, Sample, Value,
};

/// What the module saw, in order: `("read", n, at)` and `("connect", 0, at)`.
#[derive(Default)]
struct Events {
    started: Mutex<Option<Instant>>,
    list: Mutex<Vec<(&'static str, usize, Duration)>>,
}

impl Events {
    fn push(&self, what: &'static str) -> usize {
        let started = *self.started.lock().unwrap().get_or_insert_with(Instant::now);
        let mut list = self.list.lock().unwrap();
        let n = list.iter().filter(|e| e.0 == what).count() + 1;
        list.push((what, n, started.elapsed()));
        n
    }

    fn at(&self, what: &str, n: usize) -> Option<Duration> {
        self.list.lock().unwrap().iter().find(|e| e.0 == what && e.1 == n).map(|e| e.2)
    }

    fn count(&self, what: &str) -> usize {
        self.list.lock().unwrap().iter().filter(|e| e.0 == what).count()
    }
}

fn read(events: &Events, points: &[PointRef]) -> Result<Vec<Sample>, ConnectorError> {
    let n = events.push("read");
    if n == 2 || n == 3 {
        return Err(ConnectorError::Transport("connection reset".into()));
    }
    Ok(points
        .iter()
        .map(|p| Sample {
            ts: time::OffsetDateTime::now_utc(),
            device: "d".into(),
            protocol: "bench",
            point: p.id.clone(),
            mode: Mode::Typed,
            datatype: Some(DataType::Float64),
            raw: (n as f64).to_be_bytes().to_vec(),
            value: Some(Value::Number(n as f64)),
            raw_group: 1,
            quality: Quality::Good,
            unit: None,
            addr: serde_json::json!({}),
            seq: None,
            error: None,
            source_value: None,
            source_ts: None,
            replayed: false,
        })
        .collect())
}

struct Mock {
    events: Arc<Events>,
    /// Hand out a reader, so the device is read from a task of its own (§5.6).
    workers: bool,
    /// Refuse the first connect.
    refuse_first: bool,
}

impl Mock {
    fn attach(&self, device: &str) -> LinkReport {
        let n = self.events.push("connect");
        if self.refuse_first && n == 1 {
            return LinkReport::new(
                device.to_string(),
                LinkStatus::Disconnected,
                Some("connection refused".into()),
            );
        }
        LinkReport::new(device.to_string(), LinkStatus::Connected, None)
    }
}

struct MockReader(Arc<Events>);

#[async_trait]
impl DeviceReader for MockReader {
    async fn read_points(&self, points: &[PointRef], _: &InFlight) -> Result<Vec<Sample>, ConnectorError> {
        read(&self.0, points)
    }
}

#[async_trait]
impl Connector for Mock {
    fn configure(&mut self, _: &ConnectorConfig) -> Result<(), ConfigError> {
        Ok(())
    }

    fn capabilities(&self) -> Capabilities {
        Capabilities {
            protocol: "bench",
            version: "0",
            modes: vec![Mode::Typed],
            datatypes: vec![DataType::Float64],
            point_kinds: vec![],
            command_verbs: vec![],
            features: vec![],
            subscribe: false,
        }
    }

    async fn connect(&mut self) -> Result<Vec<LinkReport>, ConnectorError> {
        Ok(vec![self.attach("d")])
    }

    async fn reconnect(&mut self, device: &DeviceId) -> Result<LinkReport, ConnectorError> {
        Ok(self.attach(device))
    }

    fn reader(&self, _: &DeviceId) -> Option<Arc<dyn DeviceReader>> {
        self.workers.then(|| Arc::new(MockReader(self.events.clone())) as Arc<dyn DeviceReader>)
    }

    async fn read_points(&mut self, _: &DeviceId, points: &[PointRef]) -> Result<Vec<Sample>, ConnectorError> {
        read(&self.events, points)
    }

    /// The connection is lost once, at the third check.
    async fn check_connection(&mut self, _: &DeviceId) -> Result<(), ConnectorError> {
        if self.events.push("check") == 3 {
            return Err(ConnectorError::Transport("connection lost".into()));
        }
        Ok(())
    }

    async fn disconnect(&mut self) -> Result<(), ConnectorError> {
        Ok(())
    }
}

/// The link statuses of device `d`, in order, without repeats.
fn changes(records: &[ot_conformance::broker::Record]) -> Vec<String> {
    let mut changes: Vec<String> = records
        .iter()
        .filter(|r| r.topic == "te/device/d/ot/bench/status/link")
        .filter_map(|r| r.json().ok())
        .filter_map(|j| j["status"].as_str().map(str::to_string))
        .collect();
    changes.dedup();
    changes
}

async fn check(workers: bool) {
    let name = if workers { "on a reader" } else { "in the loop" };
    let broker = BrokerHandle::start().await.unwrap();
    let text = format!(
        "[connector]\nprotocol = \"bench\"\npoll_interval = \"500ms\"\n\
         [mqtt]\nhost = \"127.0.0.1\"\nport = {}\n\
         [[device]]\nname = \"d\"\nprotocol_address = {{}}\n\
         [[device.point]]\nid = \"p\"\ndatatype = \"float64\"\naddress = {{}}\n",
        broker.port()
    );
    let config = tedge_dot_sdk::resolve_config(&text, std::path::Path::new(".")).unwrap();
    let events = Arc::new(Events::default());
    let mark = broker.mark();
    let (stop_tx, stop_rx) = tokio::sync::oneshot::channel::<()>();
    let run = tokio::spawn(tedge_dot_sdk::runtime::run_until(
        Box::new(Mock { events: events.clone(), workers, refuse_first: false }),
        config,
        std::env::temp_dir().join(format!("link-model-{workers}.toml")),
        async {
            let _ = stop_rx.await;
        },
    ));
    broker
        .wait_for(mark, Duration::from_secs(10), "the fourth read's sample", |r| {
            r.topic.ends_with("/sample/p")
                && r.json().is_ok_and(|j| j["value"] == serde_json::json!(4.0))
        })
        .await
        .unwrap_or_else(|e| panic!("{name}: {e}"));
    let _ = stop_tx.send(());
    let _ = tokio::time::timeout(Duration::from_secs(15), run).await;

    let records = broker.records_from(mark);
    assert_eq!(
        changes(&records),
        ["connected", "degraded", "connected"],
        "{name}: no `disconnected`, and no `connected` before a healthy read"
    );

    // Not read while the reconnect is pending, and the backoff doubled after a reconnect whose
    // read failed.
    let at = |what, n| events.at(what, n).unwrap_or_else(|| panic!("{name}: no {what} {n}"));
    assert_eq!(events.count("connect"), 3, "{name}: the connect and two reconnects");
    assert!(at("connect", 2) <= at("read", 3), "{name}: read 3 comes after the reconnect");
    assert!(
        at("read", 3) - at("read", 2) >= Duration::from_millis(900),
        "{name}: read 3 waited for the 1 s backoff: {:?}",
        at("read", 3) - at("read", 2)
    );
    assert!(at("connect", 3) <= at("read", 4), "{name}: read 4 comes after the second reconnect");
    assert!(
        at("read", 4) - at("read", 3) >= Duration::from_millis(1900),
        "{name}: the backoff doubled to 2 s: {:?}",
        at("read", 4) - at("read", 3)
    );

    // Each failed read published its point bad (§5.1).
    let bad = records
        .iter()
        .filter(|r| r.topic.ends_with("/sample/p"))
        .filter_map(|r| r.json().ok())
        .filter(|j| j["quality"] != "good")
        .count();
    assert_eq!(bad, 2, "{name}: the two failed reads are published bad");
}

#[tokio::test]
async fn a_lost_link_degrades_waits_for_its_reconnect_and_a_healthy_read() {
    check(false).await;
}

#[tokio::test]
async fn a_lost_link_degrades_waits_for_its_reconnect_and_a_healthy_read_on_a_reader() {
    check(true).await;
}

#[tokio::test]
async fn a_device_with_nothing_to_read_is_connected_once_it_reconnects() {
    let broker = BrokerHandle::start().await.unwrap();
    let text = format!(
        "[connector]\nprotocol = \"bench\"\npoll_interval = \"500ms\"\n\
         [mqtt]\nhost = \"127.0.0.1\"\nport = {}\n\
         [[device]]\nname = \"d\"\nprotocol_address = {{}}\n\
         [[device.point]]\nid = \"p\"\ndatatype = \"float64\"\naccess = \"write\"\naddress = {{}}\n",
        broker.port()
    );
    let config = tedge_dot_sdk::resolve_config(&text, std::path::Path::new(".")).unwrap();
    let events = Arc::new(Events::default());
    let mark = broker.mark();
    let (stop_tx, stop_rx) = tokio::sync::oneshot::channel::<()>();
    let run = tokio::spawn(tedge_dot_sdk::runtime::run_until(
        Box::new(Mock { events: events.clone(), workers: false, refuse_first: true }),
        config,
        std::env::temp_dir().join("link-model-unread.toml"),
        async {
            let _ = stop_rx.await;
        },
    ));
    tokio::time::sleep(Duration::from_millis(3500)).await;
    let _ = stop_tx.send(());
    let _ = tokio::time::timeout(Duration::from_secs(15), run).await;

    assert_eq!(changes(&broker.records_from(mark)), ["disconnected", "connected", "degraded", "connected"]);
    assert_eq!(events.count("read"), 0);
}
