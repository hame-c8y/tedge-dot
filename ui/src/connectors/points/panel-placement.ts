import { DestroyRef, ElementRef, Injector, type Signal, afterNextRender, computed, inject, signal } from '@angular/core';

import { isCompactForm } from '../../shared/layout';

/**
 * The calling component's width, kept current by a ResizeObserver; infinite until the first
 * render. The host must not be inline, or its width is 0. Call it in an injection context.
 */
export function hostWidth(): Signal<number> {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const width = signal(Number.POSITIVE_INFINITY);
  const observer = new ResizeObserver(([entry]) => width.set(entry.contentRect.width));
  afterNextRender(() => observer.observe(host));
  inject(DestroyRef).onDestroy(() => observer.disconnect());
  return width.asReadonly();
}

/**
 * Where a form shows the open point's panel, and where the focus goes. Beside the points table, or
 * in a compact form (shared/layout.ts) in the table's place: there opening a point shows the
 * panel's top and puts the focus on it, and closing it shows the point's row again. Enter on the
 * open point puts the focus on its panel; closing the panel from inside puts it back on the rows.
 * Create it in the form's field initializers.
 */
export class PanelPlacement {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly width = hostWidth();
  /** The form is too narrow for a panel or a device list beside the table. */
  readonly compact = computed(() => isCompactForm(this.width()));

  /** A point opened, or the panel moved to another one. */
  opened(): void {
    if (this.compact()) {
      this.afterRender(() => {
        const panel = this.panel();
        panel?.scrollIntoView({ block: 'start' });
        // The table it replaced had the focus, unless a button of the panel moved it.
        if (panel && !panel.contains(document.activeElement)) {
          this.focusPanel();
        }
      });
    }
  }

  /** Puts the focus on the open point's panel, which a screen reader announces by the point's id. */
  focusPanel(): void {
    this.panel()?.querySelector<HTMLElement>('[role="region"]')?.focus({ preventScroll: this.compact() });
  }

  /** The panel of point `key` closed. */
  closed(key: string | undefined): void {
    const fromPanel = !!document.activeElement?.closest('tdot-point-panel');
    this.afterRender(() => {
      if (fromPanel || document.activeElement === document.body) {
        this.host.querySelector<HTMLElement>('tdot-points-table .tdot-points-grid')?.focus({ preventScroll: true });
      }
      if (key && this.compact()) {
        this.host.querySelector(`[data-point="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'center' });
      }
    });
  }

  private panel(): HTMLElement | null {
    return this.host.querySelector('tdot-point-panel');
  }

  private afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.injector });
  }
}
