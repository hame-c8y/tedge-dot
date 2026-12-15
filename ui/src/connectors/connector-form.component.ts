import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import type { IManagedObject } from '@c8y/client';
import { CoreModule, ModalService, Status } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';

import { getAt, type Config } from '../generated/config-builder';
import { withNewDevice } from '../shared/add-device';
import type { FileCheckOptions } from '../shared/file-checks';
import { addPoint, addressSummary } from '../shared/form-model';
import { deviceTypeInForce, isGrouped } from '../shared/in-force';
import { type DeviceState, type LastValue, deviceState, emptyData, lastValuesOf } from '../shared/last-values';
import type { KnownLibrary, LibraryCatalog } from '../shared/libraries';
import { withBrowsedNode } from '../shared/namespace-match';
import { linkSecurity } from '../shared/opcua-security';
import { exportPointList } from '../shared/point-list';
import { type PointView, contextOf, deviceLine, lookupOf, pointView } from '../shared/point-views';
import { deviceRows, overridePoint, withoutPoints } from '../shared/points-model';
import { type FieldProblem } from '../shared/validation';
import { type AddDeviceResult, AddDeviceDrawerComponent, type GatewayFileChoice } from './drawers/add-device.drawer';
import { BrowseDrawerComponent } from './drawers/browse.drawer';
import { ConnectorSettingsDrawerComponent } from './drawers/connector-settings.drawer';
import { DeviceSettingsDrawerComponent } from './drawers/device-settings.drawer';
import { EditorDrawersService } from './drawers/editor-drawer';
import { FormState } from './form-parts';
import { type DeviceEntry, DeviceLineComponent, DeviceListComponent, DeviceTabsComponent } from './points/devices.component';
import { LAST_VALUES_PROVIDERS, LastValuesService } from './points/last-values.service';
import { PanelPlacement } from './points/panel-placement';
import { PointPanelComponent } from './points/point-panel.component';
import { PointsTableComponent, saveCsv } from './points/points-table.component';

/** From this many devices on, a list on the left replaces the tabs (design.md "Layout"). */
const LIST_FROM = 6;
let nextPanelId = 0;

/** A device added to another file of the gateway, or to a new file: the host opens that file. */
export type DeviceForFile = AddDeviceResult;

/**
 * The form view of a connector file, points first (design.md "Layout"): the devices as tabs or,
 * from six on, a list; the selected device's line; its points table with the open point's panel;
 * and Connector settings, Device settings and Add device in bottom drawers. A compact form shows
 * the list as a select and the panel in the table's place (design.md "Small screens"). It shows
 * `config` and emits each edit as a whole new configuration; the editor writes that into the
 * file's text.
 */
@Component({
  selector: 'tdot-connector-form',
  imports: [CoreModule, DeviceTabsComponent, DeviceListComponent, DeviceLineComponent, PointsTableComponent, PointPanelComponent],
  providers: [FormState, LastValuesService, ...LAST_VALUES_PROVIDERS],
  host: { class: 'd-block' },
  template: `
    <div class="d-flex a-i-center gap-8 m-b-8">
      @if (many()) {
        <strong>{{ devices().length }} {{ 'devices' | translate }}</strong>
      }
      <button type="button" class="btn btn-default btn-sm m-l-auto" (click)="openConnectorSettings()">
        <i c8yIcon="cog"></i> {{ 'Connector settings' | translate }}
        @if (connectorError()) {
          <i class="text-danger m-l-4" c8yIcon="exclamation-circle" role="img" [attr.aria-label]="'Has problems' | translate"></i>
        }
      </button>
    </div>

    @if (!devices().length) {
      <div class="text-center p-24">
        <p class="text-muted">{{ 'No devices yet' | translate }}</p>
        <button type="button" class="btn btn-primary" (click)="openAddDevice()"><i c8yIcon="plus-circle"></i> {{ 'Add device' | translate }}</button>
      </div>
    } @else {
      <div class="d-flex gap-16 a-i-start">
        @if (many() && !compact()) {
          <tdot-device-list class="flex-no-shrink" style="width: 260px; max-height: 75vh" [devices]="entries()" [selected]="selected()" (select)="selectDevice($event)" (add)="openAddDevice()" />
        }
        <div class="flex-grow min-width-0">
          @if (!many()) {
            <tdot-device-tabs [devices]="entries()" [selected]="selected()" [panelId]="devicePanelId" (select)="selectDevice($event)" (add)="openAddDevice()" />
          } @else if (compact()) {
            <div class="d-flex a-i-center gap-8">
              <div class="c8y-select-wrapper flex-grow min-width-0">
                <select class="form-control" [attr.aria-label]="'Device' | translate" (change)="selectDevice(+$any($event.target).value)">
                  @for (d of entries(); track d.index) {
                    <option [value]="d.index" [selected]="d.index === selected()">
                      {{ d.name || ('Device' | translate) + ' ' + (d.index + 1) }} ({{ d.points }}){{ d.error ? ' !' : '' }}
                    </option>
                  }
                </select>
              </div>
              <button type="button" class="btn btn-default btn-sm" (click)="openAddDevice()"><i c8yIcon="plus-circle"></i> {{ 'Add device' | translate }}</button>
            </div>
          }
          <!-- With tabs, the selected device's tab panel. -->
          <div
            [id]="devicePanelId"
            [attr.role]="many() ? null : 'tabpanel'"
            [attr.aria-labelledby]="many() ? null : devicePanelId + '-tab-' + selected()"
          >
            <tdot-device-line
              class="d-block m-t-8"
              [address]="line().address"
              [details]="line().details"
              [state]="deviceStates()?.get(selected())"
              [error]="deviceError()"
              (edit)="openDeviceSettings()"
            />
            <div class="d-flex gap-16 a-i-start">
              <!-- Beside the panel, or hidden while the panel takes its place, keeping its filters. -->
              <tdot-points-table
                class="min-width-0"
                [class.hidden]="!!open() && compact()"
                [style.flex]="open() && !compact() ? '0 0 40%' : '1 1 auto'"
                [rows]="views()"
                [narrow]="!!open() && !compact()"
                [openKey]="openKey()"
                [errorKeys]="errorKeys()"
                [lastValues]="lastValues()"
                [canBrowse]="protocol() === 'opcua'"
                [confirmRemove]="confirmRemove"
                (open)="openPoint($event)"
                (enterPanel)="placement.focusPanel()"
                (add)="addPointHere()"
                (addFromNamespace)="pointsFromNamespace.emit(selected())"
                (exportList)="exportList()"
              />
              @if (open(); as view) {
                <!-- Beside the table while it scrolls, as high as the pane's editor; its body scrolls. -->
                <tdot-point-panel
                  class="flex-grow min-width-0"
                  [class.tdot-panel-beside]="!compact()"
                  [view]="view"
                  [context]="openContext()!"
                  [device]="selected()"
                  [deviceName]="deviceName()"
                  [deviceType]="deviceType()"
                  [protocol]="protocol()"
                  [grouped]="grouped()"
                  [hasPrevious]="!!neighbour(-1)"
                  [hasNext]="!!neighbour(1)"
                  [lastValues]="lastValues()?.get(view.key) ?? []"
                  [serverType]="serverTypes().get(view.key)"
                  (closed)="closePanel()"
                  (move)="move($event)"
                  (override)="override(view)"
                  (browse)="browse(view)"
                />
              }
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class ConnectorFormComponent {
  private readonly drawers = inject(EditorDrawersService);
  private readonly modal = inject(ModalService);
  private readonly live = inject(LastValuesService);
  readonly state = inject(FormState);
  readonly table = viewChild(PointsTableComponent);

  readonly config = input.required<Config>();
  readonly problems = input<readonly FieldProblem[]>([], { alias: 'errors' });
  /** The point libraries devices may reference; without it, the form shows no inherited points. */
  readonly catalog = input<LibraryCatalog>();
  /** The gateway, when the host knows it: last values and device states show only with one. */
  readonly gateway = input<IManagedObject>();
  /** The file's name without `.toml`. */
  readonly fileName = input('');
  /** How the host checks the file, so that the drawers check their copy the same way. */
  readonly checkOptions = input<FileCheckOptions>();
  /** On a gateway's tab: its other connector files, Add device's other targets. */
  readonly gatewayFiles = input<readonly GatewayFileChoice[]>([]);
  /** Whether the user may add repository entries, for Save as library. */
  readonly canAddEntries = input(false);
  /** The device to open, by name: the one Add device put in this file from another one. */
  readonly openDevice = input<string>();
  readonly configChange = output<Config>();
  /** "From namespace" on device `d` (OPC UA). */
  readonly pointsFromNamespace = output<number>();
  /** Add device chose another file of the gateway, or a new file. */
  readonly deviceForFile = output<DeviceForFile>();
  /** Add device's Save as library created this library in the repository. */
  readonly libraryCreated = output<KnownLibrary>();

  protected readonly placement = new PanelPlacement();
  readonly devicePanelId = `tdot-device-panel-${nextPanelId++}`;
  /** Too narrow for the device list or the panel beside the table. */
  readonly compact = this.placement.compact;
  readonly selected = signal(0);
  readonly openKey = signal<string | undefined>(undefined);
  /** The data type the server reports, for points set with Browse. */
  readonly serverTypes = signal<ReadonlyMap<string, string>>(new Map());

  readonly protocol = this.state.protocol;
  readonly devices = computed<Config[]>(() => (Array.isArray(this.config()['device']) ? this.config()['device'] : []));
  readonly many = computed(() => this.devices().length >= LIST_FROM);
  readonly grouped = computed(() => isGrouped(this.config()));
  readonly device = computed<Config>(() => this.devices()[this.selected()] ?? {});
  readonly deviceName = computed(() => String(this.device()['name'] ?? ''));
  readonly deviceType = computed(() => deviceTypeInForce(this.config(), this.selected(), this.catalog()).value);
  readonly line = computed(() => deviceLine(this.config(), this.selected(), this.catalog()));
  readonly rows = computed(() => deviceRows(this.config(), this.selected(), this.catalog()));
  readonly views = computed<PointView[]>(() =>
    this.rows().map(row => pointView(row, contextOf(this.config(), this.selected(), row), this.protocol(), this.grouped()))
  );
  readonly open = computed(() => this.views().find(v => v.key === this.openKey()));
  readonly openContext = computed(() => {
    const view = this.open();
    return view ? contextOf(this.config(), this.selected(), view) : undefined;
  });
  /** Rows whose own point has a problem. */
  readonly errorKeys = computed(() => {
    const paths = [...this.state.errors().keys()];
    return new Set(this.rows().filter(r => r.path && paths.some(p => p === r.path || p.startsWith(`${r.path}/`))).map(r => r.key));
  });
  /** A problem in a field of Device settings: the device's, not its points'. */
  readonly deviceError = computed(() => {
    const device = `/device/${this.selected()}`;
    return [...this.state.errors().keys()].some(p => (p === device || p.startsWith(`${device}/`)) && !p.startsWith(`${device}/point`));
  });
  readonly connectorError = computed(() =>
    [...this.state.errors().keys()].some(p => ['/connector', '/mqtt', '/connection'].some(t => p === t || p.startsWith(`${t}/`)) || p === '')
  );

  /** The device states the tabs and list show, with a gateway. */
  readonly deviceStates = computed<ReadonlyMap<number, DeviceState> | undefined>(() => {
    if (!this.gateway()) {
      return undefined;
    }
    const data = this.live.data();
    const known = this.live.known();
    const states = new Map<number, DeviceState>();
    this.devices().forEach((d, i) => {
      const name = String(d['name'] ?? '');
      if (known.has(name) || data.has(name)) {
        states.set(i, deviceState(known.get(name) ?? true, data.get(name) ?? emptyData()));
      }
    });
    return states;
  });
  readonly entries = computed<DeviceEntry[]>(() => {
    const errors = [...this.state.errors().keys()];
    const states = this.deviceStates();
    return this.devices().map((device, index) => ({
      index,
      name: String(device['name'] ?? ''),
      address: addressSummary(this.protocol(), device['protocol_address']) ?? '',
      points: deviceRows(this.config(), index, this.catalog()).length,
      error: errors.some(p => p.startsWith(`/device/${index}/`) || p === `/device/${index}`),
      state: states?.get(index),
    }));
  });
  /** The shown device's last values by row key, with a gateway. */
  readonly lastValues = computed<ReadonlyMap<string, readonly LastValue[]> | undefined>(() => {
    if (!this.gateway()) {
      return undefined;
    }
    const data = this.live.data().get(this.deviceName()) ?? emptyData();
    const values = new Map<string, LastValue[]>();
    for (const view of this.views()) {
      const ctx = contextOf(this.config(), this.selected(), view);
      values.set(view.key, lastValuesOf(lookupOf(ctx, view.point, view.kinds, this.deviceType(), this.protocol()), data));
    }
    return values;
  });

  readonly confirmRemove = async (keys: string[]): Promise<boolean> => {
    const indexes = this.rows().filter(r => keys.includes(r.key) && r.index !== undefined && !r.inherited).map(r => r.index!);
    if (!indexes.length) {
      return false;
    }
    const n = indexes.length;
    const ok = await this.modal
      .confirm(n === 1 ? gettext('Delete point?') : gettext('Delete points?'), `${n} ${n === 1 ? 'point leaves' : 'points leave'} ${this.deviceName() || 'the device'}.`, Status.DANGER, {
        ok: gettext('Delete'),
        cancel: gettext('Cancel'),
      })
      .then(r => r !== false)
      .catch(() => false);
    if (ok) {
      const d = this.selected();
      this.openKey.set(undefined);
      this.state.edit(config => withoutPoints(config, d, indexes));
    }
    return ok;
  };

  constructor() {
    this.state.bind({
      config: () => this.config(),
      problems: () => this.problems(),
      apply: next => this.configChange.emit(next),
      adjust: linkSecurity,
    });
    // A device that went away: the last one shows.
    effect(() => {
      const count = this.devices().length;
      untracked(() => {
        if (this.selected() >= count) {
          this.selected.set(Math.max(0, count - 1));
          this.openKey.set(undefined);
        }
      });
    });
    // A device to open: shown once it is in the file.
    effect(() => {
      const name = this.openDevice();
      const index = name === undefined ? -1 : this.devices().findIndex(d => d['name'] === name);
      if (index >= 0) {
        untracked(() => this.selectDevice(index));
      }
    });
    // With a gateway: the shown device's values, and the states of the others, at most six at a time.
    effect(() => {
      const names = this.devices().map(d => String(d['name'] ?? ''));
      this.live.watch(this.gateway(), names, this.devices().length ? this.deviceName() : undefined);
    });
  }

  selectDevice(index: number): void {
    if (index !== this.selected()) {
      this.selected.set(index);
      this.openKey.set(undefined);
    }
  }

  neighbour(step: -1 | 1): string | undefined {
    return this.table()?.neighbour(this.openKey(), step);
  }

  move(step: -1 | 1): void {
    const key = this.neighbour(step);
    if (key) {
      this.openPoint(key);
    }
  }

  /** Opens point `key`'s panel, or closes it without a key. */
  openPoint(key: string | undefined): void {
    if (!key) {
      this.closePanel();
      return;
    }
    this.openKey.set(key);
    this.placement.opened();
  }

  closePanel(): void {
    const key = this.openKey();
    this.openKey.set(undefined);
    this.placement.closed(key);
  }

  addPointHere(): void {
    const d = this.selected();
    const before = Array.isArray(this.device()['point']) ? this.device()['point'].length : 0;
    this.state.edit(config => addPoint(config, d));
    this.openPoint(`own:${before}`);
  }

  /** Override: the inherited point becomes an own point with the same id, which patches it. */
  override(view: PointView): void {
    const { config, index } = overridePoint(this.config(), this.selected(), view.id);
    this.state.edit(() => config);
    this.openKey.set(`own:${index}`);
  }

  exportList(): void {
    const text = exportPointList(this.protocol(), this.rows().map(r => ({ point: r.point, kinds: r.kinds })));
    saveCsv(`${[this.fileName(), this.deviceName()].filter(Boolean).join('-') || 'points'}.csv`, text);
  }

  async openConnectorSettings(): Promise<void> {
    const result = await this.drawers.open(ConnectorSettingsDrawerComponent, {
      config: this.config(),
      kind: 'connector',
      checkOptions: this.checkOptions(),
      catalog: this.catalog(),
      fileName: this.fileName(),
    });
    if (result) {
      this.state.edit(() => result);
    }
  }

  async openDeviceSettings(): Promise<void> {
    const result = await this.drawers.open(DeviceSettingsDrawerComponent, {
      config: this.config(),
      kind: 'connector',
      checkOptions: this.checkOptions(),
      catalog: this.catalog(),
      index: this.selected(),
    });
    if (result) {
      this.state.edit(() => result);
    }
  }

  async openAddDevice(): Promise<void> {
    const result = await this.drawers.open(AddDeviceDrawerComponent, {
      host: this.gateway() ? 'tab' : 'management',
      config: this.config(),
      fileName: this.fileName(),
      gatewayFiles: this.gatewayFiles(),
      catalog: this.catalog(),
      gatewayId: this.gateway()?.id,
      gatewayName: this.gateway()?.['name'],
      canAddEntries: this.canAddEntries(),
    });
    if (!result) {
      return;
    }
    if (result.library) {
      this.libraryCreated.emit(result.library);
    }
    if (result.target.kind === 'open') {
      const index = this.devices().length;
      this.state.edit(config => withNewDevice(config, result.device));
      this.selected.set(index);
      this.openKey.set(undefined);
    } else {
      this.deviceForFile.emit(result);
    }
  }

  /** Browse: the node's address and data type, in the device's namespace numbering, as one edit. */
  async browse(view: PointView): Promise<void> {
    const d = this.selected();
    const result = await this.drawers.open(BrowseDrawerComponent, {
      protocol: this.protocol(),
      endpoint: String(getAt(this.config(), `/device/${d}/protocol_address/endpoint`) ?? ''),
      gateway: this.gateway(),
    });
    const path = view.path;
    if (!result || !path) {
      return;
    }
    this.state.edit(config => withBrowsedNode(config, path, `/device/${d}/protocol_address/namespaces`, result.point, result.namespaces));
    if (result.serverType) {
      this.serverTypes.update(m => new Map(m).set(view.key, `Server: ${result.serverType}`));
    }
  }
}
