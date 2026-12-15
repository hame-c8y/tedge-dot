import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { CoreModule, ModalService, Status } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';

import { protocolInfo, type Config } from '../generated/config-builder';
import type { FileCheckOptions } from '../shared/file-checks';
import { addLibraryPoint } from '../shared/form-model';
import { withBrowsedNode } from '../shared/namespace-match';
import { exportPointList } from '../shared/point-list';
import { type PointView, contextOf, pointView } from '../shared/point-views';
import { libraryRows, withoutLibraryPoints } from '../shared/points-model';
import { type FieldProblem } from '../shared/validation';
import { BrowseDrawerComponent } from './drawers/browse.drawer';
import { EditorDrawersService } from './drawers/editor-drawer';
import { LibrarySettingsDrawerComponent } from './drawers/library-settings.drawer';
import { FormState } from './form-parts';
import { PanelPlacement } from './points/panel-placement';
import { PointPanelComponent } from './points/point-panel.component';
import { PointsTableComponent, saveCsv } from './points/points-table.component';

/**
 * The form view of a point library (contract §3.4): its points in the points table and point
 * panel, as a connector file shows a device's, without devices, a connection line or last values;
 * its `[library]` settings in Library settings, a bottom drawer. It emits each edit as a whole new
 * configuration, and the editor writes that into the file's text.
 */
@Component({
  selector: 'tdot-library-form',
  imports: [CoreModule, PointsTableComponent, PointPanelComponent],
  providers: [FormState],
  host: { class: 'd-block' },
  template: `
    <div class="d-flex a-i-center gap-8 m-b-8">
      <i c8yIcon="book" class="text-muted"></i>
      <span>{{ line() }}</span>
      <button type="button" class="btn btn-default btn-sm m-l-auto" (click)="openSettings()">
        <i c8yIcon="cog"></i> {{ 'Library settings' | translate }}
        @if (settingsError()) {
          <i class="text-danger m-l-4" c8yIcon="exclamation-circle" role="img" [attr.aria-label]="'Has problems' | translate"></i>
        }
      </button>
    </div>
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
        [canBrowse]="protocol() === 'opcua'"
        [confirmRemove]="confirmRemove"
        (open)="openPoint($event)"
        (enterPanel)="placement.focusPanel()"
        (add)="addPointHere()"
        (addFromNamespace)="pointsFromNamespace.emit()"
        (exportList)="exportList()"
      />
      @if (open(); as view) {
        <tdot-point-panel
          class="flex-grow min-width-0"
          [class.tdot-panel-beside]="!compact()"
          [view]="view"
          [context]="openContext()!"
          [deviceType]="libraryType()"
          [protocol]="protocol()"
          [grouped]="false"
          [hasPrevious]="!!neighbour(-1)"
          [hasNext]="!!neighbour(1)"
          [serverType]="serverTypes().get(view.key)"
          (closed)="closePanel()"
          (move)="move($event)"
          (browse)="browse(view)"
        />
      }
    </div>
    @if (!views().length) {
      <p class="text-muted p-8">{{ 'A library needs at least one point.' | translate }}</p>
    }
  `,
})
export class LibraryFormComponent {
  private readonly drawers = inject(EditorDrawersService);
  private readonly modal = inject(ModalService);
  readonly state = inject(FormState);
  readonly table = viewChild(PointsTableComponent);

  readonly config = input.required<Config>();
  readonly problems = input<readonly FieldProblem[]>([], { alias: 'errors' });
  /** Whether the protocol can no longer change: once the library is saved, its type names it. */
  readonly protocolFixed = input(false);
  /** The file's name without `.toml`. */
  readonly fileName = input('');
  /** How the host checks the file, so that Library settings check their copy the same way. */
  readonly checkOptions = input<FileCheckOptions>();
  readonly configChange = output<Config>();
  /** "From namespace" (OPC UA libraries). */
  readonly pointsFromNamespace = output<void>();

  protected readonly placement = new PanelPlacement();
  /** Too narrow for the panel beside the table. */
  readonly compact = this.placement.compact;
  readonly openKey = signal<string | undefined>(undefined);
  readonly serverTypes = signal<ReadonlyMap<string, string>>(new Map());

  readonly protocol = this.state.protocol;
  readonly library = computed<Config>(() => this.config()['library'] ?? {});
  readonly libraryType = computed(() => (typeof this.library()['type'] === 'string' ? this.library()['type'] : undefined));
  /** "OPC UA · Type pump-v2 · Version 1.2". */
  readonly line = computed(() => {
    const lib = this.library();
    return [
      this.protocol() ? protocolInfo(this.protocol()).label : 'No protocol',
      lib['type'] ? `Type ${lib['type']}` : undefined,
      lib['version'] ? `Version ${lib['version']}` : undefined,
    ]
      .filter(Boolean)
      .join(' · ');
  });
  readonly rows = computed(() => libraryRows(this.config()));
  readonly views = computed<PointView[]>(() => this.rows().map(row => pointView(row, contextOf(this.config(), undefined, row), this.protocol(), false)));
  readonly open = computed(() => this.views().find(v => v.key === this.openKey()));
  readonly openContext = computed(() => {
    const view = this.open();
    return view ? contextOf(this.config(), undefined, view) : undefined;
  });
  readonly errorKeys = computed(() => {
    const paths = [...this.state.errors().keys()];
    return new Set(this.rows().filter(r => r.path && paths.some(p => p === r.path || p.startsWith(`${r.path}/`))).map(r => r.key));
  });
  /** A problem outside the points: Library settings show it. */
  readonly settingsError = computed(() => [...this.state.errors().keys()].some(p => !p.startsWith('/point/')));

  readonly confirmRemove = async (keys: string[]): Promise<boolean> => {
    const indexes = this.rows().filter(r => keys.includes(r.key) && r.index !== undefined).map(r => r.index!);
    if (!indexes.length) {
      return false;
    }
    const n = indexes.length;
    const ok = await this.modal
      .confirm(n === 1 ? gettext('Delete point?') : gettext('Delete points?'), `${n} ${n === 1 ? 'point leaves' : 'points leave'} the library.`, Status.DANGER, {
        ok: gettext('Delete'),
        cancel: gettext('Cancel'),
      })
      .then(r => r !== false)
      .catch(() => false);
    if (ok) {
      this.openKey.set(undefined);
      this.state.edit(config => withoutLibraryPoints(config, indexes));
    }
    return ok;
  };

  constructor() {
    this.state.bind({
      config: () => this.config(),
      problems: () => this.problems(),
      apply: next => this.configChange.emit(next),
    });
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
    const before = Array.isArray(this.config()['point']) ? this.config()['point'].length : 0;
    this.state.edit(config => addLibraryPoint(config));
    this.openPoint(`own:${before}`);
  }

  exportList(): void {
    const text = exportPointList(this.protocol(), this.rows().map(r => ({ point: r.point, kinds: r.kinds })));
    saveCsv(`${this.fileName() || 'points'}.csv`, text);
  }

  async openSettings(): Promise<void> {
    const result = await this.drawers.open(LibrarySettingsDrawerComponent, {
      config: this.config(),
      kind: 'library',
      checkOptions: this.checkOptions(),
      fileName: this.fileName(),
      protocolFixed: this.protocolFixed(),
    });
    if (result) {
      this.state.edit(() => result);
    }
  }

  /** Browse: the node's address and data type, in the library's namespace numbering, as one edit. */
  async browse(view: PointView): Promise<void> {
    const result = await this.drawers.open(BrowseDrawerComponent, { protocol: this.protocol(), endpoint: '' });
    const path = view.path;
    if (!result || !path) {
      return;
    }
    this.state.edit(config => withBrowsedNode(config, path, '/library/namespaces', result.point, result.namespaces));
    if (result.serverType) {
      this.serverTypes.update(m => new Map(m).set(view.key, `Server: ${result.serverType}`));
    }
  }
}
