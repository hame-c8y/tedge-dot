/**
 * How the editor's form fits narrow screens (design.md "Small screens"). A form narrower than
 * COMPACT_FORM shows the open point's panel in place of the points table and the devices, from six
 * on, as a select; a points table too narrow for its columns gives up Last value first, then Data
 * reporting, then Address.
 */

/** Below this width, in pixels, a form has no room for a panel or a device list beside the table. */
export const COMPACT_FORM = 600;

export function isCompactForm(width: number): boolean {
  return width < COMPACT_FORM;
}

/** The columns a points table can give up, in the order it gives them up. */
export type OptionalColumn = 'lastValue' | 'reporting' | 'address';
export const DROP_ORDER: readonly OptionalColumn[] = ['lastValue', 'reporting', 'address'];

/**
 * The optional columns that fit `width`: `base` is what the columns that always show need, and
 * `minimums` what each optional one needs. Columns not in `present` never show.
 */
export function fittingColumns(
  width: number,
  base: number,
  minimums: Readonly<Record<OptionalColumn, number>>,
  present: ReadonlySet<OptionalColumn>
): Set<OptionalColumn> {
  const shown = new Set(present);
  let need = base + [...shown].reduce((sum, c) => sum + minimums[c], 0);
  for (const column of DROP_ORDER) {
    if (need <= width) {
      break;
    }
    if (shown.delete(column)) {
      need -= minimums[column];
    }
  }
  return shown;
}
