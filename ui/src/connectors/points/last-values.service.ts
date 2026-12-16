import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { FetchClient, type IManagedObject } from '@c8y/client';
import {
  AlarmRealtimeService,
  EventRealtimeService,
  ManagedObjectRealtimeService,
  MeasurementRealtimeService,
  OperationRealtimeService,
} from '@c8y/ngx-components';
import { Subscription } from 'rxjs';

import type { Config } from '../../generated/config-builder';
import type { PointKind } from '../../shared/point-meta';
import {
  type DeviceData,
  type Request,
  alarmsRequest,
  childIdOf,
  childRequest,
  emptyData,
  eventsRequest,
  gatewaySerialRequest,
  hasLatestValues,
  latestFromManagedObject,
  latestFromMeasurements,
  managedObjectRequest,
  measurementsRequest,
  operationsRequest,
  serialOf,
  withAlarm,
  withEvent,
  withManagedObject,
  withMeasurement,
  withOperation,
} from '../../shared/last-values';

/** The realtime services the form provides for this service; the SDK provides them per feature. */
export const LAST_VALUES_PROVIDERS = [
  MeasurementRealtimeService,
  AlarmRealtimeService,
  EventRealtimeService,
  OperationRealtimeService,
  ManagedObjectRealtimeService,
];

/** How many devices the list reads at a time for their states. */
const STATES_AT_A_TIME = 6;

/**
 * The gateway registers a new device some seconds after it took the file: the seconds between the
 * tries to find it. After the last one, showing the device asks again.
 */
const REGISTERING = [2, 3, 5, 10, 20, 20];

/**
 * The last values of a connector file's devices, read from Cumulocity with last-values.ts
 * (design.md "Last values"), for the form that provides it. With a gateway, the shown device is
 * read in full (its managed object with latest values, else its recent measurements; its alarms,
 * events and method calls) and followed with realtime notifications until another device is
 * shown or the form closes. The other devices' managed objects are read once each, six at a time,
 * for the states the tabs and the list show. A device the gateway hasn't registered is asked for
 * again when it is shown, and a few times after an install. Nothing else polls, and nothing is
 * written.
 */
@Injectable()
export class LastValuesService {
  private readonly fetchClient = inject(FetchClient);
  private readonly measurementsRt = inject(MeasurementRealtimeService);
  private readonly alarmsRt = inject(AlarmRealtimeService);
  private readonly eventsRt = inject(EventRealtimeService);
  private readonly operationsRt = inject(OperationRealtimeService);
  private readonly objectsRt = inject(ManagedObjectRealtimeService);

  /** What each device's child sent, by device name; a device not read yet is absent. */
  readonly data = signal<ReadonlyMap<string, DeviceData>>(new Map());
  /** Whether each device's child exists, by device name: false is No device yet. */
  readonly known = signal<ReadonlyMap<string, boolean>>(new Map());
  /**
   * The kinds Cumulocity answered for in full, by device name: only for these, nothing in `data`
   * means there is nothing. A device that was never shown, isn't registered or couldn't be read has none.
   */
  readonly read = signal<ReadonlyMap<string, ReadonlySet<PointKind>>>(new Map());

  private gatewayId?: string;
  private serial?: Promise<string | undefined>;
  private readonly childIds = new Map<string, Promise<string | undefined>>();
  private readonly stateRead = new Set<string>();
  private shown?: string;
  /** The file's devices. */
  private names: readonly string[] = [];
  private registering?: ReturnType<typeof setTimeout>;
  private live = new Subscription();
  /** Counts the shown devices, so that a read for one shown before is dropped. */
  private showing = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.live.unsubscribe();
      clearTimeout(this.registering);
    });
  }

  /** What to read: the gateway, the file's device names and the shown device. Without a gateway, nothing. */
  watch(gateway: IManagedObject | undefined, names: readonly string[], shown: string | undefined): void {
    const id = gateway?.id === undefined || gateway.id === '' ? undefined : String(gateway.id);
    if (id !== this.gatewayId) {
      this.reset(id);
    }
    if (!id) {
      return;
    }
    this.names = names;
    if (shown !== this.shown) {
      this.show(shown);
    }
    void this.readStates(names.filter(n => n && n !== shown && !this.stateRead.has(n)));
  }

  /** The gateway took the file: its new devices are asked for until they are registered. */
  installed(tries: readonly number[] = REGISTERING): void {
    clearTimeout(this.registering);
    const [seconds, ...later] = tries;
    if (seconds === undefined) {
      return;
    }
    this.registering = setTimeout(() => {
      const missing = this.names.filter(n => this.known().get(n) === false);
      if (!missing.length) {
        return;
      }
      if (this.shown && missing.includes(this.shown)) {
        this.show(this.shown);
      }
      const others = missing.filter(n => n !== this.shown);
      others.forEach(n => this.childIds.delete(n));
      void this.readStates(others);
      this.installed(later);
    }, seconds * 1000);
  }

  private show(name: string | undefined): void {
    this.shown = name;
    this.live.unsubscribe();
    this.live = new Subscription();
    // Also without a device: what still loads for the last one must not subscribe any more.
    const showing = ++this.showing;
    if (name) {
      if (this.known().get(name) === false) {
        this.childIds.delete(name);
      }
      void this.follow(name, showing);
    }
  }

  private reset(gatewayId: string | undefined): void {
    this.live.unsubscribe();
    this.live = new Subscription();
    clearTimeout(this.registering);
    this.gatewayId = gatewayId;
    this.serial = undefined;
    this.childIds.clear();
    this.stateRead.clear();
    this.shown = undefined;
    this.showing++;
    this.data.set(new Map());
    this.known.set(new Map());
    this.read.set(new Map());
  }

  private async get(request: Request): Promise<{ status: number; body: unknown }> {
    const res = await this.fetchClient.fetch(request.path, { params: request.params, headers: { accept: 'application/json' } });
    const body = res.status === 200 ? await res.json() : undefined;
    return { status: res.status, body };
  }

  private gatewaySerial(): Promise<string | undefined> {
    const gatewayId = this.gatewayId;
    if (!this.serial && gatewayId) {
      this.serial = this.get(gatewaySerialRequest(gatewayId)).then(
        r => serialOf(r.body),
        () => undefined
      );
    }
    return this.serial ?? Promise.resolve(undefined);
  }

  /** The child's id; undefined when the gateway hasn't registered it (No device yet) or it cannot be read. */
  private childId(name: string): Promise<string | undefined> {
    let id = this.childIds.get(name);
    if (!id) {
      id = this.gatewaySerial().then(async serial => {
        if (!serial) {
          return undefined;
        }
        const r = await this.get(childRequest(serial, name));
        if (r.status === 404) {
          this.setKnown(name, false);
          return undefined;
        }
        const child = childIdOf(r.body);
        if (child) {
          this.setKnown(name, true);
        }
        return child;
      });
      id.catch(() => this.childIds.delete(name));
      this.childIds.set(name, id);
    }
    return id;
  }

  private setKnown(name: string, known: boolean): void {
    this.known.update(m => new Map(m).set(name, known));
  }

  private setRead(name: string, kinds: readonly PointKind[]): void {
    this.read.update(m => new Map(m).set(name, new Set(kinds)));
  }

  private update(name: string, change: (data: DeviceData) => DeviceData): void {
    this.data.update(m => new Map(m).set(name, change(m.get(name) ?? emptyData())));
  }

  /** The devices' managed objects, for their states, at most six at a time. */
  private async readStates(names: string[]): Promise<void> {
    names.forEach(n => this.stateRead.add(n));
    const gatewayId = this.gatewayId;
    const queue = [...names];
    const worker = async () => {
      for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
        try {
          const child = await this.childId(name);
          if (!child || gatewayId !== this.gatewayId) {
            continue;
          }
          const mo = (await this.get(managedObjectRequest(child))).body as Config | undefined;
          if (mo && gatewayId === this.gatewayId) {
            this.update(name, data => withManagedObject(data, mo));
          }
        } catch {
          this.stateRead.delete(name);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(STATES_AT_A_TIME, queue.length) }, worker));
  }

  /** The shown device: read in full, then followed with realtime notifications. */
  private async follow(name: string, showing: number): Promise<void> {
    const current = () => showing === this.showing;
    try {
      const child = await this.childId(name);
      if (!child || !current()) {
        return;
      }
      // What the user may not read, or Cumulocity failed to give, stays out of `read`.
      const read: PointKind[] = [];
      const answered = (request: Request, ...kinds: PointKind[]) =>
        this.get(request).then(r => {
          if (r.status === 200) {
            read.push(...kinds);
          }
          return r.body;
        });
      const [mo, alarms, events, operations] = await Promise.all([
        answered(managedObjectRequest(child), 'parameter').then(body => body as Config | undefined),
        answered(alarmsRequest(child), 'alarm').then(body => listOf(body, 'alarms')),
        answered(eventsRequest(child), 'event').then(body => listOf(body, 'events')),
        answered(operationsRequest(child), 'method').then(body => listOf(body, 'operations')),
      ]);
      let latest = mo ? latestFromManagedObject(mo) : new Map();
      if (!mo || !hasLatestValues(mo)) {
        // A tenant without latest values: the newest readings of the last minutes.
        latest = latestFromMeasurements(listOf(await answered(measurementsRequest(child, new Date()), 'measurement'), 'measurements'));
      } else {
        read.push('measurement');
      }
      if (!current()) {
        return;
      }
      this.update(name, () => ({ mo, latest, alarms, events, operations }));
      this.setRead(name, read);
      this.live.add(this.measurementsRt.onCreate$(child).subscribe(m => this.update(name, data => withMeasurement(data, m as Config))));
      this.live.add(this.alarmsRt.onAll$(child).subscribe(({ data: a }) => this.update(name, data => withAlarm(data, a as Config))));
      this.live.add(this.eventsRt.onAll$(child).subscribe(({ data: e }) => this.update(name, data => withEvent(data, e as Config))));
      this.live.add(this.operationsRt.onAll$(child).subscribe(({ data: o }) => this.update(name, data => withOperation(data, o as Config))));
      this.live.add(this.objectsRt.onUpdate$(child).subscribe(o => this.update(name, data => withManagedObject(data, o as Config))));
    } catch {
      // Not readable: the device shows no values; Reload or another device tries again.
      if (current()) {
        this.shown = undefined;
        this.setRead(name, []);
      }
    }
  }
}

function listOf(body: unknown, key: string): Config[] {
  const list = body && typeof body === 'object' ? (body as Record<string, unknown>)[key] : undefined;
  return Array.isArray(list) ? (list as Config[]) : [];
}
