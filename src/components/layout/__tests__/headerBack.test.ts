import { describe, expect, it } from 'vitest';
import { backTarget } from '@/lib/navigation/homePath';

describe('header back button', () => {
  it('goes to the previous page when there is one', () => {
    expect(backTarget(3, '/customer-service-tasks', '/customer-service-tasks')).toBe(-1);
  });
  it('goes to the user home when the page was opened directly', () => {
    expect(backTarget(0, '/team', '/')).toBe('/');
    expect(backTarget(undefined, '/customer-cashback', '/customer-service-tasks')).toBe(
      '/customer-service-tasks'
    );
  });
  it('hides on the user home with nothing before it', () => {
    expect(backTarget(0, '/', '/')).toBeNull();
    expect(backTarget(0, '/customer-service-tasks', '/customer-service-tasks')).toBeNull();
  });
});
