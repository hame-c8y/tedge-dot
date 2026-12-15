import { Component, computed, effect, inject, input, output, untracked } from '@angular/core';
import { CoreModule } from '@c8y/ngx-components';
import { CollapseDirective } from 'ngx-bootstrap/collapse';

import { FormState } from '../form-parts';

/**
 * The Codex markup of a bottom drawer's content: the title in `card-header` as `drawerTitle`, the
 * body in `inner-scroll`, and Cancel and Apply centered in `card-footer`. A drawer with other
 * buttons, such as Add device's steps, projects its own into `[footer]`, and controls beside the
 * title, such as a point's arrows, into `[header]`.
 */
@Component({
  selector: 'tdot-drawer-frame',
  imports: [CoreModule],
  host: { style: 'display: contents' },
  template: `
    <div class="card-header separator d-flex a-i-center gap-16">
      <div class="min-width-0">
        <span class="h4 card-title text-truncate" [class.d-block]="stacked()" id="drawerTitle">
          {{ title() | translate }}
          @if (subtitle() && !stacked()) {
            <span class="text-muted text-monospace small m-l-8">{{ subtitle() }}</span>
          }
        </span>
        @if (subtitle() && stacked()) {
          <small class="d-block text-muted text-truncate">{{ subtitle() }}</small>
        }
      </div>
      <ng-content select="[header]" />
    </div>
    <div class="inner-scroll flex-grow">
      <div class="card-block">
        <ng-content />
      </div>
    </div>
    <div class="card-footer text-center p-24 separator flex-no-shrink">
      <ng-content select="[footer]" />
      @if (buttons()) {
        <button type="button" class="btn btn-default" (click)="cancel.emit()">{{ 'Cancel' | translate }}</button>
        <button type="button" class="btn btn-primary" (click)="apply.emit()">{{ applyLabel() | translate }}</button>
      }
    </div>
  `,
})
export class DrawerFrameComponent {
  readonly title = input.required<string>();
  /** The file or device the drawer is about. */
  readonly subtitle = input<string>();
  /** The subtitle below the title, for a drawer with controls beside them in `[header]`. */
  readonly stacked = input(false);
  /** Cancel and Apply; off for a drawer that projects its own buttons. */
  readonly buttons = input(true);
  readonly applyLabel = input('Apply');
  readonly cancel = output<void>();
  readonly apply = output<void>();
}

/**
 * A section of a settings drawer: its title and a few words on the left, its fields on the right.
 * With `fold`, the title opens and closes the fields, and a closed section shows `summary`. A fold
 * opens by itself when `defaultOpen` holds, such as a value inside being set or having a problem,
 * and then stays open until the drawer closes.
 */
@Component({
  selector: 'tdot-drawer-section',
  imports: [CoreModule, CollapseDirective],
  host: { class: 'd-block separator-bottom p-t-16 p-b-8' },
  template: `
    <div class="row">
      <div class="col-xs-12 col-md-3">
        @if (fold(); as key) {
          <button
            type="button"
            class="btn-clean text-left text-medium m-b-4"
            [attr.aria-expanded]="open()"
            [attr.aria-controls]="regionId()"
            (click)="state?.toggle(key, defaultOpen())"
          >
            {{ title() | translate }} <i class="m-l-4" [c8yIcon]="open() ? 'chevron-up' : 'chevron-down'"></i>
          </button>
        } @else {
          <p class="text-medium m-b-4" role="heading" aria-level="3">{{ title() | translate }}</p>
        }
        @if (description(); as d) {
          <p class="text-muted small">{{ d | translate }}</p>
        }
      </div>
      <div class="col-xs-12 col-md-9">
        @if (fold() && !open() && summary(); as s) {
          <p class="text-muted p-t-4">{{ s | translate }}</p>
        }
        <div class="collapse" role="region" [id]="regionId()" [collapse]="!open()" [isAnimated]="true">
          <div class="row d-flex flex-wrap">
            <ng-content />
          </div>
        </div>
      </div>
    </div>
  `,
})
export class DrawerSectionComponent {
  readonly state = inject(FormState, { optional: true });
  readonly title = input.required<string>();
  readonly description = input<string>();
  /** The key the open state is kept under; without it, the section is always open. */
  readonly fold = input<string>();
  readonly defaultOpen = input(false);
  /** What a closed fold shows, such as the names of its fields. */
  readonly summary = input<string>();
  readonly open = computed(() => {
    const key = this.fold();
    return !key || !this.state || this.state.isOpen(key, this.defaultOpen());
  });
  readonly regionId = computed(() => `tdot-drawer-${(this.fold() ?? this.title()).replace(/[^a-z0-9]+/gi, '-')}`);

  constructor() {
    effect(() => {
      const key = this.fold();
      if (key && this.defaultOpen()) {
        untracked(() => this.state?.keepOpen(key));
      }
    });
  }
}

/** The fields of the settings drawers: three to a row next to the section's title. */
export const DRAWER_COLUMNS = 'col-xs-12 col-sm-6 col-md-4';
