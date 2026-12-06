const MONEY = /^\d+(?:\.\d{1,4})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const fail = message => { throw new Error(message); };
const validDate = value => { if (typeof value !== 'string' || !DATE.test(value)) return false; const d = new Date(`${value}T00:00:00Z`); return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === value; };
function units(value, label) {
  if (typeof value !== 'string' || !MONEY.test(value)) fail(`${label} must be a non-negative decimal string with at most four fractional digits.`);
  const n = Math.round(Number(value) * 10000);
  if (!Number.isSafeInteger(n)) fail(`${label} is too large.`);
  return n;
}
const money = n => (n / 10000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');

export const example = {
  currency: 'CAD',
  as_of: '2026-12-06',
  subscriptions: [
    { id: 'workspace-suite', vendor: 'Northwind Workspace', current_unit_price: '18.00', current_seats: 12, renewal_unit_price: '21.00', renewal_seats: 12, billing_period_months: 1, renewal_date: '2027-01-15', notice_deadline: '2026-12-16' },
    { id: 'issue-tracker', vendor: 'TrackBoard', current_unit_price: '120.00', current_seats: 5, renewal_unit_price: '120.00', renewal_seats: 7, billing_period_months: 1, renewal_date: '2027-01-01', notice_deadline: '2026-12-20' },
  ],
};

export function analyzeRenewals(input, { maxRows = 500 } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Input must be an object.');
  if (!/^[A-Z]{3}$/.test(input.currency ?? '')) fail('currency must be a three-letter uppercase code.');
  if (!validDate(input.as_of)) fail('as_of must be a real YYYY-MM-DD calendar date.');
  if (!Array.isArray(input.subscriptions) || input.subscriptions.length < 1 || input.subscriptions.length > maxRows) fail(`subscriptions must contain 1 to ${maxRows} rows.`);
  const ids = new Set();
  const rows = input.subscriptions.map((s, i) => {
    if (!s || typeof s !== 'object') fail(`subscriptions[${i}] must be an object.`);
    for (const key of ['id', 'vendor']) if (typeof s[key] !== 'string' || !s[key].trim()) fail(`subscriptions[${i}].${key} is required.`);
    if (ids.has(s.id)) fail(`Duplicate subscription id ${s.id}.`);
    ids.add(s.id);
    for (const key of ['current_seats', 'renewal_seats']) if (!Number.isSafeInteger(s[key]) || s[key] < 0) fail(`subscriptions[${i}].${key} must be a non-negative integer.`);
    if (!Number.isSafeInteger(s.billing_period_months) || s.billing_period_months < 1 || s.billing_period_months > 36) fail(`subscriptions[${i}].billing_period_months must be between 1 and 36.`);
    for (const key of ['renewal_date', 'notice_deadline']) if (!validDate(s[key])) fail(`subscriptions[${i}].${key} must be a real YYYY-MM-DD calendar date.`);
    const current = units(s.current_unit_price, `subscriptions[${i}].current_unit_price`);
    const next = units(s.renewal_unit_price, `subscriptions[${i}].renewal_unit_price`);
    const before = current * s.current_seats;
    const after = next * s.renewal_seats;
    const annualBefore = before * 12 / s.billing_period_months;
    const annualAfter = after * 12 / s.billing_period_months;
    const increase = after - before;
    const pct = before === 0 ? null : Number((increase / before * 100).toFixed(2));
    return {
      id: s.id, vendor: s.vendor, renewal_date: s.renewal_date, notice_deadline: s.notice_deadline,
      current_monthly_equivalent: money(annualBefore / 12), renewal_monthly_equivalent: money(annualAfter / 12),
      current_annualized_cost: money(annualBefore), renewal_annualized_cost: money(annualAfter),
      monthly_cost_change: money((annualAfter - annualBefore) / 12), annualized_cost_change: money(annualAfter - annualBefore),
      percent_change: pct, days_until_notice_deadline: Math.ceil((Date.parse(`${s.notice_deadline}T00:00:00Z`) - Date.parse(`${input.as_of}T00:00:00Z`)) / 86400000),
      status: s.notice_deadline < input.as_of ? 'notice_deadline_passed' : increase > 0 ? 'review_increase_before_deadline' : increase < 0 ? 'renewal_cost_decreases' : 'no_cost_change',
    };
  });
  const total = key => rows.reduce((sum, row) => sum + Number(row[key]), 0);
  return {
    currency: input.currency, as_of: input.as_of,
    methodology: 'Scenario comparison only. Annualized cost assumes the provided seat count and unit price apply for each billing period. Notice dates, contract rights, usage, taxes, discounts, and renewal terms are not verified.',
    counts: { subscriptions: rows.length, increases: rows.filter(r => Number(r.annualized_cost_change) > 0).length, passed_notice_deadlines: rows.filter(r => r.status === 'notice_deadline_passed').length },
    current_annualized_total: money(Math.round(total('current_annualized_cost') * 10000)),
    renewal_annualized_total: money(Math.round(total('renewal_annualized_cost') * 10000)),
    annualized_cost_change_total: money(Math.round(total('annualized_cost_change') * 10000)),
    subscriptions: rows,
  };
}

export const preview = input => analyzeRenewals({ ...input, subscriptions: input.subscriptions.slice(0, 1) }, { maxRows: 1 });
