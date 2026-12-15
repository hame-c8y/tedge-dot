import { Component, computed, signal } from '@angular/core';
import { CoreModule } from '@c8y/ngx-components';

import type { Config } from '../../generated/config-builder';
import type { PointSource } from '../../shared/add-device';
import type { LibraryCatalog } from '../../shared/libraries';
import { type ParsedList, leaveOutTaken, parsePointList } from '../../shared/point-list';
import { type PointRow, libraryClashes, libraryRows } from '../../shared/points-model';
import { FormInputComponent, type InputOption } from '../form-parts';
import { type NewPoint, NewPointsComponent, PointListFieldComponent } from '../points/new-points.component';
import { DRAWER_COLUMNS, DrawerFrameComponent } from './drawer-parts';
import { EditorDrawer } from './editor-drawer';

/** What Add points gives back: a library to reference, or the points of a list. */
export type NewPoints = { library: string } | { points: Config[] };

/**
 * Add points to a device or library from a point library or a pasted list, as the Points step of
 * Add device does (design.md "Add points"). Nothing is in the file before Add, which the form then
 * writes as one edit. A list never replaces a point: a row whose id the device has is left out.
 */
@Component({
  selector: 'tdot-add-points',
  imports: [CoreModule, DrawerFrameComponent, FormInputComponent, NewPointsComponent, PointListFieldComponent],
  host: { style: 'display: contents' },
  template: `
    <tdot-drawer-frame [title]="'Add points'" [subtitle]="of" [buttons]="false">
      @if (source === 'list') {
        <tdot-point-list-field [protocol]="protocol" [(text)]="text" [parsed]="parsed()" />
      } @else if (options().length) {
        <div class="row d-flex flex-wrap">
          <tdot-input
            [label]="'Point library' | translate"
            kind="choice"
            [options]="options()"
            [value]="library()"
            [placeholder]="'Choose a library' | translate"
            [hint]="library() ? undefined : ('Required' | translate)"
            [columns]="columns"
            (valueChange)="library.set($any($event))"
          />
        </div>
        @if (points().length) {
          <tdot-new-points [protocol]="protocol" [points]="points()" [notes]="notes()" />
        }
      } @else {
        <p class="text-muted">{{ (refs.length ? 'The device uses every point library of this protocol.' : 'No point library of this protocol.') | translate }}</p>
      }

      <ng-container footer>
        <button type="button" class="btn btn-default" (click)="cancel()">{{ 'Cancel' | translate }}</button>
        <button type="button" class="btn btn-primary" [disabled]="!toAdd()" (click)="add()">{{ 'Add' | translate }}</button>
      </ng-container>
    </tdot-drawer-frame>
  `,
})
export class AddPointsDrawerComponent extends EditorDrawer<NewPoints> {
  // initialState
  source: Exclude<PointSource, 'server'> = 'list';
  protocol = '';
  /** The device, or the library's file, the points go to. */
  of = '';
  /** The points it has, with the inherited ones. */
  rows: readonly PointRow[] = [];
  /** The libraries the device references already. */
  refs: readonly string[] = [];
  catalog?: LibraryCatalog;
  /** What the reason at a row with a taken id says. */
  taken = 'Already on the device';

  readonly columns = DRAWER_COLUMNS;
  readonly library = signal<string | undefined>(undefined);
  readonly text = signal('');

  readonly options = computed<InputOption[]>(() =>
    (this.catalog?.names(this.protocol) ?? []).filter(n => !this.refs.includes(n)).map(n => ({ value: n, label: n }))
  );
  readonly points = computed<NewPoint[]>(() => {
    const name = this.library();
    const config = name ? this.catalog?.get(this.protocol, name)?.config : undefined;
    return config ? libraryRows(config).map(r => ({ key: r.key, base: r.point, point: r.point, editable: false })) : [];
  });
  /** What the library changes, for the ids the device has already. */
  readonly notes = computed(() => {
    const ids = new Set(this.points().map(p => p.point['id']));
    return new Map([...libraryClashes(this.rows)].filter(([id]) => ids.has(id)));
  });
  readonly parsed = computed<ParsedList>(() => {
    if (!this.text().trim()) {
      return { rows: [] };
    }
    const parsed = parsePointList(this.text(), this.protocol);
    return { ...parsed, rows: leaveOutTaken(parsed.rows, new Set(this.rows.map(r => r.id)), this.taken) };
  });
  /** What Add gives; undefined while there is nothing to add. */
  readonly toAdd = computed<NewPoints | undefined>(() => {
    if (this.source === 'library') {
      const library = this.library();
      return library ? { library } : undefined;
    }
    const points = this.parsed().rows.flatMap(r => (r.point ? [r.point] : []));
    return points.length ? { points } : undefined;
  });

  protected unapplied(): boolean {
    return !!this.library() || !!this.text().trim();
  }

  add(): void {
    const result = this.toAdd();
    if (result) {
      this.finish(result);
    }
  }
}
