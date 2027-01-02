// Sample holdings for a LOCAL user, so every page has something to show during development.
// Only used by local-user.mjs against the local stack. Values are made up; never production.

const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => iso(new Date(Date.now() - n * 86_400_000));
const monthStart = (offset) => {
  const now = new Date();
  return iso(new Date(Date.UTC(now.getFullYear(), now.getMonth() + offset, 1)));
};
const dayOfMonth = (offset, day) => {
  const now = new Date();
  const last = new Date(Date.UTC(now.getFullYear(), now.getMonth() + offset + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(now.getFullYear(), now.getMonth() + offset, Math.min(day, last))));
};

/**
 * Seeds holdings for the user's "Me" and "Wife" portfolios unless they already have funds,
 * and upserts the shared market data (latest NAVs, prices, USDINR).
 */
export async function seedHoldings(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/mf_holdings?select=id&owner_id=eq.${ownerId}`)
  ).json();
  await upsertMarketData(api);
  if (existing.length) return false;

  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) throw new Error('Seed needs the Me and Wife portfolios.');
  const own = (rows) => rows.map((r) => ({ owner_id: ownerId, ...r }));

  await insert(
    api,
    'mf_holdings',
    own([
      {
        portfolio_id: id.Me,
        scheme_name: 'Sample Flexi Cap Fund - Direct Growth',
        scheme_code: '900001',
        units: 1520.348,
        invested: 120000,
      },
      {
        portfolio_id: id.Me,
        scheme_name: 'Sample Index Fund Nifty 50 - Direct Growth',
        scheme_code: '900002',
        units: 845.1,
        invested: 150000,
        folio: '1234567/89',
      },
      {
        portfolio_id: id.Me,
        scheme_name: 'Sample Small Cap Fund - Direct Growth',
        scheme_code: '900003',
        units: 610.75,
        invested: 95000,
      },
      {
        portfolio_id: id.Me,
        scheme_name: 'Sample Fund Without A Code',
        scheme_code: null,
        units: 100,
        invested: 10000,
      },
      {
        portfolio_id: id.Wife,
        scheme_name: 'Sample Index Fund Nifty 50 - Direct Growth',
        scheme_code: '900002',
        units: 300,
        invested: 52000,
      },
      {
        portfolio_id: id.Wife,
        scheme_name: 'Sample Liquid Fund - Direct Growth',
        scheme_code: '900004',
        units: 25.5,
        invested: 80000,
      },
    ]),
  );
  await insert(
    api,
    'stock_holdings',
    own([
      {
        portfolio_id: id.Me,
        market: 'IN',
        symbol: 'SAMPLEIN1',
        name: 'Sample Industries',
        currency: 'INR',
        quantity: 40,
        avg_price: 1450,
        invested: 58000,
      },
      {
        portfolio_id: id.Me,
        market: 'IN',
        symbol: 'SAMPLEIN2',
        name: 'Sample Bank',
        currency: 'INR',
        quantity: 120,
        avg_price: 820,
        invested: 98400,
      },
      {
        portfolio_id: id.Me,
        market: 'US',
        symbol: 'SMPL',
        name: 'Sample Corp',
        currency: 'USD',
        quantity: 15,
        avg_price: 140,
        invested: 2100,
      },
      {
        portfolio_id: id.Wife,
        market: 'IN',
        symbol: 'SAMPLEIN1',
        name: 'Sample Industries',
        currency: 'INR',
        quantity: 10,
        avg_price: 1600,
        invested: 16000,
      },
    ]),
  );
  const equitySecurity = crypto.randomUUID();
  const equityGrant = crypto.randomUUID();
  await insert(
    api,
    'equity_securities',
    own([
      { id: equitySecurity, name: 'Sample Corp', market: 'US', symbol: 'SMPL', currency: 'USD' },
    ]),
  );
  await insert(
    api,
    'equity_grants',
    own([
      {
        id: equityGrant,
        portfolio_id: id.Me,
        security_id: equitySecurity,
        kind: 'RSU',
        label: '2025 award',
        granted_on: '2025-03-15',
        quantity: 200,
      },
    ]),
  );
  await insert(
    api,
    'equity_events',
    own([
      {
        portfolio_id: id.Me,
        grant_id: equityGrant,
        kind: 'vest',
        occurred_on: '2025-06-15',
        allotted_on: '2025-06-15',
        quantity: 150,
        tax_units: 50,
        fmv: 140,
        currency: 'USD',
        fx: 85,
      },
    ]),
  );
  await insert(
    api,
    'savings_accounts',
    own([
      { portfolio_id: id.Me, bank: 'Sample Bank Savings', balance: 245000 },
      { portfolio_id: id.Me, bank: 'Sample Salary Account', balance: 82000.5 },
      { portfolio_id: id.Wife, bank: 'Sample Joint Account', balance: 150000 },
    ]),
  );
  const cards = await insert(
    api,
    'credit_cards',
    own([
      {
        portfolio_id: id.Me,
        name: 'Sample Rewards Card',
        bank: 'Sample Bank',
        bill_day: 14,
        due_day: 3,
      },
      {
        portfolio_id: id.Me,
        name: 'Sample Travel Card',
        bank: 'Other Bank',
        bill_day: 1,
        due_day: 20,
      },
      {
        portfolio_id: id.Wife,
        name: 'Sample Cashback Card',
        bank: 'Sample Bank',
        bill_day: 20,
        due_day: 8,
      },
    ]),
  );
  const card = Object.fromEntries(cards.map((c) => [c.name, c.id]));
  await insert(
    api,
    'card_bills',
    own([
      // Last month: one paid, one still unpaid (shows under earlier bills).
      {
        card_id: card['Sample Rewards Card'],
        statement_month: monthStart(-1),
        due_date: dayOfMonth(0, 3),
        amount: 18450,
        paid_amount: 18450,
        paid_on: dayOfMonth(0, 1),
      },
      {
        card_id: card['Sample Cashback Card'],
        statement_month: monthStart(-1),
        due_date: dayOfMonth(0, 8),
        amount: 6200,
        paid_amount: 0,
      },
      // This month: one entered, one partly paid, one awaiting the statement.
      {
        card_id: card['Sample Rewards Card'],
        statement_month: monthStart(0),
        due_date: dayOfMonth(1, 3),
        amount: 22310,
        paid_amount: 0,
      },
      {
        card_id: card['Sample Travel Card'],
        statement_month: monthStart(0),
        due_date: dayOfMonth(0, 20),
        amount: 9800,
        paid_amount: 4000,
      },
      {
        card_id: card['Sample Cashback Card'],
        statement_month: monthStart(0),
        due_date: dayOfMonth(1, 8),
        amount: null,
        paid_amount: 0,
      },
    ]),
  );
  return true;
}

/**
 * Sample PF passbook: 18 months for one company in "Me", 6 for "Wife", and last year's
 * interest. Added only if the user has no PF rows yet (independent of the other holdings).
 */
export async function seedPf(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/pf_entries?select=id&limit=1&owner_id=eq.${ownerId}`)
  ).json();
  if (existing.length) return false;
  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) return false;
  const WAGE = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // Wages for month M are credited around the 8th of M + 1 (the last one: last month's wages).
  const months = (portfolioId, company, count, employee, employer, pension) =>
    Array.from({ length: count }, (_, i) => {
      const wage = new Date(monthStart(-count - 1 + i + 1));
      return {
        owner_id: ownerId,
        portfolio_id: portfolioId,
        company,
        contribution_type: 'monthly',
        wage_month: WAGE[wage.getUTCMonth()],
        wage_year: wage.getUTCFullYear(),
        transaction_date: dayOfMonth(-count + i + 1, 8),
        employee_amount: employee,
        employer_amount: employer,
        pension_amount: pension,
      };
    });
  const now = new Date();
  const lastAugust = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  await insert(api, 'pf_entries', [
    ...months(id.Me, 'Sample Tech Pvt Ltd', 18, 7200, 5950, 1250),
    ...months(id.Wife, 'Sample Bank Ltd', 6, 3600, 2350, 1250),
    {
      owner_id: ownerId,
      portfolio_id: id.Me,
      company: 'Sample Tech Pvt Ltd',
      contribution_type: 'interest',
      wage_month: null,
      wage_year: null,
      transaction_date: `${lastAugust}-08-20`,
      employee_amount: 18240.5,
      employer_amount: 14110,
      pension_amount: 0,
    },
  ]);
  return true;
}

/**
 * Sample PPF: one account in "Me" with deposits over four financial years (the last finished
 * one over the ₹1.5 lakh limit, to show the flag) and yearly interest, and a younger account
 * in "Wife". Added only if the user has no PPF rows yet.
 */
export async function seedPpf(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/ppf_entries?select=id&limit=1&owner_id=eq.${ownerId}`)
  ).json();
  if (existing.length) return false;
  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) return false;
  const now = new Date();
  const fy = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const row = (portfolioId, account, type, date, amount) => ({
    owner_id: ownerId,
    portfolio_id: portfolioId,
    account,
    entry_type: type,
    entry_date: date,
    amount,
  });
  const me = (type, date, amount) => row(id.Me, 'SBI PPF', type, date, amount);
  await insert(api, 'ppf_entries', [
    me('investment', `${fy - 3}-04-05`, 150000),
    me('interest', `${fy - 2}-03-31`, 11360),
    me('investment', `${fy - 2}-04-05`, 120000),
    me('interest', `${fy - 1}-03-31`, 21850.4),
    me('investment', `${fy - 1}-04-05`, 100000),
    me('investment', `${fy - 1}-12-20`, 60000),
    me('interest', `${fy}-03-31`, 32400.75),
    me('investment', `${fy}-04-05`, 75000),
    row(id.Wife, 'Post office PPF', 'investment', `${fy - 1}-05-10`, 50000),
    row(id.Wife, 'Post office PPF', 'interest', `${fy}-03-31`, 2900),
    row(id.Wife, 'Post office PPF', 'investment', `${fy}-05-10`, 50000),
  ]);
  return true;
}

/**
 * Sample NPS: an account in "Me" with E/C/G units and three years of monthly self and
 * employer contributions, and one in "Wife" whose units are older than her last
 * contribution (shows the warning). Scheme codes are made up (SM9xxxxx) and their NAVs are
 * seeded with the market data. Added only if the user has no NPS rows yet.
 */
export async function seedNps(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/nps_holdings?select=id&limit=1&owner_id=eq.${ownerId}`)
  ).json();
  if (existing.length) return false;
  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) return false;
  const today = daysAgo(0);
  const scheme = (portfolioId, account, cls, code, units, asOf) => ({
    owner_id: ownerId,
    portfolio_id: portfolioId,
    account,
    scheme_class: cls,
    scheme_code: code,
    scheme_name: `Sample Pension Fund Scheme ${cls} - Tier I`,
    units,
    units_as_of: asOf,
  });
  await insert(api, 'nps_holdings', [
    scheme(id.Me, 'My PRAN', 'E', 'SM900001', 5300.1234, today),
    scheme(id.Me, 'My PRAN', 'C', 'SM900002', 1900.5, today),
    scheme(id.Me, 'My PRAN', 'G', 'SM900003', 1350.25, today),
    scheme(id.Wife, 'Wife PRAN', 'E', 'SM900001', 600, daysAgo(200)),
  ]);
  const contribution = (portfolioId, account, contributor, date, amount) => ({
    owner_id: ownerId,
    portfolio_id: portfolioId,
    account,
    contributor,
    contribution_date: date,
    amount,
  });
  const rows = [];
  const now = new Date();
  for (let m = 36; m >= 1; m--) {
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - m, 5));
    const date = d.toISOString().slice(0, 10);
    rows.push(
      contribution(id.Me, 'My PRAN', 'self', date, 5000),
      contribution(id.Me, 'My PRAN', 'employer', date, 4000),
    );
  }
  for (const back of [700, 340, 30]) {
    rows.push(contribution(id.Wife, 'Wife PRAN', 'self', daysAgo(back), 10000));
  }
  await insert(api, 'nps_contributions', rows);
  return true;
}

/**
 * Sample fixed deposits: three active FDs in "Me" (one maturing within 30 days, one
 * paying interest out), one in "Wife", and a matured one. Added only if the user has no FDs.
 */
export async function seedFd(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/fixed_deposits?select=id&limit=1&owner_id=eq.${ownerId}`)
  ).json();
  if (existing.length) return false;
  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) return false;
  // Days ago for the start and the maturity; a negative maturity is in the future.
  const fd = (portfolioId, bank, startAgo, maturityAgo, principal, rate, compounding) => ({
    owner_id: ownerId,
    portfolio_id: portfolioId,
    bank,
    start_date: daysAgo(startAgo),
    maturity_date: daysAgo(maturityAgo),
    principal,
    rate,
    compounding,
  });
  await insert(api, 'fixed_deposits', [
    fd(id.Me, 'SBI', 200, -165, 200000, 6.8, 'quarterly'),
    fd(id.Me, 'HDFC Bank', 420, -24, 150000, 7.25, 'quarterly'),
    fd(id.Me, 'Post Office TD', 30, -1796, 100000, 7.5, 'payout'),
    fd(id.Wife, 'ICICI Bank', 90, -640, 300000, 7.1, 'monthly'),
    fd(id.Wife, 'Axis Bank', 400, 35, 50000, 6.5, 'yearly'),
  ]);
  return true;
}

/**
 * Sample insurance policies: a term, a savings, a health and a vehicle policy across both
 * portfolios, one of them due soon, and one that has ended, with payments on two of them.
 * Added only if the user has none.
 */
export async function seedInsurance(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/insurance_policies?select=id&limit=1&owner_id=eq.${ownerId}`)
  ).json();
  if (existing.length) return false;
  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) return false;
  // A bulk insert needs the same keys in every row.
  const policy = (portfolioId, policyType, insurer, fields) => ({
    owner_id: ownerId,
    portfolio_id: portfolioId,
    policy_type: policyType,
    insurer,
    plan_name: null,
    policy_number: null,
    cover_amount: null,
    premium_frequency: 'yearly',
    next_due_date: null,
    end_date: null,
    maturity_amount: null,
    ...fields,
  });
  const saved = await insert(api, 'insurance_policies', [
    policy(id.Me, 'term', 'Sample Life', {
      plan_name: 'Sample Term Plan',
      policy_number: 'SMPL-1001',
      cover_amount: 10000000,
      premium: 14500,
      start_date: daysAgo(900),
      next_due_date: daysAgo(-195),
      end_date: daysAgo(-9000),
    }),
    policy(id.Me, 'savings', 'Sample Life', {
      plan_name: 'Sample Endowment',
      policy_number: 'SMPL-1002',
      cover_amount: 1000000,
      premium: 24250,
      premium_frequency: 'half_yearly',
      start_date: daysAgo(2000),
      next_due_date: daysAgo(-12),
      end_date: daysAgo(-3500),
      maturity_amount: 1650000,
    }),
    policy(id.Wife, 'health', 'Sample Health', {
      plan_name: 'Sample Family Floater',
      cover_amount: 1500000,
      premium: 28600,
      start_date: daysAgo(500),
      next_due_date: daysAgo(-230),
      end_date: daysAgo(-229),
    }),
    policy(id.Me, 'vehicle', 'Sample General', {
      plan_name: 'Car',
      premium: 9800,
      start_date: daysAgo(300),
      next_due_date: daysAgo(-65),
      end_date: daysAgo(-64),
    }),
    policy(id.Wife, 'savings', 'Sample Life', {
      plan_name: 'Sample Money Back',
      cover_amount: 200000,
      premium: 9000,
      start_date: daysAgo(4000),
      end_date: daysAgo(150),
      maturity_amount: 310000,
    }),
  ]);
  const policyId = (plan) => saved.find((p) => p.plan_name === plan).id;
  const payment = (plan, days, amount) => ({
    owner_id: ownerId,
    policy_id: policyId(plan),
    paid_on: daysAgo(days),
    amount,
  });
  await insert(api, 'insurance_payments', [
    payment('Sample Family Floater', 500, 24900),
    payment('Sample Family Floater', 135, 28600),
    payment('Car', 300, 9800),
  ]);
  return true;
}

/**
 * Sample expenses for this month and the two before: categories, a few budgets, recurring items
 * and entries in both portfolios. Added only if the user has no expense categories.
 */
export async function seedExpenses(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/expense_categories?select=id&limit=1&owner_id=eq.${ownerId}`)
  ).json();
  if (existing.length) return false;
  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) return false;
  const today = daysAgo(0);
  const months = [2, 1, 0].map((back) => {
    const [year, month] = today.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7);
  });
  const category = (name, kind = 'expense') => ({ owner_id: ownerId, name, kind });
  const saved = await insert(api, 'expense_categories', [
    ...['Groceries', 'Dining out', 'Rent', 'Transport', 'Subscriptions'].map((n) => category(n)),
    category('Salary', 'income'),
  ]);
  const categoryId = (name) => saved.find((c) => c.name === name).id;
  const budget = (name, amount) => ({
    owner_id: ownerId,
    portfolio_id: id.Me,
    category_id: categoryId(name),
    from_month: `${months[0]}-01`,
    amount,
  });
  await insert(api, 'expense_budgets', [
    budget('Groceries', 9000),
    budget('Dining out', 3000),
    budget('Rent', 25000),
  ]);
  const recurring = (name, amount, day, paidBy) => ({
    owner_id: ownerId,
    portfolio_id: id.Me,
    category_id: categoryId(name),
    amount,
    day_of_month: day,
    start_month: `${months[0]}-01`,
    paid_by: paidBy,
  });
  await insert(api, 'recurring_expenses', [
    recurring('Rent', 25000, 1, 'bank'),
    recurring('Subscriptions', 499, 12, 'upi'),
    recurring('Salary', 120000, 31, null),
  ]);
  const entry = (month) => (portfolioId, name, day, amount, paidBy, note) => ({
    owner_id: ownerId,
    portfolio_id: portfolioId,
    category_id: categoryId(name),
    spent_on: `${month}-${day}`,
    amount,
    paid_by: paidBy,
    note: note ?? null,
  });
  const entries = months.flatMap((month, i) => {
    const add = entry(month);
    return [
      add(id.Me, 'Salary', '01', 120000, null),
      add(id.Me, 'Groceries', '03', 4200 + i * 350, 'upi', 'Monthly stock-up'),
      add(id.Wife, 'Groceries', '14', 2650.5, 'upi'),
      add(id.Me, 'Dining out', '08', 1900 + i * 800, 'card'),
      add(id.Me, 'Dining out', '21', 1250, 'cash'),
      add(id.Wife, 'Transport', '17', 860, 'upi', 'Cab'),
    ];
  });
  // The app refuses future dates
  await insert(
    api,
    'expense_entries',
    entries.filter((row) => row.spent_on <= today),
  );
  return true;
}

/**
 * Sample dividends over the last two years: Indian stocks in both portfolios and a US stock
 * (rupees as credited plus dollars). Added only if the user has no dividends.
 */
export async function seedDividends(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/dividends?select=id&limit=1&owner_id=eq.${ownerId}`)
  ).json();
  if (existing.length) return false;
  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) return false;
  const dividend = (portfolioId, market, symbol, ago, inr, usd = null) => ({
    owner_id: ownerId,
    portfolio_id: portfolioId,
    market,
    symbol,
    paid_on: daysAgo(ago),
    amount_inr: inr,
    amount_usd: usd,
  });
  await insert(api, 'dividends', [
    dividend(id.Me, 'IN', 'SAMPLEIN1', 20, 1850),
    dividend(id.Me, 'IN', 'SAMPLEIN1', 200, 1200),
    dividend(id.Me, 'IN', 'SAMPLEIN2', 95, 640.5),
    dividend(id.Me, 'US', 'SMPL', 45, 2105.4, 25.2),
    dividend(id.Me, 'US', 'SMPL', 410, 1980.25, 24),
    dividend(id.Wife, 'IN', 'SAMPLEIN2', 60, 320),
    dividend(id.Wife, 'IN', 'SAMPLEIN1', 500, 900),
  ]);
  return true;
}

/** Adds sample Indian stock trades, unless the user already has some. */
export async function seedStockTrades(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/stock_trades?select=id&limit=1&owner_id=eq.${ownerId}`)
  ).json();
  if (existing.length) return false;
  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) return false;
  const trade = (portfolioId, symbol, ago, side, quantity, price) => ({
    owner_id: ownerId,
    portfolio_id: portfolioId,
    symbol,
    entry_date: daysAgo(ago),
    side,
    quantity,
    price,
  });
  await insert(api, 'stock_trades', [
    trade(id.Me, 'SAMPLEIN1', 700, 'buy', 30, 1400),
    trade(id.Me, 'SAMPLEIN1', 400, 'buy', 20, 1525),
    trade(id.Me, 'SAMPLEIN1', 150, 'sell', 10, 1610.5),
    // 20 shares short of the holding, so Holdings shows the share warning.
    trade(id.Me, 'SAMPLEIN2', 520, 'buy', 100, 820),
    // Fully sold.
    trade(id.Me, 'SAMPLEIN3', 900, 'buy', 50, 310.25),
    trade(id.Me, 'SAMPLEIN3', 300, 'sell', 50, 395),
    trade(id.Wife, 'SAMPLEIN1', 250, 'buy', 10, 1600),
  ]);
  return true;
}

/** Adds sample daily history for the history chart, unless the user already has some. */
export async function seedHistory(api, ownerId) {
  const existing = await (
    await api(`/rest/v1/portfolio_snapshots?select=id&limit=1&owner_id=eq.${ownerId}`)
  ).json();
  if (existing.length) return false;
  const portfolios = await (
    await api(`/rest/v1/portfolios?select=id,name&owner_id=eq.${ownerId}`)
  ).json();
  const id = Object.fromEntries(portfolios.map((p) => [p.name, p.id]));
  if (!id.Me || !id.Wife) return false;
  const rows = sampleHistory(id.Me, id.Wife).map((r) => ({ owner_id: ownerId, ...r }));
  await insert(api, 'portfolio_snapshots', rows);
  return true;
}

/** 200 days of made-up daily totals with a gentle upward drift and some noise. */
function sampleHistory(me, wife) {
  const rows = [];
  for (let n = 200; n >= 1; n--) {
    const drift = (200 - n) / 200;
    const wave = Math.sin(n / 9) * 0.03 + Math.sin(n / 3.1) * 0.01;
    for (const [portfolioId, base] of [
      [me, 520000],
      [wife, 190000],
    ]) {
      const factor = 1 + drift * 0.12 + wave;
      rows.push({
        portfolio_id: portfolioId,
        snap_date: daysAgo(n),
        mf_value: Math.round(base * 0.7 * factor),
        india_stocks_value: Math.round(base * 0.2 * factor),
        us_stocks_value: Math.round(base * 0.1 * (1 + drift * 0.2 + wave)),
        mf_invested: Math.round(base * 0.55 * (1 + drift * 0.1)),
        india_stocks_invested: Math.round(base * 0.16 * (1 + drift * 0.1)),
        us_stocks_invested: Math.round(base * 0.08 * (1 + drift * 0.1)),
        rsu_esop_value: 0,
        espp_value: 0,
        espp_invested: 0,
        savings: 0,
        card_dues: 0,
        pf_balance: Math.round(base * 0.45 * (1 + drift * 0.08)),
        ppf_balance: Math.round(base * 0.6 * (1 + drift * 0.05)),
        nps_value: Math.round(base * 0.5 * factor),
        fd_value: Math.round(base * 0.55 * (1 + drift * 0.035)),
      });
    }
  }
  return rows;
}

async function upsertMarketData(api) {
  const merge = { Prefer: 'resolution=merge-duplicates' };
  const today = daysAgo(0);
  const yesterday = daysAgo(1);
  await insert(
    api,
    'nps_nav_latest',
    [
      {
        scheme_code: 'SM900001',
        nav: 55.1949,
        nav_date: yesterday,
        prev_nav: 54.8812,
        prev_nav_date: daysAgo(2),
      },
      {
        scheme_code: 'SM900002',
        nav: 30.8032,
        nav_date: yesterday,
        prev_nav: 30.8283,
        prev_nav_date: daysAgo(2),
      },
      {
        scheme_code: 'SM900003',
        nav: 28.7705,
        nav_date: yesterday,
        prev_nav: 28.7701,
        prev_nav_date: daysAgo(2),
      },
    ],
    merge,
    'scheme_code',
  );
  await insert(
    api,
    'mf_nav_latest',
    [
      {
        scheme_code: '900001',
        category: 'Equity Scheme - Flexi Cap Fund',
        nav: 98.4521,
        nav_date: yesterday,
        prev_nav: 97.9012,
        prev_nav_date: daysAgo(2),
      },
      {
        scheme_code: '900002',
        category: 'Other Scheme - Index Funds',
        nav: 231.115,
        nav_date: yesterday,
        prev_nav: 232.5,
        prev_nav_date: daysAgo(2),
      },
      // Stale on purpose: shows the "Stale" badge.
      {
        scheme_code: '900003',
        category: 'Equity Scheme - Small Cap Fund',
        nav: 142.73,
        nav_date: daysAgo(9),
        prev_nav: 141.2,
        prev_nav_date: daysAgo(10),
      },
      {
        scheme_code: '900004',
        category: 'Debt Scheme - Liquid Fund',
        nav: 3420.88,
        nav_date: yesterday,
        prev_nav: 3420.21,
        prev_nav_date: daysAgo(2),
      },
    ],
    merge,
    'scheme_code',
  );
  await insert(
    api,
    'stock_price_latest',
    [
      {
        market: 'IN',
        symbol: 'SAMPLEIN1',
        close: 1612.4,
        price_date: today,
        prev_close: 1598,
        prev_price_date: yesterday,
        source: 'seed',
      },
      {
        market: 'IN',
        symbol: 'SAMPLEIN2',
        close: 781.25,
        price_date: today,
        prev_close: 790.1,
        prev_price_date: yesterday,
        source: 'seed',
      },
      {
        market: 'US',
        symbol: 'SMPL',
        close: 171.32,
        price_date: yesterday,
        prev_close: 168.9,
        prev_price_date: daysAgo(2),
        source: 'seed',
      },
    ],
    merge,
    'market,symbol',
  );
  await insert(
    api,
    'fx_latest',
    [
      {
        pair: 'USDINR',
        rate: 85.42,
        rate_date: today,
        prev_rate: 85.31,
        prev_rate_date: yesterday,
      },
    ],
    merge,
    'pair',
  );
}

async function insert(api, table, rows, headers = {}, onConflict = '') {
  // Rows may omit optional fields; `columns` lets the omitted ones take their defaults.
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].join(',');
  const conflict = onConflict ? `&on_conflict=${onConflict}` : '';
  const query = `?columns=${columns}${conflict}`;
  const prefer = [headers.Prefer, 'return=representation'].filter(Boolean).join(',');
  const res = await api(`/rest/v1/${table}${query}`, {
    method: 'POST',
    headers: { Prefer: prefer },
    body: JSON.stringify(rows),
  });
  if (!res.ok) throw new Error(`Could not seed ${table}: ${await res.text()}`);
  return res.json();
}
