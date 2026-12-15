/**
 * How the editor's form fits narrow screens (design.md "Small screens"). A form narrower than
 * COMPACT_FORM shows the devices, from six on, as a select, and a points table too narrow for its
 * columns leaves out Last value.
 */

/**
 * Below this width, in pixels, a form has no room for a device list beside the table: 260 for the
 * list, 16 between them and 352 for the table's columns without Last value.
 */
export const COMPACT_FORM = 640;

export function isCompactForm(width: number): boolean {
  return width < COMPACT_FORM;
}

/** Whether Last value fits a table of `width` pixels beside the columns that always show. */
export function lastValueFits(width: number, always: number, lastValue: number): boolean {
  return width >= always + lastValue;
}
