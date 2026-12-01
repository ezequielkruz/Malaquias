import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANNUAL_MONTH_RANGES,
  getAnnualMonthRangeConfig,
  getLatestInvestmentForIndices,
  sumMonthsForIndices,
} from './annualRange';

test('ANNUAL_MONTH_RANGES defines the four expected month slices', () => {
  assert.equal(ANNUAL_MONTH_RANGES.length, 4);
  assert.deepEqual(getAnnualMonthRangeConfig('all').monthIndices, [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
  ]);
  assert.deepEqual(getAnnualMonthRangeConfig('h1').monthIndices, [
    0, 1, 2, 3, 4, 5,
  ]);
  assert.deepEqual(getAnnualMonthRangeConfig('h2').monthIndices, [
    6, 7, 8, 9, 10, 11,
  ]);
  assert.deepEqual(getAnnualMonthRangeConfig('recent').monthIndices, [
    9, 10, 11,
  ]);
});

test('sumMonthsForIndices sums only displayed months accurately in cents', () => {
  const months = [
    100.1, 200.2, 300.3, 400.4, 500.5, 600.6,
    700.7, 800.8, 900.9, 1000.15, 1100.25, 1200.6,
  ];

  assert.equal(
    sumMonthsForIndices(months, getAnnualMonthRangeConfig('h1').monthIndices),
    2102.1,
  );
  assert.equal(
    sumMonthsForIndices(months, getAnnualMonthRangeConfig('h2').monthIndices),
    5703.4,
  );
  assert.equal(
    sumMonthsForIndices(
      months,
      getAnnualMonthRangeConfig('recent').monthIndices,
    ),
    3301,
  );
  assert.equal(
    sumMonthsForIndices(months, getAnnualMonthRangeConfig('all').monthIndices),
    7805.5,
  );
});

test('getLatestInvestmentForIndices picks the latest non-null balance inside the selected range', () => {
  const balances: Array<number | null> = [
    null,
    5000,
    5200,
    null,
    6000,
    null,
    6500,
    7000,
    7200,
    7500,
    8000,
    null,
  ];

  assert.equal(
    getLatestInvestmentForIndices(
      balances,
      getAnnualMonthRangeConfig('h1').monthIndices,
    ),
    6000,
  );
  assert.equal(
    getLatestInvestmentForIndices(
      balances,
      getAnnualMonthRangeConfig('h2').monthIndices,
    ),
    8000,
  );
  assert.equal(
    getLatestInvestmentForIndices(
      balances,
      getAnnualMonthRangeConfig('recent').monthIndices,
    ),
    8000,
  );
  assert.equal(
    getLatestInvestmentForIndices(
      Array(12).fill(null),
      getAnnualMonthRangeConfig('recent').monthIndices,
    ),
    null,
  );
});
