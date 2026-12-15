import { Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { C8yStepper, CoreModule, StepperModule } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';
import { RepositoryService, RepositoryType, SharedRepositoryModule } from '@c8y/ngx-components/repository/shared';

import { PROTOCOL_IDS, emitToml, getAt, protocolInfo, type Config } from '../../generated/config-builder';
import { type AddTarget, type NewDeviceDraft, deviceNameProblem, deviceTable, libraryNameProblem, savedLibrary, targetsFor } from '../../shared/add-device';
import { checkFile } from '../../shared/file-checks';
import { addressSummary } from '../../shared/form-model';
import type { KnownLibrary, LibraryCatalog } from '../../shared/libraries';
import { type NamespaceIndex, indexNamespace } from '../../shared/namespace-file';
import { type ScanChoice, scanChoices } from '../../shared/namespace-match';
import { type PointChange, checkedPoints, clashingIds } from '../../shared/namespace-points';
import { NamespaceService } from '../../shared/namespace.service';
import { isValidConnectorName, normalizeName } from '../../shared/naming';
import { type PointKind, kindsOf } from '../../shared/point-meta';
import { type ListRow, listTemplate, parsePointList } from '../../shared/point-list';
import { type SignIn, signInOf, withoutOtherChoices } from '../../shared/point-views';
import { libraryRows, pointAddress } from '../../shared/points-model';
import { kindChoices, suggestForPoint, withKind } from '../../shared/suggest';
import { emitLibraryToml } from '../../shared/toml-write';
import { FORM_COLUMNS, FormInputComponent, FormState, type InputOption } from '../form-parts';
import { DeviceConnectionComponent } from '../points/device-connection.component';
import { saveCsv } from '../points/points-table.component';
import { NamespaceTreeComponent } from '../points/namespace-tree.component';
import { DRAWER_COLUMNS, DrawerFrameComponent } from './drawer-parts';
import { EditorDrawer } from './editor-drawer';

/** What Add device gives back: the device table, where it goes and the library it saved. */
export interface AddDeviceResult {
  target: AddTarget;
  device: Config;
  protocol: string;
  /** For the target `new`: the new file's name, without `.toml`. */
  fileName?: string;
  /** Save as library: the library entry created before the device. */
  library?: KnownLibrary;
}

/** A connector file of the gateway, as Add device's targets list it. */
export interface GatewayFileChoice {
  name: string;
  protocol: string | undefined;
  /** Its devices' names, for the unique name. */
  devices?: readonly string[];
}

type Source = 'server' | 'library' | 'list';

const KIND_LABEL: Record<PointKind, string> = {
  measurement: gettext('Measurement'),
  alarm: gettext('Alarm'),
  event: gettext('Event'),
  parameter: gettext('Parameter'),
  method: gettext('Method'),
};

/** The scratch file Connect edits: the protocol and the new device's address, as device 0. */
function scratchOf(protocol: string): Config {
  return { connector: { protocol }, device: [{ name: '', protocol_address: {} }] };
}

/**
 * Add device (design.md "Add device"): Connect, Points and Review on Cumulocity's stepper, with
 * Back, Next and Add in the footer. The draft stays in the drawer until Add; Add gives the device
 * table back and the form writes it as one edit. Nothing goes to the gateway, and nothing to the
 * repository but the library Save as library creates.
 */
@Component({
  selector: 'tdot-add-device',
  imports: [CoreModule, StepperModule, SharedRepositoryModule, DrawerFrameComponent, DeviceConnectionComponent, FormInputComponent, NamespaceTreeComponent],
  providers: [FormState, { provide: FORM_COLUMNS, useValue: DRAWER_COLUMNS }],
  host: { style: 'display: contents' },
  template: `
    <tdot-drawer-frame [title]="'Add device'" [subtitle]="name().trim()" [buttons]="false">
      <c8y-stepper linear [disableDefaultIcons]="{ edit: true, done: false }" [customClasses]="['m-b-16']" (selectionChange)="step.set($event.selectedIndex)">
        <cdk-step [label]="'Connect' | translate" [completed]="connectDone()" [editable]="true">
          @if (host !== 'management') {
            <p class="text-medium m-b-8">{{ 'Protocol' | translate }}</p>
            <div class="d-flex flex-wrap gap-8 m-b-16" role="radiogroup" [attr.aria-label]="'Protocol' | translate">
              @for (p of tiles(); track p.id) {
                <button
                  type="button"
                  role="radio"
                  class="btn btn-default"
                  [class.active]="p.id === protocol()"
                  [attr.aria-checked]="p.id === protocol()"
                  (click)="setProtocol(p.id)"
                >
                  {{ p.label }}
                  @if (p.preview) {
                    <span class="tag tag--info m-l-4">{{ 'Preview' | translate }}</span>
                  }
                </button>
              }
              @if (!showMore() && hasMore()) {
                <button type="button" class="btn btn-link" (click)="showMore.set(true)">{{ 'More' | translate }}</button>
              }
            </div>
          }
          <div class="row d-flex flex-wrap">
            <tdot-input
              [label]="'Name' | translate"
              [value]="name()"
              [error]="name() ? nameProblem() : undefined"
              [hint]="gatewayName ? ('Child device of' | translate) + ' ' + gatewayName : undefined"
              [columns]="columns"
              (valueChange)="name.set($any($event) ?? '')"
            />
            <tdot-input
              [label]="'File' | translate"
              kind="choice"
              [options]="targetOptions()"
              [value]="targetValue()"
              [readonly]="host === 'management'"
              [columns]="columns"
              (valueChange)="targetValue.set($any($event))"
            />
            @if (target()?.kind === 'new') {
              <tdot-input
                [label]="'File name' | translate"
                [value]="newFileName()"
                [placeholder]="protocol() + '-' + (name().trim() || 'device')"
                [error]="newFileName() ? newFileProblem() : undefined"
                [columns]="columns"
                (valueChange)="newFileName.set($any($event) ?? '')"
              />
            }
          </div>
          <p class="text-medium m-t-16 m-b-8">{{ 'Connection' | translate }}</p>
          <div class="row d-flex flex-wrap">
            <tdot-device-connection [index]="0" [(signIn)]="signIn" />
          </div>
        </cdk-step>

        <cdk-step [label]="'Points' | translate" [completed]="pointsDone()" [editable]="true">
          <div class="btn-group m-b-16" role="radiogroup" [attr.aria-label]="'Points from' | translate">
            @for (s of sources(); track s.id) {
              <button type="button" role="radio" class="btn btn-default" [class.active]="s.id === source()" [attr.aria-checked]="s.id === source()" (click)="setSource(s.id)">
                {{ s.label | translate }}
              </button>
            }
          </div>

          @switch (source()) {
            @case ('server') {
              @if (scansLoading()) {
                <c8y-loading />
              } @else if (!scans().length) {
                <p class="text-muted">{{ 'No namespace file of this protocol. Take the points from a library or a list.' | translate }}</p>
              } @else {
                <div class="row d-flex flex-wrap a-i-end">
                  <tdot-input [label]="'Namespace file' | translate" kind="choice" [options]="scanOptions()" [value]="scanId()" columns="col-xs-12 col-md-8" (valueChange)="openScan($any($event))" />
                  @if (!scans()[0].matches) {
                    <p class="col-xs-12 col-md-4 text-warning-dark">{{ 'No namespace file of this endpoint.' | translate }}</p>
                  }
                </div>
                @if (scanError(); as e) {
                  <div class="alert alert-danger" role="alert">{{ e }}</div>
                }
                @if (index(); as ix) {
                  <div class="row">
                    <div class="col-xs-12 col-md-6">
                      <tdot-namespace-tree [index]="ix" mode="check" [selection]="selection()" style="height: 45vh" (selectionChange)="selection.set($any($event))" />
                    </div>
                    <div class="col-xs-12 col-md-6">
                      <ng-container *ngTemplateOutlet="pointList" />
                    </div>
                  </div>
                }
              }
            }
            @case ('library') {
              <div class="row d-flex flex-wrap">
                <tdot-input [label]="'Point library' | translate" kind="choice" [options]="libraryOptions()" [value]="library()" [placeholder]="'Choose a library' | translate" [columns]="columns" (valueChange)="library.set($any($event))" />
              </div>
              @if (!libraryOptions().length) {
                <p class="text-muted">{{ 'No point library of this protocol.' | translate }}</p>
              }
              @if (libraryPoints().length) {
                <ng-container *ngTemplateOutlet="pointList" />
              }
            }
            @case ('list') {
              <div class="d-flex a-i-center gap-8 m-b-8">
                <span class="text-muted">{{ 'Rows from a spreadsheet' | translate }}</span>
                <button type="button" class="btn btn-default btn-sm m-l-auto" (click)="downloadTemplate()"><i c8yIcon="download"></i> {{ 'Download template' | translate }}</button>
              </div>
              <c8y-form-group>
                <textarea
                  class="form-control text-monospace"
                  rows="6"
                  [attr.aria-label]="'Point list' | translate"
                  [value]="listText()"
                  (input)="listText.set($any($event.target).value)"
                ></textarea>
                <c8y-messages [helpMessage]="'Needs Point and Address. Other columns are optional.' | translate">
                  @if (parsed().error; as e) {
                    <c8y-message>{{ e }}</c8y-message>
                  }
                </c8y-messages>
              </c8y-form-group>
              @if (parsed().rows.length) {
                <table class="table table-condensed table-striped small">
                  <thead>
                    <tr>
                      <th>{{ 'Line' | translate }}</th>
                      <th>{{ 'Point' | translate }}</th>
                      <th>{{ 'Address' | translate }}</th>
                      <th>{{ 'In Cumulocity' | translate }}</th>
                      <th>{{ 'Check' | translate }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of parsed().rows; track row.line) {
                      <tr [class.text-danger]="!!row.reason">
                        <td>{{ row.line }}</td>
                        <td>{{ row.cells['point'] }}</td>
                        <td class="text-monospace">{{ row.point ? address(row.point) : row.cells['address'] }}</td>
                        <td>{{ row.point ? kindText(listPoint(row)) : '' }}</td>
                        <td>{{ row.reason ?? (row.warnings.join('; ') || ('OK' | translate)) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            }
          }

          @if (canAddEntries && source() !== 'library' && points().length) {
            <div class="row d-flex flex-wrap a-i-end m-t-16">
              <div class="col-xs-12 col-sm-6 col-md-4 form-group">
                <label class="c8y-checkbox">
                  <input type="checkbox" [checked]="saveLibrary()" (change)="saveLibrary.set(!saveLibrary())" />
                  <span></span>
                  <span>{{ 'Save as library' | translate }}</span>
                </label>
              </div>
              @if (saveLibrary()) {
                <tdot-input
                  [label]="'Library name' | translate"
                  [value]="libraryName()"
                  [error]="libraryName() ? libraryNameProblem() : undefined"
                  [columns]="columns"
                  (valueChange)="libraryName.set($any($event) ?? '')"
                />
              }
            </div>
          }
          @if (duplicateIds().length) {
            <p class="text-danger">{{ 'Same point ID more than once:' | translate }} {{ duplicateIds().join(', ') }}</p>
          }
        </cdk-step>

        <cdk-step [label]="'Review' | translate" [editable]="true">
          <dl class="dl-horizontal">
            <dt>{{ 'Device' | translate }}</dt>
            <dd>{{ name().trim() }}</dd>
            <dt>{{ 'Connection' | translate }}</dt>
            <dd>
              <span class="text-monospace">{{ connectionText() }}</span>
              <span class="text-muted"> · {{ protocolLabel() }}</span>
            </dd>
            <dt>{{ 'Points' | translate }}</dt>
            <dd>
              @if (source() === 'library' || saveLibrary()) {
                {{ 'From' | translate }} {{ reviewLibrary() }} ·
              }
              {{ points().length }} {{ (points().length === 1 ? 'point' : 'points') | translate }}
            </dd>
            <dt>{{ 'File' | translate }}</dt>
            <dd>{{ targetLabel() }}</dd>
          </dl>
          <ng-container *ngTemplateOutlet="pointList" />
          @if (error(); as e) {
            <div class="alert alert-danger m-t-16" role="alert">{{ e }}</div>
          }
        </cdk-step>
      </c8y-stepper>

      <ng-template #pointList>
        @if (points().length) {
          <table class="table table-condensed small">
            <thead>
              <tr>
                <th>{{ 'Point' | translate }}</th>
                <th>{{ 'Address' | translate }}</th>
                <th>{{ 'In Cumulocity' | translate }}</th>
              </tr>
            </thead>
            <tbody>
              @for (p of pointRows(); track p.key) {
                <tr>
                  <td>
                    {{ p.point['id'] }}<br />
                    <span class="text-muted">{{ p.point['datatype'] }}{{ p.point['unit'] ? ' · ' + p.point['unit'] : '' }}</span>
                  </td>
                  <td class="text-monospace">{{ address(p.point) }}</td>
                  <td>
                    @if (p.editable && step() === 1) {
                      <div class="c8y-select-wrapper">
                        <select class="form-control input-sm" [attr.aria-label]="'In Cumulocity' | translate" (change)="setKind(p.key, $any($event.target).value)">
                          @for (k of choices(p.base); track k) {
                            <option [value]="k" [selected]="k === p.kind">{{ kindLabel(k) | translate }}</option>
                          }
                        </select>
                      </div>
                    } @else {
                      {{ kindText(p.point) }}
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        } @else if (source() === 'server' && index()) {
          <p class="text-muted p-8">{{ 'Tick the nodes to read.' | translate }}</p>
        }
      </ng-template>

      <ng-container footer>
        <button type="button" class="btn btn-default" (click)="cancel()">{{ 'Cancel' | translate }}</button>
        @if (step() > 0) {
          <button type="button" class="btn btn-default" (click)="back()">{{ 'Back' | translate }}</button>
        }
        @if (step() < 2) {
          <button type="button" class="btn btn-primary" [disabled]="step() === 0 ? !connectDone() : !pointsDone()" (click)="next()">{{ 'Next' | translate }}</button>
        } @else {
          <button type="button" class="btn btn-primary" [class.btn-pending]="busy()" [disabled]="busy()" (click)="add()">{{ 'Add' | translate }}</button>
        }
      </ng-container>
    </tdot-drawer-frame>
  `,
})
export class AddDeviceDrawerComponent extends EditorDrawer<AddDeviceResult> implements OnInit {
  readonly state = inject(FormState);
  private readonly namespaces = inject(NamespaceService);
  private readonly repository = inject(RepositoryService);
  // initialState
  /** On a gateway's tab, or the editor page under Management. */
  host: 'tab' | 'management' = 'management';
  /** The open file. */
  config: Config = {};
  /** The open file's name without `.toml`. */
  fileName = '';
  /** On the tab: the gateway's connector files. */
  gatewayFiles: readonly GatewayFileChoice[] = [];
  catalog?: LibraryCatalog;
  gatewayId?: string;
  gatewayName?: string;
  /** Whether the user may add repository entries, for Save as library. */
  canAddEntries = false;

  readonly columns = DRAWER_COLUMNS;
  /** The stepper's selected step, from its selectionChange. */
  readonly step = signal(0);
  private readonly stepper = viewChild(C8yStepper);
  readonly showMore = signal(false);
  readonly scratch = signal<Config>(scratchOf('opcua'));
  readonly name = signal('');
  readonly signIn = signal<SignIn>('anonymous');
  readonly targetValue = signal<string | undefined>(undefined);
  readonly newFileName = signal('');

  readonly source = signal<Source>('server');
  readonly scans = signal<ScanChoice[]>([]);
  readonly scansLoading = signal(false);
  private scansFor?: string;
  readonly scanId = signal<string | undefined>(undefined);
  readonly scanError = signal<string | undefined>(undefined);
  readonly index = signal<NamespaceIndex | undefined>(undefined);
  readonly selection = signal<ReadonlyMap<string, PointChange>>(new Map());
  readonly kinds = signal<ReadonlyMap<string, PointKind>>(new Map());
  readonly library = signal<string | undefined>(undefined);
  readonly listText = signal('');
  readonly saveLibrary = signal(false);
  readonly libraryName = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | undefined>(undefined);

  readonly protocol = this.state.protocol;
  readonly protocolLabel = computed(() => protocolInfo(this.protocol()).label);
  private readonly allTiles = computed(() =>
    PROTOCOL_IDS.map(id => ({ id: id as string, label: protocolInfo(id).label, preview: !!protocolInfo(id).preview }))
  );
  readonly hasMore = computed(() => this.allTiles().some(t => t.preview));
  readonly tiles = computed(() => this.allTiles().filter(t => this.showMore() || !t.preview || t.id === this.protocol()));
  readonly address = (point: Config) => pointAddress(this.protocol(), point);

  readonly openProtocol = computed(() => String(this.config['connector']?.['protocol'] ?? ''));
  readonly targets = computed(() => targetsFor(this.host, this.protocol(), { name: this.fileName, protocol: this.openProtocol() }, this.gatewayFiles));
  readonly targetOptions = computed<InputOption[]>(() => this.targets().map(t => ({ value: this.targetKey(t), label: this.targetText(t) })));
  readonly target = computed<AddTarget | undefined>(() => this.targets().find(t => this.targetKey(t) === this.targetValue()) ?? this.targets()[0]);
  readonly targetLabel = computed(() => {
    const t = this.target();
    return t ? (t.kind === 'new' ? `${this.newName()}.toml (new file)` : this.targetText(t)) : '';
  });
  /** The target file's devices, for the unique name: a new file has none. */
  private readonly targetDevices = computed<Config | undefined>(() => {
    const t = this.target();
    if (t?.kind === 'open') {
      return this.config;
    }
    if (t?.kind === 'file') {
      const devices = this.gatewayFiles.find(f => f.name === t.name)?.devices ?? [];
      return { device: devices.map(name => ({ name })) };
    }
    return undefined;
  });
  readonly nameProblem = computed(() => deviceNameProblem(this.targetDevices(), this.name()));
  readonly newName = computed(() => normalizeName(this.newFileName()) || `${this.protocol()}-${this.name().trim() || 'device'}`);
  readonly newFileProblem = computed(() => {
    const name = this.newName();
    if (!isValidConnectorName(name)) {
      return 'Letters, digits, ".", "_" and "-", starting with a letter or digit.';
    }
    return this.gatewayFiles.some(f => f.name === name) || name === this.fileName ? `Already managed: ${name}.toml` : undefined;
  });

  /** The checks of the scratch file: Connect shows those of its address fields. */
  private readonly checks = computed(() => checkFile('connector', emitToml(this.scratch()), {}));
  private readonly addressProblems = computed(() => this.checks().fields.filter(p => p.path.startsWith('/device/0/protocol_address')));
  readonly connectAddress = computed<Config>(() => {
    const address: Config = getAt(this.scratch(), '/device/0/protocol_address') ?? {};
    const transport = address['transport'] === 'rtu' ? 'rtu' : 'tcp';
    return withoutOtherChoices(this.protocol(), address, { signIn: this.signIn(), transport });
  });
  readonly connectionText = computed(() => addressSummary(this.protocol(), this.connectAddress()) ?? '');
  readonly connectDone = computed(
    () =>
      !!this.protocol() &&
      !this.nameProblem() &&
      !!this.target() &&
      (this.target()?.kind !== 'new' || !this.newFileProblem()) &&
      !this.addressProblems().length &&
      Object.keys(this.connectAddress()).length > 0
  );

  readonly sources = computed(() =>
    [
      { id: 'server' as Source, label: gettext('Browse server') },
      { id: 'library' as Source, label: gettext('Library') },
      { id: 'list' as Source, label: gettext('Paste a list') },
    ].filter(s => s.id !== 'server' || this.protocol() === 'opcua')
  );
  readonly scanOptions = computed<InputOption[]>(() =>
    this.scans().map(c => ({ value: c.id, label: `${c.name} · ${c.endpoint}${c.scannedAt ? ' · ' + c.scannedAt.slice(0, 10) : ''}` }))
  );
  readonly libraryOptions = computed<InputOption[]>(() => (this.catalog?.names(this.protocol()) ?? []).map(n => ({ value: n, label: n })));
  readonly libraryPoints = computed<Config[]>(() => {
    const name = this.library();
    const config = name ? this.catalog?.get(this.protocol(), name)?.config : undefined;
    return config ? libraryRows(config).map(r => r.point) : [];
  });
  readonly parsed = computed(() => (this.listText().trim() ? parsePointList(this.listText(), this.protocol()) : { rows: [] as ListRow[] }));

  /** The points the device gets, with the kind each becomes; `editable` for a changeable suggestion. */
  readonly pointRows = computed<{ key: string; base: Config; point: Config; kind?: PointKind; editable: boolean }[]>(() => {
    const kinds = this.kinds();
    const suggested = (key: string, base: Config, fallback?: PointKind) => {
      const kind = kinds.get(key) ?? fallback ?? suggestForPoint(base);
      return { key, base, point: withKind(base, kind), kind, editable: true };
    };
    switch (this.source()) {
      case 'server': {
        const index = this.index();
        return index ? checkedPoints(index, this.selection()).map(c => suggested(c.key, c.point)) : [];
      }
      case 'library':
        return this.libraryPoints().map((point, i) => ({ key: `lib:${i}`, base: point, point, editable: false }));
      case 'list':
        return this.parsed().rows.flatMap(row => (row.point ? [suggested(`line:${row.line}`, row.point, row.kind)] : []));
    }
  });
  readonly points = computed(() => this.pointRows().map(r => r.point));
  readonly duplicateIds = computed(() => (this.source() === 'library' ? [] : [...clashingIds(this.points())]));
  readonly libraryNameProblem = computed(() => libraryNameProblem(this.libraryName(), this.catalog?.names(this.protocol()) ?? []));
  readonly pointsDone = computed(() => {
    if (this.source() === 'library') {
      return !!this.library();
    }
    return this.points().length > 0 && !this.duplicateIds().length && (!this.saveLibrary() || !this.libraryNameProblem());
  });
  readonly reviewLibrary = computed(() => (this.source() === 'library' ? this.library() : normalizeName(this.libraryName())));

  readonly draft = computed<NewDeviceDraft>(() => {
    let address = this.connectAddress();
    // Points from a namespace file are numbered as the scan's table: the device keeps it.
    const index = this.index();
    if (this.source() === 'server' && index && this.protocol() === 'opcua' && address['namespaces'] === undefined && index.file.namespaces.length) {
      address = { ...address, namespaces: [...index.file.namespaces] };
    }
    return {
      protocol: this.protocol(),
      name: this.name(),
      protocolAddress: address,
      source: this.source(),
      library: this.source() === 'library' ? this.library() : undefined,
      points: this.source() === 'library' ? [] : this.points(),
      saveAsLibrary: this.saveLibrary() && this.source() !== 'library' ? { name: this.libraryName() } : undefined,
    };
  });

  constructor() {
    super();
    this.state.bind({
      config: () => this.scratch(),
      problems: () => this.addressProblems().filter(p => getAt(this.scratch(), p.path) !== undefined),
      apply: next => this.scratch.set(next),
    });
  }

  ngOnInit(): void {
    const protocol = this.openProtocol() || 'opcua';
    this.scratch.set(scratchOf(protocol));
    this.source.set(protocol === 'opcua' ? 'server' : this.catalog?.names(protocol).length ? 'library' : 'list');
  }

  protected unapplied(): boolean {
    return !!this.name().trim() || Object.keys(this.connectAddress()).length > 0 || this.points().length > 0;
  }

  targetKey(t: AddTarget): string {
    return `${t.kind}:${t.name ?? ''}`;
  }

  targetText(t: AddTarget): string {
    switch (t.kind) {
      case 'open':
        return `${t.name}.toml`;
      case 'file':
        return `${t.name}.toml`;
      default:
        return 'New file';
    }
  }

  setProtocol(protocol: string): void {
    if (protocol === this.protocol()) {
      return;
    }
    this.scratch.set(scratchOf(protocol));
    this.signIn.set(signInOf(undefined));
    this.targetValue.set(undefined);
    this.selection.set(new Map());
    this.kinds.set(new Map());
    this.library.set(undefined);
    this.scansFor = undefined;
    this.source.set(protocol === 'opcua' ? 'server' : this.catalog?.names(protocol).length ? 'library' : 'list');
  }

  setSource(source: Source): void {
    this.source.set(source);
    this.saveLibrary.set(false);
    if (source === 'server') {
      void this.loadScans();
    }
  }

  setKind(key: string, kind: PointKind): void {
    this.kinds.update(m => new Map(m).set(key, kind));
  }

  choices(point: Config): PointKind[] {
    return kindChoices(point);
  }

  kindLabel(kind: PointKind): string {
    return KIND_LABEL[kind];
  }

  /** "Measurement", "Alarm, Measurement" or "Not sent". */
  kindText(point: Config): string {
    const kinds = kindsOf(point);
    return kinds.length ? kinds.map(k => KIND_LABEL[k]).join(', ') : 'Not sent';
  }

  listPoint(row: ListRow): Config {
    return this.pointRows().find(r => r.key === `line:${row.line}`)?.point ?? row.point ?? {};
  }

  next(): void {
    if (this.step() === 0 && this.source() === 'server') {
      void this.loadScans();
    }
    this.stepper()?.next();
  }

  back(): void {
    this.stepper()?.previous();
  }

  /** The namespace files of the protocol, the device's endpoint first, once per endpoint. */
  async loadScans(): Promise<void> {
    const endpoint = String(this.connectAddress()['endpoint'] ?? '');
    const key = `${this.protocol()}|${endpoint}`;
    if (this.protocol() !== 'opcua' || this.scansFor === key) {
      return;
    }
    this.scansFor = key;
    this.scansLoading.set(true);
    this.scanError.set(undefined);
    try {
      const entries = await this.namespaces.list(this.gatewayId);
      this.scans.set(scanChoices(entries.map(e => ({ id: String(e.mo.id), meta: e.meta, lastUpdated: e.mo['lastUpdated'] })), this.protocol(), endpoint));
      const first = this.scans()[0];
      if (first) {
        await this.openScan(first.id);
      }
    } catch (e) {
      this.scanError.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.scansLoading.set(false);
    }
  }

  async openScan(id: string | undefined): Promise<void> {
    if (!id || id === this.scanId()) {
      return;
    }
    this.scanId.set(id);
    this.index.set(undefined);
    this.selection.set(new Map());
    this.kinds.set(new Map());
    try {
      this.index.set(indexNamespace(await this.namespaces.read(id)));
    } catch (e) {
      this.scanError.set(e instanceof Error ? e.message : String(e));
    }
  }

  downloadTemplate(): void {
    saveCsv(`${this.protocol()}-points.csv`, listTemplate(this.protocol()));
  }

  /** Add: Save as library creates the library entry first; if that fails, nothing is added. */
  async add(): Promise<void> {
    const target = this.target();
    if (!target || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(undefined);
    try {
      const draft = this.draft();
      let library: KnownLibrary | undefined;
      const saved = savedLibrary(draft);
      if (saved) {
        const text = emitLibraryToml(saved.library);
        await this.repository.create(
          {
            version: saved.file.name,
            description: `Points of ${draft.name.trim()}`,
            configurationType: saved.file.type,
            binary: { file: new File([text], `${saved.file.name}.toml`, { type: 'text/plain' }) },
          },
          RepositoryType.CONFIGURATION,
          undefined
        );
        library = { protocol: draft.protocol, name: saved.file.name, source: 'repository', config: saved.library };
      }
      this.finish({
        target,
        device: deviceTable(draft),
        protocol: draft.protocol,
        fileName: target.kind === 'new' ? this.newName() : undefined,
        library,
      });
    } catch (e) {
      this.error.set(`The library could not be saved, so the device was not added. ${e instanceof Error ? e.message : ''}`.trim());
    } finally {
      this.busy.set(false);
    }
  }
}
