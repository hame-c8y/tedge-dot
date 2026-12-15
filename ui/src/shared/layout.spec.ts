import { COMPACT_FORM, type OptionalColumn, fittingColumns, isCompactForm } from './layout';

const MIN: Record<OptionalColumn, number> = { address: 90, reporting: 120, lastValue: 90 };
const ALL = new Set<OptionalColumn>(['address', 'reporting', 'lastValue']);
const BASE = 304;

describe('isCompactForm', () => {
  it('is compact below the threshold only', () => {
    expect(isCompactForm(COMPACT_FORM - 1)).toBe(true);
    expect(isCompactForm(COMPACT_FORM)).toBe(false);
    expect(isCompactForm(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('fittingColumns', () => {
  it('keeps every column that fits', () => {
    expect(fittingColumns(604, BASE, MIN, ALL)).toEqual(ALL);
  });

  it('gives up Last value first', () => {
    expect(fittingColumns(603, BASE, MIN, ALL)).toEqual(new Set(['address', 'reporting']));
  });

  it('then Data reporting', () => {
    expect(fittingColumns(513, BASE, MIN, ALL)).toEqual(new Set(['address']));
  });

  it('then Address', () => {
    expect(fittingColumns(393, BASE, MIN, ALL)).toEqual(new Set());
    expect(fittingColumns(0, BASE, MIN, ALL)).toEqual(new Set());
  });

  it('counts only the columns that are present', () => {
    const noLastValue = new Set<OptionalColumn>(['address', 'reporting']);
    expect(fittingColumns(514, BASE, MIN, noLastValue)).toEqual(noLastValue);
    expect(fittingColumns(513, BASE, MIN, noLastValue)).toEqual(new Set(['address']));
  });

  it('shows nothing that is not present', () => {
    expect(fittingColumns(2000, BASE, MIN, new Set())).toEqual(new Set());
  });
});
