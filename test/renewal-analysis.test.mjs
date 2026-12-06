import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRenewals, example, preview } from '../renewal-analysis.mjs';

test('annualizes the proposed renewal and flags a deadline inside the review window', () => {
  const result = analyzeRenewals(example);
  assert.equal(result.counts.increases, 2);
  assert.equal(result.subscriptions[0].annualized_cost_change, '432');
  assert.equal(result.current_annualized_total, '9792');
  assert.equal(result.renewal_annualized_total, '13104');
  assert.equal(result.annualized_cost_change_total, '3312');
  assert.equal(result.subscriptions[0].status, 'review_increase_before_deadline');
});

test('free preview processes only the first row', () => {
  const result = preview(example);
  assert.equal(result.counts.subscriptions, 1);
});

test('rejects impossible dates and duplicate ids', () => {
  assert.throws(() => analyzeRenewals({ ...example, as_of: '2027-02-30' }), /real YYYY-MM-DD/);
  assert.throws(() => analyzeRenewals({ ...example, subscriptions: [example.subscriptions[0], example.subscriptions[0]] }), /Duplicate subscription/);
});

test('rejects an empty paid report', () => {
  assert.throws(() => analyzeRenewals({ ...example, subscriptions: [] }), /1 to 500 rows/);
});
