// No remote adapters, API credentials, localhost probes or browser-controlled spend balances.
export type ProviderConfig =
  | { provider: 'browser'; enabled: boolean }
  | { provider: 'ollama'; enabled: boolean; approvedGatewayId: string }
  | { provider: 'openai'; enabled: boolean; monthlyCapCents: number };
export function policy(config: ProviderConfig, manager: boolean) {
  if (!manager || !config.enabled) return 'off';
  if (config.provider === 'browser') return 'local';
  if (
    config.provider === 'openai' &&
    (!Number.isSafeInteger(config.monthlyCapCents) || config.monthlyCapCents <= 0)
  )
    return 'limit-required';
  return 'server-disabled';
}
// A local model can suggest one enumerated read. The user must click and all normal
// intent, account, route, permission and RLS checks run again. Never parse commands.
const allowed = {
  sales: 'مبيعات الشهر ده',
  stock: 'الرواكد',
  attendance: 'مين اتأخر النهارده؟',
  morning: 'مراجعتي اليومية',
} as const;
export function readSuggestion(value: unknown) {
  if (typeof value !== 'string' || !Object.hasOwn(allowed, value)) return undefined;
  return allowed[value as keyof typeof allowed];
}
export function reviewLocalText(raw: string, source: string) {
  const clean = (s: string) =>
    s.replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[٬,]/g, '');
  const numbers = (s: string) => clean(s).match(/\d+(?:[.٫]\d+)?/g) || [];
  const known = new Set(numbers(source));
  const text = raw.trim();
  if (
    !text ||
    text.length > 3000 ||
    numbers(text).some((n) => !known.has(n)) ||
    /https?:\/\/|تم (?:تنفيذ|التنفيذ|اعتماد|خصم|تسجيل|إرسال)|<script/i.test(text)
  )
    throw Error('Unsupported suggestion');
  return text;
}
