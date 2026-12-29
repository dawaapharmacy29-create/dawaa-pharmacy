import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  matchArabic,
  offerNumbers,
  offerSettings,
  offerTemplateProblem,
  wrapName,
  type OfferArt,
} from '../../src/lib/youssefOfferTemplate';
import type { Settings } from '../../src/lib/youssefDesign';
vi.mock('@/supabaseClient', () => ({ supabase: {} }));

const all = JSON.parse(readFileSync('public/offer-3days/catalog.json', 'utf8'));
const p = {
  code: '14277',
  name: 'vichy normaderm cleanser 200 ml',
  branch: 'فرع شكري' as const,
  qty: 3,
  price: 800,
  day: '2026-12-29',
  expiry: null,
};
const art: OfferArt = { brand: 'VICHY', lines: ['a'], size: '200', percent: 25, center: 447 };
const s: Settings = {
  format: 'post',
  discount: 0,
  show: false,
  theme: 'auto',
  headline: 'x',
  template: 'threeDays',
};

describe('approved three-day offer template', () => {
  it('ships a photo for every catalogued item', () => {
    const codes = Object.keys(all);
    expect(codes.length).toBe(454);
    expect(codes.filter((c) => !existsSync('public/offer-3days/' + c + '.webp'))).toEqual([]);
    expect(codes.every((c) => [25, 30].includes(all[c][3]) && all[c][1].length === 3)).toBe(true);
  });
  it('uses the approved brand discount unless the owner sets one', () => {
    expect(offerNumbers(p, s, art)).toEqual({ before: '800', after: '600', percent: '25%' });
    expect(offerNumbers(p, { ...s, discount: 40 }, art)).toEqual({
      before: '800',
      after: '480',
      percent: '40%',
    });
  });
  it('never prints more discount than the price gives', () => {
    expect(offerNumbers(p, { ...s, cash: { kind: 'final', value: 500 } }, art)).toEqual({
      before: '800',
      after: '500',
      percent: '37%',
    });
    expect(offerNumbers(p, { ...s, cash: { kind: 'amount', value: 80 } }, art).percent).toBe('10%');
    expect(offerNumbers({ ...p, price: 635 }, s, art).after).toBe('476.25');
  });
  it('refuses a missing price, no discount and an offer above the price', () => {
    expect(offerTemplateProblem({ ...p, price: null }, s, art)).toBeTruthy();
    expect(offerTemplateProblem(p, s)).toBeTruthy();
    expect(
      offerTemplateProblem(p, { ...s, cash: { kind: 'final', value: 900 } }, art)
    ).toBeTruthy();
    expect(
      offerTemplateProblem(p, { ...s, cash: { kind: 'final', value: 799 } }, art)
    ).toBeTruthy();
    expect(offerTemplateProblem(p, { ...s, discount: NaN })).toBeTruthy();
  });
  it('fixes size, duration and visible price, and leaves the plain design alone', () => {
    expect(offerSettings(s, art)).toMatchObject({ format: 'story', show: true, durationDays: 3 });
    expect(offerSettings({ ...s, template: 'plain' }, art)).toMatchObject({
      format: 'post',
      show: false,
      discount: 0,
    });
  });
  it('finds an item by its Arabic name and never guesses', () => {
    expect(matchArabic(all, 'لغسول نورماديرم فيشي')).toContain('14277');
    expect(matchArabic(all, 'بنادول اكسترا')).toEqual([]);
    expect(matchArabic(all, 'vichy')).toEqual([]);
  });
  it('keeps every word of an uncatalogued name', () => {
    const name = 'new test moisturizing face cream extra long name 75 ml';
    expect(wrapName(name).length).toBeLessThanOrEqual(3);
    expect(wrapName(name).join(' ')).toBe(name);
  });
});
