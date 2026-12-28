// The three delivery levels (owner decision 2026-12-27) as they are explained on the delivery staff's statement.
// Display only: the rates that are paid come from the payroll's delivery classification.

export type DeliveryLevel = {
  level: 1 | 2 | 3;
  name: string;
  hour: number;
  order: number;
  trip: number;
  cap: number;
};

export const DELIVERY_LEVELS: readonly DeliveryLevel[] = [
  { level: 1, name: 'المستوى الأول', hour: 24, order: 12, trip: 6, cap: 1300 },
  { level: 2, name: 'المستوى التاني', hour: 23, order: 10, trip: 5, cap: 1000 },
  { level: 3, name: 'المستوى التالت', hour: 21.5, order: 8, trip: 4, cap: 750 },
];

export const PROMOTION = { days: 24, minutes: 130, moves: 600, violations: 5 } as const;

export const deliveryLevelByOrderRate = (orderRate: number) =>
  DELIVERY_LEVELS.find((row) => row.order === orderRate)?.level ?? null;
