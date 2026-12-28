/**
 * Short phrases from WhatsApp request-group follow-up chatter. These can be attached
 * to a request by the burst merger, but they are not product names.
 */
export function isRequestChatNote(value: string | null | undefined): boolean {
  const text = String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[؟?!،,;:.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return false;

  return [
    /^(?:و\s*)?بيسال(?=\s|$)/u,
    /^طلبنا\s+نتابع(?=\s|$)/u,
    /^لما\s+(?:بيجي|يجي|تيجي)(?=\s|$)/u,
    /^(?:هو\s+)?احتمال(?=\s|$)/u,
    /^(?:و\s*)?بتسال(?=\s|$)/u,
    /^(?:و\s*)?سالنا(?=\s|$)/u,
    /^(?:و\s*)?سال(?:ت|وا)?\s+(?:عليه|عنه|عنها)(?=\s|$)/u,
    /^(?:و\s*)?طلبتهال(?:ه|ها)(?=\s|$)/u,
    /^(?:(?:وده|ودا|ده|دا|و\s+ده|و\s+دا)\s+)?مش\s+(?:عندنا|متوفر|موجود)(?=\s|$)/u,
    /^(?:هو\s+)?(?:خلصان|مقفول\s+عليه(?:ا)?)(?=\s|$)/u,
    /^(?:و\s*)?ولا\s+(?:ف|في)\s+(?:الشامي|شكري)(?=\s|$)/u,
  ].some((pattern) => pattern.test(text));
}
