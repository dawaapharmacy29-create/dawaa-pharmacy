import { describe, expect, it, vi, beforeEach } from 'vitest';

const fetchSalesInvoicesPagedSafeMock = vi.fn();
const invoiceIncentivesMock = vi.fn();

vi.mock('@/lib/salesInvoiceQueries', () => ({
  fetchSalesInvoicesPagedSafe: (...args: unknown[]) => fetchSalesInvoicesPagedSafeMock(...args),
  INVOICE_SELECT_FULL: '',
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (fn: string) => {
      if (fn === 'get_competition_doctor_accounts_v1') {
        return {
          data: [
            { staff_id: 'uuid-amira', name: 'د/ أميره', branch: 'فرع شكري' },
            { staff_id: 'uuid-fatma', name: 'د/ فاطمة', branch: 'فرع شكري' },
            { staff_id: 'uuid-1', name: 'د/ اسلام فاروق', branch: 'فرع شكري' },
            { staff_id: 'uuid-hassan', name: 'د/ حسن', branch: 'فرع شكري' },
            { staff_id: 'uuid-2', name: 'د/ ساره', branch: 'فرع شكري' },
            { staff_id: 'uuid-3', name: 'د/ أ', branch: 'فرع أ' },
            { staff_id: 'uuid-4', name: 'د/ ب', branch: 'فرع أ' },
            { staff_id: 'uuid-wael', name: 'د/ وائل', branch: 'فرع شكري' },
          ],
          error: null,
        };
      }
      if (fn === 'get_competition_doctor_sales_v1') {
        return { data: null, error: { message: 'aggregate unavailable in invoice fallback tests' } };
      }
      if (fn === 'get_doctor_competition_invoice_incentives_v1') return invoiceIncentivesMock();
      return { data: [], error: null };
    },
    from: (table: string) => {
      const run = async () => ({ data: [], error: null });
      const chain = {
        select: () => chain,
        gte: () => chain,
        lte: () => chain,
        limit: run,
      };
      return chain;
    },
  },
}));

import { getDoctorCompetitionMetrics, rangeForDoctorCompetition } from '@/lib/doctorCompetitionMetrics';

function invoiceRow(overrides: Record<string, unknown> = {}) {
  return {
    invoice_no: String(overrides.invoice_no || '1'),
    invoice_date: String(overrides.invoice_date || '2026-01-01'),
    branch: overrides.branch || 'فرع شكري',
    seller_name: overrides.seller_name || undefined,
    normalized_seller_name: overrides.normalized_seller_name || undefined,
    staff_name: overrides.staff_name || undefined,
    staff_id: overrides.staff_id || undefined,
    net_amount: overrides.net_amount ?? 12000,
    total_amount: overrides.total_amount || overrides.net_amount || 0,
    amount: overrides.amount || overrides.net_amount || 0,
    ...overrides,
  };
}

describe('doctorCompetitionMetrics eligibility', () => {
  beforeEach(() => {
    fetchSalesInvoicesPagedSafeMock.mockReset();
    invoiceIncentivesMock.mockReset().mockResolvedValue({ data: [], error: null });
  });

  it('aggregates sales_invoices doctor rows directly and uses invoice fields', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([
        invoiceRow({ invoice_no: '1', normalized_seller_name: 'د/ أميره', net_amount: 15000 }),
        invoiceRow({ invoice_no: '2', seller_name: 'د/ فاطمة', net_amount: 5000 }),
        invoiceRow({ invoice_no: '3', normalized_seller_name: 'د/ أميره', net_amount: 5000 }),
      ])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });

    const amira = metrics.rows.find((row) => row.name === 'د/ اميره');
    expect(amira).toBeDefined();
    expect(amira?.totalSales).toBe(20000);
    expect(metrics.winners.sales?.name).toBe('د/ اميره');
  });

  it('uses only sales_invoices fields and never selects doctor_name', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([invoiceRow({ seller_name: 'د/ سارة', net_amount: 12000 })])
      .mockResolvedValueOnce([]);

    await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });

    const firstCall = fetchSalesInvoicesPagedSafeMock.mock.calls[0][0] as Record<string, unknown>;
    const selectOptions = firstCall.selectOptions as string[];
    expect(selectOptions.length).toBeGreaterThan(1);
    expect(selectOptions[0]).toContain('staff_id');
    expect(selectOptions.every((projection) => !projection.includes('doctor_name'))).toBe(true);
  });

  it('aggregates invoices by staff_id when provided and keeps display name from seller fields', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([
        invoiceRow({ invoice_no: '1', staff_id: 'uuid-1', normalized_seller_name: 'د/ اسلام فاروق', net_amount: 20000 }),
        invoiceRow({ invoice_no: '2', staff_id: 'uuid-1', normalized_seller_name: 'د/ اسلام فاروق', net_amount: 32917.88 }),
      ])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });
    const doctor = metrics.rows.find((row) => row.staffId === 'uuid-1');

    expect(doctor).toBeDefined();
    expect(doctor?.totalSales).toBeCloseTo(52917.88, 2);
    expect(doctor?.name).toBe('د/ اسلام فاروق');
    expect(doctor?.staffId).toBe('uuid-1');
  });

  it('counts seller_name-only invoices when staff_id is missing', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([
        invoiceRow({ invoice_no: '1', seller_name: 'د/ حسن', net_amount: 41702.36 }),
      ])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });
    const doctor = metrics.rows.find((row) => row.name === 'د/ حسن');

    expect(doctor).toBeDefined();
    expect(doctor?.totalSales).toBeCloseTo(41702.36, 2);
    expect(doctor?.staffId).toBe('uuid-hassan');
  });

  it('groups multiple invoices under the same staff_id doctor', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([
        invoiceRow({ invoice_no: '1', staff_id: 'uuid-2', normalized_seller_name: 'د/ ساره', net_amount: 20000 }),
        invoiceRow({ invoice_no: '2', staff_id: 'uuid-2', normalized_seller_name: 'د/ ساره', net_amount: 19638.15 }),
      ])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });
    const doctor = metrics.rows.find((row) => row.staffId === 'uuid-2');

    expect(doctor).toBeDefined();
    expect(doctor?.totalSales).toBeCloseTo(39638.15, 2);
    expect(doctor?.invoices).toBe(2);
  });

  it('counts same invoice_number once per doctor and once per branch', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([
        invoiceRow({ invoice_number: '100', staff_id: 'uuid-3', normalized_seller_name: 'د/ أ', branch: 'فرع أ', net_amount: 1000 }),
        invoiceRow({ invoice_number: '100', staff_id: 'uuid-3', normalized_seller_name: 'د/ أ', branch: 'فرع أ', net_amount: 500 }),
        invoiceRow({ invoice_number: '100', staff_id: 'uuid-4', normalized_seller_name: 'د/ ب', branch: 'فرع أ', net_amount: 1500 }),
        invoiceRow({ invoice_number: '100', staff_id: 'uuid-3', normalized_seller_name: 'د/ أ', branch: 'فرع ب', net_amount: 2000 }),
      ])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });
    const doctorA = metrics.rows.find((row) => row.staffId === 'uuid-3' && row.branch === 'فرع أ');
    const doctorAOtherBranch = metrics.rows.find((row) => row.staffId === 'uuid-3' && row.branch === 'فرع ب');
    const doctorB = metrics.rows.find((row) => row.staffId === 'uuid-4');

    expect(doctorA?.invoices).toBe(1);
    expect(doctorAOtherBranch?.invoices).toBe(1);
    expect(doctorB?.invoices).toBe(1);
    expect(metrics.metadata.invoiceCountMethod).toContain('distinct clean invoice identity');
    expect(metrics.metadata.invoiceCountMethod).toContain('actual invoice branch');
  });

  it('scores each branch against its own best doctor', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([
        invoiceRow({ invoice_no: '1', staff_id: 'uuid-amira', normalized_seller_name: 'د/ أميره', branch: 'فرع شكري', net_amount: 100000 }),
        invoiceRow({ invoice_no: '2', staff_id: 'uuid-3', normalized_seller_name: 'د/ أ', branch: 'فرع أ', net_amount: 10000 }),
      ])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });
    const amira = metrics.rows.find((row) => row.staffId === 'uuid-amira');
    const smallBranchLeader = metrics.rows.find((row) => row.staffId === 'uuid-3');

    // Each is the top seller of their own branch, so both get the full sales and average-invoice points.
    expect(amira?.competitionPoints).toBe(70);
    expect(smallBranchLeader?.competitionPoints).toBe(70);
  });

  it('calculates average invoice from totalSales divided by invoicesCount', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([
        invoiceRow({ invoice_number: '200', normalized_seller_name: 'د/ ساره', net_amount: 10000 }),
        invoiceRow({ invoice_number: '201', normalized_seller_name: 'د/ ساره', net_amount: 29638.15 }),
      ])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });
    const doctor = metrics.rows.find((row) => row.name === 'د/ ساره');

    expect(doctor).toBeDefined();
    expect(doctor?.totalSales).toBeCloseTo(39638.15, 2);
    expect(doctor?.invoices).toBe(2);
    expect(doctor?.avgInvoice).toBeCloseTo(19819.075, 6);
  });

  it('does not award average invoice winner when invoices count is below threshold', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([
        invoiceRow({ invoice_no: '1', seller_name: 'د/ وائل', net_amount: 31800 }),
      ])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });

    expect(metrics.winners.averageInvoice).toBeNull();
    expect(metrics.reviewRows.some((row) => row.name === 'د/ وائل' && !row.avgInvoiceEligible)).toBe(true);
  });

  it('does not pick a zero-sales doctor as sales winner', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([invoiceRow({ seller_name: 'د/ أميرة', net_amount: 0 })])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });

    expect(metrics.rows.length).toBe(0);
    expect(metrics.winners.sales).toBeNull();
    expect(metrics.eligibleRows.length).toBe(0);
    expect(metrics.reviewRows.length).toBe(0);
  });

  it('does not pick one-invoice outlier as average invoice winner', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([
        invoiceRow({ invoice_no: '1', seller_name: 'د/ وائل', net_amount: 31800 }),
        invoiceRow({ invoice_no: '2', seller_name: 'د/ سارة', net_amount: 12000 }),
      ])
      .mockResolvedValueOnce([invoiceRow({ invoice_no: '3', seller_name: 'د/ سارة', net_amount: 10000 })]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });

    expect(metrics.winners.averageInvoice).toBeNull();
    expect(metrics.reviewRows.some((row) => row.name === 'د/ وائل' && !row.avgInvoiceEligible)).toBe(true);
  });

  it('does not pick stagnant winner when stagnant data is disabled', async () => {
    invoiceIncentivesMock.mockResolvedValueOnce({ data: null, error: { message: 'source unavailable' } });
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([invoiceRow({ seller_name: 'د/ سارة', net_amount: 12000 })])
      .mockResolvedValueOnce([invoiceRow({ seller_name: 'د/ سارة', net_amount: 10000 })]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });

    expect(metrics.metadata.stagnantEnabled).toBe(false);
    expect(metrics.winners.stagnant).toBeNull();
    expect(metrics.eligibleRows[0].stagnantStatus).toBe('disabled');
  });

  it('marks growth unavailable when previous period has no sales', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([invoiceRow({ seller_name: 'د/ سارة', net_amount: 12000 })])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });

    expect(metrics.eligibleRows[0].growthRate).toBeNull();
    expect(metrics.eligibleRows[0].growthRateStatus).toBe('unavailable');
  });

  it('keeps unknown doctor out of eligible rows', async () => {
    fetchSalesInvoicesPagedSafeMock
      .mockResolvedValueOnce([invoiceRow({ seller_name: 'غير محدد', net_amount: 12000 })])
      .mockResolvedValueOnce([]);

    const metrics = await getDoctorCompetitionMetrics({ period: 'custom', customStart: '2026-01-01', customEnd: '2026-01-01' });

    expect(metrics.eligibleRows.some((row) => row.name === 'غير محدد')).toBe(false);
    expect(metrics.metadata.invoiceRowsWithoutDoctorCount).toBe(1);
  });
});


describe('doctor competition cycle periods', () => {
  it('uses Cairo midnight and returns both complete prior cycles across a year boundary', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-25T22:15:00Z'));
      expect(rangeForDoctorCompetition('cycle')).toEqual({ start: '2026-01-26', end: '2026-02-25' });
      expect(rangeForDoctorCompetition('previousCycle')).toEqual({ start: '2025-12-26', end: '2026-01-25' });
      expect(rangeForDoctorCompetition('twoCyclesAgo')).toEqual({ start: '2025-11-26', end: '2025-12-25' });
    } finally {
      vi.useRealTimers();
    }
  });
});
