import { describe, expect, it } from 'vitest';
import {
  chatScore,
  complaintLate,
  countAr,
  daysAr,
  hoursAr,
  lateAwareRate,
  partShare,
  projected,
  scoreBonus,
  scoreTask,
  sortVips,
  isBranchDay,
  taskBalance,
  workDays,
} from '@/lib/customerServiceTasks/leadPlan';

describe('leadPlan', () => {
  it('counts against the part of the month that passed', () => {
    expect(partShare({ label: '', kind: 'count', done: 30, target: 120 }, 0.5)).toBeCloseTo(0.5);
    expect(partShare({ label: '', kind: 'count', done: 90, target: 120 }, 0.5)).toBe(1);
  });
  it('scores a rate against its target, and an empty rate as fine', () => {
    expect(partShare({ label: '', kind: 'rate', done: 3, of: 10, target: 60 }, 1)).toBeCloseTo(0.5);
    expect(partShare({ label: '', kind: 'rate', done: 0, of: 0, target: 60 }, 1)).toBe(1);
  });
  it('averages two parts and pays nothing below 70%', () => {
    const task = (done: number) => ({
      key: 'vip' as const,
      title: '',
      amount: 500,
      parts: [
        { label: '', kind: 'count' as const, done: 120, target: 120 },
        { label: '', kind: 'count' as const, done, target: 50 },
      ],
    });
    expect(scoreTask(task(40), 1).money).toBe(450);
    expect(scoreTask(task(20), 1).money).toBe(350);
    expect(scoreTask(task(19), 1).money).toBe(0);
  });
  it('pays nothing for a paused task', () => {
    expect(
      scoreTask({ key: 'points', title: '', amount: 0, parts: [], paused: 'x' }, 1).money
    ).toBe(0);
  });
  it('takes the highest bonus step reached', () => {
    const steps = [
      { at: 70, money: 150 },
      { at: 75, money: 300 },
    ];
    expect(scoreBonus({ key: 'b', title: '', value: 69, steps })).toMatchObject({
      money: 0,
      next: { at: 70 },
    });
    expect(scoreBonus({ key: 'b', title: '', value: 72, steps })).toMatchObject({
      money: 150,
      next: { at: 75 },
    });
    expect(scoreBonus({ key: 'b', title: '', value: 80, steps })).toMatchObject({
      money: 300,
      next: null,
    });
  });
  it('counts a late complaint while it is still open', () => {
    expect(complaintLate({ ageHours: 20, reply: null })).toBe(false);
    expect(complaintLate({ ageHours: 24, reply: null })).toBe(true);
    expect(complaintLate({ ageHours: 50, reply: 'x' })).toBe(false);
    expect(complaintLate({ ageHours: 50, reply: 'x', replyLate: true })).toBe(true);
    expect(complaintLate({ ageHours: 72, reply: 'x' })).toBe(true);
    expect(lateAwareRate(5, 6, 1)).toEqual({ done: 5, of: 7 });
  });
  it('writes counts the way people say them', () => {
    expect([1, 2, 3, 11].map(daysAr)).toEqual(['يوم', 'يومين', '٣ أيام', '١١ يوم']);
    expect([0, 1, 2, 46, 80].map(hoursAr)).toEqual([
      'أقل من ساعة',
      'ساعة',
      'ساعتين',
      'يوم',
      '٣ أيام',
    ]);
    expect(countAr(4, ['رسالة', 'رسالتين', 'رسايل', 'رسالة'])).toBe('٤ رسايل');
  });
  it('caps a conversation with a weak dose answer at 50', () => {
    expect(chatScore([2, 0, 2, 2, 2], 0)).toEqual({ score: 50, capped: true, rated: 5 });
    expect(chatScore([0, 0, 1, 0, 0], 0)).toEqual({ score: 10, capped: false, rated: 5 });
    expect(chatScore([2, 1, 2, 0, 2], 1)).toEqual({ score: 70, capped: false, rated: 5 });
    expect(chatScore([2, null, 2, 2, 2], null)).toEqual({ score: 100, capped: false, rated: 4 });
  });
  it('puts open complaints first, then the highest spend', () => {
    const v = [
      { code: 'a', spendYear: 9 },
      { code: 'b', spendYear: 5 },
      { code: 'c', spendYear: 7 },
    ];
    expect(sortVips(v, new Set(['b'])).map((x) => x.code)).toEqual(['b', 'a', 'c']);
  });
  it('leaves Friday and Sunday out of the work days', () => {
    expect(isBranchDay('2027-01-01')).toBe(true);
    expect(isBranchDay('2027-01-03')).toBe(true);
    expect(isBranchDay('2027-01-02')).toBe(false);
    expect(workDays('2026-12-26', '2027-01-25')).toBe(22);
    expect(workDays('2027-01-02', '2027-01-25')).toBe(17);
  });
  it('adds each piece of work to the balance, and ends on the paid amount', () => {
    const task = {
      key: 'complaints' as const,
      title: '',
      amount: 250,
      parts: [
        { label: '', kind: 'rate' as const, done: 9, of: 10, target: 100 },
        { label: '', kind: 'count' as const, done: 11, target: 22 },
      ],
    };
    expect(taskBalance(task, 0).earned).toBeCloseTo(62.5);
    expect(taskBalance(task, 0.5)).toEqual({ earned: 118.75, held: false });
    expect(Math.round(taskBalance(task, 1).earned)).toBe(scoreTask(task, 1).money);
    task.parts[1].done = 2;
    expect(taskBalance(task, 1).held).toBe(true);
  });
  it('projects the month end', () => expect(projected(52, 0.5)).toBe(104));
});
