//! The link status of a connect or reconnect that `operation_timeout` cuts off (contract §8.1):
//! the attempt failed, so it publishes `disconnected` with the reason, as an attempt the module
//! reports as failed does. A module that connects its devices one at a time (`begin_connect`) has
//! the timeout bound each of them, so one that cannot be reached leaves the others' statuses
//! alone; for the others it covers the connect of every device, so each gets a status from it.

use async_trait::async_trait;
use ot_conformance::broker::BrokerHandle;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tedge_dot_sdk::{
    Capabilities, ConfigError, Connector, ConnectorConfig, ConnectorError, DataType, DeviceId,
    LinkReport, LinkStatus, Mode, PointRef, Quality, Sample, Value,
};
use tokio::sync::{oneshot, Notify};

/// The devices' state, which a test changes while the connector runs.
#[derive(Default)]
struct Plant {
    /// Devices that cannot be reached: an attempt to connect one never returns.
    unreachable: HashSet<String>,
    /// Devices with a working connection.
    connected: HashSet<String>,
    /// Attempts made to reconnect, through `reconnect` or the full connect standing in for it.
    reconnects: usize,
}

struct Mock {
    plant: Arc<Mutex<Plant>>,
    devices: Vec<String>,
    /// Implement `begin_connect` and `reconnect`; otherwise the runtime connects all the devices
    /// with `connect`.
    per_device: bool,
    started: bool,
}

impl Mock {
    async fn attach(&self, device: &str) -> LinkReport {
        let unreachable = {
            let mut plant = self.plant.lock().unwrap();
            plant.connected.remove(device);
            plant.unreachable.contains(device)
        };
        if unreachable {
            std::future::pending::<()>().await;
        }
        self.plant.lock().unwrap().connected.insert(device.to_string());
        LinkReport {
            info: Some(serde_json::json!({ "address": device })),
            ..LinkReport::new(device.to_string(), LinkStatus::Connected, None)
        }
    }
}

#[async_trait]
impl Connector for Mock {
    fn configure(&mut self, config: &ConnectorConfig) -> Result<(), ConfigError> {
        self.devices = config.devices.iter().map(|d| d.name.clone()).collect();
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

    async fn begin_connect(&mut self) -> Result<(), ConnectorError> {
        if !self.per_device {
            return Err(ConnectorError::Unsupported("begin_connect".into()));
        }
        Ok(())
    }

    async fn connect(&mut self) -> Result<Vec<LinkReport>, ConnectorError> {
        if std::mem::replace(&mut self.started, true) {
            self.plant.lock().unwrap().reconnects += 1;
        }
        let mut reports = Vec::new();
        for device in &self.devices {
            reports.push(self.attach(device).await);
        }
        Ok(reports)
    }

    async fn reconnect(&mut self, device: &DeviceId) -> Result<LinkReport, ConnectorError> {
        if !self.per_device {
            return Err(ConnectorError::Unsupported("reconnect".into()));
        }
        self.plant.lock().unwrap().reconnects += 1;
        Ok(self.attach(device).await)
    }

    async fn read_points(&mut self, device: &DeviceId, points: &[PointRef]) -> Result<Vec<Sample>, ConnectorError> {
        if !self.plant.lock().unwrap().connected.contains(device) {
            return Err(ConnectorError::Transport("not connected".into()));
        }
        Ok(points
            .iter()
            .map(|p| Sample {
                ts: time::OffsetDateTime::now_utc(),
                device: device.clone(),
                protocol: "bench",
                point: p.id.clone(),
                mode: Mode::Typed,
                datatype: Some(DataType::Float64),
                raw: 1f64.to_be_bytes().to_vec(),
                value: Some(Value::Number(1.0)),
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

    async fn disconnect(&mut self) -> Result<(), ConnectorError> {
        self.plant.lock().unwrap().connected.clear();
        Ok(())
    }
}

fn config_text(port: u16, protocol: &str, devices: &[&str], address: &str, point: &str) -> String {
    let mut text = format!(
        "[connector]\nprotocol = \"{protocol}\"\npoll_interval = \"200ms\"\noperation_timeout = \"300ms\"\n\
         [mqtt]\nhost = \"127.0.0.1\"\nport = {port}\n"
    );
    for device in devices {
        text += &format!(
            "[[device]]\nname = \"{device}\"\nprotocol_address = {address}\n\
             [[device.point]]\nid = \"p\"\ndatatype = \"float64\"\naddress = {point}\n"
        );
    }
    text
}

/// A connector running against the harness's broker.
struct Running {
    broker: BrokerHandle,
    path: PathBuf,
    reload: Arc<Notify>,
    stop: oneshot::Sender<()>,
    task: tokio::task::JoinHandle<()>,
}

impl Running {
    async fn start(name: &str, connector: Box<dyn Connector>, text: impl Fn(u16) -> String) -> Running {
        let broker = BrokerHandle::start().await.unwrap();
        let text = text(broker.port());
        let path = std::env::temp_dir().join(format!("link-timeout-{name}-{}.toml", std::process::id()));
        std::fs::write(&path, &text).unwrap();
        let config = tedge_dot_sdk::resolve_config(&text, std::path::Path::new(".")).unwrap();
        let reload = Arc::new(Notify::new());
        let (stop, stopped) = oneshot::channel::<()>();
        let run = tedge_dot_sdk::runtime::run_until_reloadable(
            connector,
            config,
            path.clone(),
            async {
                let _ = stopped.await;
            },
            tedge_dot_sdk::runtime::Progress::new(),
            reload.clone(),
        );
        let task = tokio::spawn(async move {
            run.await.unwrap();
        });
        Running { broker, path, reload, stop, task }
    }

    /// Every link status published for `device` so far, in order.
    fn links(&self, device: &str) -> Vec<serde_json::Value> {
        self.broker
            .records_from(0)
            .iter()
            .filter(|r| {
                r.topic.starts_with(&format!("te/device/{device}/ot/")) && r.topic.ends_with("/status/link")
            })
            .filter_map(|r| r.json().ok())
            .collect()
    }

    fn statuses(&self, device: &str) -> Vec<String> {
        self.links(device)
            .iter()
            .map(|l| l["status"].as_str().unwrap().to_string())
            .collect()
    }

    /// Wait until `device` has published `count` statuses.
    async fn wait_links(&self, device: &str, count: usize) {
        until(&format!("link status {count} of {device}"), || self.links(device).len() >= count).await;
    }

    async fn stop(self) {
        let _ = self.stop.send(());
        tokio::time::timeout(Duration::from_secs(15), self.task).await.unwrap().unwrap();
        let _ = std::fs::remove_file(&self.path);
    }
}

async fn until(what: &str, done: impl Fn() -> bool) {
    tokio::time::timeout(Duration::from_secs(15), async {
        while !done() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("timed out waiting for {what}"));
}

fn mock(unreachable: &[&str], per_device: bool) -> (Arc<Mutex<Plant>>, Box<dyn Connector>) {
    let plant = Arc::new(Mutex::new(Plant {
        unreachable: unreachable.iter().map(|d| d.to_string()).collect(),
        ..Plant::default()
    }));
    let connector = Mock { plant: plant.clone(), devices: vec![], per_device, started: false };
    (plant, Box::new(connector))
}

fn assert_timed_out(link: &serde_json::Value, what: &str) {
    assert_eq!(link["status"], "disconnected", "{link}");
    let reason = link["reason"].as_str().unwrap_or_default();
    assert!(reason.contains(&format!("{what} did not return within")), "{link}");
}

/// A device that cannot be reached costs the others nothing but its own timeout: they are
/// connected, and never `disconnected`, at startup and after a reload that adds one.
#[tokio::test]
async fn an_unreachable_device_leaves_the_others_connected() {
    let (_plant, connector) = mock(&["b", "c"], true);
    let running = Running::start("each", connector, |port| {
        config_text(port, "bench", &["b", "a"], "{}", "{}")
    })
    .await;
    running.wait_links("a", 1).await;
    assert_eq!(running.statuses("b"), ["disconnected"]);
    assert_timed_out(&running.links("b")[0], "connect");

    let text = config_text(running.broker.port(), "bench", &["c", "b", "a"], "{}", "{}");
    std::fs::write(&running.path, text).unwrap();
    running.reload.notify_one();
    running.wait_links("a", 2).await;
    assert_timed_out(&running.links("c")[0], "connect");
    // Nothing is read of a device whose connect failed.
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(running.statuses("a"), ["connected", "connected"]);
    let a = running.links("a");
    assert_eq!(a[0]["since"], a[1]["since"], "the same status, published again by the reload");
    assert_eq!(running.statuses("c"), ["disconnected"]);
    let sampled = |device: &str| {
        let topic = format!("te/device/{device}/ot/bench/sample/p");
        running.broker.records_from(0).iter().any(|r| r.topic == topic)
    };
    assert!(sampled("a"));
    assert!(!sampled("b") && !sampled("c"), "a device waiting for its reconnect is not read");
    running.stop().await;
}

/// A module that can only connect its devices together: one unreachable device uses up the
/// timeout they share, so each gets a status from it, and the reachable one recovers on its own
/// once the module can connect again.
#[tokio::test]
async fn a_timed_out_connect_of_all_devices_reports_every_one() {
    let (plant, connector) = mock(&["b"], false);
    let running = Running::start("initial", connector, |port| {
        config_text(port, "bench", &["b", "a"], "{}", "{}")
    })
    .await;
    running.wait_links("a", 1).await;
    running.wait_links("b", 1).await;
    assert_timed_out(&running.links("a")[0], "connect");
    assert_timed_out(&running.links("b")[0], "connect");
    plant.lock().unwrap().unreachable.clear();
    running.wait_links("a", 2).await;
    running.wait_links("b", 2).await;
    assert_eq!(running.statuses("a"), ["disconnected", "connected"]);
    assert_eq!(running.statuses("b"), ["disconnected", "connected"]);
    running.stop().await;
}

async fn check_reconnect(name: &str, per_device: bool) {
    let (plant, connector) = mock(&[], per_device);
    let running =
        Running::start(name, connector, |port| config_text(port, "bench", &["a"], "{}", "{}")).await;
    running.wait_links("a", 1).await;
    {
        let mut plant = plant.lock().unwrap();
        plant.unreachable.insert("a".into());
        plant.connected.clear();
    }
    // The second attempt times out too, and must not publish the status again; the third
    // reaches the device.
    until("the second attempt", || plant.lock().unwrap().reconnects == 2).await;
    tokio::time::sleep(Duration::from_millis(600)).await;
    plant.lock().unwrap().unreachable.clear();
    until("the recovery", || running.statuses("a").last().is_some_and(|s| s == "connected")).await;
    assert_eq!(running.statuses("a"), ["connected", "degraded", "disconnected", "connected"]);
    let down = &running.links("a")[2];
    assert_timed_out(down, if per_device { "reconnect" } else { "connect" });
    let links = running.links("a");
    for pair in links.windows(2) {
        assert!(pair[0]["since"].as_str().unwrap() < pair[1]["since"].as_str().unwrap(), "{links:?}");
    }
    assert!(!links[1]["reason"].as_str().unwrap().is_empty(), "degraded says why: {}", links[1]);
    assert_eq!(down["info"], running.links("a")[0]["info"], "the device descriptor is kept");
    running.stop().await;
}

#[tokio::test]
async fn a_timed_out_reconnect_reports_disconnected_once() {
    check_reconnect("reconnect", true).await;
}

#[tokio::test]
async fn a_timed_out_full_connect_fallback_reports_disconnected_once() {
    check_reconnect("fallback", false).await;
}

/// A reload reconnects every device, so one that times out leaves none of them connected; a
/// device the reload added gets its first status from it.
#[tokio::test]
async fn a_timed_out_connect_after_a_reload_reports_every_device() {
    let (plant, connector) = mock(&[], true);
    let running =
        Running::start("reload", connector, |port| config_text(port, "bench", &["a"], "{}", "{}")).await;
    running.wait_links("a", 1).await;
    plant.lock().unwrap().unreachable.extend(["a".to_string(), "b".to_string()]);
    let text = config_text(running.broker.port(), "bench", &["a", "b"], "{}", "{}");
    std::fs::write(&running.path, text).unwrap();
    running.reload.notify_one();
    running.wait_links("a", 2).await;
    running.wait_links("b", 1).await;
    assert_eq!(running.statuses("a"), ["connected", "disconnected"]);
    assert_eq!(running.statuses("b"), ["disconnected"]);
    assert_timed_out(&running.links("a")[1], "connect");
    assert_timed_out(&running.links("b")[0], "connect");
    running.stop().await;
}

/// The same with the OPC UA module, whose own connect timeout (15 s by default) is longer than
/// the runtime's: a server that accepts the connection and answers nothing.
#[cfg(feature = "opcua")]
#[tokio::test]
async fn an_opcua_server_that_never_answers_is_disconnected() {
    let silent = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("{{ endpoint = \"opc.tcp://{}\" }}", silent.local_addr().unwrap());
    let connector = Box::new(connector_opcua::OpcuaConnector::default());
    let running = Running::start("opcua", connector, |port| {
        config_text(port, "opcua", &["a", "b", "c"], &address, "{ node_id = \"i=2258\" }")
    })
    .await;
    for device in ["a", "b", "c"] {
        running.wait_links(device, 1).await;
        assert_timed_out(&running.links(device)[0], "connect");
    }
    running.stop().await;
}
