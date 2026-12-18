import { Component, Injectable, Injector, Provider, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import type { IManagedObject } from '@c8y/client';
import { CoreModule } from '@c8y/ngx-components';
import { gettext } from '@c8y/ngx-components/gettext';

import type { Config } from '../../generated/config-builder';
import type { NamespaceIndex } from '../../shared/namespace-file';
import { type PointChange, checkedIds, keptIn, rekeyed, scanTable } from '../../shared/namespace-points';
import type { PointKind } from '../../shared/point-meta';
import { MovedPoint, type ReadPoint, TickedPoint, idProblems, readNodes } from '../../shared/scan-points';
import { FillDrawerDirective } from '../drawers/drawer-parts';
import { NamespaceTreeComponent } from './namespace-tree.component';
import { type NewPoint, NewPointsComponent } from './new-points.component';
import { ScanChoiceComponent, ScanChoiceState } from './scan-choice.component';

/**
 * What nodes of a namespace file become (design.md of browse-server-drawer, D2): the chosen file,
 * the ticked keys, the kinds and the IDs the user changed. Browse server and Add device provide
 * one each, so that the same nodes give the same points in both, and Add device's Points step
 * finds its ticks again after Library.
 */
@Injectable()
export class ScanPointsState extends ScanChoiceState {
  readonly selection = signal<ReadonlyMap<string, PointChange>>(new Map());
  readonly kinds = signal<ReadonlyMap<string, PointKind>>(new Map());
  /** The IDs the user gave, by key: apart from the ticks, so that typing one leaves the tree's checkboxes alone. */
  readonly ids = signal<ReadonlyMap<string, string>>(new Map());
  /** The points the device or library reads already, and the IDs it has, with what to say. */
  readonly reads = signal<readonly ReadPoint[]>([]);
  readonly taken = signal<ReadonlyMap<string, string>>(new Map());
  /** The device's or library's namespace table, in whose numbering Add writes the addresses. */
  readonly table = signal<readonly string[] | undefined>(undefined);

  /** The nodes read already, by point key, with their note. */
  readonly read = computed(() => {
    const index = this.index();
    return index ? readNodes(index, this.reads()) : new Map<string, string>();
  });
  /** The ticked keys in tree order, with their proposed IDs. */
  private readonly keys = computed(() => {
    const index = this.index();
    return index ? checkedIds(index, this.selection()) : [];
  });
  /** The new points in tree order; what each becomes is suggested from the node, not from a changed ID. */
  readonly points = computed<TickedPoint[]>(() => {
    const index = this.index();
    if (!index) {
      return [];
    }
    const kinds = this.kinds();
    const ids = this.ids();
    return this.keys().map(({ key, id }) => new TickedPoint(index, key, id, ids.get(key), kinds.get(key)));
  });
  /** The table Add writes with: the device's or library's, and what the ticked points need, in tree order. */
  private readonly destination = computed(() => {
    const index = this.index();
    const table = this.table();
    return index && table ? scanTable(index, this.keys().map(k => k.key), table) : undefined;
  });
  /** The new points with their addresses as Add writes them: in the numbering of the table, if there is one. */
  readonly shown = computed<NewPoint[]>(() => {
    const to = this.destination();
    const from = this.namespaces();
    if (!to) {
      return this.points();
    }
    const table = [...to];
    return this.points().map(p => new MovedPoint(p, from, table));
  });
  readonly problems = computed(() => idProblems(this.points(), this.taken()));
  readonly namespaces = computed(() => this.index()?.file.namespaces ?? []);

  /** Ticks from the tree: a point no longer ticked loses what the user changed at it. */
  select(next: ReadonlyMap<string, PointChange>): void {
    this.selection.set(next);
    this.kinds.set(onlyIn(this.kinds(), next));
    this.ids.set(onlyIn(this.ids(), next));
  }

  setId(key: string, id: string): void {
    this.ids.update(ids => new Map(ids).set(key, id));
  }

  setKind(key: string, kind: PointKind): void {
    this.kinds.update(k => new Map(k).set(key, kind));
  }

  remove(key: string): void {
    const next = new Map(this.selection());
    next.delete(key);
    this.select(next);
  }

  /** The new points as the file gets them. */
  result(): Config[] {
    return this.points().map(p => p.point);
  }

  protected override opened(index: NamespaceIndex | undefined, before: NamespaceIndex | undefined): void {
    // The ticks, IDs and kinds go with the point at the same address in the new scan.
    const moved = index && before ? keptIn(before, index, this.selection().keys()) : new Map<string, string>();
    this.selection.set(rekeyed(this.selection(), moved));
    this.ids.set(rekeyed(this.ids(), moved));
    this.kinds.set(rekeyed(this.kinds(), moved));
  }
}

/** The entries whose key is ticked; the same map when all are. */
function onlyIn<T>(map: ReadonlyMap<string, T>, ticked: ReadonlyMap<string, unknown>): ReadonlyMap<string, T> {
  return [...map.keys()].every(k => ticked.has(k)) ? map : new Map([...map].filter(([k]) => ticked.has(k)));
}

/** A drawer's ScanPointsState, which its choice of the namespace file uses too. */
export const SCAN_POINTS_PROVIDERS: Provider[] = [ScanPointsState, { provide: ScanChoiceState, useExisting: ScanPointsState }];

/**
 * The part of Browse server and Add device where nodes become points: the choice of the namespace
 * file, the tree and the table of new points, side by side, or the table below on a narrow screen.
 * Its state is the host's `ScanPointsState`.
 */
@Component({
  selector: 'tdot-scan-points',
  imports: [CoreModule, FillDrawerDirective, NamespaceTreeComponent, NewPointsComponent, ScanChoiceComponent],
  host: { class: 'd-block' },
  template: `
    <tdot-scan-choice [gateway]="gateway()" [device]="device()" [installed]="installed()" [ofLibrary]="ofLibrary()" [openLabel]="openLabel()">
      <ng-content />
    </tdot-scan-choice>
    @if (state.index(); as ix) {
      <div class="row">
        <div class="col-xs-12 col-md-6 m-b-16">
          <tdot-namespace-tree [index]="ix" mode="check" [selection]="state.selection()" [read]="state.read()" tdotFillDrawer (selectionChange)="state.select($event)" />
        </div>
        <div class="col-xs-12 col-md-6">
          @if (state.points().length) {
            <tdot-new-points
              [protocol]="state.protocol()"
              [points]="state.shown()"
              [editable]="true"
              [fromScan]="true"
              [problems]="state.problems()"
              (kindChange)="state.setKind($event.key, $event.kind)"
              (idChange)="state.setId($event.key, $event.id)"
              (remove)="remove($event)"
            />
          } @else {
            <p class="text-muted p-8">{{ empty | translate }}</p>
          }
        </div>
      </div>
    } @else if (state.fileId() && !state.fileError()) {
      <c8y-loading />
    }
  `,
})
export class ScanPointsComponent {
  readonly state = inject(ScanPointsState);
  private readonly injector = inject(Injector);
  private readonly tree = viewChild(NamespaceTreeComponent);

  /** On a gateway's tab: the gateway, which can scan. */
  readonly gateway = input<IManagedObject>();
  readonly device = input<string>();
  readonly installed = input(true);
  readonly ofLibrary = input(false);
  readonly openLabel = input<string>(gettext('Browse server'));

  readonly empty = gettext('Tick the nodes to read.');

  /** Removes a new point; with the last one gone, the focus goes back to the tree, as the table goes too. */
  remove(key: string): void {
    this.state.remove(key);
    if (!this.state.points().length) {
      afterNextRender(() => this.tree()?.focus(), { injector: this.injector });
    }
  }
}
