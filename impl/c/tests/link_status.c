/* The link status message (contract §8) and what puts it out: `since` is when
 * the status began and survives a republish, for a reload as for a broker that
 * lost its retained messages, and every status but `connected` has a `reason`.
 * Drives the runtime's own connect, read-failure and reload paths, with MQTT
 * publishes captured instead of sent (no broker needed). */
#include <stdio.h>
#include <mosquitto.h>

static int test_publish(struct mosquitto *mosq, int *mid, const char *topic, int len,
                        const void *payload, int qos, bool retain);

#define mosquitto_publish test_publish
#include "../sdk/src/runtime.c"
#undef mosquitto_publish

static int failures;

#define CHECK(cond, ...)                                                       \
    do {                                                                       \
        if (!(cond)) {                                                         \
            failures++;                                                        \
            printf("FAIL %s:%d: ", __FILE__, __LINE__);                        \
            printf(__VA_ARGS__);                                               \
            printf("\n");                                                      \
        }                                                                      \
    } while (0)

/* The link statuses published since the last reset, and the last one. */
static int published;
static char status[32], since[64], reason[256];

static int test_publish(struct mosquitto *mosq, int *mid, const char *topic, int len,
                        const void *payload, int qos, bool retain) {
    (void)mosq, (void)mid, (void)len, (void)qos, (void)retain;
    if (!strstr(topic, "/status/link"))
        return MOSQ_ERR_SUCCESS;
    published++;
    cJSON *doc = cJSON_Parse(payload);
    const char *v = cJSON_GetStringValue(cJSON_GetObjectItem(doc, "status"));
    snprintf(status, sizeof status, "%s", v ? v : "");
    v = cJSON_GetStringValue(cJSON_GetObjectItem(doc, "since"));
    snprintf(since, sizeof since, "%s", v ? v : "");
    v = cJSON_GetStringValue(cJSON_GetObjectItem(doc, "reason"));
    snprintf(reason, sizeof reason, "%s", v ? v : "");
    cJSON_Delete(doc);
    return MOSQ_ERR_SUCCESS;
}

static bool reachable = true;

static int fake_configure(tdot_connector_t *self, tdot_config_t *cfg, char *err,
                          size_t len) {
    (void)self, (void)cfg, (void)err, (void)len;
    return 0;
}

static int fake_connect(tdot_connector_t *self, tdot_device_t *dev, char *err, size_t len) {
    (void)self, (void)dev;
    if (!reachable)
        snprintf(err, len, "refused");
    return reachable ? 0 : -1;
}

static void fake_disconnect(tdot_connector_t *self, tdot_device_t *dev) {
    (void)self, (void)dev;
}

static tdot_config_t *load(const char *points) {
    char path[] = "/tmp/tdot-link-status-XXXXXX";
    int fd = mkstemp(path);
    FILE *f = fd < 0 ? NULL : fdopen(fd, "w");
    if (!f) {
        perror("mkstemp");
        exit(1);
    }
    fprintf(f, "[connector]\nprotocol = \"fake\"\n[[device]]\nname = \"d\"\n"
               "protocol_address = {}\n%s", points);
    fclose(f);
    char err[256] = "";
    tdot_config_t *cfg = tdot_config_load(path, err, sizeof err);
    unlink(path);
    if (!cfg) {
        printf("FAIL: config: %s\n", err);
        exit(1);
    }
    return cfg;
}

#define POLLED "[[device.point]]\nid = \"p\"\ndatatype = \"uint16\"\naddress = {}\n"

static void wait_ms(int ms) {
    struct timespec ts = {.tv_nsec = ms * 1000000L};
    nanosleep(&ts, NULL);
}

static void test_since_and_reason(tdot_connector_t *conn) {
    rt_t rt = {.conn = conn, .output = TDOT_OUTPUT_MQTT, .cfg = load(POLLED)};
    tdot_device_t *dev = &rt.cfg->devices[0];
    char began[64];

    published = 0;
    connect_device(&rt, dev, true);
    CHECK(published == 1 && !strcmp(status, "connected") && since[0] && !reason[0],
          "connected, with since and no reason: %s %s '%s'", status, since, reason);
    snprintf(began, sizeof began, "%s", since);

    /* The broker lost its retained messages. */
    wait_ms(5);
    publish_link_status(&rt, dev);
    CHECK(!strcmp(since, began), "a republish keeps since: %s, was %s", since, began);

    /* A reload reconnects the device, which comes back with the same status. */
    commit_config(&rt, load(POLLED));
    dev = &rt.cfg->devices[0];
    CHECK(published == 3 && !strcmp(status, "connected") && !strcmp(since, began),
          "a reload keeps since: %d %s %s, was %s", published, status, since, began);

    /* A read fails at the transport. */
    poll_pass_t pass = {0};
    tdot_sample_t s;
    tdot_sample_init(&s);
    tdot_sample_bad(&s, "connection reset");
    take_reading(&rt, dev, &dev->points[0], &s, -1, tdot_mono(), tdot_now_ms(), &pass);
    finish_pass(&rt, dev, &pass, 1, tdot_mono());
    CHECK(!strcmp(status, "degraded") && !strcmp(reason, "connection reset") &&
              strcmp(since, began) > 0,
          "degraded says why, since now: %s %s '%s'", status, since, reason);

    /* The reconnect succeeds, and nothing has been read yet. */
    connect_device(&rt, dev, false);
    publish_link_status(&rt, dev);
    CHECK(!strcmp(status, "degraded") && !strcmp(reason, "connection reset"),
          "still degraded, still for a reason: %s '%s'", status, reason);

    wait_ms(5);
    snprintf(began, sizeof began, "%s", since);
    reachable = false;
    connect_device(&rt, dev, false);
    CHECK(!strcmp(status, "disconnected") && !strcmp(reason, "refused") &&
              strcmp(since, began) > 0,
          "disconnected says why, since now: %s %s '%s'", status, since, reason);
    reachable = true;
    tdot_config_free(rt.cfg);
}

int main(void) {
    tdot_connector_t conn = {.protocol = "fake",
                             .configure = fake_configure,
                             .connect_device = fake_connect,
                             .disconnect_device = fake_disconnect};
    test_since_and_reason(&conn);
    if (failures) {
        printf("%d failure(s)\n", failures);
        return 1;
    }
    printf("link-status: all checks passed\n");
    return 0;
}
