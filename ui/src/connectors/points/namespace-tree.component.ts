import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { CoreModule } from '@c8y/ngx-components';

import { type NamespaceIndex, type NamespaceNode, type TreeRow, treeRows, visibleNodes } from '../../shared/namespace-file';
import { type Selection, checkState, pointKeysTaken, toggleNode } from '../../shared/namespace-points';

/**
 * A namespace file's tree, searchable. In `pick` mode a node with points is picked, as Browse in
 * a point's drawer does; in `check` mode nodes are ticked, as Add device's Browse server does, with
 * the namespace picker's selection rules.
 */
@Component({
  selector: 'tdot-namespace-tree',
  imports: [CoreModule],
  host: { class: 'd-flex d-col min-height-0' },
  template: `
    <div class="input-group input-group-sm m-b-8">
      <input type="search" class="form-control" [placeholder]="'Search nodes' | translate" [attr.aria-label]="'Search nodes' | translate" [value]="term()" (input)="term.set($any($event.target).value)" />
      <span class="input-group-addon"><i c8yIcon="search"></i></span>
    </div>
    <ul class="list-unstyled m-0 inner-scroll flex-grow" role="tree" [attr.aria-label]="'Namespace' | translate">
      @for (row of rows(); track row.id) {
        @let node = nodeOf(row.id);
        <li role="treeitem" class="d-flex a-i-center p-t-4 p-b-4" [attr.aria-level]="row.depth + 1" [attr.aria-expanded]="row.hasChildren ? row.expanded : null" [style.padding-left.px]="row.depth * 16">
          @if (row.hasChildren) {
            <button type="button" class="btn-clean m-r-4" [attr.aria-label]="(row.expanded ? 'Close' : 'Open') | translate" (click)="toggle(row)">
              <i [c8yIcon]="row.expanded ? 'chevron-down' : 'chevron-right'"></i>
            </button>
          } @else {
            <span class="m-r-4" style="display: inline-block; width: 14px"></span>
          }
          @if (mode() === 'check') {
            <label class="c8y-checkbox m-r-4" [title]="takes(row.id) ? '' : ('No points' | translate)">
              <input type="checkbox" [checked]="stateOf(row.id) === 'all'" [indeterminate]="stateOf(row.id) === 'some'" [disabled]="!takes(row.id)" (change)="check(row.id)" />
              <span></span>
            </label>
          }
          <button
            type="button"
            class="btn-clean text-left flex-grow text-truncate"
            [class.text-muted]="!takes(row.id)"
            [class.text-bold]="row.id === picked()"
            [attr.aria-current]="row.id === picked() ? 'true' : null"
            [disabled]="mode() === 'pick' && !takes(row.id)"
            (click)="mode() === 'pick' ? pick.emit(row.id) : row.hasChildren && toggle(row)"
          >
            {{ node?.display_name || node?.browse_name || row.id }}
          </button>
          <small class="text-muted text-nowrap m-l-8">{{ node?.datatype }}{{ node && writable(node) ? ' · writable' : '' }}</small>
        </li>
      } @empty {
        <li class="text-muted p-8">{{ 'No node matches.' | translate }}</li>
      }
    </ul>
  `,
})
export class NamespaceTreeComponent {
  readonly index = input.required<NamespaceIndex>();
  readonly mode = input<'pick' | 'check'>('pick');
  /** Pick mode: the picked node. */
  readonly picked = input<string>();
  /** Check mode: the checked point keys. */
  readonly selection = input<Selection>(new Map());
  readonly pick = output<string>();
  readonly selectionChange = output<Map<string, object>>();

  readonly term = signal('');
  private readonly expanded = signal<ReadonlySet<string>>(new Set());
  private readonly collapsed = signal<ReadonlySet<string>>(new Set());

  readonly visible = computed(() => {
    const text = this.term().trim();
    return text ? visibleNodes(this.index(), { text }) : undefined;
  });
  readonly rows = computed<TreeRow[]>(() => treeRows(this.index(), this.expanded(), this.visible(), this.collapsed()));

  constructor() {
    // Another file: its roots and their children show at first.
    effect(() => {
      const roots = this.index().roots;
      untracked(() => {
        this.expanded.set(new Set(roots));
        this.collapsed.set(new Set());
      });
    });
  }

  nodeOf(id: string): NamespaceNode | undefined {
    return this.index().byId.get(id);
  }

  takes(id: string): boolean {
    return pointKeysTaken(this.index(), id).length > 0;
  }

  stateOf(id: string) {
    return checkState(this.index(), this.selection(), id);
  }

  writable(node: NamespaceNode): boolean {
    return ((node.user_access_level ?? node.access_level ?? 0) & 2) === 2;
  }

  toggle(row: TreeRow): void {
    if (this.visible()) {
      const next = new Set(this.collapsed());
      row.expanded ? next.add(row.id) : next.delete(row.id);
      this.collapsed.set(next);
    } else {
      const next = new Set(this.expanded());
      row.expanded ? next.delete(row.id) : next.add(row.id);
      this.expanded.set(next);
    }
  }

  check(id: string): void {
    this.selectionChange.emit(toggleNode(this.index(), this.selection(), id));
  }
}
