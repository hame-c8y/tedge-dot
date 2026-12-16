import { Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { C8yStepper, CoreModule, StepperModule } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';
import { RepositoryService, RepositoryType, SharedRepositoryModule } from '@c8y/ngx-components/repository/shared';

import { emitToml, getAt, protocolInfo, setAt, type Config } from '../../generated/config-builder';
import { type AddTarget, type NewDeviceDraft, type PointSource, deviceNameProblem, deviceTable, libraryNameProblem, pointSources, savedLibrary, targetsFor } from '../../shared/add-device';
import { Latest } from '../../shared/choices';
import { errorText } from '../../shared/errors';
import { checkFile } from '../../shared/file-checks';
import { addressSummary, connectionKey } from '../../shared/form-model';
import type { KnownLibrary, LibraryCatalog } from '../../shared/libraries';
import { type NamespaceIndex, indexNamespace } from '../../shared/namespace-file';
import { type ScanChoice, scanChoices } from '../../shared/namespace-match';
import { type PointChange, checkedPoints, clashingIds } from '../../shared/namespace-points';
import { NamespaceService } from '../../shared/namespace.service';
import { isValidConnectorName, normalizeName } from '../../shared/naming';
import { type PointKind, alarmNeedsValue } from '../../shared/point-meta';
import { LIST_PROTOCOLS, type ListRow, parsePointList } from '../../shared/point-list';
import { type SignIn, signInOf, withoutOtherChoices } from '../../shared/point-views';
import { libraryRows } from '../../shared/points-model';
import { suggestForPoint, withKind } from '../../shared/suggest';
import { emitLibraryToml } from '../../shared/toml-write';
import { FORM_COLUMNS, FormInputComponent, FormState, type InputOption, PROTOCOL_OPTIONS } from '../form-parts';
import { DeviceConnectionComponent } from '../points/device-connection.component';
import { NamespaceTreeComponent } from '../points/namespace-tree.component';
import { type NewPoint, NewPointsComponent, PointListFieldComponent, SOURCE_LABELS } from '../points/new-points.component';
import { DRAWER_COLUMNS, DrawerFrameComponent, FillDrawerDirective } from './drawer-parts';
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
  imports: [CoreModule, StepperModule, SharedRepositoryModule, DrawerFrameComponent, FillDrawerDirective, DeviceConnectionComponent, FormInputComponent, NamespaceTreeComponent, NewPointsComponent, PointListFieldComponent],
  providers: [FormState, { provide: FORM_COLUMNS, useValue: DRAWER_COLUMNS }],
  host: { style: 'display: contents' },
  template: `
    <tdot-drawer-frame [title]="'Add device'" [subtitle]="name().trim()" [buttons]="false">
      <c8y-stepper linear [disableDefaultIcons]="{ edit: true, done: false }" [customClasses]="['m-b-32']" (selectionChange)="onStep($event.selectedIndex)">
        <cdk-step [label]="'Connect' | translate" [completed]="connectDone()" [editable]="true">
          <div class="row d-flex flex-wrap">
            @if (host !== 'management') {
              <tdot-input [label]="'Protocol' | translate" kind="choice" [options]="protocols" [value]="protocol()" [columns]="columns" (valueChange)="setProtocol($any($event))" />
            }
            <tdot-input
              [label]="'Name' | translate"
              [value]="name()"
              [error]="name() ? nameProblem() : undefined"
              [hint]="nameHint()"
              [live]="true"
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
                [live]="true"
                [columns]="columns"
                (valueChange)="newFileName.set($any($event) ?? '')"
              />
            }
          </div>
          <p class="text-medium m-t-16 m-b-8">{{ 'Connection' | translate }}</p>
          <div class="row d-flex flex-wrap">
            <tdot-device-connection [index]="0" [offersDeprecated]="true" [(signIn)]="signIn" />
          </div>
        </cdk-step>

        <cdk-step [label]="'Points' | translate" [completed]="pointsSeen() && pointsDone()" [editable]="true">
          @if (sources().length > 1) {
            <div class="btn-group m-b-16" role="radiogroup" [attr.aria-label]="'Points from' | translate">
              @for (s of sources(); track s) {
                <button type="button" role="radio" class="btn btn-default" [class.active]="s === source()" [attr.aria-checked]="s === source()" (click)="setSource(s)">
                  {{ sourceLabels[s] | translate }}
                </button>
              }
            </div>
          }

          @switch (source()) {
            @case ('server') {
              @if (scansLoading()) {
                <c8y-loading />
              } @else if (!scans().length) {
                @if (scanError(); as e) {
                  <div class="alert alert-danger" role="alert">{{ e }}</div>
                } @else {
                  <p class="text-muted">{{ 'No namespace file yet. Go on without points.' | translate }} {{ later() | translate }}</p>
                }
              } @else {
                <div class="row d-flex flex-wrap a-i-end">
                  <tdot-input [label]="'Namespace file' | translate" kind="choice" [options]="scanOptions()" [value]="scanId()" columns="col-xs-12 col-md-8" (valueChange)="openScan($any($event))" />
                  @if (!scans()[0].matches) {
                    <p class="col-xs-12 col-md-4">
                      <span class="text-warning-dark">{{ 'No namespace file of this endpoint.' | translate }}</span>
                      <span class="text-muted m-l-4">{{ later() | translate }}</span>
                    </p>
                  }
                </div>
                @if (scanError(); as e) {
                  <div class="alert alert-danger" role="alert">{{ e }}</div>
                }
                @if (index(); as ix) {
                  <div class="row">
                    <div class="col-xs-12 col-md-6">
                      <tdot-namespace-tree [index]="ix" mode="check" [selection]="selection()" tdotFillDrawer (selectionChange)="selection.set($any($event))" />
                    </div>
                    <div class="col-xs-12 col-md-6">
                      <ng-container *ngTemplateOutlet="pointList" />
                    </div>
                  </div>
                } @else if (scanId() && !scanError()) {
                  <c8y-loading />
                }
              }
            }
            @case ('library') {
              <div class="row d-flex flex-wrap">
                <tdot-input [label]="'Point library' | translate" kind="choice" [options]="libraryOptions()" [value]="library()" [placeholder]="'Choose a library' | translate" [hint]="library() || !libraryOptions().length ? undefined : ('Or add the points later.' | translate)" [columns]="columns" (valueChange)="library.set($any($event))" />
              </div>
              @if (!libraryOptions().length) {
                <p class="text-muted">{{ 'No point library of this protocol. Add the points later.' | translate }}</p>
              }
              @if (libraryPoints().length) {
                <ng-container *ngTemplateOutlet="pointList" />
              }
            }
            @case ('list') {
              <tdot-point-list-field [protocol]="protocol()" [(text)]="listText" [parsed]="parsed()" />
            }
          }

          @if (canAddEntries && source() !== 'library' && points().length) {
            <div class="row d-flex flex-wrap m-t-16">
              <div class="col-xs-12 col-sm-6 col-md-4 form-group m-t-24">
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
                  [hint]="libraryName() ? undefined : ('Required' | translate)"
                  [live]="true"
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
              @if ((source() === 'library' && library()) || savesLibrary()) {
                {{ 'From' | translate }} {{ reviewLibrary() }} ·
              }
              @if (points().length || source() === 'library' && library()) {
                {{ points().length }} {{ (points().length === 1 ? 'point' : 'points') | translate }}
              } @else {
                {{ 'None yet' | translate }} <span class="text-muted">· {{ later() | translate }}</span>
              }
              @if (leftOut(); as rows) {
                <span class="text-warning-dark">· {{ rows }} {{ (rows === 1 ? 'row left out' : 'rows left out') | translate }}</span>
              }
              @if (unfinished(); as n) {
                <span class="text-warning-dark">· {{ n }} {{ (n === 1 ? 'alarm needs a value' : 'alarms need a value') | translate }}</span>
              }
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
          <tdot-new-points [protocol]="protocol()" [points]="pointRows()" [editable]="step() === 1" (kindChange)="setKind($event.key, $event.kind)" />
        } @else if (step() === 1 && source() === 'server' && index()) {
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
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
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
  /** Points are optional, so the step counts as done only once it was shown. */
  readonly pointsSeen = signal(false);
  private readonly stepper = viewChild(C8yStepper);
  readonly scratch = signal<Config>(scratchOf('opcua'));
  readonly name = signal('');
  readonly signIn = signal<SignIn>('anonymous');
  readonly targetValue = signal<string | undefined>(undefined);
  readonly newFileName = signal('');

  readonly source = signal<PointSource>('server');
  readonly scans = signal<ScanChoice[]>([]);
  readonly scansLoading = signal(false);
  private scansFor?: string;
  private readonly lists = new Latest();
  private readonly openings = new Latest();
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
  readonly protocols = PROTOCOL_OPTIONS;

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
  readonly nameHint = computed(() => {
    const child = this.gatewayName ? `Child device of ${this.gatewayName}` : undefined;
    return this.name().trim() ? child : child ? `Required. ${child}` : 'Required';
  });
  readonly newName = computed(() => normalizeName(this.newFileName()) || `${this.protocol()}-${this.name().trim() || 'device'}`);
  readonly newFileProblem = computed(() => {
    const name = this.newName();
    if (!isValidConnectorName(name)) {
      return 'Letters, digits, ".", "_" and "-", starting with a letter or digit.';
    }
    return this.gatewayFiles.some(f => f.name === name) || name === this.fileName ? `Already managed: ${name}.toml` : undefined;
  });

  /** The checks of the scratch file, without the choices not taken: Connect shows those of its address fields. */
  private readonly checks = computed(() => checkFile('connector', emitToml(setAt(this.scratch(), '/device/0/protocol_address', this.connectAddress())), {}));
  private readonly addressProblems = computed(() => this.checks().fields.filter(p => p.path.startsWith('/device/0/protocol_address')));
  readonly connectAddress = computed<Config>(() => {
    const address: Config = getAt(this.scratch(), '/device/0/protocol_address') ?? {};
    const transport = address['transport'] === 'rtu' ? 'rtu' : 'tcp';
    return withoutOtherChoices(this.protocol(), address, { signIn: this.signIn(), transport });
  });
  readonly connectionText = computed(() => addressSummary(this.protocol(), this.connectAddress()) ?? '');
  /** The address fields Next waits for: they say Required until they have a value. */
  private readonly missing = computed(() => {
    const where = connectionKey(this.protocol(), this.connectAddress()['transport']);
    const paths = [...this.addressProblems().map(p => p.path), ...(where ? [`/device/0/protocol_address/${where}`] : [])];
    return paths.filter(p => getAt(this.scratch(), p) === undefined);
  });
  readonly connectDone = computed(
    () =>
      !!this.protocol() &&
      !this.nameProblem() &&
      !!this.target() &&
      (this.target()?.kind !== 'new' || !this.newFileProblem()) &&
      !this.addressProblems().length &&
      !!this.connectionText()
  );

  readonly sourceLabels = SOURCE_LABELS;
  /** How to go on without points: a gateway scans a server only once the device is in a file it has. */
  readonly later = computed(() => (this.protocol() === 'opcua' && this.host === 'tab' ? gettext('Scan the server after Install.') : gettext('Add them later in the table.')));
  readonly sources = computed(() => pointSources(this.protocol()));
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
  readonly pointRows = computed<NewPoint[]>(() => {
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
  /** Whether Add creates a library: the checkbox shows only with points, and keeps its tick without. */
  readonly savesLibrary = computed(() => this.saveLibrary() && this.source() !== 'library' && this.points().length > 0);
  /** A device may come without points: some protocols take them only from a library, and a server is scanned after Install. */
  readonly pointsDone = computed(() => {
    if (this.source() === 'library') {
      return true;
    }
    const unread = this.source() === 'list' && !!this.listText().trim() && !this.points().length;
    return !unread && !this.duplicateIds().length && (!this.savesLibrary() || !this.libraryNameProblem());
  });
  /** Pasted rows with an error, which Review names once more. */
  readonly leftOut = computed(() => (this.source() === 'list' ? this.parsed().rows.filter(r => !r.point).length : 0));
  /** Alarms without their limit or value yet, which the point's drawer takes once the device is in the file. */
  readonly unfinished = computed(() => this.points().filter(alarmNeedsValue).length);
  readonly reviewLibrary = computed(() => (this.source() === 'library' ? this.library() : normalizeName(this.libraryName())));

  readonly draft = computed<NewDeviceDraft>(() => {
    let address = this.connectAddress();
    // Points from a namespace file are numbered as the scan's table: the device keeps it. Without
    // such points, the table would be another server's.
    const index = this.index();
    if (this.source() === 'server' && this.points().length && index && this.protocol() === 'opcua' && address['namespaces'] === undefined && index.file.namespaces.length) {
      address = { ...address, namespaces: [...index.file.namespaces] };
    }
    return {
      protocol: this.protocol(),
      name: this.name(),
      protocolAddress: address,
      source: this.source(),
      library: this.source() === 'library' ? this.library() : undefined,
      points: this.source() === 'library' ? [] : this.points(),
      saveAsLibrary: this.savesLibrary() ? { name: this.libraryName() } : undefined,
    };
  });

  constructor() {
    super();
    this.state.bind({
      config: () => this.scratch(),
      problems: () => this.addressProblems().filter(p => getAt(this.scratch(), p.path) !== undefined),
      apply: next => this.scratch.set(next),
      missing: () => this.missing(),
    });
  }

  ngOnInit(): void {
    const protocol = this.openProtocol() || 'opcua';
    this.scratch.set(scratchOf(protocol));
    this.source.set(this.firstSource(protocol));
  }

  private firstSource(protocol: string): PointSource {
    return protocol === 'opcua' ? 'server' : this.catalog?.names(protocol).length || !LIST_PROTOCOLS.includes(protocol) ? 'library' : 'list';
  }

  protected unapplied(): boolean {
    return !!this.name().trim() || Object.keys(getAt(this.scratch(), '/device/0/protocol_address') ?? {}).length > 0 || this.points().length > 0;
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

  onStep(index: number): void {
    this.step.set(index);
    // The steps share one scroll area: each opens at its top.
    this.element.nativeElement.querySelector('.inner-scroll')?.scrollTo({ top: 0 });
    if (index > 0) {
      this.pointsSeen.set(true);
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
    this.source.set(this.firstSource(protocol));
  }

  setSource(source: PointSource): void {
    this.source.set(source);
    this.saveLibrary.set(false);
    if (source === 'server') {
      void this.loadScans();
    }
  }

  setKind(key: string, kind: PointKind): void {
    this.kinds.update(m => new Map(m).set(key, kind));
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
    const latest = this.lists.next();
    this.scansLoading.set(true);
    this.scanError.set(undefined);
    try {
      // Every file, not only the gateway's scans: an uploaded one names no gateway.
      const entries = await this.namespaces.list();
      if (!latest()) {
        return;
      }
      const stored = entries.map(e => ({ id: String(e.mo.id), meta: e.meta, lastUpdated: e.mo['lastUpdated'] }));
      this.scans.set(scanChoices(stored, this.protocol(), endpoint ? [endpoint] : [], this.gatewayId));
      const first = this.scans()[0];
      if (first) {
        await this.openScan(first.id);
      }
    } catch (e) {
      if (latest()) {
        this.scansFor = undefined; // Back and Next try again
        this.scans.set([]);
        this.closeScan();
        this.scanError.set(errorText(e));
      }
    } finally {
      if (latest()) {
        this.scansLoading.set(false);
      }
    }
  }

  /** Opens a namespace file in place of the last one, whose ticks and error go with it. */
  async openScan(id: string | undefined): Promise<void> {
    if (!id || id === this.scanId()) {
      return;
    }
    this.closeScan();
    const latest = this.openings.next();
    this.scanId.set(id);
    try {
      const index = indexNamespace(await this.namespaces.read(id));
      if (latest()) {
        this.index.set(index);
      }
    } catch (e) {
      if (latest()) {
        this.scanError.set(errorText(e));
      }
    }
  }

  private closeScan(): void {
    this.openings.next();
    this.scanId.set(undefined);
    this.index.set(undefined);
    this.selection.set(new Map());
    this.kinds.set(new Map());
    this.scanError.set(undefined);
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
      this.error.set(`The library could not be saved, so the device was not added. ${errorText(e)}`);
    } finally {
      this.busy.set(false);
    }
  }
}
