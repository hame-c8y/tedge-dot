import { DestroyRef, ElementRef, type Signal, afterNextRender, inject, signal } from '@angular/core';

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
