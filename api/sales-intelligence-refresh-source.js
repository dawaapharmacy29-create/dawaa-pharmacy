// GENERATED FILE — do not edit. Source: server/sales-intelligence-refresh-source.ts
// Regenerate with: node scripts/build-sales-intelligence-refresh-api.cjs

// server/sales-intelligence-refresh-source.ts
import { createHash } from "node:crypto";
import { createClient as createClient2 } from "@supabase/supabase-js";

// src/lib/salesIntelligence/persistence/writeSafety.ts
function errorText(error) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const { code, message: message2, details } = error;
    const text6 = [code, message2, details].filter(Boolean).map(String).join(" | ");
    return text6 || JSON.stringify(error);
  }
  return String(error);
}
function dropBrokenCharacters(value) {
  if (typeof value === "string") return value.replace(new RegExp("\\p{Surrogate}", "gu"), "");
  if (Array.isArray(value)) return value.map(dropBrokenCharacters);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, dropBrokenCharacters(entry)])
    );
  }
  return value;
}

// src/lib/customers/customerIdentity.ts
var INVALID_TEXT_VALUES = /* @__PURE__ */ new Set([
  "",
  "0",
  "null",
  "undefined",
  "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F",
  "\u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641",
  "\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0633\u062C\u0644",
  "\u0639\u0645\u064A\u0644 \u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629"
]);
function customerIdentityText(value) {
  return String(value ?? "").trim();
}
function isMeaningfulCustomerIdentityText(value) {
  return !INVALID_TEXT_VALUES.has(customerIdentityText(value).toLowerCase());
}
function normalizeCustomerCode(value) {
  const raw = customerIdentityText(value).replace(/^code:/i, "").trim();
  return isMeaningfulCustomerIdentityText(raw) ? raw : "";
}
function normalizeEgyptianCustomerPhone(value) {
  let digits = customerIdentityText(value).replace(/[٠-٩]/g, (digit) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(digit))).replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith("20") && digits.length === 12) digits = `0${digits.slice(2)}`;
  else if (digits.length === 10 && /^1[0125]\d{8}$/.test(digits)) digits = `0${digits}`;
  return digits;
}
function isValidEgyptianCustomerMobile(value) {
  return /^01[0125]\d{8}$/.test(normalizeEgyptianCustomerPhone(value));
}
function isCustomerIdentityUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    customerIdentityText(value)
  );
}
function normalizeDawaaCustomerCode(value) {
  return normalizeCustomerCode(value).replace(/\.0+$/, "");
}
function hasPhoneLikeTrailingDigits(value) {
  const raw = customerIdentityText(value).replace(/[٠-٩]/g, (digit) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(digit)));
  const tail = raw.match(/[\d\s+().-]+$/)?.[0]?.trim() ?? "";
  if (!/\d/.test(tail)) return false;
  const digits = tail.replace(/\D/g, "");
  const groups = tail.match(/\d+/g) ?? [];
  return tail.startsWith("+") || groups.length >= 3 || digits.length >= 10 || isValidEgyptianCustomerMobile(digits);
}
function customerLabelWithoutCourierContact(value) {
  const raw = customerIdentityText(value);
  const match = raw.match(/^(.+?\s+[٠-٩۰-۹\d]{2,8})[.\s]*رقم\s+للمندوب\s+([+٠-٩۰-۹\d\s()-]+)$/u);
  if (!match || !isValidEgyptianCustomerMobile(normalizeEgyptianCustomerPhone(match[2]))) return raw;
  return match[1].trim();
}
function customerLabelWithoutPriceNotes(value) {
  return customerIdentityText(value).replace(/\(\s*p\s*\.?\s*[0-9٠-٩۰-۹]+\s*\)/gi, " ").replace(/(^|[\s_(])p\s*\.?\s*[0-9٠-٩۰-۹]+(?=[\s_)]|$)/gi, "$1").replace(/\s+/g, " ").trim();
}
function extractTrailingCustomerCodeFromDisplayName(value) {
  const label = customerLabelWithoutPriceNotes(customerLabelWithoutCourierContact(value));
  if (hasPhoneLikeTrailingDigits(label)) return "";
  const raw = customerIdentityText(label).replace(/[٠-٩]/g, (digit) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(digit))).trim();
  const match = raw.match(/(?:^|[^0-9])(\d{2,9})\s*\)?\s*$/);
  if (!match) return "";
  const digits = match[1];
  if (digits.length >= 10 || /^01[0125]\d{8}$/.test(digits)) return "";
  return normalizeDawaaCustomerCode(digits);
}

// src/lib/branch.ts
var UNKNOWN_BRANCH = "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F";
var ALL_BRANCHES = "\u0643\u0644 \u0627\u0644\u0641\u0631\u0648\u0639";
var SHOKRY_BRANCH = "\u0641\u0631\u0639 \u0634\u0643\u0631\u064A";
var SHAMY_BRANCH = "\u0641\u0631\u0639 \u0627\u0644\u0634\u0627\u0645\u064A";
function normalizeArabicText(value) {
  return String(value || "").trim().replace(/[\u064B-\u065F\u0640]/g, "").replace(/[\u0623\u0625\u0622]/g, "\u0627").replace(/\u0649/g, "\u064A").replace(/\u0629/g, "\u0647").replace(/\s+/g, " ").toLowerCase();
}
function normalizeBranchName(value) {
  const text6 = String(value || "").trim();
  const normalized = normalizeArabicText(text6);
  if (!normalized) return UNKNOWN_BRANCH;
  if (/all|every|branches/i.test(normalized) || normalized.includes("\u0643\u0644") || normalized.includes("\u0627\u0644\u0643\u0644")) {
    return ALL_BRANCHES;
  }
  if (/shokry|shukri|shkri|shoukry|shoukri|abou\s*el\s*azm|abo\s*el\s*azm/i.test(normalized) || normalized.includes("\u0634\u0643\u0631\u064A") || normalized.includes("\u0627\u0644\u0639\u0632\u0645")) {
    return SHOKRY_BRANCH;
  }
  if (/shamy|shami|elshamy|el shamy|alshamy|al shamy|elshami|el shami/i.test(normalized) || normalized.includes("\u0627\u0644\u0634\u0627\u0645\u064A") || normalized.includes("\u0634\u0627\u0645\u064A")) {
    return SHAMY_BRANCH;
  }
  return text6;
}
var OPERATING_BRANCHES = [SHOKRY_BRANCH, SHAMY_BRANCH];
function isOperatingBranch(value) {
  if (!String(value ?? "").trim()) return false;
  return OPERATING_BRANCHES.includes(normalizeBranchName(value));
}

// src/lib/invoices/invoiceCore.ts
var EGYPTIAN_BRANCHES = [
  {
    canonical: "\u0641\u0631\u0639 \u0634\u0643\u0631\u064A",
    aliases: [/شكري/i, /شكرى/i, /shokry/i, /shoukry/i]
  },
  {
    canonical: "\u0641\u0631\u0639 \u0627\u0644\u0634\u0627\u0645\u064A",
    aliases: [/الشامي/i, /الشامى/i, /shamy/i, /shami/i]
  }
];
function cleanText(value) {
  return String(value ?? "").trim();
}
function normalizeInvoiceDigits(value) {
  return value.replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 1632)).replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 1776));
}
function parseInvoiceAmount(value) {
  if (value === null || value === void 0 || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const normalized = normalizeInvoiceDigits(cleanText(value)).replace(/[,،\s]/g, "").replace(/[٫]/g, ".").replace(/جنيه|ج\.م|egp/gi, "").replace(/[^0-9.-]/g, "");
  const amount = Number.parseFloat(normalized);
  return Number.isFinite(amount) ? amount : null;
}
function excelSerialToInvoiceDate(serial) {
  if (!Number.isFinite(serial) || serial <= 0) return null;
  const excelEpoch = Date.UTC(1899, 11, 30);
  const date = new Date(excelEpoch + Math.round(serial * 864e5));
  const year = date.getUTCFullYear();
  if (year < 1900 || year > 2100) return null;
  return date;
}
function parseInvoiceDateTime(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === "number") {
    return excelSerialToInvoiceDate(value)?.toISOString() ?? null;
  }
  const text6 = cleanText(value);
  if (!text6) return null;
  if (/^\d+(\.\d+)?$/.test(text6)) {
    const serial = Number.parseFloat(text6);
    if (serial > 4e4 && serial < 6e4) {
      return excelSerialToInvoiceDate(serial)?.toISOString() ?? null;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(text6)) {
    const parsed = new Date(text6);
    if (!Number.isNaN(parsed.getTime())) {
      const year = parsed.getUTCFullYear();
      if (year >= 2e3 && year <= 2100) return parsed.toISOString();
    }
  }
  const egyptian = text6.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
  );
  if (egyptian) {
    const [, dayText, monthText, yearText, hourText = "0", minuteText = "0", secondText = "0"] = egyptian;
    const year = Number(yearText.length === 2 ? `20${yearText}` : yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const hour = Number(hourText);
    const minute = Number(minuteText);
    const second = Number(secondText);
    if (year < 2e3 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      return null;
    }
    const parsed = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (!Number.isNaN(parsed.getTime()) && parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day) {
      return parsed.toISOString();
    }
    return null;
  }
  const fallback = new Date(text6);
  if (!Number.isNaN(fallback.getTime())) {
    const year = fallback.getUTCFullYear();
    if (year >= 2e3 && year <= 2100) return fallback.toISOString();
  }
  return null;
}
function firstValue(row, keys) {
  for (const key of keys) {
    const value = row[key];
    if (value !== void 0 && value !== null && cleanText(value) !== "") return value;
  }
  return null;
}
function getInvoiceAmount(row) {
  const value = firstValue(row, [
    "net_amount",
    "net_total",
    "total_amount",
    "amount",
    "gross_amount",
    "discounted_amount"
  ]);
  return parseInvoiceAmount(value) ?? 0;
}
function getInvoiceId(row) {
  return cleanText(firstValue(row, ["invoice_number", "invoice_no", "id"]));
}
function getInvoiceBranch(row, fallback = "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F") {
  const raw = cleanText(firstValue(row, ["branch_name", "branch"])) || fallback;
  const normalized = normalizeBranchName(raw);
  for (const branch of EGYPTIAN_BRANCHES) {
    if (branch.aliases.some((alias) => alias.test(raw) || alias.test(normalized))) {
      return branch.canonical;
    }
  }
  return normalized || raw || fallback;
}

// src/lib/supabase.ts
import { createClient } from "@supabase/supabase-js";
var supabaseUrl = process.env.VITE_SUPABASE_URL;
var supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
var hasSupabaseConfig = Boolean(supabaseUrl && supabaseAnonKey);
var AUTH_STORAGE_KEY = "dawaa_auth_user_v2";
var STAFF_SESSION_STORAGE_KEY = "dawaa_staff_session_token_v1";
function readStoredUserId() {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const candidate = [parsed.id, parsed.staff_id, parsed.username].find(
      (value) => typeof value === "string" && value.trim().length > 0
    );
    if (typeof candidate !== "string") return null;
    const normalized = candidate.trim();
    return normalized.length <= 160 ? normalized : null;
  } catch {
    return null;
  }
}
function readStoredStaffSessionToken() {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return null;
  try {
    const token2 = (window.localStorage.getItem(STAFF_SESSION_STORAGE_KEY) || "").trim();
    return token2.length >= 32 && token2.length <= 512 ? token2 : null;
  } catch {
    return null;
  }
}
function buildDawaaRequestHeaders(initHeaders) {
  const headers = new Headers(initHeaders);
  const sessionToken = readStoredStaffSessionToken();
  if (sessionToken) headers.set("x-dawaa-session-token", sessionToken);
  const userId = readStoredUserId();
  if (userId) headers.set("x-dawaa-user-id", userId);
  return headers;
}
var supabaseFetch = (input, init) => fetch(input, {
  ...init,
  headers: buildDawaaRequestHeaders(init?.headers)
});
function createStubClient() {
  const noop = () => stubQuery;
  const stubQuery = {
    select: async () => ({ data: [], error: null }),
    insert: async () => ({ data: null, error: null }),
    update: async () => ({ data: null, error: null }),
    delete: async () => ({ data: null, error: null }),
    upsert: async () => ({ data: null, error: null }),
    eq: () => stubQuery,
    order: () => stubQuery,
    limit: () => stubQuery,
    range: () => stubQuery,
    single: async () => ({ data: null, error: null }),
    maybeSingle: async () => ({ data: null, error: null }),
    is: () => stubQuery,
    or: () => stubQuery,
    match: () => stubQuery,
    filter: () => stubQuery,
    on: () => ({ subscribe: () => ({ unsubscribe: () => null }) })
  };
  return {
    from: () => stubQuery,
    rpc: async () => ({ data: null, error: null }),
    auth: {
      signIn: async () => ({ data: null, error: null }),
      signOut: async () => ({ error: null }),
      user: () => null,
      onAuthStateChange: () => ({ data: null })
    },
    storage: {
      from: () => ({ upload: async () => ({ data: null, error: null }) })
    }
  };
}
var supabase = hasSupabaseConfig ? createClient(
  hasSupabaseConfig ? supabaseUrl : "https://placeholder.supabase.co",
  hasSupabaseConfig ? supabaseAnonKey : "placeholder-anon-key",
  {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    realtime: { params: { eventsPerSecond: 10 } },
    global: { fetch: supabaseFetch }
  }
) : createStubClient();

// src/lib/readModels/invoiceRecordReadModel.ts
var SALES_INTELLIGENCE_INVOICE_SELECT = [
  "id",
  "invoice_number",
  "invoice_no",
  "invoice_datetime",
  "close_datetime",
  "invoice_date",
  "sale_date",
  "net_total",
  "total_amount",
  "net_amount",
  "amount",
  "gross_amount",
  "discount_amount",
  "branch",
  "branch_name",
  "customer_id",
  "customer_code",
  "customer_phone",
  "whatsapp_phone",
  "customer_name",
  "seller_name",
  "normalized_seller_name",
  "staff_id",
  "staff_name",
  "delivery_staff"
].join(",");
async function readInvoiceRecordById(invoiceId2, client = supabase) {
  const { data, error } = await client.from("sales_invoices").select(SALES_INTELLIGENCE_INVOICE_SELECT).eq("id", invoiceId2).maybeSingle();
  if (error) throw error;
  return data ?? null;
}
async function readInvoiceRecordsByIdentityWindow(args) {
  const client = args.client || supabase;
  const { data, error } = await client.from("sales_invoices").select(SALES_INTELLIGENCE_INVOICE_SELECT).gte("invoice_datetime", args.windowStartIso).lte("invoice_datetime", args.windowEndIso).eq(args.column, args.value).limit(args.limit);
  if (error) throw error;
  return data || [];
}

// src/lib/salesIntelligence/invoiceCandidateRetrieval.ts
var CANDIDATE_RETRIEVAL_TIME_WINDOW = {
  beforeCaseStartHours: 24,
  afterCaseEndHours: 168
};
var CANDIDATE_RETRIEVAL_MAX_ROWS = 200;
function withCandidatePoolCompleteness(rows, complete) {
  Object.defineProperty(rows, "candidatePoolComplete", {
    value: complete,
    configurable: true,
    writable: true,
    enumerable: false
  });
  return rows;
}
function buildInvoiceCandidateQuery(context) {
  const startMs = new Date(context.caseStartedAt).getTime();
  const endMsRaw = context.caseEndedAt ? new Date(context.caseEndedAt).getTime() : NaN;
  const endMs = Number.isFinite(endMsRaw) ? Math.max(endMsRaw, startMs) : startMs;
  const windowStart = new Date(startMs - CANDIDATE_RETRIEVAL_TIME_WINDOW.beforeCaseStartHours * 36e5);
  const windowEnd = new Date(endMs + CANDIDATE_RETRIEVAL_TIME_WINDOW.afterCaseEndHours * 36e5);
  const normalizedPhone = context.customerPhone ? normalizeEgyptianCustomerPhone(context.customerPhone) : "";
  const customerPhoneNormalized = isValidEgyptianCustomerMobile(normalizedPhone) ? normalizedPhone : null;
  const customerCodeNormalized = normalizeDawaaCustomerCode(context.customerCode);
  return {
    caseId: context.caseId,
    customerId: context.customerId,
    customerPhoneNormalized,
    customerCodeNormalized,
    customerNameRaw: context.customerName?.trim() || null,
    branchNameRaw: context.branchNameRaw,
    windowStartIso: windowStart.toISOString(),
    windowEndIso: windowEnd.toISOString(),
    limit: CANDIDATE_RETRIEVAL_MAX_ROWS
  };
}
async function fetchInvoiceCandidates(supabaseClient, query) {
  if (!query.customerCodeNormalized && !query.customerId && !query.customerPhoneNormalized) {
    return withCandidatePoolCompleteness([], true);
  }
  async function fetchByIdentity(column, value) {
    return await readInvoiceRecordsByIdentityWindow({
      column,
      value,
      windowStartIso: query.windowStartIso,
      windowEndIso: query.windowEndIso,
      limit: query.limit,
      client: supabaseClient
    });
  }
  const lookups = [];
  if (query.customerCodeNormalized) {
    lookups.push(fetchByIdentity("customer_code", query.customerCodeNormalized));
  }
  if (query.customerId) {
    lookups.push(fetchByIdentity("customer_id", query.customerId));
  }
  if (query.customerPhoneNormalized) {
    lookups.push(fetchByIdentity("customer_phone", query.customerPhoneNormalized));
    lookups.push(fetchByIdentity("whatsapp_phone", query.customerPhoneNormalized));
  }
  const resultSets = await Promise.all(lookups);
  const merged = /* @__PURE__ */ new Map();
  let fallbackIndex = 0;
  let lookupSaturated = false;
  for (const rows of resultSets) {
    if (rows.length >= query.limit) lookupSaturated = true;
    for (const row of rows) {
      const record = row;
      const rawId = String(record.id ?? "").trim();
      const invoiceId2 = getInvoiceId(row);
      const invoiceDatetime = String(record.invoice_datetime ?? "").trim();
      const branch = String(record.branch ?? record.branch_name ?? "").trim();
      const stableKey = rawId || (invoiceId2 ? `${invoiceId2}|${invoiceDatetime}|${branch}` : "") || `fallback:${fallbackIndex++}`;
      if (!merged.has(stableKey)) merged.set(stableKey, row);
    }
  }
  const allUniqueRows = Array.from(merged.values());
  const complete = !lookupSaturated && allUniqueRows.length <= query.limit;
  return withCandidatePoolCompleteness(allUniqueRows.slice(0, query.limit), complete);
}

// src/lib/time/cairoDateBoundary.ts
var CAIRO_TZ = "Africa/Cairo";
var cairoPartsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: CAIRO_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
});
function cairoOffsetAt(instantMs) {
  const parts = Object.fromEntries(
    cairoPartsFormat.formatToParts(new Date(instantMs)).map((part) => [part.type, part.value])
  );
  const wallAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return wallAsUtc - Math.floor(instantMs / 1e3) * 1e3;
}
function cairoWallClockToDate(year, month, day, hour = 0, minute = 0, second = 0) {
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  if (!Number.isFinite(wallAsUtc)) return null;
  const offsetBefore = cairoOffsetAt(wallAsUtc - 24 * 36e5);
  const offsetAfter = cairoOffsetAt(wallAsUtc + 24 * 36e5);
  const valid = [.../* @__PURE__ */ new Set([offsetBefore, offsetAfter])].map((offset) => wallAsUtc - offset).filter((candidate) => wallAsUtc - cairoOffsetAt(candidate) === candidate).sort((a, b) => a - b);
  const instant = valid.length ? valid[0] : wallAsUtc - offsetBefore;
  const date = new Date(instant);
  return Number.isNaN(date.getTime()) ? null : date;
}
var cairoDayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: CAIRO_TZ, year: "numeric", month: "2-digit", day: "2-digit" });
function cairoWallClockParts(date) {
  const local = new Date(date.getTime() + cairoOffsetAt(date.getTime()));
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    second: local.getUTCSeconds()
  };
}
function cairoCalendarParts(date) {
  const { year, month, day } = cairoWallClockParts(date);
  return { year, month, day };
}

// src/lib/whatsappConversationParser.ts
var STAFF_INTRO_PATTERNS = [
  /(?:مع\s+حضرتك|معاك(?:ي)?)\s+(?:(?:دكتور(?:ة)?|دكتوره|د\.?\s*\/?)\s*)?([^\n،,.]+?)\s+من\s+فرع\s+(?:شكري|الشامي)(?=[\s،,.!?؟]|$)/i,
  /مع\s+حضرتك\s+(?:(?:دكتور(?:ة)?|دكتوره|د\.?\s*\/?)\s*)?([^\n،,.]+?)\s+من\s+(?:خدمة\s*(?:ال)?عملاء(?:\s+(?:صيدليات\s+)?دواء)?|صيدليات\s+دواء)/i,
  // Branch template: "مع حضرتك د علا اقدر اساعد حضرتك ازاي" — the doctor may also omit the title.
  /(?:مع\s+حضرتك|معاك(?:ي)?)\s+(?:(?:دكتور(?:ة)?|دكتوره|د\.?\s*\/?)\s*)?([^\n،,.]+?)\s+(?:[اأإ]?قدر|[اأ]ساعد|نقدر|نساعد)(?=[\s،,.!?؟]|$)/i,
  /مع حضرتك\s+(?:دكتور(?:ة)?\s+|دكتوره\s+|د(?:[./-]\s*|\s+))([^\n،,.]+)/i,
  /معاك(?:ي)?\s+(?:دكتور(?:ة)?\s+|دكتوره\s+|د(?:[./-]\s*|\s+))([^\n،,.]+)/i,
  /(?:د\.?|دكتور(?:ة)?|دكتوره)\s+([^\n،,.]+)\s+من\s+(?:خدمة (?:ال)?عملاء|صيدليات)\s+دواء/i,
  // Name-first branch template: "صيدليات دواء 💚 د وليد مع حضرتك اقدر اساعد حضرتك ازاي".
  // The title must stand alone (so the «د» of «دواء» never starts a name) and the greeting
  // phrase must follow, so an ordinary "… مع حضرتك" reply is never read as an introduction.
  new RegExp("(?<!\\p{L})(?:\u062F\u0643\u062A\u0648\u0631(?:\u0629)?[^\\S\\n]+|\u062F\u0643\u062A\u0648\u0631\u0647[^\\S\\n]+|\u062F(?:[./-][^\\S\\n]*|[^\\S\\n]+))(\\p{L}+(?:[^\\S\\n]+\\p{L}+){0,2}?)[^\\S\\n]+\u0645\u0639[^\\S\\n]+\u062D\u0636\u0631\u062A\u0643[^\\S\\n]+(?:[\u0627\u0623\u0625]?\u0642\u062F\u0631|[\u0627\u0623]\u0633\u0627\u0639\u062F|\u0646\u0642\u062F\u0631|\u0646\u0633\u0627\u0639\u062F)(?=[\\s\u060C,.!?\u061F]|$)", "u")
];
var PHARMACY_TEXT_RX = /(صيدليات دواء|مع حضرتك|تحت امر حضرتك|تحت أمر حضرتك|تم تأكيد الطلب|جاري الارسال|جاري الإرسال)/i;
var MEDIA_KIND_SET = /* @__PURE__ */ new Set(["image", "voice", "video", "document"]);
function normalizeYear(raw) {
  return raw < 100 ? 2e3 + raw : raw;
}
function normalizeMeridiem(raw) {
  const value = String(raw || "").trim().toLowerCase();
  if (value === "pm" || value === "\u0645") return "pm";
  if (value === "am" || value === "\u0635") return "am";
  return "";
}
function resolveDayMonth(a, b, year) {
  if (a > 12 && b <= 12) return { day: a, month: b };
  if (b > 12 && a <= 12) return { day: b, month: a };
  if (String(year).length === 4 && a >= 13) return { day: a, month: b };
  return { day: b, month: a };
}
function parsePrefix(line) {
  const normalized = line.replace(/^\u200e/, "");
  const patterns = [
    /^\[?(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([APap][Mm]|[صم])?\]?\s*[-–]?\s*(.*)$/,
    /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([APap][Mm]|[صم])?\s*[-–]\s*(.*)$/
  ];
  for (const rx of patterns) {
    const match = normalized.match(rx);
    if (!match) continue;
    const first = Number(match[1]);
    const second = Number(match[2]);
    const rawYear = Number(match[3]);
    const year = normalizeYear(rawYear);
    const { day, month } = resolveDayMonth(first, second, rawYear);
    return {
      day,
      month,
      year,
      hour: Number(match[4]),
      minute: Number(match[5]),
      second: Number(match[6] || 0),
      meridiem: normalizeMeridiem(match[7] || ""),
      rest: match[8] || "",
      rawTimestamp: `${match[1]}/${match[2]}/${match[3]}, ${match[4]}:${match[5]}${match[6] ? `:${match[6]}` : ""}${match[7] ? ` ${match[7]}` : ""}`
    };
  }
  return null;
}
function timestampFromPrefix(prefix) {
  let hour = prefix.hour;
  if (prefix.meridiem === "pm" && hour < 12) hour += 12;
  if (prefix.meridiem === "am" && hour === 12) hour = 0;
  return cairoWallClockToDate(prefix.year, prefix.month, prefix.day, hour, prefix.minute, prefix.second);
}
function detectKind(text6) {
  const value = text6.toLowerCase();
  if (/(messages and calls are end-to-end encrypted|created group|added you|changed the subject|security code changed)/i.test(text6)) return "system";
  if (/<voice message omitted>|audio omitted|صوت محذوف|\[voice message\]|\.(?:opus|ogg|mp3|m4a|wav)(?:\s|$|\))/i.test(
    text6
  ))
    return "voice";
  if (/<image omitted>|image omitted|صورة محذوفة|\[image\]|\.(?:jpe?g|png|webp|gif|heic)(?:\s|$|\))/i.test(
    text6
  ))
    return "image";
  if (/<video omitted>|video omitted|فيديو محذوف|\[video\]|\.(?:mp4|mov)(?:\s|$|\))/i.test(text6))
    return "video";
  if (/<document omitted>|document omitted|مستند محذوف|\[document\]|\[file\]|\.(?:pdf|docx?|xlsx?)(?:\s|$|\))/i.test(
    text6
  ))
    return "document";
  if (/you deleted this message|this message was deleted|تم حذف هذه الرسالة/i.test(value))
    return "deleted";
  if (/omitted>|محذوف/i.test(value)) return "unknown";
  return "text";
}
function hasMediaPlaceholder(text6, kind) {
  return MEDIA_KIND_SET.has(kind) && /(omitted>|\[(?:voice message|image|video|document|file)\]|<attached:|\.(?:jpe?g|png|webp|gif|heic|opus|ogg|mp3|m4a|wav|mp4|mov|pdf|docx?|xlsx?))/i.test(
    text6
  );
}
function messageId(index, timestamp, sender) {
  return `${timestamp.getTime()}-${index}-${sender}`;
}
function isExplicitOutboundSender(sender) {
  const value = sender.trim().toLowerCase();
  return value === "you" || value === "me" || value === "\u0623\u0646\u062A" || value === "\u0627\u0646\u062A" || value === "\u0623\u0646\u0627" || value === "\u0627\u0646\u0627";
}
function inferPharmacySender(messages) {
  const nonSystem = messages.filter((m) => m.direction !== "system");
  const senders = Array.from(new Set(nonSystem.map((m) => m.sender)));
  let best = null;
  for (const sender of senders) {
    const owned = nonSystem.filter((m) => m.sender === sender);
    let score = 0;
    for (const message2 of owned) {
      if (STAFF_INTRO_PATTERNS.some((rx) => rx.test(message2.text))) score += 8;
      if (PHARMACY_TEXT_RX.test(message2.text)) score += 2;
    }
    if (!best || score > best.score) best = { sender, score };
  }
  return best && best.score >= 4 ? best.sender : null;
}
function finalizeDirections(messages) {
  const humans = messages.filter(
    (message2) => message2.kind !== "system" && message2.direction !== "system"
  );
  if (!humans.some((m) => m.direction === "outbound")) {
    const pharmacySender = inferPharmacySender(humans);
    if (pharmacySender)
      humans.forEach((m) => {
        m.direction = m.sender === pharmacySender ? "outbound" : "inbound";
      });
  }
  return humans;
}
function parseTextExport(text6) {
  const lines = text6.replace(/^\uFEFF/, "").split(/\r?\n/);
  const messages = [];
  let current = null;
  for (const line of lines) {
    const prefix = parsePrefix(line);
    if (prefix) {
      if (current) messages.push(current);
      const timestamp = timestampFromPrefix(prefix);
      if (!timestamp) {
        current = null;
        continue;
      }
      const speakerMatch = prefix.rest.match(/^([^:]{1,100}):\s?([\s\S]*)$/);
      if (!speakerMatch) {
        current = {
          id: messageId(messages.length, timestamp, "system"),
          timestamp,
          rawTimestamp: prefix.rawTimestamp,
          sender: "system",
          text: prefix.rest.trim(),
          direction: "system",
          kind: "system",
          forwarded: false,
          raw: line,
          sourceFormat: "txt",
          replyTo: null,
          mediaPlaceholder: false,
          mediaAvailable: false
        };
        continue;
      }
      const sender = speakerMatch[1].trim();
      const body = speakerMatch[2] || "";
      const kind = detectKind(body);
      current = {
        id: messageId(messages.length, timestamp, sender),
        timestamp,
        rawTimestamp: prefix.rawTimestamp,
        sender,
        text: body,
        direction: isExplicitOutboundSender(sender) ? "outbound" : "inbound",
        kind,
        forwarded: /^\[?forwarded\]?|تمت إعادة توجيه/i.test(body.trim()),
        raw: line,
        sourceFormat: "txt",
        replyTo: null,
        mediaPlaceholder: hasMediaPlaceholder(body, kind),
        mediaAvailable: false
      };
      continue;
    }
    if (current) {
      current.text += `${current.text ? "\n" : ""}${line}`;
      current.raw += `
${line}`;
      current.kind = detectKind(current.text);
      current.mediaPlaceholder = hasMediaPlaceholder(current.text, current.kind);
    }
  }
  if (current) messages.push(current);
  finalizeDirections(messages);
  return messages;
}
var MONTHS = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12
};
function parseMarkdownDateHeading(line) {
  const match = line.trim().match(/^##\s+([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})\s*$/);
  if (!match) return null;
  const month = MONTHS[match[1].toLowerCase()];
  if (!month) return null;
  return { year: Number(match[3]), month, day: Number(match[2]) };
}
function parseMarkdownClockSeconds(raw) {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([APap][Mm])$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const meridiem = match[4].toLowerCase();
  if (meridiem === "pm" && hour < 12) hour += 12;
  if (meridiem === "am" && hour === 12) hour = 0;
  return hour * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
}
function parseMarkdownTime(raw, date) {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([APap][Mm])$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const meridiem = match[4].toLowerCase();
  if (meridiem === "pm" && hour < 12) hour += 12;
  if (meridiem === "am" && hour === 12) hour = 0;
  return cairoWallClockToDate(date.year, date.month, date.day, hour, Number(match[2]), Number(match[3] || 0));
}
function parseMarkdownReply(lines) {
  const quoteLines = lines.filter((line) => /^>\s?/.test(line.trim()));
  if (!quoteLines.length) return null;
  const combined = quoteLines.map((line) => line.trim().replace(/^>\s?/, "")).join("\n").trim();
  const italic = combined.match(/^_([^:]{1,100}):\s*([\s\S]*?)_$/);
  if (italic)
    return { sender: italic[1].trim(), text: italic[2].trim() };
  const plain = combined.match(/^([^:]{1,100}):\s*([\s\S]*)$/);
  if (plain)
    return {
      sender: plain[1].trim(),
      text: plain[2].trim().replace(/^_|_$/g, "")
    };
  return { sender: null, text: combined.replace(/^_|_$/g, "") };
}
function trustedDateParts(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}
function parseMarkdownExport(text6, trustedConversationStartedAt) {
  const lines = text6.replace(/^\uFEFF/, "").split(/\r?\n/);
  const messages = [];
  let currentDate = trustedDateParts(trustedConversationStartedAt);
  const trustedAnchor = trustedConversationStartedAt ? trustedConversationStartedAt instanceof Date ? trustedConversationStartedAt : new Date(trustedConversationStartedAt) : null;
  let usingTrustedTimeOnlyTimeline = Boolean(trustedAnchor && !Number.isNaN(trustedAnchor.getTime()));
  let firstClockSeconds = null;
  let previousAbsoluteClockSeconds = null;
  let current = null;
  const flush = () => {
    if (!current) return;
    const allBody = [current.initialBody, ...current.bodyLines].join("\n").trim();
    const replyTo = parseMarkdownReply(current.bodyLines);
    const bodyLines = current.bodyLines.filter((line) => !/^>\s?/.test(line.trim()));
    const body = [current.initialBody, ...bodyLines].join("\n").trim();
    const kind = detectKind(body || allBody);
    const sender = current.sender.trim();
    messages.push({
      id: messageId(messages.length, current.timestamp, sender),
      timestamp: current.timestamp,
      rawTimestamp: current.rawTimestamp,
      sender,
      text: body,
      direction: isExplicitOutboundSender(sender) ? "outbound" : "inbound",
      kind,
      forwarded: /^\[forwarded\]/i.test(body),
      raw: current.rawLines.join("\n"),
      sourceFormat: "md",
      replyTo,
      mediaPlaceholder: hasMediaPlaceholder(body || allBody, kind),
      mediaAvailable: false
    });
    current = null;
  };
  for (const line of lines) {
    const dateHeading = parseMarkdownDateHeading(line);
    if (dateHeading) {
      flush();
      currentDate = dateHeading;
      usingTrustedTimeOnlyTimeline = false;
      firstClockSeconds = null;
      previousAbsoluteClockSeconds = null;
      continue;
    }
    if (!currentDate) continue;
    const header = line.match(
      /^\[(\d{1,2}:\d{2}(?::\d{2})?\s*[APap][Mm])\]\s+\*\*([^*]{1,100}):\*\*\s?(.*)$/
    );
    if (header) {
      flush();
      let timestamp = null;
      if (usingTrustedTimeOnlyTimeline && trustedAnchor) {
        const clockSeconds = parseMarkdownClockSeconds(header[1]);
        if (clockSeconds != null) {
          if (firstClockSeconds == null) {
            firstClockSeconds = clockSeconds;
            previousAbsoluteClockSeconds = clockSeconds;
            timestamp = new Date(trustedAnchor.getTime());
          } else {
            let absoluteClockSeconds = clockSeconds;
            while (previousAbsoluteClockSeconds != null && absoluteClockSeconds < previousAbsoluteClockSeconds) {
              absoluteClockSeconds += 24 * 3600;
            }
            previousAbsoluteClockSeconds = absoluteClockSeconds;
            timestamp = new Date(trustedAnchor.getTime() + (absoluteClockSeconds - firstClockSeconds) * 1e3);
          }
        }
      } else {
        timestamp = parseMarkdownTime(header[1], currentDate);
      }
      if (!timestamp) continue;
      current = {
        timestamp,
        rawTimestamp: `${currentDate.year}-${String(currentDate.month).padStart(2, "0")}-${String(currentDate.day).padStart(2, "0")} ${header[1]}`,
        sender: header[2],
        initialBody: header[3] || "",
        bodyLines: [],
        rawLines: [line]
      };
      continue;
    }
    if (current) {
      current.bodyLines.push(line);
      current.rawLines.push(line);
    }
  }
  flush();
  finalizeDirections(messages);
  return messages;
}
function detectWhatsAppExportFormat(text6) {
  const head = text6.slice(0, 5e3);
  if (/^# WhatsApp Chat Export:/m.test(head) || /^##\s+[A-Za-z]+\s+\d{1,2},\s+\d{4}$/m.test(head) || /^\[\d{1,2}:\d{2}(?::\d{2})?\s*[APap][Mm]\]\s+\*\*[^*]{1,100}:\*\*/m.test(head)) return "md";
  return "txt";
}
function rebaseTextTimelineToTrustedStart(messages, trustedConversationStartedAt) {
  if (!messages.length || !trustedConversationStartedAt) return messages;
  const trusted = new Date(trustedConversationStartedAt);
  if (Number.isNaN(trusted.getTime())) return messages;
  const delta = trusted.getTime() - messages[0].timestamp.getTime();
  if (!Number.isFinite(delta) || delta === 0) return messages;
  return messages.map((message2, index) => {
    const timestamp = new Date(message2.timestamp.getTime() + delta);
    return { ...message2, timestamp, id: messageId(index, timestamp, message2.sender) };
  });
}
function parseWhatsAppExport(text6, options = {}) {
  if (detectWhatsAppExportFormat(text6) === "md") {
    return parseMarkdownExport(text6, options.trustedConversationStartedAt);
  }
  return rebaseTextTimelineToTrustedStart(parseTextExport(text6), options.trustedConversationStartedAt);
}
function isCustomerServiceIntroduction(message2) {
  return Boolean(extractIntroducedStaffName(message2)) && /من\s+خدمة\s*(?:ال)?عملاء/u.test(message2.text);
}
var STAFF_INTRO_TAIL_RX = /(?:^|\s)(?:[اأإ]?قدر|[اأ]ساعد|نقدر|نساعد|[اإ]زا[يى]|تحت\s+[اأ]مر|(?:في|فى|ف)\s+خدم[ةه]|يسعدن[يى]|من\s+(?:فرع|خدم[ةه]|صيدليات))(?=\s|[؟?!.،,]|$)[\s\S]*$/u;
function cleanIntroducedStaffName(raw) {
  const name = String(raw ?? "").replace(STAFF_INTRO_TAIL_RX, "").replace(/[^\p{L}\p{M}\s/.]/gu, " ").replace(/\s+/g, " ").trim();
  if (!name || !new RegExp("\\p{L}", "u").test(name)) return null;
  const words = name.replace(/^(?:دكتور[ةه]?|د)\s*[./]?\s*/u, "").split(" ").filter(Boolean);
  if (!words.length || words.length > 3) return null;
  return name;
}
function extractIntroducedStaffName(message2) {
  if (message2.direction !== "outbound") return null;
  for (const pattern of STAFF_INTRO_PATTERNS) {
    const match = message2.text.match(pattern);
    const name = cleanIntroducedStaffName(match?.[1]);
    if (name) return name;
  }
  return null;
}
function extractStaffNames(messages) {
  const names = /* @__PURE__ */ new Set();
  for (const message2 of messages.filter((m) => m.direction === "outbound")) {
    const name = extractIntroducedStaffName(message2);
    if (name) names.add(name);
  }
  return [...names];
}
function buildSession(messages, index) {
  const first = messages[0];
  const last = messages[messages.length - 1];
  const mediaKinds = messages.reduce(
    (acc, message2) => {
      acc[message2.kind] = (acc[message2.kind] || 0) + 1;
      return acc;
    },
    {}
  );
  const mediaCount = messages.filter((m) => MEDIA_KIND_SET.has(m.kind)).length;
  const missingMediaCount = messages.filter(
    (m) => MEDIA_KIND_SET.has(m.kind) && !m.mediaAvailable
  ).length;
  const participants = Array.from(
    new Set(messages.filter((m) => m.direction !== "system").map((m) => m.sender))
  );
  const inboundSender = messages.find((m) => m.direction === "inbound")?.sender || null;
  return {
    id: `${first.timestamp.getTime()}-${index}`,
    startedAt: first.timestamp,
    endedAt: last.timestamp,
    messages,
    participants,
    outboundStaffNames: extractStaffNames(messages),
    customerName: inboundSender,
    mediaCount,
    mediaKinds,
    missingMediaCount,
    replyCount: messages.filter((m) => Boolean(m.replyTo?.text)).length,
    forwardedCount: messages.filter((m) => m.forwarded).length
  };
}
function splitWhatsAppSessions(messages, gapMinutes = 120) {
  const humans = messages.filter((m) => m.direction !== "system" && m.kind !== "system");
  if (!humans.length) return [];
  const sorted = humans.slice().sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const groups = [];
  let current = [];
  for (const message2 of sorted) {
    const previous = current[current.length - 1];
    const gap = previous ? (message2.timestamp.getTime() - previous.timestamp.getTime()) / 6e4 : 0;
    if (current.length && gap > gapMinutes) {
      groups.push(current);
      current = [];
    }
    current.push(message2);
  }
  if (current.length) groups.push(current);
  return groups.map((group, index) => buildSession(group, index));
}

// src/lib/whatsappSemanticSignalsV32.ts
var GREETING_ONLY_RX = /^(?:و)?(?:ال{1,2})?سلام\s*عليكم(?:\s*(?:و)?رحمة?\s*الله(?:\s*(?:و)?بركاته)?)?[!.، ]*$|^[اأإ]هل[اً]?\s*(?:و\s*سهل[اً]?)?[!.، ]*$|^مرحب[اً]?[!.، ]*$|^ه?اي[!.، ]*$|^صباح\s*ال(?:خير|نور|فل|ورد)[!.، ]*$|^مساء\s*ال(?:خير|نور|فل|ورد)[!.، ]*$/i;
var AUTOMATED_REPLY_RX = /رسال[ةه]\s*(آلي[ةه]|تلقائي[ةه])|رد\s*تلقائي|هذه\s*رساله\s*تلقائيه|out\s*of\s*office|automated\s*reply|بعيد[ًا]?\s*عن\s*مكتبي|خارج\s*مواعيد\s*العمل\s*الرسمي[ةه]?\s*نرد\s*عليك/i;
var REQUEST_VERB_RX = /محتاج|عايز|عاوز|ممكن\s+(?:اطلب|اخد|احصل)|هات(?:ي)?\s|ابعت(?:لي|يلي)/i;
var CLARIFICATION_MARK_RX = /[؟?]/;
var EXPLICIT_CONFIRMATION_RX = /تم\s*تأكيد\s*الطلب|تم\s*تسجيل(?:\s*طلبك)?|تسجيل\s*طلبك|الأورد?ر\s*اتأكد|تم\s*الطلب|تمام\s*سجلت\s*لحضرتك|تم\s*ال[اإ]رسال/i;
var STRONG_IMPLICIT_CONFIRMATION_RX = /(?:من\s*)?عني?ا(؟)?\s*(?:حاضر|لحضرتك)?|حاضر\s*(?:هبعت(?:هم|ه)?|هيكون\s*عند\s*حضرتك)|تمام\s*هيتبعت|تمام\s*يا\s*فندم\s*جاري\s*(?:التجهيز|ال[اإ]رسال)|جاري\s*(?:التجهيز|ال[اإ]رسال)|هبعت(?:لك|له|لحضرتك|هم)/i;
var WEAK_IMPLICIT_RX = /^(?:تمام|حاضر|اوك|ok|ماشي|خلاص)[!.، ]*$/i;
var ACCEPTANCE_RX = /^(?:تمام|ماشي|ايوا|ايوه|اه|آه|موافق|تمام\s*كده|خلاص\s*ابعت(?:ه|هم|يه|يهم)?)(?:\s+يا\s*(?:دكتور[ةه]?|فندم))?(?:\s*(?:(?:ان|إن)\s*شاء\s*الله|[اإ]نشاء\s*الله|[اإ]نشالله|ان\s*شالله))?[!.، ]*$|(?:تمام|ايوا|ايوه|اه|آه)[،, ]*\s*(?:هطلبه|ابعت(?:ه|هم|يه|يهم)?|يبقى\s*كده)/i;
var REJECTION_RX = /^(?:لا|لأ)[!.، ]*$|مش\s*عايز(?:ه)?|معلش\s*مش\s*هاخد(?:ه|ها)?|مش\s*محتاج(?:ه)?/i;
var THANKS_CLOSING_ONLY_RX = /^(?:شكرًا|شكرا)(?:\s*لحضرتك)?[!.، ]*$|^لا\s*شكرا[!.، ]*$|^تسلم(?:ي|لي)?[!.، ]*$|^الله\s*يسلم(?:ك|ي)?[!.، ]*$|^وصل(?:ني|تلي)?[!.، ]*$|^(?:ربنا|الله)\s*(?:(?:و\s*)?(?:(?:يسعد|يخلي|يكرم|يحفظ)(?:ك|كي|كم|ي)?|يبارك\s*(?:في|ل)(?:ك|كي|كم|ي))(?:\s*(?:جميعا|جميعًا|كلكم|يا\s*رب|يارب))?[!.،\s🤲🙏❤️🌹🌷💙]*)+$/iu;
var COURTESY_ONLY_TOKENS_RX = /^(?:(?:تمام|ماشي|اوك|ok|شكرا|شكرًا|متشكر|متشكرين|جزيلا|جزيلًا|تسلم|تسلمي|تسلموا|لحضرتك|حضرتك|ليك|ليكي|ليكم|ي|يا|دكتور|دكتوره|دكتورة|دكتورنا|فندم|حبيبي|حبيبتي)[\s!.،,🙏❤️🌹🌷💙🤲]*)+$/iu;
var THANKS_WORD_RX = /شكر|متشكر|تسلم/u;
var SATISFACTION_FEEDBACK_RX = /(?:الحمد\s*لله|الحمدلله).*(?:شكرا|شكرًا|متشكر)\s*(?:على|ع)\s*(?:متابعت|اهتمام|سؤال)/u;
var FEEDBACK_DISQUALIFIER_RX = /[؟?]|مش|لسه|مجاش|موصلش|غلط|تأخير|اتأخر|وجع|تعبان|بيسرب|(?:^|\s)و?(?:علب|شريط|دوا|كريم|ابعت|هات)/u;
var CORRECTION_RX = /لا\s*قصدي|مش\s*ده(?:\s*اللي)?|ده\s*مش(?:\s*اللي)?|أنا\s*(?:أ|ا)قصد|لا\s*التاني\b|مش\s*كده|لا\s*حضرتك\s*فهمتني\s*غلط|أنا\s*قلت|فهمت\s*غلط/i;
var QUANTITY_RX = /(\d+|واحد[ةه]?|اتنين|تلات[ةه]?|أربع[ةه]?|خمس[ةه]?)\s*(علبة|علب|حبة|حبوب|شريط|عبوة|قطعة|كيس)/i;
var REFERENCE_QUANTITY_RX = /(?:منه|من\s*ده|من\s*دا)\s*(اتنين|تلات[ةه]?|أربع[ةه]?|خمس[ةه]?|\d+)|(\d+|واحد[ةه]?|اتنين|تلات[ةه]?)\s*(?:منه|من\s*(?:ده|دا))(?:\s|$|[.!،؟?])/i;
var PHONE_RX = /01[0-2,5]\d{8}/;
var ADDRESS_RX = /العنوان\s*[:\-]?\s*\S+|عنوانك|هيوصل\s*ل(?:ـ|حضرتك)/i;
var PRICE_RX = /(\d+(?:\.\d+)?)\s*(جنيه|جنيها|ج\.?م\.?|ج(?=$|[\s.!،؟?])|le|egp)/i;
var DELIVERY_RX = /توصيل|دليفري|delivery/i;
var PROMISE_RX = /هبعت(?:لك|لحضرتك)?|هيوصل|هجهز(?:لك|لحضرتك)?|هوصلك/i;
var UNAVAILABLE_RX = /(?:مش|مو|غير)\s*(?:موجود|متوفر|متاح)[ةه]?|مفيش\s*(?:منه|منها|حاليا|حاليًا|عندنا)|مش\s*عندنا|(?:الصنف|المنتج|ده|دي|هو|هي)\s*(?:خلص|خلصان[ةه]?|نفذ|ناقص[ةه]?)|(?:خلص|نفذ|ناقص[ةه]?)\s*(?:من\s*(?:عندنا|السوق|الشركة)|حاليا|حاليًا)|ناقص\s*في\s*السوق/i;
var NON_STOCK_FORM_NONEXISTENCE_RX = /مفيش\s+من[هة]\s+(?:لبوس|[أا]قراص|كبسولات|شراب|حقن|نقط|كريم|مرهم|جل|بخاخ)(?![\p{L}])/iu;
var EXPLICIT_STOCK_SCOPE_RX = /(?:عندنا|في\s+(?:الصيدلية|المخزن|الفرع)|حالي[ًاأا]*|خلص|مش\s+(?:متوفر|موجود)|من\s+المخزن)/iu;
var AVAILABLE_RX = /(?:^|[\s،,])(?:موجود|متوفر|متاح)[ةه]?(?:$|[\s،,!.])|عندنا\s*(?:منه|منها)|(?:اه|أه|آه|ايوه|أيوه|ايوا)\s*(?:موجود|متوفر)/i;
var NON_STOCK_AVAILABILITY_CONTEXT_RX = /(?:خدمة\s*)?(?:التوصيل|الدليفري|delivery)|(?:لما\s*(?:يكون|يبقى)\s*|(?:فرص[ةه]|وقت|حضرتك)\s*)متاح[ةه]?\s*(?:(?:اننا|إننا|ان|أن)\s*)?(?:نتواصل|[اأ]تصل|[اأ]كلم)(?![\p{L}])|(?:الدفع|التحويل|فودافون\s*كاش|انستا\s*باي|instapay|visa|فيزا|mastercard|ماستر\s*كارد)/iu;
var COMMIT_RECIPIENT = String.raw`(?:لك|ليك|ليكي|لكي|لكم|لحضرتك|لحضرتكم|لحضرتكو|حضرتك|معاك|معاكي|مع\s*حضرتك|عليك|عليكي|على\s*حضرتك)`;
var COMMIT_FILLER = String.raw`(?:يا\s*(?:ا)?فندم|يا\s*دكتور[ةه]?|حالا|حالًا|دلوقتي|دلوقت|فورا|فورًا|بنفسي|تاني|كده|بس|ان\s*شاء\s*الله|إن\s*شاء\s*الله)`;
var COMMIT_GAP = String.raw`(?:\s+(?:${COMMIT_RECIPIENT}|${COMMIT_FILLER}))*`;
var COMMIT_FUTURE = String.raw`(?<![\p{L}\p{N}])(?<!(?:مش|مو|لن|ماش)\s+)(?:و|ف)?(?:ه|ها|هن|ح|حن)`;
var CHECK_VERB = String.raw`(?:راجع|شوف|بص|تأكد|اتأكد|أتأكد|سأل|اسأل|أسأل|كشف)`;
var REPLY_VERB = String.raw`(?:تابع|كلم|رد|بلغ|عرف|قول|رجع)`;
var COMMIT_PREPOSITION = String.raw`(?:\s+(?:من|عن|على|ع|في|إذا|اذا|لو)\s*)?`;
var AVAILABILITY_OBJECT = String.raw`(?:(?:ال)?(?:توفر|توافر)\S*|(?:ال)?مخزن|(?:ال)?مخزون|(?:ال)?ستوك|stock|(?:ال)?فرع(?:\s*(?:التاني|الثاني|التانى))?|(?:ال)?كمي[ةه]|(?:هو|هي|ده|دي)?\s*(?:موجود|متوفر|متاح)[ةه]?\s*(?:ولا\s*(?:لا|لأ|لاء)|او\s*لا|أو\s*لا)|عند(?:نا|ه|ها)\s*(?:ولا\s*(?:لا|لأ)))`;
var WAIT_THEN_CHECK = String.raw`(?:ثواني|ثانية|لحظ[ةه]|لحظات|دقيق[ةه]|دقايق)\s*(?:و\s*)?(?:أ|ا)?(?:شوف|تأكد|اتأكد|سأل|راجع)`;
var COMMIT_CHECK_WITH_OBJECT_RX = new RegExp(
  `${COMMIT_FUTURE}${CHECK_VERB}(?:\u0647|\u0647\u0627|\u0647\u0645)?${COMMIT_GAP}${COMMIT_PREPOSITION}${COMMIT_GAP}\\s*${AVAILABILITY_OBJECT}`,
  "iu"
);
var COMMIT_BARE_CHECK_RX = new RegExp(
  `${COMMIT_FUTURE}(?:\u0634\u0648\u0641|\u062A\u0623\u0643\u062F|\u0627\u062A\u0623\u0643\u062F)(?:\u0647|\u0647\u0627|\u0647\u0645)?(?![\\p{L}])|${COMMIT_FUTURE}(?:\u0633\u0623\u0644|\u0627\u0633\u0623\u0644)\\s*${COMMIT_RECIPIENT}|${WAIT_THEN_CHECK}|(?<![\\p{L}])(?:\u0623|\u0627)\u062A\u0623\u0643\u062F\\s*(?:\u0645\u0646|\u0639\u0646)\\s*${AVAILABILITY_OBJECT}`,
  "iu"
);
var COMMIT_CHECK_THEN_REPLY_RX = new RegExp(
  `${COMMIT_FUTURE}${CHECK_VERB}${COMMIT_GAP}\\s*\u0648\\s*(?:\u0623|\u0627|\u0647|\u0647\u0646)?${REPLY_VERB}`,
  "iu"
);
var COMMIT_REPLY_RX = new RegExp(
  `${COMMIT_FUTURE}\u062A\u0627\u0628\u0639(?![\\p{L}])|${COMMIT_FUTURE}\u062A\u0627\u0628\u0639\\s*${COMMIT_RECIPIENT}|${COMMIT_FUTURE}${REPLY_VERB}(?:\u0643|\u0643\u064A|\u0643\u0645)(?![\\p{L}])|${COMMIT_FUTURE}${REPLY_VERB}${COMMIT_GAP}\\s*(?:\u0639\u0644\u0649\\s*|\u0644)?${COMMIT_RECIPIENT}`,
  "iu"
);
var EXPLICIT_WAIT_REPLY_RX = /^(?:لحظ[ةه]|لحظات|ثواني|دقيق[ةه])(?:\s+واحد[ةه])?(?:\s+(?:يا\s*فندم|لو\s*سمحت))?$/iu;
var DELIVERY_PROMISE_RX = /(?<![\p{L}])(?<!(?:مش|لن|لم)\s+)(?:و|ف)?ه(?:اتصل|تصل|كلم|تابع|راجع|شوف)[^.!؟?\n]{0,80}(?:المندوب|الدليفري|التوصيل|وصل\s*لفين)/iu;
function isDeliveryFollowUpPromiseV32(text6) {
  return statementClauses(text6).some((clause) => DELIVERY_PROMISE_RX.test(clause));
}
function isDeliveryFollowUpCompletionV32(text6) {
  if (/(?:مش|لم|لسه|لم\s*يتم)\s/.test(text6)) return false;
  return /(?:تم\s*(?:الاستلام|التسليم)|الاوردر\s*وصل|الأوردر\s*وصل|استلمت\s*(?:الطلب|الاوردر|الأوردر))/.test(text6) || /(?:كلمت|اتصلت\s*ب|راجعت\s*مع)\s*(?:المندوب|الدليفري)[^.!؟?\n]{0,80}(?:وصل|فاضل|الطريق|عند)/.test(text6);
}
function classifyStaffCommitmentsV32(text6) {
  const out = [];
  for (const clause of statementClauses(text6)) {
    const delivery = clause.match(DELIVERY_PROMISE_RX);
    if (delivery) out.push({ kind: "delivery_check", matchedText: delivery[0], ruleId: "commitment.delivery_check", confidence: 0.9 });
    const withObject = clause.match(COMMIT_CHECK_WITH_OBJECT_RX);
    const bare = withObject ? null : clause.match(COMMIT_BARE_CHECK_RX);
    if (withObject || bare) {
      out.push({
        kind: "availability_check",
        matchedText: (withObject || bare)[0].trim(),
        ruleId: withObject ? "commitment.check_availability_object" : "commitment.check_bare",
        confidence: withObject ? 0.8 : 0.75
      });
    }
    const checkThenReply = clause.match(COMMIT_CHECK_THEN_REPLY_RX);
    const waitReply = clause.match(EXPLICIT_WAIT_REPLY_RX);
    const reply = checkThenReply ? null : clause.match(COMMIT_REPLY_RX) || waitReply;
    if (checkThenReply || reply) {
      out.push({
        kind: "reply_back",
        matchedText: (checkThenReply || reply)[0].trim(),
        ruleId: checkThenReply ? "commitment.check_then_reply" : waitReply ? "commitment.explicit_wait_reply" : "commitment.reply_back",
        confidence: 0.8
      });
    }
  }
  return out;
}
var ALTERNATIVE_MARKER_RX = /بديل|بدل\s*(?:منه|منها|منهم|ده|دي|ال\S+)|المتاح\s*بدل|(?:فيه|في|عندنا)\s*نفس\s*(?:المادة|التركيب[ةه]?)|نفس\s*المادة\s*الفعال[ةه]|يقوم\s*بنفس|نبدل(?:ه|ها|هم)?\s/i;
var GENERIC_OFFER_RX = /(?:ممكن|ينفع|نقدر)\s*(?:نجيب|أجيب|اجيب|نديلك|أقدم|اقدم|نقدم|أقترح|اقترح|أرشح|ارشح)(?:لك|لحضرتك)?|(?:أرشح|ارشح|أقترح|اقترح)(?:لك|لحضرتك)/i;
var ALTERNATIVE_PHRASE_FILLER_RX = /^(?:(?:ممكن|ينفع|نقدر|نجيب|أجيب|اجيب|هنجيب|هجيب|نديلك|نديك|نقدم|أقدم|اقدم|أرشح|ارشح|نرشح|لحضرتك|ليك|لك|له|لها|منه|منها|هو|هي|وهو|اسمه|اسمها|يا\s*فندم|بـ)(?=\s|$)|[\s:\-،])+/i;
var ACCEPT_OFFER_RX = /(?:تمام|ماشي|اوك|ok|خلاص|ايوه|ايوا|اه|آه)?\s*(?:هاته|هاتها|هاتهم|هاتيه|ابعته|ابعتها|ابعتهم|خليه|خليها|هاخده|هاخدها|موافق)/i;
var CONSIDERING_RX = /هفكر|أفكر|افكر|هشوف\s*و?\s*(?:أرد|ارد|أقولك|اقولك)|هرد\s*عليك|هقولك|هبلغك|هستشير|هسأل\s*(?:الدكتور|دكتور)|بعدين\s*(?:أقولك|اقولك|أرد|ارد)/i;
var PRODUCT_REFERENCE_RX = /(?<![\p{L}\p{N}])(?:ده|دي|دول|منه|منها)(?![\p{L}\p{N}])|واحد\s*من\s*(?:ده|دا)|الاتنين|نفس\s*اللي\s*فات|اللي\s*حضرتك\s*قولت?\s*عليه|البديل\s*ده|(?<![\p{L}\p{N}])التاني(?![\p{L}\p{N}])/iu;
var STAFF_NON_PRODUCT_TEMPLATE_RX = /أهلا\s*وسهلا|نورت(?:نا|ينا)|صيدليات\s*دواء|خدمة\s*التوصيل|على\s*مدار\s*24\s*ساعة|مع\s*حضرتك|تحت\s*أمر\s*حضرتك|تشرفنا\s*بخدمت/i;
function isPlausibleStaffProductOffer(message2) {
  if (message2.role !== "staff" || !message2.isMeaningful) return false;
  const text6 = message2.text.trim();
  if (!text6 || STAFF_NON_PRODUCT_TEMPLATE_RX.test(text6)) return false;
  if (WEAK_IMPLICIT_RX.test(text6) || classifyConfirmationStrength(text6) !== "none") return false;
  return PRICE_RX.test(text6) || /متوفر|موجود|عندنا|بديل|ترشيح|أنسب|افضل|أفضل|سعر|عبوة|علبة|شريط|كبسول|قرص|جل|كريم|شامبو|غسول|سيرم|سيروم|لوشن|spray|cream|gel|shampoo|serum|lotion/i.test(text6) || /[A-Za-z]{3,}/.test(text6);
}
function isPlausibleCustomerProductMention(message2) {
  if (message2.role !== "customer" || !message2.isMeaningful) return false;
  const text6 = message2.text.trim();
  if (!text6) return false;
  if (GREETING_ONLY_RX.test(text6) || THANKS_CLOSING_ONLY_RX.test(text6) || ACCEPTANCE_RX.test(text6) || REJECTION_RX.test(text6)) return false;
  const strippedForwarded = text6.replace(/^\s*\[?forwarded\]?\s*/i, "").trim();
  if (!strippedForwarded) return false;
  const withoutReference = strippedForwarded.replace(PRODUCT_REFERENCE_RX, "").trim();
  if (!withoutReference || /^(?:موجود|متوفر|عندكم|عايز|عاوز|محتاج|ابعت|هات)(?:\s|$)/iu.test(withoutReference)) return false;
  return /[A-Za-z]{3,}/.test(strippedForwarded) || /\b\d+(?:\.\d+)?\s*(?:mg|mcg|gm|g|ml|%)\b/i.test(strippedForwarded) || /جل|كريم|شامبو|غسول|سيرم|سيروم|لوشن|بخاخ|قطره|قطرة|امبول|أمبول|كبسول|قرص|مرهم|spray|cream|gel|shampoo|serum|lotion|drops?|amp(?:oule)?/i.test(strippedForwarded);
}
function isGreetingOnly(text6) {
  const withoutVocative = (text6 || "").trim().replace(
    /\s+(?:(?:يا|يـ?)\s*)?(?:دكتور(?:نا)?|دكتورة|دكتوره|حضرتك|فندم)[.!،\s]*$/iu,
    ""
  ).trim();
  return GREETING_ONLY_RX.test(withoutVocative);
}
function isBareAcknowledgementOnly(text6) {
  return WEAK_IMPLICIT_RX.test((text6 || "").trim());
}
function isSubstantiveConfirmationSignal(signal) {
  return signal.confidence >= 0.5;
}
function isAcceptanceOnly(text6) {
  return ACCEPTANCE_RX.test((text6 || "").trim());
}
var COMMITMENT_ONLY_RX = /^(?:(?:تمام|ماشي|اوك|ok|خلاص|ايوه|ايوا|اه|آه|أه|طيب|حلو|موافق)[،,!.\s]*)*(?:هاته|هاتها|هاتهم|هاتيه|هاتيها|ابعته|ابعتها|ابعتهم|ابعتيه|ابعتيها|خليه|خليها|هاخده|هاخدها|هاخدهم|(?:هات|ابعت|ابعتلي|هاتلي)\s*(?:ده|دي|دا|دول|البديل))(?:[،,!.\s]*(?:لو\s*سمحت|من\s*فضلك|يا\s*(?:دكتور[ةه]?|فندم)|بسرعة|خلاص|تمام))*[!.،,\s]*$/i;
function isCommitmentOnly(text6) {
  return COMMITMENT_ONLY_RX.test((text6 || "").trim());
}
function isRejectionOnly(text6) {
  return REJECTION_RX.test((text6 || "").trim());
}
var OPERATIONAL_SERVICE_REQUEST_RX = /(?:ممكن|لو سمحت|عايز|عاوز|محتاج|ابعت|ابعث|تبعت|تبعث|هات|حد).{0,100}(?:التمريض|مالتمريض|ممرض(?:ة)?)/iu;
var OPERATIONAL_SERVICE_CLOSURE_RX = /(?:الممرض|التمريض|الممرضه|الممرضة)\s*(?:وصل|جه|جت|خلص|ركب|مشي)|(?:وصل|جه)\s*(?:الممرض|التمريض)|خلاص\s*(?:مش\s*)?(?:محتاج|عايز)[^\n]{0,20}(?:الممرض|التمريض)|(?:ألغي|الغي|إلغاء|الغاء)\s*(?:الطلب|الممرض|التمريض)/iu;
var INDEPENDENT_COMMERCIAL_NEED_RX = new RegExp("(?:\u0639\u0644\u0628(?:\u0629|\u0647|\u062A\u064A\u0646|\u0627\u062A)?|\u0634\u0631\u064A\u0637|\u0631\u0648\u0634\u062A[\u0629\u0647]|\u0623\u0642\u0631\u0627\u0635|\u0627\u0642\u0631\u0627\u0635|\u062D\u0628\u0648\u0628|(?<!\\p{L})(?:\u0627\u0644|\u0648|\u0628)?\u062F\u0648\u0627\u0621?(?!\\p{L})|\u0634\u0631\u0627\u0628|\u0643\u0628\u0633\u0648\u0644|\u0627\u0645\u0628\u0648\u0644|\u0623\u0645\u0628\u0648\u0644|\u0641\u064A\u0627\u0644|\u0643\u0631\u064A\u0645|\u0628\u0643\u0627\u0645|\u0633\u0639\u0631|\u0639\u0646\u062F\u0643\u0645|\u0645\u062A\u0648\u0641\u0631|\u0645\u062A\u0627\u062D)", "iu");
var EXPLICIT_PRODUCT_OR_PRICE_RX = new RegExp("(?:\u0639\u0644\u0628(?:\u0629|\u0647|\u062A\u064A\u0646|\u0627\u062A)?|\u0634\u0631\u064A\u0637|\u0631\u0648\u0634\u062A[\u0629\u0647]|\u0623\u0642\u0631\u0627\u0635|\u0627\u0642\u0631\u0627\u0635|\u062D\u0628\u0648\u0628|(?<!\\p{L})(?:\u0627\u0644|\u0648|\u0628)?\u062F\u0648\u0627\u0621?(?!\\p{L})|\u0634\u0631\u0627\u0628|\u0643\u0628\u0633\u0648\u0644|\u0627\u0645\u0628\u0648\u0644|\u0623\u0645\u0628\u0648\u0644|\u0641\u064A\u0627\u0644|\u0643\u0631\u064A\u0645|\u0628\u0643\u0627\u0645|\u0633\u0639\u0631)", "iu");
var SERVICE_NEED_REFERENCE_RX = /(?:ممرض|تمريض|كانيولا|بيسرب|تسريب|ييجي|يجي|هيجي|جاي|يوصل|اتأخر|شوفه\s+تاني)/iu;
function isOperationalServiceRequest(message2) {
  return message2.role === "customer" && message2.isMeaningful && OPERATIONAL_SERVICE_REQUEST_RX.test(message2.text || "");
}
function isOperationalServiceClosure(message2) {
  return message2.isMeaningful && OPERATIONAL_SERVICE_CLOSURE_RX.test(message2.text || "");
}
function startsIndependentCommercialNeed(message2) {
  return message2.role === "customer" && message2.isMeaningful && (REQUEST_VERB_RX.test(message2.text || "") && !OPERATIONAL_SERVICE_REQUEST_RX.test(message2.text || "") || INDEPENDENT_COMMERCIAL_NEED_RX.test(message2.text || ""));
}
function startsIndependentCommercialNeedDuringOpenService(message2) {
  if (!startsIndependentCommercialNeed(message2)) return false;
  const text6 = message2.text || "";
  return !SERVICE_NEED_REFERENCE_RX.test(text6) || EXPLICIT_PRODUCT_OR_PRICE_RX.test(text6);
}
function isThanksOrClosingOnly(text6) {
  const value = (text6 || "").trim();
  return THANKS_CLOSING_ONLY_RX.test(value) || COURTESY_ONLY_TOKENS_RX.test(value) && THANKS_WORD_RX.test(value);
}
function isRequestCandidate(message2) {
  if (message2.role !== "customer" || !message2.isMeaningful) return false;
  const text6 = message2.text;
  if (isGreetingOnly(text6)) return false;
  if (/^(?:لو\s*سمحت(?:ي)?|من\s*فضلك|بعد\s*[إا]ذنك)(?:\s*بس)?[\s؟?!.،]*$/u.test(text6.trim())) return false;
  if (isBareAcknowledgementOnly(text6)) return false;
  if (isAcceptanceOnly(text6)) return false;
  if (isCommitmentOnly(text6)) return false;
  if (isRejectionOnly(text6)) return false;
  if (!REQUEST_VERB_RX.test(text6) && (isNonRequestIntentStatement(text6) || classifyCustomerTimingRequestV32(text6))) {
    return false;
  }
  if (isThanksOrClosingOnly(text6)) return false;
  if (SATISFACTION_FEEDBACK_RX.test(text6) && !FEEDBACK_DISQUALIFIER_RX.test(text6)) return false;
  return true;
}
function contextWindowV32(messages, index, before = 3, after = 1) {
  const meaningfulIndices = [];
  messages.forEach((m, i) => {
    if (m.isMeaningful) meaningfulIndices.push(i);
  });
  const pos = meaningfulIndices.indexOf(index);
  if (pos === -1) return { before: [], after: [] };
  return {
    before: meaningfulIndices.slice(Math.max(0, pos - before), pos).map((i) => messages[i]),
    after: meaningfulIndices.slice(pos + 1, pos + 1 + after).map((i) => messages[i])
  };
}
function classifyConfirmationStrength(text6) {
  if (EXPLICIT_CONFIRMATION_RX.test(text6)) return "explicit";
  if (STRONG_IMPLICIT_CONFIRMATION_RX.test(text6)) return "strong_implicit";
  if (WEAK_IMPLICIT_RX.test(text6.trim())) return "weak_implicit";
  return "none";
}
function isConfirmationContextuallyLinked(messages, index) {
  const { before } = contextWindowV32(messages, index, 3, 0);
  const requestOrQuantity = before.filter((m) => m.role === "customer").reverse().find(
    (m) => REQUEST_VERB_RX.test(m.text) || QUANTITY_RX.test(m.text) || REFERENCE_QUANTITY_RX.test(m.text) || PRODUCT_REFERENCE_RX.test(m.text) || ACCEPTANCE_RX.test(m.text)
  );
  if (!requestOrQuantity) return { linked: false, relatedMessageIds: [] };
  return { linked: true, relatedMessageIds: [requestOrQuantity.id] };
}
function extractGreetingSignals(messages) {
  return messages.filter((m) => m.isMeaningful && isGreetingOnly(m.text)).map((m) => ({ type: "greeting", messageId: m.id, confidence: 0.95, ruleId: "greeting.detected" }));
}
function extractRequestSignals(messages) {
  return messages.filter((m) => isRequestCandidate(m)).map((m) => ({
    type: "request",
    messageId: m.id,
    confidence: REQUEST_VERB_RX.test(m.text) ? 0.85 : 0.6,
    ruleId: REQUEST_VERB_RX.test(m.text) ? "request.explicit_verb" : "request.implicit_meaningful_message"
  }));
}
function extractClarificationQuestionSignals(messages) {
  return messages.filter((m) => m.role === "staff" && m.isMeaningful && CLARIFICATION_MARK_RX.test(m.text)).map((m) => ({
    type: "clarification_question",
    messageId: m.id,
    confidence: 0.8,
    ruleId: "clarification_question.question_mark"
  }));
}
function extractConfirmationSignals(messages) {
  const signals = [];
  messages.forEach((m, index) => {
    if (m.role !== "staff" || !m.isMeaningful) return;
    const strength = classifyConfirmationStrength(m.text);
    if (strength === "none") return;
    if (strength === "explicit") {
      signals.push({
        type: "confirmation",
        messageId: m.id,
        confidence: 0.95,
        extractedValue: "explicit",
        ruleId: "confirmation.explicit"
      });
      return;
    }
    if (strength === "strong_implicit") {
      const { linked: linked2, relatedMessageIds: relatedMessageIds2 } = isConfirmationContextuallyLinked(messages, index);
      signals.push({
        type: "confirmation",
        messageId: m.id,
        confidence: linked2 ? 0.75 : 0.3,
        extractedValue: linked2 ? "strong_implicit" : "weak_implicit",
        relatedMessageIds: linked2 ? relatedMessageIds2 : [],
        ruleId: linked2 ? "confirmation.strong_implicit.after_request_context" : "confirmation.weak_implicit.no_context"
      });
      return;
    }
    const { linked, relatedMessageIds } = isConfirmationContextuallyLinked(messages, index);
    if (linked) {
      signals.push({
        type: "confirmation",
        messageId: m.id,
        confidence: 0.4,
        extractedValue: "weak_implicit",
        relatedMessageIds,
        ruleId: "confirmation.weak_implicit.after_request_context"
      });
    }
  });
  return signals;
}
function extractAcceptanceSignals(messages) {
  const signals = [];
  messages.forEach((m, index) => {
    if (m.role !== "customer" || !m.isMeaningful) return;
    if (!ACCEPTANCE_RX.test(m.text) && !isCommitmentOnly(m.text)) return;
    const { before } = contextWindowV32(messages, index, 2, 0);
    const offer = before.filter((prev) => prev.role === "staff").pop();
    signals.push({
      type: "acceptance",
      messageId: m.id,
      confidence: offer ? 0.85 : 0.5,
      relatedMessageIds: offer ? [offer.id] : [],
      ruleId: offer ? "acceptance.after_staff_offer" : "acceptance.no_prior_offer"
    });
  });
  return signals;
}
function extractRejectionSignals(messages) {
  return messages.filter((m) => m.role === "customer" && m.isMeaningful && REJECTION_RX.test(m.text)).map((m) => ({ type: "rejection", messageId: m.id, confidence: 0.8, ruleId: "rejection.explicit" }));
}
function extractCorrectionSignals(messages) {
  const signals = [];
  messages.forEach((m, index) => {
    if (m.role !== "customer" || !m.isMeaningful) return;
    if (!CORRECTION_RX.test(m.text)) return;
    const { before } = contextWindowV32(messages, index, 3, 0);
    const correctedMessage = before.filter((prev) => prev.role === "staff").pop();
    signals.push({
      type: "correction",
      messageId: m.id,
      confidence: correctedMessage ? 0.9 : 0.6,
      relatedMessageIds: correctedMessage ? [correctedMessage.id] : [],
      ruleId: correctedMessage ? "correction.explicit.linked_to_prior_staff_message" : "correction.explicit.no_prior_staff_message"
    });
  });
  return signals;
}
function extractQuantitySignals(messages) {
  const signals = [];
  messages.forEach((m) => {
    if (!m.isMeaningful) return;
    const directMatch = m.text.match(QUANTITY_RX);
    if (directMatch && directMatch[2]) {
      signals.push({
        type: "quantity",
        messageId: m.id,
        confidence: 0.85,
        extractedValue: directMatch[0].trim(),
        ruleId: "quantity.digit_or_word_plus_unit"
      });
      return;
    }
    const referenceMatch = m.text.match(REFERENCE_QUANTITY_RX);
    if (referenceMatch) {
      signals.push({
        type: "quantity",
        messageId: m.id,
        confidence: 0.65,
        extractedValue: referenceMatch[0].trim(),
        ruleId: "quantity.reference_attached_no_unit"
      });
    }
  });
  return signals;
}
function extractProductReferenceSignals(messages) {
  const signals = [];
  messages.forEach((m, index) => {
    if (!m.isMeaningful || !PRODUCT_REFERENCE_RX.test(m.text)) return;
    const resolved = resolveReference(messages, index);
    signals.push({
      type: "product_reference",
      messageId: m.id,
      confidence: resolved ? 0.7 : 0.3,
      extractedValue: resolved ? resolved.id : "unknown",
      relatedMessageIds: resolved ? [resolved.id] : [],
      ruleId: resolved ? "reference.resolved_to_prior_offer" : "reference.unknown"
    });
  });
  return signals;
}
function resolveReference(messages, index) {
  const { before } = contextWindowV32(messages, index, 4, 0);
  const candidates = before.filter(
    (message2) => isPlausibleStaffProductOffer(message2) || isPlausibleCustomerProductMention(message2)
  );
  if (candidates.length === 0) return null;
  if (candidates.length >= 2) {
    const last = candidates[candidates.length - 1];
    const secondLast = candidates[candidates.length - 2];
    const gapMs = last.timestamp.getTime() - secondLast.timestamp.getTime();
    const normalizedLast = last.text.trim().toLowerCase();
    const normalizedSecond = secondLast.text.trim().toLowerCase();
    if (gapMs < 2 * 60 * 1e3 && normalizedLast !== normalizedSecond) return null;
  }
  return candidates[candidates.length - 1];
}
function extractPhoneSignals(messages) {
  return messages.filter((m) => m.isMeaningful && PHONE_RX.test(m.text)).map((m) => ({
    type: "phone",
    messageId: m.id,
    confidence: 0.95,
    extractedValue: m.text.match(PHONE_RX)?.[0] || null,
    ruleId: "phone.egyptian_mobile_pattern"
  }));
}
function extractAddressSignals(messages) {
  return messages.filter((m) => m.isMeaningful && ADDRESS_RX.test(m.text)).map((m) => ({ type: "address", messageId: m.id, confidence: 0.7, ruleId: "address.marker_phrase" }));
}
function extractPriceSignals(messages) {
  return messages.filter((m) => m.isMeaningful && PRICE_RX.test(m.text)).map((m) => ({
    type: "price",
    messageId: m.id,
    confidence: 0.8,
    extractedValue: m.text.match(PRICE_RX)?.[1] || null,
    ruleId: "price.currency_pattern"
  }));
}
function extractDeliverySignals(messages) {
  return messages.filter((m) => m.isMeaningful && DELIVERY_RX.test(m.text)).map((m) => ({ type: "delivery", messageId: m.id, confidence: 0.8, ruleId: "delivery.keyword" }));
}
function extractPromiseSignals(messages) {
  return messages.filter((m) => m.role === "staff" && m.isMeaningful && PROMISE_RX.test(m.text)).map((m) => ({ type: "promise", messageId: m.id, confidence: 0.6, ruleId: "promise.future_fulfillment_phrase" }));
}
function statementClauses(text6) {
  return (text6.match(/[^؟?.!\n،,]+[؟?]?/g) || []).map((clause) => clause.trim()).filter((clause) => clause.length > 0 && !/[؟?]$/.test(clause));
}
function clauseAvailabilityState(clause) {
  if (NON_STOCK_AVAILABILITY_CONTEXT_RX.test(clause)) return null;
  if (NON_STOCK_FORM_NONEXISTENCE_RX.test(clause) && !EXPLICIT_STOCK_SCOPE_RX.test(clause)) return null;
  if (UNAVAILABLE_RX.test(clause)) return "unavailable";
  const check = classifyStaffCommitmentsV32(clause).find((row) => row.kind === "availability_check");
  const outsideCommitment = check ? clause.replace(check.matchedText, " ") : clause;
  if (AVAILABLE_RX.test(outsideCommitment)) return "available";
  if (check) return "check_pending";
  return null;
}
function availabilityStatementClausesV32(text6) {
  return statementClauses(text6).map((clause) => ({ clause, state: clauseAvailabilityState(clause) })).filter((row) => row.state !== null);
}
function classifyAvailabilityStatementV32(text6) {
  const states = statementClauses(text6).map((clause) => clauseAvailabilityState(clause)).filter((state) => state !== null);
  if (states.includes("unavailable")) return "unavailable";
  if (states.includes("available")) return "available";
  if (states.includes("check_pending")) return "check_pending";
  return null;
}
function extractAvailabilitySignals(messages) {
  const signals = [];
  for (const m of messages) {
    if (m.role !== "staff" || !m.isMeaningful) continue;
    const state = classifyAvailabilityStatementV32(m.text);
    if (!state) continue;
    signals.push({
      type: "availability",
      messageId: m.id,
      confidence: state === "unavailable" ? 0.85 : state === "available" ? 0.8 : 0.75,
      extractedValue: state,
      ruleId: `availability.staff_statement.${state}`
    });
  }
  return signals;
}
var ALTERNATIVE_LEAD_FILLER_RX = /^(?:(?:فيه|في|عندنا|ممكن|ينفع|نقدر|نجيب|أجيب|اجيب|نديلك|أقدم|اقدم|نقدم|أرشح|ارشح|لحضرتك|و)(?=\s|$)|[\s:\-،])+/i;
function alternativePhraseAfter(text6, marker) {
  const match = text6.match(marker);
  if (!match || match.index == null) return null;
  const tail = text6.slice(match.index + match[0].length).split(/[؟?\n.!،,]/)[0].replace(ALTERNATIVE_PHRASE_FILLER_RX, "").trim();
  if (tail.length >= 2) return tail.slice(0, 80);
  const clauseStart = Math.max(...["\u060C", ",", ".", "\n", "\u061F", "?"].map((sep) => text6.lastIndexOf(sep, match.index - 1)));
  const head = text6.slice(clauseStart + 1, match.index).replace(ALTERNATIVE_LEAD_FILLER_RX, "").trim();
  return head.length >= 2 && head.split(/\s+/).length <= 4 ? head.slice(0, 80) : null;
}
function extractAlternativeOfferSignals(messages) {
  const signals = [];
  messages.forEach((m, index) => {
    if (m.role !== "staff" || !m.isMeaningful) return;
    const explicit = ALTERNATIVE_MARKER_RX.test(m.text);
    const generic = !explicit && GENERIC_OFFER_RX.test(m.text);
    if (!explicit && !generic) return;
    const { before } = contextWindowV32(messages, index, 4, 0);
    const trigger = before.filter(
      (prev) => prev.role === "staff" && classifyAvailabilityStatementV32(prev.text) === "unavailable" || prev.role === "customer" && REJECTION_RX.test(prev.text)
    ).pop();
    const selfUnavailable = classifyAvailabilityStatementV32(m.text) === "unavailable";
    if (generic && !trigger && !selfUnavailable) return;
    signals.push({
      type: "alternative_offer",
      messageId: m.id,
      confidence: explicit ? trigger || selfUnavailable ? 0.85 : 0.7 : 0.6,
      extractedValue: alternativePhraseAfter(m.text, explicit ? ALTERNATIVE_MARKER_RX : GENERIC_OFFER_RX),
      relatedMessageIds: trigger ? [trigger.id] : [],
      ruleId: explicit ? "alternative_offer.explicit_marker" : "alternative_offer.generic_offer_after_unavailable_or_rejection"
    });
  });
  return signals;
}
var BOUGHT_ELSEWHERE_RX = /(?:جبت|اشتريت|خدت|لقيت|هجيب|هشتري|هاخد)(?:ه|ها|هم)?\s*(?:من\s*)?(?:مكان\s*تاني|صيدلي[ةه]\s*تاني[ةه]|برا|بره)|من\s*(?:صيدلي[ةه]\s*تاني[ةه]|مكان\s*تاني)/i;
var FINAL_DECLINE_RX = /مش\s*(?:عايز|عاوز|محتاج)[ةه]?\s*خلاص|خلاص\s*مش\s*(?:عايز|عاوز|محتاج)|^لا\s*خلاص|لا\s*خلاص\s*مش|خلاص\s*(?:بلاش|مش\s*لازم)|(?:ا|أ|إ)لغي\s*الطلب|كنسل\s*الطلب|مبقتش\s*(?:محتاج|عايز|عاوز)/i;
var DELAY_COMPLAINT_RX = /اتأخرت(?:وا)?|متأخرين|محدش\s*(?:رد|بيرد)|ليه\s*محدش|بقالي\s*(?:ساع[ةه]|كتير|فتر[ةه])|مستني\s*من\s*بدري/i;
var WILL_WAIT_RX = /هستنا(?:ه|ها)?|هستنى|(?:ابقى|ابقي)\s*(?:بلغني|كلمني|قولي|عرفني)|لما\s*(?:\S+\s+){0,3}?(?:يوصل|يتوفر|ييجي|ينزل)|بلغني\s*لما|عرفني\s*لما/i;
function isNonRequestIntentStatement(text6) {
  const intent = classifyCustomerIntentStatementV32(text6);
  return intent === "considering" || intent === "will_wait" || intent === "final_decline" || intent === "bought_elsewhere";
}
function classifyCustomerIntentStatementV32(text6) {
  if (BOUGHT_ELSEWHERE_RX.test(text6)) return "bought_elsewhere";
  if (FINAL_DECLINE_RX.test(text6)) return "final_decline";
  if (DELAY_COMPLAINT_RX.test(text6)) return "delay_complaint";
  if (WILL_WAIT_RX.test(text6)) return "will_wait";
  if (CONSIDERING_RX.test(text6)) return "considering";
  return null;
}
var CUSTOMER_CALLBACK_RX = /(?<![\p{L}])(?:و?(?:كلمني|كلميني|كلمنى|اتصل(?:\s*(?:بي|بيا|عليا))?|رن\s*عليا|تابع\s*معايا|ابقى\s*(?:كلمني|تابع|بلغني|عرفني)|بلغني|عرفني|ابعتلي\s*لما))(?![\p{L}])/iu;
var WHEN_IN_STOCK_RX = /(?:لما|[أا]ول\s*ما)\s*(?:\S+\s+){0,3}?(?:يوصل|يتوفر|ييجي|ينزل|تجيبه|تجيبوه|يبقى\s*موجود)/i;
var TOMORROW_RX = /بكر[ةه]|بكرا/i;
var AFTER_DAYS_RX = /بعد\s*(?:(يومين)|(\d+)\s*(?:يوم|أيام|ايام)|(اسبوع|أسبوع))/i;
var SAME_DAY_RX = /النهارد[ةه]|بالليل|كمان\s*ساع[ةه]|بعد\s*ساع[ةه]|آخر\s*النهار|اخر\s*النهار/i;
var PRESCRIPTION_REQUEST_RX = /(?:ابعت|ابعتي|ابعتلنا|محتاج(?:ين)?|لازم|ممكن)\s*(?:\S+\s*){0,2}(?:صور[ةه]\s*)?(?:ال)?(?:روشت[ةه]|وصف[ةه]\s*طبي[ةه])/i;
function isStaffFollowUpPromiseV32(text6) {
  return classifyStaffCommitmentsV32(text6).length > 0;
}
function mentionsPrescriptionV32(text6) {
  return /روشت[ةه]|وصف[ةه]\s*طبي[ةه]/i.test(text6);
}
function isPrescriptionRequestV32(text6) {
  return PRESCRIPTION_REQUEST_RX.test(text6);
}
function classifyCustomerTimingRequestV32(text6) {
  const requestedContact = /(?:ممكن|خلي|عايز[هة]?|عاوز[هة]?|محتاج[هة]?)\s*(?:(?:المندوب|الدليفري|حضرتك|حد)\s*)?(?:[يت]كلم(?:ي)?ني|[يت]تصل\s*(?:بي|بيا))(?![\p{L}])/giu;
  const requested = [...text6.matchAll(requestedContact)].some((match) => !/(?:مش|لا)\s*$/u.test(text6.slice(0, match.index)));
  const callback = requested || [...text6.matchAll(new RegExp(CUSTOMER_CALLBACK_RX.source, "giu"))].some((match) => {
    const before = text6.slice(0, match.index);
    if (/(?:المندوب|الدليفري|هو|هي)\s+(?:كان\s*)?$/u.test(before)) return false;
    return !/^و?اتصل\s*(?:بي|بيا|عليا)\s*تان[يى]\s*الساع[ةه]/u.test(text6.slice(match.index));
  });
  const waitForStock = WHEN_IN_STOCK_RX.test(text6);
  if (!callback && !waitForStock) return null;
  if (waitForStock) return { when: "when_in_stock", days: null };
  const days = text6.match(AFTER_DAYS_RX);
  if (days) return { when: "days", days: days[1] ? 2 : days[2] ? Number(days[2]) : 7 };
  if (TOMORROW_RX.test(text6)) return { when: "days", days: 1 };
  if (SAME_DAY_RX.test(text6)) return { when: "same_day", days: 0 };
  return { when: "unspecified", days: null };
}
function extractCustomerTimingRequestsV32(messages) {
  const rows = messages.filter((m) => m.isMeaningful && (m.role === "customer" || m.role === "staff"));
  const results = [];
  for (let index = 0; index < rows.length; index++) {
    const message2 = rows[index];
    if (message2.role !== "customer") continue;
    const direct = classifyCustomerTimingRequestV32(message2.text);
    if (direct) {
      results.push({ message: message2, timing: direct, evidenceMessageIds: [message2.id] });
      continue;
    }
    if (!/(?:بس|لما|بعد\s*ما)\s*(?:[تاأن]خلص|[اأ]نتهي|ينتهي)(?![\p{L}])/u.test(message2.text)) continue;
    let offerIndex = index - 1;
    while (offerIndex >= 0 && rows[offerIndex].role === "customer" && index - offerIndex <= 5) offerIndex--;
    const offer = rows[offerIndex];
    if (!offer || offer.role !== "staff" || message2.timestamp.getTime() - offer.timestamp.getTime() > 5 * 6e4) continue;
    if (!/(?:تسمح|ممكن|ينفع|[اأ]ذن|فرص[ةه]|وقت).{0,60}(?:[اأ]تصل|[اأ]كلم|نتواصل)/u.test(offer.text)) continue;
    const burst = [];
    for (let next = offerIndex + 1; next < rows.length && next <= offerIndex + 5; next++) {
      const part = rows[next];
      if (part.role !== "customer" || part.sender !== message2.sender || part.timestamp.getTime() - offer.timestamp.getTime() > 5 * 6e4) break;
      burst.push(part);
    }
    if (!burst.some((part) => part.id === message2.id) || burst.some((part) => WHEN_IN_STOCK_RX.test(part.text))) continue;
    results.push({ message: message2, timing: { when: "unspecified", days: null }, evidenceMessageIds: [offer.id, ...burst.map((part) => part.id)] });
  }
  return results;
}
var LEADING_NO_RX = /^(?:لا|لأ)(?:\s*[،,.!]|\s+(?=\S))/;
function classifyCustomerOfferResponseV32(text6) {
  if (REJECTION_RX.test(text6) || LEADING_NO_RX.test(text6.trim()) && !THANKS_CLOSING_ONLY_RX.test(text6.trim())) return "rejected";
  if (CONSIDERING_RX.test(text6)) return "considering";
  if (ACCEPTANCE_RX.test(text6) || ACCEPT_OFFER_RX.test(text6)) return "accepted";
  return null;
}
function buildSemanticSignalsV32(messages) {
  return [
    ...extractGreetingSignals(messages),
    ...extractRequestSignals(messages),
    ...extractClarificationQuestionSignals(messages),
    ...extractConfirmationSignals(messages),
    ...extractAcceptanceSignals(messages),
    ...extractRejectionSignals(messages),
    ...extractCorrectionSignals(messages),
    ...extractQuantitySignals(messages),
    ...extractProductReferenceSignals(messages),
    ...extractPhoneSignals(messages),
    ...extractAddressSignals(messages),
    ...extractPriceSignals(messages),
    ...extractDeliverySignals(messages),
    ...extractPromiseSignals(messages),
    ...extractAvailabilitySignals(messages),
    ...extractAlternativeOfferSignals(messages)
  ];
}
function computeRequestBurstIds(messages, gapMs = 3 * 60 * 1e3) {
  const burstIdByMessageId = /* @__PURE__ */ new Map();
  let burstIndex = 0;
  let currentBurst = [];
  const flush = () => {
    if (currentBurst.length >= 2) {
      const id = `burst:${burstIndex}`;
      currentBurst.forEach((m) => burstIdByMessageId.set(m.id, id));
      burstIndex += 1;
    }
    currentBurst = [];
  };
  messages.forEach((m) => {
    if (m.role !== "customer" || !m.isMeaningful) {
      if (m.role === "staff" && m.isMeaningful) flush();
      return;
    }
    const last = currentBurst[currentBurst.length - 1];
    if (last && m.timestamp.getTime() - last.timestamp.getTime() > gapMs) flush();
    currentBurst.push(m);
  });
  flush();
  return burstIdByMessageId;
}

// src/lib/whatsappConversationUnderstandingV32.ts
var EMOJI_RX = new RegExp("\\p{Extended_Pictographic}", "u");
var NON_EMOJI_MEANINGFUL_RX = /[\p{L}\p{N}]/u;
function isEmojiOnlyText(text6) {
  const trimmed = (text6 || "").trim();
  if (!trimmed) return false;
  if (!EMOJI_RX.test(trimmed)) return false;
  return !NON_EMOJI_MEANINGFUL_RX.test(trimmed);
}
var MEDIA_PLACEHOLDER_ONLY_RX = /^<[^<>]*\bomitted>$|^\[(?:voice message|image|video|document|file|sticker)\]$/i;
var DELETED_MESSAGE_ONLY_RX = /^(?:this message was deleted|you deleted this message)$/i;
var FORWARDED_PREFIX_RX = /^\[Forwarded\]\s*/i;
function isUnavailableMediaPlaceholderText(text6) {
  return MEDIA_PLACEHOLDER_ONLY_RX.test((text6 || "").trim().replace(FORWARDED_PREFIX_RX, "").trim());
}
function isPlaceholderOnlyText(text6) {
  const stripped = (text6 || "").trim().replace(FORWARDED_PREFIX_RX, "").trim();
  return MEDIA_PLACEHOLDER_ONLY_RX.test(stripped) || DELETED_MESSAGE_ONLY_RX.test(stripped);
}
var INTERACTION_GAP_MS = 30 * 60 * 1e3;
var SEMANTIC_CONTINUATION_MAX_GAP_MS = 6 * 60 * 60 * 1e3;
var PRIOR_ORDER_REFERENCE_MAX_GAP_MS = 24 * 60 * 60 * 1e3;
var PRIOR_ORDER_COMMITMENT_RX = /(?:اه|ايوه|تمام)?\s*(?:ابعته|ابعت(?:ه|وه|لي)?|هات(?:ه|ها)?)|من\s*عنيا.*(?:الطريق|عند\s*حضرتك)|جاري\s*(?:الارسال|الإرسال|التجهيز)|تم\s*(?:تأكيد|تاكيد).*الطلب|الطلب\s*اتأكد/i;
var FULFILLMENT_FOLLOWUP_RX = /(?:بعت|بعتوا|اتبعت|اتبعث).*?(?:الاوردر|الأوردر|الطلب)|(?:الاوردر|الأوردر|الطلب).*?(?:فين|وصل|اتبعت|اتبعث)|المندوب.*?(?:فين|وصل|الطريق)|(?:وصل|استلمت|استلمه).*?(?:الاوردر|الأوردر|الطلب)/i;
var PRIOR_ORDER_REFERENCE_RX = /(?:بخصوص|بالنسبة\s*ل).*?(?:الاوردر|الأوردر|الطلب)|(?:الاوردر|الأوردر|الطلب).*?(?:اللي\s*فات|السابق|بتاعي|بتاعتي|القديم)|المندوب.*?(?:فين|وصل|الطريق)/i;
var ORDER_DETAIL_CONTINUATION_RX = /العنوان|عنواني|اللوكيشن|الموقع|رقمي|رقم\s*(?:الموبايل|التليفون)|الموبايل|التليفون|الدور|الشقه|الشقة|العماره|العمارة/i;
var PAYMENT_SETTLEMENT_CONTINUATION_RX = /رقم\s*التحويل|(?:صوره|صورة)\s*التحويل|استاذن[^\n]{0,80}(?:صوره|صورة)[^\n]{0,40}التحويل|رابط\s*الدفع|لينك\s*الدفع/i;
function hasPaymentSettlementHandoffText(text6) {
  return PAYMENT_SETTLEMENT_CONTINUATION_RX.test(text6 || "");
}
var OPEN_SERVICE_NEED_MAX_GAP_MS = 12 * 60 * 60 * 1e3;
function openServiceNeed(current) {
  let open = null;
  for (const message2 of current) {
    if (isOperationalServiceRequest(message2)) open = message2;
    else if (open && isOperationalServiceClosure(message2)) open = null;
  }
  return open;
}
function continuesOpenServiceNeed(current, next, gapMs) {
  if (next.role !== "customer" || !next.isMeaningful || gapMs > OPEN_SERVICE_NEED_MAX_GAP_MS) return false;
  return Boolean(openServiceNeed(current)) && !startsIndependentCommercialNeedDuringOpenService(next);
}
var ADDITIVE_REQUEST_RX = /(?:^|\s)(?:وكمان|كمان|وزود|زود|ضيف|معاهم|معاه|مع\s*الطلب|وعايز[هة]?|وعاوز[هة]?|ومحتاج[هة]?)(?:\s|$)/i;
var STAFF_PENDING_REPLY_RX = /لحظات|ثواني|دقيق[ةه]|اشوف|أشوف|هشوف|هراجع|هتأكد|هاتأكد|جاري\s*(?:المراجعه|المراجعة|البحث)/i;
var CLOSING_RX = /شكر(?:ا|ًا)?\s*لتواصلك|تحت\s*أمرك\s*دائم(?:ا|ًا)?|يومك\s*سعيد|في\s*خدمتك\s*دائم(?:ا|ًا)?/i;
var BRANDED_COURTESY_SIGNATURE_RX = /صيدليات\s*دواء\s*تتشرف\s*بخدم[ةه]\s*حضرتك|الأقرب\s*إليك[^\n]*نهتم\s*بصحتك/u;
var CUSTOMER_FULFILMENT_CONFIRMATION_RX = /(?:^|\s)(?:وصل(?:ت|ني)?|اتسلم(?:ت)?|استلمت(?:ه|ها)?|(?:المشكل[ةه]|الموضوع)\s*اتحل(?:ت)?)(?:\s|$|[!.،])/u;
var NEW_PROBLEM_OR_REQUEST_RX = /ناقص|غلط|مكسور|مفتوح|بايظ|متأخر|متاخر|اتأخر|اتاخر|مجاش|ماجاش|موصلش|ماوصلش|مش\s*(?:هو|ده|دي|كامل)|بس\s|لكن|عايز|عايزه|محتاج|ممكن|\?|؟/u;
function isCustomerFulfilmentConfirmationOnly(text6) {
  const value = (text6 || "").trim();
  return CUSTOMER_FULFILMENT_CONFIRMATION_RX.test(value) && !NEW_PROBLEM_OR_REQUEST_RX.test(value);
}
var TOPIC_SHIFT_MARKER_RX = /بالمناسبة|كمان\s*حاجة|سؤال\s*تاني|بس\s*كمان\s*عايز|في\s*مشكلة\s*تاني[ةه]|حاجة\s*تانية\s*خالص/i;
var CUSTOMER_COURTESY_RESPONSE_RX = /^(?:ولا\s*يهمك(?:\s+يا\s+(?:حبيبتي|حبيبي|فندم))?|العفو(?:\s+يا\s+فندم)?|شك(?:را|رًا)(?:\s+على\s+ذوق\s+حضرتك)?|ربنا\s+(?:يكرمك|يخليك)|تسلم(?:ي)?)[!.، ]*$/iu;
function lastMeaningfulOfRole(current, role) {
  for (let i = current.length - 1; i >= 0; i -= 1) {
    const message2 = current[i];
    if (message2.isMeaningful && message2.role === role) return message2;
  }
  return null;
}
function currentHasOrderCommitment(current) {
  return current.some(
    (message2) => message2.role === "staff" && message2.isMeaningful && PRIOR_ORDER_COMMITMENT_RX.test(message2.text)
  );
}
function currentHasMeaningfulStaff(current) {
  return current.some((message2) => message2.role === "staff" && message2.isMeaningful);
}
function hasPendingCustomerNeed(current) {
  const customer = lastMeaningfulOfRole(current, "customer");
  if (!customer || !isRequestCandidate(customer)) return false;
  const staff = lastMeaningfulOfRole(current, "staff");
  if (!staff || customer.timestamp.getTime() > staff.timestamp.getTime()) return true;
  return STAFF_PENDING_REPLY_RX.test(staff.text);
}
function hasResolvedProductReferenceContinuation(current, next) {
  if (next.role !== "customer" || !next.isMeaningful) return false;
  const context = [...current.filter((m) => m.isMeaningful).slice(-5), next];
  return extractProductReferenceSignals(context).some(
    (signal) => signal.messageId === next.id && signal.extractedValue !== "unknown"
  );
}
function hasLinkedCorrectionContinuation(current, next) {
  if (next.role !== "customer" || !next.isMeaningful) return false;
  const context = [...current.filter((m) => m.isMeaningful).slice(-5), next];
  return extractCorrectionSignals(context).some(
    (signal) => signal.messageId === next.id && (signal.relatedMessageIds?.length ?? 0) > 0
  );
}
function isCustomerCourtesyOrResponseOnly(text6) {
  const value = (text6 || "").trim();
  return isAcceptanceOnly(value) || isRejectionOnly(value) || isBareAcknowledgementOnly(value) || isThanksOrClosingOnly(value) || CUSTOMER_COURTESY_RESPONSE_RX.test(value);
}
function isCustomerResponseContinuation(current, next) {
  if (next.role !== "customer" || !next.isMeaningful || !currentHasMeaningfulStaff(current)) return false;
  return isCustomerCourtesyOrResponseOnly(next.text);
}
function isPricedOfferQuantityContinuation(current, next, gapMs) {
  if (next.role !== "customer" || !next.isMeaningful || gapMs < 0 || gapMs > 5 * 6e4) return false;
  if (!/^(?:عايز[هة]?|عاوز[هة]?|محتاج[هة]?)\s+(?:واحد[ةه]?|واخ|1|١|ده|دي|دا)(?:\s+بس\s+ياريت\s+يكون\s+(?:مظبوط|كويس))?[.!،\s]*$/u.test(next.text.trim())) return false;
  const customer = lastMeaningfulOfRole(current, "customer");
  const staff = lastMeaningfulOfRole(current, "staff");
  return Boolean(customer && staff && customer.timestamp <= staff.timestamp && /بكام|سعر(?:ه|ها)?|عامل\s*كام/u.test(customer.text) && extractPriceSignals([staff]).length);
}
function isSameOrderContinuation(current, next, gapMs) {
  if (gapMs > PRIOR_ORDER_REFERENCE_MAX_GAP_MS || next.role !== "customer" || !next.isMeaningful) return false;
  if (!currentHasOrderCommitment(current)) return false;
  return FULFILLMENT_FOLLOWUP_RX.test(next.text) || PRIOR_ORDER_REFERENCE_RX.test(next.text) || ORDER_DETAIL_CONTINUATION_RX.test(next.text);
}
function isPaymentSettlementContinuation(current, next, gapMs) {
  if (gapMs > PRIOR_ORDER_REFERENCE_MAX_GAP_MS || next.role !== "staff" || !next.isMeaningful) return false;
  return currentHasOrderCommitment(current) && hasPaymentSettlementHandoffText(next.text);
}
function hasStrongSemanticContinuation(current, next, gapMs) {
  if (!current.length || gapMs < 0) return false;
  if (isPaymentSettlementContinuation(current, next, gapMs)) return true;
  if (next.role === "staff" && next.isMeaningful && gapMs <= SEMANTIC_CONTINUATION_MAX_GAP_MS && hasPendingCustomerNeed(current)) {
    return true;
  }
  if (next.role !== "customer" || !next.isMeaningful) return false;
  if (isPricedOfferQuantityContinuation(current, next, gapMs)) return true;
  if (continuesOpenServiceNeed(current, next, gapMs)) return true;
  if (isSameOrderContinuation(current, next, gapMs)) return true;
  if (gapMs <= SEMANTIC_CONTINUATION_MAX_GAP_MS) {
    if (current.some(isServiceMessage) && !isExplicitCommercialRequest(next) && /الوالد|والدي|الخدم[ةه]|التمريض|الممرض|اتحسن|تحسن|الحمد\s*لله/u.test(next.text)) return true;
    if (hasResolvedProductReferenceContinuation(current, next)) return true;
    if (hasLinkedCorrectionContinuation(current, next)) return true;
    if (isCustomerResponseContinuation(current, next)) return true;
  }
  return false;
}
function shouldKeepSemanticContinuation(current, next, gapMs) {
  if (current.length && gapMs >= 0 && gapMs <= SEMANTIC_CONTINUATION_MAX_GAP_MS && next.role === "staff" && BRANDED_COURTESY_SIGNATURE_RX.test(next.text) && !isOperationalServiceRequest(next) && !startsIndependentCommercialNeed(next)) return true;
  if (current.length && gapMs >= 0 && gapMs <= SEMANTIC_CONTINUATION_MAX_GAP_MS && next.role === "customer" && current.some((message2) => message2.role === "staff" && message2.isMeaningful) && isCustomerFulfilmentConfirmationOnly(next.text) && !startsIndependentCommercialNeed(next)) return true;
  if (hasStrongSemanticContinuation(current, next, gapMs)) return true;
  return gapMs <= INTERACTION_GAP_MS && next.role === "customer" && next.isMeaningful && currentHasOrderCommitment(current) && ADDITIVE_REQUEST_RX.test(next.text);
}
function isExplicitCommercialRequest(message2) {
  if (message2.role !== "customer" || !message2.isMeaningful) return false;
  return extractRequestSignals([message2]).some(
    (signal) => signal.messageId === message2.id && signal.ruleId === "request.explicit_verb"
  );
}
function normalizeMessage(message2, staffNames, customerName) {
  const isSystemGenerated = message2.direction === "system" || message2.kind === "system";
  const isAutomated = !isSystemGenerated && AUTOMATED_REPLY_RX.test(message2.text || "");
  const isEmojiOnly = !isSystemGenerated && isEmojiOnlyText(message2.text || "");
  const hasText = Boolean((message2.text || "").trim());
  const visibleText = (message2.text || "").replace(/<[^<>]*\bomitted>|\[(?:voice message|image|video|document|file|sticker)\]/gi, "").trim();
  const hasVisibleCaption = visibleText !== (message2.text || "").trim() && NON_EMOJI_MEANINGFUL_RX.test(visibleText);
  const isMediaPlaceholder = isPlaceholderOnlyText(message2.text) || Boolean(message2.mediaPlaceholder) && !hasVisibleCaption;
  const hasRealContent = NON_EMOJI_MEANINGFUL_RX.test(visibleText);
  const isMeaningful = hasText && hasRealContent && !isSystemGenerated && !isAutomated && !isEmojiOnly && !isMediaPlaceholder;
  let role = "unknown";
  if (isSystemGenerated) role = "system";
  else if (message2.direction === "outbound" || staffNames.has(message2.sender)) role = "staff";
  else if (message2.direction === "inbound") role = "customer";
  return {
    id: message2.id,
    timestamp: message2.timestamp,
    direction: message2.direction,
    role,
    sender: message2.sender,
    text: message2.text || "",
    isSystemGenerated,
    isAutomated,
    isEmojiOnly,
    isMediaPlaceholder,
    isMeaningful,
    interactionId: null,
    requestBurstId: null
  };
}
function isServiceMessage(message2) {
  return message2.staffFunction === "customer_service" || isCustomerServiceIntroduction(message2);
}
function serviceToNewNeedBoundary(current, next) {
  const consultation = (m) => m.role === "customer" && m.isMeaningful && /(?:عايز|عاوز|محتاج|ممكن|عندي).{0,30}(?:استشار[ةه]|سؤال\s*طبي)|(?:ممكن|عايز|عاوز)\s*(?:اسأل|أسأل)\s*(?:ال)?دكتور/u.test(m.text);
  if (!current.some(isServiceMessage) || !(isExplicitCommercialRequest(next) || consultation(next)) || current.some((m) => isExplicitCommercialRequest(m) || consultation(m))) return null;
  let lastCustomerIndex = -1;
  current.forEach((m, i) => {
    if (m.role === "customer" && m.isMeaningful) lastCustomerIndex = i;
  });
  if (lastCustomerIndex < 0) return null;
  const trailingIntro = current.findIndex((m, i) => i > lastCustomerIndex && m.direction === "outbound" && Boolean(extractIntroducedStaffName(m)) && !isCustomerServiceIntroduction(m));
  return trailingIntro >= 0 ? trailingIntro : current.length;
}
function segmentInteractions(messages) {
  if (!messages.length) return [];
  const interactions = [];
  let current = [];
  let reason = "conversation_start";
  let sawClosingSinceLastMeaningfulInbound = false;
  let continuationEvidence = [];
  const flush = () => {
    if (!current.length) return;
    const index = interactions.length;
    const id = `interaction:${index}`;
    const trigger = current.find((m) => m.role === "customer" && m.isMeaningful) || null;
    const staffNames = Array.from(
      new Set(current.filter((m) => m.role === "staff" && m.isMeaningful).map((m) => m.sender))
    );
    current.forEach((m) => {
      m.interactionId = id;
    });
    interactions.push({
      id,
      index,
      messageIds: current.map((m) => m.id),
      startedAt: current[0].timestamp,
      endedAt: current[current.length - 1].timestamp,
      triggerMessageId: trigger?.id || null,
      primaryStaffNames: staffNames,
      segmentationReason: reason,
      ...continuationEvidence.length ? { continuationEvidence } : {}
    });
    current = [];
    continuationEvidence = [];
    sawClosingSinceLastMeaningfulInbound = false;
  };
  messages.forEach((message2, i) => {
    const prev = messages[i - 1];
    let longGapContinuation = null;
    if (prev && current.length) {
      const previousMeaningful = [...current].reverse().find((candidate) => candidate.isMeaningful) || prev;
      const gapMs = message2.timestamp.getTime() - previousMeaningful.timestamp.getTime();
      const semanticContinuation = shouldKeepSemanticContinuation(current, message2, gapMs);
      const fulfilledCurrentOrder = currentHasOrderCommitment(current);
      const additiveRequest = ADDITIVE_REQUEST_RX.test(message2.text);
      const serviceBoundary = serviceToNewNeedBoundary(current, message2);
      const interactionCountBefore = interactions.length;
      if (gapMs > INTERACTION_GAP_MS && semanticContinuation && message2.isMeaningful) {
        longGapContinuation = {
          messageId: message2.id,
          reason: continuesOpenServiceNeed(current, message2, gapMs) ? "open_service_need_followup" : "semantic_continuation"
        };
      }
      const openService = Boolean(openServiceNeed(current));
      if (openService && startsIndependentCommercialNeedDuringOpenService(message2)) {
        flush();
        reason = "new_commercial_need";
      } else if (!openService && isOperationalServiceRequest(message2) && current.some((m) => m.role === "customer" && m.isMeaningful && startsIndependentCommercialNeed(m)) && !startsIndependentCommercialNeed(message2)) {
        flush();
        reason = "new_service_need";
      } else if (serviceBoundary !== null) {
        const trailing = current.splice(serviceBoundary);
        flush();
        current = trailing;
        reason = "customer_service_new_need";
      } else if (gapMs > INTERACTION_GAP_MS && !semanticContinuation) {
        flush();
        reason = "time_gap";
      } else if (message2.role === "customer" && message2.isMeaningful && TOPIC_SHIFT_MARKER_RX.test(message2.text) && !hasStrongSemanticContinuation(current, message2, gapMs)) {
        flush();
        reason = "topic_shift_marker";
      } else if (message2.role === "customer" && message2.isMeaningful && sawClosingSinceLastMeaningfulInbound && !semanticContinuation && !isCustomerCourtesyOrResponseOnly(message2.text)) {
        flush();
        reason = "reopened_after_closing";
      } else if (fulfilledCurrentOrder && isExplicitCommercialRequest(message2) && !additiveRequest && !semanticContinuation) {
        flush();
        reason = "new_commercial_need";
      }
      if (longGapContinuation && interactions.length === interactionCountBefore) continuationEvidence.push(longGapContinuation);
    }
    if (message2.role === "staff" && message2.isMeaningful && CLOSING_RX.test(message2.text)) {
      sawClosingSinceLastMeaningfulInbound = true;
    }
    if (message2.role === "customer" && message2.isMeaningful) {
      sawClosingSinceLastMeaningfulInbound = false;
    }
    current.push(message2);
  });
  flush();
  return interactions;
}
function buildConversationUnderstandingV32(session, context = {}) {
  const staffNames = new Set(session.outboundStaffNames || []);
  const messages = session.messages.slice().sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime()).map((message2) => normalizeMessage(message2, staffNames, session.customerName));
  for (const message2 of messages) {
    if (message2.role === "staff" && context.customerServiceMessageIds?.has(message2.id)) message2.staffFunction = "customer_service";
  }
  const interactions = segmentInteractions(messages);
  const burstIdByMessageId = computeRequestBurstIds(messages);
  messages.forEach((message2) => {
    message2.requestBurstId = burstIdByMessageId.get(message2.id) || null;
  });
  const signals = buildSemanticSignalsV32(messages);
  const participants = [];
  const seen = /* @__PURE__ */ new Set();
  messages.forEach((message2) => {
    if (seen.has(message2.sender)) return;
    seen.add(message2.sender);
    participants.push({ name: message2.sender, role: message2.role });
  });
  return {
    version: "whatsapp-conversation-understanding-v32",
    conversationId: session.id,
    participants,
    customerName: session.customerName,
    staffNames: Array.from(staffNames),
    messages,
    interactions,
    signals,
    byId: new Map(messages.map((m) => [m.id, m]))
  };
}

// src/lib/salesIntelligence/paymentSettlementSignals.ts
var PAYMENT_CONTEXT_RX = /(?:رقم\s*التحويل|تحويل\s*(?:بنكي|فودافون|انستا|insta)?|فودافون\s*كاش|انستا\s*باي|instapay)/i;
var PAYMENT_PROOF_REQUEST_RX = /(?:صورة|سكرين|إثبات|اثبات)\s*(?:التحويل|الدفع)|(?:ابعت|ابعتي|ابعتلي|ابعتيلي|ارسل|ارسلي|استأذن|استاذن).{0,24}(?:صورة|سكرين).{0,20}(?:التحويل|الدفع)/i;
var TOTAL_QUESTION_RX = /(?:الحساب|الإجمالي|الاجمالي|المجموع).{0,18}(?:كام|قد\s*ايه|قد\s*إيه)|(?:كدا|كده)?\s*(?:هيبقا|هيبقى|يبقا|يبقى)\s*كام/i;
var COMPACT_AMOUNT_RX = /^\s*([0-9٠-٩۰-۹]+(?:[.,٫][0-9٠-٩۰-۹]+)?)\s*(?:جنيه|جنيها|ج(?:\.?م\.?)?)?\s*(?:ان\s*شاء\s*الله)?[.!، ]*$/i;
var PAYMENT_TEXT_PROOF_RX = /(?:صورة\s*التحويل|سكرين\s*(?:التحويل|الدفع)?|تم\s*التحويل|حولت|حوّلت|اتحول|تم\s*الدفع|دفعت)/i;
var PAYMENT_MEDIA_RX = /(?:image omitted|photo omitted|document omitted)/i;
var EXPLICIT_RECEIPT_ACK_RX = /^\s*(?:وصل(?:ت)?\s*(?:التحويل|الدفع|المبلغ)|تم\s*(?:الاستلام|استلام\s*(?:التحويل|الدفع|المبلغ)|وصول\s*(?:التحويل|الدفع|المبلغ))|استلمنا(?:\s*(?:التحويل|الدفع|المبلغ))?)(?:\b|[ .،!])/i;
var BARE_RECEIPT_ACK_RX = /^\s*وصل(?:ت)?(?:\b|[ .،!])/i;
var PAYMENT_CONTINUATION_RX = /(?:الحساب|الإجمالي|الاجمالي|المجموع).{0,18}(?:كام|قد\s*ايه|قد\s*إيه)|(?:اسف|آسف|اسفه|آسفه).{0,12}نسيت\s*(?:خالص)?|نسيت\s*خالص|تم\s*التحويل|حولت|حوّلت|اتحول|صورة\s*التحويل|سكرين\s*(?:التحويل|الدفع)?|تم\s*الدفع|دفعت/i;
var CONTEXT_TO_TOTAL_MAX_MS = 2 * 60 * 60 * 1e3;
var TOTAL_TO_AMOUNT_MAX_MS = 45 * 60 * 1e3;
var AMOUNT_TO_PROOF_MAX_MS = 45 * 60 * 1e3;
var PROOF_TO_RECEIPT_MAX_MS = 20 * 60 * 1e3;
var PAYMENT_CONTINUATION_MAX_MS = 24 * 60 * 60 * 1e3;
function asciiDigits(value) {
  return value.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 1776)).replace("\u066B", ".").replace(",", ".");
}
function parseCompactAmount(text6) {
  const match = asciiDigits(text6.trim()).match(COMPACT_AMOUNT_RX);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}
function withinGap(earlier, later, maxMs) {
  const delta = later.timestamp.getTime() - earlier.timestamp.getTime();
  return delta >= 0 && delta <= maxMs;
}
function detectPaymentSettlementSignals(messages) {
  const ordered4 = [...messages].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  let best = {
    paymentContextMessageId: null,
    totalQuestionMessageId: null,
    amountMessageId: null,
    announcedPaymentAmount: null,
    paymentProofMessageId: null,
    paymentProofKind: "none",
    receiptAcknowledgementMessageId: null,
    completeSequence: false,
    primaryMessageIds: []
  };
  for (let start = 0; start < ordered4.length; start += 1) {
    const context = ordered4[start];
    if (context.role !== "staff" || !context.isMeaningful || !PAYMENT_CONTEXT_RX.test(context.text)) continue;
    const proofWasRequested = PAYMENT_PROOF_REQUEST_RX.test(context.text);
    const totalQuestionIndex = ordered4.findIndex(
      (m, i) => i > start && m.role === "customer" && m.isMeaningful && TOTAL_QUESTION_RX.test(m.text) && withinGap(context, m, CONTEXT_TO_TOTAL_MAX_MS)
    );
    if (totalQuestionIndex < 0) {
      best = { ...best, paymentContextMessageId: context.id, primaryMessageIds: [context.id] };
      continue;
    }
    const totalQuestion = ordered4[totalQuestionIndex];
    let amountIndex = -1;
    let amount = null;
    for (let i = totalQuestionIndex + 1; i < ordered4.length; i += 1) {
      const message2 = ordered4[i];
      if (!withinGap(totalQuestion, message2, TOTAL_TO_AMOUNT_MAX_MS)) break;
      if (message2.role !== "staff" || !message2.isMeaningful) continue;
      const parsed = parseCompactAmount(message2.text);
      if (parsed != null) {
        amountIndex = i;
        amount = parsed;
        break;
      }
    }
    if (amountIndex < 0) {
      best = {
        ...best,
        paymentContextMessageId: context.id,
        totalQuestionMessageId: totalQuestion.id,
        primaryMessageIds: [context.id, totalQuestion.id]
      };
      continue;
    }
    const amountMessage = ordered4[amountIndex];
    let proofIndex = -1;
    let proofKind = "none";
    for (let i = amountIndex + 1; i < ordered4.length; i += 1) {
      const message2 = ordered4[i];
      if (!withinGap(amountMessage, message2, AMOUNT_TO_PROOF_MAX_MS)) break;
      if (message2.role !== "customer") continue;
      if (PAYMENT_TEXT_PROOF_RX.test(message2.text)) {
        proofIndex = i;
        proofKind = PAYMENT_MEDIA_RX.test(message2.text) ? "customer_media" : "customer_text";
        break;
      }
      if (proofWasRequested && PAYMENT_MEDIA_RX.test(message2.text)) {
        proofIndex = i;
        proofKind = "customer_media";
        break;
      }
    }
    const proof = proofIndex >= 0 ? ordered4[proofIndex] : null;
    let receiptIndex = -1;
    if (proof) {
      for (let i = proofIndex + 1; i < ordered4.length; i += 1) {
        const message2 = ordered4[i];
        if (!withinGap(proof, message2, PROOF_TO_RECEIPT_MAX_MS)) break;
        if (message2.role !== "staff" || !message2.isMeaningful) continue;
        const explicitAck = EXPLICIT_RECEIPT_ACK_RX.test(message2.text);
        const contextBoundBareAck = BARE_RECEIPT_ACK_RX.test(message2.text) && (proofKind === "customer_text" || proofWasRequested);
        if (explicitAck || contextBoundBareAck) {
          receiptIndex = i;
          break;
        }
      }
    }
    const ids = [context.id, totalQuestion.id, amountMessage.id, proof?.id, receiptIndex >= 0 ? ordered4[receiptIndex].id : null].filter((value) => Boolean(value));
    const result = {
      paymentContextMessageId: context.id,
      totalQuestionMessageId: totalQuestion.id,
      amountMessageId: amountMessage.id,
      announcedPaymentAmount: amount,
      paymentProofMessageId: proof?.id ?? null,
      paymentProofKind: proofKind,
      receiptAcknowledgementMessageId: receiptIndex >= 0 ? ordered4[receiptIndex].id : null,
      completeSequence: Boolean(proof && receiptIndex >= 0),
      primaryMessageIds: ids
    };
    if (result.completeSequence) return result;
    if (result.primaryMessageIds.length >= best.primaryMessageIds.length) best = result;
  }
  return best;
}
function isCustomerPaymentSettlementContinuation(messages, messageId2) {
  const ordered4 = [...messages].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const index = ordered4.findIndex((m) => m.id === messageId2);
  if (index < 0) return false;
  const message2 = ordered4[index];
  if (message2.role !== "customer") return false;
  const priorPaymentContext = [...ordered4.slice(0, index)].reverse().find(
    (m) => m.role === "staff" && m.isMeaningful && PAYMENT_CONTEXT_RX.test(m.text) && withinGap(m, message2, PAYMENT_CONTINUATION_MAX_MS)
  );
  if (!priorPaymentContext) return false;
  if (PAYMENT_CONTINUATION_RX.test(message2.text)) return true;
  return PAYMENT_MEDIA_RX.test(message2.text) && PAYMENT_PROOF_REQUEST_RX.test(priorPaymentContext.text);
}

// src/lib/salesIntelligence/orderTotalLanguage.ts
var TOTAL_QUESTION_RX2 = /(?:الحساب|الإجمالي|الاجمالي|المجموع).{0,16}كام|^(?:ممكن\s*)?(?:اعرف|أعرف)\s*(?:الحساب|الاجمالي|الإجمالي)[؟?!.\s]*$|(?:كدا|كده)\s*كام|(?:كدا|كده)?\s*(?:هيبقا|هيبقى|يبقا|يبقى)\s*كام|بكام\s*(?:الشريطين|العلبتين|دول|كلهم)/i;
function isOrderTotalQuestion(text6) {
  return TOTAL_QUESTION_RX2.test(text6);
}
function isOrderTotalQuestionOnly(text6) {
  return isOrderTotalQuestion(text6) && !/(?:عايز|عاوز|محتاج|ضيف|زود|هات|ابعت|وممكن)/i.test(text6);
}

// src/lib/salesIntelligence/conversationCaseEngine.ts
function messagesForInteraction(understanding, interaction) {
  const ids = new Set(interaction.messageIds);
  return understanding.messages.filter((m) => ids.has(m.id));
}
function evidenceRef(messages, description) {
  return {
    sourceTable: "whatsapp_review_sources",
    sourceId: "",
    messageIds: messages.map((m) => m.id),
    description
  };
}
function hasUnresolvedMultipleRequests(messages, requestMessages) {
  const independentRequests = requestMessages.filter(
    // Request candidates include symptoms, answers and delivery context. Those are useful
    // need evidence, but their mere adjacency does not establish independent orders.
    (message2) => (startsIndependentCommercialNeed(message2) || // An additive reference to an omitted image still signals another requested item.
    // Keep it unresolved; the missing media must never be treated as a known product.
    /^و\s*(?:دا|ده|دي|هذا|هذه)(?:\s+(?:كمان|أيضا|ايضا))?[.!؟?،\s]*$/u.test(message2.text.trim())) && !isCustomerPaymentSettlementContinuation(messages, message2.id) && !isOrderTotalQuestionOnly(message2.text)
  );
  if (independentRequests.length < 2) return false;
  for (let i = 1; i < independentRequests.length; i += 1) {
    const prev = independentRequests[i - 1];
    const curr = independentRequests[i];
    const staffReplyBetween = messages.some(
      (m) => m.role === "staff" && m.isMeaningful && m.timestamp.getTime() > prev.timestamp.getTime() && m.timestamp.getTime() < curr.timestamp.getTime()
    );
    if (!staffReplyBetween) return true;
  }
  return false;
}
var NURSING_VISIT_REQUEST_RX = OPERATIONAL_SERVICE_REQUEST_RX;
var NURSING_SERVICE_CHASE_RX = /(?:شوفه\s+تاني|كلم\s+الممرض|هكلم\s+الممرض|فين\s+الممرض|الممرض\s+فين|الممرض\s+مجاش|التمريض\s+مجاش|مجاش\s+لسه)/iu;
var EXPLICIT_MEDICINE_REQUEST_RX = /(?:علب(?:ة|تين|ات)?|شريط|روشتة|روشته|أقراص|اقراص|حبوب|دواء|دواءين|شراب|كبسولات|امبولات|امبول|فيال)/iu;
function serviceOnlyIntent(messages, previousServiceRequestAt) {
  const customerMessages2 = messages.filter((message2) => message2.role === "customer");
  const customerText = customerMessages2.map((message2) => message2.text).join(" ");
  if (!customerText || EXPLICIT_MEDICINE_REQUEST_RX.test(customerText) || /(?:وكمان|وممكن|وعايز|وعاوز|ومحتاج)(?=\s)/u.test(customerText)) return null;
  if (NURSING_VISIT_REQUEST_RX.test(customerText)) return "nursing_visit";
  const firstTime = customerMessages2[0]?.timestamp.getTime() ?? NaN;
  const lastServiceWithinThreeHours = previousServiceRequestAt != null && Number.isFinite(firstTime) && firstTime >= previousServiceRequestAt && firstTime - previousServiceRequestAt <= 3 * 60 * 60 * 1e3;
  return lastServiceWithinThreeHours && NURSING_SERVICE_CHASE_RX.test(customerText) ? "nursing_chase" : null;
}
function deriveCaseForInteraction(understanding, interaction, input, previousServiceRequestAt) {
  const messages = messagesForInteraction(understanding, interaction);
  const requestSignals = extractRequestSignals(messages);
  const requestMessages = requestSignals.map((s) => messages.find((m) => m.id === s.messageId)).filter((m) => Boolean(m));
  const confirmationSignals = extractConfirmationSignals(messages).filter(isSubstantiveConfirmationSignal);
  const quantitySignals = extractQuantitySignals(messages);
  const priceSignals = extractPriceSignals(messages);
  const productReferenceSignals = extractProductReferenceSignals(messages).filter((s) => s.extractedValue !== "unknown");
  const acceptanceSignals = extractAcceptanceSignals(messages);
  const rejectionSignals = extractRejectionSignals(messages);
  const serviceIntent = serviceOnlyIntent(messages, previousServiceRequestAt);
  const hasRequest = requestSignals.length > 0;
  const hasCommercialSignal = quantitySignals.length > 0 || priceSignals.length > 0 || productReferenceSignals.length > 0 || confirmationSignals.length > 0;
  let caseType;
  let status;
  let score;
  const ruleIds = [];
  if (!hasRequest) {
    caseType = "information_only";
    status = "information_only";
    score = 0.9;
    ruleIds.push("case.classification.no_request_signal");
  } else if (!hasCommercialSignal) {
    caseType = "sales_opportunity";
    status = "sales_opportunity";
    score = 0.65;
    ruleIds.push("case.classification.request_without_commercial_signal");
  } else {
    caseType = "sales_opportunity";
    status = "basket_building";
    score = 0.8;
    ruleIds.push("case.classification.request_with_commercial_signal");
  }
  let needsHumanReview = false;
  const humanReviewReasons = [];
  if (serviceIntent) {
    caseType = "follow_up";
    status = "unknown";
    score = 0.9;
    needsHumanReview = true;
    humanReviewReasons.push("noncommercial_nursing_service_requires_review");
    ruleIds.push(serviceIntent === "nursing_visit" ? "case.classification.nursing_visit_service_not_sale" : "case.classification.nursing_chase_service_not_sale");
  }
  let level = serviceIntent ? "strongly_inferred" : hasRequest ? hasCommercialSignal ? "strongly_inferred" : "weakly_inferred" : "proven";
  const explicitCommercialJourney = hasRequest && hasCommercialSignal && acceptanceSignals.length > 0 && confirmationSignals.length > 0 && rejectionSignals.length === 0;
  if (explicitCommercialJourney && !serviceIntent) {
    level = "proven";
    score = 1;
    ruleIds.push("case.classification.explicit_commercial_journey");
  }
  if (!serviceIntent && hasUnresolvedMultipleRequests(messages, requestMessages)) {
    caseType = "mixed";
    needsHumanReview = true;
    humanReviewReasons.push(
      "possible_unsegmented_multiple_requests",
      "independent_multiple_requests_require_review"
    );
    level = "weakly_inferred";
    score = Math.min(score, 0.4);
    ruleIds.push(
      "case.ambiguity.unresolved_multiple_requests_no_staff_reply_between",
      "case.safety.independent_multiple_requests_require_review"
    );
  }
  if (rejectionSignals.length > 0 && acceptanceSignals.length > 0 && confirmationSignals.length === 0) {
    needsHumanReview = true;
    humanReviewReasons.push("conflicting_acceptance_and_rejection_no_confirmation");
    level = "weakly_inferred";
    score = Math.min(score, 0.45);
    ruleIds.push("case.ambiguity.conflicting_accept_reject_signals");
  }
  const evidence = [
    evidenceRef(
      requestMessages,
      hasRequest ? `${requestMessages.length} \u0631\u0633\u0627\u0644\u0629 \u0637\u0644\u0628/\u0627\u0633\u062A\u0641\u0633\u0627\u0631 \u062D\u0642\u064A\u0642\u064A\u0629 \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.` : "\u0644\u0627 \u062A\u0648\u062C\u062F \u0631\u0633\u0627\u0644\u0629 \u0637\u0644\u0628 \u062D\u0642\u064A\u0642\u064A\u0629 \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644 (\u062A\u062D\u064A\u0629/\u0634\u0643\u0631/\u0625\u0642\u0631\u0627\u0631 \u0641\u0642\u0637)."
    )
  ];
  if (hasCommercialSignal) {
    evidence.push(
      evidenceRef(
        messages,
        `\u0625\u0634\u0627\u0631\u0627\u062A \u062A\u062C\u0627\u0631\u064A\u0629: \u0643\u0645\u064A\u0629=${quantitySignals.length}, \u0633\u0639\u0631=${priceSignals.length}, \u0645\u0631\u062C\u0639 \u0645\u0646\u062A\u062C=${productReferenceSignals.length}, \u062A\u0623\u0643\u064A\u062F=${confirmationSignals.length}.`
      )
    );
  }
  return {
    caseId: `${input.conversationId}:${interaction.id}`,
    conversationId: input.conversationId,
    sourceCaseIdV22: input.sourceCaseIdV22 ?? null,
    customerId: input.customerIdHint ?? null,
    customerPhone: input.customerPhoneHint ?? null,
    branchId: input.branchIdHint ?? null,
    branchNameRaw: input.branchNameRawHint ?? null,
    startedAt: interaction.startedAt.toISOString(),
    endedAt: interaction.endedAt.toISOString(),
    primaryIntent: caseType,
    caseType,
    status,
    confidence: { level, score, ruleIds, evidence },
    createdFrom: input.createdFrom ?? "v32_shadow",
    needsHumanReview,
    humanReviewReasons
  };
}
function deriveConversationCases(input) {
  let previousServiceRequestAt = null;
  const cases = [];
  for (const interaction of input.understanding.interactions) {
    const messages = messagesForInteraction(input.understanding, interaction);
    const serviceIntent = serviceOnlyIntent(messages, previousServiceRequestAt);
    const current = deriveCaseForInteraction(input.understanding, interaction, input, previousServiceRequestAt);
    cases.push(current);
    if (serviceIntent === "nursing_visit" || serviceIntent === "nursing_chase") {
      previousServiceRequestAt = new Date(current.endedAt).getTime();
    } else if (current.caseType === "sales_opportunity" || current.caseType === "mixed") {
      previousServiceRequestAt = null;
    }
  }
  return cases;
}

// src/lib/salesIntelligence/caseOwnershipContext.ts
function deriveCaseOwnershipContext(input) {
  const introductions = input.messages.filter((m) => Boolean(extractIntroducedStaffName(m)));
  const ids = /* @__PURE__ */ new Set();
  const blockers = [];
  for (const message2 of input.messages.filter((m) => m.role === "staff")) {
    const introduced = Boolean(extractIntroducedStaffName(message2));
    const id = introduced ? input.staffIdByIntroductionMessageId?.[message2.id] : input.staffIdBySender?.[message2.sender];
    if (id) ids.add(id);
    else if (introduced) blockers.push("introduced_staff_unresolved");
  }
  const owners = [...ids].flatMap((id) => input.staffProfilesById?.[id] ? [input.staffProfilesById[id]] : []);
  const hasService = input.messages.some((m) => m.staffFunction === "customer_service") || introductions.some(isCustomerServiceIntroduction) || owners.some((p) => p.function === "customer_service");
  const hasPharmacy = owners.some((p) => p.function === "pharmacist") || introductions.some((m) => {
    const id = input.staffIdByIntroductionMessageId?.[m.id];
    const profile = id ? input.staffProfilesById?.[id] : null;
    return profile?.function !== "customer_service" && !isCustomerServiceIntroduction(m) && /(?:مع\s+حضرتك|معاك(?:ي)?)\s+(?:دكتور(?:ة)?|دكتوره|د\s*[/.-]?)\s+/u.test(m.text);
  });
  const department = hasService && hasPharmacy ? "mixed" : hasService ? "customer_service" : hasPharmacy ? "pharmacy" : "unresolved";
  const explicit = /* @__PURE__ */ new Set();
  for (const message2 of introductions) {
    const match = message2.text.match(/من\s+فرع\s+(شكري|الشامي)(?=[\s،,.!?؟]|$)/u);
    if (match) {
      const id = input.staffIdByIntroductionMessageId?.[message2.id];
      if (id && input.staffProfilesById?.[id]?.function === "pharmacist") {
        explicit.add(normalizeBranchName(match[1]));
      } else {
        blockers.push("explicit_branch_staff_unresolved");
      }
    }
  }
  const sourceBranchNameRaw = input.sourceBranch?.trim() || null;
  const source = isOperatingBranch(sourceBranchNameRaw) ? normalizeBranchName(sourceBranchNameRaw) : null;
  const homeBranches = new Set(owners.filter((p) => p.function === "pharmacist" && isOperatingBranch(p.homeBranch)).map((p) => normalizeBranchName(p.homeBranch)));
  let operationalBranch = null;
  let branchBasis = "none";
  if (department === "customer_service") {
    if (sourceBranchNameRaw) blockers.push("service_case_does_not_inherit_source_branch");
  } else if (explicit.size > 1 || explicit.size === 1 && source && !explicit.has(source)) {
    branchBasis = "conflict";
    blockers.push("case_branch_evidence_conflict");
  } else if (explicit.size === 1) {
    operationalBranch = [...explicit][0];
    branchBasis = "explicit_introduction";
  } else if (source) {
    operationalBranch = source;
    branchBasis = "source";
  }
  if (sourceBranchNameRaw && !source) blockers.push("source_branch_not_transaction_branch");
  if (department === "mixed") blockers.push("multiple_staff_functions_require_review");
  if (ids.size > 1) blockers.push("multiple_staff_owners_require_review");
  if (operationalBranch && homeBranches.size && !homeBranches.has(operationalBranch)) blockers.push("staff_home_branch_differs_from_operation");
  return {
    contributions: deriveCaseStaffContributions(input),
    department,
    sourceBranchNameRaw,
    operationalBranch,
    branchBasis,
    suggestedStaffBranch: department !== "customer_service" && homeBranches.size === 1 ? [...homeBranches][0] : null,
    owners,
    introductionMessageIds: introductions.map((m) => m.id),
    blockers: [...new Set(blockers)]
  };
}
function deriveCaseStaffContributions(input) {
  const buckets = /* @__PURE__ */ new Map();
  let introduced = null;
  for (const message2 of input.messages) {
    if (message2.role !== "staff" || !message2.isMeaningful) continue;
    if (extractIntroducedStaffName(message2)) introduced = input.staffIdByIntroductionMessageId?.[message2.id] ?? null;
    const id = input.staffIdByIntroductionMessageId?.[message2.id] ?? input.staffIdBySender?.[message2.sender] ?? introduced;
    const key = id ?? "unresolved";
    const profile = id ? input.staffProfilesById?.[id] : void 0;
    const bucket = buckets.get(key) ?? {
      staffId: id,
      name: profile?.name ?? null,
      function: profile?.function ?? (id ? "other" : "unresolved"),
      messageIds: []
    };
    bucket.messageIds.push(message2.id);
    buckets.set(key, bucket);
  }
  return [...buckets.values()];
}
function recommendCaseBranch(input) {
  const ownership = input.ownership;
  if (!ownership) return { branch: null, strength: "none", reasons: ["\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u062F\u0644\u0629 \u0641\u0631\u0639 \u0639\u0644\u0649 \u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u062D\u0627\u0644\u0629"] };
  if (ownership.department === "customer_service") {
    return { branch: null, strength: "none", reasons: ["\u062D\u0627\u0644\u0629 \u062E\u062F\u0645\u0629 \u0639\u0645\u0644\u0627\u0621\u061B \u0644\u0627 \u062A\u064F\u0646\u0633\u0628 \u0644\u0641\u0631\u0639 \u0628\u064A\u0639"] };
  }
  const provenInvoiceBranch = input.invoiceAttributionProven && isOperatingBranch(input.invoiceBranch) ? normalizeBranchName(input.invoiceBranch) : null;
  if (ownership.branchBasis === "conflict") {
    return { branch: null, strength: "conflict", reasons: ["\u062A\u0639\u0627\u0631\u0636 \u0628\u064A\u0646 \u062A\u0639\u0631\u064A\u0641 \u0627\u0644\u0645\u0648\u0638\u0641 \u0648\u0641\u0631\u0639 \u0627\u0644\u0645\u0635\u062F\u0631"] };
  }
  if (provenInvoiceBranch && ownership.operationalBranch && provenInvoiceBranch !== ownership.operationalBranch) {
    return {
      branch: null,
      strength: "conflict",
      reasons: [`\u0641\u0631\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u062A\u0628\u0637\u0629 \u0645\u0628\u0627\u0634\u0631\u0629 (${provenInvoiceBranch}) \u064A\u062E\u0627\u0644\u0641 \u0641\u0631\u0639 \u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u0635\u0631\u064A\u062D (${ownership.operationalBranch})\u061B \u064A\u0644\u0632\u0645 \u062A\u0635\u062D\u064A\u062D \u0628\u0634\u0631\u064A`]
    };
  }
  if (ownership.operationalBranch) {
    return {
      branch: ownership.operationalBranch,
      strength: "decided",
      reasons: [ownership.branchBasis === "explicit_introduction" ? "\u0641\u0631\u0639 \u0635\u0631\u064A\u062D \u0641\u064A \u062A\u0639\u0631\u064A\u0641 \u062F\u0643\u062A\u0648\u0631 \u0645\u062D\u0633\u0648\u0645 \u0627\u0644\u0647\u0648\u064A\u0629" : "\u0641\u0631\u0639 \u0627\u0644\u0645\u0635\u062F\u0631 \u0641\u0631\u0639 \u062A\u0634\u063A\u064A\u0644 \u0645\u0639\u062A\u0645\u062F"]
    };
  }
  if (provenInvoiceBranch) {
    return {
      branch: provenInvoiceBranch,
      strength: "decided",
      reasons: ["\u0641\u0631\u0639 \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0631\u062A\u0628\u0637\u0629 \u0648\u0645\u062B\u0628\u062A\u0629 \u0644\u0647\u0630\u0647 \u0627\u0644\u062D\u0627\u0644\u0629\u061B \u064A\u062D\u062F\u062F \u0641\u0631\u0639 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u062F\u0648\u0646 \u062A\u0639\u062F\u064A\u0644 \u0641\u0631\u0639 \u0627\u0644\u0645\u0635\u062F\u0631"]
    };
  }
  const staffBranch = ownership.suggestedStaffBranch;
  const candidateInvoiceBranch = input.invoiceCandidateStrong && !input.attributionUsedCaseBranch && isOperatingBranch(input.invoiceBranch) ? normalizeBranchName(input.invoiceBranch) : null;
  const reasons = [];
  if (ownership.sourceBranchNameRaw && !isOperatingBranch(ownership.sourceBranchNameRaw)) {
    reasons.push(`\u0641\u0631\u0639 \u0627\u0644\u0645\u0635\u062F\u0631 \u0627\u0644\u0645\u0633\u062C\u0644 (${ownership.sourceBranchNameRaw}) \u0644\u064A\u0633 \u0641\u0631\u0639 \u062A\u0634\u063A\u064A\u0644`);
  }
  if (staffBranch) reasons.push(`\u0627\u0644\u0641\u0631\u0639 \u0627\u0644\u0623\u0633\u0627\u0633\u064A \u0644\u0644\u062F\u0643\u062A\u0648\u0631 \u0627\u0644\u0645\u0633\u0624\u0648\u0644: ${staffBranch}`);
  if (candidateInvoiceBranch) reasons.push(`\u0641\u0631\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u0634\u062D\u0629 \u0628\u0642\u0648\u0629: ${candidateInvoiceBranch}`);
  if (staffBranch && candidateInvoiceBranch && staffBranch !== candidateInvoiceBranch) {
    return { branch: null, strength: "conflict", reasons: [...reasons, "\u0641\u0631\u0639 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u064A\u062E\u0627\u0644\u0641 \u0641\u0631\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629\u061B \u064A\u062D\u062A\u0627\u062C \u0645\u0631\u0627\u062C\u0639\u0629"] };
  }
  if (staffBranch && candidateInvoiceBranch && input.invoiceSellerIsCaseStaff) {
    return {
      branch: staffBranch,
      strength: "supporting_only",
      reasons: [...reasons, "\u0628\u0627\u0626\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0647\u0648 \u0646\u0641\u0633 \u062F\u0643\u062A\u0648\u0631 \u0627\u0644\u062D\u0627\u0644\u0629\u061B \u0641\u0631\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0648\u0641\u0631\u0639 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u062F\u0644\u064A\u0644 \u0648\u0627\u062D\u062F \u063A\u064A\u0631 \u0645\u0633\u062A\u0642\u0644\u060C \u0648\u064A\u064F\u062D\u0633\u0645 \u0627\u0644\u0641\u0631\u0639 \u0641\u0642\u0637 \u0628\u0627\u0639\u062A\u0645\u0627\u062F \u0631\u0628\u0637 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0623\u0648 \u062A\u0635\u062D\u064A\u062D \u0631\u0633\u0645\u064A"]
    };
  }
  if (staffBranch && candidateInvoiceBranch) {
    return { branch: staffBranch, strength: "strong_recommendation", reasons: [...reasons, "\u062F\u0644\u064A\u0644\u0627\u0646 \u0645\u0633\u062A\u0642\u0644\u0627\u0646 \u0645\u062A\u0641\u0642\u0627\u0646\u061B \u064A\u062D\u062A\u0627\u062C \u0627\u0639\u062A\u0645\u0627\u062F\u064B\u0627 \u0642\u0628\u0644 \u0627\u0639\u062A\u0628\u0627\u0631\u0647 \u0641\u0631\u0639 \u0627\u0644\u0639\u0645\u0644\u064A\u0629"] };
  }
  if (staffBranch || candidateInvoiceBranch) {
    return { branch: staffBranch ?? candidateInvoiceBranch, strength: "supporting_only", reasons: [...reasons, "\u062F\u0644\u064A\u0644 \u0648\u0627\u062D\u062F \u0641\u0642\u0637\u061B \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u062D\u0633\u0645 \u0627\u0644\u0641\u0631\u0639"] };
  }
  return { branch: null, strength: "none", reasons: reasons.length ? reasons : ["\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u062F\u0644\u0629 \u0641\u0631\u0639 \u0643\u0627\u0641\u064A\u0629"] };
}

// src/lib/salesIntelligence/careFollowUpEngine.ts
var CARE_CHECK_IN_DELAY_MS = 4 * 60 * 60 * 1e3;
var NURSING_CASE_RULES = ["case.classification.nursing_visit_service_not_sale", "case.classification.nursing_chase_service_not_sale"];
var PROBLEM_RX = [
  ["device_problem", /الكانيولا|كانيولا|اتحرك(?:ت)?\s*(?:م|من)?\s*مكان/u, "\u0645\u0634\u0643\u0644\u0629 \u0641\u064A \u0627\u0644\u0643\u0627\u0646\u064A\u0648\u0644\u0627"],
  ["leak", /بيسرب|تسريب|سرب/u, "\u062A\u0633\u0631\u064A\u0628 \u0627\u0644\u0645\u062D\u0644\u0648\u0644"],
  ["symptom", /(?:عنده|عندها)\s*(?:حرار[ةه]|وجع|ألم|الم)|تعبان[ةه]?|ورم|نزيف/u, "\u0623\u0639\u0631\u0627\u0636 \u0644\u062F\u0649 \u0627\u0644\u0645\u0631\u064A\u0636"]
];
var DELAY_RX = /شوفه\s+تاني|فين\s+الممرض|الممرض\s+(?:فين|مجاش)|اتأخر|التأخير|عالتاخير|متأخر|مجاش\s+لسه/u;
function deriveCareFollowUpSuggestion(conversationCase, messages) {
  const nursing = conversationCase.caseType === "follow_up" && conversationCase.confidence.ruleIds.some((rule) => NURSING_CASE_RULES.includes(rule));
  if (!nursing) return null;
  const problems = /* @__PURE__ */ new Set();
  const labels2 = [];
  const evidence = /* @__PURE__ */ new Set();
  for (const message2 of messages) {
    if (!message2.isMeaningful) continue;
    if (message2.role === "customer") {
      for (const [problem, rx, label] of PROBLEM_RX) {
        if (rx.test(message2.text) && !problems.has(problem)) {
          problems.add(problem);
          labels2.push(label);
          evidence.add(message2.id);
        }
      }
    }
    if (DELAY_RX.test(message2.text)) {
      if (!problems.has("delay")) labels2.push("\u062A\u0623\u062E\u0631 \u0627\u0644\u0645\u0645\u0631\u0636");
      problems.add("delay");
      evidence.add(message2.id);
    }
  }
  if (!problems.size) return null;
  return {
    key: `${conversationCase.caseId}:care_check_in`,
    kind: "care_check_in",
    team: "customer_service",
    reason: `\u0627\u0637\u0645\u0626\u0646\u0627\u0646 \u0639\u0644\u0649 \u0627\u0644\u0645\u0631\u064A\u0636 \u0628\u0639\u062F \u062E\u062F\u0645\u0629 \u0627\u0644\u062A\u0645\u0631\u064A\u0636: ${labels2.join("\u060C ")}. \u062A\u0648\u0627\u0635\u0644 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0644\u0644\u0627\u0637\u0645\u0626\u0646\u0627\u0646\u060C \u0645\u0646\u0641\u0635\u0644 \u0639\u0646 \u0627\u0644\u0628\u064A\u0639 \u0648\u0627\u0644\u0634\u0643\u0648\u0649.`,
    problems: [...problems],
    dueAt: new Date(new Date(conversationCase.endedAt).getTime() + CARE_CHECK_IN_DELAY_MS).toISOString(),
    evidenceMessageIds: [...evidence]
  };
}

// src/lib/salesIntelligence/pharmacyProducts/pharmacyNormalization.ts
var ARABIC_INDIC_DIGITS = {
  "\u0660": "0",
  "\u0661": "1",
  "\u0662": "2",
  "\u0663": "3",
  "\u0664": "4",
  "\u0665": "5",
  "\u0666": "6",
  "\u0667": "7",
  "\u0668": "8",
  "\u0669": "9"
};
var ARABIC_LETTER_VARIANTS = [
  [/[إأآا]/g, "\u0627"],
  [/ى/g, "\u064A"],
  [/ة/g, "\u0647"],
  [/ؤ/g, "\u0648"],
  [/ئ/g, "\u064A"],
  [/[ً-ْٰـ]/g, ""]
  // tashkeel + tatweel
];
function convertArabicDigits(text6) {
  return text6.replace(/[٠-٩]/g, (d) => ARABIC_INDIC_DIGITS[d] ?? d);
}
function unifyArabicLetters(text6) {
  let result = text6;
  for (const [pattern, replacement] of ARABIC_LETTER_VARIANTS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}
var UNIT_SYNONYMS = {
  mg: "mg",
  "\u0645\u062C\u0645": "mg",
  "\u0645\u062C": "mg",
  "\u0645\u0644\u063A": "mg",
  "\u0645\u0644\u062C\u0645": "mg",
  ml: "ml",
  "\u0645\u0644": "ml",
  "\u0633\u0645": "ml",
  gm: "gm",
  g: "gm",
  "\u062C\u0645": "gm",
  "\u062C\u0631\u0627\u0645": "gm",
  "\u062C\u0631\u0627": "gm",
  mcg: "mcg",
  "\u0645\u064A\u0643\u0631\u0648\u062C\u0631\u0627\u0645": "mcg",
  "\u0645\u0643\u062C\u0645": "mcg",
  iu: "iu",
  "\u0648\u062D\u062F\u0647": "iu",
  "\u0648\u062D\u062F\u0629": "iu"
};
var PACK_UNIT_WORDS = [
  "tab",
  "tabs",
  "tablet",
  "tablets",
  "cap",
  "caps",
  "capsule",
  "capsules",
  "pcs",
  "piece",
  "pieces",
  "sachet",
  "sachets",
  "amp",
  "amps",
  "ampoule",
  "ampoules",
  "\u0642\u0631\u0635",
  "\u0627\u0642\u0631\u0627\u0635",
  "\u0623\u0642\u0631\u0627\u0635",
  "\u0643\u0628\u0633\u0648\u0644\u0647",
  "\u0643\u0628\u0633\u0648\u0644\u0629",
  "\u0643\u0628\u0633\u0648\u0644",
  "\u0643\u0628\u0633\u0648\u0644\u0627\u062A",
  "\u0643\u064A\u0633",
  "\u0627\u0643\u064A\u0627\u0633",
  "\u0623\u0643\u064A\u0627\u0633",
  "\u0639\u0644\u0628\u0647",
  "\u0639\u0644\u0628\u0629",
  "\u0639\u0644\u0628",
  "\u0634\u0631\u064A\u0637",
  "\u0634\u0631\u0627\u064A\u0637",
  "\u0627\u0645\u0628\u0648\u0644",
  "\u0623\u0645\u0628\u0648\u0644",
  "\u0627\u0645\u0628\u0648\u0644\u0627\u062A"
];
var DOSAGE_FORM_KEYWORDS = [
  [/\b(tab|tabs|tablet|tablets)\b|قرص|اقراص|أقراص|برشام|حبوب|حبه|حبوه/g, "tablet"],
  [/\b(cap|caps|capsule|capsules)\b|كبسول|كبسوله|كبسولة|كبسولات/g, "capsule"],
  [/\b(syrup)\b|شراب/g, "syrup"],
  [/\b(susp|suspension)\b/g, "suspension"],
  [/\b(cream)\b|كريم/g, "cream"],
  [/\b(gel)\b|جل/g, "gel"],
  [/\b(oint|ointment)\b|مرهم/g, "ointment"],
  [/\b(lotion)\b|لوشن/g, "lotion"],
  [/\b(drop|drops)\b|نقط|قطره|قطرة/g, "drops"],
  [/\b(spray)\b|بخاخ|سبراي/g, "spray"],
  [/\b(amp|amps|ampoule|ampoules)\b|امبول|أمبول/g, "ampoule"],
  [/\b(vial)\b/g, "vial"],
  [/\b(syringe|syringes)\b|سرنج|سرنجه|سرنجة/g, "syringe"],
  [/\b(sachet|sachets)\b|كيس|اكياس|أكياس/g, "sachet"],
  [/\b(soap)\b|صابون|صابونه/g, "soap"],
  [/\b(shampoo)\b|شامبو/g, "shampoo"],
  [/\b(suppository|suppositories)\b|لبوس/g, "suppository"]
];
function normalizeBaseText(text6) {
  let result = text6;
  result = convertArabicDigits(result);
  result = unifyArabicLetters(result);
  result = result.toLowerCase();
  result = result.replace(/[.,;:_\-/\\()<>\x5B\x5D{}!؟?"'`~*#+=|]/g, " ");
  result = result.replace(/([a-zA-Zء-ي])([0-9])/g, "$1 $2").replace(/([0-9])([a-zA-Zء-ي])/g, "$1 $2");
  result = result.replace(/\s+/g, " ").trim();
  return result;
}
var SCRIPT_AWARE_RIGHT_BOUNDARY = "(?![a-zA-Z\u0621-\u064A])";
function extractStrengths(normalized) {
  const strengths = [];
  const unitAlternation = Object.keys(UNIT_SYNONYMS).sort((a, b) => b.length - a.length).join("|");
  const rx = new RegExp(`([0-9]+(?:\\.[0-9]+)?)\\s*(${unitAlternation})${SCRIPT_AWARE_RIGHT_BOUNDARY}`, "g");
  let match;
  while ((match = rx.exec(normalized)) !== null) {
    const unit = UNIT_SYNONYMS[match[2]];
    if (unit) strengths.push({ value: Number(match[1]), unit });
  }
  return strengths;
}
function extractPackSizes(normalized) {
  const packs = [];
  const wordAlternation = PACK_UNIT_WORDS.slice().sort((a, b) => b.length - a.length).join("|");
  const rx = new RegExp(`([0-9]+)\\s*(${wordAlternation})${SCRIPT_AWARE_RIGHT_BOUNDARY}`, "g");
  let match;
  while ((match = rx.exec(normalized)) !== null) {
    packs.push({ count: Number(match[1]), unitWord: match[2] });
  }
  return packs;
}
function extractDosageForms(normalized) {
  const forms = /* @__PURE__ */ new Set();
  for (const [pattern, form] of DOSAGE_FORM_KEYWORDS) {
    pattern.lastIndex = 0;
    if (pattern.test(normalized)) forms.add(form);
  }
  return Array.from(forms);
}
function normalizePharmacyText(raw) {
  const normalized = normalizeBaseText(raw);
  return {
    normalized,
    raw,
    strengths: extractStrengths(normalized),
    dosageForms: extractDosageForms(normalized),
    packSizes: extractPackSizes(normalized)
  };
}

// src/lib/salesIntelligence/pharmacyProducts/pharmacyProductResolverV2.ts
var FUZZY_MAX_CONFIDENCE_LEVEL = "weakly_inferred";
function isBasketEligibleProductResolution(candidate) {
  return candidate.confidence === "proven" || candidate.confidence === "strongly_inferred" || candidate.confidence === "weakly_inferred" && candidate.basis === "cross_script_equivalent";
}
function buildPharmacyProductIndex(catalog) {
  const byCode = /* @__PURE__ */ new Map();
  const byNormalizedName = /* @__PURE__ */ new Map();
  for (const product of catalog) {
    byCode.set(product.productCode.trim().toLowerCase(), product);
    for (const normalizedName of product.normalizedNames) {
      const bucket = byNormalizedName.get(normalizedName);
      if (bucket) bucket.push(product);
      else byNormalizedName.set(normalizedName, [product]);
    }
  }
  return { catalog, byCode, byNormalizedName };
}
var CROSS_SCRIPT_SEED = /* @__PURE__ */ new Map([
  ["\u0632\u0648\u0631\u0643\u0627\u0644", "zurcal"],
  ["\u0643\u062A\u0627\u0641\u0644\u0627\u0645", "cataflam"],
  ["\u0643\u0627\u062A\u0641\u0644\u0627\u0645", "cataflam"],
  ["\u0627\u0646\u062A\u064A\u0646\u0627\u0644", "antinal"],
  ["\u0628\u0627\u0646\u0627\u062F\u0648\u0644 \u0627\u0643\u0633\u062A\u0631\u0627", "panadol extra"],
  ["\u0628\u064A\u062F\u0648 \u0643\u0648\u0631\u062A", "pedicort"],
  ["\u0628\u064A\u062F\u0648\u0643\u0648\u0631\u062A", "pedicort"],
  ["\u0628\u064A\u062F\u064A \u0643\u0648\u0631\u062A", "pedicort"],
  ["\u0628\u0627\u0645\u0628\u0631\u0632", "pampers"],
  ["\u0643\u0648\u0631\u064A\u063A\u0627", "corega"],
  ["\u0643\u0648\u0631\u064A\u062C\u0627", "corega"],
  ["\u0643\u0648\u0644\u0634\u064A\u0633\u064A\u0646", "colchicine"],
  ["\u0643\u0648\u0644\u0634\u064A\u0633\u0646", "colchicine"],
  ["\u0641\u0644\u064A\u0643\u0633\u064A\u0644\u0627\u0643\u0633", "flexilax"],
  ["\u0641\u0644\u064A\u0643\u0633 \u0644\u064A\u0643\u0633", "flexilax"],
  ["\u0641\u0644\u064A\u0643\u0633 \u0644\u0627\u064A\u0643\u0633", "flexilax"],
  ["\u062C\u0627\u0633\u062A \u0631\u064A\u062C", "gast reg"],
  ["\u062C\u0627\u0633\u062A \u0631\u064A\u062C \u0627\u0645\u0628\u0648\u0644", "gast reg"],
  ["\u0647\u0627\u064A \u0641\u0631\u064A\u0634", "hyfresh"],
  ["\u0647\u0627\u0649 \u0641\u0631\u064A\u0634", "hyfresh"],
  ["hy fresh", "hyfresh"],
  ["hyfresh", "hyfresh"],
  ["\u0633\u0648\u0644\u0648 \u0641\u0631\u064A\u0634", "solofresh"],
  ["\u0633\u0648\u0644\u0648\u0641\u0631\u064A\u0634", "solofresh"],
  ["\u0643\u0648\u062C\u064A \u0633\u0627\u0646", "koji san"],
  ["\u0645\u064A\u0646\u0648\u0643\u0633\u062F\u064A\u0644", "minoxidil"],
  ["\u0627\u0644\u0645\u064A\u0646\u0648\u0643\u0633\u062F\u064A\u0644", "minoxidil"],
  ["\u0641\u064A\u062A\u0634\u064A", "vichy"],
  ["\u0633\u0646\u062A\u0631\u0645", "centrum"],
  ["\u0627\u0644\u0633\u0646\u062A\u0631\u0645", "centrum"],
  ["\u0641\u0648\u0644\u064A\u0643", "folic"],
  ["\u0646\u064A\u0631\u0648\u0641\u064A\u062A", "neurovit"],
  ["\u0646\u064A\u0648\u0631\u0641\u064A\u062A", "neurovit"],
  ["\u062F\u0648\u0644\u064A\u0628\u0631\u0627\u0646", "doliprane"],
  ["\u062F\u0644\u064A\u0628\u0631\u0627\u0646", "doliprane"],
  ["\u062F\u064A\u0641\u0627\u0631\u0648\u0644", "devarol"],
  ["\u0645\u0627\u0631\u0646\u064A\u0632", "marnys"],
  ["\u0627\u0648\u0631\u0644\u064A", "orly"],
  ["\u0623\u0648\u0631\u0644\u064A", "orly"],
  ["\u062D\u064A\u0627\u0629", "hayah"],
  ["\u062D\u064A\u0627\u0647", "hayah"],
  ["\u062F\u064A\u0631\u0645\u0627 \u0631\u0648\u0644", "derma roller"],
  ["\u0627\u0644\u062F\u064A\u0631\u0645\u0627 \u0631\u0648\u0644", "derma roller"],
  ["\u0644\u0628\u0646 \u0647\u064A\u0631\u0648 \u0628\u064A\u0628\u064A", "hero baby milk"],
  ["\u0647\u064A\u0631\u0648 \u0628\u064A\u0628\u064A", "hero baby"],
  ["\u0646\u064A\u0648\u062A\u0631\u0648\u0646\u064A \u062F\u0641\u0646\u0633", "nutradefense"],
  ["\u0646\u064A\u0648\u062A\u0631\u0627 \u062F\u0641\u0646\u0633", "nutradefense"],
  ["\u0643\u0648\u0644\u0648\u0646\u0627", "colona"],
  ["\u062C\u0627\u0633\u062A\u0631\u0648 \u0628\u064A\u0648\u062A\u064A\u0643", "gastrobiotic"],
  ["\u062C\u0627\u0633\u062A\u0631\u0648\u0628\u064A\u0648\u062A\u0643", "gastrobiotic"],
  // Audited spellings name product families, never a particular strength/pack or a sale.
  ["\u0641\u064A\u0645\u0648 \u062C\u064A\u0633\u0627\u0644", "femogesal"],
  ["\u0645\u0627\u0631\u0643\u0627\u0644", "marcal"],
  ["\u0643\u0631\u0648\u0645\u0627\u0643\u0633", "chromax"],
  ["\u0633\u0628\u0627\u0632\u0645\u0648\u0628\u064A\u0631\u0627\u0644\u062C\u064A\u0646", "spasmopyralgin"],
  ["\u062A\u0648\u0633\u064A\u0633\u062A\u0648\u0628", "tussistop"],
  ["\u0645\u064A\u0644\u0627\u0643\u0631\u064A\u0633\u062A", "melacryst"],
  ["\u0644\u0628\u0646 \u0644\u0627\u0643\u062A\u0648", "lacto"],
  ["\u0641\u0648\u0644\u062A\u0627\u0631\u064A\u0646", "voltaren"],
  ["\u0627\u0644\u062A\u0631\u0645\u0648\u0645\u062A\u0631 \u0627\u0644\u0631\u0642\u0645\u064A", "\u062A\u0631\u0645\u0648\u0645\u062A\u0631 \u062F\u064A\u062C\u064A\u062A\u0627\u0644"]
]);
var CROSS_SCRIPT_VARIANT_WORDS = /* @__PURE__ */ new Map([
  ["\u0641\u0648\u0631\u062A", "forte"],
  ["\u0641\u0648\u0631\u062A\u064A", "forte"]
]);
function confidenceForBasis(basis) {
  switch (basis) {
    case "exact_code":
    case "exact_barcode":
      return "proven";
    case "exact_canonical_name":
      return "strongly_inferred";
    case "approved_alias":
      return "strongly_inferred";
    // gated on human approval already having happened — see productAliasCandidate.ts
    case "cross_script_composite":
      return "strongly_inferred";
    // >=2 explicit seed clues + exact numeric discriminator in canonical name
    case "dominant_name_token_match":
      return "strongly_inferred";
    case "cross_script_equivalent":
      return "weakly_inferred";
    // one seed clue alone is unvetted heuristic evidence
    case "cross_script_equivalent_with_form":
      return "strongly_inferred";
    case "strength_form_token_match":
      return "weakly_inferred";
    case "cautious_fuzzy":
      return FUZZY_MAX_CONFIDENCE_LEVEL;
    case "unresolved":
      return "unknown";
  }
}
function isSafeSelection(candidates) {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  const topLevel = candidates[0].confidence;
  const tiedAtTop = candidates.filter((c) => c.confidence === topLevel);
  return tiedAtTop.length === 1 ? candidates[0] : null;
}
function strengthsCompatible(a, b) {
  if (a.length === 0 || b.length === 0) return true;
  return a.every((sa) => !b.some((sb) => sa.unit === sb.unit) || b.some((sb) => sa.unit === sb.unit && Math.abs(sa.value - sb.value) < 1e-3));
}
function dosageFormsCompatible(a, b) {
  if (a.length === 0 || b.length === 0) return true;
  return a.some((fa) => b.includes(fa));
}
function extractBareNumbers(normalized) {
  const numbers = [];
  const rx = /[0-9]+(?:\.[0-9]+)?/g;
  let match;
  while ((match = rx.exec(normalized)) !== null) numbers.push(Number(match[0]));
  return numbers;
}
function productNumericTokens(product) {
  return [...product.strengths.map((s) => s.value), ...product.packSizes.map((p) => p.count)];
}
function productNameBareNumbers(product) {
  return Array.from(new Set(product.normalizedNames.flatMap((name) => extractBareNumbers(name))));
}
function bareNumbersCompatible(phraseNumbers, product) {
  if (phraseNumbers.length === 0) return true;
  const productNumbers = productNumericTokens(product);
  if (productNumbers.length === 0) return true;
  return phraseNumbers.some((n) => productNumbers.includes(n));
}
function tokenOverlapScore(a, b) {
  const tokensA = new Set(a.split(" ").filter((t) => t.length > 1));
  const tokensB = new Set(b.split(" ").filter((t) => t.length > 1));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let overlap = 0;
  for (const token2 of tokensA) if (tokensB.has(token2)) overlap += 1;
  return overlap / Math.max(tokensA.size, tokensB.size);
}
var NAME_MATCH_STOPWORDS = /* @__PURE__ */ new Set([
  "a",
  "an",
  "the",
  "for",
  "of",
  "with",
  "to",
  "by",
  "and",
  "forwarded",
  "\u0645\u0646",
  "\u0641\u064A",
  "\u0645\u0639",
  "\u0639\u0644\u0649",
  "\u0627\u0644\u064A",
  "\u0627\u0644\u0649",
  "\u0628\u062F\u064A\u0644",
  "\u063A\u0633\u0648\u0644",
  "\u0627\u0644\u063A\u0633\u0648\u0644"
]);
var NAME_QUANTITY_TOKENS = /* @__PURE__ */ new Set([
  "mg",
  "ml",
  "gm",
  "g",
  "mcg",
  "iu",
  "tab",
  "tabs",
  "tablet",
  "tablets",
  "cap",
  "caps",
  "capsule",
  "capsules",
  "pcs",
  "piece",
  "pieces"
]);
function meaningfulNameTokens(normalized) {
  return normalized.split(" ").map((token2) => token2.trim()).filter(
    (token2) => token2.length > 1 && !/^[0-9]+(?:\.[0-9]+)?$/.test(token2) && !NAME_MATCH_STOPWORDS.has(token2) && !NAME_QUANTITY_TOKENS.has(token2)
  );
}
function expandJoinedPhraseTokens(phraseTokens, productTokens) {
  const productSet = new Set(productTokens);
  const expanded = [];
  for (const token2 of phraseTokens) {
    if (productSet.has(token2)) {
      expanded.push(token2);
      continue;
    }
    let split = null;
    for (let i = 0; i < productTokens.length - 1; i += 1) {
      const left = productTokens[i];
      const right = productTokens[i + 1];
      if (left.length < 3 || right.length < 3) continue;
      if (left + right === token2) {
        split = [left, right];
        break;
      }
    }
    if (split) expanded.push(...split);
    else expanded.push(token2);
  }
  return expanded;
}
function dominantNameTokenScore(phraseNormalized, productNormalized) {
  const productTokens = meaningfulNameTokens(productNormalized);
  if (productTokens.length < 3) return 0;
  const phraseTokens = expandJoinedPhraseTokens(
    meaningfulNameTokens(phraseNormalized),
    productTokens
  );
  if (phraseTokens.length < 3) return 0;
  const productSet = new Set(productTokens);
  const phraseUnique = Array.from(new Set(phraseTokens));
  const productUnique = Array.from(new Set(productTokens));
  const matched = phraseUnique.filter((token2) => productSet.has(token2)).length;
  if (matched < 3) return 0;
  const phraseCoverage = matched / phraseUnique.length;
  const productCoverage = matched / productUnique.length;
  if (phraseCoverage < 0.75 || productCoverage < 0.8) return 0;
  return Math.min(phraseCoverage, productCoverage);
}
function resolveProductMention(phrase, index, options = {}) {
  const normalized = normalizePharmacyText(phrase);
  const reasons = [];
  const candidateMap = /* @__PURE__ */ new Map();
  const restrictTo = options.knownCandidateProductIds ? new Set(options.knownCandidateProductIds) : null;
  const allowed = (product) => !restrictTo || restrictTo.has(product.productId);
  function addCandidate(product, basis, score, reason) {
    if (!allowed(product)) return;
    if (basis !== "exact_code") {
      if (!strengthsCompatible(normalized.strengths, product.strengths)) return;
      if (!dosageFormsCompatible(normalized.dosageForms, product.dosageForms)) return;
      if (normalized.packSizes.length && product.packSizes.length && !normalized.packSizes.every((pack) => product.packSizes.some((other) => other.count === pack.count))) return;
      const percentages = (text6) => Array.from(text6.matchAll(/(\d+(?:\.\d+)?)\s*%/g), (match) => Number(match[1]));
      const requested = percentages(normalized.raw);
      const offered = percentages(product.canonicalName);
      if (requested.length && offered.length && !requested.every((value) => offered.includes(value))) return;
    }
    const existing = candidateMap.get(product.productId);
    if (existing && confidenceRank(existing.confidence) >= confidenceRank(confidenceForBasis(basis))) {
      existing.reasons.push(reason);
      return;
    }
    candidateMap.set(product.productId, { product, basis, confidence: confidenceForBasis(basis), score, reasons: [reason] });
  }
  const codeMatch = index.byCode.get(normalized.raw.trim().toLowerCase());
  if (codeMatch) addCandidate(codeMatch, "exact_code", 1, `\u0627\u0644\u0645\u062F\u062E\u0644 \u064A\u0637\u0627\u0628\u0642 \u0643\u0648\u062F \u0627\u0644\u0645\u0646\u062A\u062C ${codeMatch.productCode} \u062A\u0645\u0627\u0645\u064B\u0627`);
  const nameMatches = index.byNormalizedName.get(normalized.normalized) ?? [];
  for (const product of nameMatches) {
    addCandidate(product, "exact_canonical_name", 1, `\u0627\u0644\u0627\u0633\u0645 \u0627\u0644\u0645\u064F\u0637\u0628\u064E\u0651\u0639 "${normalized.normalized}" \u064A\u0637\u0627\u0628\u0642 \u0627\u0633\u0645 \u0627\u0644\u0645\u0646\u062A\u062C \u062A\u0645\u0627\u0645\u064B\u0627`);
  }
  const aliasProductId = options.approvedAliases?.get(normalized.raw.trim().toLowerCase());
  if (aliasProductId) {
    const product = index.catalog.find((p) => p.productId === aliasProductId);
    if (product) addCandidate(product, "approved_alias", 0.9, `\u0645\u0631\u0627\u062F\u0641 \u0645\u0639\u062A\u0645\u062F \u064A\u0634\u064A\u0631 \u0625\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0645\u0646\u062A\u062C`);
  }
  const phraseBareNumbers = extractBareNumbers(normalized.normalized);
  const seed = options.crossScriptSeed ?? CROSS_SCRIPT_SEED;
  const crossScriptCluesByProduct = /* @__PURE__ */ new Map();
  for (const [arabicKey, latinToken] of seed) {
    if (!normalized.normalized.includes(arabicKey) && !normalized.raw.includes(arabicKey)) continue;
    const latinNormalized = normalizePharmacyText(latinToken).normalized;
    const sameTokenProducts = [];
    for (const [candidateNormalizedName, products] of index.byNormalizedName) {
      if (candidateNormalizedName.includes(latinNormalized)) sameTokenProducts.push(...products);
    }
    const formCompatible = sameTokenProducts.filter(
      (product) => strengthsCompatible(normalized.strengths, product.strengths) && dosageFormsCompatible(normalized.dosageForms, product.dosageForms) && bareNumbersCompatible(phraseBareNumbers, product)
    );
    const spokenVariants = Array.from(CROSS_SCRIPT_VARIANT_WORDS).filter(([arabic]) => new RegExp(`(?:^|\\s)${arabic}(?:\\s|$)`, "u").test(normalized.normalized)).map(([, latin]) => latin);
    const variantCompatible = formCompatible.filter((product) => spokenVariants.every((latin) => product.normalizedNames.some((name) => name.split(" ").includes(latin))));
    const compatible = variantCompatible.length > 0 ? variantCompatible : formCompatible;
    const disambiguatedByForm = normalized.dosageForms.length > 0 && sameTokenProducts.length > 1 && formCompatible.length === 1;
    for (const product of compatible) {
      const clues = crossScriptCluesByProduct.get(product.productId) ?? /* @__PURE__ */ new Set();
      clues.add(arabicKey);
      crossScriptCluesByProduct.set(product.productId, clues);
      if (disambiguatedByForm) {
        addCandidate(
          product,
          "cross_script_equivalent_with_form",
          0.75,
          `"${arabicKey}" \u0645\u0631\u062A\u0628\u0637 \u0628\u0640 "${latinToken}" \u0648\u062A\u0645 \u062A\u0631\u062C\u064A\u062D\u0647 \u0628\u0623\u0645\u0627\u0646 \u0639\u0628\u0631 \u0627\u0644\u0634\u0643\u0644 \u0627\u0644\u0635\u064A\u062F\u0644\u0627\u0646\u064A \u0627\u0644\u0635\u0631\u064A\u062D \u0641\u064A \u0627\u0644\u062C\u0645\u0644\u0629 (${normalized.dosageForms.join(", ")}) \u0645\u0646 \u0628\u064A\u0646 ${sameTokenProducts.length} \u0623\u0634\u0643\u0627\u0644 \u0644\u0646\u0641\u0633 \u0627\u0644\u0639\u0644\u0627\u0645\u0629`
        );
      } else {
        addCandidate(product, "cross_script_equivalent", 0.6, `"${arabicKey}" \u0645\u0631\u062A\u0628\u0637 \u0641\u064A \u062C\u062F\u0648\u0644 \u0627\u0644\u0645\u0631\u0627\u062F\u0641\u0627\u062A \u0627\u0644\u0644\u063A\u0648\u064A\u0629 \u0628\u0640 "${latinToken}"`);
      }
    }
  }
  if (phraseBareNumbers.length > 0) {
    for (const [productId, clues] of crossScriptCluesByProduct) {
      if (clues.size < 2) continue;
      const product = index.catalog.find((candidate) => candidate.productId === productId);
      if (!product) continue;
      const canonicalBareNumbers = productNameBareNumbers(product);
      const matchingNumbers = phraseBareNumbers.filter((value) => canonicalBareNumbers.includes(value));
      if (matchingNumbers.length === 0) continue;
      addCandidate(
        product,
        "cross_script_composite",
        0.88,
        `\u0623\u062F\u0644\u0629 \u0644\u063A\u0648\u064A\u0629 \u0645\u0633\u062A\u0642\u0644\u0629 (${Array.from(clues).join(" + ")}) \u0645\u0639 \u0631\u0642\u0645 \u0645\u0637\u0627\u0628\u0642 \u0644\u0644\u0627\u0633\u0645 \u0627\u0644\u0642\u064A\u0627\u0633\u064A (${matchingNumbers.join(", ")})`
      );
    }
  }
  for (const product of index.catalog) {
    if (!allowed(product)) continue;
    if (!strengthsCompatible(normalized.strengths, product.strengths)) continue;
    if (!dosageFormsCompatible(normalized.dosageForms, product.dosageForms)) continue;
    if (!bareNumbersCompatible(phraseBareNumbers, product)) continue;
    const score = Math.max(
      0,
      ...product.normalizedNames.map((name) => dominantNameTokenScore(normalized.normalized, name))
    );
    if (score >= 0.75) {
      addCandidate(
        product,
        "dominant_name_token_match",
        score,
        `\u062A\u063A\u0637\u064A\u0629 \u0642\u0648\u064A\u0629 \u0644\u0627\u0633\u0645 \u0627\u0644\u0645\u0646\u062A\u062C (${(score * 100).toFixed(0)}%) \u0645\u0639 \u062A\u0648\u0627\u0641\u0642 \u0627\u0644\u0634\u0643\u0644/\u0627\u0644\u0642\u0648\u0629/\u0627\u0644\u0623\u0631\u0642\u0627\u0645`
      );
    }
  }
  if (normalized.strengths.length > 0 || normalized.dosageForms.length > 0 || phraseBareNumbers.length > 0) {
    const phraseTokens = normalized.normalized.split(" ").filter((t) => t.length > 2 && !/^[0-9.]+$/.test(t));
    for (const product of index.catalog) {
      if (!allowed(product)) continue;
      if (candidateMap.has(product.productId)) continue;
      const sharesToken = product.normalizedNames.some((n) => phraseTokens.some((t) => n.includes(t)));
      if (!sharesToken) continue;
      if (!strengthsCompatible(normalized.strengths, product.strengths)) continue;
      if (!dosageFormsCompatible(normalized.dosageForms, product.dosageForms)) continue;
      if (!bareNumbersCompatible(phraseBareNumbers, product)) continue;
      addCandidate(product, "strength_form_token_match", 0.5, "\u062A\u0637\u0627\u0628\u0642 \u0641\u064A \u0627\u0644\u0642\u0648\u0629/\u0627\u0644\u0634\u0643\u0644 \u0627\u0644\u0635\u064A\u062F\u0644\u0627\u0646\u064A/\u0627\u0644\u0631\u0642\u0645 \u0645\u0639 \u0631\u0645\u0632 \u0645\u0634\u062A\u0631\u0643 \u0641\u064A \u0627\u0644\u0627\u0633\u0645");
    }
  }
  if (candidateMap.size === 0) {
    for (const product of index.catalog) {
      if (!allowed(product)) continue;
      if (!strengthsCompatible(normalized.strengths, product.strengths)) continue;
      if (!dosageFormsCompatible(normalized.dosageForms, product.dosageForms)) continue;
      if (!bareNumbersCompatible(phraseBareNumbers, product)) continue;
      const bestOverlap = Math.max(0, ...product.normalizedNames.map((n) => tokenOverlapScore(normalized.normalized, n)));
      if (bestOverlap >= 0.4) {
        addCandidate(product, "cautious_fuzzy", bestOverlap, `\u062A\u062F\u0627\u062E\u0644 \u062C\u0632\u0626\u064A \u0641\u064A \u0627\u0644\u0643\u0644\u0645\u0627\u062A (\u0646\u0633\u0628\u0629 ${(bestOverlap * 100).toFixed(0)}%)`);
      }
    }
  }
  const candidates = Array.from(candidateMap.values()).sort(
    (a, b) => confidenceRank(b.confidence) - confidenceRank(a.confidence) || b.score - a.score
  );
  if (candidates.length === 0) reasons.push("unresolved: \u0644\u0627 \u064A\u0648\u062C\u062F \u0623\u064A \u0645\u0631\u0634\u062D \u0645\u0646 \u0623\u064A \u0645\u0633\u062A\u0648\u0649 \u0641\u064A \u0627\u0644\u062A\u0633\u0644\u0633\u0644 \u0627\u0644\u0647\u0631\u0645\u064A");
  const selected2 = isSafeSelection(candidates);
  const ambiguous = candidates.length > 1 && !selected2;
  if (ambiguous) reasons.push(`ambiguous: ${candidates.length} \u0645\u0631\u0634\u062D\u064A\u0646 \u0628\u062F\u0648\u0646 \u062A\u0631\u062C\u064A\u062D \u0622\u0645\u0646`);
  return { phrase, normalized, candidates, selected: selected2, ambiguous, reasons };
}
function confidenceRank(level) {
  switch (level) {
    case "proven":
      return 3;
    case "strongly_inferred":
      return 2;
    case "weakly_inferred":
      return 1;
    case "unknown":
      return 0;
  }
}

// src/lib/salesIntelligence/caseBasketEngine.ts
var FINAL_BASKET_SUMMARY_MARKER_RX = /تأمر\s*ب|إجمالي\s*الحساب|هل\s*الطلب\s*كده\s*كامل|حضرتك\s*تأمر/i;
var NATURAL_FINAL_RECAP_RX = /^(?:يعني\s*)?(?:كدا|كده)\s+.*(?:\d+\s*(?:علب|علبة|علبه|شريط|شراب|عبوة|عبوه|كيس|حبة|حبه|نوع)|علبتين|شريطين|عبوتين|كيسين|حبتين)/i;
var STAFF_FINAL_CONFIRMATION_RX = /تم\s*تأكيد\s*الطلب|تم\s*تسجيل(?:\s*طلبك)?|تسجيل\s*طلبك|جاري\s*(?:التجهيز|الإرسال|الارسال)|الطلب\s*اتأكد|^\s*(?:تم\s*(?:الإرسال|الارسال)|بعت(?:ه|ها|هم)\s*لحضرتك)/i;
var COMPACT_TOTAL_ACCEPTANCE_RX = /^(?:حاضر|تمام|ماشي|اوك|اوكي|أوكي|ايوه|ايوا|أيوه)(?:\s+يا\s*(?:دكتور|فندم))?[.!، ]*$/i;
var CUSTOMER_BASKET_CONFIRMATION_RX = /^(?:ايوا|ايوه|اه|آه)?\s*كده\s*تمام[!.، ]*$|^لا\s*كده\s*تمام[!.، ]*$|^شكرا?ً?\s*(?:يا\s*فندم\s*)?كده\s*تمام[!.، ]*$|^(?:ايوا|ايوه|اه|آه)\s*تمام[!.، ]*$/i;
var MODIFICATION_ADD_RX = /زود(?:ي)?|ضيف(?:ي)?\s|كمان\s*عايز|كمان\s*حاجة|نسيت/i;
var MODIFICATION_REMOVE_RX = /شيل(?:ي)?\s|الغ[يى](?:ي)?\s*(?!.*كل)/i;
var MODIFICATION_QTY_CHANGE_RX = /خليه?م?\s*(\d+|اتنين|تلات[ةه]?|أربع[ةه]?|خمس[ةه]?)\s*بدل\s*(\d+|اتنين|تلات[ةه]?|أربع[ةه]?|خمس[ةه]?)/i;
var SUBSTITUTION_MARKER_RX = /بدل(?:ها|منها|ه)?\s/i;
var WHOLE_BASKET_REJECTION_RX = /مش\s*عايز\s*(?:ده|حاجه|أي\s*حاجه|الطلب)(?:\s*خالص)?|الغ[يى]\s*كل\s*حاجة|كنسل\s*الطلب/i;
var QUANTITY_UNIT_ITEM_RX = /(\d+|واحد[ةه]?|اتنين|تلات[ةه]?|أربع[ةه]?|خمس[ةه]?)\s*(علبة|علب|حبة|حبوب|شريط|عبوة|قطعة|كيس)\s+([^\n,،]+)/gi;
var ANNOUNCED_TOTAL_RX = /(?:كده\s*)?(?:إجمالي\s*الحساب|الحساب\s*كل?ه|الإجمالي|المجموع|الحساب)\s*(?:كده\s*)?(\d+(?:\.\d+)?)\s*(?:جنيه|جنيها|ج\.?م\.?)?/i;
var COMPACT_ANNOUNCED_TOTAL_RX = /^\s*(\d+(?:\.\d+)?)\s*(?:جنيه|جنيها|ج(?:\.?م\.?)?)\s*(?:بالتوصيل\s*)?(?:ان\s*شاء\s*الله)?[.!، ]*$/i;
var ARABIC_NUMBER_WORDS = {
  \u0648\u0627\u062D\u062F: 1,
  \u0648\u0627\u062D\u062F\u0647: 1,
  \u0648\u0627\u062D\u062F\u0629: 1,
  \u0627\u062A\u0646\u064A\u0646: 2,
  \u062A\u0644\u0627\u062A\u0647: 3,
  \u062A\u0644\u0627\u062A\u0629: 3,
  \u0627\u0631\u0628\u0639\u0629: 4,
  \u0623\u0631\u0628\u0639\u0629: 4,
  \u062E\u0645\u0633\u0629: 5
};
function parseNumberToken(token2) {
  if (/^\d+$/.test(token2)) return Number(token2);
  return ARABIC_NUMBER_WORDS[token2.trim()] ?? null;
}
function normalizeProductKey(name) {
  return name.trim().toLowerCase().replace(/[أإآ]/g, "\u0627").replace(/ى/g, "\u064A").replace(/ة/g, "\u0647").replace(/\s+/g, " ");
}
var ADDITIVE_CONNECTOR_RX = /^\s*(?:(?:و|وكمان|كمان|وبرضه|برضه|برضو|وأيضا|وايضا|أيضا|ايضا)(?=\s)\s*)+/i;
var GREETING_LEAD_RX = /^\s*(?:(?:(?:ال)?سلام\s*عليكم(?:\s*ورحمة\s*الله(?:\s*وبركاته)?)?|صباح\s*الخير|مساء\s*الخير|أهلا|اهلا)(?=[\s،,!]|$)[\s،,!]*)+/i;
var LEAD_DISCOURSE_RX = /^\s*(?:(?:تمام|ماشي|اوك|ok|خلاص|طيب|ايوه|ايوا|اه|آه|بالمناسبة|على\s*فكرة)(?=[\s،,])[\s،,]*)+/i;
var TRAILING_ADDITIVE_RX = /\s+(?:كمان|برضه|برضو|أيضا|ايضا)\s*$/i;
var CONTACT_DETAIL_TAIL_RX = /[،,]\s*(?:رقم\s*(?:تليفوني|موبايلي|الهاتف|التليفون)|(?:تليفوني|موبايلي))\s*[:：-]?\s*[+0-9٠-٩()\s-]{7,}$/u;
function stripRequestPrefix(text6) {
  return text6.replace(GREETING_LEAD_RX, "").replace(LEAD_DISCOURSE_RX, "").replace(ADDITIVE_CONNECTOR_RX, "").replace(/^\s*(?:(?:معلش|طب|انا|أنا|كنت)\s+)*و?(?:عايز[هة]?|عاوز[هة]?|محتاج[هة]?|ممكن|هات[ي]?|ابعت(?:لي|يلي)?)\s*/i, "").replace(ADDITIVE_CONNECTOR_RX, "").replace(TRAILING_ADDITIVE_RX, "").trim().replace(/^[,،]+|[,،]+$/g, "").trim();
}
var NON_PRODUCT_PHRASE_RX = /^(?:مش|لا|لأ|اه|آه|تمام|حاجة|حاجه|ده|دي|دا|دول|منه|منها|بس)?$/;
var GENERIC_DEICTIC_PRODUCT_PHRASE_RX = /^(?:(?:العلب[هة]|العبو[هة]|الشريط|الصنف)\s*(?:دي|ده|دا)|(?:الحاجات|الحاجه|الحاجة|الأشياء|الاشياء)\s*(?:دي|دول|ده|دا)?|(?:دول|دي|ده|دا)(?:\s*كلهم)?|اللي\s*(?:في|ف)\s*(?:الصوره|الصورة|الصور|الفويس|الصوت)|اللي\s*(?:بعت(?:ه|ها|هم)|مبعت(?:ه|ها|هم)))$/i;
var NON_IDENTIFYING_RECAP_ITEM_RX = /مع\s+\d+\s+نوع|اللي\s+الدكتور|في\s+(?:الريكورد|الفويس|الصوت)/i;
function isGenericDeicticProductPhrase(value) {
  const phrase = String(value || "").trim();
  const quantityOnly = /^(?:و\s*)?(?:(?:منهم|منه|منها)\s+)?(?:شريطين|علبتين|عبوتين|شريط|علب[ةه]|عبو[ةه])(?:\s*(?:و\s*)?(?:شريط|علب[ةه]|عبو[ةه]))?$/i;
  const colourOnly = /^(?:(?:كلها|كله|العلب[ةه])\s+)?لون(?:ها|ه)?\s+\S+$/i;
  const numberOnly = /^(?:\d+|واحد[ةه]?|اتنين|تلات[ةه]?|أربع[ةه]?|خمس[ةه]?)(?:\s+(?:بس|فقط))?[.!\s]*$/i;
  const ageOnly = /^(?:(?:من\s+)?[0-9٠-٩]+(?:\s*(?:-|–|إلى|الى)\s*[0-9٠-٩]+)?\s*(?:شهور|أشهر|اشهر|شهر|سنوات|سنين|سن[ةه])|شهرين|سنتين)[.!\s]*$/u;
  const qualityOnly = /^(?:نوع|حاج[ةه])\s+(?:حلو|كويس|مريح|مناسب)(?:[ةه])?(?:\s+(?:له|لها|لي|للطفل))?$/u;
  const orderedReference = /^(?:نوع\s+)?(?:الدواء|الدوا|المضاد(?:\s+الحيوي)?|الصنف|المنتج)\s+(?:الأولاني|الاولاني|الأول|الاول|التاني|الثاني|ده|دي|دا)(?:\s+(?:ده|دي|دا))?$/u;
  return GENERIC_DEICTIC_PRODUCT_PHRASE_RX.test(phrase) || quantityOnly.test(phrase) || numberOnly.test(phrase) || colourOnly.test(phrase) || ageOnly.test(phrase) || qualityOnly.test(phrase) || orderedReference.test(phrase);
}
var EXPLICIT_REQUEST_VERB_RX = /(?<![\p{L}\p{N}])و?(?:عايز[هة]?|عاوز[هة]?|محتاج[هة]?|هات(?:ي|لي)?|ابعت(?:لي|يلي)?)(?![\p{L}\p{N}])/u;
var ONLY_THIS_RX = /(?<![\p{L}\p{N}])(?:بس|فقط)[.!، ]*$/u;
var INFO_QUESTION_LEAD_RX = /^(?:اعرف|أعرف|اسأل|أسأل|استفسر|أستفسر|افهم|أفهم|اشوف|أشوف|اتأكد|أتأكد)(?=\s|$)/;
var POLITENESS_RX = /(?<![\p{L}\p{N}])(?:لو\s*سمحت|من\s*فضلك|يا\s*(?:دكتور[ةه]?|فندم)|بعد\s*اذنك|بعد\s*إذنك)(?![\p{L}\p{N}])/giu;
function explicitRequestProductPhrases(text6) {
  const phrase = stripRequestPrefix(text6.replace(/<[^<>]*omitted>/gi, "").replace(POLITENESS_RX, " ")).replace(CONTACT_DETAIL_TAIL_RX, "").replace(/[؟?!.]+$/g, "").replace(/\s+/g, " ").trim();
  if (!phrase || /[؟?]/.test(text6) || INFO_QUESTION_LEAD_RX.test(phrase)) return [];
  const parts = phrase.split(/\s+و\s+|\s+و(?=(?:ال)?(?:مياه|ماي[ةه]|سرنج[ةه]|علب[ةه]|شريط|قطر[ةه]|فيتامين)(?:\s|$))|\s*[،,+]\s*/u).map((part) => stripRequestPrefix(part).trim()).filter((part) => part.length >= 2);
  return parts.filter((part) => part.split(/\s+/).length <= 4 && !NON_PRODUCT_PHRASE_RX.test(part) && !isGenericDeicticProductPhrase(part));
}
function explicitStaffOfferProductNames(text6) {
  const visible = text6.replace(/<[^<>]*omitted>/gi, "").trim();
  if (/[؟?]/u.test(visible) || /المندوب|التوصيل|دليفري|صيدلي[ةه]|صيدليات|مخزن/u.test(visible)) return [];
  const offer = visible.match(/(?:هبعت|هجيب|أرشح|ارشح)(?:لك|لحضرتك)?\s+(?:لحضرتك\s+)?([^\n]+)/u);
  const available = visible.match(/^(?:موجود[ةه]?|متوفر[ةه]?)\s+([^\n]+)/u);
  const formReply = visible.match(/^(?:في|فيه)\s+([^\n]+)/u);
  const phrase = (offer?.[1] || available?.[1] || formReply?.[1] || "").replace(POLITENESS_RX, " ").replace(/\s+ان\s*شاء\s*الله.*$/u, "").trim();
  if (!phrase) return [];
  const form = /(?:شراب|اقراص|أقراص|كبسولات|كريم|مرهم|نقط|قطر[ةه]|لبوس|امبول|أمبول)(?![\p{L}])/u;
  const result = [];
  for (const part of phrase.split(/\s+و(?=[\p{L}])/u)) {
    const named = part.trim().replace(/^(?:علب[ةه]|شريط|عبو[ةه])\s+/u, "").replace(/\s+ل(?:لكح[ةه]|لسخوني[ةه]|لهمدان).*$/u, "").trim();
    if (!named || named.split(/\s+/u).length > 4 || isGenericDeicticProductPhrase(named) || /^(?:اه|ايوه|تمام|حاضر|عندنا|عندي|ان شاء الله|حاليا|حاليًا|دلوقتي|دلوقت|النهارده|النهاردة|بكرا|الصنف|المنتج|الدواء|العلاج|له|لها|منه|منها|كلهم)$/u.test(named) || /^(?:في|على|عند|من)\s/u.test(named)) continue;
    if (formReply && !form.test(named)) continue;
    if (offer && !form.test(named) && !/^(?:علب[ةه]|شريط|عبو[ةه])\s/u.test(part.trim())) continue;
    result.push(named);
  }
  return [...new Set(result)];
}
var QUANTITY_REVISION_RX = /^(?:(?:لا|لأ|طيب|خلاص)[،,\s]+)?(?:خلي(?:ه|ها|هم|هملي|هولي|هالي)|نزل(?:ه|ها|هم))\s+(?:ل)?(?:(\d+|واحد[ةه]?|اتنين|تلات[ةه]?|أربع[ةه]?|خمس[ةه]?)\s*(?:علب[ةه]?|علب|شريط|عبو[ةه]|قطع[ةه]|حب[ةه])?|(?:علب[ةه]|شريط|عبو[ةه]|قطع[ةه]|حب[ةه])\s*(واحد[ةه]?|اتنين|\d+)|(علبتين|شريطين|عبوتين|حبتين))\s*(?:بس|فقط)?[.!، ]*$/i;
function parseQuantityRevision(text6) {
  const match = text6.trim().match(QUANTITY_REVISION_RX);
  if (!match) return null;
  if (match[3]) return 2;
  return parseNumberToken(match[1] ?? match[2] ?? "");
}
function assessment(level, score, ruleId, evidence) {
  return { level, score, ruleIds: [ruleId], evidence };
}
function refFor(message2, description) {
  return {
    sourceTable: "whatsapp_review_sources",
    sourceId: "",
    messageIds: [message2.id],
    description
  };
}
var NATURAL_UNIT_ITEM_RX = /(علبتين|علبة|علبه|شريطين|شريط|عبوتين|عبوة|عبوه|كيسين|كيس|حبتين|حبة|حبه)\s+(.+?)(?=(?:\s+(?:و\s*|مع\s+)(?:علبتين|علبة|علبه|شريطين|شريط|عبوتين|عبوة|عبوه|كيسين|كيس|حبتين|حبة|حبه)\s+)|[,،]|$)/gi;
var NATURAL_UNIT_QTY = {
  \u0639\u0644\u0628\u062A\u064A\u0646: { quantity: 2, unit: "\u0639\u0644\u0628\u0629" },
  \u0639\u0644\u0628\u0629: { quantity: 1, unit: "\u0639\u0644\u0628\u0629" },
  \u0639\u0644\u0628\u0647: { quantity: 1, unit: "\u0639\u0644\u0628\u0629" },
  \u0634\u0631\u064A\u0637\u064A\u0646: { quantity: 2, unit: "\u0634\u0631\u064A\u0637" },
  \u0634\u0631\u064A\u0637: { quantity: 1, unit: "\u0634\u0631\u064A\u0637" },
  \u0639\u0628\u0648\u062A\u064A\u0646: { quantity: 2, unit: "\u0639\u0628\u0648\u0629" },
  \u0639\u0628\u0648\u0629: { quantity: 1, unit: "\u0639\u0628\u0648\u0629" },
  \u0639\u0628\u0648\u0647: { quantity: 1, unit: "\u0639\u0628\u0648\u0629" },
  \u0643\u064A\u0633\u064A\u0646: { quantity: 2, unit: "\u0643\u064A\u0633" },
  \u0643\u064A\u0633: { quantity: 1, unit: "\u0643\u064A\u0633" },
  \u062D\u0628\u062A\u064A\u0646: { quantity: 2, unit: "\u062D\u0628\u0629" },
  \u062D\u0628\u0629: { quantity: 1, unit: "\u062D\u0628\u0629" },
  \u062D\u0628\u0647: { quantity: 1, unit: "\u062D\u0628\u0629" }
};
var UNNAMED_QUANTITY_TAIL_RX = /^(?:واحد[ةه]?\s*)?(?:\d+\s*(?:قرص|أقراص|اقراص|كبسول[ةه]?))?[.؟?!\s]*$/u;
var NATURAL_UNIT_TAIL_RX = /(علبتين|علبة|علبه|شريطين|شريط|عبوتين|عبوة|عبوه|كيسين|كيس|حبتين|حبة|حبه)((?:\s+واحد[ةه]?)?(?:\s+\d+\s*(?:قرص|أقراص|اقراص|كبسول[ةه]?))?)\s*[.!؟?]*\s*$/u;
function productNamedInAvailabilityQuestion(text6) {
  const named = text6.match(/(?:عندكم|متوفر)\s+([^؟?]+)[؟?]/u);
  return named ? named[1].trim() : null;
}
var PRICE_INQUIRY_RX = /بكام|عامل\s*كام|سعر(?:ه|ها)?|كام\s*(?:جنيه|العلبة|العلبه)|فيها\s*كام/i;
var STAFF_RECAP_CONTEXT_RX = /يعني\s*(?:كدا|كده|حضرتك)|حضرتك\s*محتاج|تكرر|كرر|تأمر|تحت\s*امر/i;
function extractNaturalUnitItems(message2) {
  if (!message2.isMeaningful) return [];
  if (message2.role === "customer" && PRICE_INQUIRY_RX.test(message2.text)) return [];
  if (message2.role === "staff" && !STAFF_RECAP_CONTEXT_RX.test(message2.text)) return [];
  const items = [];
  for (const match of message2.text.matchAll(NATURAL_UNIT_ITEM_RX)) {
    const quantityInfo = NATURAL_UNIT_QTY[match[1]];
    if (!quantityInfo) continue;
    let productNameRaw = match[2].trim().replace(POLITENESS_RX, " ").replace(/^واحد[ةه]?\s+/i, "").replace(/^(?:من\s+فضلك|لو\s*سمحت|ان\s*شاء\s*الله)\s*/i, "").replace(/\s+(?:صح|مظبوط|ان\s*شاء\s*الله)\??$/i, "").trim();
    if (UNNAMED_QUANTITY_TAIL_RX.test(productNameRaw)) {
      const named = productNamedInAvailabilityQuestion(message2.text.slice(0, match.index));
      if (!named) continue;
      productNameRaw = named;
    }
    if (!productNameRaw || productNameRaw.length < 2 || PRICE_INQUIRY_RX.test(productNameRaw) || NON_PRODUCT_PHRASE_RX.test(productNameRaw) || isGenericDeicticProductPhrase(productNameRaw) || NON_IDENTIFYING_RECAP_ITEM_RX.test(productNameRaw)) continue;
    items.push({
      productNameRaw,
      productId: null,
      quantity: quantityInfo.quantity,
      unit: quantityInfo.unit,
      sourceMessageId: message2.id,
      confidence: assessment("strongly_inferred", 0.8, "basket.item.natural_arabic_unit_form", [
        refFor(message2, `\u0635\u064A\u0627\u063A\u0629 \u0637\u0644\u0628 \u0639\u0631\u0628\u064A\u0629 \u0637\u0628\u064A\u0639\u064A\u0629 \u0628\u0643\u0645\u064A\u0629 \u0636\u0645\u0646\u064A\u0629/\u0645\u062B\u0646\u0649: "${match[0].trim()}".`)
      ]),
      resolutionStatus: "proven"
    });
  }
  if (!items.length && message2.role === "customer") {
    const tail = message2.text.match(NATURAL_UNIT_TAIL_RX);
    const quantityInfo = tail ? NATURAL_UNIT_QTY[tail[1]] : void 0;
    const named = tail && tail.index != null ? productNamedInAvailabilityQuestion(message2.text.slice(0, tail.index)) : null;
    if (tail && quantityInfo && named && named.length >= 2 && !NON_PRODUCT_PHRASE_RX.test(named) && !isGenericDeicticProductPhrase(named)) {
      items.push({
        productNameRaw: named,
        productId: null,
        quantity: quantityInfo.quantity,
        unit: quantityInfo.unit,
        sourceMessageId: message2.id,
        confidence: assessment("strongly_inferred", 0.8, "basket.item.natural_arabic_unit_form", [
          refFor(message2, `\u0635\u064A\u0627\u063A\u0629 \u0637\u0644\u0628 \u0639\u0631\u0628\u064A\u0629 \u0637\u0628\u064A\u0639\u064A\u0629 \u0628\u0643\u0645\u064A\u0629 \u0636\u0645\u0646\u064A\u0629/\u0645\u062B\u0646\u0649: "${tail[0].trim()}".`)
        ]),
        resolutionStatus: "proven"
      });
    }
  }
  return items;
}
function parseSummaryItems(message2) {
  const items = [];
  const matches = message2.text.matchAll(QUANTITY_UNIT_ITEM_RX);
  for (const m of matches) {
    const quantity = parseNumberToken(m[1]);
    const unit = m[2];
    const productNameRaw = m[3].trim();
    if (!productNameRaw || NON_PRODUCT_PHRASE_RX.test(productNameRaw) || isGenericDeicticProductPhrase(productNameRaw) || NON_IDENTIFYING_RECAP_ITEM_RX.test(productNameRaw)) continue;
    items.push({
      productNameRaw,
      productId: null,
      quantity,
      unit,
      sourceMessageId: message2.id,
      confidence: assessment("strongly_inferred", 0.8, "basket.item.parsed_from_staff_summary", [
        refFor(message2, `\u0628\u0646\u062F \u0645\u0646 \u0645\u0644\u062E\u0635 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0646\u0647\u0627\u0626\u064A: "${m[0].trim()}".`)
      ]),
      resolutionStatus: "proven"
    });
  }
  const explicitKeys = new Set(items.map((item) => normalizeProductKey(item.productNameRaw)));
  for (const natural of extractNaturalUnitItems(message2)) {
    const key = normalizeProductKey(natural.productNameRaw);
    if (!key || explicitKeys.has(key)) continue;
    items.push(natural);
  }
  return items;
}
var MEDIA_MARKER_RX = /<[^<>]*(?:omitted|message)>/giu;
var NON_PRODUCT_TOPIC_RX = /(?:^|\s)(?:ب|و)?(?:ال)?(?:رقم|حساب|احاسب|أحاسب|فودافون|انستا|انستاباي|اوردر|أوردر|روشت[ةه]|رشت[ةه]|عنوان|دليفري|مندوب)(?=\s|$)|(?:^|\s)سعر(?:ه|ها|هم)?(?=\s|$)|بعتذر|معذر[ةه]|غير\s*متوفر|مش\s+فاكر[ةه]?\s+(?:ال)?اسم/u;
var MONEY_ONLY_RX = /^[0-9٠-٩]+(?:[.,][0-9٠-٩]+)?\s*(?:ج|جنيه|جنية|ج\.م|egp|le)?\.?$/iu;
var SCHEDULE_ONLY_RX = /^(?:بعد|قبل)\s+(?:ال)?(?:فطار|اكل|أكل|غدا|غداء|عشا|عشاء|نوم)(?:\s|$)/u;
var NON_PURCHASE_VERB_RX = /^(?:مش\s+(?:عايز|عاوز|محتاج)[هة]?|اغير|أغير|ابدل|أبدل|ارجع|أرجع|استرجع|اعرف|أعرف|اسال|اسأل|احجز|استفسر|أستفسر)(?=\s|$)/u;
var FILLER_TOKENS = new Set(
  "\u0645\u0646 \u062F\u0647 \u062F\u0627 \u062F\u064A \u062F\u0648\u0644 \u0647\u0648 \u0647\u064A \u0647\u0645 \u0648 \u0648\u0644\u0627 \u0627\u0648 \u0643\u0627\u0645 \u0628\u0643\u0627\u0645 \u0645\u0648\u062C\u0648\u062F \u0645\u0648\u062C\u0648\u062F\u0647 \u0645\u062A\u0648\u0641\u0631 \u0645\u062A\u0648\u0641\u0631\u0647 \u0632\u064A \u0632\u064A\u0647 \u0632\u064A\u0647\u0627 \u0632\u064A\u0647\u0645 \u0628\u0627\u0644\u0638\u0628\u0637 \u0628\u0627\u0644\u0636\u0628\u0637 \u0628\u0633 \u0641\u0642\u0637 \u0643\u0645\u0627\u0646 \u0628\u0631\u0636\u0647 \u0628\u0631\u0636\u0648 \u0627\u0646\u0627 \u0627\u062D\u0646\u0627 \u0639\u0627\u064A\u0632 \u0639\u0627\u064A\u0632\u0647 \u0639\u0627\u0648\u0632 \u0639\u0627\u0648\u0632\u0647 \u0645\u062D\u062A\u0627\u062C \u0645\u062D\u062A\u0627\u062C\u0647 \u0643\u0646\u062A \u0647\u0627\u062A \u0647\u0627\u062A\u064A \u0627\u0628\u0639\u062A \u0627\u0628\u0639\u062A\u0644\u064A \u0645\u0645\u0643\u0646 \u0644\u0648 \u0633\u0645\u062D\u062A \u0628\u0639\u062F \u0627\u0630\u0646 \u0627\u0630\u0646\u0643 \u062D\u0636\u0631\u062A\u0643 \u064A\u0627 \u0641\u0646\u062F\u0645 \u064A\u0641\u0646\u062F\u0645 \u062F\u0643\u062A\u0648\u0631 \u062F\u0643\u062A\u0648\u0631\u0647 \u0627\u0646 \u0634\u0627\u0621 \u0627\u0644\u0644\u0647 \u062F\u0644\u0648\u0642\u062A \u062F\u0644\u0648\u0642\u062A\u064A \u0627\u0644\u0646\u0647\u0627\u0631\u062F\u0647 \u0628\u0643\u0631\u0647 \u0628\u0643\u0631\u0627 \u0643\u062F\u0647 \u0643\u062F\u0627 \u062A\u0645\u0627\u0645 \u0645\u0627\u0634\u064A \u0637\u064A\u0628 \u0637\u0628 \u0627\u0647 \u0627\u064A\u0648\u0647 \u0627\u064A\u0648\u0627 \u0644\u0627 \u0645\u0634 \u0646\u0648\u0639 \u0627\u0644\u0646\u0648\u0639 \u0627\u0644\u0627\u0648\u0644 \u0627\u0648\u0644 \u0627\u0644\u062A\u0627\u0646\u064A \u062A\u0627\u0646\u064A \u0627\u0644\u0627\u0648\u0644\u0627\u0646\u064A \u0627\u0644\u062B\u0627\u0646\u064A \u0643\u0644 \u062D\u0627\u062C\u0647 \u0627\u0644\u062D\u0627\u062C\u0647 \u0627\u0644\u0639\u0644\u0628\u0647 \u0639\u0644\u0628\u0647 \u0639\u0644\u0628 \u0639\u0644\u0628\u062A\u064A\u0646 \u0627\u0644\u0635\u063A\u064A\u0631\u0647 \u0635\u063A\u064A\u0631\u0647 \u0627\u0644\u0643\u0628\u064A\u0631\u0647 \u0643\u0628\u064A\u0631\u0647 \u0627\u0644\u0635\u0646\u0641 \u0635\u0646\u0641 \u0627\u0644\u0645\u0646\u062A\u062C \u0648\u0627\u062D\u062F\u0647 \u0648\u0627\u062D\u062F \u0627\u062A\u0646\u064A\u0646 \u062A\u0644\u0627\u062A\u0647 \u0642\u0637\u0639\u0647 \u0642\u0637\u0639 \u0634\u0631\u064A\u0637 \u0634\u0631\u0627\u064A\u0637 \u0627\u0644\u0634\u0631\u064A\u0637 \u0634\u0631\u064A\u0637\u064A\u0646 \u0627\u0644\u0628\u0627\u0643\u062A \u0628\u0627\u0643\u062A \u0627\u0644\u062D\u0642\u0646\u0647 \u062D\u0642\u0646\u0647 \u0627\u0644\u0628\u062E\u0627\u062E\u0647 \u0628\u062E\u0627\u062E\u0647 \u0627\u0644\u0645\u0631\u0647\u0645 \u0627\u0644\u0639\u0644\u0627\u062C \u0627\u0644\u062F\u0648\u0627 \u0627\u0644\u062F\u0648\u0627\u0621 \u0645\u0639\u0627\u0647 \u0645\u0639\u0627\u0647\u0627 \u0645\u0646\u0647 \u0645\u0646\u0647\u0627 \u0645\u0646\u0647\u0645 \u0645\u0639\u0644\u0634 \u0644\u064A \u0644\u064A\u0627 \u0639\u0634\u0627\u0646 \u0627\u0644\u0644\u064A \u0627\u0644\u064A \u0627\u062A\u0646\u0633\u064A \u0647\u0628\u0639\u062A \u062D\u0627\u0644\u0627 \u0639\u0644\u064A\u0647 \u0639\u0644\u064A\u0647\u0627 \u0645\u0639\u0644\u0645\u0647 \u0634\u0643\u0644 \u0634\u0643\u0644\u0647 \u0634\u0643\u0644\u0647\u0627 \u0628\u0627\u0644\u0634\u0643\u0644 \u0627\u0644\u062C\u062F\u064A\u062F \u0645\u062A\u063A\u064A\u0631 \u0635\u0648\u0631\u062A\u0647 \u0635\u0648\u0631\u062A\u0647\u0627 \u0627\u0644\u0635\u0648\u0631\u0647 \u062D\u062C\u0645 \u064A\u0628\u0642\u064A".split(" ")
);
var normalizeNameToken = (token2) => token2.replace(/[أإآ]/g, "\u0627").replace(/ة/g, "\u0647").replace(/ى/g, "\u064A").replace(/[؟?!.،,]+/g, "");
function tidyBasketItemName(name) {
  return name.replace(MEDIA_MARKER_RX, " ").replace(POLITENESS_RX, " ").replace(/\s+(?:و|او|أو)\s*$/u, "").replace(/\s*(?:بكام|عامل\s*كام)\s*[؟?!.]*\s*$/u, "").replace(/\s+/g, " ").trim();
}
function isNonProductBasketName(rawName) {
  const name = tidyBasketItemName(stripRequestPrefix(tidyBasketItemName(String(rawName ?? ""))));
  if (!name || name.length < 2) return true;
  if (NON_PRODUCT_TOPIC_RX.test(name) || MONEY_ONLY_RX.test(name) || SCHEDULE_ONLY_RX.test(name) || NON_PURCHASE_VERB_RX.test(name)) return true;
  if (/(?:^|\s)01[0125][0-9]{8}(?:\s|$)/u.test(name)) return true;
  const content = name.replace(new RegExp("([0-9\u0660-\u0669])(?=\\p{L})", "gu"), "$1 ").split(/\s+/u).map(normalizeNameToken).filter((token2) => token2 && !FILLER_TOKENS.has(token2) && !/^[0-9٠-٩]+$/u.test(token2));
  return content.every((token2) => token2.length < 3);
}
function antecedentProductName(antecedent) {
  if (antecedent.role === "staff") {
    const offered = explicitStaffOfferProductNames(antecedent.text);
    if (offered.length === 1 && !isNonProductBasketName(offered[0])) return offered[0];
    const stated = tidyBasketItemName(antecedent.text).match(/^(?:عندنا|عندي|متوفر(?:\s*عندنا)?|موجود(?:\s*عندنا)?)\s+([^؟?\n]+)$/u)?.[1]?.replace(/\s+ان\s*شاء\s*الله.*$/u, "").trim();
    return stated && stated.split(/\s+/u).length <= 4 && !isNonProductBasketName(stated) && !isGenericDeicticProductPhrase(stated) ? stated : null;
  }
  const own = tidyBasketItemName(stripRequestPrefix(tidyBasketItemName(antecedent.text))).replace(/[؟?!.]+$/u, "").trim();
  if (!own || own.split(/\s+/u).length > 4 || isNonProductBasketName(own) || isGenericDeicticProductPhrase(own)) return null;
  return own;
}
function extractDraftItemsFromScope(allMessages, restrictToIds) {
  const items = [];
  const scopedMessages = restrictToIds ? allMessages.filter((message2) => restrictToIds.has(message2.id)) : allMessages;
  scopedMessages.forEach((message2) => items.push(...extractNaturalUnitItems(message2)));
  scopedMessages.forEach((message2) => {
    if (message2.role !== "customer" || !message2.isMeaningful) return;
    const match = message2.text.trim().match(/^(?:(?:هو|هي)\s+)?(.+?)\s+بكام[؟?!.\s]*$/u);
    const name = match?.[1].trim();
    if (!name || name.split(/\s+/u).length > 4 || /روشت|رشت|حساب|اجمالي|إجمالي|توصيل|شريطين|علبتين/u.test(name) || isGenericDeicticProductPhrase(name) || /^(?:ده|دي|دا|دول|كله|كلهم|السعر)$/u.test(name)) return;
    items.push({
      productNameRaw: name,
      productId: null,
      quantity: null,
      unit: null,
      sourceMessageId: message2.id,
      confidence: assessment("weakly_inferred", 0.6, "basket.item.named_price_inquiry", [refFor(message2, "\u0627\u0633\u0645 \u0635\u0646\u0641 \u0638\u0627\u0647\u0631 \u0641\u064A \u0633\u0624\u0627\u0644 \u0627\u0644\u0633\u0639\u0631\u061B \u0627\u0644\u0647\u0648\u064A\u0629 \u0648\u0627\u0644\u0643\u0645\u064A\u0629 \u0648\u0627\u0644\u0634\u0631\u0627\u0621 \u063A\u064A\u0631 \u0645\u062B\u0628\u062A\u0629.")]),
      resolutionStatus: "partially_proven"
    });
  });
  const quantitySignals = extractQuantitySignals(allMessages).filter(
    (s) => !restrictToIds || restrictToIds.has(s.messageId)
  );
  quantitySignals.forEach((signal) => {
    const message2 = allMessages.find((m) => m.id === signal.messageId);
    if (!message2) return;
    if (signal.ruleId === "quantity.digit_or_word_plus_unit") {
      const phrase = signal.extractedValue || "";
      const [numToken, ...unitParts] = phrase.trim().split(/\s+/);
      const quantity2 = parseNumberToken(numToken);
      const unit = unitParts.join(" ") || null;
      const productNameRaw = stripRequestPrefix(message2.text.replace(phrase, " ")) || message2.text.trim();
      if (NON_PRODUCT_PHRASE_RX.test(productNameRaw) || isGenericDeicticProductPhrase(productNameRaw)) return;
      items.push({
        productNameRaw,
        productId: null,
        quantity: quantity2,
        unit,
        sourceMessageId: message2.id,
        confidence: assessment("strongly_inferred", 0.75, "basket.item.quantity_unit_in_message", [
          refFor(message2, `\u0627\u0644\u0639\u0645\u064A\u0644/\u0627\u0644\u0645\u0648\u0638\u0641 \u0630\u0643\u0631 \u0643\u0645\u064A\u0629 \u0648\u0648\u062D\u062F\u0629 \u0635\u0631\u064A\u062D\u0629: "${phrase}" \u0641\u064A \u0631\u0633\u0627\u0644\u0629 "${message2.text.slice(0, 60)}".`)
        ]),
        resolutionStatus: "proven"
      });
      return;
    }
    const index = allMessages.indexOf(message2);
    const antecedent = resolveReference(allMessages, index);
    const antecedentName = antecedent ? antecedentProductName(antecedent) : null;
    const resolved = antecedent && antecedentName ? { ...antecedent, text: antecedentName } : null;
    const numberMatch = (signal.extractedValue || "").match(/\d+|واحد[ةه]?|اتنين|تلات[ةه]?|أربع[ةه]?|خمس[ةه]?/);
    const quantity = numberMatch ? parseNumberToken(numberMatch[0]) : null;
    items.push({
      productNameRaw: resolved ? resolved.text.trim() : message2.text.trim(),
      productId: null,
      quantity,
      unit: null,
      sourceMessageId: message2.id,
      confidence: resolved ? assessment("strongly_inferred", 0.65, "basket.item.reference_resolved_to_prior_offer", [
        refFor(message2, `\u0643\u0645\u064A\u0629 \u0645\u0631\u062C\u0639\u064A\u0629 "${signal.extractedValue}" \u062A\u064F\u062D\u0644 \u0625\u0644\u0649 \u0627\u0644\u0639\u0631\u0636 \u0627\u0644\u0633\u0627\u0628\u0642: "${resolved.text.slice(0, 60)}".`)
      ]) : assessment("unknown", 0.3, "basket.item.reference_unresolved", [
        refFor(message2, `\u0643\u0645\u064A\u0629 \u0645\u0631\u062C\u0639\u064A\u0629 "${signal.extractedValue}" \u0628\u062F\u0648\u0646 \u0639\u0631\u0636 \u0633\u0627\u0628\u0642 \u0648\u0627\u0636\u062D \u064A\u064F\u062D\u0644 \u0625\u0644\u064A\u0647 \u0627\u0644\u0645\u0631\u062C\u0639.`)
      ]),
      resolutionStatus: resolved ? "partially_proven" : "unknown"
    });
  });
  const productRefSignals = extractProductReferenceSignals(allMessages).filter(
    (s) => !restrictToIds || restrictToIds.has(s.messageId)
  );
  productRefSignals.forEach((signal) => {
    const alreadyCaptured = quantitySignals.some((q) => q.messageId === signal.messageId);
    if (alreadyCaptured) return;
    const message2 = allMessages.find((m) => m.id === signal.messageId);
    if (!message2) return;
    if (message2.role === "staff") return;
    const index = allMessages.indexOf(message2);
    const antecedent = resolveReference(allMessages, index);
    const antecedentName = antecedent ? antecedentProductName(antecedent) : null;
    const resolved = antecedent && antecedentName ? { ...antecedent, text: antecedentName } : null;
    if (!resolved) return;
    items.push({
      productNameRaw: resolved.text.trim(),
      productId: null,
      quantity: null,
      unit: null,
      sourceMessageId: message2.id,
      confidence: assessment("strongly_inferred", 0.6, "basket.item.product_reference_resolved_no_quantity", [
        refFor(message2, `\u0625\u0634\u0627\u0631\u0629 \u0644\u0645\u0646\u062A\u062C \u0628\u062F\u0648\u0646 \u0643\u0645\u064A\u0629\u060C \u062A\u064F\u062D\u0644 \u0625\u0644\u0649 \u0627\u0644\u0639\u0631\u0636 \u0627\u0644\u0633\u0627\u0628\u0642: "${resolved.text.slice(0, 60)}".`)
      ]),
      resolutionStatus: "partially_proven"
    });
  });
  scopedMessages.forEach((message2) => {
    if (message2.role !== "customer" || !message2.isMeaningful || !EXPLICIT_REQUEST_VERB_RX.test(message2.text)) return;
    if (items.some((item) => item.sourceMessageId === message2.id)) return;
    for (const productNameRaw of explicitRequestProductPhrases(message2.text.replace(ONLY_THIS_RX, ""))) {
      items.push({
        productNameRaw,
        productId: null,
        quantity: null,
        unit: null,
        sourceMessageId: message2.id,
        confidence: assessment("weakly_inferred", 0.55, "basket.item.explicit_named_request_no_quantity", [
          refFor(message2, `\u0627\u0644\u0639\u0645\u064A\u0644 \u0637\u0644\u0628 \u0627\u0644\u0635\u0646\u0641 \u0628\u0627\u0644\u0627\u0633\u0645 \u062F\u0648\u0646 \u0643\u0645\u064A\u0629: "${message2.text.slice(0, 80)}".`)
        ]),
        resolutionStatus: "partially_proven"
      });
    }
  });
  return items.map((item) => item.resolutionStatus === "unknown" ? item : { ...item, productNameRaw: tidyBasketItemName(item.productNameRaw) || item.productNameRaw }).filter((item) => item.resolutionStatus === "unknown" || !isNonProductBasketName(item.productNameRaw));
}
function directCatalogMentionItem(message2, productIndex) {
  if (!message2.isMeaningful || message2.role !== "customer") return null;
  const resolution = resolveProductMention(message2.text, productIndex);
  const selected2 = resolution.selected;
  if (resolution.ambiguous || !selected2 || !isBasketEligibleProductResolution(selected2)) return null;
  return {
    productNameRaw: message2.text.trim(),
    productId: selected2.product.productId,
    quantity: null,
    unit: null,
    sourceMessageId: message2.id,
    confidence: assessment(
      selected2.confidence,
      selected2.score,
      "basket.item.direct_catalog_mention",
      [refFor(message2, `\u062A\u0637\u0627\u0628\u0642 \u0645\u0628\u0627\u0634\u0631 \u0648\u0622\u0645\u0646 \u0645\u0639 \u0643\u062A\u0627\u0644\u0648\u062C \u0627\u0644\u0645\u0646\u062A\u062C\u0627\u062A (${selected2.basis}): "${message2.text.slice(0, 80)}".`)]
    ),
    resolutionStatus: selected2.confidence === "proven" ? "proven" : "partially_proven"
  };
}
function itemsNamedIn(text6, keys) {
  const phraseTokens = normalizeProductKey(stripRequestPrefix(text6.replace(ONLY_THIS_RX, ""))).split(" ").map((token2) => token2.replace(/^ال/, "")).filter((token2) => token2.length >= 3);
  return keys.filter((key) => {
    const keyTokens = key.split(" ").map((token2) => token2.replace(/^ال/, ""));
    return phraseTokens.length > 0 && phraseTokens.every((token2) => keyTokens.includes(token2));
  });
}
function draftItemsToMap(items) {
  const map = /* @__PURE__ */ new Map();
  items.forEach((item) => map.set(normalizeProductKey(item.productNameRaw), item));
  return map;
}
function contextualCompactTotal(scopedMessages, summaryMessage, candidate) {
  if (candidate.role !== "staff" || !candidate.isMeaningful) return null;
  const amountMatch = candidate.text.match(COMPACT_ANNOUNCED_TOTAL_RX);
  if (!amountMatch) return null;
  const summaryIndex = scopedMessages.findIndex((m) => m.id === summaryMessage.id);
  const candidateIndex = scopedMessages.findIndex((m) => m.id === candidate.id);
  if (summaryIndex < 0 || candidateIndex <= summaryIndex) return null;
  const prior = scopedMessages.slice(summaryIndex, candidateIndex).filter((m) => m.isMeaningful);
  const totalQuestion = [...prior].reverse().find(
    (m) => m.role === "customer" && isOrderTotalQuestion(m.text)
  );
  if (!totalQuestion) return null;
  if (candidate.timestamp.getTime() - totalQuestion.timestamp.getTime() > 10 * 6e4) return null;
  const totalQuestionIndex = scopedMessages.findIndex((m) => m.id === totalQuestion.id);
  if (totalQuestionIndex < 0) return null;
  const SAFE_WAITING_ACK_RX = /^(?:تمام|ماشي|حاضر|اوكي|أوكي|اوك|ok|شكرا|شكرًا|تسلم)(?:\s+يا\s+فندم)?[.!، ]*$/i;
  const laterCustomerMessages = scopedMessages.slice(totalQuestionIndex + 1, candidateIndex).filter((m) => m.isMeaningful && m.role === "customer");
  if (laterCustomerMessages.some((m) => !SAFE_WAITING_ACK_RX.test(m.text.trim()))) return null;
  return Number(amountMatch[1]);
}
function extractAnnouncedTotal(scopedMessages, summaryMessage, version) {
  const candidates = scopedMessages.filter((m) => m.timestamp.getTime() >= summaryMessage.timestamp.getTime()).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  for (const m of candidates) {
    const explicitMatch = m.text.match(ANNOUNCED_TOTAL_RX);
    const amount = explicitMatch ? Number(explicitMatch[1]) : contextualCompactTotal(scopedMessages, summaryMessage, m);
    if (amount == null || !Number.isFinite(amount)) continue;
    return {
      amount,
      currency: "EGP",
      messageId: m.id,
      staffId: null,
      announcedAt: m.timestamp.toISOString(),
      basketVersion: version,
      supersededByTotalId: null
    };
  }
  return null;
}
function isFinalBasketSummary(message2) {
  return message2.role === "staff" && message2.isMeaningful && (FINAL_BASKET_SUMMARY_MARKER_RX.test(message2.text) || NATURAL_FINAL_RECAP_RX.test(message2.text));
}
function isStaffFinalConfirmation(message2) {
  if (message2.role !== "staff" || !message2.isMeaningful) return false;
  const match = message2.text.match(STAFF_FINAL_CONFIRMATION_RX);
  if (!match) return false;
  return !/(?:مش|لم|لن|ما|لسه)\s*$/u.test(message2.text.slice(0, match.index).trimEnd());
}
function classifyCustomerModification(text6) {
  if (MODIFICATION_QTY_CHANGE_RX.test(text6) || parseQuantityRevision(text6) != null) return "quantity_change";
  if (SUBSTITUTION_MARKER_RX.test(text6)) return "substitute";
  if (MODIFICATION_ADD_RX.test(text6)) return "add";
  if (MODIFICATION_REMOVE_RX.test(text6)) return "remove";
  return null;
}
function extractSubstituteProductName(text6) {
  const afterVerb = text6.replace(/^.*?(?:هات[ي]?|عايز|عاوز|ابعت(?:لي|يلي)?)\s*/i, "").trim();
  return afterVerb || text6.trim();
}
function extractAddedProductName(text6) {
  const stripped = text6.replace(/^.*?(?:زود(?:ي)?|ضيف(?:ي)?|كمان\s*عايز|كمان\s*حاجة|نسيت)\s*/i, "").trim();
  return stripped || text6.trim();
}
function isLinkedToSummary(scopedMessages, candidateMessageId, summaryMessageId) {
  const index = scopedMessages.findIndex((m) => m.id === candidateMessageId);
  if (index === -1) return false;
  const { before } = contextWindowV32(scopedMessages, index, 5, 0);
  return before.some((m) => m.id === summaryMessageId) || scopedMessages[index - 1]?.id === summaryMessageId;
}
function recommendationNames(message2) {
  if (message2.role !== "staff" || !message2.isMeaningful) return [];
  const match = message2.text.match(/(?:^|\s)(?:ناخد|نستخدم)\s+(.+)/u);
  if (!match) return [];
  const phrase = match[1].split(/\s+(?:ناخدهم|نستخدمهم|بالتبادل|كل\s*[\d٠-٩])/u)[0];
  const parts = phrase.replace(/ان\s*شاء\s*الله/gu, "").split(/\s+مع\s+|\s+و\s+/u).map((p) => p.trim().replace(/\s+/gu, " ")).filter(Boolean);
  if (parts.length < 2 || parts.length > 4 || new Set(parts.map(normalizeProductKey)).size !== parts.length || parts.some(
    (p) => p.split(/\s+/u).length > 4 || !/[\p{L}]/u.test(p) || NON_PRODUCT_PHRASE_RX.test(p) || isGenericDeicticProductPhrase(p) || /[؟?]|(?:لو|أو|او|ولا|بدل)(?:\s|$)/u.test(p)
  )) return [];
  return parts;
}
function stripPair(text6) {
  const normalized = text6.trim().replace(/[؟?!.،]+$/u, "").trim();
  if (!/^(?:شريط|شريطين)\s*و\s*(?:شريط|شريطين)$/u.test(normalized)) return null;
  return normalized.split(/\s*و\s*/u).map((unit) => unit === "\u0634\u0631\u064A\u0637\u064A\u0646" ? 2 : 1);
}
function quantityChoiceOptions(text6) {
  const body = text6.trim().replace(/^(?:(?:عنيا|عيني|تمام|ان\s*شاء\s*الله)\s+)+/u, "");
  const options = body.split(/\s+ولا\s+/u).map(stripPair);
  return options.length === 2 && options.every((option) => option !== null) ? options : null;
}
function clarificationCourtesy(text6) {
  return /^(?:(?:تمام|شكرا|شكرًا|يا\s*دكتور|يادكتور|لحضرتك|حضرتك|🙏|[.!،])\s*)+$/u.test(text6.trim());
}
function dialogueMeaningful(message2) {
  return message2.isMeaningful;
}
function clarificationContext(messages, index) {
  const context = [];
  for (let i = index - 1; i >= 0 && context.length < 8; i--) {
    if (messages[index].timestamp.getTime() - messages[i].timestamp.getTime() > 5 * 6e4) break;
    if (dialogueMeaningful(messages[i])) context.unshift(messages[i]);
  }
  return context;
}
function buildCaseBaskets(caseId, scopedMessages, productIndex) {
  const messages = scopedMessages.slice().sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const orderRequests = new Set(extractRequestSignals(messages).map((signal) => signal.messageId));
  const orderIntentMessages = messages.filter((message2) => message2.role === "customer" && orderRequests.has(message2.id) && !isOrderTotalQuestionOnly(message2.text));
  const baskets = [];
  const itemsByBasketId = {};
  const summaryEvents = [];
  const customerConfirmationEvents = [];
  const staffFinalConfirmationEvents = [];
  let version = 0;
  let items = /* @__PURE__ */ new Map();
  let status = "draft";
  let createdAt = null;
  let sourceMessageIds = [];
  let announcedTotal = null;
  let confirmedAt = null;
  let confirmedByCustomerAt = null;
  let lastSummaryMessageId = null;
  let hasOpenBasket = false;
  const currentBasketId = () => `${caseId}:basket:${version}`;
  const alternativeOffers = extractAlternativeOfferSignals(messages);
  const indexOfMessage = new Map(messages.map((m, i) => [m.id, i]));
  function unavailableKeysReplacedBy(reply) {
    const replyIndex = indexOfMessage.get(reply.id) ?? -1;
    const offer = alternativeOffers.filter((signal) => (indexOfMessage.get(signal.messageId) ?? Infinity) < replyIndex).pop();
    if (!offer) return [];
    const offerIndex = indexOfMessage.get(offer.messageId) ?? -1;
    if (messages.slice(offerIndex + 1, replyIndex).some((m) => m.role === "customer" && m.isMeaningful)) return [];
    if (classifyCustomerOfferResponseV32(reply.text) === "rejected") return [];
    const statementIds = [offer.messageId, ...offer.relatedMessageIds ?? []];
    const keys = /* @__PURE__ */ new Set();
    for (const id of statementIds) {
      const statement = messages[indexOfMessage.get(id) ?? -1];
      if (!statement) continue;
      for (const clause of availabilityStatementClausesV32(statement.text)) {
        if (clause.state !== "unavailable") continue;
        const clauseKey = normalizeProductKey(clause.clause);
        for (const key of items.keys()) if (key.length >= 3 && clauseKey.includes(key)) keys.add(key);
      }
    }
    return Array.from(keys);
  }
  function flushCurrentBasket(finalStatus) {
    if (!hasOpenBasket) return;
    const basketId = currentBasketId();
    const resolvedStatus = finalStatus ?? status;
    baskets.push({
      basketId,
      caseId,
      version,
      status: resolvedStatus,
      createdAt: createdAt ?? messages[0]?.timestamp.toISOString() ?? (/* @__PURE__ */ new Date(0)).toISOString(),
      confirmedAt,
      confirmedByCustomerAt,
      staffId: null,
      announcedTotal,
      sourceMessageIds: [...sourceMessageIds],
      confidence: assessment(
        resolvedStatus === "confirmed" ? "strongly_inferred" : "weakly_inferred",
        resolvedStatus === "confirmed" ? 0.8 : 0.5,
        "basket.version.flushed",
        []
      ),
      supersededByBasketId: null
    });
    itemsByBasketId[basketId] = Array.from(items.values()).map((item, i) => ({
      itemId: `${basketId}:item:${i}`,
      basketId,
      productNameRaw: item.productNameRaw,
      productId: item.productId,
      quantity: item.quantity,
      unit: item.unit,
      unitPrice: null,
      lineTotal: null,
      sourceMessageId: item.sourceMessageId,
      confidence: item.confidence,
      resolutionStatus: item.resolutionStatus
    }));
  }
  function startNewVersion(carryForwardItems, initialStatus) {
    version += 1;
    items = new Map(carryForwardItems);
    status = initialStatus;
    createdAt = null;
    sourceMessageIds = [];
    announcedTotal = null;
    confirmedAt = null;
    confirmedByCustomerAt = null;
    hasOpenBasket = true;
  }
  let acceptedRecommendation = null;
  let quantityChoice = null;
  messages.forEach((message2, messageIndex) => {
    const prior = message2.role === "customer" ? clarificationContext(messages, messageIndex) : [];
    const lastStaff = [...prior].reverse().find((m) => m.role === "staff");
    const inWindow = (at) => message2.timestamp.getTime() - at >= 0 && message2.timestamp.getTime() - at <= 5 * 6e4;
    const proposed = recommendationNames(message2);
    if (proposed.length && !isFinalBasketSummary(message2)) return;
    if (message2.role === "staff" && acceptedRecommendation && status === "draft") {
      const options = quantityChoiceOptions(message2.text);
      if (options && acceptedRecommendation.keys.length === 2 && inWindow(acceptedRecommendation.requestedAt) && acceptedRecommendation.keys.every((key) => items.has(key))) {
        quantityChoice = { questionId: message2.id, keys: [...acceptedRecommendation.keys], options, at: message2.timestamp.getTime() };
        return;
      }
    }
    if (message2.role === "customer" && dialogueMeaningful(message2) && status === "draft") {
      if (/^(?:مش|لا)\s*(?:عايز[هة]?|عاوز[هة]?|محتاج[هة]?)\s*منهم(?:\s+شريطين)?[.!،\s]*$/u.test(message2.text.trim())) return;
      const pluralOrder = /^(?:و?عايز[هة]?|و?عاوز[هة]?|محتاج[هة]?)\s+منهم\s+شريطين[.!،\s]*$/u.test(message2.text.trim());
      if (pluralOrder) {
        const names = lastStaff && inWindow(lastStaff.timestamp.getTime()) ? recommendationNames(lastStaff) : [];
        const sinceOffer = lastStaff ? prior.slice(prior.indexOf(lastStaff) + 1) : [];
        if (lastStaff && names.length && sinceOffer.length <= 2 && sinceOffer.every((m) => m.role === "customer" && /^(?:تمام|ماشي|حاضر)[.!،\s]*$/u.test(m.text.trim()))) {
          if (!hasOpenBasket) startNewVersion(/* @__PURE__ */ new Map(), "draft");
          const keys = names.map(normalizeProductKey);
          names.forEach((name, index) => {
            const existing = items.get(keys[index]);
            items.set(keys[index], {
              productNameRaw: name,
              productId: existing?.productId ?? null,
              // "شريطين" for two named products does not establish the allocation.
              quantity: existing?.quantity ?? null,
              unit: "\u0634\u0631\u064A\u0637",
              sourceMessageId: message2.id,
              confidence: assessment("strongly_inferred", 0.75, "basket.item.customer_orders_named_recommendation", [
                refFor(lastStaff, "\u0623\u0633\u0645\u0627\u0621 \u0623\u0635\u0646\u0627\u0641 \u0627\u0644\u062A\u0631\u0634\u064A\u062D \u0627\u0644\u0635\u0631\u064A\u062D\u0629."),
                refFor(message2, "\u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u0635\u0631\u064A\u062D \u0645\u0646 \u0627\u0644\u0623\u0635\u0646\u0627\u0641 \u0627\u0644\u0645\u0631\u0634\u062D\u0629\u061B \u062A\u0648\u0632\u064A\u0639 \u0627\u0644\u0643\u0645\u064A\u0629 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645.")
              ]),
              resolutionStatus: "partially_proven"
            });
          });
          acceptedRecommendation = { keys, requestedAt: message2.timestamp.getTime() };
          quantityChoice = null;
          sourceMessageIds.push(lastStaff.id, message2.id);
          return;
        }
        return;
      }
      const pair = stripPair(message2.text);
      if (pair) {
        if (quantityChoice && lastStaff?.id === quantityChoice.questionId && inWindow(quantityChoice.at) && quantityChoice.keys.every((key) => items.has(key)) && prior.slice(prior.findIndex((m) => m.id === quantityChoice.questionId) + 1).every((m) => m.role === "customer" && clarificationCourtesy(m.text)) && quantityChoice.options.some((option) => option.every((quantity, i) => quantity === pair[i]))) {
          const question = lastStaff;
          if (question) {
            const updated = new Map(items);
            quantityChoice.keys.forEach((key, index) => {
              const item = items.get(key);
              updated.set(key, { ...item, quantity: pair[index], confidence: {
                ...item.confidence,
                ruleIds: [...item.confidence.ruleIds, "basket.item.quantity_choice_confirmed"],
                evidence: [...item.confidence.evidence, refFor(question, "\u0633\u0624\u0627\u0644 \u062A\u0648\u0632\u064A\u0639 \u0627\u0644\u0643\u0645\u064A\u0629 \u0639\u0644\u0649 \u0627\u0644\u0635\u0646\u0641\u064A\u0646."), refFor(message2, "\u0627\u062E\u062A\u064A\u0627\u0631 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u0635\u0631\u064A\u062D \u0644\u062A\u0648\u0632\u064A\u0639 \u0627\u0644\u0643\u0645\u064A\u0629.")]
              } });
            });
            if (quantityChoice.keys.some((key, index) => items.get(key).quantity !== pair[index])) {
              const evidenceIds = [...sourceMessageIds, question.id, message2.id];
              flushCurrentBasket("superseded");
              startNewVersion(updated, "draft");
              sourceMessageIds.push(...evidenceIds);
            }
          }
        }
        return;
      }
      if (/^[\d٠-٩]+(?:\.[\d٠-٩]+)?(?:\s*(?:mg|مجم|ملجم))?[.!،\s]*$/iu.test(message2.text.trim()) && lastStaff && /^(?:تركيز\s*(?:ايه|إيه|كام)|(?:ايه|إيه|كام)\s*التركيز)/u.test(lastStaff.text.trim()) && inWindow(lastStaff.timestamp.getTime())) {
        const beforeQuestion = prior.slice(0, prior.indexOf(lastStaff));
        const lastCustomer = [...beforeQuestion].reverse().find((m) => m.role === "customer");
        const candidates = lastCustomer ? [...items.entries()].filter(([, item]) => item.sourceMessageId === lastCustomer.id) : [];
        const intervening = prior.slice(prior.indexOf(lastStaff) + 1);
        if (candidates.length > 0 && intervening.length === 0 && lastCustomer && lastStaff.timestamp.getTime() - lastCustomer.timestamp.getTime() <= 5 * 6e4) {
          if (candidates.length !== 1 || /[\d٠-٩]/u.test(candidates[0][1].productNameRaw)) {
            for (const [key2, item2] of candidates) {
              items.set(key2, {
                ...item2,
                resolutionStatus: candidates.length === 1 ? "contradicted" : "unknown",
                confidence: assessment("unknown", 0.3, "basket.item.strength_answer_requires_review", [
                  ...item2.confidence.evidence,
                  refFor(lastStaff, "\u0633\u0624\u0627\u0644 \u0627\u0644\u062A\u0631\u0643\u064A\u0632."),
                  refFor(message2, "\u062C\u0648\u0627\u0628 \u062A\u0631\u0643\u064A\u0632 \u0645\u062A\u0639\u0627\u0631\u0636 \u0623\u0648 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645 \u0628\u064A\u0646 \u0623\u0635\u0646\u0627\u0641 \u0645\u062A\u0639\u062F\u062F\u0629\u061B \u064A\u0644\u0632\u0645 \u0645\u0631\u0627\u062C\u0639\u0629 \u0628\u0634\u0631\u064A\u0629.")
                ])
              });
            }
            sourceMessageIds.push(lastStaff.id, message2.id);
            return;
          }
          const [key, item] = candidates[0];
          const strength = message2.text.trim().replace(/[.!،]+$/u, "");
          const name = `${item.productNameRaw} ${strength}`;
          items.delete(key);
          items.set(normalizeProductKey(name), {
            ...item,
            productNameRaw: name,
            productId: null,
            resolutionStatus: "partially_proven",
            confidence: {
              ...item.confidence,
              ruleIds: [...item.confidence.ruleIds, "basket.item.strength_answer_linked"],
              evidence: [...item.confidence.evidence, refFor(lastStaff, "\u0633\u0624\u0627\u0644 \u0635\u0631\u064A\u062D \u0639\u0646 \u062A\u0631\u0643\u064A\u0632 \u0627\u0644\u0635\u0646\u0641 \u0627\u0644\u0623\u062E\u064A\u0631."), refFor(message2, "\u062C\u0648\u0627\u0628 \u0627\u0644\u062A\u0631\u0643\u064A\u0632 \u0645\u0631\u062A\u0628\u0637 \u0628\u0627\u0644\u0633\u0624\u0627\u0644\u061B \u0644\u0627 \u064A\u062D\u062F\u062F \u0643\u0645\u064A\u0629 \u0627\u0644\u0637\u0644\u0628.")]
            }
          });
          sourceMessageIds.push(lastStaff.id, message2.id);
        }
        return;
      }
      const proposedStrength = lastStaff?.text.trim().match(/^(?:ال)?تركيز\s*([\d٠-٩]+(?:\.[\d٠-٩]+)?)\s*(?:mg|مجم|ملجم)?\s*(?:صح|صحيح|مظبوط|مضبوط|مطبوط)?\s*[؟?]+$/iu);
      if (proposedStrength && productIndex && lastStaff && inWindow(lastStaff.timestamp.getTime()) && prior.indexOf(lastStaff) === prior.length - 1 && /^(?:م[ظضط]+ب+و+[طظض]+|صح+|صحيح|ايو[هةا]|أيو[هةا]|اه|آه|نعم|تمام)[.!،\s]*$/u.test(message2.text.trim())) {
        const strength = proposedStrength[1].replace(/[٠-٩]/gu, (d) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(d)));
        const fitting = [...items.entries()].filter(([, item]) => !item.productId && !/[\d٠-٩]/u.test(item.productNameRaw) && !resolveProductMention(item.productNameRaw, productIndex).selected && Boolean(resolveProductMention(`${item.productNameRaw} ${strength}`, productIndex).selected));
        if (fitting.length === 1) {
          const [key, item] = fitting[0];
          const name = `${item.productNameRaw} ${strength}`;
          items.delete(key);
          items.set(normalizeProductKey(name), { ...item, productNameRaw: name, resolutionStatus: "partially_proven", confidence: {
            ...item.confidence,
            ruleIds: [...item.confidence.ruleIds, "basket.item.staff_strength_confirmed"],
            evidence: [...item.confidence.evidence, refFor(lastStaff, "\u0633\u0624\u0627\u0644 \u0627\u0644\u0635\u064A\u062F\u0644\u064A \u0639\u0646 \u062A\u0631\u0643\u064A\u0632 \u0645\u062D\u062F\u062F."), refFor(message2, "\u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0644\u0644\u062A\u0631\u0643\u064A\u0632 \u0627\u0644\u0645\u0642\u062A\u0631\u062D\u061B \u0627\u0644\u0643\u062A\u0627\u0644\u0648\u062C \u064A\u0637\u0627\u0628\u0642\u0647 \u0644\u0635\u0646\u0641 \u0648\u0627\u062D\u062F \u0641\u0642\u0637.")]
          } });
          sourceMessageIds.push(lastStaff.id, message2.id);
        }
        return;
      }
    }
    if (isFinalBasketSummary(message2)) {
      if (!hasOpenBasket) startNewVersion(/* @__PURE__ */ new Map(), "draft");
      else if (status === "confirmed" || status === "awaiting_confirmation") {
      }
      const summaryItems = parseSummaryItems(message2);
      if (summaryItems.length > 0) items = draftItemsToMap(summaryItems);
      status = "awaiting_confirmation";
      createdAt = createdAt ?? message2.timestamp.toISOString();
      sourceMessageIds.push(message2.id);
      announcedTotal = extractAnnouncedTotal(messages, message2, version) ?? announcedTotal;
      lastSummaryMessageId = message2.id;
      summaryEvents.push({
        eventId: `${currentBasketId()}:summary:${message2.id}`,
        caseId,
        basketId: currentBasketId(),
        basketVersion: version,
        staffId: null,
        messageId: message2.id,
        presentedAt: message2.timestamp.toISOString(),
        evidence: [refFor(message2, `\u0645\u0644\u062E\u0635 \u0637\u0644\u0628 \u0646\u0647\u0627\u0626\u064A: "${message2.text.slice(0, 120)}".`)],
        ruleIds: ["commercial.final_summary.marker_matched"],
        confidence: assessment("strongly_inferred", 0.75, "commercial.final_summary.marker_matched", [
          refFor(message2, `\u062A\u0637\u0627\u0628\u0642\u062A \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0645\u0639 \u0639\u0644\u0627\u0645\u0627\u062A \u0645\u0644\u062E\u0635 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0646\u0647\u0627\u0626\u064A: "${message2.text.slice(0, 120)}".`)
        ])
      });
      return;
    }
    if (message2.role === "staff" && message2.isMeaningful && hasOpenBasket) {
      const anchor = messages.find((m) => m.timestamp.toISOString() === createdAt) ?? messages[0];
      const explicit = message2.text.match(ANNOUNCED_TOTAL_RX);
      const amount = explicit ? Number(explicit[1]) : contextualCompactTotal(messages, anchor, message2);
      if (amount != null && Number.isFinite(amount)) {
        announcedTotal = {
          amount,
          currency: "EGP",
          messageId: message2.id,
          staffId: null,
          announcedAt: message2.timestamp.toISOString(),
          basketVersion: version,
          supersededByTotalId: null
        };
        sourceMessageIds.push(message2.id);
      }
    }
    if (message2.role === "customer" && message2.isMeaningful) {
      if (hasOpenBasket && !lastSummaryMessageId && (status === "draft" || status === "confirmed")) {
        if (WHOLE_BASKET_REJECTION_RX.test(message2.text) && /الطلب|كل\s*حاج[هة]|أي\s*حاج[هة]/u.test(message2.text)) {
          status = "cancelled";
          confirmedAt = null;
          confirmedByCustomerAt = null;
          sourceMessageIds.push(message2.id);
          return;
        }
        if (status === "confirmed") {
          const edits = extractDraftItemsFromScope(messages, /* @__PURE__ */ new Set([message2.id]));
          if (edits.some((item) => {
            const prior2 = items.get(normalizeProductKey(item.productNameRaw));
            return !prior2 || item.quantity != null && prior2.quantity !== item.quantity;
          })) {
            flushCurrentBasket("superseded");
            startNewVersion(new Map(items), "draft");
            edits.forEach((item) => items.set(normalizeProductKey(item.productNameRaw), item));
            sourceMessageIds.push(message2.id);
            return;
          }
        }
        const previous = messages[messageIndex - 1];
        const total = announcedTotal;
        const orderIntent = items.size > 0 || total && orderIntentMessages.some((request) => request.timestamp.getTime() <= Date.parse(total.announcedAt));
        if (status === "draft" && orderIntent && total && previous?.id === total.messageId && message2.timestamp.getTime() - Date.parse(total.announcedAt) <= 5 * 6e4 && COMPACT_TOTAL_ACCEPTANCE_RX.test(message2.text.trim())) {
          status = "confirmed";
          confirmedByCustomerAt = message2.timestamp.toISOString();
          sourceMessageIds.push(message2.id);
          customerConfirmationEvents.push({
            eventId: `${currentBasketId()}:customer_confirm:${message2.id}`,
            caseId,
            basketId: currentBasketId(),
            basketVersion: version,
            messageId: message2.id,
            confirmedAt: message2.timestamp.toISOString(),
            relatedSummaryMessageId: null,
            evidence: [{ ...refFor(message2, "\u0642\u0628\u0648\u0644 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u0645\u0628\u0627\u0634\u0631 \u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062D\u0627\u0644\u064A\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u0644\u062E\u0635 \u0623\u0635\u0646\u0627\u0641 \u0631\u0633\u0645\u064A."), messageIds: [total.messageId, message2.id] }],
            ruleIds: ["commercial.customer_confirmation.linked_to_current_total"],
            confidence: assessment("strongly_inferred", 0.8, "commercial.customer_confirmation.linked_to_current_total", [])
          });
          return;
        }
      }
      const modification = classifyCustomerModification(message2.text);
      if (modification && hasOpenBasket && (status === "awaiting_confirmation" || status === "confirmed")) {
        flushCurrentBasket("superseded");
        const carried = new Map(items);
        if (modification === "remove") {
          const targetKey = Array.from(carried.keys()).find(
            (key) => normalizeProductKey(message2.text).includes(key.split(" ")[0])
          );
          if (targetKey) carried.delete(targetKey);
        }
        startNewVersion(carried, "draft");
        sourceMessageIds.push(message2.id);
        if (modification === "add") {
          const extra = extractDraftItemsFromScope(messages, /* @__PURE__ */ new Set([message2.id]));
          if (extra.length > 0) {
            extra.forEach((item) => items.set(normalizeProductKey(item.productNameRaw), item));
          } else {
            const productNameRaw = extractAddedProductName(message2.text);
            if (!isNonProductBasketName(productNameRaw)) items.set(normalizeProductKey(productNameRaw), {
              productNameRaw,
              productId: null,
              quantity: null,
              unit: null,
              sourceMessageId: message2.id,
              confidence: assessment("weakly_inferred", 0.4, "basket.item.add_fallback_from_customer_wording", [
                refFor(message2, `\u0627\u0644\u0639\u0645\u064A\u0644 \u0623\u0636\u0627\u0641 \u0635\u0646\u0641\u064B\u0627 \u062C\u062F\u064A\u062F\u064B\u0627 \u0628\u0627\u0644\u0627\u0633\u0645 \u0641\u0642\u0637 \u062F\u0648\u0646 \u0643\u0645\u064A\u0629 \u0623\u0648 \u0625\u0634\u0627\u0631\u0629 \u0645\u0631\u062C\u0639\u064A\u0629: "${message2.text.slice(0, 80)}".`)
              ]),
              resolutionStatus: "partially_proven"
            });
          }
        }
        if (modification === "quantity_change") {
          const match = message2.text.match(MODIFICATION_QTY_CHANGE_RX);
          const newQty = match ? parseNumberToken(match[1]) : parseQuantityRevision(message2.text);
          const lastKey = Array.from(items.keys())[0];
          if (lastKey && newQty != null) {
            const existing = items.get(lastKey);
            items.set(lastKey, { ...existing, quantity: newQty, sourceMessageId: message2.id });
          }
        }
        if (modification === "substitute") {
          items.clear();
          const productNameRaw = extractSubstituteProductName(message2.text);
          items.set(normalizeProductKey(productNameRaw), {
            productNameRaw,
            productId: null,
            quantity: null,
            unit: null,
            sourceMessageId: message2.id,
            confidence: assessment("weakly_inferred", 0.4, "basket.item.substitution_from_customer_wording", [
              refFor(message2, `\u0627\u0644\u0639\u0645\u064A\u0644 \u0637\u0644\u0628 \u0627\u0633\u062A\u0628\u062F\u0627\u0644 \u0627\u0644\u0635\u0646\u0641: "${message2.text.slice(0, 80)}".`)
            ]),
            resolutionStatus: "partially_proven"
          });
        }
        lastSummaryMessageId = null;
        return;
      }
      if (hasOpenBasket && status === "awaiting_confirmation" && lastSummaryMessageId) {
        if (WHOLE_BASKET_REJECTION_RX.test(message2.text) && isLinkedToSummary(messages, message2.id, lastSummaryMessageId)) {
          status = "cancelled";
          sourceMessageIds.push(message2.id);
          return;
        }
        const rejectionSignal = extractRejectionSignals([message2])[0];
        const acceptanceSignal = extractAcceptanceSignals([message2])[0];
        const localComboConfirmation = CUSTOMER_BASKET_CONFIRMATION_RX.test(message2.text);
        const confirmationLinked = (acceptanceSignal || localComboConfirmation) && isLinkedToSummary(messages, message2.id, lastSummaryMessageId) || extractConfirmationSignals(messages).filter(isSubstantiveConfirmationSignal).some((s) => s.relatedMessageIds?.includes(lastSummaryMessageId));
        if (confirmationLinked && !rejectionSignal) {
          status = "confirmed";
          confirmedByCustomerAt = message2.timestamp.toISOString();
          sourceMessageIds.push(message2.id);
          customerConfirmationEvents.push({
            eventId: `${currentBasketId()}:customer_confirm:${message2.id}`,
            caseId,
            basketId: currentBasketId(),
            basketVersion: version,
            messageId: message2.id,
            confirmedAt: message2.timestamp.toISOString(),
            relatedSummaryMessageId: lastSummaryMessageId,
            evidence: [refFor(message2, `\u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0639\u0645\u064A\u0644: "${message2.text.slice(0, 120)}", \u0645\u0631\u062A\u0628\u0637 \u0628\u0645\u0644\u062E\u0635 \u0627\u0644\u0631\u0633\u0627\u0644\u0629 ${lastSummaryMessageId}.`)],
            ruleIds: ["commercial.customer_confirmation.linked_to_summary"],
            confidence: assessment("strongly_inferred", 0.8, "commercial.customer_confirmation.linked_to_summary", [
              refFor(message2, `\u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0631\u062A\u0628\u0637 \u0628\u0633\u064A\u0627\u0642 \u0645\u0644\u062E\u0635 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0623\u062E\u064A\u0631: "${message2.text.slice(0, 120)}".`)
            ])
          });
          return;
        }
      }
      if (!hasOpenBasket) startNewVersion(/* @__PURE__ */ new Map(), "draft");
      const revisedQuantity = status === "draft" && items.size === 1 ? parseQuantityRevision(message2.text) : null;
      if (status === "draft" && items.size > 1 && ONLY_THIS_RX.test(message2.text) && EXPLICIT_REQUEST_VERB_RX.test(message2.text)) {
        const keep = itemsNamedIn(message2.text, Array.from(items.keys()));
        if (keep.length > 0 && keep.length < items.size) {
          const kept = new Map(Array.from(items.entries()).filter(([key]) => keep.includes(key)));
          flushCurrentBasket("superseded");
          startNewVersion(kept, "draft");
          sourceMessageIds.push(message2.id);
          return;
        }
      }
      if (revisedQuantity != null) {
        const [key, existing] = Array.from(items.entries())[0];
        flushCurrentBasket("superseded");
        startNewVersion(new Map(items), "draft");
        items.set(key, { ...existing, quantity: revisedQuantity, sourceMessageId: message2.id });
        sourceMessageIds.push(message2.id);
        return;
      }
      if (status === "draft") {
        const newItems = extractDraftItemsFromScope(messages, /* @__PURE__ */ new Set([message2.id]));
        if (newItems.length > 0) announcedTotal = null;
        const replaced = newItems.length ? unavailableKeysReplacedBy(message2) : [];
        const newKeys = new Set(newItems.map((item) => normalizeProductKey(item.productNameRaw)));
        const toRemove = replaced.filter((key) => !newKeys.has(key));
        if (toRemove.length) {
          flushCurrentBasket("superseded");
          startNewVersion(new Map(Array.from(items.entries()).filter(([key]) => !toRemove.includes(key))), "draft");
        }
        newItems.forEach((item) => {
          items.set(normalizeProductKey(item.productNameRaw), item);
          sourceMessageIds.push(message2.id);
        });
        if (newItems.length === 0 && productIndex) {
          const direct = directCatalogMentionItem(message2, productIndex);
          if (direct) {
            const sameProduct = Array.from(items.entries()).filter(([, item]) => {
              if (item.productId) return item.productId === direct.productId;
              const resolved = resolveProductMention(item.productNameRaw, productIndex);
              return !resolved.ambiguous && resolved.selected && isBasketEligibleProductResolution(resolved.selected) && resolved.selected.product.productId === direct.productId;
            });
            if (sameProduct.length === 1) {
              const [key, existing] = sameProduct[0];
              items.set(key, { ...existing, productId: direct.productId });
            } else {
              items.set(normalizeProductKey(direct.productNameRaw), direct);
            }
            sourceMessageIds.push(message2.id);
          }
        }
      }
      return;
    }
    if (message2.role === "staff" && message2.isMeaningful && hasOpenBasket) {
      if (status === "confirmed" && isStaffFinalConfirmation(message2)) {
        confirmedAt = message2.timestamp.toISOString();
        sourceMessageIds.push(message2.id);
        staffFinalConfirmationEvents.push({
          eventId: `${currentBasketId()}:staff_confirm:${message2.id}`,
          caseId,
          basketId: currentBasketId(),
          basketVersion: version,
          staffId: null,
          messageId: message2.id,
          confirmedAt: message2.timestamp.toISOString(),
          evidence: [refFor(message2, `\u062A\u0623\u0643\u064A\u062F \u0646\u0647\u0627\u0626\u064A \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0639\u062F \u0642\u0628\u0648\u0644 \u0627\u0644\u0639\u0645\u064A\u0644: "${message2.text.slice(0, 120)}".`)],
          ruleIds: ["commercial.staff_final_confirmation.after_customer_acceptance"],
          confidence: assessment("strongly_inferred", 0.85, "commercial.staff_final_confirmation.after_customer_acceptance", [
            refFor(message2, `\u0631\u0633\u0627\u0644\u0629 \u062A\u0623\u0643\u064A\u062F \u0646\u0647\u0627\u0626\u064A \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641: "${message2.text.slice(0, 120)}".`)
          ])
        });
        return;
      }
      if (status === "draft") {
        extractDraftItemsFromScope(messages, /* @__PURE__ */ new Set([message2.id])).forEach((item) => {
          items.set(normalizeProductKey(item.productNameRaw), item);
        });
      }
    }
  });
  flushCurrentBasket();
  for (let i = 0; i < baskets.length - 1; i += 1) {
    baskets[i] = { ...baskets[i], status: baskets[i].status === "cancelled" ? "cancelled" : "superseded", supersededByBasketId: baskets[i + 1].basketId };
  }
  return { baskets, itemsByBasketId, summaryEvents, customerConfirmationEvents, staffFinalConfirmationEvents };
}

// src/lib/salesIntelligence/commercialConfirmationEngine.ts
function assessment2(level, score, ruleIds, evidence) {
  return { level, score, ruleIds, evidence };
}
function deriveCommercialConfirmationState(caseId, baskets, summaryEvents, customerConfirmationEvents, staffFinalConfirmationEvents) {
  if (baskets.length === 0) {
    return {
      caseId,
      basketId: "",
      basketVersion: 0,
      summaryPresented: false,
      customerConfirmed: false,
      staffConfirmed: false,
      announcedTotalPresent: false,
      modificationAfterConfirmation: false,
      currentState: "unknown",
      primaryMessageIds: [],
      ruleIds: ["commercial.state.no_basket"],
      confidence: assessment2("unknown", 0.2, ["commercial.state.no_basket"], []),
      needsHumanReview: true,
      humanReviewReasons: ["no_basket_state_for_case"]
    };
  }
  const latest = baskets[baskets.length - 1];
  const latestSummaryEvent = summaryEvents.filter((e) => e.basketVersion === latest.version).pop() ?? null;
  const latestConfirmationEvent = customerConfirmationEvents.filter((e) => e.basketVersion === latest.version).pop() ?? null;
  const latestStaffConfirmationEvent = staffFinalConfirmationEvents.filter((e) => e.basketVersion === latest.version).pop() ?? null;
  const summaryPresented = latestSummaryEvent !== null;
  const customerConfirmed = latest.confirmedByCustomerAt !== null || latest.status === "confirmed";
  const staffConfirmed = latest.confirmedAt !== null;
  const announcedTotalPresent = latest.announcedTotal !== null;
  const modificationAfterConfirmation = baskets.some(
    (b, i) => i < baskets.length - 1 && b.confirmedByCustomerAt !== null
  );
  const ruleIds = [];
  const humanReviewReasons = [];
  let currentState;
  if (latest.status === "cancelled") {
    currentState = "rejected";
    ruleIds.push("commercial.state.rejected_whole_basket");
  } else if (staffConfirmed && customerConfirmed) {
    currentState = "commercial_confirmation_complete";
    ruleIds.push(summaryPresented ? "commercial.state.complete" : "commercial.state.confirmed_without_formal_summary");
  } else if (customerConfirmed && !staffConfirmed) {
    currentState = "customer_confirmed";
    ruleIds.push("commercial.state.customer_confirmed_awaiting_staff");
  } else if (summaryPresented && !customerConfirmed) {
    currentState = "awaiting_customer_confirmation";
    ruleIds.push("commercial.state.awaiting_customer_confirmation");
  } else if (modificationAfterConfirmation && !customerConfirmed) {
    currentState = "modified_after_confirmation";
    ruleIds.push("commercial.state.modified_after_confirmation");
  } else if (latest.status === "draft") {
    currentState = "basket_in_progress";
    ruleIds.push("commercial.state.basket_in_progress");
  } else {
    currentState = "unknown";
    ruleIds.push("commercial.state.unresolved");
    humanReviewReasons.push("commercial_confirmation_state_unresolved");
  }
  const needsHumanReview = humanReviewReasons.length > 0;
  const primaryMessageIds = Array.from(
    new Set(
      [
        latestSummaryEvent?.messageId,
        latestConfirmationEvent?.messageId,
        latestStaffConfirmationEvent?.messageId
      ].filter((id) => Boolean(id))
    )
  );
  if (primaryMessageIds.length === 0) primaryMessageIds.push(...latest.sourceMessageIds);
  const evidence = [
    ...latestSummaryEvent ? latestSummaryEvent.evidence : [],
    ...latestConfirmationEvent ? latestConfirmationEvent.evidence : [],
    ...latestStaffConfirmationEvent ? latestStaffConfirmationEvent.evidence : []
  ];
  const level = currentState === "unknown" ? "unknown" : currentState === "commercial_confirmation_complete" ? "strongly_inferred" : "weakly_inferred";
  const score = currentState === "unknown" ? 0.3 : currentState === "commercial_confirmation_complete" ? 0.85 : 0.55;
  return {
    caseId,
    basketId: latest.basketId,
    basketVersion: latest.version,
    summaryPresented,
    customerConfirmed,
    staffConfirmed,
    announcedTotalPresent,
    modificationAfterConfirmation,
    currentState,
    primaryMessageIds,
    ruleIds,
    confidence: assessment2(level, score, ruleIds, evidence),
    needsHumanReview,
    humanReviewReasons
  };
}
function assessOrderConfirmationProtocol(commercial) {
  const summaryCompliant = commercial.summaryPresented;
  const announcedTotalCompliant = commercial.announcedTotalPresent;
  const customerConfirmationCompliant = commercial.customerConfirmed;
  const staffFinalConfirmationCompliant = commercial.staffConfirmed;
  const missingProtocolSteps = [];
  if (!summaryCompliant) missingProtocolSteps.push("final_basket_summary");
  if (!announcedTotalCompliant) missingProtocolSteps.push("announced_total");
  if (!customerConfirmationCompliant) missingProtocolSteps.push("customer_final_confirmation");
  if (!staffFinalConfirmationCompliant) missingProtocolSteps.push("staff_final_confirmation");
  return {
    caseId: commercial.caseId,
    basketId: commercial.basketId,
    basketVersion: commercial.basketVersion,
    summaryCompliant,
    announcedTotalCompliant,
    customerConfirmationCompliant,
    staffFinalConfirmationCompliant,
    protocolCompliant: missingProtocolSteps.length === 0,
    missingProtocolSteps
  };
}
function deriveOrderConfirmationProtocolApplicability(params) {
  const { caseType, commercial, hasMeaningfulBasketItems, historicalClosure } = params;
  if (caseType === "complaint" || caseType === "follow_up") return "not_applicable";
  const formalOrderClosingReached = commercial.currentState === "awaiting_customer_confirmation" || commercial.currentState === "customer_confirmed" || commercial.currentState === "modified_after_confirmation" || commercial.currentState === "commercial_confirmation_complete" || commercial.currentState === "rejected";
  if (formalOrderClosingReached) return "applicable";
  const hasRealCommercialSignal = hasMeaningfulBasketItems || historicalClosure.purchaseIntentDetected;
  switch (historicalClosure.closureLevel) {
    case "explicit":
      return "applicable";
    case "strongly_inferred":
      return historicalClosure.needsHumanReview ? "unknown" : "applicable";
    case "weakly_inferred":
      if (historicalClosure.basketReconstructable && (historicalClosure.customerAcceptanceDetected || historicalClosure.staffFulfillmentIntentDetected)) {
        return "unknown";
      }
      return hasRealCommercialSignal ? "not_reached" : "not_applicable";
    case "not_closed":
    case "unknown":
    default:
      return hasRealCommercialSignal ? "not_reached" : "not_applicable";
  }
}

// src/lib/salesIntelligence/phoneticInvoiceLineMatch.ts
var ARABIC_CLASS = {
  \u0628: "b",
  \u067E: "b",
  \u062A: "t",
  \u0637: "t",
  \u062B: "s",
  \u0633: "s",
  \u0635: "s",
  \u0632: "s",
  \u0630: "s",
  \u0638: "s",
  \u0634: "s",
  \u062C: "g",
  \u063A: "g",
  \u06AF: "g",
  \u062E: "k",
  \u0642: "k",
  \u0643: "k",
  \u062F: "d",
  \u0636: "d",
  \u0631: "r",
  \u0641: "f",
  \u06A4: "f",
  \u0644: "l",
  \u0645: "m",
  \u0646: "n"
};
var ARABIC_STOP_WORDS = /* @__PURE__ */ new Set([
  "\u062D\u0642\u0646\u0647",
  "\u062D\u0642\u0646",
  "\u062D\u0642\u0646\u0629",
  "\u0634\u0631\u064A\u0637",
  "\u0634\u0631\u0627\u064A\u0637",
  "\u0639\u0644\u0628\u0647",
  "\u0639\u0644\u0628\u0629",
  "\u0639\u0644\u0628",
  "\u0643\u0631\u064A\u0645",
  "\u0646\u0642\u0637",
  "\u0646\u0642\u0637\u0647",
  "\u0634\u0631\u0627\u0628",
  "\u0627\u0642\u0631\u0627\u0635",
  "\u0628\u0631\u0634\u0627\u0645",
  "\u0644\u0628\u0648\u0633",
  "\u0627\u0645\u0628\u0648\u0644",
  "\u0641\u0648\u0627\u0631",
  "\u0627\u0643\u064A\u0627\u0633",
  "\u0643\u064A\u0633",
  "\u062C\u0644",
  "\u062F\u0647\u0627\u0646",
  "\u0628\u062E\u0627\u062E",
  "\u0642\u0637\u0631\u0647",
  "\u0642\u0637\u0631\u0629",
  "\u0643\u0628\u0633\u0648\u0644",
  "\u0627\u0637\u0641\u0627\u0644",
  "\u0643\u0628\u0627\u0631",
  "\u0639\u0627\u064A\u0632",
  "\u0639\u0627\u064A\u0632\u0647",
  "\u0639\u0627\u0648\u0632",
  "\u0639\u0627\u0648\u0632\u0647",
  "\u0645\u062D\u062A\u0627\u062C",
  "\u0645\u062D\u062A\u0627\u062C\u0647",
  "\u0645\u062D\u062A\u0627\u062C\u0629",
  "\u0643\u0646\u062A",
  "\u0648\u0627\u062D\u062F\u0647",
  "\u0648\u0627\u062D\u062F",
  "\u0627\u062A\u0646\u064A\u0646",
  "\u0628\u062A\u0627\u0639",
  "\u0628\u062A\u0627\u0639\u062A",
  "\u0627\u0644\u0635\u0646\u0641",
  "\u0627\u0644\u0639\u0644\u0627\u062C",
  "\u0627\u0644\u062F\u0648\u0627",
  "\u0627\u0644\u062F\u0648\u0627\u0621",
  "\u0628\u0643\u0627\u0645",
  "\u0633\u0639\u0631\u0647",
  "\u0633\u0639\u0631\u0647\u0627",
  "\u0645\u0645\u0643\u0646",
  "\u0644\u0648",
  "\u0633\u0645\u062D\u062A"
]);
function latinSkeleton(word) {
  const w = word.toLowerCase().replace(/ph/g, "f").replace(/th/g, "t").replace(/sh/g, "s").replace(/ch/g, "k").replace(/c(?=[eiy])/g, "s").replace(/x/g, "ks");
  let out = "";
  for (const ch of w) {
    if ("bp".includes(ch)) out += "b";
    else if (ch === "t") out += "t";
    else if (ch === "d") out += "d";
    else if ("gj".includes(ch)) out += "g";
    else if ("kqc".includes(ch)) out += "k";
    else if ("sz".includes(ch)) out += "s";
    else if ("fv".includes(ch)) out += "f";
    else if ("lmnr".includes(ch)) out += ch;
  }
  return out.replace(/(.)\1+/g, "$1");
}
function arabicSkeleton(word) {
  const w = word.replace(/^(?:وال|بال|فال|ال)(?=.{3,})/u, "");
  let out = "";
  for (const ch of w) out += ARABIC_CLASS[ch] ?? "";
  return out.replace(/(.)\1+/g, "$1");
}
function productNameSkeletons(name) {
  const words = String(name ?? "").replace(/[أإآ]/g, "\u0627").replace(/ى/g, "\u064A").replace(/ة/g, "\u0647").split(/[^\p{L}]+/u).filter(Boolean);
  const skeletons = [];
  for (const word of words) {
    if (ARABIC_STOP_WORDS.has(word)) continue;
    const skeleton = /[؀-ۿ]/.test(word) ? arabicSkeleton(word) : latinSkeleton(word);
    if (skeleton.length >= 3) skeletons.push(skeleton);
  }
  return skeletons;
}
function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}
function skeletonsAgree(a, b) {
  if (a === b) return true;
  return Math.min(a.length, b.length) >= 5 && editDistance(a, b) <= 1;
}
function findPhoneticInvoiceLine(basketProductNameRaw, invoiceLines) {
  const basket = productNameSkeletons(basketProductNameRaw);
  if (basket.length === 0) return null;
  const hits = invoiceLines.filter((line) => {
    const brand = productNameSkeletons(line.productNameRaw)[0];
    return Boolean(brand) && basket.some((skeleton) => skeletonsAgree(skeleton, brand));
  });
  return hits.length === 1 ? hits[0] : null;
}

// src/lib/salesIntelligence/saleAttributionEngine.ts
var TIME_MATCH_BANDS = {
  veryStrongMaxMinutes: 30,
  strongMaxMinutes: 120,
  moderateMaxMinutes: 360,
  /** "same day" ceiling — beyond this, next-day+ is `very_weak` unless direct evidence exists. */
  weakMaxMinutes: 1440,
  /** An invoice meaningfully PRE-DATING the case's own end is chronologically backwards — flagged, not silently averaged in. Small negative values are tolerated as clock-skew noise. */
  temporalInversionGraceMinutes: 10
};
var AMOUNT_MATCH_TOLERANCE = {
  absoluteEgp: 20,
  relativeFraction: 0.02
};
var ATTRIBUTION_FACTOR_WEIGHTS = {
  customerIdMatch: 0.3,
  phoneMatch: 0.2,
  branchExactCanonical: 0.1,
  branchAlias: 0.07,
  timeVeryStrong: 0.15,
  timeStrong: 0.1,
  timeModerate: 0.05,
  timeWeak: 0.02,
  announcedTotalExact: 0.15,
  announcedTotalNear: 0.1,
  basketValueExact: 0.08,
  basketValueNear: 0.05,
  staffSame: 0.05,
  staffCompatible: 0.02,
  legacyMatch: 0.08,
  productMatch: 0.05,
  // Exact pharmacy customer code is a real identity signal even when the invoice has no
  // customer_id; it supports ranking/review but never satisfies the identity gate for official use.
  customerCodeExact: 0.15,
  customerNameMatch: 0.03,
  quantityMatch: 0.03
};
var ATTRIBUTION_LEVEL_THRESHOLDS = {
  stronglyInferredMinScore: 0.55,
  weaklyInferredMinScore: 0.2
};
var AMBIGUITY_SCORE_MARGIN = 0.05;
var CANONICAL_BRANCH_LABELS = /* @__PURE__ */ new Set(["\u0641\u0631\u0639 \u0634\u0643\u0631\u064A", "\u0641\u0631\u0639 \u0627\u0644\u0634\u0627\u0645\u064A"]);
var UNKNOWN_BRANCH_LABEL = normalizeBranchName("");
var unavailableInvoiceItemEvidenceProvider = {
  getItemsForInvoice: () => "unavailable"
};
function cleanText2(value) {
  return String(value ?? "").trim();
}
function firstValue2(row, keys) {
  for (const key of keys) {
    const value = row[key];
    if (value !== void 0 && value !== null && cleanText2(value) !== "") return value;
  }
  return null;
}
function getInvoiceRowId(row) {
  return cleanText2(firstValue2(row, ["id", "invoice_number", "invoice_no"]));
}
function getInvoiceRowNumber(row) {
  return cleanText2(firstValue2(row, ["invoice_number", "invoice_no"])) || null;
}
function getInvoiceCustomerId(row) {
  return cleanText2(firstValue2(row, ["customer_id"])) || null;
}
function getInvoiceCustomerPhone(row) {
  return cleanText2(firstValue2(row, ["customer_phone", "phone", "whatsapp_phone"])) || null;
}
function getInvoiceCustomerCode(row) {
  return normalizeDawaaCustomerCode(firstValue2(row, ["customer_code"]));
}
function getInvoiceCustomerName(row) {
  return cleanText2(firstValue2(row, ["customer_name"])) || null;
}
var INVOICE_NAME_COMMERCIAL_ANNOTATION = /[(（]\s*(?:p\s*-?\s*[0-9]{1,6}|[0-9]{1,6}\s*p|p|[0-9]{0,3}(?:\.[0-9]+)?\s*%|disc|points|بوينتس|vip|v)\s*[)）]/giu;
function normalizeCustomerNameForInvoiceMatch(value) {
  return String(value ?? "").replace(INVOICE_NAME_COMMERCIAL_ANNOTATION, " ").trim().toLowerCase().replace(/^(?:(?:د|دكتور|الدكتور|دكتورة|الدكتورة|دكتوره|الدكتوره|الحاج(?:ة)?|السيد(?:ة)?|استاذ(?:ة)?|الأستاذ(?:ة)?|الاستاذ(?:ة)?)(?:\s*[/.-]\s*|\s+))+/i, "").replace(/[أإآ]/g, "\u0627").replace(/ى/g, "\u064A").replace(/ة/g, "\u0647").replace(/[\u064B-\u065F]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
function getInvoiceStaffId(row, resolveInvoiceStaffIdByName) {
  const staffId = cleanText2(firstValue2(row, ["staff_id"]));
  if (staffId) return staffId;
  if (!resolveInvoiceStaffIdByName) return null;
  const resolvedStaffIds = new Set(
    ["seller_name", "staff_name"].map((key) => cleanText2(row[key])).filter(Boolean).map((name) => resolveInvoiceStaffIdByName(name)).filter((resolved) => Boolean(resolved))
  );
  return resolvedStaffIds.size === 1 ? [...resolvedStaffIds][0] : null;
}
function isDraftLikeZeroInvoice(row) {
  const explicitAmountValue = firstValue2(row, [
    "net_amount",
    "net_total",
    "total_amount",
    "amount",
    "gross_amount",
    "discounted_amount"
  ]);
  if (explicitAmountValue == null) return false;
  const amount = Number(explicitAmountValue);
  if (!Number.isFinite(amount)) return false;
  const closeValue = firstValue2(row, ["close_datetime", "close_time"]);
  return amount <= 0 && !closeValue;
}
function getInvoiceDateTimeForAttribution(row) {
  const preciseRaw = firstValue2(row, ["invoice_datetime", "close_datetime"]);
  if (preciseRaw) {
    const iso = parseInvoiceDateTime(preciseRaw);
    if (iso) return { iso, precise: true };
  }
  const dayRaw = firstValue2(row, ["sale_date", "invoice_date", "date"]);
  if (dayRaw) {
    const iso = parseInvoiceDateTime(dayRaw);
    if (iso) return { iso, precise: false };
  }
  return { iso: null, precise: false };
}
function normalizeProductNameForMatch(name) {
  return name.trim().toLowerCase().replace(/[أإآ]/g, "\u0627").replace(/ى/g, "\u064A").replace(/ة/g, "\u0647").replace(/\s+/g, " ");
}
function classifyIdentity(ctx, row) {
  const invoiceCustomerId = getInvoiceCustomerId(row);
  const caseCode = normalizeDawaaCustomerCode(ctx.customerCode);
  const invoiceCode = getInvoiceCustomerCode(row);
  const customerCodeMatch = Boolean(caseCode && invoiceCode && caseCode === invoiceCode);
  const caseName = normalizeCustomerNameForInvoiceMatch(ctx.customerName);
  const invoiceName = normalizeCustomerNameForInvoiceMatch(getInvoiceCustomerName(row));
  const customerNameMatch = Boolean(caseName && invoiceName && caseName === invoiceName);
  const customerIdMatch = Boolean(ctx.customerId && invoiceCustomerId && ctx.customerId === invoiceCustomerId);
  const casePhone = ctx.customerPhone ? normalizeEgyptianCustomerPhone(ctx.customerPhone) : "";
  const invoicePhone = getInvoiceCustomerPhone(row);
  const invoicePhoneNormalized = invoicePhone ? normalizeEgyptianCustomerPhone(invoicePhone) : "";
  const phoneMatch = Boolean(
    casePhone && invoicePhoneNormalized && isValidEgyptianCustomerMobile(casePhone) && casePhone === invoicePhoneNormalized
  );
  let identityConflict = "none";
  if (phoneMatch && ctx.customerId && invoiceCustomerId && ctx.customerId !== invoiceCustomerId) {
    identityConflict = "phone_vs_customer_id_conflict";
  }
  return { customerIdMatch, phoneMatch, identityConflict, customerCodeMatch, customerNameMatch };
}
function classifyBranch(ctx, row) {
  if (ctx.branchEvidenceConflict) return "mismatch";
  const caseRawText = cleanText2(ctx.branchNameRaw);
  const warehouseLabel = normalizeBranchName("\u0627\u0644\u0645\u062E\u0632\u0646");
  const caseNormalized = caseRawText && normalizeBranchName(caseRawText) !== warehouseLabel ? normalizeBranchName(caseRawText) : null;
  const invoiceRawText = cleanText2(firstValue2(row, ["branch_name", "branch"]));
  const invoiceNormalized = invoiceRawText && normalizeBranchName(invoiceRawText) !== warehouseLabel ? normalizeBranchName(invoiceRawText) : null;
  if (!caseNormalized || !invoiceNormalized || caseNormalized === UNKNOWN_BRANCH_LABEL || invoiceNormalized === UNKNOWN_BRANCH_LABEL) {
    return "unknown";
  }
  if (caseNormalized !== invoiceNormalized) return "mismatch";
  return CANONICAL_BRANCH_LABELS.has(caseNormalized) ? "exact_canonical" : "normalized_alias_match";
}
function classifyTime(ctx, row) {
  const { iso: invoiceIso, precise } = getInvoiceDateTimeForAttribution(row);
  if (!invoiceIso) return { timeDistanceMinutes: null, timeMatchStrength: "unknown", temporalInversion: false };
  const invoiceMs = new Date(invoiceIso).getTime();
  const startMs = ctx.caseStartedAt ? new Date(ctx.caseStartedAt).getTime() : NaN;
  const endMsRaw = ctx.caseEndedAt ? new Date(ctx.caseEndedAt).getTime() : NaN;
  const hasStart = Number.isFinite(startMs);
  const hasEnd = Number.isFinite(endMsRaw);
  if (!Number.isFinite(invoiceMs) || !hasStart && !hasEnd) {
    return { timeDistanceMinutes: null, timeMatchStrength: "unknown", temporalInversion: false };
  }
  const effectiveStartMs = hasStart ? startMs : endMsRaw;
  const effectiveEndMs = hasEnd ? Math.max(endMsRaw, effectiveStartMs) : effectiveStartMs;
  let diffMinutes;
  if (invoiceMs < effectiveStartMs) diffMinutes = (invoiceMs - effectiveStartMs) / 6e4;
  else if (invoiceMs <= effectiveEndMs) diffMinutes = 0;
  else diffMinutes = (invoiceMs - effectiveEndMs) / 6e4;
  const absMinutes = Math.abs(diffMinutes);
  const temporalInversion = diffMinutes < -TIME_MATCH_BANDS.temporalInversionGraceMinutes;
  let strength;
  if (temporalInversion) {
    strength = "very_weak";
  } else if (!precise) {
    strength = absMinutes <= TIME_MATCH_BANDS.weakMaxMinutes ? "weak" : "very_weak";
  } else if (absMinutes <= TIME_MATCH_BANDS.veryStrongMaxMinutes) {
    strength = "very_strong";
  } else if (absMinutes <= TIME_MATCH_BANDS.strongMaxMinutes) {
    strength = "strong";
  } else if (absMinutes <= TIME_MATCH_BANDS.moderateMaxMinutes) {
    strength = "moderate";
  } else if (absMinutes <= TIME_MATCH_BANDS.weakMaxMinutes) {
    strength = "weak";
  } else {
    strength = "very_weak";
  }
  return { timeDistanceMinutes: Math.round(diffMinutes), timeMatchStrength: strength, temporalInversion };
}
function classifyAmountMatch(expected, actual) {
  if (expected == null || actual == null) return "not_available";
  const diff = Math.abs(expected - actual);
  if (diff === 0) return "exact";
  const tolerance = Math.max(AMOUNT_MATCH_TOLERANCE.absoluteEgp, expected * AMOUNT_MATCH_TOLERANCE.relativeFraction);
  return diff <= tolerance ? "near_match" : "different";
}
function classifyStaff(ctx, row) {
  const invoiceStaffId = getInvoiceStaffId(row, ctx.resolveInvoiceStaffIdByName);
  if (!invoiceStaffId || ctx.knownStaffIds.length === 0) return "unknown";
  if (ctx.knownStaffIds.includes(invoiceStaffId)) return "same";
  return ctx.knownStaffIds.length > 1 ? "compatible" : "different";
}
function classifyProductEvidence(ctx, row, provider) {
  const items = provider.getItemsForInvoice(getInvoiceRowId(row), getInvoiceRowNumber(row));
  const resolvableBasketItems = ctx.activeBasketItems.filter(
    (item) => !item.resolutionStatus || item.resolutionStatus === "proven" || item.resolutionStatus === "partially_proven"
  );
  if (items === "unavailable" || resolvableBasketItems.length === 0) {
    return { productMatch: "unavailable", quantityMatch: "unavailable", productCoverage: "unavailable", lineMatches: [] };
  }
  const sellableItems = items.filter(
    (item) => item.quantity != null && Number(item.quantity) > 0
  );
  const invoiceByProductId = new Map(
    sellableItems.filter((i) => i.productId).map((i) => [String(i.productId), i])
  );
  const invoiceByName = new Map(
    sellableItems.map((i) => [normalizeProductNameForMatch(i.productNameRaw), i])
  );
  const invoiceByCode = new Map(
    sellableItems.filter((i) => cleanText2(i.productCode)).map((i) => [cleanText2(i.productCode).toLowerCase(), i])
  );
  const matchedPairs = resolvableBasketItems.map((basketItem) => {
    const canonical = basketItem.productId ? invoiceByProductId.get(String(basketItem.productId)) : null;
    const byCode = canonical ?? (cleanText2(basketItem.productCode) ? invoiceByCode.get(cleanText2(basketItem.productCode).toLowerCase()) : void 0);
    const byName = byCode ?? invoiceByName.get(normalizeProductNameForMatch(basketItem.productNameRaw));
    const matchedBy = canonical ? "product_id" : byCode ? "product_code" : "name";
    return byName ? { basketItem, invoiceItem: byName, matchedBy } : null;
  }).filter(Boolean);
  const usedLines = new Set(matchedPairs.map(({ invoiceItem }) => invoiceItem));
  const phoneticPairs = resolvableBasketItems.filter((basketItem) => !basketItem.productId && !cleanText2(basketItem.productCode) && !(basketItem.catalogCandidateCount ?? 0) && !matchedPairs.some((pair) => pair.basketItem === basketItem)).map((basketItem) => {
    const invoiceItem = findPhoneticInvoiceLine(
      basketItem.productNameRaw,
      sellableItems.filter((line) => !usedLines.has(line))
    );
    if (!invoiceItem) return null;
    usedLines.add(invoiceItem);
    return { basketItem, invoiceItem, matchedBy: "name_phonetic" };
  }).filter(Boolean);
  const productMatch = matchedPairs.length > 0 ? "available_match" : phoneticPairs.length > 0 ? "unavailable" : "available_mismatch";
  let quantityMatch = "unavailable";
  if (matchedPairs.length > 0) {
    const allQuantitiesAgree = matchedPairs.every(
      ({ basketItem, invoiceItem }) => basketItem.quantity == null || invoiceItem.quantity == null || basketItem.quantity === invoiceItem.quantity
    );
    quantityMatch = allQuantitiesAgree ? "available_match" : "available_mismatch";
  }
  const unresolvedBasketItems = ctx.activeBasketItems.length - resolvableBasketItems.length;
  const productCoverage = matchedPairs.length === 0 ? phoneticPairs.length > 0 ? "unavailable" : "none" : matchedPairs.length === resolvableBasketItems.length && unresolvedBasketItems === 0 ? "full" : "partial";
  const lineMatches = [...matchedPairs, ...phoneticPairs].map(({ basketItem, invoiceItem, matchedBy }) => ({
    basketProductNameRaw: basketItem.productNameRaw,
    invoiceProductNameRaw: invoiceItem.productNameRaw,
    invoiceProductCode: cleanText2(invoiceItem.productCode) || null,
    matchedBy,
    caseQuantity: basketItem.quantity ?? null,
    invoiceQuantity: invoiceItem.quantity == null ? null : Number(invoiceItem.quantity),
    quantityAgrees: basketItem.quantity == null || invoiceItem.quantity == null ? null : basketItem.quantity === Number(invoiceItem.quantity)
  }));
  return { productMatch, quantityMatch, productCoverage, lineMatches };
}
function classifyLegacyMatch(ctx, row) {
  const invoiceId2 = getInvoiceRowId(row);
  const invoiceNumber2 = getInvoiceRowNumber(row);
  if (ctx.legacyMatchedInvoiceId && ctx.legacyMatchedInvoiceId === invoiceId2) return true;
  if (ctx.legacyMatchedInvoiceNumber && invoiceNumber2 && ctx.legacyMatchedInvoiceNumber === invoiceNumber2) return true;
  return false;
}
function hasUniqueCanonicalProductQuantityMatchForInvoice(ctx, row, provider) {
  const invoiceItems = provider.getItemsForInvoice(getInvoiceRowId(row), getInvoiceRowNumber(row));
  if (invoiceItems === "unavailable") return false;
  const sellableItems = invoiceItems.filter((item) => item.quantity != null && Number(item.quantity) > 0);
  let hasQuantityConfirmedMatch = false;
  let hasKnownQuantityConflict = false;
  for (const basketItem of ctx.activeBasketItems) {
    if (basketItem.resolutionStatus === "unknown" || basketItem.resolutionStatus === "contradicted") continue;
    if (basketItem.quantity == null || !basketItem.productId && !cleanText2(basketItem.productCode)) continue;
    let matches = [];
    if (basketItem.productId) {
      matches = sellableItems.filter((item) => item.productId && String(item.productId) === String(basketItem.productId));
      if (matches.length > 1) continue;
    }
    if (matches.length === 0 && cleanText2(basketItem.productCode)) {
      const code = cleanText2(basketItem.productCode).toLowerCase();
      const codeMatches = sellableItems.filter((item) => cleanText2(item.productCode).toLowerCase() === code);
      if (basketItem.productId && codeMatches.some((item) => item.productId && String(item.productId) !== String(basketItem.productId))) {
        hasKnownQuantityConflict = true;
        continue;
      }
      matches = codeMatches;
      if (matches.length > 1) continue;
    }
    if (matches.length !== 1) continue;
    const invoiceQuantity = Number(matches[0].quantity);
    if (!Number.isFinite(invoiceQuantity)) continue;
    if (Number(basketItem.quantity) === invoiceQuantity) hasQuantityConfirmedMatch = true;
    else hasKnownQuantityConflict = true;
  }
  return hasQuantityConfirmedMatch && !hasKnownQuantityConflict;
}
function qualifiesForAutomaticInvoiceLink(ctx, row, provider) {
  if (!ctx.customerId) return false;
  const caseCode = normalizeDawaaCustomerCode(ctx.customerCode);
  const invoiceCode = getInvoiceCustomerCode(row);
  if (!caseCode || !invoiceCode || caseCode !== invoiceCode) return false;
  const caseName = normalizeCustomerNameForInvoiceMatch(ctx.customerName);
  const invoiceName = normalizeCustomerNameForInvoiceMatch(getInvoiceCustomerName(row));
  if (!caseName || !invoiceName || caseName !== invoiceName) return false;
  const invoiceCustomerId = getInvoiceCustomerId(row);
  if (invoiceCustomerId && invoiceCustomerId !== ctx.customerId) return false;
  const branchMatch = classifyBranch(ctx, row);
  if (branchMatch === "mismatch") return false;
  const time3 = classifyTime(ctx, row);
  if (time3.temporalInversion) return false;
  const exactTransactionalIdentity = Boolean(
    invoiceCustomerId === ctx.customerId && (branchMatch === "exact_canonical" || branchMatch === "normalized_alias_match")
  );
  const boundedTransactionTime = time3.timeMatchStrength === "strong" || time3.timeMatchStrength === "moderate";
  if (time3.timeMatchStrength !== "very_strong" && !(exactTransactionalIdentity && boundedTransactionTime)) return false;
  if (!getInvoiceRowNumber(row) || isDraftLikeZeroInvoice(row)) return false;
  if (!hasStableInvoiceRowId(row)) return false;
  if (ctx.commercialConfirmation.currentState === "rejected") return false;
  return hasUniqueCanonicalProductQuantityMatchForInvoice(ctx, row, provider);
}
function hasStableInvoiceRowId(row) {
  return cleanText2(row.id) !== "";
}
function classifyDirectLinks(ctx, row) {
  const invoiceId2 = getInvoiceRowId(row);
  const invoiceNumber2 = getInvoiceRowNumber(row);
  const stableId = hasStableInvoiceRowId(row);
  const directInvoiceLink = Boolean(
    stableId && (ctx.trustedInvoiceId && ctx.trustedInvoiceId === invoiceId2 || !ctx.trustedInvoiceId && ctx.trustedInvoiceNumber && invoiceNumber2 && ctx.trustedInvoiceNumber === invoiceNumber2 && (classifyBranch(ctx, row) === "exact_canonical" || classifyBranch(ctx, row) === "normalized_alias_match"))
  );
  return { directOrderLink: false, directInvoiceLink };
}
function scoreCandidate(input) {
  const W = ATTRIBUTION_FACTOR_WEIGHTS;
  let score = 0;
  const factors = [];
  const disqualifiers = [];
  if (input.customerIdMatch) {
    score += W.customerIdMatch;
    factors.push("customer_id_match");
  }
  if (input.phoneMatch) {
    if (!input.customerIdMatch) score += W.phoneMatch;
    factors.push("phone_match");
  }
  const strongerIdentityMatched = Boolean(input.customerIdMatch || input.phoneMatch);
  if (input.customerCodeMatch) {
    if (!strongerIdentityMatched) score += W.customerCodeExact;
    factors.push("customer_code_exact");
  }
  if (input.customerNameMatch) {
    if (!strongerIdentityMatched && !input.customerCodeMatch) score += W.customerNameMatch;
    factors.push("customer_name_match");
  }
  if (input.branchMatch === "exact_canonical") {
    score += W.branchExactCanonical;
    factors.push("branch_exact_canonical");
  } else if (input.branchMatch === "normalized_alias_match") {
    score += W.branchAlias;
    factors.push("branch_alias_match");
  } else if (input.branchMatch === "mismatch") {
    disqualifiers.push("branch_mismatch");
  }
  if (input.timeMatchStrength === "very_strong") {
    score += W.timeVeryStrong;
    factors.push("time_very_strong");
  } else if (input.timeMatchStrength === "strong") {
    score += W.timeStrong;
    factors.push("time_strong");
  } else if (input.timeMatchStrength === "moderate") {
    score += W.timeModerate;
    factors.push("time_moderate");
  } else if (input.timeMatchStrength === "weak") {
    score += W.timeWeak;
    factors.push("time_weak");
  }
  if (input.temporalInversion) disqualifiers.push("temporal_inversion_invoice_predates_case");
  if (input.announcedTotalMatch === "exact") {
    score += W.announcedTotalExact;
    factors.push("announced_total_exact");
  } else if (input.announcedTotalMatch === "near_match") {
    score += W.announcedTotalNear;
    factors.push("announced_total_near");
  } else if (input.announcedTotalMatch === "different") {
    disqualifiers.push("announced_total_different");
  }
  if (input.basketValueMatch === "exact") {
    score += W.basketValueExact;
    factors.push("basket_value_exact");
  } else if (input.basketValueMatch === "near_match") {
    score += W.basketValueNear;
    factors.push("basket_value_near");
  }
  if (input.staffMatch === "same") {
    score += W.staffSame;
    factors.push("staff_same");
  } else if (input.staffMatch === "compatible") {
    score += W.staffCompatible;
    factors.push("staff_compatible");
  }
  if (input.legacyEvidenceMatch) {
    score += W.legacyMatch;
    factors.push("legacy_v17_match");
  }
  if (input.productMatch === "available_match") {
    score += W.productMatch;
    factors.push("product_match");
    if (input.quantityMatch === "available_match") {
      score += W.quantityMatch;
      factors.push("quantity_match");
    }
  } else if (input.productMatch === "available_mismatch") {
    disqualifiers.push("product_mismatch");
  }
  if (input.identityConflict !== "none") disqualifiers.push("identity_conflict");
  return { score: Math.min(1, Math.max(0, score)), disqualifiers, factors };
}
function deriveLevel(score, disqualifiers, hasIdentitySignal) {
  if (disqualifiers.includes("identity_conflict")) return "weakly_inferred";
  if (score >= ATTRIBUTION_LEVEL_THRESHOLDS.stronglyInferredMinScore && hasIdentitySignal && disqualifiers.length === 0) {
    return "strongly_inferred";
  }
  if (score >= ATTRIBUTION_LEVEL_THRESHOLDS.weaklyInferredMinScore) return "weakly_inferred";
  return "unknown";
}
function buildEvidenceItems(input) {
  const W = ATTRIBUTION_FACTOR_WEIGHTS;
  const items = [
    {
      kind: "same_customer_id",
      matched: input.identity.customerIdMatch,
      detail: input.identity.customerIdMatch ? "\u062A\u0637\u0627\u0628\u0642 \u062A\u0627\u0645 \u0644\u0645\u0639\u0631\u0641 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u0623\u0633\u0627\u0633\u064A (customer_id)." : "\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0637\u0627\u0628\u0642 \u0644\u0645\u0639\u0631\u0641 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u0623\u0633\u0627\u0633\u064A.",
      weight: input.identity.customerIdMatch ? W.customerIdMatch : 0
    },
    {
      kind: "same_phone",
      matched: input.identity.phoneMatch,
      detail: input.identity.phoneMatch ? "\u062A\u0637\u0627\u0628\u0642 \u062A\u0627\u0645 \u0644\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u0628\u0639\u062F \u0627\u0644\u062A\u0637\u0628\u064A\u0639 \u0627\u0644\u0645\u0635\u0631\u064A." : "\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0637\u0627\u0628\u0642 \u0644\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641.",
      weight: input.identity.phoneMatch && !input.identity.customerIdMatch ? W.phoneMatch : 0
    },
    {
      kind: "same_branch",
      matched: input.branchMatch === "exact_canonical" || input.branchMatch === "normalized_alias_match",
      detail: `\u062A\u0635\u0646\u064A\u0641 \u0645\u0637\u0627\u0628\u0642\u0629 \u0627\u0644\u0641\u0631\u0639: ${input.branchMatch}.`,
      weight: input.branchMatch === "exact_canonical" ? W.branchExactCanonical : input.branchMatch === "normalized_alias_match" ? W.branchAlias : 0
    },
    {
      kind: "time_proximity",
      matched: input.time.timeMatchStrength !== "unknown" && input.time.timeMatchStrength !== "very_weak",
      detail: `\u0627\u0644\u0641\u0627\u0631\u0642 \u0627\u0644\u0632\u0645\u0646\u064A \u0628\u064A\u0646 \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0648\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629: ${input.time.timeDistanceMinutes ?? "\u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641"} \u062F\u0642\u064A\u0642\u0629 (${input.time.timeMatchStrength}).`,
      weight: input.time.timeMatchStrength === "very_strong" ? W.timeVeryStrong : input.time.timeMatchStrength === "strong" ? W.timeStrong : input.time.timeMatchStrength === "moderate" ? W.timeModerate : input.time.timeMatchStrength === "weak" ? W.timeWeak : 0
    },
    {
      kind: "announced_total_match",
      matched: input.announcedTotalMatch === "exact" || input.announcedTotalMatch === "near_match",
      detail: `\u0645\u0637\u0627\u0628\u0642\u0629 \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0645\u0639\u0644\u0646 \u0645\u0642\u0627\u0628\u0644 \u0642\u064A\u0645\u0629 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (${input.invoiceAmount} \u062C\u0646\u064A\u0647): ${input.announcedTotalMatch}.`,
      weight: input.announcedTotalMatch === "exact" ? W.announcedTotalExact : input.announcedTotalMatch === "near_match" ? W.announcedTotalNear : 0
    },
    {
      kind: "basket_value_match",
      matched: input.basketValueMatch === "exact" || input.basketValueMatch === "near_match",
      detail: `\u0645\u0637\u0627\u0628\u0642\u0629 \u0642\u064A\u0645\u0629 \u0627\u0644\u0633\u0644\u0629 \u0627\u0644\u0645\u062D\u0633\u0648\u0628\u0629: ${input.basketValueMatch}.`,
      weight: input.basketValueMatch === "exact" ? W.basketValueExact : input.basketValueMatch === "near_match" ? W.basketValueNear : 0
    },
    {
      kind: input.staffMatch === "same" ? "same_staff" : "compatible_staff",
      matched: input.staffMatch === "same" || input.staffMatch === "compatible",
      detail: `\u062A\u0648\u0627\u0641\u0642 \u0627\u0644\u0645\u0648\u0638\u0641: ${input.staffMatch}.`,
      weight: input.staffMatch === "same" ? W.staffSame : input.staffMatch === "compatible" ? W.staffCompatible : 0
    },
    {
      kind: "product_match",
      matched: input.productMatch === "available_match",
      detail: `\u0623\u062F\u0644\u0629 \u0627\u0644\u0645\u0646\u062A\u062C \u0639\u0644\u0649 \u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u0628\u0646\u062F: ${input.productMatch}.`,
      weight: input.productMatch === "available_match" ? W.productMatch : 0
    },
    {
      kind: "quantity_match",
      matched: input.quantityMatch === "available_match",
      detail: `\u0623\u062F\u0644\u0629 \u0627\u0644\u0643\u0645\u064A\u0629 \u0639\u0644\u0649 \u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u0628\u0646\u062F: ${input.quantityMatch}.`,
      weight: 0
    }
  ];
  if (input.identity.identityConflict !== "none") {
    items.push({
      kind: "identity_conflict",
      matched: true,
      detail: "\u0627\u0644\u0647\u0627\u062A\u0641 \u0645\u062A\u0637\u0627\u0628\u0642 \u0644\u0643\u0646 \u0645\u0639\u0631\u0641 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u064A\u0634\u064A\u0631 \u0625\u0644\u0649 \u0639\u0645\u064A\u0644 \u0645\u062E\u062A\u0644\u0641 \u2014 \u064A\u062A\u0637\u0644\u0628 \u0645\u0631\u0627\u062C\u0639\u0629 \u0628\u0634\u0631\u064A\u0629\u060C \u0644\u0627 \u062A\u062E\u0645\u064A\u0646.",
      weight: 0
    });
  }
  if (input.branchMatch === "mismatch") {
    items.push({
      kind: "branch_mismatch",
      matched: true,
      detail: "\u0641\u0631\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u064A\u062E\u062A\u0644\u0641 \u0639\u0646 \u0641\u0631\u0639 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0627\u0644\u0645\u0639\u0631\u0648\u0641.",
      weight: 0
    });
  }
  if (input.time.temporalInversion) {
    items.push({
      kind: "temporal_inversion",
      matched: true,
      detail: "\u062A\u0627\u0631\u064A\u062E/\u0648\u0642\u062A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u064A\u0633\u0628\u0642 \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0632\u0645\u0646\u064A\u064B\u0627 \u2014 \u0625\u0634\u0627\u0631\u0629 \u063A\u064A\u0631 \u0637\u0628\u064A\u0639\u064A\u0629 \u062A\u0633\u062A\u062D\u0642 \u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629.",
      weight: 0
    });
  }
  if (input.legacyEvidenceMatch) {
    items.push({
      kind: "legacy_v17_match",
      matched: true,
      detail: "\u064A\u062F\u0639\u0645\u0647 \u062F\u0644\u064A\u0644 V17 (\u0631\u0642\u0645/\u0645\u0639\u0631\u0641 \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0637\u0627\u0628\u0642 \u0645\u0646 whatsapp_sales_opportunities_v17) \u2014 \u062F\u0644\u064A\u0644 \u0645\u0633\u0627\u0639\u062F \u0641\u0642\u0637\u060C \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0648\u062D\u062F\u0647.",
      weight: W.legacyMatch
    });
  }
  if (input.directInvoiceLink) {
    items.push({
      kind: "direct_invoice_id",
      matched: true,
      detail: "\u062F\u0644\u064A\u0644 \u0625\u0633\u0646\u0627\u062F \u0645\u0628\u0627\u0634\u0631 \u0645\u0648\u062B\u0648\u0642\u061B \u064A\u062D\u062F\u062F provenance \u0625\u0646 \u0643\u0627\u0646 \u0645\u0637\u0627\u0628\u0642\u0629 \u0622\u0644\u064A\u0629 \u0635\u0627\u0631\u0645\u0629 \u0623\u0648 \u062A\u0623\u0643\u064A\u062F\u064B\u0627 \u064A\u062F\u0648\u064A\u064B\u0627.",
      weight: 1
    });
  }
  if (input.directOrderLink) {
    items.push({ kind: "direct_order_id", matched: true, detail: "\u0631\u0627\u0628\u0637 \u0637\u0644\u0628 \u0645\u0648\u062B\u0648\u0642.", weight: 1 });
  }
  return items;
}
function summarizeEvidenceRef(invoiceId2, matchedFactors) {
  return {
    sourceTable: "sales_invoices",
    sourceId: invoiceId2,
    description: matchedFactors.length > 0 ? `\u0639\u0648\u0627\u0645\u0644 \u0627\u0644\u062A\u0637\u0627\u0628\u0642 \u0627\u0644\u0645\u062A\u062D\u0642\u0642\u0629: ${matchedFactors.join(", ")}.` : "\u0644\u0627 \u062A\u0648\u062C\u062F \u0639\u0648\u0627\u0645\u0644 \u062A\u0637\u0627\u0628\u0642 \u0645\u062A\u062D\u0642\u0642\u0629 \u0644\u0647\u0630\u0647 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u0634\u062D\u0629."
  };
}
function buildAttributionCandidate(ctx, row, itemEvidenceProvider = unavailableInvoiceItemEvidenceProvider, automaticTrustedInvoiceId = null) {
  const invoiceId2 = getInvoiceRowId(row);
  const invoiceNumber2 = getInvoiceRowNumber(row);
  const identity = classifyIdentity(ctx, row);
  const branchMatch = classifyBranch(ctx, row);
  const time3 = classifyTime(ctx, row);
  const invoiceAmount = getInvoiceAmount(row);
  const announcedTotalMatch = classifyAmountMatch(ctx.activeAnnouncedTotal?.amount ?? null, invoiceAmount);
  const basketValueMatch = classifyAmountMatch(ctx.activeBasketValue, invoiceAmount);
  const staffMatch = classifyStaff(ctx, row);
  const { productMatch, quantityMatch, productCoverage, lineMatches } = classifyProductEvidence(ctx, row, itemEvidenceProvider);
  const hasUniqueCanonicalProductQuantityMatch = hasUniqueCanonicalProductQuantityMatchForInvoice(ctx, row, itemEvidenceProvider);
  const legacyEvidenceMatch = classifyLegacyMatch(ctx, row);
  const directLinks = classifyDirectLinks(ctx, row);
  const automaticDirectInvoiceLink = Boolean(automaticTrustedInvoiceId && automaticTrustedInvoiceId === invoiceId2);
  const directOrderLink = directLinks.directOrderLink;
  const directInvoiceLink = directLinks.directInvoiceLink || automaticDirectInvoiceLink;
  const { score, disqualifiers, factors } = scoreCandidate({
    customerIdMatch: identity.customerIdMatch,
    phoneMatch: identity.phoneMatch,
    identityConflict: identity.identityConflict,
    branchMatch,
    timeMatchStrength: time3.timeMatchStrength,
    temporalInversion: time3.temporalInversion,
    announcedTotalMatch,
    basketValueMatch,
    staffMatch,
    legacyEvidenceMatch,
    productMatch,
    customerCodeMatch: identity.customerCodeMatch,
    customerNameMatch: identity.customerNameMatch,
    quantityMatch
  });
  if (isDraftLikeZeroInvoice(row)) {
    disqualifiers.push("draft_zero_invoice");
  }
  const invoiceCustomerId = getInvoiceCustomerId(row);
  if (ctx.customerId && invoiceCustomerId && ctx.customerId !== invoiceCustomerId) {
    disqualifiers.push("canonical_customer_id_mismatch");
  }
  const caseCode = normalizeDawaaCustomerCode(ctx.customerCode);
  const invoiceCode = getInvoiceCustomerCode(row);
  if (caseCode && invoiceCode && caseCode !== invoiceCode) {
    disqualifiers.push("customer_code_mismatch");
  }
  const caseName = normalizeCustomerNameForInvoiceMatch(ctx.customerName);
  const invoiceName = normalizeCustomerNameForInvoiceMatch(getInvoiceCustomerName(row));
  if (caseName && invoiceName && caseName !== invoiceName) {
    disqualifiers.push("customer_name_mismatch");
  }
  const hasIdentitySignal = identity.customerIdMatch || identity.phoneMatch;
  const level = directInvoiceLink ? "proven" : deriveLevel(score, disqualifiers, hasIdentitySignal);
  const ruleIds = [
    `attribution.level.${level}`,
    ...ctx.branchEvidenceConflict ? ["attribution.branch.case_evidence_conflict"] : [],
    ...factors.map((f) => `attribution.factor.${f}`),
    ...automaticDirectInvoiceLink ? ["attribution.trusted.automatic_customer_code_name_time_items_unique"] : [],
    ...productCoverage === "partial" ? ["attribution.product.partial_basket_coverage"] : []
  ];
  const evidence = buildEvidenceItems({
    identity,
    branchMatch,
    time: time3,
    announcedTotalMatch,
    basketValueMatch,
    staffMatch,
    productMatch,
    quantityMatch,
    legacyEvidenceMatch,
    directOrderLink,
    directInvoiceLink,
    invoiceAmount
  });
  const confidenceAssessment = {
    level,
    score: directInvoiceLink ? 1 : score,
    ruleIds,
    evidence: [summarizeEvidenceRef(invoiceId2, factors)]
  };
  return {
    caseId: ctx.caseId,
    invoiceId: invoiceId2,
    invoiceNumber: invoiceNumber2,
    customerIdMatch: identity.customerIdMatch,
    phoneMatch: identity.phoneMatch,
    identityConflict: identity.identityConflict,
    branchMatch,
    timeDistanceMinutes: time3.timeDistanceMinutes,
    timeMatchStrength: time3.timeMatchStrength,
    staffMatch,
    announcedTotalMatch,
    basketValueMatch,
    productMatch,
    quantityMatch,
    legacyEvidenceMatch,
    directOrderLink,
    directInvoiceLink,
    hasUniqueCanonicalProductQuantityMatch,
    evidence,
    ruleIds,
    confidenceAssessment,
    disqualifiers,
    customerCodeMatch: identity.customerCodeMatch,
    customerNameMatch: identity.customerNameMatch,
    productCoverage,
    lineMatches,
    invoiceBranch: cleanText2(firstValue2(row, ["branch_name", "branch"])) ? normalizeBranchName(cleanText2(firstValue2(row, ["branch_name", "branch"]))) : null
  };
}
var STRONG_CANDIDATE_MIN_LEAD = 0.15;
function recommendInvoiceCandidate(top, second, context) {
  if (!top) return { level: "none", reasons: [], missing: ["\u0644\u0627 \u062A\u0648\u062C\u062F \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0631\u0634\u062D\u0629 \u0644\u0647\u0630\u0647 \u0627\u0644\u062D\u0627\u0644\u0629"] };
  const reasons = [];
  const missing = [];
  const check = (ok, met, gap) => ok ? reasons.push(met) : missing.push(gap);
  const lead = second ? top.confidenceAssessment.score - second.confidenceAssessment.score : 1;
  const uniqueCode = Boolean(top.customerCodeMatch) && context.sameCodeCandidates === 1 && context.candidatePoolComplete !== false;
  check(
    uniqueCode,
    "\u0643\u0648\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0637\u0627\u0628\u0642 \u062A\u0645\u0627\u0645\u064B\u0627 \u0648\u0647\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0648\u062D\u064A\u062F\u0629 \u0628\u0647\u0630\u0627 \u0627\u0644\u0643\u0648\u062F \u0641\u064A \u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u062D\u0627\u0644\u0629",
    context.candidatePoolComplete === false ? "\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629 \u0628\u0633\u0628\u0628 \u062D\u062F \u0627\u0644\u0642\u0631\u0627\u0621\u0629\u061B \u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u062B\u0628\u0627\u062A \u0627\u0644\u062A\u0641\u0631\u062F" : top.customerCodeMatch ? "\u0623\u0643\u062B\u0631 \u0645\u0646 \u0641\u0627\u062A\u0648\u0631\u0629 \u0628\u0646\u0641\u0633 \u0643\u0648\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u062D\u0627\u0644\u0629" : "\u0643\u0648\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0637\u0627\u0628\u0642 \u0623\u0648 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F"
  );
  check(
    Boolean(top.customerNameMatch),
    top.customerCodeMatch ? "\u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0637\u0627\u0628\u0642 \u0628\u0639\u062F \u0627\u0644\u062A\u0637\u0628\u064A\u0639 \u2014 \u064A\u0624\u064A\u062F \u0646\u0641\u0633 \u0647\u0648\u064A\u0629 \u0627\u0644\u0643\u0648\u062F \u0648\u0644\u0627 \u064A\u064F\u062D\u0633\u0628 \u062F\u0644\u064A\u0644\u064B\u0627 \u0645\u0633\u062A\u0642\u0644\u064B\u0627" : "\u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0637\u0627\u0628\u0642 \u0628\u0639\u062F \u0627\u0644\u062A\u0637\u0628\u064A\u0639 (\u062F\u0644\u064A\u0644 \u0645\u0624\u064A\u062F \u0636\u0639\u064A\u0641\u061B \u0627\u0644\u0627\u0633\u0645 \u0648\u062D\u062F\u0647 \u0644\u0627 \u064A\u062D\u062F\u062F \u0627\u0644\u0639\u0645\u064A\u0644)",
    "\u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0639\u0644\u0649 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 \u0627\u0633\u0645 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629"
  );
  const closeTime = top.timeMatchStrength === "very_strong" || top.timeMatchStrength === "strong";
  check(closeTime, "\u062A\u0648\u0642\u064A\u062A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0642\u0631\u064A\u0628 \u0645\u0646 \u0641\u062A\u0631\u0629 \u0647\u0630\u0647 \u0627\u0644\u062D\u0627\u0644\u0629 (" + (top.timeDistanceMinutes ?? "\u2014") + " \u062F\u0642\u064A\u0642\u0629)", "\u062A\u0648\u0642\u064A\u062A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0644\u064A\u0633 \u0642\u0631\u064A\u0628\u064B\u0627 \u0628\u0645\u0627 \u064A\u0643\u0641\u064A \u0645\u0646 \u0641\u062A\u0631\u0629 \u0627\u0644\u062D\u0627\u0644\u0629");
  const productOk = top.productMatch === "available_match" && top.quantityMatch !== "available_mismatch";
  check(
    productOk,
    top.productCoverage === "full" ? "\u0643\u0644 \u0623\u0635\u0646\u0627\u0641 \u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u062D\u0633\u0648\u0645\u0629 \u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u062F\u0648\u0646 \u062A\u0639\u0627\u0631\u0636 \u0643\u0645\u064A\u0629" : "\u0635\u0646\u0641 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0645\u0646 \u0627\u0644\u062D\u0627\u0644\u0629 \u0645\u0637\u0627\u0628\u0642 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (\u0628\u0627\u0644\u0643\u0648\u062F \u0623\u0648 \u0627\u0644\u0645\u0646\u062A\u062C) \u062F\u0648\u0646 \u062A\u0639\u0627\u0631\u0636 \u0643\u0645\u064A\u0629",
    top.productMatch === "unavailable" ? "\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u0635\u0646\u0627\u0641 \u0645\u062D\u0633\u0648\u0645\u0629 \u0643\u0627\u0641\u064A\u0629 \u0644\u0644\u0645\u0642\u0627\u0631\u0646\u0629 (\u0635\u0648\u0631\u0629/\u0635\u0648\u062A \u063A\u064A\u0631 \u0645\u062A\u0627\u062D \u0623\u0648 \u0627\u0633\u0645 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645)" : "\u0623\u0635\u0646\u0627\u0641 \u0627\u0644\u062D\u0627\u0644\u0629 \u0644\u0627 \u062A\u0637\u0627\u0628\u0642 \u0628\u0646\u0648\u062F \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0623\u0648 \u0627\u0644\u0643\u0645\u064A\u0629 \u0645\u062A\u0639\u0627\u0631\u0636\u0629"
  );
  if (top.staffMatch === "same") reasons.push("\u0628\u0627\u0626\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0647\u0648 \u0646\u0641\u0633 \u0627\u0644\u0645\u0648\u0638\u0641 \u0627\u0644\u0645\u0634\u0627\u0631\u0643 \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u062D\u0627\u0644\u0629");
  else if (top.staffMatch === "different") reasons.push("\u0628\u0627\u0626\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0648\u0638\u0641 \u0622\u062E\u0631 \u2014 \u0644\u0627 \u064A\u0645\u0646\u0639 \u0631\u0628\u0637 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0628\u0627\u0644\u062D\u0627\u0644\u0629\u060C \u0648\u0644\u0627 \u064A\u062D\u062F\u062F \u0648\u062D\u062F\u0647 \u0635\u0627\u062D\u0628 \u0627\u0644\u0625\u0633\u0646\u0627\u062F");
  const clean4 = top.disqualifiers.length === 0 && top.identityConflict === "none" && !context.ambiguous && context.competingCaseIds.length === 0 && context.candidatePoolComplete !== false;
  check(clean4, "\u0644\u0627 \u062A\u0648\u062C\u062F \u062A\u0639\u0627\u0631\u0636\u0627\u062A \u0647\u0648\u064A\u0629 \u0623\u0648 \u062D\u0627\u0644\u0627\u062A \u0645\u0646\u0627\u0641\u0633\u0629 \u0639\u0644\u0649 \u0646\u0641\u0633 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629", "\u064A\u0648\u062C\u062F \u062A\u0639\u0627\u0631\u0636 \u0623\u0648 \u062D\u0627\u0644\u0629 \u0623\u062E\u0631\u0649 \u062A\u0646\u0627\u0641\u0633 \u0639\u0644\u0649 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629");
  check(lead >= STRONG_CANDIDATE_MIN_LEAD, "\u062A\u0641\u0648\u0642 \u0648\u0627\u0636\u062D \u0639\u0644\u0649 \u0623\u064A \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0631\u0634\u062D\u0629 \u0623\u062E\u0631\u0649", "\u0641\u0627\u062A\u0648\u0631\u0629 \u0623\u062E\u0631\u0649 \u0642\u0631\u064A\u0628\u0629 \u0641\u064A \u0627\u0644\u0642\u0648\u0629\u061B \u064A\u0644\u0632\u0645 \u062A\u0631\u062C\u064A\u062D \u0628\u0634\u0631\u064A");
  const strong = uniqueCode && Boolean(top.customerNameMatch) && closeTime && productOk && clean4 && lead >= STRONG_CANDIDATE_MIN_LEAD;
  const supported = !strong && Boolean(top.customerCodeMatch) && closeTime && clean4 && (productOk || top.staffMatch === "same" || top.announcedTotalMatch === "exact");
  return {
    level: strong ? "strong_candidate_requires_approval" : supported ? "supported_candidate" : "weak_candidate",
    reasons,
    missing
  };
}
function deriveSaleAttributionAssessment(ctx, invoiceRows, itemEvidenceProvider = unavailableInvoiceItemEvidenceProvider, competingSelections = []) {
  const commercialConfirmationState = ctx.commercialConfirmation.currentState;
  const automaticMatches = ctx.trustedInvoiceId || ctx.invoiceCandidatePoolComplete === false ? [] : invoiceRows.filter((row) => qualifiesForAutomaticInvoiceLink(ctx, row, itemEvidenceProvider));
  const automaticTrustedInvoiceId = automaticMatches.length === 1 ? getInvoiceRowId(automaticMatches[0]) : null;
  const candidates = invoiceRows.map(
    (row) => buildAttributionCandidate(ctx, row, itemEvidenceProvider, automaticTrustedInvoiceId)
  );
  candidates.sort((a, b) => b.confidenceAssessment.score - a.confidenceAssessment.score);
  if (candidates.length === 0) {
    const candidatePoolIncomplete = ctx.invoiceCandidatePoolComplete === false;
    return {
      caseId: ctx.caseId,
      commercialConfirmationState,
      candidateCount: 0,
      selectedInvoiceId: null,
      selectedInvoiceNumber: null,
      selectedCandidate: null,
      alternativeCandidates: [],
      attributionLevel: "unknown",
      confidence: { level: "unknown", score: 0, ruleIds: ["attribution.assessment.no_candidates"], evidence: [] },
      primaryEvidence: [],
      contradictions: [],
      needsHumanReview: candidatePoolIncomplete,
      humanReviewReasons: candidatePoolIncomplete ? ["invoice_candidate_pool_incomplete"] : [],
      isOfficialForStaffEvaluation: false,
      legacyEvidenceUsed: false,
      ruleIds: ["attribution.assessment.no_candidates"],
      hasAttributedInvoice: false,
      competingCaseIds: []
    };
  }
  const legacyEvidenceUsed = candidates.some((c) => c.legacyEvidenceMatch);
  const directLinked = candidates.find((c) => c.directInvoiceLink) ?? null;
  const hasIndependentTransactionalCorroboration = (candidate) => candidate.announcedTotalMatch === "exact" || candidate.announcedTotalMatch === "near_match" || candidate.basketValueMatch === "exact" || candidate.basketValueMatch === "near_match" || candidate.hasUniqueCanonicalProductQuantityMatch === true;
  const isStatisticallySelectable = (candidate) => {
    if (candidate.disqualifiers.includes("temporal_inversion_invoice_predates_case")) return false;
    if (candidate.disqualifiers.includes("draft_zero_invoice")) return false;
    if (candidate.timeMatchStrength === "very_strong" || candidate.timeMatchStrength === "strong" || candidate.timeMatchStrength === "moderate") {
      return true;
    }
    return hasIndependentTransactionalCorroboration(candidate);
  };
  const selectableCandidates = directLinked ? [directLinked, ...candidates.filter((c) => c !== directLinked && isStatisticallySelectable(c))] : candidates.filter(isStatisticallySelectable);
  if (selectableCandidates.length === 0) {
    const rejectedTop = candidates[0];
    const temporalInversion = rejectedTop?.disqualifiers.includes("temporal_inversion_invoice_predates_case") ?? false;
    const draftZero = rejectedTop?.disqualifiers.includes("draft_zero_invoice") ?? false;
    const reason = temporalInversion ? "invoice_predates_case_start" : draftZero ? "draft_zero_invoice_not_transaction_truth" : "statistical_invoice_lacks_transactional_corroboration";
    const ruleId = temporalInversion ? "attribution.assessment.no_temporally_valid_candidates" : draftZero ? "attribution.assessment.draft_zero_invoice_rejected" : "attribution.assessment.no_selectable_transaction_link";
    return {
      caseId: ctx.caseId,
      commercialConfirmationState,
      candidateCount: candidates.length,
      selectedInvoiceId: null,
      selectedInvoiceNumber: null,
      selectedCandidate: null,
      alternativeCandidates: candidates,
      attributionLevel: "unknown",
      confidence: {
        level: "unknown",
        score: 0,
        ruleIds: [ruleId],
        evidence: rejectedTop?.confidenceAssessment.evidence ?? []
      },
      primaryEvidence: rejectedTop?.evidence ?? [],
      contradictions: temporalInversion ? ["temporal_inversion"] : [],
      needsHumanReview: true,
      humanReviewReasons: [reason],
      isOfficialForStaffEvaluation: false,
      legacyEvidenceUsed,
      ruleIds: [ruleId],
      hasAttributedInvoice: false,
      competingCaseIds: []
    };
  }
  const top = directLinked ?? selectableCandidates[0];
  const second = selectableCandidates.find((c) => c !== top) ?? null;
  const contradictions = [];
  const humanReviewReasons = [];
  if (ctx.invoiceCandidatePoolComplete === false && !top.directInvoiceLink) {
    humanReviewReasons.push("invoice_candidate_pool_incomplete");
  }
  if (top.identityConflict !== "none" || top.disqualifiers.some((reason) => reason === "canonical_customer_id_mismatch" || reason === "customer_code_mismatch" || reason === "customer_name_mismatch")) {
    contradictions.push("identity_conflict");
    humanReviewReasons.push("customer_identity_conflict");
  }
  if (top.disqualifiers.includes("temporal_inversion_invoice_predates_case")) {
    contradictions.push("temporal_inversion");
    humanReviewReasons.push("invoice_predates_case_start");
  }
  let ambiguous = false;
  if (!directLinked && second && second.confidenceAssessment.level === top.confidenceAssessment.level && Math.abs(top.confidenceAssessment.score - second.confidenceAssessment.score) <= AMBIGUITY_SCORE_MARGIN) {
    ambiguous = true;
    contradictions.push("ambiguous_multiple_candidates");
    humanReviewReasons.push("ambiguous_multiple_candidates");
  }
  const competingInvoices = !directLinked && automaticMatches.length > 1;
  if (competingInvoices) {
    ambiguous = true;
    if (!contradictions.includes("ambiguous_multiple_candidates")) contradictions.push("ambiguous_multiple_candidates");
    humanReviewReasons.push("competing_invoices_for_case");
  }
  const competingCaseIds = Array.from(
    new Set(
      competingSelections.filter((s) => s.invoiceId === top.invoiceId && s.caseId !== ctx.caseId).map((s) => s.caseId)
    )
  );
  if (competingCaseIds.length > 0) {
    contradictions.push("competing_case_attribution");
    humanReviewReasons.push("competing_case_attribution");
  }
  let attributionLevel = top.confidenceAssessment.level;
  if (ambiguous && attributionLevel === "strongly_inferred") attributionLevel = "weakly_inferred";
  const topHasIndependentTransactionalCorroboration = hasIndependentTransactionalCorroboration(top);
  const statisticalOfficialTimingOk = ctx.invoiceCandidatePoolComplete !== false && topHasIndependentTransactionalCorroboration && (top.timeMatchStrength === "very_strong" || top.timeMatchStrength === "strong" || top.timeMatchStrength === "moderate" && top.customerIdMatch && (top.branchMatch === "exact_canonical" || top.branchMatch === "normalized_alias_match"));
  const isOfficialForStaffEvaluation = attributionLevel === "proven" && contradictions.length === 0 && top.disqualifiers.length === 0 || attributionLevel === "strongly_inferred" && !ambiguous && contradictions.length === 0 && top.identityConflict === "none" && competingCaseIds.length === 0 && top.disqualifiers.length === 0 && statisticalOfficialTimingOk;
  if (attributionLevel === "strongly_inferred" && !directLinked && !statisticalOfficialTimingOk && !humanReviewReasons.includes("statistical_invoice_lacks_transactional_corroboration")) {
    humanReviewReasons.push("statistical_invoice_lacks_transactional_corroboration");
  }
  const needsHumanReview = humanReviewReasons.length > 0 || attributionLevel === "unknown" && top.confidenceAssessment.score > 0;
  if (needsHumanReview && !humanReviewReasons.includes("insufficient_evidence") && attributionLevel === "unknown") {
    humanReviewReasons.push("insufficient_evidence");
  }
  return {
    caseId: ctx.caseId,
    commercialConfirmationState,
    candidateCount: candidates.length,
    selectedInvoiceId: top.invoiceId,
    selectedInvoiceNumber: top.invoiceNumber,
    selectedCandidate: top,
    alternativeCandidates: candidates.filter((c) => c !== top),
    attributionLevel,
    confidence: {
      level: attributionLevel,
      score: top.confidenceAssessment.score,
      ruleIds: top.ruleIds,
      evidence: top.confidenceAssessment.evidence
    },
    primaryEvidence: top.evidence,
    contradictions,
    needsHumanReview,
    humanReviewReasons,
    isOfficialForStaffEvaluation,
    legacyEvidenceUsed,
    ruleIds: [...top.ruleIds, ...ambiguous ? ["attribution.assessment.ambiguous"] : []],
    hasAttributedInvoice: attributionLevel === "proven" || attributionLevel === "strongly_inferred",
    competingCaseIds,
    candidateRecommendation: attributionLevel === "proven" ? void 0 : recommendInvoiceCandidate(top, second, {
      ambiguous,
      competingCaseIds,
      sameCodeCandidates: candidates.filter((c) => c.customerCodeMatch && isStatisticallySelectable(c)).length,
      candidatePoolComplete: ctx.invoiceCandidatePoolComplete
    })
  };
}

// src/lib/salesIntelligence/basketInvoiceMatchingEngine.ts
var AMOUNT_TOLERANCE = {
  /** Genuine rounding/float noise only — max observed real fractional part is 0.5 EGP. */
  technicalToleranceEgp: 1,
  /** A small, still-visible business-level gap — purely relative, no flat absolute override. */
  nearMatchRelativeFraction: 0.03
};
function assessment3(level, score, ruleIds, evidence) {
  return { level, score, ruleIds, evidence };
}
function amountRef(description) {
  return { sourceTable: "sales_invoices", sourceId: "", description };
}
function resolveActiveBasket(baskets) {
  const candidates = baskets.filter((b) => b.status !== "superseded");
  if (candidates.length === 0) return { outcome: "insufficient_data" };
  if (candidates.length === 1) return { outcome: "selected", basket: candidates[0] };
  const conflictingBaskets = [...candidates].sort((a, b) => b.version - a.version);
  return { outcome: "needs_human_review", conflictingBaskets };
}
function classifyAmountDifference(expected, actual) {
  if (expected == null || actual == null) return "not_available";
  const diff = Math.abs(expected - actual);
  if (diff <= AMOUNT_TOLERANCE.technicalToleranceEgp) return "exact";
  const nearMatchTolerance = Math.max(
    AMOUNT_TOLERANCE.technicalToleranceEgp,
    Math.abs(expected) * AMOUNT_TOLERANCE.nearMatchRelativeFraction
  );
  return diff <= nearMatchTolerance ? "near_match" : "different";
}
function mapAmountToFieldStatus(kind) {
  if (kind === "different") return "mismatch";
  if (kind === "not_available") return "insufficient_data";
  return kind;
}
function explainTotalGap(rawDiff, adjustments) {
  if (adjustments.length === 0) return { explanation: "none", evidence: [] };
  const adjustmentSum = adjustments.reduce((sum, a) => sum + a.amount, 0);
  const residual = Math.abs(rawDiff - adjustmentSum);
  if (residual > AMOUNT_TOLERANCE.technicalToleranceEgp) return { explanation: "none", evidence: [] };
  const kinds = new Set(adjustments.map((a) => a.kind));
  const explanation = kinds.size === 1 ? adjustments[0].kind : "documented_edit";
  return { explanation, evidence: adjustments.flatMap((a) => a.evidence) };
}
function classifyTotalMatch(activeBasket, invoiceRow) {
  const basketAmount = activeBasket.announcedTotal?.amount ?? null;
  const invoiceAmount = invoiceRow ? getInvoiceAmount(invoiceRow) : null;
  const status = mapAmountToFieldStatus(classifyAmountDifference(basketAmount, invoiceAmount));
  return { status, basketAmount, invoiceAmount };
}
function quantityConfidenceFor(basis) {
  if (basis === "canonical_id") return assessment3("proven", 0.95, ["matching.item.quantity_mismatch.canonical_id"], []);
  return assessment3("strongly_inferred", 0.75, ["matching.item.quantity_mismatch.normalized_name"], []);
}
function classifyItemsAndQuantities(basketItems, invoiceId2, invoiceNumber2, provider) {
  const invoiceItems = provider.getItemsForInvoice(invoiceId2, invoiceNumber2);
  if (invoiceItems === "unavailable") {
    return { itemMatch: "insufficient_data", quantityMatch: "insufficient_data", differences: [], itemEvidenceReady: false, needsHumanReview: false, humanReviewReasons: [] };
  }
  if (basketItems.length === 0) {
    return { itemMatch: "insufficient_data", quantityMatch: "insufficient_data", differences: [], itemEvidenceReady: true, needsHumanReview: false, humanReviewReasons: [] };
  }
  const sellableInvoiceItems = invoiceItems.filter(
    (item) => item.quantity != null && Number(item.quantity) > 0
  );
  const invoiceGroupsByName = /* @__PURE__ */ new Map();
  sellableInvoiceItems.forEach((i) => {
    const key = normalizeProductNameForMatch(i.productNameRaw);
    const group = invoiceGroupsByName.get(key) ?? [];
    group.push(i);
    invoiceGroupsByName.set(key, group);
  });
  const invoiceGroupsByProductId = /* @__PURE__ */ new Map();
  sellableInvoiceItems.forEach((i) => {
    if (!i.productId) return;
    const key = String(i.productId);
    const group = invoiceGroupsByProductId.get(key) ?? [];
    group.push(i);
    invoiceGroupsByProductId.set(key, group);
  });
  const differences = [];
  const matchedPairs = [];
  const claimedInvoiceKeys = /* @__PURE__ */ new Set();
  let ambiguousCount = 0;
  let unresolvedCount = 0;
  const humanReviewReasons = [];
  basketItems.forEach((item) => {
    const nameKey = normalizeProductNameForMatch(item.productNameRaw);
    const identityIsProven = item.resolutionStatus === "proven";
    if (!identityIsProven) {
      unresolvedCount += 1;
      humanReviewReasons.push("product_identity_unresolved");
    }
    if (item.resolutionStatus === "unknown" || item.resolutionStatus === "contradicted") return;
    const canonicalCandidates = identityIsProven && item.productId ? invoiceGroupsByProductId.get(String(item.productId)) ?? [] : [];
    if (canonicalCandidates.length === 1) {
      const invoiceItem = canonicalCandidates[0];
      matchedPairs.push({ basketItem: item, invoiceItem, basis: "canonical_id" });
      claimedInvoiceKeys.add(normalizeProductNameForMatch(invoiceItem.productNameRaw));
      return;
    }
    if (canonicalCandidates.length > 1) {
      ambiguousCount += 1;
      humanReviewReasons.push("ambiguous_product_alias");
      return;
    }
    const nameCandidates = invoiceGroupsByName.get(nameKey) ?? [];
    if (nameCandidates.length === 1) {
      matchedPairs.push({ basketItem: item, invoiceItem: nameCandidates[0], basis: "normalized_name" });
      claimedInvoiceKeys.add(nameKey);
    } else if (nameCandidates.length > 1) {
      ambiguousCount += 1;
      humanReviewReasons.push("ambiguous_product_alias");
    } else if (identityIsProven) {
      differences.push({
        type: "missing_item",
        key: item.productNameRaw,
        before: item.quantity,
        after: null,
        explanation: "none",
        evidence: [amountRef(`\u0627\u0644\u0635\u0646\u0641 "${item.productNameRaw}" \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0633\u0644\u0629 \u0648\u0644\u0645 \u064A\u064F\u0639\u062B\u0631 \u0639\u0644\u064A\u0647 \u0641\u064A \u0628\u0646\u0648\u062F \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629.`)],
        confidence: assessment3("proven", 0.9, ["matching.item.missing"], [])
      });
    }
  });
  if (unresolvedCount === 0) sellableInvoiceItems.forEach((invoiceItem) => {
    const key = normalizeProductNameForMatch(invoiceItem.productNameRaw);
    if (!claimedInvoiceKeys.has(key) && (invoiceGroupsByName.get(key) ?? []).length === 1) {
      const alreadyReported = differences.some((d) => d.type === "extra_item" && d.key === invoiceItem.productNameRaw);
      if (!alreadyReported) {
        differences.push({
          type: "extra_item",
          key: invoiceItem.productNameRaw,
          before: null,
          after: invoiceItem.quantity,
          explanation: "none",
          evidence: [amountRef(`\u0627\u0644\u0635\u0646\u0641 "${invoiceItem.productNameRaw}" \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0628\u0646\u0648\u062F \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0648\u0644\u0645 \u064A\u064F\u0639\u062B\u0631 \u0639\u0644\u064A\u0647 \u0641\u064A \u0627\u0644\u0633\u0644\u0629.`)],
          confidence: assessment3("proven", 0.9, ["matching.item.extra"], [])
        });
      }
    }
  });
  const missingCount = differences.filter((d) => d.type === "missing_item").length;
  const extraCount = differences.filter((d) => d.type === "extra_item").length;
  let itemMatch;
  if (missingCount === 0 && extraCount === 0 && ambiguousCount === 0 && unresolvedCount === 0) itemMatch = "exact";
  else if (unresolvedCount > 0 && missingCount === 0 && extraCount === 0 && ambiguousCount === 0 && matchedPairs.length === 0) itemMatch = "insufficient_data";
  else if (matchedPairs.length === 0) itemMatch = "mismatch";
  else itemMatch = "partial";
  let quantityMatch;
  if (matchedPairs.length === 0) {
    quantityMatch = "insufficient_data";
  } else {
    let agreed = 0;
    let disagreed = 0;
    matchedPairs.forEach(({ basketItem, invoiceItem, basis }) => {
      if (basketItem.quantity == null || invoiceItem.quantity == null) return;
      if (basketItem.quantity === invoiceItem.quantity) {
        agreed += 1;
      } else {
        disagreed += 1;
        differences.push({
          type: "quantity_mismatch",
          key: basketItem.productNameRaw,
          before: basketItem.quantity,
          after: invoiceItem.quantity,
          explanation: "none",
          evidence: [amountRef(`\u0627\u0644\u0643\u0645\u064A\u0629 \u0641\u064A \u0627\u0644\u0633\u0644\u0629 (${basketItem.quantity}) \u062A\u062E\u062A\u0644\u0641 \u0639\u0646 \u0627\u0644\u0643\u0645\u064A\u0629 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (${invoiceItem.quantity}) \u0644\u0644\u0635\u0646\u0641 "${basketItem.productNameRaw}".`)],
          confidence: quantityConfidenceFor(basis)
        });
      }
    });
    if (disagreed === 0 && agreed > 0) quantityMatch = "exact";
    else if (disagreed === 0) quantityMatch = "insufficient_data";
    else if (disagreed === matchedPairs.length) quantityMatch = "mismatch";
    else quantityMatch = "partial";
  }
  return {
    itemMatch,
    quantityMatch,
    differences,
    itemEvidenceReady: true,
    needsHumanReview: humanReviewReasons.length > 0,
    humanReviewReasons: Array.from(new Set(humanReviewReasons))
  };
}
function rollupOverallMatch(totalMatch, itemMatch, quantityMatch, itemEvidenceReady) {
  if (!itemEvidenceReady) {
    if (totalMatch === "mismatch") return "mismatch";
    if (totalMatch === "insufficient_data") return "insufficient_data";
    return "partial";
  }
  if (totalMatch === "exact" && itemMatch === "exact" && quantityMatch === "exact") return "exact";
  if (totalMatch === "mismatch" && itemMatch === "mismatch") return "mismatch";
  if (totalMatch === "insufficient_data" && itemMatch === "insufficient_data" && quantityMatch === "insufficient_data") {
    return "insufficient_data";
  }
  return "partial";
}
function hasStrongNonTotalInvoiceEvidence(attribution) {
  const candidate = attribution.selectedCandidate;
  if (!candidate || candidate.invoiceId !== attribution.selectedInvoiceId) return false;
  if (candidate.identityConflict !== "none") return false;
  if (attribution.contradictions.length > 0 || attribution.competingCaseIds.length > 0) return false;
  const customer = candidate.customerIdMatch || candidate.customerCodeMatch === true;
  const timing = candidate.timeMatchStrength === "very_strong" || candidate.timeMatchStrength === "strong";
  return customer && timing && candidate.hasUniqueCanonicalProductQuantityMatch === true;
}
function resolveIntegrityScope(headerEvidenceReady, itemEvidenceReady) {
  if (!headerEvidenceReady) return "insufficient";
  return itemEvidenceReady ? "header_and_items" : "header_only";
}
function insufficientDataMatch(caseId, ruleId, needsHumanReview = false, humanReviewReasons = []) {
  return {
    matchId: `${caseId}:match:insufficient_data`,
    caseId,
    basketId: null,
    basketVersion: null,
    invoiceId: null,
    invoiceNumber: null,
    totalMatch: "insufficient_data",
    itemMatch: "insufficient_data",
    quantityMatch: "insufficient_data",
    overallMatch: "insufficient_data",
    headerEvidenceReady: false,
    itemEvidenceReady: false,
    integrityEvaluationScope: "insufficient",
    differences: [],
    confidence: assessment3("unknown", 0.2, [ruleId], []),
    needsHumanReview,
    humanReviewReasons,
    ruleIds: [ruleId]
  };
}
function deriveBasketInvoiceMatch(input) {
  const { caseId, attribution } = input;
  if (attribution.attributionLevel === "unknown" || !attribution.selectedInvoiceId) {
    return insufficientDataMatch(caseId, "matching.insufficient_attribution", attribution.needsHumanReview, attribution.humanReviewReasons);
  }
  const resolution = resolveActiveBasket(input.baskets);
  if (resolution.outcome === "insufficient_data") {
    return insufficientDataMatch(caseId, "matching.no_active_basket");
  }
  if (resolution.outcome === "needs_human_review") {
    return insufficientDataMatch(
      caseId,
      "matching.conflicting_active_basket_versions",
      true,
      ["conflicting_active_basket_versions"]
    );
  }
  const activeBasket = resolution.basket;
  if (input.invoiceCancelledOrReturned) {
    return {
      matchId: `${caseId}:match:${activeBasket.basketId}:${attribution.selectedInvoiceId}`,
      caseId,
      basketId: activeBasket.basketId,
      basketVersion: activeBasket.version,
      invoiceId: attribution.selectedInvoiceId,
      invoiceNumber: attribution.selectedInvoiceNumber,
      totalMatch: "mismatch",
      itemMatch: "mismatch",
      quantityMatch: "mismatch",
      overallMatch: "mismatch",
      headerEvidenceReady: false,
      itemEvidenceReady: false,
      integrityEvaluationScope: "insufficient",
      differences: [],
      confidence: assessment3("unknown", 0.3, ["matching.invoice_cancelled_or_returned"], []),
      needsHumanReview: true,
      humanReviewReasons: ["invoice_cancelled_or_returned"],
      ruleIds: ["matching.invoice_cancelled_or_returned"]
    };
  }
  const provider = input.itemEvidenceProvider ?? unavailableInvoiceItemEvidenceProvider;
  const basketItems = input.itemsByBasketId[activeBasket.basketId] || [];
  const adjustments = input.documentedAdjustments ?? [];
  const { status: totalMatch, basketAmount, invoiceAmount } = classifyTotalMatch(activeBasket, input.invoiceRow);
  const headerEvidenceReady = invoiceAmount != null && (basketAmount != null || hasStrongNonTotalInvoiceEvidence(attribution));
  const {
    itemMatch,
    quantityMatch,
    differences: itemDifferences,
    itemEvidenceReady,
    needsHumanReview: itemsNeedHumanReview,
    humanReviewReasons: itemHumanReviewReasons
  } = classifyItemsAndQuantities(basketItems, attribution.selectedInvoiceId, attribution.selectedInvoiceNumber, provider);
  const differences = [...itemDifferences];
  if (totalMatch === "near_match") {
    differences.push({
      type: "total_mismatch",
      key: "total",
      before: basketAmount,
      after: invoiceAmount,
      explanation: "none",
      evidence: [amountRef(`\u0641\u0631\u0642 \u0628\u0633\u064A\u0637 \u0636\u0645\u0646 \u0647\u0627\u0645\u0634 \u0627\u0644\u062A\u0633\u0627\u0645\u062D \u0628\u064A\u0646 \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0633\u0644\u0629 (${basketAmount}) \u0648\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (${invoiceAmount}).`)],
      confidence: assessment3("strongly_inferred", 0.7, ["matching.total.near_match"], [])
    });
  } else if (totalMatch === "mismatch") {
    const rawDiff = (invoiceAmount ?? 0) - (basketAmount ?? 0);
    differences.push({
      type: "total_mismatch",
      key: "total",
      before: basketAmount,
      after: invoiceAmount,
      explanation: "none",
      evidence: [amountRef(`\u0641\u0631\u0642 \u062D\u0642\u064A\u0642\u064A \u0628\u064A\u0646 \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0633\u0644\u0629 (${basketAmount}) \u0648\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (${invoiceAmount}).`)],
      confidence: assessment3("proven", 0.9, ["matching.total.mismatch"], [])
    });
    const { explanation, evidence } = explainTotalGap(rawDiff, adjustments);
    differences.push({
      type: explanation === "none" ? "unexplained_difference" : "explained_difference",
      key: "total",
      before: basketAmount,
      after: invoiceAmount,
      explanation,
      evidence,
      confidence: assessment3(
        explanation === "none" ? "unknown" : "strongly_inferred",
        explanation === "none" ? 0.3 : 0.75,
        [explanation === "none" ? "matching.total.unexplained" : "matching.total.explained"],
        evidence
      )
    });
  }
  const overallMatch = rollupOverallMatch(totalMatch, itemMatch, quantityMatch, itemEvidenceReady);
  const integrityEvaluationScope = resolveIntegrityScope(headerEvidenceReady, itemEvidenceReady);
  const humanReviewReasons = [...attribution.humanReviewReasons, ...itemHumanReviewReasons];
  if (differences.some((d) => d.type === "unexplained_difference")) humanReviewReasons.push("unexplained_basket_invoice_difference");
  const totalGapExplained = totalMatch === "mismatch" && differences.some((d) => d.type === "explained_difference");
  const hasItemLevelIssue = itemDifferences.some((d) => d.type === "missing_item" || d.type === "extra_item" || d.type === "quantity_mismatch");
  if (overallMatch === "mismatch" && !(totalGapExplained && !hasItemLevelIssue)) {
    humanReviewReasons.push("basket_invoice_mismatch");
  }
  const dedupedHumanReviewReasons = Array.from(new Set(humanReviewReasons));
  const needsHumanReview = attribution.needsHumanReview || itemsNeedHumanReview || dedupedHumanReviewReasons.length > attribution.humanReviewReasons.length;
  const level = overallMatch === "exact" ? "strongly_inferred" : overallMatch === "insufficient_data" ? "unknown" : "weakly_inferred";
  const score = overallMatch === "exact" ? 0.85 : overallMatch === "partial" ? 0.5 : overallMatch === "mismatch" ? 0.2 : 0.1;
  const ruleIds = [
    `matching.total.${totalMatch}`,
    `matching.item.${itemMatch}`,
    `matching.quantity.${quantityMatch}`,
    `matching.overall.${overallMatch}`,
    `matching.scope.${integrityEvaluationScope}`
  ];
  return {
    matchId: `${caseId}:match:${activeBasket.basketId}:${attribution.selectedInvoiceId}`,
    caseId,
    basketId: activeBasket.basketId,
    basketVersion: activeBasket.version,
    invoiceId: attribution.selectedInvoiceId,
    invoiceNumber: attribution.selectedInvoiceNumber,
    totalMatch,
    itemMatch,
    quantityMatch,
    overallMatch,
    headerEvidenceReady,
    itemEvidenceReady,
    integrityEvaluationScope,
    differences,
    confidence: assessment3(level, score, ruleIds, []),
    needsHumanReview,
    humanReviewReasons: dedupedHumanReviewReasons,
    ruleIds
  };
}

// src/lib/salesIntelligence/salesIntegrityEngine.ts
var STAGE_ORDER = {
  conversation: 0,
  basket_confirmation: 1,
  fulfillment_handoff: 2,
  attribution: 3,
  invoice_header: 4,
  invoice_items: 5,
  delivery: 6,
  unknown: 99
};
var SEVERITY_ORDER = { info: 0, review: 1, high_priority: 2 };
function assessment4(level, score, ruleIds, evidence) {
  return { level, score, ruleIds, evidence };
}
function deriveProtocolPolicyComplianceState(params) {
  const { applicability, protocolCompliant, caseEndedAt, protocolPolicyEffectiveAt } = params;
  if (applicability === "not_applicable") return "not_applicable";
  if (applicability === "not_reached") return "not_reached";
  if (applicability === "unknown") return "unknown";
  if (protocolPolicyEffectiveAt === void 0) {
    return protocolCompliant ? "compliant" : "non_compliant";
  }
  if (protocolPolicyEffectiveAt === null) {
    return "not_enforced";
  }
  if (!caseEndedAt) return "unknown";
  const caseMs = new Date(caseEndedAt).getTime();
  const effMs = new Date(protocolPolicyEffectiveAt).getTime();
  if (!Number.isFinite(caseMs) || !Number.isFinite(effMs)) return "unknown";
  if (caseMs < effMs) return "not_enforced";
  return protocolCompliant ? "compliant" : "non_compliant";
}
function detectProtocolExceptions(input, scope, policyState) {
  const { protocolAssessment, commercialConfirmation } = input;
  const drafts = [];
  if (commercialConfirmation.modificationAfterConfirmation && commercialConfirmation.currentState !== "commercial_confirmation_complete") {
    drafts.push({
      type: "basket_modified_after_confirmation",
      stage: "basket_confirmation",
      severity: "review",
      summary: "\u062A\u0645 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0633\u0644\u0629 \u0628\u0639\u062F \u062A\u0623\u0643\u064A\u062F \u0633\u0627\u0628\u0642 \u0648\u0644\u0645 \u062A\u0635\u0644 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0644\u062A\u0623\u0643\u064A\u062F \u0643\u0627\u0645\u0644 \u062C\u062F\u064A\u062F \u0628\u0639\u062F.",
      fact: '\u0625\u0635\u062F\u0627\u0631 \u0633\u0627\u0628\u0642 \u0645\u0646 \u0627\u0644\u0633\u0644\u0629 \u0643\u0627\u0646 \u0645\u0624\u0643\u062F\u064B\u0627 \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644\u060C \u062B\u0645 \u062D\u062F\u062B \u062A\u0639\u062F\u064A\u0644\u060C \u0648\u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 \u0644\u064A\u0633\u062A "\u0645\u0643\u062A\u0645\u0644\u0629 \u0627\u0644\u062A\u0623\u0643\u064A\u062F".',
      interpretation: "\u0642\u062F \u062A\u0643\u0648\u0646 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0644\u0627 \u062A\u0632\u0627\u0644 \u062C\u0627\u0631\u064A\u0629 \u0623\u0648 \u062A\u0648\u0642\u0641\u062A \u0628\u0639\u062F \u0627\u0644\u062A\u0639\u062F\u064A\u0644 \u2014 \u0644\u064A\u0633\u062A \u0628\u0627\u0644\u0636\u0631\u0648\u0631\u0629 \u0645\u0634\u0643\u0644\u0629 \u0641\u064A \u0627\u0644\u0628\u064A\u0639.",
      sourceEvidence: [],
      ruleIds: ["integrity.protocol.basket_modified_after_confirmation"],
      confidence: assessment4("strongly_inferred", 0.7, ["integrity.protocol.basket_modified_after_confirmation"], []),
      integrityEvaluationScope: scope,
      needsHumanReview: true
    });
  }
  if (policyState !== "non_compliant") return drafts;
  if (!protocolAssessment.protocolCompliant) {
    const missing = protocolAssessment.missingProtocolSteps;
    if (missing.includes("announced_total")) {
      drafts.push({
        type: "final_total_missing",
        stage: "basket_confirmation",
        severity: "review",
        summary: "\u0644\u0645 \u064A\u064F\u0639\u0644\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u0625\u062C\u0645\u0627\u0644\u064A \u062D\u0633\u0627\u0628 \u0635\u0631\u064A\u062D \u0644\u0647\u0630\u0647 \u0627\u0644\u0633\u0644\u0629.",
        fact: "\u0644\u0627 \u064A\u0648\u062C\u062F AnnouncedTotal \u0645\u0633\u062C\u064E\u0651\u0644 \u0644\u0625\u0635\u062F\u0627\u0631 \u0627\u0644\u0633\u0644\u0629 \u0627\u0644\u062D\u0627\u0644\u064A.",
        interpretation: "\u062E\u0637\u0648\u0629 \u0625\u062C\u0631\u0627\u0626\u064A\u0629 \u0646\u0627\u0642\u0635\u0629 \u0641\u064A \u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0627\u0644\u062A\u0623\u0643\u064A\u062F \u2014 \u0644\u0627 \u062A\u0639\u0646\u064A \u0628\u0627\u0644\u0636\u0631\u0648\u0631\u0629 \u0648\u062C\u0648\u062F \u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u0628\u064A\u0639 \u0646\u0641\u0633\u0647.",
        sourceEvidence: [],
        ruleIds: ["integrity.protocol.final_total_missing"],
        confidence: assessment4("proven", 0.9, ["integrity.protocol.final_total_missing"], []),
        integrityEvaluationScope: scope,
        needsHumanReview: true
      });
    }
    if (missing.includes("staff_final_confirmation")) {
      drafts.push({
        type: "staff_final_confirmation_missing",
        stage: "basket_confirmation",
        severity: "review",
        summary: "\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0623\u0643\u064A\u062F \u0646\u0647\u0627\u0626\u064A \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0639\u062F \u0642\u0628\u0648\u0644 \u0627\u0644\u0639\u0645\u064A\u0644.",
        fact: "\u0644\u0627 \u064A\u0648\u062C\u062F StaffFinalConfirmationEvent \u0645\u0633\u062C\u064E\u0651\u0644 \u0644\u0625\u0635\u062F\u0627\u0631 \u0627\u0644\u0633\u0644\u0629 \u0627\u0644\u062D\u0627\u0644\u064A \u0631\u063A\u0645 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0639\u0645\u064A\u0644.",
        interpretation: "\u062E\u0637\u0648\u0629 \u0625\u062C\u0631\u0627\u0626\u064A\u0629 \u0646\u0627\u0642\u0635\u0629 \u2014 \u0642\u062F \u064A\u0643\u0648\u0646 \u0627\u0644\u0628\u064A\u0639 \u0642\u062F \u062A\u0645 \u0641\u0639\u0644\u064A\u064B\u0627 \u062F\u0648\u0646 \u062A\u0648\u062B\u064A\u0642 \u0647\u0630\u0647 \u0627\u0644\u062E\u0637\u0648\u0629 \u062A\u062D\u062F\u064A\u062F\u064B\u0627.",
        sourceEvidence: [],
        ruleIds: ["integrity.protocol.staff_final_confirmation_missing"],
        confidence: assessment4("proven", 0.9, ["integrity.protocol.staff_final_confirmation_missing"], []),
        integrityEvaluationScope: scope,
        needsHumanReview: true
      });
    }
    const otherMissing = missing.filter((s) => s !== "announced_total" && s !== "staff_final_confirmation");
    if (otherMissing.length > 0) {
      drafts.push({
        type: "confirmation_protocol_incomplete",
        stage: "basket_confirmation",
        severity: "review",
        summary: `\u062E\u0637\u0648\u0627\u062A \u0646\u0627\u0642\u0635\u0629 \u0641\u064A \u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0627\u0644\u062A\u0623\u0643\u064A\u062F: ${otherMissing.join(", ")}.`,
        fact: `missingProtocolSteps \u062A\u062D\u062A\u0648\u064A \u0639\u0644\u0649: ${otherMissing.join(", ")}.`,
        interpretation: "\u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0627\u0644\u062A\u0623\u0643\u064A\u062F \u0644\u0645 \u064A\u0643\u062A\u0645\u0644 \u0628\u0627\u0644\u0643\u0627\u0645\u0644 \u0648\u0641\u0642 \u0627\u0644\u062E\u0637\u0648\u0627\u062A \u0627\u0644\u0645\u0639\u064A\u0627\u0631\u064A\u0629 \u0627\u0644\u0623\u0631\u0628\u0639.",
        sourceEvidence: [],
        ruleIds: ["integrity.protocol.confirmation_protocol_incomplete"],
        confidence: assessment4("proven", 0.85, ["integrity.protocol.confirmation_protocol_incomplete"], []),
        integrityEvaluationScope: scope,
        needsHumanReview: true
      });
    }
  }
  return drafts;
}
function detectAttributionExceptions(input, scope) {
  const { attribution, commercialConfirmation } = input;
  const drafts = [];
  const candidate = attribution.selectedCandidate;
  if (commercialConfirmation.currentState === "commercial_confirmation_complete") {
    if (attribution.candidateCount === 0) {
      drafts.push({
        type: "confirmed_case_without_attributed_invoice",
        stage: "attribution",
        severity: "high_priority",
        summary: "\u0645\u062D\u0627\u062F\u062B\u0629 \u0645\u0643\u062A\u0645\u0644\u0629 \u0627\u0644\u062A\u0623\u0643\u064A\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u0628\u062F\u0648\u0646 \u0623\u064A \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0631\u0634\u062D\u0629 \u0625\u0637\u0644\u0627\u0642\u064B\u0627.",
        fact: "candidateCount = 0 \u0631\u063A\u0645 \u0623\u0646 \u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629 commercial_confirmation_complete.",
        interpretation: "\u0644\u0627 \u064A\u0648\u062C\u062F \u0633\u062C\u0644 \u062A\u062C\u0627\u0631\u064A (\u0641\u0627\u062A\u0648\u0631\u0629) \u062A\u0645 \u0627\u0644\u0639\u062B\u0648\u0631 \u0639\u0644\u064A\u0647 \u0644\u0647\u0630\u0647 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u2014 \u0644\u0627 \u064A\u062B\u0628\u062A \u0647\u0630\u0627 \u0639\u062F\u0645 \u062D\u062F\u0648\u062B \u0627\u0644\u0628\u064A\u0639\u060C \u0641\u0642\u0637 \u0623\u0646\u0647 \u0644\u0645 \u064A\u064F\u0639\u062B\u0631 \u0639\u0644\u0649 \u062F\u0644\u064A\u0644 \u0641\u0627\u062A\u0648\u0631\u0629.",
        sourceEvidence: [],
        ruleIds: ["integrity.attribution.commercial_record_not_found"],
        confidence: assessment4("strongly_inferred", 0.75, ["integrity.attribution.commercial_record_not_found"], []),
        integrityEvaluationScope: scope,
        needsHumanReview: true
      });
    } else if (attribution.contradictions.includes("ambiguous_multiple_candidates")) {
      drafts.push({
        type: "ambiguous_invoice_attribution",
        stage: "attribution",
        severity: "review",
        summary: "\u0623\u0643\u062B\u0631 \u0645\u0646 \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0631\u0634\u062D\u0629 \u0628\u0646\u0641\u0633 \u0627\u0644\u0642\u0648\u0629 \u0627\u0644\u062A\u0642\u0631\u064A\u0628\u064A\u0629 \u2014 \u0644\u0645 \u064A\u062A\u0645 \u0627\u0644\u062A\u0631\u062C\u064A\u062D \u062A\u0644\u0642\u0627\u0626\u064A\u064B\u0627.",
        fact: `candidateCount = ${attribution.candidateCount}\u060C \u0648\u0623\u0639\u0644\u0649 \u0645\u0631\u0634\u062D\u064A\u0646 \u0645\u062A\u0642\u0627\u0631\u0628\u0627\u0646 \u0641\u064A \u0627\u0644\u062F\u0631\u062C\u0629 \u0648\u0627\u0644\u0645\u0633\u062A\u0648\u0649.`,
        interpretation: "\u064A\u062D\u062A\u0627\u062C \u0642\u0631\u0627\u0631 \u0628\u0634\u0631\u064A \u0644\u062A\u062D\u062F\u064A\u062F \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0635\u062D\u064A\u062D\u0629 \u2014 \u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0631\u062C\u064A\u062D \u0622\u0644\u064A \u0622\u0645\u0646.",
        sourceEvidence: [],
        ruleIds: ["integrity.attribution.ambiguous_invoice_attribution"],
        confidence: assessment4("weakly_inferred", 0.4, ["integrity.attribution.ambiguous_invoice_attribution"], []),
        integrityEvaluationScope: scope,
        needsHumanReview: true
      });
    } else if (attribution.attributionLevel === "weakly_inferred" || attribution.attributionLevel === "unknown") {
      drafts.push({
        type: "confirmed_case_without_attributed_invoice",
        stage: "attribution",
        severity: "review",
        summary: "\u064A\u0648\u062C\u062F \u0645\u0631\u0634\u062D \u0641\u0627\u062A\u0648\u0631\u0629\u060C \u0644\u0643\u0646 \u0627\u0644\u062B\u0642\u0629 \u0641\u064A \u0627\u0644\u0631\u0628\u0637 \u063A\u064A\u0631 \u0643\u0627\u0641\u064A\u0629 \u0644\u0627\u0639\u062A\u0645\u0627\u062F\u0647 \u0631\u0633\u0645\u064A\u064B\u0627.",
        fact: `attributionLevel = ${attribution.attributionLevel} (candidateCount = ${attribution.candidateCount}).`,
        interpretation: "\u0645\u0631\u0634\u062D \u0645\u062D\u062A\u0645\u0644 \u0645\u0648\u062C\u0648\u062F \u0644\u0643\u0646\u0647 \u063A\u064A\u0631 \u0645\u0648\u062B\u0648\u0642 \u0628\u062F\u0631\u062C\u0629 \u0643\u0627\u0641\u064A\u0629 \u2014 \u0644\u0627 \u064A\u064F\u0639\u062A\u0645\u062F \u0643\u0631\u0628\u0637 \u0631\u0633\u0645\u064A.",
        sourceEvidence: [],
        ruleIds: ["integrity.attribution.invoice_attribution_not_reliable"],
        confidence: assessment4("weakly_inferred", 0.35, ["integrity.attribution.invoice_attribution_not_reliable"], []),
        integrityEvaluationScope: scope,
        needsHumanReview: true
      });
    }
  }
  if (candidate) {
    if (candidate.identityConflict !== "none") {
      drafts.push({
        type: "identity_conflict",
        stage: "attribution",
        severity: "review",
        summary: "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0647\u0648\u064A\u0629 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u064A\u0646 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0648\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u0634\u062D\u0629.",
        fact: "\u0627\u0644\u0647\u0627\u062A\u0641 \u0645\u062A\u0637\u0627\u0628\u0642 \u0644\u0643\u0646 \u0645\u0639\u0631\u0641 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u0623\u0633\u0627\u0633\u064A \u0645\u062E\u062A\u0644\u0641 \u0628\u064A\u0646 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0648\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629.",
        interpretation: "\u064A\u062A\u0637\u0644\u0628 \u0645\u0631\u0627\u062C\u0639\u0629 \u0628\u0634\u0631\u064A\u0629 \u0644\u062A\u062D\u062F\u064A\u062F \u0623\u064A \u0647\u0648\u064A\u0629 \u0639\u0645\u064A\u0644 \u0635\u062D\u064A\u062D\u0629 \u2014 \u0644\u0627 \u062A\u062E\u0645\u064A\u0646 \u0622\u0644\u064A.",
        sourceEvidence: [],
        ruleIds: ["integrity.attribution.identity_conflict"],
        confidence: assessment4("weakly_inferred", 0.4, ["integrity.attribution.identity_conflict"], []),
        integrityEvaluationScope: scope,
        invoiceId: attribution.selectedInvoiceId,
        invoiceNumber: attribution.selectedInvoiceNumber,
        needsHumanReview: true
      });
    }
    if (candidate.branchMatch === "mismatch") {
      drafts.push({
        type: "branch_conflict",
        stage: "attribution",
        severity: "review",
        summary: "\u0641\u0631\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u0634\u062D\u0629 \u064A\u062E\u062A\u0644\u0641 \u0639\u0646 \u0641\u0631\u0639 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0627\u0644\u0645\u0639\u0631\u0648\u0641.",
        fact: `branchMatch = mismatch \u0644\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u0634\u062D\u0629 ${attribution.selectedInvoiceNumber ?? attribution.selectedInvoiceId}.`,
        interpretation: "\u0642\u062F \u064A\u0643\u0648\u0646 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0634\u062A\u0631\u0649 \u0645\u0646 \u0641\u0631\u0639 \u0622\u062E\u0631\u060C \u0623\u0648 \u0623\u0646 \u0627\u0644\u0631\u0628\u0637 \u0628\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D.",
        sourceEvidence: [],
        ruleIds: ["integrity.attribution.branch_conflict"],
        confidence: assessment4("weakly_inferred", 0.4, ["integrity.attribution.branch_conflict"], []),
        integrityEvaluationScope: scope,
        invoiceId: attribution.selectedInvoiceId,
        invoiceNumber: attribution.selectedInvoiceNumber,
        needsHumanReview: true
      });
    }
  }
  if (attribution.competingCaseIds.length > 0) {
    drafts.push({
      type: "competing_case_attribution",
      stage: "attribution",
      severity: "review",
      summary: "\u0646\u0641\u0633 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u062D\u0627\u0644\u0629 \u0645\u062D\u0627\u062F\u062B\u0629 \u0623\u062E\u0631\u0649 \u0628\u0634\u0643\u0644 \u0645\u0633\u062A\u0642\u0644.",
      fact: `competingCaseIds: ${attribution.competingCaseIds.join(", ")}.`,
      interpretation: "\u062A\u0639\u0627\u0631\u0636 \u0639\u0644\u0649 \u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0628\u064A\u0646 \u062D\u0627\u0644\u062A\u064A\u0646 \u2014 \u0644\u0645 \u064A\u062A\u0645 \u062D\u0644\u0647 \u062A\u0644\u0642\u0627\u0626\u064A\u064B\u0627\u060C \u0648\u0644\u0627 \u064A\u064F\u0641\u062A\u0631\u0636 \u062D\u0635\u0631\u064A\u0629 \u0628\u062F\u0648\u0646 \u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0643\u0627\u0641\u064A\u0629.",
      sourceEvidence: [],
      ruleIds: ["integrity.attribution.competing_case_attribution"],
      confidence: assessment4("weakly_inferred", 0.4, ["integrity.attribution.competing_case_attribution"], []),
      integrityEvaluationScope: scope,
      invoiceId: attribution.selectedInvoiceId,
      invoiceNumber: attribution.selectedInvoiceNumber,
      needsHumanReview: true
    });
  }
  return drafts;
}
function detectHeaderExceptions(input, scope) {
  const { basketInvoiceMatch, invoiceStatusHint, attribution } = input;
  const drafts = [];
  if (invoiceStatusHint === "cancelled") {
    drafts.push({
      type: "cancelled_invoice_linked_to_case",
      stage: "invoice_header",
      severity: "high_priority",
      summary: "\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0647\u0630\u0647 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0645\u0644\u063A\u0627\u0629.",
      fact: "invoiceStatusHint = cancelled (\u062D\u0642\u064A\u0642\u0629 \u0645\u0624\u0643\u062F\u0629 \u0645\u0646 \u0627\u0644\u0645\u0633\u062A\u062F\u0639\u064A\u060C \u0648\u0644\u064A\u0633\u062A \u062A\u062E\u0645\u064A\u0646\u064B\u0627).",
      interpretation: "\u0645\u062D\u0627\u062F\u062B\u0629 \u0645\u0624\u0643\u062F\u0629 \u062A\u062C\u0627\u0631\u064A\u064B\u0627 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0644\u063A\u0627\u0629 \u2014 \u064A\u0633\u062A\u062D\u0642 \u0645\u0631\u0627\u062C\u0639\u0629 \u0639\u0627\u062C\u0644\u0629.",
      sourceEvidence: [],
      ruleIds: ["integrity.header.cancelled_invoice_linked_to_case"],
      confidence: assessment4("proven", 0.95, ["integrity.header.cancelled_invoice_linked_to_case"], []),
      integrityEvaluationScope: scope,
      invoiceId: basketInvoiceMatch.invoiceId ?? attribution.selectedInvoiceId,
      invoiceNumber: basketInvoiceMatch.invoiceNumber ?? attribution.selectedInvoiceNumber,
      needsHumanReview: true
    });
  } else if (invoiceStatusHint === "returned") {
    drafts.push({
      type: "returned_invoice_linked_to_case",
      stage: "invoice_header",
      severity: "high_priority",
      summary: "\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0647\u0630\u0647 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0645\u0631\u062A\u062C\u0639\u0629.",
      fact: "invoiceStatusHint = returned (\u062D\u0642\u064A\u0642\u0629 \u0645\u0624\u0643\u062F\u0629 \u0645\u0646 \u0627\u0644\u0645\u0633\u062A\u062F\u0639\u064A\u060C \u0648\u0644\u064A\u0633\u062A \u062A\u062E\u0645\u064A\u0646\u064B\u0627).",
      interpretation: "\u0645\u062D\u0627\u062F\u062B\u0629 \u0645\u0624\u0643\u062F\u0629 \u062A\u062C\u0627\u0631\u064A\u064B\u0627 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u062A\u0645 \u0625\u0631\u062C\u0627\u0639\u0647\u0627 \u2014 \u064A\u0633\u062A\u062D\u0642 \u0645\u0631\u0627\u062C\u0639\u0629 \u0639\u0627\u062C\u0644\u0629.",
      sourceEvidence: [],
      ruleIds: ["integrity.header.returned_invoice_linked_to_case"],
      confidence: assessment4("proven", 0.95, ["integrity.header.returned_invoice_linked_to_case"], []),
      integrityEvaluationScope: scope,
      invoiceId: basketInvoiceMatch.invoiceId ?? attribution.selectedInvoiceId,
      invoiceNumber: basketInvoiceMatch.invoiceNumber ?? attribution.selectedInvoiceNumber,
      needsHumanReview: true
    });
  }
  if (basketInvoiceMatch.headerEvidenceReady && basketInvoiceMatch.totalMatch === "mismatch") {
    const totalFact = basketInvoiceMatch.differences.find((d) => d.type === "total_mismatch");
    const explainedDiff = basketInvoiceMatch.differences.find((d) => d.type === "explained_difference");
    const unexplainedDiff = basketInvoiceMatch.differences.find((d) => d.type === "unexplained_difference");
    const explained = Boolean(explainedDiff);
    const basketAmount = typeof totalFact?.before === "number" ? totalFact.before : null;
    const invoiceAmount = typeof totalFact?.after === "number" ? totalFact.after : null;
    const difference = basketAmount != null && invoiceAmount != null ? invoiceAmount - basketAmount : null;
    const differencePercentage = difference != null && basketAmount ? difference / basketAmount * 100 : null;
    drafts.push({
      // Rule §10/§12: ONE canonical root exception for the total gap — the raw fact and its
      // explanation status are carried as fields on it, never as separate duplicate exceptions.
      type: explained ? "confirmed_total_invoice_mismatch" : "unexplained_total_difference",
      stage: "invoice_header",
      severity: explained ? "info" : "high_priority",
      summary: explained ? "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u064A\u062E\u062A\u0644\u0641 \u0639\u0646 \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0633\u0644\u0629 \u0627\u0644\u0645\u0624\u0643\u062F\u0629\u060C \u0644\u0643\u0646 \u0627\u0644\u0641\u0631\u0642 \u0645\u0648\u062B\u064E\u0651\u0642 \u0648\u0645\u064F\u0641\u0633\u064E\u0651\u0631." : "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u064A\u062E\u062A\u0644\u0641 \u0639\u0646 \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0633\u0644\u0629 \u0627\u0644\u0645\u0624\u0643\u062F\u0629 \u0628\u062F\u0648\u0646 \u062A\u0641\u0633\u064A\u0631 \u0645\u0648\u062B\u064E\u0651\u0642.",
      fact: `\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0633\u0644\u0629 = ${basketAmount ?? "\u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641"}\u060C \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 = ${invoiceAmount ?? "\u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641"}.`,
      interpretation: explained ? "\u0627\u0644\u0641\u0631\u0642 \u0645\u0641\u0633\u064E\u0651\u0631 \u0628\u062F\u0644\u064A\u0644 \u0645\u0648\u062B\u0642 (\u0631\u0633\u0648\u0645 \u062A\u0648\u0635\u064A\u0644/\u062E\u0635\u0645/\u0643\u0627\u0634 \u0628\u0627\u0643/\u062A\u0639\u062F\u064A\u0644 \u0645\u0648\u062B\u0642) \u2014 \u0644\u0644\u062A\u062F\u0642\u064A\u0642 \u0641\u0642\u0637\u060C \u0644\u064A\u0633 \u062A\u0646\u0628\u064A\u0647\u064B\u0627 \u0639\u0627\u062C\u0644\u0627\u064B." : "\u0641\u0631\u0642 \u0645\u0627\u0644\u064A \u062D\u0642\u064A\u0642\u064A \u063A\u064A\u0631 \u0645\u0641\u0633\u064E\u0651\u0631 \u2014 \u064A\u0633\u062A\u062D\u0642 \u0645\u0631\u0627\u062C\u0639\u0629.",
      sourceEvidence: [...totalFact?.evidence ?? [], ...explainedDiff?.evidence ?? unexplainedDiff?.evidence ?? []],
      ruleIds: [explained ? "integrity.header.total_mismatch.explained" : "integrity.header.total_mismatch.unexplained"],
      confidence: assessment4(
        explained ? "strongly_inferred" : "proven",
        explained ? 0.75 : 0.85,
        [explained ? "integrity.header.total_mismatch.explained" : "integrity.header.total_mismatch.unexplained"],
        []
      ),
      integrityEvaluationScope: scope,
      basketVersion: basketInvoiceMatch.basketVersion,
      invoiceId: basketInvoiceMatch.invoiceId,
      invoiceNumber: basketInvoiceMatch.invoiceNumber,
      expectedValue: basketAmount,
      observedValue: invoiceAmount,
      difference,
      differencePercentage,
      explained,
      explanationKind: explainedDiff?.explanation ?? null,
      needsHumanReview: !explained
    });
  }
  return drafts;
}
function detectItemExceptions(input, scope) {
  const { basketInvoiceMatch } = input;
  if (scope !== "header_and_items") return [];
  const drafts = [];
  basketInvoiceMatch.differences.forEach((d) => {
    if (d.type === "missing_item") {
      drafts.push({
        type: "confirmed_item_missing_from_invoice",
        stage: "invoice_items",
        severity: "review",
        summary: `\u0627\u0644\u0635\u0646\u0641 "${d.key}" \u0645\u0624\u0643\u062F \u0641\u064A \u0627\u0644\u0633\u0644\u0629 \u0648\u0644\u0645 \u064A\u0638\u0647\u0631 \u0641\u064A \u0628\u0646\u0648\u062F \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629.`,
        fact: `before(\u0627\u0644\u0643\u0645\u064A\u0629 \u0641\u064A \u0627\u0644\u0633\u0644\u0629) = ${d.before}, after(\u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629) = \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F.`,
        interpretation: "\u063A\u064A\u0627\u0628 \u0635\u0646\u0641 \u0645\u0624\u0643\u062F \u0639\u0646 \u0628\u0646\u0648\u062F \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u2014 \u064A\u0633\u062A\u062D\u0642 \u062A\u062F\u0642\u064A\u0642\u064B\u0627 \u062A\u0634\u063A\u064A\u0644\u064A\u064B\u0627\u060C \u0648\u0644\u064A\u0633 \u0627\u062A\u0647\u0627\u0645\u064B\u0627 \u0644\u0623\u064A \u0637\u0631\u0641.",
        sourceEvidence: d.evidence,
        ruleIds: ["integrity.items.confirmed_item_missing_from_invoice"],
        confidence: d.confidence,
        integrityEvaluationScope: scope,
        basketVersion: basketInvoiceMatch.basketVersion,
        invoiceId: basketInvoiceMatch.invoiceId,
        invoiceNumber: basketInvoiceMatch.invoiceNumber,
        expectedValue: d.before,
        observedValue: d.after,
        needsHumanReview: true
      });
    } else if (d.type === "extra_item") {
      drafts.push({
        type: "extra_invoice_item",
        stage: "invoice_items",
        severity: "review",
        summary: `\u0627\u0644\u0635\u0646\u0641 "${d.key}" \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0648\u0644\u0645 \u064A\u0643\u0646 \u062C\u0632\u0621\u064B\u0627 \u0645\u0646 \u0627\u0644\u0633\u0644\u0629 \u0627\u0644\u0645\u0624\u0643\u062F\u0629.`,
        fact: `before(\u0641\u064A \u0627\u0644\u0633\u0644\u0629) = \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F, after(\u0627\u0644\u0643\u0645\u064A\u0629 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629) = ${d.after}.`,
        interpretation: "\u0635\u0646\u0641 \u0625\u0636\u0627\u0641\u064A \u063A\u064A\u0631 \u0645\u064F\u0641\u0633\u064E\u0651\u0631 \u0628\u062A\u0639\u062F\u064A\u0644 \u0645\u0648\u062B\u064E\u0651\u0642 \u0641\u064A \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u2014 \u064A\u0633\u062A\u062D\u0642 \u062A\u062F\u0642\u064A\u0642\u064B\u0627 \u062A\u0634\u063A\u064A\u0644\u064A\u064B\u0627.",
        sourceEvidence: d.evidence,
        ruleIds: ["integrity.items.extra_invoice_item"],
        confidence: d.confidence,
        integrityEvaluationScope: scope,
        basketVersion: basketInvoiceMatch.basketVersion,
        invoiceId: basketInvoiceMatch.invoiceId,
        invoiceNumber: basketInvoiceMatch.invoiceNumber,
        expectedValue: d.before,
        observedValue: d.after,
        needsHumanReview: true
      });
    } else if (d.type === "quantity_mismatch") {
      const before = typeof d.before === "number" ? d.before : null;
      const after = typeof d.after === "number" ? d.after : null;
      drafts.push({
        type: "confirmed_quantity_mismatch",
        stage: "invoice_items",
        severity: "review",
        summary: `\u0643\u0645\u064A\u0629 \u0627\u0644\u0635\u0646\u0641 "${d.key}" \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u062A\u062E\u062A\u0644\u0641 \u0639\u0646 \u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0624\u0643\u062F\u0629 \u0641\u064A \u0627\u0644\u0633\u0644\u0629.`,
        fact: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0641\u064A \u0627\u0644\u0633\u0644\u0629 = ${before}, \u0627\u0644\u0643\u0645\u064A\u0629 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 = ${after}.`,
        interpretation: "\u0641\u0631\u0642 \u0641\u064A \u0627\u0644\u0643\u0645\u064A\u0629 \u0639\u0644\u0649 \u0645\u0633\u062A\u0648\u0649 \u0635\u0646\u0641 \u0645\u062D\u062F\u062F \u0627\u0644\u0647\u0648\u064A\u0629 \u2014 \u064A\u0633\u062A\u062D\u0642 \u062A\u062F\u0642\u064A\u0642\u064B\u0627 \u062A\u0634\u063A\u064A\u0644\u064A\u064B\u0627.",
        sourceEvidence: d.evidence,
        ruleIds: ["integrity.items.confirmed_quantity_mismatch"],
        confidence: d.confidence,
        integrityEvaluationScope: scope,
        basketVersion: basketInvoiceMatch.basketVersion,
        invoiceId: basketInvoiceMatch.invoiceId,
        invoiceNumber: basketInvoiceMatch.invoiceNumber,
        expectedValue: before,
        observedValue: after,
        difference: before != null && after != null ? after - before : null,
        needsHumanReview: true
      });
    }
  });
  if (basketInvoiceMatch.humanReviewReasons.includes("ambiguous_product_alias")) {
    drafts.push({
      type: "product_identity_conflict",
      stage: "invoice_items",
      severity: "review",
      summary: "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0647\u0648\u064A\u0629 \u0623\u062D\u062F \u0627\u0644\u0645\u0646\u062A\u062C\u0627\u062A \u0628\u064A\u0646 \u0628\u0646\u0648\u062F \u0627\u0644\u0633\u0644\u0629 \u0648\u0628\u0646\u0648\u062F \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629.",
      fact: "\u0623\u0643\u062B\u0631 \u0645\u0646 \u0628\u0646\u062F \u0641\u0627\u062A\u0648\u0631\u0629 \u064A\u062A\u0637\u0627\u0628\u0642 \u0646\u0635\u064A\u064B\u0627 \u0645\u0639 \u0646\u0641\u0633 \u0627\u0633\u0645 \u0627\u0644\u0645\u0646\u062A\u062C \u0627\u0644\u0645\u0624\u0643\u062F \u2014 \u0644\u0645 \u064A\u062A\u0645 \u0627\u062E\u062A\u064A\u0627\u0631 \u0623\u062D\u062F\u0647\u0627 \u062A\u0644\u0642\u0627\u0626\u064A\u064B\u0627.",
      interpretation: "\u064A\u062A\u0637\u0644\u0628 \u0645\u0631\u0627\u062C\u0639\u0629 \u0628\u0634\u0631\u064A\u0629 \u0644\u062A\u062D\u062F\u064A\u062F \u0627\u0644\u0628\u0646\u062F \u0627\u0644\u0635\u062D\u064A\u062D \u2014 \u0644\u0627 \u062A\u062E\u0645\u064A\u0646 \u0622\u0644\u064A.",
      sourceEvidence: [],
      ruleIds: ["integrity.items.product_identity_conflict"],
      confidence: assessment4("weakly_inferred", 0.4, ["integrity.items.product_identity_conflict"], []),
      integrityEvaluationScope: scope,
      basketVersion: basketInvoiceMatch.basketVersion,
      invoiceId: basketInvoiceMatch.invoiceId,
      invoiceNumber: basketInvoiceMatch.invoiceNumber,
      needsHumanReview: true
    });
  }
  return drafts;
}
function deriveSalesIntegrityAssessment(input) {
  const { caseId, commercialConfirmation, protocolAssessment, attribution, basketInvoiceMatch, knownStaffIds = [] } = input;
  const scope = basketInvoiceMatch.integrityEvaluationScope;
  const applicability = protocolAssessment.applicability ?? "applicable";
  const policyState = deriveProtocolPolicyComplianceState({
    applicability,
    protocolCompliant: protocolAssessment.protocolCompliant,
    caseEndedAt: input.caseEndedAt ?? null,
    protocolPolicyEffectiveAt: input.protocolPolicyEffectiveAt
  });
  const drafts = [
    ...detectProtocolExceptions(input, scope, policyState),
    ...detectAttributionExceptions(input, scope),
    ...detectHeaderExceptions(input, scope),
    ...detectItemExceptions(input, scope)
  ];
  const exceptions = drafts.map((d, index) => ({
    exceptionId: `${caseId}:exception:${index}:${d.type}`,
    caseId,
    type: d.type,
    stage: d.stage,
    severity: d.severity,
    status: "open",
    summary: d.summary,
    fact: d.fact,
    interpretation: d.interpretation,
    sourceEvidence: d.sourceEvidence,
    ruleIds: d.ruleIds,
    basketVersion: d.basketVersion ?? null,
    invoiceId: d.invoiceId ?? null,
    invoiceNumber: d.invoiceNumber ?? null,
    expectedValue: d.expectedValue ?? null,
    observedValue: d.observedValue ?? null,
    difference: d.difference ?? null,
    differencePercentage: d.differencePercentage ?? null,
    explained: d.explained ?? false,
    explanationKind: d.explanationKind ?? null,
    confidence: d.confidence,
    integrityEvaluationScope: d.integrityEvaluationScope,
    needsHumanReview: d.needsHumanReview ?? false,
    involvedStaffIds: d.involvedStaffIds ?? knownStaffIds
  }));
  const highestSeverity = exceptions.length === 0 ? null : exceptions.reduce(
    (acc, e) => SEVERITY_ORDER[e.severity] > SEVERITY_ORDER[acc] ? e.severity : acc,
    "info"
  );
  const earliestBreakStage = exceptions.length === 0 ? null : exceptions.reduce(
    (acc, e) => STAGE_ORDER[e.stage] < STAGE_ORDER[acc] ? e.stage : acc,
    exceptions[0].stage
  );
  const humanReviewReasons = Array.from(
    /* @__PURE__ */ new Set([
      ...commercialConfirmation.humanReviewReasons,
      ...attribution.humanReviewReasons,
      ...basketInvoiceMatch.humanReviewReasons,
      ...exceptions.filter((e) => e.needsHumanReview).map((e) => e.type)
    ])
  );
  const needsHumanReview = commercialConfirmation.needsHumanReview || attribution.needsHumanReview || basketInvoiceMatch.needsHumanReview || exceptions.some((e) => e.needsHumanReview);
  const primaryEvidence = exceptions.flatMap((e) => e.sourceEvidence);
  const ruleIds = exceptions.length > 0 ? exceptions.flatMap((e) => e.ruleIds) : ["integrity.assessment.clean"];
  return {
    caseId,
    integrityEvaluationScope: scope,
    commercialState: commercialConfirmation.currentState,
    protocolCompliant: protocolAssessment.protocolCompliant,
    attributionLevel: attribution.attributionLevel,
    basketInvoiceOverallMatch: basketInvoiceMatch.overallMatch,
    exceptions,
    highestSeverity,
    exceptionCount: exceptions.length,
    earliestBreakStage,
    needsHumanReview,
    humanReviewReasons,
    primaryEvidence,
    ruleIds,
    canEvaluateHeaderIntegrity: basketInvoiceMatch.headerEvidenceReady,
    canEvaluateItemIntegrity: basketInvoiceMatch.itemEvidenceReady,
    canEvaluateFulfillmentIntegrity: false,
    protocolPolicyCompliance: policyState
  };
}

// src/lib/salesIntelligence/historicalCommercialClosureEngine.ts
var HISTORICAL_BARE_SEND_ACCEPTANCE_RX = /^ابعت(?:ه|ها|هم|يه|يهم)?[!.، ]*$/i;
var HISTORICAL_STAFF_FULFILLMENT_RX = /جاري\s*(?:التجهيز|الإرسال|الارسال)|تم\s*(?:تأكيد\s*الطلب|تسجيل(?:\s*طلبك)?|الإرسال|الارسال)|من\s*عني[اى]|عني[اى]\s*حاضر|^عني[اى][!.، ]*$/i;
function assessment5(level, score, ruleIds, evidence) {
  return { level, score, ruleIds, evidence };
}
function refFor2(message2, description) {
  return { sourceTable: "whatsapp_review_sources", sourceId: "", messageIds: [message2.id], description };
}
function deriveHistoricalCommercialClosureAssessment(caseId, scopedMessages, commercial, activeItems, announcedValueAvailable) {
  const customerMessages2 = scopedMessages.filter((m) => m.role === "customer" && m.isMeaningful);
  const staffMessages2 = scopedMessages.filter((m) => m.role === "staff" && m.isMeaningful);
  const requestSignals = extractRequestSignals(scopedMessages);
  const productRefSignals = extractProductReferenceSignals(scopedMessages);
  const purchaseIntentDetected = requestSignals.length > 0 || productRefSignals.length > 0 || activeItems.length > 0;
  const acceptanceSignalMessages = extractAcceptanceSignals(scopedMessages).filter(isSubstantiveConfirmationSignal).map((s) => scopedMessages.find((m) => m.id === s.messageId)).filter((m) => Boolean(m));
  const bareSendMessages = customerMessages2.filter((m) => HISTORICAL_BARE_SEND_ACCEPTANCE_RX.test(m.text));
  const customerAcceptanceMessages = Array.from(/* @__PURE__ */ new Set([...acceptanceSignalMessages, ...bareSendMessages]));
  const customerAcceptanceDetected = customerAcceptanceMessages.length > 0;
  const fulfillmentMessages = staffMessages2.filter((m) => HISTORICAL_STAFF_FULFILLMENT_RX.test(m.text));
  const staffFulfillmentIntentDetected = fulfillmentMessages.length > 0;
  const basketReconstructable = activeItems.some(
    (item) => item.resolutionStatus === "proven" || item.resolutionStatus === "partially_proven"
  );
  const multipleUnresolvedProducts = activeItems.length > 1;
  let closureLevel;
  let needsHumanReview = false;
  const ruleIds = [];
  if (commercial.currentState === "commercial_confirmation_complete") {
    closureLevel = "explicit";
    ruleIds.push(commercial.summaryPresented ? "historical_closure.explicit_via_formal_protocol" : "historical_closure.explicit_customer_staff_confirmation");
  } else if (!purchaseIntentDetected) {
    closureLevel = "unknown";
    ruleIds.push("historical_closure.no_purchase_intent");
  } else if (customerAcceptanceDetected && staffFulfillmentIntentDetected) {
    if (multipleUnresolvedProducts) {
      closureLevel = "weakly_inferred";
      needsHumanReview = true;
      ruleIds.push("historical_closure.ambiguous_multiple_unresolved_products");
    } else {
      closureLevel = "strongly_inferred";
      ruleIds.push("historical_closure.customer_acceptance_and_staff_fulfillment_intent");
    }
  } else if (customerAcceptanceDetected || staffFulfillmentIntentDetected) {
    closureLevel = "weakly_inferred";
    ruleIds.push("historical_closure.partial_signal_only");
  } else {
    closureLevel = "not_closed";
    ruleIds.push("historical_closure.purchase_intent_without_closure");
  }
  const confidenceByLevel = {
    explicit: { level: "proven", score: 0.95 },
    strongly_inferred: { level: "strongly_inferred", score: 0.7 },
    weakly_inferred: { level: "weakly_inferred", score: 0.4 },
    not_closed: { level: "strongly_inferred", score: 0.75 },
    unknown: { level: "unknown", score: 0.2 }
  };
  const evidenceMessages = [...customerAcceptanceMessages, ...fulfillmentMessages];
  const evidence = evidenceMessages.map(
    (m) => refFor2(m, `${m.role === "customer" ? "\u0625\u0634\u0627\u0631\u0629 \u0642\u0628\u0648\u0644 \u062A\u0627\u0631\u064A\u062E\u064A\u0629 \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644" : "\u0625\u0634\u0627\u0631\u0629 \u0646\u064A\u0629 \u062A\u0646\u0641\u064A\u0630 \u062A\u0627\u0631\u064A\u062E\u064A\u0629 \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641"}: "${m.text.slice(0, 120)}".`)
  );
  const { level, score } = confidenceByLevel[closureLevel];
  return {
    caseId,
    purchaseIntentDetected,
    customerAcceptanceDetected,
    staffFulfillmentIntentDetected,
    basketReconstructable,
    announcedValueAvailable,
    closureLevel,
    primaryMessageIds: Array.from(new Set(evidenceMessages.map((m) => m.id))),
    confidence: assessment5(level, score, ruleIds, evidence),
    needsHumanReview,
    ruleIds
  };
}

// src/lib/salesIntelligence/financialSettlementEngine.ts
function ref(messageId2, description) {
  return { sourceTable: "whatsapp_review_sources", sourceId: "", messageIds: [messageId2], description };
}
function confidence(level, score, ruleIds, evidence) {
  return { level, score, ruleIds, evidence };
}
function clean(value) {
  return value == null ? "" : String(value).trim();
}
function invoiceRowIdentity(row) {
  if (!row) return { id: null, number: null };
  const raw = row;
  const number = clean(raw.invoice_number ?? raw.invoice_no) || null;
  const id = clean(raw.id ?? number) || null;
  return { id, number };
}
function deriveFinancialSettlementAssessment(input) {
  const signals = detectPaymentSettlementSignals(input.messages);
  const invoiceAmountRaw = input.selectedInvoiceRow ? getInvoiceAmount(input.selectedInvoiceRow) : 0;
  const invoiceAmount = invoiceAmountRaw > 0 ? invoiceAmountRaw : null;
  const announced = signals.announcedPaymentAmount;
  const delta = announced != null && invoiceAmount != null ? Math.abs(announced - invoiceAmount) : null;
  const amountMatch = delta == null ? "not_available" : delta <= 0.5 ? "exact" : delta <= Math.max(2, invoiceAmount * 0.01) ? "near_match" : "different";
  const selectedRow = invoiceRowIdentity(input.selectedInvoiceRow);
  const selectedInvoiceMatchesRow = Boolean(
    input.selectedInvoiceRow && input.attribution.selectedInvoiceId && selectedRow.id === input.attribution.selectedInvoiceId && (!input.attribution.selectedInvoiceNumber || !selectedRow.number || selectedRow.number === input.attribution.selectedInvoiceNumber)
  );
  const identitySafe = input.customerIdentityStatus === void 0 || input.customerIdentityStatus === "resolved";
  const attributionStrong = Boolean(input.attribution.selectedInvoiceId) && ["proven", "strongly_inferred"].includes(input.attribution.attributionLevel) && input.attribution.isOfficialForStaffEvaluation && input.attribution.contradictions.length === 0 && !input.attribution.needsHumanReview && selectedInvoiceMatchesRow;
  const completePaymentEvidence = signals.completeSequence && signals.paymentProofMessageId !== null && signals.receiptAcknowledgementMessageId !== null;
  const onlyLacksTransactionalCorroboration = input.attribution.humanReviewReasons.length > 0 && input.attribution.humanReviewReasons.every((reason) => reason === "statistical_invoice_lacks_transactional_corroboration");
  const statisticalAttributionCorroboratedByPayment = Boolean(input.attribution.selectedInvoiceId) && input.attribution.attributionLevel === "strongly_inferred" && input.attribution.contradictions.length === 0 && onlyLacksTransactionalCorroboration && selectedInvoiceMatchesRow && completePaymentEvidence && amountMatch === "exact";
  let status = "not_detected";
  let needsHumanReview = false;
  const ruleIds = [];
  if (!signals.paymentContextMessageId) {
    ruleIds.push("financial_settlement.no_payment_context");
  } else if (!selectedInvoiceMatchesRow && input.attribution.selectedInvoiceId) {
    status = "pending";
    needsHumanReview = true;
    ruleIds.push("financial_settlement.selected_invoice_row_mismatch");
  } else if (amountMatch === "different" && completePaymentEvidence && attributionStrong) {
    status = "contradicted";
    needsHumanReview = true;
    ruleIds.push("financial_settlement.payment_amount_conflicts_with_selected_invoice");
  } else if (completePaymentEvidence && amountMatch === "exact" && (attributionStrong || statisticalAttributionCorroboratedByPayment) && identitySafe) {
    status = "settled";
    ruleIds.push(
      "financial_settlement.exact_invoice_amount",
      "financial_settlement.customer_payment_proof_present",
      "financial_settlement.staff_receipt_acknowledged",
      attributionStrong ? "financial_settlement.strong_clean_invoice_attribution" : "financial_settlement.exact_payment_corroborates_statistical_invoice",
      "financial_settlement.selected_invoice_row_identity_confirmed"
    );
  } else {
    status = "pending";
    if (!identitySafe) {
      needsHumanReview = true;
      ruleIds.push("financial_settlement.customer_identity_not_resolved");
    }
    if (!attributionStrong) ruleIds.push("financial_settlement.invoice_attribution_not_strong_clean");
    if (amountMatch === "near_match") {
      needsHumanReview = true;
      ruleIds.push("financial_settlement.near_amount_requires_review");
    }
    if (amountMatch === "different" && selectedInvoiceMatchesRow) {
      needsHumanReview = true;
      ruleIds.push("financial_settlement.payment_amount_conflicts_with_selected_invoice");
    }
    if (amountMatch === "not_available") ruleIds.push("financial_settlement.amount_not_reconciled");
    if (!signals.paymentProofMessageId) ruleIds.push("financial_settlement.customer_payment_proof_missing");
    if (!signals.receiptAcknowledgementMessageId) ruleIds.push("financial_settlement.staff_receipt_ack_missing");
  }
  const evidence = [];
  if (signals.paymentContextMessageId) evidence.push(ref(signals.paymentContextMessageId, "\u0627\u0644\u0645\u0648\u0638\u0641 \u0623\u0631\u0633\u0644 \u0633\u064A\u0627\u0642/\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062A\u062D\u0648\u064A\u0644."));
  if (signals.totalQuestionMessageId) evidence.push(ref(signals.totalQuestionMessageId, "\u0627\u0644\u0639\u0645\u064A\u0644 \u0633\u0623\u0644 \u0639\u0646 \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u062D\u0633\u0627\u0628 \u0641\u064A \u0633\u064A\u0627\u0642 \u0627\u0644\u062A\u0633\u0648\u064A\u0629."));
  if (signals.amountMessageId && announced != null) evidence.push(ref(signals.amountMessageId, `\u0627\u0644\u0645\u0648\u0638\u0641 \u0623\u0639\u0644\u0646 \u0645\u0628\u0644\u063A \u0627\u0644\u062A\u0633\u0648\u064A\u0629: ${announced} \u062C\u0646\u064A\u0647.`));
  if (signals.paymentProofMessageId) evidence.push(ref(signals.paymentProofMessageId, `\u0627\u0644\u0639\u0645\u064A\u0644 \u0623\u0631\u0633\u0644 \u0625\u062B\u0628\u0627\u062A \u062F\u0641\u0639 \u0645\u0631\u062A\u0628\u0637 \u0628\u0633\u064A\u0627\u0642 \u0627\u0644\u062A\u062D\u0648\u064A\u0644 (${signals.paymentProofKind}).`));
  if (signals.receiptAcknowledgementMessageId) evidence.push(ref(signals.receiptAcknowledgementMessageId, "\u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629 \u0623\u0642\u0631\u062A \u0628\u0627\u0633\u062A\u0644\u0627\u0645 \u0627\u0644\u062F\u0641\u0639 \u062F\u0627\u062E\u0644 \u0646\u0641\u0633 \u062A\u0633\u0644\u0633\u0644 \u0627\u0644\u062A\u0633\u0648\u064A\u0629."));
  if (input.attribution.selectedInvoiceId) {
    evidence.push({
      sourceTable: "sales_invoices",
      sourceId: input.attribution.selectedInvoiceId,
      description: invoiceAmount != null ? `\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u062E\u062A\u0627\u0631\u0629 ${input.attribution.selectedInvoiceNumber ?? ""} \u0628\u0642\u064A\u0645\u0629 ${invoiceAmount} \u062C\u0646\u064A\u0647\u060C \u0648\u062A\u0645 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0647\u0648\u064A\u0629 \u0635\u0641 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u062E\u062A\u0627\u0631.` : `\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u062E\u062A\u0627\u0631\u0629 ${input.attribution.selectedInvoiceNumber ?? ""}.`
    });
  }
  const level = status === "settled" ? "strongly_inferred" : status === "contradicted" ? "unknown" : status === "pending" ? "weakly_inferred" : "unknown";
  const score = status === "settled" ? 0.95 : status === "pending" ? 0.45 : 0;
  return {
    caseId: input.caseId,
    status,
    paymentMethod: signals.paymentContextMessageId ? "transfer" : "unknown",
    paymentContextDetected: Boolean(signals.paymentContextMessageId),
    totalQuestionDetected: Boolean(signals.totalQuestionMessageId),
    announcedPaymentAmount: announced,
    invoiceAmount,
    amountDifference: delta,
    amountMatch,
    paymentProofDetected: Boolean(signals.paymentProofMessageId),
    paymentProofKind: signals.paymentProofKind,
    receiptAcknowledged: Boolean(signals.receiptAcknowledgementMessageId),
    selectedInvoiceId: input.attribution.selectedInvoiceId,
    selectedInvoiceNumber: input.attribution.selectedInvoiceNumber,
    attributionLevel: input.attribution.attributionLevel,
    isOfficialInvoiceAttribution: input.attribution.isOfficialForStaffEvaluation && selectedInvoiceMatchesRow,
    primaryMessageIds: signals.primaryMessageIds,
    confidence: confidence(level, score, ruleIds, evidence),
    needsHumanReview,
    ruleIds
  };
}

// src/lib/salesIntelligence/saleProofState.ts
var UNCONDITIONAL_CONTRADICTION_EXCEPTION_TYPES = /* @__PURE__ */ new Set([
  "identity_conflict",
  "competing_case_attribution",
  "cancelled_invoice_linked_to_case",
  "returned_invoice_linked_to_case",
  "unexplained_total_difference",
  "confirmed_item_missing_from_invoice",
  "extra_invoice_item",
  "confirmed_quantity_mismatch"
]);
var TRUSTED_ONLY_CONTRADICTION_EXCEPTION_TYPES = /* @__PURE__ */ new Set([
  "branch_conflict"
]);
var CONTRADICTION_CATEGORY_BY_EXCEPTION_TYPE = {
  identity_conflict: "cross_customer_invoice_link",
  competing_case_attribution: "cross_case_invoice_collision",
  cancelled_invoice_linked_to_case: "cancelled_invoice_linked_to_case",
  returned_invoice_linked_to_case: "returned_invoice_linked_to_case",
  unexplained_total_difference: "unexplained_amount_conflict",
  confirmed_item_missing_from_invoice: "item_evidence_conflict",
  extra_invoice_item: "item_evidence_conflict",
  confirmed_quantity_mismatch: "item_evidence_conflict",
  branch_conflict: "cross_branch_invoice_link"
};
function detectContradictionCategories(input) {
  const isTrustedCandidate = input.attribution.selectedCandidate?.directInvoiceLink === true;
  const categories = /* @__PURE__ */ new Set();
  for (const exception of input.integrityAssessment.exceptions) {
    if (UNCONDITIONAL_CONTRADICTION_EXCEPTION_TYPES.has(exception.type)) {
      categories.add(CONTRADICTION_CATEGORY_BY_EXCEPTION_TYPE[exception.type]);
    } else if (isTrustedCandidate && TRUSTED_ONLY_CONTRADICTION_EXCEPTION_TYPES.has(exception.type)) {
      categories.add(CONTRADICTION_CATEGORY_BY_EXCEPTION_TYPE[exception.type]);
    }
  }
  if (isTrustedCandidate && input.attribution.selectedCandidate?.disqualifiers.includes("temporal_inversion_invoice_predates_case")) {
    categories.add("temporal_inversion_conflict");
  }
  return Array.from(categories);
}
function collectContradictionEvidence(input, categories) {
  const relevantTypes = new Set(
    Object.entries(CONTRADICTION_CATEGORY_BY_EXCEPTION_TYPE).filter(([, category]) => categories.includes(category)).map(([type]) => type)
  );
  return input.integrityAssessment.exceptions.filter((e) => relevantTypes.has(e.type)).flatMap((e) => e.sourceEvidence);
}
function mapStateToConfidenceLevel(state) {
  switch (state) {
    case "proven":
      return "proven";
    case "strongly_supported":
      return "strongly_inferred";
    case "weakly_supported":
      return "weakly_inferred";
    case "unknown":
    case "contradicted":
      return "unknown";
  }
}
function scoreForState(state) {
  switch (state) {
    case "proven":
      return 1;
    case "strongly_supported":
      return 0.75;
    case "weakly_supported":
      return 0.4;
    case "unknown":
    case "contradicted":
      return 0;
  }
}
function deriveSaleProofState(input) {
  const { attribution, basketInvoiceMatch } = input;
  const candidate = attribution.selectedCandidate;
  const isTrustedCandidate = candidate?.directInvoiceLink === true;
  const contradictions = detectContradictionCategories(input);
  const ruleIds = [];
  let state;
  let proofSource;
  if (contradictions.length > 0) {
    state = "contradicted";
    proofSource = isTrustedCandidate ? "trusted_invoice_with_contradiction" : "statistical_with_contradiction";
    ruleIds.push("sale_proof.state.contradicted", ...contradictions.map((c) => `sale_proof.contradiction.${c}`));
  } else if (isTrustedCandidate) {
    state = "proven";
    proofSource = "trusted_invoice";
    ruleIds.push("sale_proof.state.proven", "sale_proof.rule.trusted_invoice_link");
  } else if (attribution.candidateCount === 0 || !attribution.selectedInvoiceId || attribution.attributionLevel === "unknown") {
    state = "unknown";
    proofSource = "none";
    ruleIds.push("sale_proof.state.unknown");
  } else if (attribution.attributionLevel === "strongly_inferred" && attribution.isOfficialForStaffEvaluation) {
    state = "strongly_supported";
    proofSource = "statistical_strong";
    ruleIds.push("sale_proof.state.strongly_supported");
  } else {
    state = "weakly_supported";
    proofSource = "statistical_weak";
    ruleIds.push("sale_proof.state.weakly_supported");
  }
  const trustedInvoiceId = state === "proven" ? attribution.selectedInvoiceId : null;
  const evidence = state === "contradicted" ? collectContradictionEvidence(input, contradictions) : attribution.confidence.evidence;
  const needsHumanReview = state === "contradicted" || attribution.needsHumanReview || basketInvoiceMatch.needsHumanReview || input.integrityAssessment.needsHumanReview;
  return {
    caseId: attribution.caseId,
    state,
    confidence: {
      level: mapStateToConfidenceLevel(state),
      score: scoreForState(state),
      ruleIds,
      evidence
    },
    evidence,
    contradictions,
    ruleIds,
    proofSource,
    trustedInvoiceId,
    selectedInvoiceId: attribution.selectedInvoiceId,
    selectedInvoiceNumber: attribution.selectedInvoiceNumber,
    invoiceEvidenceScope: basketInvoiceMatch.integrityEvaluationScope,
    itemEvidenceReady: basketInvoiceMatch.itemEvidenceReady,
    quantityEvidenceReady: basketInvoiceMatch.itemEvidenceReady,
    needsHumanReview
  };
}

// src/lib/salesIntelligence/canonicalSalesOutcomeEngine.ts
function deriveCanonicalSalesOutcome(input) {
  const {
    caseId,
    caseType,
    commercialConfirmation,
    saleProof,
    financialSettlement,
    invoiceBackedOrderClosure,
    hasMeaningfulBasketItems,
    needsHumanReview
  } = input;
  const base = {
    caseId,
    saleProofState: saleProof.state,
    needsHumanReview: needsHumanReview || saleProof.needsHumanReview
  };
  if (caseType === "information_only" && !hasMeaningfulBasketItems) {
    return {
      ...base,
      outcome: "information_only",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: false,
      reasonCodes: ["outcome.information_only"]
    };
  }
  if (caseType === "follow_up") {
    return {
      ...base,
      needsHumanReview: true,
      outcome: "needs_review",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: false,
      reasonCodes: ["outcome.noncommercial_followup_requires_review"]
    };
  }
  if (caseType === "mixed") {
    return {
      ...base,
      needsHumanReview: true,
      outcome: "needs_review",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: false,
      reasonCodes: ["outcome.independent_multiple_requests_require_review"]
    };
  }
  if (saleProof.state === "proven") {
    return {
      ...base,
      outcome: "sale_proven",
      isSaleCountable: true,
      isRevenueCountable: true,
      isOrderConfirmed: commercialConfirmation.currentState === "commercial_confirmation_complete",
      reasonCodes: ["outcome.sale_proven.trusted_invoice"]
    };
  }
  if (saleProof.state === "contradicted") {
    return {
      ...base,
      outcome: "needs_review",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: commercialConfirmation.currentState === "commercial_confirmation_complete",
      reasonCodes: ["outcome.sale_evidence_contradicted"]
    };
  }
  if (commercialConfirmation.currentState === "rejected") {
    return {
      ...base,
      outcome: "customer_rejected",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: false,
      reasonCodes: ["outcome.customer_rejected"]
    };
  }
  if (financialSettlement?.status === "settled") {
    return {
      ...base,
      outcome: "order_confirmed_unproven",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: true,
      reasonCodes: ["outcome.financial_settlement_closed_sale_not_proven"]
    };
  }
  if (invoiceBackedOrderClosure) {
    return {
      ...base,
      outcome: "order_confirmed_unproven",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: true,
      reasonCodes: ["outcome.invoice_backed_order_closed_sale_not_proven"]
    };
  }
  if (commercialConfirmation.currentState === "commercial_confirmation_complete") {
    return {
      ...base,
      outcome: "order_confirmed_unproven",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: true,
      reasonCodes: ["outcome.order_confirmed_without_proven_sale"]
    };
  }
  if (commercialConfirmation.customerConfirmed) {
    return {
      ...base,
      outcome: "customer_confirmed_unproven",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: false,
      reasonCodes: ["outcome.customer_confirmed_without_final_order_or_sale_proof"]
    };
  }
  if (hasMeaningfulBasketItems) {
    return {
      ...base,
      outcome: "open_opportunity",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: false,
      reasonCodes: ["outcome.open_commercial_opportunity"]
    };
  }
  if (needsHumanReview) {
    return {
      ...base,
      outcome: "needs_review",
      isSaleCountable: false,
      isRevenueCountable: false,
      isOrderConfirmed: false,
      reasonCodes: ["outcome.insufficient_or_conflicting_evidence"]
    };
  }
  return {
    ...base,
    outcome: "unknown",
    isSaleCountable: false,
    isRevenueCountable: false,
    isOrderConfirmed: false,
    reasonCodes: ["outcome.unknown"]
  };
}

// src/lib/salesIntelligence/complaintAssessmentEngine.ts
var COMPLAINT_RX = /(?:زعلان|متضايق|غاضب|شكوى|مشكله|مشكلة|مش\s*راضي|سيئ|وحش|خدمة\s*وحشه|خدمة\s*سيئه|كل\s*مرة|كل\s*مره|بشتكي|ليه\s*كده|(?:طريق[ةه]|[أا]سلوب|معامل[ةه]).{0,35}(?:سخيف|سيئ|وحش|مش\s*لائق)|(?:المندوب|الدليفري).{0,25}(?:بيزعق|بيشخط|شتمني|[أا]هانني))/i;
var APOLOGY_RX = /(?:متاسف|متأسف|آسف|اسف|بنعتذر|نعتذر|بعتذر|[أا]عتذر|حقك\s*علينا|معلش)/i;
var REMEDY_RX = (
  // Sending the missing/replacement item is a concrete remedy ("هنبعت العلبة الناقصة حالا").
  /(?:هحل|هنحل|هنبدل|هبدل|هنرجع|هنبعت|هبعت|هنبعتل|هبعتل|هنرسل|هرسل|هنستبدل|هستبدل|هنعوض|هعوض|هرجع\s*المبلغ|هتابع|هراجع|هكلم|هنكلم|هنوفر|هشوف|هراجع\s*بنفسي|(?:صعدت|هصعد)\s*(?:الموضوع|الشكوى|الموقف)|تم\s*تصعيد\s*(?:الموضوع|الشكوى))/i
);
var HOSTILE_RX = /(?:لو\s*مش\s*عاجبك|مش\s*مشكلتي|مش\s*شغلي|بلاش\s*زن|ما\s*تزنش|انت\s*غلطان|إنت\s*غلطان|روح\s*اشتكي|اخرس|اخرسي)/i;
var STAFF_RESOLUTION_RX = /(?:اتحل(?:ت)?\s*(?:المشكله|المشكلة|الموضوع)?|تم\s*(?:حل|معالجة)\s*(?:المشكله|المشكلة|الموضوع)?|اتظبط(?:ت)?\s*(?:المشكله|المشكلة|الموضوع)?)/i;
var CUSTOMER_RESOLUTION_RX = /(?:المشكله\s*اتحلت|المشكلة\s*اتحلت|الموضوع\s*اتحل|كده\s*تمام|كدا\s*تمام|تمام\s*كده|تمام\s*كدا|شكرا.*(?:اتحل|اتظبط|تمام))/i;
var NO_COMPLAINT_ASSURANCE_RX = /^\s*(?:(?:تمام|حاضر|لا|لأ)\s*[,،]?\s*)?(?:مفيش|مافيش|ما\s*فيش|مش\s*فيه|لا\s*توجد)\s+(?:أي\s+)?(?:مشكل[ةه]|مشاكل|شكوى)\s*(?:(?:الحمد\s*لله|شكرا|شكراً|خالص|يا\s*دكتور)[\s،,.!]*)*$/i;
function isNoComplaintAssurance(text6) {
  return NO_COMPLAINT_ASSURANCE_RX.test(text6.trim());
}
function isExplicitCustomerComplaint(message2) {
  return message2.role === "customer" && !isNoComplaintAssurance(message2.text) && COMPLAINT_RX.test(message2.text);
}
var unique = (ids) => Array.from(new Set(ids.filter(Boolean)));
function deriveCanonicalComplaintAssessment(input) {
  const meaningful = input.messages.filter((message2) => message2.meaningful);
  const firstComplaintIndex = meaningful.findIndex(
    (message2) => isExplicitCustomerComplaint(message2)
  );
  if (firstComplaintIndex < 0) {
    return {
      version: "canonical-complaint-v1",
      caseId: input.caseId,
      state: "none",
      complaintMessageIds: [],
      staffResponseMessageIds: [],
      apologyMessageIds: [],
      remedyAttemptMessageIds: [],
      hostileResponseMessageIds: [],
      resolutionMessageIds: [],
      evidenceMessageIds: [],
      confidence: "high",
      ruleIds: ["complaint.none.no_explicit_customer_complaint"]
    };
  }
  const afterComplaint = meaningful.slice(firstComplaintIndex + 1);
  const complaintMessages = meaningful.slice(firstComplaintIndex).filter((message2) => isExplicitCustomerComplaint(message2));
  const staffResponses = afterComplaint.filter((message2) => message2.role === "staff");
  const apologies = staffResponses.filter((message2) => APOLOGY_RX.test(message2.text));
  const remedies = staffResponses.filter((message2) => REMEDY_RX.test(message2.text));
  const hostile = staffResponses.filter((message2) => HOSTILE_RX.test(message2.text));
  const staffResolution = staffResponses.filter((message2) => STAFF_RESOLUTION_RX.test(message2.text));
  const customerResolution = afterComplaint.filter(
    (message2) => message2.role === "customer" && CUSTOMER_RESOLUTION_RX.test(message2.text)
  );
  const resolutionIds = unique([...staffResolution, ...customerResolution].map((message2) => message2.id));
  let state;
  const ruleIds = [];
  if (resolutionIds.length > 0) {
    state = "resolved";
    ruleIds.push("complaint.resolved.explicit_closure");
  } else if (apologies.length > 0 || remedies.length > 0) {
    state = "recovery_attempted";
    ruleIds.push("complaint.recovery_attempted.no_explicit_closure");
  } else if (staffResponses.length > 0) {
    state = "detected";
    ruleIds.push("complaint.detected.staff_response_without_recovery");
  } else {
    state = "unresolved";
    ruleIds.push("complaint.unresolved.no_staff_response");
  }
  if (hostile.length > 0) ruleIds.push("complaint.hostile_response");
  const complaintMessageIds = complaintMessages.map((message2) => message2.id);
  const staffResponseMessageIds = staffResponses.map((message2) => message2.id);
  const apologyMessageIds = apologies.map((message2) => message2.id);
  const remedyAttemptMessageIds = remedies.map((message2) => message2.id);
  const hostileResponseMessageIds = hostile.map((message2) => message2.id);
  const evidenceMessageIds = unique([
    ...complaintMessageIds,
    ...staffResponseMessageIds,
    ...resolutionIds
  ]);
  return {
    version: "canonical-complaint-v1",
    caseId: input.caseId,
    state,
    complaintMessageIds,
    staffResponseMessageIds,
    apologyMessageIds,
    remedyAttemptMessageIds,
    hostileResponseMessageIds,
    resolutionMessageIds: resolutionIds,
    evidenceMessageIds,
    confidence: resolutionIds.length > 0 || complaintMessageIds.length > 0 ? "high" : "medium",
    ruleIds
  };
}

// src/lib/salesIntelligence/customerRequestQualificationEngine.ts
function sameProductLoss(lost, demand) {
  return lost.productLosses.find((row) => row.productKey === demand.productKey) ?? null;
}
function deriveCanonicalCustomerRequestAssessment(input) {
  const productByKey = new Map(input.customerNeed.products.map((product) => [product.key, product]));
  const requests = input.unavailableDemand.map((demand) => {
    const product = productByKey.get(demand.productKey) ?? null;
    const productLoss = sameProductLoss(input.lostOpportunity, demand);
    const blockers = [];
    let suppressedBy = null;
    if (demand.availabilityState === "check_pending") {
      suppressedBy = "availability_check_pending";
    } else if (input.customerNeed.needDeclined || productLoss?.reason === "customer_declined") {
      suppressedBy = "customer_final_decline";
    } else if (demand.alternativeResponse === "accepted" || productLoss?.outcome === "replaced_by_alternative") {
      suppressedBy = "alternative_accepted";
    } else if (productLoss?.reason === "competitor") {
      suppressedBy = "bought_elsewhere";
    } else if (input.salesOutcome.outcome === "sale_proven" && product?.roles.includes("final_basket")) {
      suppressedBy = "sale_proven_for_same_product";
    } else if (demand.confidence.level === "weakly_inferred" || demand.confidence.level === "unknown") {
      suppressedBy = "weak_evidence";
    }
    if (!suppressedBy) {
      if (demand.customerIdentityStatus !== "resolved" || !demand.customerId) blockers.push("customer_identity_unresolved");
      if (!isOperatingBranch(demand.branchNameRaw)) blockers.push("branch_unknown");
      if (!demand.resolvedProductId) blockers.push("product_identity_unresolved");
      if (demand.blockers.includes("quantity_conflict")) blockers.push("quantity_conflict");
    }
    const status = suppressedBy ? "suppressed" : blockers.length ? "review_required" : "qualified";
    return {
      requestKey: `cr1|${demand.demandKey}`,
      caseId: input.caseId,
      customerId: demand.customerId,
      status,
      productKey: demand.productKey,
      productId: demand.resolvedProductId,
      productRaw: demand.requestedProductRaw,
      quantity: demand.quantityRequested,
      demandKey: demand.demandKey,
      priority: input.lostOpportunity.state === "recoverable" ? "high" : "medium",
      reason: "confirmed_unavailable_product",
      blockers,
      suppressedBy,
      evidenceMessageIds: [...demand.evidenceMessageIds],
      confidence: demand.confidence
    };
  });
  const decision = requests.some((request) => request.status === "qualified") ? "qualified" : requests.some((request) => request.status === "review_required") ? "review_required" : "not_needed";
  return {
    version: "canonical-customer-request-v1",
    caseId: input.caseId,
    decision,
    requests
  };
}

// src/lib/salesIntelligence/customerNeedModel.ts
var PRICE_OBJECTION_RX = /غالي|السعر\s*(?:عالي|كتير|كبير)|كتير\s*(?:عليه|عليها)|مش\s*مناسب.*(?:السعر|الثمن)|خصم\s*اكتر/i;
var AVAILABILITY_OBJECTION_RX = /مش\s*(?:موجود|متوفر)|مفيش|(?<![\p{L}])خلص(?:ان[ةه]?)?(?![\p{L}])|مش\s*لاقي|مش\s*لاقية/iu;
var DELIVERY_OBJECTION_RX = /التوصيل|الدليفري|المندوب|اتأخر|متأخر|مش\s*(?:هستنى|هقدر\s*استنى)|(?:ما|م)?\s*وصلش|موصلش|لسه\s*(?:ما\s*)?(?:وصل|جه|جا)ش?|لم\s*يصل|فين\s*(?:ال)?(?:أوردر|اوردر|طلب|طلبي)/i;
var PRODUCT_FIT_OBJECTION_RX = /مش\s*مناسب|مش\s*ده|عايز\s*غير|عاوز\s*غير|(?:عايز[هة]?|عاوز[هة]?|محتاج[هة]?|ممكن)\s+(?:له\s+|ليه\s+)?بديل|(?:عمل|سبب)(?:لي|ليّ|تلي)?\s*حساسي[ةه]|مش\s*نفس/i;
var TIMING_OBJECTION_RX = /مش\s*دلوقتي|بعدين|بعد\s*كده|وقت\s*تاني|لما\s*احتاج/i;
var ALTERNATIVE_RX = /بديل|بدل(?:ه|ها|هم|\s)/i;
function evidenceRef2(messageId2, description) {
  return {
    sourceTable: "whatsapp_review_sources",
    sourceId: "",
    messageIds: [messageId2],
    description
  };
}
function assessment6(level, score, ruleIds, evidence) {
  return { level, score, ruleIds, evidence };
}
function confidenceRank2(level) {
  switch (level) {
    case "proven":
      return 4;
    case "strongly_inferred":
      return 3;
    case "weakly_inferred":
      return 2;
    case "unknown":
      return 1;
  }
}
function strongestConfidence(current, next) {
  if (!current) return next;
  if (confidenceRank2(next.level) > confidenceRank2(current.level)) return next;
  if (confidenceRank2(next.level) < confidenceRank2(current.level)) return current;
  return next.score > current.score ? next : current;
}
var STOCK_QUESTION_WORDS_RX = /(?<![\p{L}\p{N}])(?:هو|هي|هل|طيب|مش|مو|غير|عندكم|عندكو|عندك|موجود[ةه]?|متوفر[ةه]?|متاح[ةه]?|فيه|في|لو\s*سمحت|من\s*فضلك|ممكن|يا\s*(?:دكتور[ةه]?|فندم))(?![\p{L}\p{N}])/giu;
var NON_PRODUCT_LEFTOVER_RX = /^(?:مش|لا|لأ|اه|آه|تمام|حاجة|حاجه|ده|دي|دا|منه|منها)?$/;
function productPhraseFromStockQuestion(text6) {
  const phrase = stripRequestPrefix(text6.split(/[؟?]/u)[0].replace(STOCK_QUESTION_WORDS_RX, " ")).replace(/[؟?!.،]+/g, " ").replace(/\s+/g, " ").trim();
  if (phrase.length < 3 || NON_PRODUCT_LEFTOVER_RX.test(phrase) || isGenericDeicticProductPhrase(phrase)) return null;
  return phrase;
}
function classifyObjectionCategory(text6, explicitRejection, correction) {
  if (isNoComplaintAssurance(text6)) return null;
  if (PRICE_OBJECTION_RX.test(text6)) return "price";
  if (AVAILABILITY_OBJECTION_RX.test(text6)) return "availability";
  if (DELIVERY_OBJECTION_RX.test(text6)) return "delivery";
  const fitText = text6.replace(/(?:مش|لا)\s+(?:عايز[هة]?|عاوز[هة]?|محتاج[هة]?)\s+بديل/gi, "");
  if (PRODUCT_FIT_OBJECTION_RX.test(fitText)) return "product_fit";
  if (TIMING_OBJECTION_RX.test(text6)) return "timing";
  if (explicitRejection && fitText === text6 && !/^(?:لا|لأ)[!.،\s]*$/u.test(text6.trim())) return "customer_declined";
  if (correction) return "unknown";
  return null;
}
function directRequestedProduct(message2, quantityPhrase) {
  let text6 = message2.text;
  if (quantityPhrase) text6 = text6.replace(quantityPhrase, " ");
  const stripped = stripRequestPrefix(text6).replace(/^(?:لو\s*سمحت|من\s*فضلك)\s*/i, "").replace(/[؟?!.،]+$/g, "").trim();
  return stripped.length >= 2 ? stripped : null;
}
function deriveCustomerNeedModel(input) {
  const messages = input.messages.slice().sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const messageById = new Map(messages.map((message2) => [message2.id, message2]));
  const requestSignals = extractRequestSignals(messages);
  const rejectionSignals = extractRejectionSignals(messages);
  const correctionSignals = extractCorrectionSignals(messages);
  const acceptanceSignals = extractAcceptanceSignals(messages);
  const quantitySignals = extractQuantitySignals(messages);
  const referenceSignals = extractProductReferenceSignals(messages);
  const firstRequestSignal = requestSignals[0] ?? null;
  const firstRequestMessage = firstRequestSignal ? messageById.get(firstRequestSignal.messageId) ?? null : null;
  const products = /* @__PURE__ */ new Map();
  const ensureProduct = (productNameRaw, confidence4, productId = null) => {
    const key = normalizeProductKey(productNameRaw);
    if (!key) return null;
    let product = products.get(key);
    if (!product) {
      product = {
        key,
        productNameRaw,
        productId,
        requestedQuantity: null,
        offeredQuantity: null,
        finalQuantity: null,
        roles: /* @__PURE__ */ new Set(),
        evidenceMessageIds: /* @__PURE__ */ new Set(),
        confidence: confidence4,
        availabilityEvidence: [],
        alternatives: []
      };
      products.set(key, product);
    } else {
      if (!product.productId && productId) product.productId = productId;
      product.confidence = strongestConfidence(product.confidence, confidence4);
    }
    return product;
  };
  const basketIds = input.baskets.map((basket) => basket.basketId);
  for (const basketId of basketIds) {
    const basket = input.baskets.find((candidate) => candidate.basketId === basketId);
    const items = input.itemsByBasketId[basketId] ?? [];
    const isActive = input.activeBasket?.basketId === basketId;
    for (const item of items) {
      const sourceMessage = messageById.get(item.sourceMessageId) ?? null;
      const product = ensureProduct(item.productNameRaw, item.confidence, item.productId);
      if (!product) continue;
      product.evidenceMessageIds.add(item.sourceMessageId);
      for (const ref3 of item.confidence.evidence) {
        for (const id of ref3.messageIds ?? []) product.evidenceMessageIds.add(id);
      }
      if (item.confidence.ruleIds.includes("basket.item.customer_orders_named_recommendation")) {
        product.roles.add("offered");
        product.roles.add("accepted");
      }
      if (sourceMessage?.role === "customer") {
        product.roles.add("requested");
        if (product.requestedQuantity == null && item.quantity != null) {
          product.requestedQuantity = item.quantity;
        }
      }
      if (sourceMessage?.role === "staff") {
        product.roles.add("offered");
        if (product.offeredQuantity == null && item.quantity != null) {
          product.offeredQuantity = item.quantity;
        }
      }
      if (sourceMessage && ALTERNATIVE_RX.test(sourceMessage.text.replace(
        /(?:مش|لا)\s+(?:عايز[هة]?|عاوز[هة]?|محتاج[هة]?)\s+(?:ال)?بديل/gi,
        ""
      ))) product.roles.add("alternative");
      if (isActive) {
        product.roles.add("final_basket");
        product.finalQuantity = item.quantity;
        if (basket.status === "confirmed" || basket.confirmedByCustomerAt) {
          product.roles.add("accepted");
        }
        if (basket.status === "cancelled") product.roles.add("rejected");
      }
    }
  }
  for (const signal of quantitySignals) {
    const message2 = messageById.get(signal.messageId);
    if (!message2 || message2.role !== "customer") continue;
    let productNameRaw = null;
    let quantity = null;
    if (signal.ruleId === "quantity.digit_or_word_plus_unit") {
      const phrase = signal.extractedValue || "";
      const numberToken = phrase.trim().split(/\s+/)[0] || "";
      const digit = Number(numberToken);
      quantity = Number.isFinite(digit) ? digit : { \u0648\u0627\u062D\u062F: 1, \u0648\u0627\u062D\u062F\u0647: 1, \u0648\u0627\u062D\u062F\u0629: 1, \u0627\u062A\u0646\u064A\u0646: 2, \u062A\u0644\u0627\u062A\u0647: 3, \u062A\u0644\u0627\u062A\u0629: 3, \u0627\u0631\u0628\u0639\u0629: 4, \u0623\u0631\u0628\u0639\u0629: 4, \u062E\u0645\u0633\u0629: 5 }[numberToken] ?? null;
      productNameRaw = directRequestedProduct(message2, phrase);
    } else {
      const index = messages.indexOf(message2);
      const resolved = resolveReference(messages, index);
      productNameRaw = resolved?.text.trim() ?? null;
      const numberMatch = (signal.extractedValue || "").match(/\d+|واحد[ةه]?|اتنين|تلات[ةه]?|أربع[ةه]?|خمس[ةه]?/);
      if (numberMatch) {
        const numeric = Number(numberMatch[0]);
        quantity = Number.isFinite(numeric) ? numeric : { \u0648\u0627\u062D\u062F: 1, \u0648\u0627\u062D\u062F\u0647: 1, \u0648\u0627\u062D\u062F\u0629: 1, \u0627\u062A\u0646\u064A\u0646: 2, \u062A\u0644\u0627\u062A\u0647: 3, \u062A\u0644\u0627\u062A\u0629: 3, \u0627\u0631\u0628\u0639\u0629: 4, \u0623\u0631\u0628\u0639\u0629: 4, \u062E\u0645\u0633\u0629: 5 }[numberMatch[0]] ?? null;
      }
    }
    if (!productNameRaw) continue;
    const ref3 = evidenceRef2(message2.id, `\u0627\u0644\u0639\u0645\u064A\u0644 \u0637\u0644\u0628 \u0627\u0644\u0635\u0646\u0641 \u0628\u0643\u0645\u064A\u0629: "${message2.text.slice(0, 120)}".`);
    const clarified = Array.from(products.values()).filter(
      (product2) => product2.evidenceMessageIds.has(message2.id) && product2.confidence.ruleIds.includes("basket.item.strength_answer_linked")
    );
    const product = clarified.length === 1 ? clarified[0] : ensureProduct(
      productNameRaw,
      assessment6("strongly_inferred", 0.8, ["need.product.customer_quantity_request"], [ref3])
    );
    if (!product) continue;
    product.roles.add("requested");
    product.evidenceMessageIds.add(message2.id);
    if (product.requestedQuantity == null && quantity != null) product.requestedQuantity = quantity;
  }
  for (const signal of referenceSignals) {
    if (signal.extractedValue === "unknown") continue;
    const requestMessage = messageById.get(signal.messageId);
    if (!requestMessage || requestMessage.role !== "customer") continue;
    for (const product of products.values()) {
      const itemSourceMatch = input.baskets.some(
        (basket) => (input.itemsByBasketId[basket.basketId] ?? []).some(
          (item) => normalizeProductKey(item.productNameRaw) === product.key && item.sourceMessageId === signal.extractedValue
        )
      );
      if (!itemSourceMatch) continue;
      product.roles.add("requested");
      product.evidenceMessageIds.add(requestMessage.id);
    }
  }
  for (let i = 0; i < input.baskets.length - 1; i += 1) {
    const before = input.baskets[i];
    const after = input.baskets[i + 1];
    const beforeItems = input.itemsByBasketId[before.basketId] ?? [];
    const afterKeys = new Set((input.itemsByBasketId[after.basketId] ?? []).map((item) => normalizeProductKey(item.productNameRaw)));
    const changeEvidence = after.sourceMessageIds.filter((id) => messageById.get(id)?.role === "customer");
    for (const item of beforeItems) {
      const key = normalizeProductKey(item.productNameRaw);
      if (afterKeys.has(key)) continue;
      const product = products.get(key);
      if (!product) continue;
      product.roles.add("rejected");
      changeEvidence.forEach((id) => product.evidenceMessageIds.add(id));
    }
    const substitutionEvidence = changeEvidence.some((id) => ALTERNATIVE_RX.test(messageById.get(id)?.text || ""));
    if (substitutionEvidence) {
      for (const item of input.itemsByBasketId[after.basketId] ?? []) {
        const product = products.get(normalizeProductKey(item.productNameRaw));
        if (product) product.roles.add("alternative");
      }
    }
  }
  for (const request of requestSignals) {
    const message2 = messageById.get(request.messageId);
    if (!message2) continue;
    const normalizedRequest = normalizeProductKey(stripRequestPrefix(message2.text));
    for (const product of products.values()) {
      if (normalizedRequest === product.key || normalizedRequest.includes(product.key) || product.key.includes(normalizedRequest)) {
        product.roles.add("requested");
        product.evidenceMessageIds.add(message2.id);
        if (product.requestedQuantity == null && message2.role === "customer") {
          const messageKey = normalizeProductKey(message2.text);
          const stated = Object.entries(NATURAL_UNIT_QTY).filter(([unit]) => messageKey.includes(normalizeProductKey(`${unit} ${product.productNameRaw}`)));
          const quantities = new Set(stated.map(([, info]) => info.quantity));
          if (quantities.size === 1) product.requestedQuantity = [...quantities][0];
        }
      }
    }
  }
  for (const signal of requestSignals) {
    if (signal.ruleId !== "request.explicit_verb") continue;
    const message2 = messageById.get(signal.messageId);
    if (!message2 || message2.role !== "customer") continue;
    if (Array.from(products.values()).some((product) => product.evidenceMessageIds.has(message2.id))) continue;
    for (const part of explicitRequestProductPhrases(message2.text)) {
      const ref3 = evidenceRef2(message2.id, `\u0627\u0644\u0639\u0645\u064A\u0644 \u0637\u0644\u0628 \u0627\u0644\u0635\u0646\u0641 \u0628\u0627\u0644\u0627\u0633\u0645: "${message2.text.slice(0, 120)}".`);
      const product = ensureProduct(part, assessment6("weakly_inferred", 0.6, ["need.product.explicit_request_phrase"], [ref3]));
      if (!product) continue;
      product.roles.add("requested");
      product.evidenceMessageIds.add(message2.id);
    }
  }
  for (const message2 of messages) {
    if (message2.role !== "staff" || !message2.isMeaningful) continue;
    for (const name of explicitStaffOfferProductNames(message2.text)) {
      const ref3 = evidenceRef2(message2.id, "\u0627\u0633\u0645 \u0635\u0646\u0641 \u0648\u0631\u062F \u0635\u0631\u0627\u062D\u0629 \u0641\u064A \u0639\u0631\u0636/\u062A\u0631\u0634\u064A\u062D \u0627\u0644\u0645\u0648\u0638\u0641\u061B \u0644\u064A\u0633 \u0625\u062B\u0628\u0627\u062A \u0637\u0644\u0628 \u0623\u0648 \u0634\u0631\u0627\u0621 \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644.");
      const product = ensureProduct(name, assessment6("weakly_inferred", 0.6, ["need.product.explicit_staff_offer"], [ref3]));
      if (!product) continue;
      product.roles.add("offered");
      product.evidenceMessageIds.add(message2.id);
    }
  }
  const staffIdFor = (sender) => input.staffIdBySender?.[sender] ?? null;
  const indexById = new Map(messages.map((message2, index) => [message2.id, index]));
  const unlinkedAvailability = [];
  const unlinkedAlternatives = [];
  const catalogMentionIds = /* @__PURE__ */ new Map();
  const catalogNamesProduct = (text6, product) => {
    if (!input.productIndex || !product.productId) return false;
    if (!catalogMentionIds.has(text6)) {
      const resolution = resolveProductMention(text6, input.productIndex);
      catalogMentionIds.set(text6, !resolution.ambiguous && resolution.selected && ["proven", "strongly_inferred"].includes(resolution.selected.confidence) ? resolution.selected.product.productId : null);
    }
    return catalogMentionIds.get(text6) === product.productId;
  };
  const linkProduct = (staffMessage, exclude = /* @__PURE__ */ new Set()) => {
    const staffText = normalizeProductKey(staffMessage.text);
    const named = Array.from(products.values()).filter(
      (product) => !exclude.has(product.key) && product.key.length >= 3 && product.key !== staffText && !product.evidenceMessageIds.has(staffMessage.id) && (staffText.includes(product.key) || catalogNamesProduct(staffMessage.text, product))
    );
    if (named.length === 1) return { product: named[0], basis: "product_named_in_message" };
    if (named.length > 1) return null;
    const index = indexById.get(staffMessage.id) ?? -1;
    const before = messages.slice(0, Math.max(index, 0));
    const lastStaffIndex = before.map((message2) => message2.role === "staff" && message2.isMeaningful).lastIndexOf(true);
    const customerTurn = before.slice(lastStaffIndex + 1).filter((message2) => message2.role === "customer" && isRequestCandidate(message2));
    const request = customerTurn.length === 1 ? customerTurn[0] : null;
    if (customerTurn.length > 1) return null;
    if (request) {
      const tied = Array.from(products.values()).filter(
        (product) => !exclude.has(product.key) && product.evidenceMessageIds.has(request.id)
      );
      if (tied.length === 1) return { product: tied[0], basis: "single_open_request" };
      if (tied.length === 0) {
        const phrase = productPhraseFromStockQuestion(request.text);
        if (phrase && !exclude.has(normalizeProductKey(phrase))) {
          const ref3 = evidenceRef2(request.id, `\u0627\u0644\u0639\u0645\u064A\u0644 \u0633\u0623\u0644 \u0639\u0646 \u0627\u0644\u0635\u0646\u0641: "${request.text.slice(0, 120)}".`);
          const created = ensureProduct(
            phrase,
            assessment6("weakly_inferred", 0.6, ["need.product.customer_stock_question"], [ref3])
          );
          if (created) {
            created.roles.add("requested");
            created.evidenceMessageIds.add(request.id);
            return { product: created, basis: "single_open_request" };
          }
        }
      }
    }
    const requested = Array.from(products.values()).filter(
      (product) => !exclude.has(product.key) && product.roles.has("requested") && Array.from(product.evidenceMessageIds).some((id) => (indexById.get(id) ?? Infinity) < index)
    );
    return requested.length === 1 ? { product: requested[0], basis: "single_open_request" } : null;
  };
  const availabilityByMessageId = /* @__PURE__ */ new Map();
  const namedInClause = (clause, message2) => {
    const clauseKey = normalizeProductKey(clause);
    return Array.from(products.values()).filter(
      (product) => product.key.length >= 3 && product.key !== normalizeProductKey(message2.text) && !product.evidenceMessageIds.has(message2.id) && (clauseKey.includes(product.key) || catalogNamesProduct(clause, product))
    );
  };
  const availabilityFact = (message2, state, basis, signalConfidence, ruleId) => ({
    state,
    messageId: message2.id,
    staffSender: message2.sender,
    staffId: staffIdFor(message2.sender),
    linkBasis: basis,
    confidence: assessment6(
      basis === "product_named_in_message" ? "strongly_inferred" : "weakly_inferred",
      basis === "product_named_in_message" ? signalConfidence : Math.min(signalConfidence, 0.7),
      [ruleId, `need.availability.link.${basis}`],
      [evidenceRef2(message2.id, `\u0627\u0644\u0645\u0648\u0638\u0641 (${message2.sender}) \u0642\u0627\u0644 \u0639\u0646 \u0627\u0644\u062A\u0648\u0641\u0631: "${message2.text.slice(0, 120)}".`)]
    )
  });
  const attach = (product, fact) => {
    product.availabilityEvidence.push(fact);
    product.evidenceMessageIds.add(fact.messageId);
    if (fact.state === "unavailable" || !availabilityByMessageId.has(fact.messageId)) {
      availabilityByMessageId.set(fact.messageId, product);
    }
  };
  for (const signal of extractAvailabilitySignals(messages)) {
    const message2 = messageById.get(signal.messageId);
    if (!message2) continue;
    const clauseLinks = availabilityStatementClausesV32(message2.text).map((row) => ({ state: row.state, named: namedInClause(row.clause, message2) })).filter((row) => row.named.length === 1);
    if (clauseLinks.length > 0) {
      const seen = /* @__PURE__ */ new Set();
      for (const row of clauseLinks) {
        const product = row.named[0];
        if (seen.has(product.key)) continue;
        seen.add(product.key);
        attach(product, availabilityFact(message2, row.state, "product_named_in_message", signal.confidence, `availability.staff_statement.${row.state}`));
      }
      continue;
    }
    const state = signal.extractedValue;
    const link = linkProduct(message2);
    const fact = availabilityFact(message2, state, link?.basis ?? "unlinked", signal.confidence, signal.ruleId);
    if (!link) {
      unlinkedAvailability.push(fact);
      continue;
    }
    attach(link.product, fact);
  }
  const alternativeSignals = extractAlternativeOfferSignals(messages);
  const alternativeMessageIds = new Set(alternativeSignals.map((signal) => signal.messageId));
  const customerResponseTo = (offer, alternativeKey) => {
    const start = (indexById.get(offer.id) ?? -1) + 1;
    const replies = [];
    for (const message2 of messages.slice(start)) {
      if (alternativeMessageIds.has(message2.id)) break;
      if (message2.role === "customer" && message2.isMeaningful) replies.push(message2);
      if (replies.length >= 3) break;
    }
    if (replies.length === 0) return { response: "no_response", messageId: null };
    for (const reply of replies) {
      const response = classifyCustomerOfferResponseV32(reply.text);
      if (response) return { response, messageId: reply.id };
      if (alternativeKey && alternativeKey.length >= 3 && isRequestCandidate(reply) && normalizeProductKey(reply.text).includes(alternativeKey)) {
        return { response: "accepted", messageId: reply.id };
      }
    }
    return { response: "unknown", messageId: null };
  };
  const itemsSourcedFrom = (messageId2) => input.baskets.flatMap((basket) => input.itemsByBasketId[basket.basketId] ?? []).filter(
    (item) => item.sourceMessageId === messageId2
  );
  for (const signal of alternativeSignals) {
    const offer = messageById.get(signal.messageId);
    if (!offer) continue;
    const trigger = (signal.relatedMessageIds ?? [])[0];
    let original = (trigger ? availabilityByMessageId.get(trigger) : void 0) ?? availabilityByMessageId.get(offer.id) ?? null;
    const offerText = normalizeProductKey(offer.text);
    const sourcedKeys = Array.from(
      new Set(itemsSourcedFrom(offer.id).map((item) => normalizeProductKey(item.productNameRaw)))
    ).filter((key) => key && key !== original?.key && key !== offerText);
    const phraseKey = signal.extractedValue ? normalizeProductKey(signal.extractedValue) : "";
    let alternativeProduct = sourcedKeys.length === 1 ? products.get(sourcedKeys[0]) ?? null : phraseKey && phraseKey !== original?.key ? products.get(phraseKey) ?? null : null;
    if (!original) {
      const link = linkProduct(offer, new Set(alternativeProduct ? [alternativeProduct.key] : []));
      original = link?.product ?? null;
    }
    if (alternativeProduct && alternativeProduct.key === original?.key) alternativeProduct = null;
    if (alternativeProduct) {
      alternativeProduct.roles.add("alternative");
      alternativeProduct.evidenceMessageIds.add(offer.id);
    }
    const { response: textResponse, messageId: responseMessageId } = customerResponseTo(offer, alternativeProduct?.key ?? (phraseKey || null));
    const inFinalBasket = alternativeProduct?.roles.has("final_basket") ?? false;
    const response = textResponse === "unknown" || textResponse === "no_response" ? inFinalBasket ? "accepted" : textResponse : textResponse;
    const evidenceIds = [
      ...trigger ? [trigger] : [],
      offer.id,
      ...responseMessageId ? [responseMessageId] : []
    ];
    const named = Boolean(alternativeProduct || signal.extractedValue);
    const alternative = {
      productKey: alternativeProduct?.key ?? null,
      productNameRaw: alternativeProduct?.productNameRaw ?? signal.extractedValue ?? null,
      productId: alternativeProduct?.productId ?? null,
      offerMessageId: offer.id,
      offeredByStaffSender: offer.sender,
      offeredByStaffId: staffIdFor(offer.sender),
      response,
      responseMessageId,
      evidenceMessageIds: evidenceIds,
      confidence: assessment6(
        original && named ? "strongly_inferred" : "weakly_inferred",
        original && named ? signal.confidence : Math.min(signal.confidence, 0.6),
        [signal.ruleId, `need.alternative.response.${response}`],
        [evidenceRef2(offer.id, `\u0627\u0644\u0645\u0648\u0638\u0641 (${offer.sender}) \u0639\u0631\u0636 \u0628\u062F\u064A\u0644\u064B\u0627: "${offer.text.slice(0, 120)}".`)]
      )
    };
    if (!original) {
      unlinkedAlternatives.push(alternative);
      continue;
    }
    original.alternatives.push(alternative);
    evidenceIds.forEach((id) => original.evidenceMessageIds.add(id));
  }
  const currentAvailability = (product) => {
    const ordered4 = product.availabilityEvidence.slice().sort((a, b) => (indexById.get(a.messageId) ?? 0) - (indexById.get(b.messageId) ?? 0));
    const statedStock = ordered4.filter((fact) => fact.state !== "check_pending").pop();
    return statedStock?.state ?? ordered4[ordered4.length - 1]?.state ?? "unknown";
  };
  for (const product of products.values()) {
    if (product.roles.has("rejected") && currentAvailability(product) === "unavailable") product.roles.delete("rejected");
  }
  if (input.productIndex) {
    const unresolved = Array.from(products.values()).filter((product) => !product.productId);
    if (unresolved.length === 1) {
      const [target] = unresolved;
      const targetLastIndex = Math.max(
        -1,
        ...Array.from(target.evidenceMessageIds).map((id) => indexById.get(id) ?? -1)
      );
      const next = targetLastIndex >= 0 ? messages.slice(targetLastIndex + 1).find((message2) => message2.isMeaningful) : void 0;
      const isShortDosageFormQualifier = next && next.role === "customer" && next.text.trim().split(/\s+/).filter(Boolean).length <= 4 && extractDosageForms(normalizeBaseText(next.text)).length > 0;
      const alreadyEvidenceElsewhere = next && Array.from(products.values()).some((product) => product.evidenceMessageIds.has(next.id));
      if (next && isShortDosageFormQualifier && !alreadyEvidenceElsewhere) {
        target.evidenceMessageIds.add(next.id);
        const combined = `${target.productNameRaw} ${next.text}`.trim();
        const resolution = resolveProductMention(combined, input.productIndex);
        const selected2 = resolution.selected;
        if (!resolution.ambiguous && selected2 && ["proven", "strongly_inferred"].includes(selected2.confidence)) {
          target.productId = selected2.product.productId;
          target.confidence = strongestConfidence(
            target.confidence,
            assessment6(
              selected2.confidence,
              selected2.score,
              ["need.product.qualifier_stitched_resolution"],
              [evidenceRef2(next.id, `\u062F\u0644\u064A\u0644 \u0625\u0636\u0627\u0641\u064A \u0645\u0646 \u0631\u0633\u0627\u0644\u0629 \u0644\u0627\u062D\u0642\u0629 \u0623\u0639\u0627\u062F \u062A\u0634\u063A\u064A\u0644 \u062A\u062D\u062F\u064A\u062F \u0627\u0644\u0645\u0646\u062A\u062C \u0628\u062B\u0642\u0629 ${selected2.confidence}: "${next.text.slice(0, 60)}".`)]
            )
          );
        }
      }
    }
  }
  const rejectionIds = new Set(rejectionSignals.map((signal) => signal.messageId));
  const correctionIds = new Set(correctionSignals.map((signal) => signal.messageId));
  const objections = [];
  const contactTimingIds = new Set(extractCustomerTimingRequestsV32(messages).filter((row) => row.timing.when !== "when_in_stock").map((row) => row.message.id));
  for (const message2 of messages) {
    if (message2.role !== "customer" || !message2.isMeaningful) continue;
    const category = contactTimingIds.has(message2.id) ? "timing" : classifyObjectionCategory(
      message2.text,
      rejectionIds.has(message2.id),
      correctionIds.has(message2.id)
    );
    if (!category) continue;
    const score = category === "unknown" ? 0.55 : 0.8;
    objections.push({
      category,
      text: message2.text,
      messageId: message2.id,
      confidence: assessment6(
        category === "unknown" ? "weakly_inferred" : "strongly_inferred",
        score,
        [`need.objection.${category}`],
        [evidenceRef2(message2.id, `\u0627\u0639\u062A\u0631\u0627\u0636/\u0639\u0627\u0626\u0642 \u0635\u0631\u064A\u062D \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644: "${message2.text.slice(0, 120)}".`)]
      )
    });
  }
  const activeItems = input.activeBasket ? input.itemsByBasketId[input.activeBasket.basketId] ?? [] : [];
  const alternativeAnswerIds = new Set(
    Array.from(products.values()).flatMap(
      (product) => product.alternatives.map((alternative) => alternative.responseMessageId).filter(Boolean)
    )
  );
  const needDeclineMessageIds = Array.from(
    /* @__PURE__ */ new Set([
      ...objections.filter((objection) => objection.category === "customer_declined" && !alternativeAnswerIds.has(objection.messageId)).map((objection) => objection.messageId),
      ...messages.filter((message2) => message2.role === "customer" && message2.isMeaningful && classifyCustomerIntentStatementV32(message2.text) === "final_decline").map((message2) => message2.id)
    ])
  );
  const explicitDecline = needDeclineMessageIds.length > 0;
  const structurallyIncomplete = !input.activeBasket || activeItems.length === 0 || input.activeBasket.status === "draft" || input.activeBasket.status === "awaiting_confirmation" || activeItems.some(
    (item) => item.quantity == null || item.resolutionStatus === "unknown" || item.resolutionStatus === "contradicted"
  );
  const unresolvedNeed = requestSignals.length > 0 && input.activeBasket?.status !== "cancelled" && !explicitDecline && structurallyIncomplete;
  const humanReviewReasons = [];
  if (requestSignals.length > 0 && products.size === 0) {
    humanReviewReasons.push("customer_need_without_resolved_product_context");
  }
  if (activeItems.some(
    (item) => item.resolutionStatus === "unknown" || item.resolutionStatus === "contradicted"
  )) {
    humanReviewReasons.push("customer_need_product_context_ambiguous");
  }
  const canonicalProductsById = new Map(
    (input.productIndex?.catalog ?? []).map((candidate) => [candidate.productId, candidate])
  );
  const productList = Array.from(products.values()).map((product) => {
    const canonicalProduct = product.productId ? canonicalProductsById.get(product.productId) : null;
    return {
      key: product.key,
      productNameRaw: product.productNameRaw,
      productId: product.productId,
      productCode: canonicalProduct?.productCode ?? null,
      canonicalName: canonicalProduct?.canonicalName ?? null,
      requestedQuantity: product.requestedQuantity,
      offeredQuantity: product.offeredQuantity,
      finalQuantity: product.finalQuantity,
      roles: Array.from(product.roles),
      availability: currentAvailability(product),
      availabilityEvidence: product.availabilityEvidence,
      alternatives: product.alternatives,
      evidenceMessageIds: Array.from(product.evidenceMessageIds),
      confidence: product.confidence ?? assessment6("unknown", 0.2, ["need.product.insufficient_evidence"], [])
    };
  });
  const evidenceMessageIds = Array.from(
    /* @__PURE__ */ new Set([
      ...requestSignals.map((signal) => signal.messageId),
      ...productList.flatMap((product) => product.evidenceMessageIds),
      ...objections.map((objection) => objection.messageId),
      ...acceptanceSignals.map((signal) => signal.messageId)
    ])
  );
  let confidence3;
  if (requestSignals.length > 0 && productList.length > 0) {
    confidence3 = assessment6(
      "strongly_inferred",
      0.85,
      ["need.model.request_plus_product_lifecycle"],
      firstRequestMessage ? [evidenceRef2(firstRequestMessage.id, `\u0627\u0644\u062D\u0627\u062C\u0629 \u0627\u0644\u0623\u0633\u0627\u0633\u064A\u0629 \u0643\u0645\u0627 \u0642\u0627\u0644\u0647\u0627 \u0627\u0644\u0639\u0645\u064A\u0644: "${firstRequestMessage.text.slice(0, 120)}".`)] : []
    );
  } else if (requestSignals.length > 0) {
    confidence3 = assessment6(
      "weakly_inferred",
      0.55,
      ["need.model.request_without_product_lifecycle"],
      firstRequestMessage ? [evidenceRef2(firstRequestMessage.id, `\u0637\u0644\u0628/\u0627\u062D\u062A\u064A\u0627\u062C \u062D\u0642\u064A\u0642\u064A \u0628\u062F\u0648\u0646 \u0645\u0646\u062A\u062C \u0645\u062D\u0633\u0648\u0645: "${firstRequestMessage.text.slice(0, 120)}".`)] : []
    );
  } else if (productList.length > 0) {
    confidence3 = assessment6(
      "weakly_inferred",
      0.5,
      ["need.model.product_without_explicit_customer_request"],
      []
    );
  } else {
    confidence3 = assessment6("unknown", 0.1, ["need.model.no_commercial_need_evidence"], []);
  }
  const complaint = input.complaintAssessment;
  const complaintNeedMessage = productList.length === 0 && complaint?.caseId === input.caseId ? complaint.complaintMessageIds.map((id) => messageById.get(id)).find((message2) => message2?.role === "customer") : null;
  const primaryNeedMessage = complaintNeedMessage ?? firstRequestMessage;
  if (complaintNeedMessage) {
    confidence3 = assessment6(
      "strongly_inferred",
      0.85,
      ["need.model.canonical_complaint"],
      [evidenceRef2(complaintNeedMessage.id, "\u0627\u062D\u062A\u064A\u0627\u062C \u062E\u062F\u0645\u0629 \u0645\u0633\u062A\u0646\u062F \u0625\u0644\u0649 \u062F\u0644\u064A\u0644 \u0627\u0644\u0634\u0643\u0648\u0649 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A\u0643\u0627\u0644.")]
    );
    const index = humanReviewReasons.indexOf("customer_need_without_resolved_product_context");
    if (index >= 0) humanReviewReasons.splice(index, 1);
  }
  return {
    caseId: input.caseId,
    primaryNeed: primaryNeedMessage?.text ?? null,
    primaryNeedMessageId: primaryNeedMessage?.id ?? null,
    products: productList,
    unlinkedAvailability,
    unlinkedAlternatives,
    objections,
    unresolvedNeed,
    needDeclined: explicitDecline,
    needDeclineMessageIds,
    evidenceMessageIds,
    confidence: confidence3,
    needsHumanReview: humanReviewReasons.length > 0,
    humanReviewReasons
  };
}

// src/lib/salesIntelligence/commercialJourneyStateMachine.ts
function ref2(messageId2, description) {
  return { sourceTable: "whatsapp_review_sources", sourceId: "", messageIds: [messageId2], description };
}
function assess(level, score, ruleId, evidence = []) {
  return { level, score, ruleIds: [ruleId], evidence };
}
var PROGRESSION = [
  "need_identified",
  "clarifying",
  "offer_made",
  "basket_building",
  "awaiting_customer_confirmation",
  "customer_confirmed",
  "awaiting_invoice",
  "invoiced_unproven",
  "financially_settled",
  "sale_proven"
];
function deriveCommercialJourneyState(input) {
  const clarifications = extractClarificationQuestionSignals(input.messages);
  const offered = input.customerNeed.products.some((p) => p.roles.includes("offered"));
  const basketBuilt = input.customerNeed.products.some((p) => p.roles.includes("final_basket") || p.roles.includes("requested"));
  const declined = input.salesOutcome.outcome === "customer_rejected" || input.customerNeed.needDeclined;
  const financiallySettled = input.financialSettlement?.status === "settled" && input.salesOutcome.outcome === "order_confirmed_unproven" && input.salesOutcome.reasonCodes.includes("outcome.financial_settlement_closed_sale_not_proven");
  const invoiceBackedClosed = input.salesOutcome.outcome === "order_confirmed_unproven" && input.salesOutcome.reasonCodes.includes("outcome.invoice_backed_order_closed_sale_not_proven");
  const operationallyClosed = financiallySettled || invoiceBackedClosed;
  const reached = /* @__PURE__ */ new Set();
  const evidenceIds = /* @__PURE__ */ new Set();
  if (input.customerNeed.primaryNeedMessageId) {
    reached.add("need_identified");
    evidenceIds.add(input.customerNeed.primaryNeedMessageId);
  }
  if (clarifications.length) {
    reached.add("clarifying");
    clarifications.forEach((s) => evidenceIds.add(s.messageId));
  }
  if (offered) {
    reached.add("offer_made");
    input.customerNeed.products.filter((p) => p.roles.includes("offered")).flatMap((p) => p.evidenceMessageIds).forEach((id) => evidenceIds.add(id));
  }
  if (basketBuilt) {
    reached.add("basket_building");
    input.customerNeed.products.flatMap((p) => p.evidenceMessageIds).forEach((id) => evidenceIds.add(id));
  }
  if (input.commercialConfirmation.summaryPresented) reached.add("awaiting_customer_confirmation");
  if (input.commercialConfirmation.customerConfirmed) reached.add("customer_confirmed");
  if (financiallySettled) {
    reached.add("financially_settled");
    input.financialSettlement?.primaryMessageIds.forEach((id) => evidenceIds.add(id));
  } else if (invoiceBackedClosed) {
    reached.add("invoiced_unproven");
  } else if (input.commercialConfirmation.staffConfirmed || input.salesOutcome.outcome === "order_confirmed_unproven") {
    reached.add("awaiting_invoice");
  }
  input.commercialConfirmation.primaryMessageIds.forEach((id) => evidenceIds.add(id));
  if (input.salesOutcome.outcome === "sale_proven") reached.add("sale_proven");
  let currentState = "unknown";
  let confidence3 = assess("unknown", 0.1, "journey.no_reliable_state_evidence");
  const reasonCodes = [];
  if (input.salesOutcome.outcome === "information_only") {
    currentState = "information_only";
    reasonCodes.push("journey.information_only_from_canonical_outcome");
    confidence3 = assess("proven", 0.95, reasonCodes[0]);
  } else if (input.salesOutcome.outcome === "sale_proven") {
    currentState = "sale_proven";
    reasonCodes.push("journey.sale_proven_only_from_canonical_outcome");
    confidence3 = assess("proven", 1, reasonCodes[0]);
  } else if (financiallySettled) {
    currentState = "financially_settled";
    reasonCodes.push("journey.financial_settlement_closed_order_sale_proof_pending");
    confidence3 = {
      level: "strongly_inferred",
      score: Math.max(0.95, input.financialSettlement?.confidence.score ?? 0),
      ruleIds: [reasonCodes[0]],
      evidence: input.financialSettlement?.confidence.evidence ?? []
    };
  } else if (invoiceBackedClosed) {
    currentState = "invoiced_unproven";
    reasonCodes.push("journey.invoice_backed_order_closed_sale_proof_pending");
    confidence3 = assess("strongly_inferred", 0.95, reasonCodes[0]);
  } else if (declined) {
    currentState = "customer_declined";
    reasonCodes.push("journey.customer_declined_from_customer_evidence");
    const declineId = input.customerNeed.needDeclineMessageIds[0];
    const declineMessage = declineId ? input.messages.find((m) => m.id === declineId) : void 0;
    confidence3 = assess(
      "strongly_inferred",
      0.9,
      reasonCodes[0],
      declineId ? [ref2(declineId, `\u0631\u0641\u0636 \u0635\u0631\u064A\u062D \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644: "${(declineMessage?.text ?? "").slice(0, 120)}".`)] : []
    );
  } else {
    for (const state of PROGRESSION) if (reached.has(state)) currentState = state;
    const states = {
      awaiting_invoice: [
        input.salesOutcome.reasonCodes.includes("outcome.financial_settlement_closed_sale_not_proven") ? "journey.financial_settlement_closed_canonical_sale_proof_pending" : "journey.order_confirmed_sale_not_yet_proven",
        "strongly_inferred",
        0.9
      ],
      customer_confirmed: ["journey.customer_confirmed_waiting_staff_or_invoice", "strongly_inferred", 0.85],
      awaiting_customer_confirmation: ["journey.final_basket_presented_waiting_customer", "strongly_inferred", 0.8],
      basket_building: ["journey.basket_evidence_present", "strongly_inferred", 0.75],
      offer_made: ["journey.staff_offer_present", "strongly_inferred", 0.7],
      clarifying: ["journey.clarification_in_progress", "strongly_inferred", 0.7],
      need_identified: ["journey.customer_need_identified", "strongly_inferred", 0.7]
    };
    const row = states[currentState];
    if (row) {
      reasonCodes.push(row[0]);
      confidence3 = assess(row[1], row[2], row[0]);
    } else {
      reasonCodes.push("journey.no_reliable_state_evidence");
    }
  }
  return {
    caseId: input.caseId,
    currentState,
    reachedStates: [
      ...currentState === "information_only" ? ["information_only"] : [],
      ...PROGRESSION.filter((state) => reached.has(state)),
      ...declined ? ["customer_declined"] : []
    ],
    evidenceMessageIds: Array.from(evidenceIds),
    reasonCodes,
    confidence: confidence3,
    reviewRequired: input.salesOutcome.needsHumanReview || !operationallyClosed && input.salesOutcome.outcome !== "sale_proven" && input.customerNeed.needsHumanReview || input.salesOutcome.outcome === "needs_review"
  };
}

// src/lib/salesIntelligence/unavailableDemandEngine.ts
var DEMAND_STATES = /* @__PURE__ */ new Set(["unavailable", "check_pending"]);
function demandKeyFor(caseId, product) {
  return product.productId ? `${caseId}:demand:product:${product.productId}` : `${caseId}:demand:raw:${product.key}`;
}
function statingFact(product, order) {
  return product.availabilityEvidence.filter((fact) => fact.state === product.availability).sort((a, b) => (order.get(a.messageId) ?? 0) - (order.get(b.messageId) ?? 0)).pop() ?? null;
}
function decisiveAlternative(alternatives, order) {
  if (alternatives.length === 0) return null;
  const accepted = alternatives.find((alternative) => alternative.response === "accepted");
  if (accepted) return accepted;
  return alternatives.slice().sort((a, b) => (order.get(a.offerMessageId) ?? 0) - (order.get(b.offerMessageId) ?? 0)).pop();
}
function lowerConfidence(a, b, ruleIds) {
  const rank = { proven: 4, strongly_inferred: 3, weakly_inferred: 2, unknown: 1 };
  const weaker = rank[b.level] < rank[a.level] || rank[b.level] === rank[a.level] && b.score < a.score ? b : a;
  return {
    level: weaker.level,
    score: Math.min(a.score, b.score),
    ruleIds: [.../* @__PURE__ */ new Set([...a.ruleIds, ...ruleIds])],
    evidence: a.evidence
  };
}
function followUpDecision(state, alternative, declinedNeed) {
  if (alternative?.response === "accepted") return { candidate: false, reason: null, suppressedBy: "alternative_accepted" };
  if (declinedNeed) return { candidate: false, reason: null, suppressedBy: "customer_declined_need" };
  if (state === "check_pending") return { candidate: true, reason: "availability_check_pending", suppressedBy: null };
  if (!alternative) return { candidate: true, reason: "original_unavailable_no_alternative", suppressedBy: null };
  if (alternative.response === "rejected") return { candidate: true, reason: "alternative_rejected", suppressedBy: null };
  return { candidate: true, reason: "alternative_undecided", suppressedBy: null };
}
function deriveUnavailableDemand(input) {
  const { conversationCase, customerNeed } = input;
  const order = new Map(input.messages.map((message2, index) => [message2.id, index]));
  const byId = new Map(input.messages.map((message2) => [message2.id, message2]));
  const identityStatus = input.customerIdentityStatus ?? "not_provided";
  const customerId = identityStatus === "resolved" ? conversationCase.customerId : null;
  const declinedNeed = customerNeed.needDeclined;
  const demands = /* @__PURE__ */ new Map();
  for (const product of customerNeed.products) {
    if (!product.roles.includes("requested") || !DEMAND_STATES.has(product.availability)) continue;
    const fact = statingFact(product, order);
    if (!fact) continue;
    const state = product.availability;
    const alternative = decisiveAlternative(product.alternatives, order);
    const followUp = followUpDecision(state, alternative, declinedNeed);
    const customerRequestAt = product.evidenceMessageIds.map((id) => byId.get(id)).filter((message2) => Boolean(message2 && message2.role === "customer")).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())[0];
    const blockers = [];
    if (!customerId) blockers.push("customer_identity_unresolved");
    if (!conversationCase.branchId && !conversationCase.branchNameRaw) blockers.push("branch_unknown");
    if (!fact.staffId) blockers.push("staff_identity_unresolved");
    if (!product.productId) blockers.push("product_identity_unresolved");
    if (product.requestedQuantity == null) blockers.push("quantity_unknown");
    const demand = {
      demandKey: demandKeyFor(conversationCase.caseId, product),
      caseId: conversationCase.caseId,
      conversationId: conversationCase.conversationId,
      sourceCaseIdV22: conversationCase.sourceCaseIdV22,
      customerId,
      customerIdentityStatus: identityStatus,
      branchId: conversationCase.branchId,
      branchNameRaw: conversationCase.branchNameRaw,
      requestedAt: customerRequestAt ? customerRequestAt.timestamp.toISOString() : null,
      productKey: product.key,
      requestedProductRaw: product.productNameRaw,
      resolvedProductId: product.productId,
      quantityRequested: product.requestedQuantity,
      availabilityState: state,
      availabilityMessageId: fact.messageId,
      statedByStaffName: fact.staffSender,
      statedByStaffId: fact.staffId,
      alternativeOffered: product.alternatives.length > 0,
      alternativeProductKey: alternative?.productKey ?? null,
      alternativeProductRaw: alternative?.productNameRaw ?? null,
      alternativeProductId: alternative?.productId ?? null,
      alternativeOfferedByStaffName: alternative?.offeredByStaffSender ?? null,
      alternativeOfferedByStaffId: alternative?.offeredByStaffId ?? null,
      alternativeResponse: alternative?.response ?? null,
      followUpCandidate: followUp.candidate,
      followUpReason: followUp.reason,
      followUpSuppressedBy: followUp.suppressedBy,
      evidenceMessageIds: [...product.evidenceMessageIds],
      confidence: lowerConfidence(fact.confidence, product.confidence, [
        `unavailable_demand.${state}`,
        ...followUp.reason ? [`unavailable_demand.follow_up.${followUp.reason}`] : [],
        ...followUp.suppressedBy ? [`unavailable_demand.no_follow_up.${followUp.suppressedBy}`] : []
      ]),
      blockers
    };
    const existing = demands.get(demand.demandKey);
    if (!existing) {
      demands.set(demand.demandKey, demand);
      continue;
    }
    existing.evidenceMessageIds = [.../* @__PURE__ */ new Set([...existing.evidenceMessageIds, ...demand.evidenceMessageIds])];
    if (existing.quantityRequested != null && demand.quantityRequested != null && existing.quantityRequested !== demand.quantityRequested) {
      existing.quantityRequested = null;
      existing.blockers = [.../* @__PURE__ */ new Set([...existing.blockers.filter((b) => b !== "quantity_unknown"), "quantity_conflict"])];
    } else if (existing.quantityRequested == null && demand.quantityRequested != null && !existing.blockers.includes("quantity_conflict")) {
      existing.quantityRequested = demand.quantityRequested;
      existing.blockers = existing.blockers.filter((b) => b !== "quantity_unknown");
    }
  }
  return [...demands.values()];
}

// src/lib/salesIntelligence/lostOpportunityEngine.ts
var REASON_PROFILE = {
  stock_unavailable: { stage: "availability", responsibility: "inventory" },
  alternative_rejected: { stage: "availability", responsibility: "inventory" },
  price: { stage: "price", responsibility: "customer" },
  customer_no_response: { stage: "response", responsibility: "customer" },
  staff_no_response: { stage: "response", responsibility: "staff" },
  slow_response: { stage: "response", responsibility: "staff" },
  delivery_issue: { stage: "fulfillment", responsibility: "delivery" },
  product_not_suitable: { stage: "offer", responsibility: "customer" },
  prescription_unclear: { stage: "need", responsibility: "unknown" },
  customer_declined: { stage: "closing", responsibility: "customer" },
  competitor: { stage: "closing", responsibility: "customer" },
  unknown: { stage: "unknown", responsibility: "unknown" }
};
var OBJECTION_REASON = {
  price: "price",
  delivery: "delivery_issue",
  product_fit: "product_not_suitable"
};
function verdict(state, reason, recoverability, waitingOn, level, score, explanation, evidence) {
  const profile = reason ? REASON_PROFILE[reason] : null;
  return {
    state,
    waitingOn,
    reason,
    stage: profile?.stage ?? "unknown",
    responsibility: profile?.responsibility ?? "unknown",
    recoverability,
    level,
    score,
    explanation,
    evidence
  };
}
function deriveLostOpportunity(input) {
  const { customerNeed, unavailableDemand, salesOutcome, commercialConfirmation, journeyState } = input;
  const messages = input.messages.slice().sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const meaningful = messages.filter((m) => m.isMeaningful && (m.role === "customer" || m.role === "staff"));
  const last = meaningful[meaningful.length - 1] ?? null;
  const intents = [];
  for (const m of meaningful) {
    if (m.role !== "customer") continue;
    const intent = classifyCustomerIntentStatementV32(m.text);
    if (intent) intents.push({ intent, messageId: m.id });
  }
  const has = (intent) => intents.filter((row) => row.intent === intent);
  const alternatives = customerNeed.products.flatMap((p) => p.alternatives);
  const objectionOf = (category) => customerNeed.objections.filter((o) => o.category === category);
  const blockingDemand = unavailableDemand.filter((d) => d.alternativeResponse !== "accepted");
  const rejectedAlternativeDemand = blockingDemand.filter((d) => d.alternativeResponse === "rejected");
  const staffFacts = [];
  for (const demand of unavailableDemand) {
    staffFacts.push({
      fact: demand.availabilityState === "unavailable" ? "stated_unavailable" : "stated_check_pending",
      messageId: demand.availabilityMessageId,
      staffSender: demand.statedByStaffName,
      staffId: demand.statedByStaffId
    });
  }
  for (const alternative of alternatives) {
    staffFacts.push({
      fact: "offered_alternative",
      messageId: alternative.offerMessageId,
      staffSender: alternative.offeredByStaffSender,
      staffId: alternative.offeredByStaffId
    });
  }
  const hasCommercialNeed = !salesOutcome.reasonCodes.includes("outcome.noncommercial_followup_requires_review") && salesOutcome.outcome !== "information_only" && journeyState.currentState !== "information_only" && (customerNeed.products.length > 0 || customerNeed.primaryNeedMessageId !== null);
  let v;
  if (salesOutcome.outcome === "sale_proven") {
    v = verdict("won", null, "none", null, "proven", 1, "won.canonical_sale_proven", []);
  } else if (salesOutcome.outcome === "order_confirmed_unproven" && (journeyState.currentState === "financially_settled" || journeyState.currentState === "invoiced_unproven")) {
    v = verdict(
      "closed_order_unproven",
      null,
      "none",
      null,
      "strongly_inferred",
      0.95,
      journeyState.currentState === "financially_settled" ? "closed.financial_settlement_sale_proof_pending" : "closed.invoice_backed_order_sale_proof_pending",
      journeyState.evidenceMessageIds
    );
  } else if (!hasCommercialNeed) {
    v = verdict("no_commercial_opportunity", null, "none", null, "strongly_inferred", 0.85, "no_commercial_opportunity.no_customer_need", []);
  } else if (has("bought_elsewhere").length) {
    const ids = has("bought_elsewhere").map((r) => r.messageId);
    v = verdict("lost", "competitor", "none", null, "strongly_inferred", 0.9, "lost.customer_bought_elsewhere", ids);
  } else if (customerNeed.needDeclined || salesOutcome.outcome === "customer_rejected") {
    const ids = customerNeed.needDeclineMessageIds;
    let reason = "customer_declined";
    if (objectionOf("price").length) reason = "price";
    else if (rejectedAlternativeDemand.length) reason = "alternative_rejected";
    else if (blockingDemand.some((d) => d.availabilityState === "unavailable")) reason = "stock_unavailable";
    else if (objectionOf("product_fit").length) reason = "product_not_suitable";
    else if (objectionOf("delivery").length) reason = "delivery_issue";
    else if (has("delay_complaint").length) reason = "slow_response";
    const causeIds = reason === "price" ? objectionOf("price").map((o) => o.messageId) : reason === "product_not_suitable" ? objectionOf("product_fit").map((o) => o.messageId) : reason === "delivery_issue" ? objectionOf("delivery").map((o) => o.messageId) : reason === "slow_response" ? has("delay_complaint").map((r) => r.messageId) : blockingDemand.flatMap((d) => [d.availabilityMessageId]);
    v = verdict("lost", reason, "none", null, "strongly_inferred", 0.85, `lost.explicit_customer_decline.${reason}`, [...causeIds, ...ids]);
  } else if (commercialConfirmation.currentState === "commercial_confirmation_complete" || journeyState.currentState === "awaiting_invoice") {
    v = verdict("open", null, "high", "invoice", "strongly_inferred", 0.85, "open.order_confirmed_awaiting_invoice", commercialConfirmation.primaryMessageIds);
  } else if (blockingDemand.length) {
    const pending = blockingDemand.find((d) => d.availabilityState === "check_pending");
    const rejected = rejectedAlternativeDemand[0];
    const undecided = blockingDemand.find((d) => d.alternativeOffered && d.alternativeResponse !== "rejected");
    if (pending) {
      v = verdict("open", null, "high", "staff", "strongly_inferred", 0.75, "open.staff_checking_availability", [pending.availabilityMessageId]);
    } else if (rejected) {
      v = verdict("recoverable", "alternative_rejected", "low", "stock", "strongly_inferred", 0.75, "recoverable.alternative_rejected_need_remains", rejected.evidenceMessageIds);
    } else if (undecided) {
      v = verdict("recoverable", "stock_unavailable", "high", "customer", "strongly_inferred", 0.75, "recoverable.alternative_open", undecided.evidenceMessageIds);
    } else {
      const demand = blockingDemand[0];
      v = verdict("recoverable", "stock_unavailable", "high", "stock", "strongly_inferred", 0.8, "recoverable.stock_unavailable_need_remains", [
        ...demand.evidenceMessageIds,
        ...has("will_wait").map((r) => r.messageId)
      ]);
    }
  } else if (objectionOf("price").length || objectionOf("delivery").length || objectionOf("product_fit").length) {
    const category = objectionOf("price").length ? "price" : objectionOf("delivery").length ? "delivery" : "product_fit";
    const reason = OBJECTION_REASON[category];
    const recoverability = category === "delivery" ? "high" : "medium";
    v = verdict("recoverable", reason, recoverability, "customer", "strongly_inferred", 0.75, `recoverable.open_objection.${reason}`, [
      ...objectionOf(category).map((o) => o.messageId),
      ...has("considering").map((r) => r.messageId)
    ]);
  } else if (last && last.role === "customer" && (alternatives.some((a) => a.response === "accepted" && a.responseMessageId === last.id) || extractAcceptanceSignals(messages).some((signal) => signal.messageId === last.id))) {
    v = verdict("open", null, "high", "staff", "strongly_inferred", 0.75, "open.customer_accepted_awaiting_staff", [last.id]);
  } else if (last && last.role === "customer" && isRequestCandidate(last) && customerNeed.primaryNeedMessageId) {
    v = verdict("recoverable", "staff_no_response", "high", "staff", "weakly_inferred", 0.6, "recoverable.customer_request_unanswered", [last.id]);
  } else if (last && last.role === "staff" && staffAwaitsReply(last, messages, commercialConfirmation)) {
    staffFacts.push({ fact: "awaiting_customer_reply", messageId: last.id, staffSender: last.sender, staffId: null });
    v = verdict("recoverable", "customer_no_response", "medium", "customer", "weakly_inferred", 0.55, "recoverable.customer_silent_after_real_offer", [last.id]);
  } else if (has("considering").length || objectionOf("timing").length) {
    v = verdict("open", null, "medium", "customer", "strongly_inferred", 0.7, "open.customer_considering", [
      ...has("considering").map((r) => r.messageId),
      ...objectionOf("timing").map((o) => o.messageId)
    ]);
  } else if (journeyState.currentState !== "unknown") {
    v = verdict("open", null, "unknown", null, "weakly_inferred", 0.5, `open.journey_${journeyState.currentState}`, journeyState.evidenceMessageIds);
  } else {
    v = verdict("unknown", null, "unknown", null, "unknown", 0.2, "unknown.insufficient_evidence", []);
  }
  const productLosses = deriveProductLosses(customerNeed, unavailableDemand, v.state);
  const evidenceMessageIds = [.../* @__PURE__ */ new Set([...v.evidence, ...productLosses.flatMap((p) => p.evidenceMessageIds)])];
  const confidence3 = {
    level: v.level,
    score: v.score,
    ruleIds: [v.explanation],
    evidence: v.evidence.length ? [{ sourceTable: "whatsapp_review_sources", sourceId: "", messageIds: [...new Set(v.evidence)], description: v.explanation }] : []
  };
  return {
    caseId: input.caseId,
    state: v.state,
    waitingOn: v.state === "open" || v.state === "recoverable" ? v.waitingOn : null,
    reason: v.reason,
    stage: v.stage,
    responsibility: v.responsibility,
    recoverability: v.recoverability,
    productKeys: customerNeed.products.filter((p) => p.roles.includes("requested")).map((p) => p.key),
    productLosses,
    staffFacts,
    evidenceMessageIds,
    confidence: confidence3,
    explanation: v.explanation
  };
}
function staffAwaitsReply(message2, messages, confirmation) {
  if (extractClarificationQuestionSignals([message2]).length) return true;
  if (extractAlternativeOfferSignals(messages).some((s) => s.messageId === message2.id)) return true;
  return confirmation.currentState === "awaiting_customer_confirmation" && confirmation.primaryMessageIds.includes(message2.id);
}
function deriveProductLosses(customerNeed, demands, state) {
  const losses = [];
  for (const product of customerNeed.products) {
    if (!product.roles.includes("requested")) continue;
    const demand = demands.find((d) => d.productKey === product.key && d.availabilityState === "unavailable") ?? null;
    if (product.roles.includes("final_basket") && !demand) continue;
    let outcome = "unknown";
    let reason = null;
    if (demand) {
      if (demand.alternativeResponse === "accepted") {
        outcome = "replaced_by_alternative";
        reason = "stock_unavailable";
      } else {
        reason = demand.alternativeResponse === "rejected" ? "alternative_rejected" : "stock_unavailable";
        outcome = state === "lost" ? "lost" : "recoverable";
      }
    } else if (product.roles.includes("rejected")) {
      outcome = "lost";
      reason = "customer_declined";
    } else {
      continue;
    }
    losses.push({
      productKey: product.key,
      requestedProductRaw: product.productNameRaw,
      productId: product.productId,
      outcome,
      reason,
      demandKey: demand?.demandKey ?? null,
      evidenceMessageIds: demand?.evidenceMessageIds ?? product.evidenceMessageIds
    });
  }
  return losses;
}

// src/lib/whatsappFollowupIdentity.ts
var FOLLOWUP_IDENTITY_VERSION = "fu1";
var EPISODE_GAP_MINUTES = 120;
var MEDIA_KINDS = /* @__PURE__ */ new Set(["image", "voice", "video", "document"]);
var MEDIA_LINE = /omitted>|\(file attached\)|<attached:/i;
function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function sortedTimeline(messages) {
  const content = (message2) => {
    const row = message2;
    return [row.direction ?? "", row.sender ?? "", row.text ?? ""].join("");
  };
  return messages.filter((message2) => Number.isFinite(message2.timestamp?.getTime?.())).sort(
    (a, b) => a.timestamp.getTime() - b.timestamp.getTime() || compareText(content(a), content(b))
  );
}
function conversationEvidence(messages) {
  return messages.filter(
    (message2) => message2.direction !== "system" && message2.kind !== "system" && !message2.isSystemGenerated
  );
}
function stableDigest(value) {
  const pass = (seed) => {
    let hash = seed;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36).padStart(7, "0");
  };
  return pass(2166136261) + pass(2166136261 ^ 1540483477);
}
function normalizeFollowupKeyPart(value) {
  return String(value ?? "").replace(/[٠-٩]/g, (digit) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(digit))).replace(/[أإآ]/g, "\u0627").replace(/ة/g, "\u0647").replace(/ى/g, "\u064A").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, "-");
}
function resolvedCustomerAnchor(identity) {
  if (identity.customerId) return `customer:${identity.customerId}`;
  if (identity.normalizedPhone) return `phone:${identity.normalizedPhone}`;
  if (identity.customerCode) return `code:${normalizeFollowupKeyPart(identity.customerCode)}`;
  return null;
}
function episodeStartedAt(messages, at) {
  const sorted = sortedTimeline(messages);
  const target = at.getTime();
  let start = sorted[0]?.timestamp ?? at;
  for (let index = 0; index < sorted.length; index += 1) {
    const current = sorted[index].timestamp;
    if (current.getTime() > target) break;
    const previous = sorted[index - 1]?.timestamp;
    if (!previous || current.getTime() - previous.getTime() > EPISODE_GAP_MINUTES * 6e4)
      start = current;
  }
  return start;
}
function buildFollowupIdentity(input) {
  const episode = new Date(
    Math.floor(input.episodeStartedAt.getTime() / 6e4) * 6e4
  ).toISOString();
  return [
    FOLLOWUP_IDENTITY_VERSION,
    input.customerAnchor,
    episode,
    normalizeFollowupKeyPart(input.followupType),
    normalizeFollowupKeyPart(input.reasonKey) || "-"
  ].join("|");
}
function episodeMessages(messages, at) {
  const sorted = sortedTimeline(messages);
  if (!sorted.length) return [];
  const start = episodeStartedAt(sorted, at).getTime();
  const rows = [];
  for (const current of sorted) {
    if (current.timestamp.getTime() < start) continue;
    const previous = rows[rows.length - 1];
    if (previous && current.timestamp.getTime() - previous.timestamp.getTime() > EPISODE_GAP_MINUTES * 6e4)
      break;
    rows.push(current);
  }
  return rows;
}
function contactToken(label) {
  const raw = String(label ?? "").trim();
  if (/^[+\d\s\-().\u0660-\u0669\u200e\u200f\u202a-\u202e]+$/.test(raw) && isValidEgyptianCustomerMobile(raw))
    return `tel:${normalizeEgyptianCustomerPhone(raw)}`;
  return normalizeFollowupKeyPart(raw) || "-";
}
function messageToken(message2) {
  const media = message2.isMediaPlaceholder || message2.mediaPlaceholder || MEDIA_KINDS.has(String(message2.kind || "")) || MEDIA_LINE.test(String(message2.text || ""));
  const content = media ? "media" : normalizeFollowupKeyPart(message2.text) || "-";
  return [String(message2.timestamp.getTime()), normalizeFollowupKeyPart(message2.direction) || "-", content].join(":");
}
function conversationEpisodeAnchor(timeline, at) {
  const episode = episodeMessages(conversationEvidence(timeline), at);
  const opener = episode[0];
  if (!opener) return null;
  const firstInbound = episode.find((message2) => message2.direction === "inbound") ?? null;
  const evidence = [
    contactToken(firstInbound?.sender),
    messageToken(opener),
    firstInbound ? messageToken(firstInbound) : "-"
  ].join("|");
  return `chat:${stableDigest(evidence)}`;
}
function stableOperationIdentity(input) {
  const anchor = conversationEpisodeAnchor(input.timeline, input.evidenceAt);
  if (!anchor) throw new Error("followup_customer_anchor_unresolved");
  const evidence = sortedTimeline(conversationEvidence(input.timeline));
  const keyFor = (customerAnchor2, episode) => buildFollowupIdentity({
    customerAnchor: customerAnchor2,
    episodeStartedAt: episode,
    followupType: input.operationType,
    reasonKey: input.reasonKey ?? null
  });
  const identity = keyFor(anchor, episodeStartedAt(evidence, input.evidenceAt));
  const legacyEpisode = episodeStartedAt(input.timeline, input.evidenceAt);
  const legacyCustomer = input.legacy?.customer;
  const customerAnchor = legacyCustomer?.status === "resolved" ? resolvedCustomerAnchor(legacyCustomer) : null;
  const caseAnchor = normalizeFollowupKeyPart(input.legacy?.caseAnchor || "");
  const aliases = [];
  const add = (key, kind) => {
    if (key !== identity && !aliases.some((alias) => alias.key === key)) aliases.push({ key, kind });
  };
  if (customerAnchor) add(keyFor(customerAnchor, legacyEpisode), "legacy_customer");
  if (caseAnchor) add(keyFor(`case:${caseAnchor}`, legacyEpisode), "legacy_case");
  return { identity, aliases };
}

// src/lib/salesIntelligence/followUpOpportunityEngine.ts
var PROFILE = {
  staff_no_response: { priority: "high", duePolicy: "immediate", role: "branch_staff", nextBestAction: "respond_to_customer_request", goal: "answer_open_customer_request", needsCustomerIdentity: false },
  stock_check_pending: { priority: "high", duePolicy: "same_shift", role: "branch_staff", nextBestAction: "complete_stock_check_and_reply", goal: "tell_customer_availability_result", needsCustomerIdentity: false },
  staff_promised_check: { priority: "high", duePolicy: "same_shift", role: "pharmacist", nextBestAction: "complete_promised_check", goal: "complete_promised_check", needsCustomerIdentity: false },
  delivery_unresolved: { priority: "high", duePolicy: "same_shift", role: "delivery_team", nextBestAction: "resolve_delivery_status", goal: "resolve_delivery_and_confirm_with_customer", needsCustomerIdentity: true },
  callback_requested: { priority: "high", duePolicy: "customer_requested_time", role: "customer_service", nextBestAction: "contact_customer_at_requested_time", goal: "honour_customer_callback_request", needsCustomerIdentity: true },
  customer_asked_to_wait: { priority: "medium", duePolicy: "when_in_stock", role: "branch_staff", nextBestAction: "contact_customer_when_product_available", goal: "notify_customer_when_product_available", needsCustomerIdentity: true },
  stock_unavailable: { priority: "medium", duePolicy: "when_in_stock", role: "branch_staff", nextBestAction: "contact_customer_when_product_available", goal: "offer_original_product_when_available", needsCustomerIdentity: true },
  alternative_open: { priority: "medium", duePolicy: "next_day", role: "pharmacist", nextBestAction: "confirm_alternative_decision", goal: "get_decision_on_offered_alternative", needsCustomerIdentity: true },
  customer_considering: { priority: "medium", duePolicy: "next_day", role: "pharmacist", nextBestAction: "check_customer_decision", goal: "get_customer_decision", needsCustomerIdentity: true },
  price_objection: { priority: "medium", duePolicy: "next_day", role: "pharmacist", nextBestAction: "follow_up_with_value_or_allowed_offer", goal: "address_price_objection", needsCustomerIdentity: true },
  prescription_incomplete: { priority: "medium", duePolicy: "next_day", role: "pharmacist", nextBestAction: "request_missing_prescription_details", goal: "complete_prescription_details", needsCustomerIdentity: true },
  customer_no_response: { priority: "low", duePolicy: "next_day", role: "customer_service", nextBestAction: "send_single_recovery_followup", goal: "single_recovery_attempt", needsCustomerIdentity: true }
};
var EXPLICIT_OBLIGATIONS = /* @__PURE__ */ new Set(["customer_asked_to_wait", "callback_requested", "staff_promised_check", "delivery_unresolved"]);
var DAY_MS = 24 * 60 * 60 * 1e3;
function explicitCustomerAnswerLaterInSource(evidenceIds, scopedMessages, timeline) {
  const ids = new Set(evidenceIds);
  const offers = scopedMessages.filter(
    (message2) => message2.role === "staff" && ids.has(message2.id) && /(?:ابعت(?:هم|ها|ه|لحضرتك)?|أبعت(?:هم|ها|ه|لحضرتك)?|أجهز(?:ه|ها|هم)?|اجهز(?:ه|ها|هم)?)(?:[^؟?]{0,40})[؟?]/u.test(message2.text)
  );
  if (!offers.length) return false;
  const lastOfferAt = Math.max(...offers.map((message2) => message2.timestamp.getTime()));
  const windowMs = 120 * 60 * 1e3;
  return timeline.some((message2) => {
    const at = message2.timestamp?.getTime?.();
    if (!Number.isFinite(at) || at <= lastOfferAt || at - lastOfferAt > windowMs) return false;
    if (message2.direction !== "inbound") return false;
    return /^(?:ايوا|ايوه|أيوه|اه|آه|نعم|موافق)\s*(?:(?:يا\s*)?(?:دكتور[ةه]?|فندم))?[!.،\s]*$/u.test(String(message2.text || "").trim());
  });
}
function deriveFollowUpOpportunities(input) {
  const { conversationCase, customerNeed, unavailableDemand, lostOpportunity, salesOutcome } = input;
  const caseId = conversationCase.caseId;
  const messages = input.messages.slice().sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const meaningful = messages.filter((m) => m.isMeaningful && (m.role === "customer" || m.role === "staff"));
  const lastAt = meaningful.length ? meaningful[meaningful.length - 1].timestamp : new Date(conversationCase.endedAt ?? conversationCase.startedAt);
  const identityResolved = input.customerIdentityStatus === "resolved" && Boolean(conversationCase.customerId);
  const customerId = identityResolved ? conversationCase.customerId : null;
  const operationallyClosed = lostOpportunity.state === "closed_order_unproven";
  const operationalClosureSuppression = operationallyClosed ? salesOutcome.reasonCodes.includes("outcome.invoice_backed_order_closed_sale_not_proven") ? "invoiced_unproven" : "financially_settled" : null;
  if (conversationCase.caseType === "follow_up") {
    return { caseId, decision: "review_required", opportunities: [], notNeededReason: null };
  }
  if (salesOutcome.outcome === "information_only" || lostOpportunity.state === "no_commercial_opportunity") {
    return {
      caseId,
      decision: "not_needed",
      opportunities: [],
      notNeededReason: salesOutcome.outcome === "information_only" ? "information_only" : "no_customer_need"
    };
  }
  const candidates = [];
  const indexOf = new Map(messages.map((m, i) => [m.id, i]));
  const laterStaffReply = (message2) => meaningful.some((m) => m.role === "staff" && (indexOf.get(m.id) ?? 0) > (indexOf.get(message2.id) ?? 0));
  const customerMessages2 = meaningful.filter((m) => m.role === "customer");
  const timingById = new Map(extractCustomerTimingRequestsV32(meaningful).map((row) => [row.message.id, row]));
  const waitRequests = [];
  for (const message2 of customerMessages2) {
    const timingEvidence = timingById.get(message2.id);
    const timing = timingEvidence?.timing;
    const willWait = classifyCustomerIntentStatementV32(message2.text) === "will_wait";
    if (!timing && !willWait) continue;
    waitRequests.push({
      message: message2,
      evidence: timingEvidence?.evidenceMessageIds ?? [message2.id],
      whenInStock: willWait || timing?.when === "when_in_stock",
      days: timing?.when === "days" ? timing.days : null,
      sameDay: timing?.when === "same_day"
    });
  }
  const demandForWait = (text6) => {
    const textKey = normalizeProductKey(text6);
    const named = unavailableDemand.filter((d) => d.productKey.length >= 3 && textKey.includes(d.productKey));
    if (named.length) return named;
    return unavailableDemand.length === 1 ? unavailableDemand : [];
  };
  const explicitlyWaitedDemandKeys = /* @__PURE__ */ new Set();
  for (const request of waitRequests.filter((r) => r.whenInStock)) {
    for (const demand of demandForWait(request.message.text)) {
      explicitlyWaitedDemandKeys.add(demand.demandKey);
      candidates.push({
        reason: "customer_asked_to_wait",
        explicit: true,
        demand,
        evidence: [...demand.evidenceMessageIds, request.message.id],
        level: "strongly_inferred",
        score: 0.85
      });
    }
  }
  for (const demand of unavailableDemand) {
    if (explicitlyWaitedDemandKeys.has(demand.demandKey)) continue;
    if (!demand.followUpCandidate && demand.followUpSuppressedBy !== "customer_declined_need") continue;
    if (demand.availabilityState === "check_pending") {
      candidates.push({
        reason: "stock_check_pending",
        explicit: true,
        demand,
        assignedStaffName: demand.statedByStaffName,
        assignedStaffId: demand.statedByStaffId,
        evidence: demand.evidenceMessageIds,
        level: demand.confidence.level,
        score: demand.confidence.score
      });
    } else if (demand.alternativeOffered && demand.alternativeResponse !== "rejected") {
      candidates.push({ reason: "alternative_open", explicit: false, demand, evidence: demand.evidenceMessageIds, level: demand.confidence.level, score: demand.confidence.score });
    } else {
      candidates.push({
        reason: "stock_unavailable",
        explicit: false,
        demand,
        priority: demand.alternativeResponse === "rejected" ? "low" : void 0,
        evidence: demand.evidenceMessageIds,
        level: demand.confidence.level,
        score: demand.confidence.score
      });
    }
  }
  for (const request of waitRequests.filter((r) => !r.whenInStock)) {
    candidates.push({
      reason: "callback_requested",
      explicit: true,
      demand: null,
      duePolicy: request.days != null || request.sameDay ? "customer_requested_time" : "manual_schedule",
      requestedDelayDays: request.sameDay ? 0 : request.days,
      evidence: request.evidence,
      level: "strongly_inferred",
      score: 0.85
    });
  }
  const checkPendingIds = new Set(unavailableDemand.filter((d) => d.availabilityState === "check_pending").map((d) => d.availabilityMessageId));
  for (const message2 of meaningful) {
    if (message2.role !== "staff" || !isStaffFollowUpPromiseV32(message2.text)) continue;
    const deliveryPromise = isDeliveryFollowUpPromiseV32(message2.text);
    const scheduledAt = explicitPromiseTime(message2.text, message2.timestamp);
    const fulfilled = scheduledAt && meaningful.some(
      (later) => later.role === "staff" && (indexOf.get(later.id) ?? 0) > (indexOf.get(message2.id) ?? 0) && /(?:تم\s+(?:الاتصال|التواصل)|كلمت\s+حضرتك|بلغت\s+حضرتك)/.test(later.text) && !/(?:مش|لم|لم\s*يتم)\s/.test(later.text)
    );
    const deliveryCompleted = deliveryPromise && meaningful.some(
      (later) => (indexOf.get(later.id) ?? 0) > (indexOf.get(message2.id) ?? 0) && isDeliveryFollowUpCompletionV32(later.text)
    );
    if (deliveryCompleted || fulfilled || !deliveryPromise && !scheduledAt && (checkPendingIds.has(message2.id) || laterStaffReply(message2))) continue;
    candidates.push({
      reason: deliveryPromise ? "delivery_unresolved" : "staff_promised_check",
      explicit: true,
      demand: null,
      assignedStaffName: message2.sender,
      assignedStaffId: input.staffIdBySender?.[message2.sender] ?? null,
      dueAt: scheduledAt,
      duePolicy: scheduledAt ? "customer_requested_time" : void 0,
      evidence: [message2.id],
      level: "strongly_inferred",
      score: 0.85
    });
  }
  for (const message2 of meaningful) {
    if (message2.role !== "staff" || !isPrescriptionRequestV32(message2.text)) continue;
    const provided = messages.some(
      (m) => m.role === "customer" && (indexOf.get(m.id) ?? 0) > (indexOf.get(message2.id) ?? 0) && (m.isMediaPlaceholder || mentionsPrescriptionV32(m.text))
    );
    if (!provided) {
      candidates.push({ reason: "prescription_incomplete", explicit: false, demand: null, evidence: [message2.id], level: "strongly_inferred", score: 0.75 });
    }
  }
  const lostEvidence = lostOpportunity.evidenceMessageIds;
  if (lostOpportunity.reason === "staff_no_response") {
    candidates.push({ reason: "staff_no_response", explicit: false, demand: null, evidence: lostEvidence, level: lostOpportunity.confidence.level, score: lostOpportunity.confidence.score });
  } else if (lostOpportunity.state === "recoverable" && lostOpportunity.reason === "price") {
    candidates.push({ reason: "price_objection", explicit: false, demand: null, evidence: lostEvidence, level: lostOpportunity.confidence.level, score: lostOpportunity.confidence.score });
  } else if (lostOpportunity.state === "recoverable" && lostOpportunity.reason === "customer_no_response") {
    const fullTimeline = input.conversationTimeline ?? messages;
    if (!explicitCustomerAnswerLaterInSource(lostEvidence, messages, fullTimeline)) {
      candidates.push({ reason: "customer_no_response", explicit: false, demand: null, evidence: lostEvidence, level: lostOpportunity.confidence.level, score: lostOpportunity.confidence.score });
    }
  }
  for (const objection of customerNeed.objections.filter((o) => o.category === "delivery")) {
    const message2 = messages.find((m) => m.id === objection.messageId);
    if (!message2 || laterStaffReply(message2)) continue;
    candidates.push({ reason: "delivery_unresolved", explicit: true, demand: null, evidence: [objection.messageId], level: objection.confidence.level, score: objection.confidence.score });
  }
  const considering = customerMessages2.filter((m) => classifyCustomerIntentStatementV32(m.text) === "considering");
  if (considering.length && lostOpportunity.reason !== "price" && !candidates.some((c) => c.reason === "alternative_open")) {
    candidates.push({ reason: "customer_considering", explicit: false, demand: null, evidence: considering.map((m) => m.id), level: "strongly_inferred", score: 0.75 });
  }
  const interactionSuppression = lostOpportunity.state === "lost" && lostOpportunity.recoverability === "none" ? lostOpportunity.reason === "competitor" ? "bought_elsewhere" : "customer_final_decline" : null;
  const saleProven = salesOutcome.outcome === "sale_proven";
  const timeline = input.conversationTimeline?.length ? input.conversationTimeline : messages;
  const messageAt = new Map(messages.map((m) => [m.id, m.timestamp.getTime()]));
  const caseStartedAt = new Date(conversationCase.startedAt);
  const evidenceAt = (evidence) => {
    const times = evidence.map((id) => messageAt.get(id)).filter((t) => typeof t === "number");
    return times.length ? new Date(Math.min(...times)) : caseStartedAt;
  };
  const ownership = conversationCase.ownership;
  const transactionBranchUnknown = ownership ? ownership.branchBasis === "conflict" || Boolean(ownership.sourceBranchNameRaw?.trim()) && !isOperatingBranch(ownership.operationalBranch) : Boolean(String(conversationCase.branchNameRaw ?? "").trim()) && !isOperatingBranch(conversationCase.branchNameRaw);
  const byKey = /* @__PURE__ */ new Map();
  for (const candidate of candidates) {
    const profile = PROFILE[candidate.reason];
    const demand = candidate.demand;
    let suppressedBy = interactionSuppression;
    const survivesOperationalClosure = Boolean(demand) || candidate.explicit || EXPLICIT_OBLIGATIONS.has(candidate.reason);
    if (!suppressedBy && operationallyClosed && !survivesOperationalClosure) {
      suppressedBy = operationalClosureSuppression;
    }
    if (!suppressedBy && saleProven && !candidate.explicit) suppressedBy = "sale_proven";
    if (!suppressedBy && (candidate.evidence.length === 0 || candidate.level === "unknown")) suppressedBy = "weak_evidence";
    const blocker = suppressedBy ? null : profile.needsCustomerIdentity && !customerId ? "customer_identity_unresolved" : transactionBranchUnknown ? "transaction_branch_unknown" : null;
    const duePolicy = candidate.duePolicy ?? profile.duePolicy;
    const requestedDelayDays = candidate.requestedDelayDays ?? null;
    const productScopeKey = demand ? demand.resolvedProductId ?? demand.productKey : null;
    const followUpKey = stableOperationIdentity({
      timeline,
      evidenceAt: evidenceAt(candidate.evidence),
      operationType: candidate.reason,
      reasonKey: productScopeKey
    }).identity;
    const opportunity = {
      followUpKey,
      caseId,
      customerId,
      status: suppressedBy ? "suppressed" : blocker ? "blocked" : "actionable",
      reason: candidate.reason,
      priority: candidate.priority ?? profile.priority,
      productKey: demand?.productKey ?? null,
      productId: demand?.resolvedProductId ?? null,
      productRaw: demand?.requestedProductRaw ?? null,
      quantity: demand?.quantityRequested ?? null,
      demandKey: demand?.demandKey ?? null,
      duePolicy,
      requestedDelayDays,
      dueAt: candidate.dueAt ?? dueAtFor(duePolicy, requestedDelayDays, lastAt),
      assignedRole: profile.role,
      assignedStaffId: candidate.assignedStaffId ?? null,
      assignedStaffName: candidate.assignedStaffName ?? null,
      goal: profile.goal,
      nextBestAction: profile.nextBestAction,
      blocker,
      suppressedBy,
      evidenceMessageIds: [...new Set(candidate.evidence)],
      confidence: confidence2(candidate, profile)
    };
    const existing = byKey.get(followUpKey);
    if (existing) {
      const latestExisting = Math.max(...existing.evidenceMessageIds.map((id) => messageAt.get(id) ?? 0));
      const latestIncoming = Math.max(...opportunity.evidenceMessageIds.map((id) => messageAt.get(id) ?? 0));
      if (candidate.dueAt && latestIncoming > latestExisting) {
        existing.dueAt = candidate.dueAt;
        existing.duePolicy = opportunity.duePolicy;
        existing.assignedStaffId = opportunity.assignedStaffId;
        existing.assignedStaffName = opportunity.assignedStaffName;
      }
      existing.evidenceMessageIds = [.../* @__PURE__ */ new Set([...existing.evidenceMessageIds, ...opportunity.evidenceMessageIds])];
      continue;
    }
    byKey.set(followUpKey, opportunity);
  }
  const opportunities = [...byKey.values()];
  const specificActive = opportunities.some((o) => o.reason !== "customer_no_response" && o.status !== "suppressed");
  for (const opportunity of opportunities) {
    if (opportunity.reason === "customer_no_response" && specificActive && opportunity.status !== "suppressed") {
      opportunity.status = "suppressed";
      opportunity.blocker = null;
      opportunity.suppressedBy = "covered_by_specific_follow_up";
    }
  }
  const evidenceReviewRequired = opportunities.length === 0 && customerNeed.unresolvedNeed && customerNeed.needsHumanReview && lostOpportunity.state === "open" && (salesOutcome.outcome === "open_opportunity" || salesOutcome.outcome === "needs_review" || salesOutcome.outcome === "unknown");
  const decision = opportunities.some((o) => o.status === "actionable") ? "actionable" : opportunities.some((o) => o.status === "blocked") ? "blocked" : opportunities.length ? "suppressed" : evidenceReviewRequired ? "review_required" : "not_needed";
  return {
    caseId,
    decision,
    opportunities,
    notNeededReason: decision === "not_needed" ? saleProven ? "sale_proven" : operationallyClosed ? operationalClosureSuppression : interactionSuppression : null
  };
}
function explicitPromiseTime(text6, at) {
  const normalized = text6.replace(/[٠-٩]/g, (digit) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(digit)));
  const dayOffset = /بكر[ةه]|بكرا/.test(normalized) ? 1 : /اليوم|النهارد[ةه]/.test(normalized) ? 0 : null;
  const clock = normalized.match(/الساع[ةه]\s*(\d{1,2})(?::(\d{2}))?\s*((?:صباح|مساء)[ًا]*|ص|م)(?![\p{L}])/u);
  if (dayOffset === null || !clock) return null;
  const hour = Number(clock[1]), minute = Number(clock[2] ?? 0);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const wall = cairoWallClockParts(at);
  const afternoon = clock[3].startsWith("\u0645");
  return cairoWallClockToDate(
    wall.year,
    wall.month,
    wall.day + dayOffset,
    hour % 12 + (afternoon ? 12 : 0),
    minute
  )?.toISOString() ?? null;
}
function dueAtFor(policy, days, lastAt) {
  switch (policy) {
    case "immediate":
    case "same_shift":
      return lastAt.toISOString();
    case "next_day":
      return new Date(lastAt.getTime() + DAY_MS).toISOString();
    case "customer_requested_time":
      return days == null ? null : new Date(lastAt.getTime() + days * DAY_MS).toISOString();
    default:
      return null;
  }
}
function confidence2(candidate, profile) {
  return {
    level: candidate.level,
    score: candidate.score,
    ruleIds: [`follow_up.${candidate.reason}`, `next_best_action.${profile.nextBestAction}`],
    evidence: candidate.evidence.length ? [{ sourceTable: "whatsapp_review_sources", sourceId: "", messageIds: [...new Set(candidate.evidence)], description: `follow_up.${candidate.reason}` }] : []
  };
}

// src/lib/salesIntelligence/caseIntelligenceView.ts
var CASE_INTELLIGENCE_VIEW_VERSION = "case-intelligence-v3";
function buildCaseIntelligenceView(analysis, context) {
  const { conversationCase, customerNeed, commercialConfirmation, attribution, salesOutcome } = analysis;
  const messages = context.messages;
  const byId = new Map(messages.map((m) => [m.id, m]));
  const staffIdFor = (sender) => context.staffIdBySender?.[sender] ?? null;
  const identityStatus = context.customerIdentityStatus ?? (conversationCase.customerId ? "resolved" : "not_provided");
  const identityResolved = identityStatus === "resolved";
  const participants = /* @__PURE__ */ new Map();
  for (const message2 of messages) {
    if (message2.role !== "staff" || !message2.isMeaningful) continue;
    const row = participants.get(message2.sender) ?? { sender: message2.sender, staffId: staffIdFor(message2.sender), messageIds: [] };
    row.messageIds.push(message2.id);
    participants.set(message2.sender, row);
  }
  const facts = [];
  const pushFact = (fact, messageId2, source, productKey, staffId) => {
    const message2 = byId.get(messageId2);
    if (!message2 || message2.role !== "staff") return;
    facts.push({ fact, messageId: messageId2, staffSender: message2.sender, staffId: staffId ?? staffIdFor(message2.sender), productKey, source });
  };
  for (const product of customerNeed.products) {
    for (const evidence of product.availabilityEvidence) {
      pushFact(`stated_${evidence.state}`, evidence.messageId, "customer_need", product.key, evidence.staffId);
    }
    for (const alternative of product.alternatives) {
      pushFact("offered_alternative", alternative.offerMessageId, "customer_need", product.key, alternative.offeredByStaffId);
    }
    if (product.roles.includes("offered")) {
      for (const id of product.evidenceMessageIds) {
        if (byId.get(id)?.role === "staff" && !product.availabilityEvidence.some((e) => e.messageId === id) && !product.alternatives.some((a) => a.offerMessageId === id)) {
          pushFact("offered_product", id, "customer_need", product.key);
        }
      }
    }
  }
  if (commercialConfirmation.staffConfirmed) {
    for (const id of commercialConfirmation.primaryMessageIds) pushFact("confirmed_order", id, "commercial_confirmation", null);
  }
  for (const staffFact of analysis.lostOpportunity.staffFacts) {
    if (staffFact.fact === "awaiting_customer_reply") pushFact("awaiting_customer_reply", staffFact.messageId, "lost_opportunity", null, staffFact.staffId);
  }
  for (const opportunity of analysis.followUp.opportunities) {
    if (opportunity.reason === "staff_promised_check" || opportunity.reason === "stock_check_pending") {
      for (const id of opportunity.evidenceMessageIds) {
        if (byId.get(id)?.role === "staff") pushFact("promised_follow_up", id, "follow_up", opportunity.productKey, opportunity.assignedStaffId);
      }
    }
  }
  const uniqueFacts = dedupeFacts(facts);
  const products = customerNeed.products.map((product) => {
    const demand = analysis.unavailableDemand.find((d) => d.productKey === product.key) ?? null;
    const loss = analysis.lostOpportunity.productLosses.find((l) => l.productKey === product.key) ?? null;
    return {
      productKey: product.key,
      productNameRaw: product.productNameRaw,
      productId: product.productId,
      productCode: product.productCode,
      canonicalName: product.canonicalName,
      roles: product.roles,
      requestedQuantity: product.requestedQuantity,
      offeredQuantity: product.offeredQuantity,
      finalQuantity: product.finalQuantity,
      availability: product.availability,
      alternativeCount: product.alternatives.length,
      alternativeResponses: product.alternatives.map((a) => a.response),
      inFinalBasket: product.roles.includes("final_basket"),
      demandKey: demand?.demandKey ?? null,
      lossOutcome: loss?.outcome ?? null,
      lossReason: loss?.reason ?? null,
      followUpKeys: analysis.followUp.opportunities.filter((o) => o.productKey === product.key).map((o) => o.followUpKey),
      mentionSource: product.roles.includes("requested") ? "customer_explicit" : product.roles.includes("offered") ? "staff_restatement" : "inferred",
      quantitySource: product.requestedQuantity != null ? "customer" : product.offeredQuantity != null ? "staff_restatement" : product.finalQuantity != null ? "final_basket" : "unknown",
      evidenceMessageIds: [...product.evidenceMessageIds],
      invoiceLine: attribution.selectedCandidate?.lineMatches?.find(
        (line) => normalizeProductKey(line.basketProductNameRaw) === product.key
      ) ?? null,
      ...!product.productId && context.catalogCandidatesFor ? { catalogCandidates: context.catalogCandidatesFor(product.productNameRaw) } : {}
    };
  });
  const active = analysis.activeBasket;
  const basket = {
    versions: analysis.basketHistory.map((b) => ({
      basketId: b.basketId,
      version: b.version,
      status: b.status,
      itemCount: (analysis.itemsByBasketId[b.basketId] ?? []).length,
      announcedTotal: b.announcedTotal?.amount ?? null,
      confirmedAt: b.confirmedAt,
      confirmedByCustomerAt: b.confirmedByCustomerAt
    })),
    activeBasketId: active?.basketId ?? null,
    activeItems: active ? analysis.itemsByBasketId[active.basketId] ?? [] : [],
    announcedTotal: active?.announcedTotal?.amount ?? null,
    confirmed: Boolean(active && (active.status === "confirmed" || active.confirmedByCustomerAt))
  };
  const reasons = [];
  const addReason = (code, source) => {
    if (!reasons.some((r) => r.code === code)) reasons.push({ code, source });
  };
  const provenSale = salesOutcome.outcome === "sale_proven" && salesOutcome.saleProofState === "proven";
  const needReasonsResolvedByProvenInvoice = /* @__PURE__ */ new Set([
    "customer_need_without_resolved_product_context",
    "customer_need_product_context_ambiguous"
  ]);
  if (!identityResolved) addReason("customer_identity_unresolved", "customer_identity");
  analysis.humanReviewReasons.forEach((code) => addReason(code, "pipeline"));
  customerNeed.humanReviewReasons.forEach((code) => {
    if (provenSale && needReasonsResolvedByProvenInvoice.has(code)) return;
    addReason(code, "customer_need");
  });
  if (customerNeed.unlinkedAvailability.length) addReason("need.availability_statement_unlinked", "customer_need");
  if (customerNeed.unlinkedAlternatives.length) addReason("need.alternative_offer_unlinked", "customer_need");
  attribution.contradictions.forEach((code) => addReason(`sale.${code}`, "sale_proof"));
  if (salesOutcome.saleProofState === "contradicted") addReason("sale.proof_contradicted", "sale_proof");
  if (analysis.journeyState.reviewRequired) addReason("journey.review_required", "journey");
  if (analysis.lostOpportunity.state === "unknown") addReason("lost.state_unknown", "lost_opportunity");
  analysis.followUp.opportunities.filter((o) => o.status === "blocked" && o.blocker).forEach((o) => addReason(`follow_up.blocked.${o.blocker}`, "follow_up"));
  const interaction = context.interaction;
  const allEvidence = /* @__PURE__ */ new Set([
    ...customerNeed.evidenceMessageIds,
    ...analysis.journeyState.evidenceMessageIds,
    ...commercialConfirmation.primaryMessageIds,
    ...analysis.unavailableDemand.flatMap((d) => d.evidenceMessageIds),
    ...analysis.lostOpportunity.evidenceMessageIds,
    ...analysis.followUp.opportunities.flatMap((o) => o.evidenceMessageIds),
    ...analysis.financialSettlement?.primaryMessageIds ?? []
  ]);
  return {
    version: CASE_INTELLIGENCE_VIEW_VERSION,
    caseId: analysis.caseId,
    conversationId: analysis.conversationId,
    sourceCaseIdV22: conversationCase.sourceCaseIdV22,
    interaction: {
      interactionId: interaction?.id ?? null,
      continuationEvidence: interaction?.continuationEvidence ?? [],
      startedAt: conversationCase.startedAt,
      endedAt: conversationCase.endedAt,
      messageCount: messages.length,
      meaningfulMessageCount: messages.filter((m) => m.isMeaningful).length,
      messageIds: messages.map((m) => m.id),
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        sender: m.sender,
        at: m.timestamp.toISOString(),
        text: m.text,
        meaningful: m.isMeaningful
      })),
      triggerMessageId: interaction?.triggerMessageId ?? null,
      segmentationReason: interaction?.segmentationReason ?? null,
      caseType: conversationCase.caseType,
      caseStatus: conversationCase.status,
      confidence: conversationCase.confidence
    },
    customer: {
      customerId: identityResolved ? conversationCase.customerId : null,
      customerPhone: identityResolved ? conversationCase.customerPhone : null,
      customerName: identityResolved ? context.customerNameHint?.trim() || null : null,
      customerCode: identityResolved ? context.customerCodeHint?.trim() || null : null,
      identityStatus,
      blockers: identityResolved ? [] : ["customer_identity_unresolved"]
    },
    branch: {
      branchId: conversationCase.branchId,
      branchNameRaw: conversationCase.branchNameRaw,
      recommendation: analysis.branchRecommendation
    },
    ownership: conversationCase.ownership,
    staff: {
      participants: [...participants.values()].map((p) => ({ ...p, messageCount: p.messageIds.length })),
      facts: uniqueFacts
    },
    need: customerNeed,
    products,
    basket,
    journey: analysis.journeyState,
    sale: {
      customerAcceptanceDetected: analysis.historicalClosure?.customerAcceptanceDetected,
      confirmationState: commercialConfirmation.currentState,
      summaryPresented: commercialConfirmation.summaryPresented,
      customerConfirmed: commercialConfirmation.customerConfirmed,
      staffConfirmed: commercialConfirmation.staffConfirmed,
      confirmationMessageIds: commercialConfirmation.primaryMessageIds,
      invoiceCandidateIds: analysis.invoiceCandidateIds,
      selectedInvoiceId: attribution.selectedInvoiceId,
      selectedInvoiceNumber: attribution.selectedInvoiceNumber,
      candidateRecommendation: attribution.candidateRecommendation ?? null,
      attributionLevel: attribution.attributionLevel,
      proofState: salesOutcome.saleProofState,
      outcome: salesOutcome.outcome,
      isSaleCountable: salesOutcome.isSaleCountable,
      reasonCodes: salesOutcome.reasonCodes,
      contradictions: attribution.contradictions,
      financialSettlement: analysis.financialSettlement ?? null
    },
    unavailableDemand: analysis.unavailableDemand,
    lostOpportunity: analysis.lostOpportunity,
    followUp: analysis.followUp,
    careFollowUp: analysis.careFollowUp ?? null,
    // Projected as-is from the canonical disposition engine; the view decides nothing itself.
    ...analysis.operationalDisposition ? { operationalDisposition: analysis.operationalDisposition } : {},
    coachingEvidence: {
      staffReplied: participants.size > 0,
      unansweredRequestMessageIds: analysis.lostOpportunity.reason === "staff_no_response" ? analysis.lostOpportunity.evidenceMessageIds : [],
      alternativeOfferedProductKeys: customerNeed.products.filter((p) => p.alternatives.length).map((p) => p.key),
      unavailableWithoutAlternativeProductKeys: analysis.unavailableDemand.filter((d) => !d.alternativeOffered).map((d) => d.productKey),
      delayComplaintMessageIds: analysis.lostOpportunity.reason === "slow_response" ? analysis.lostOpportunity.evidenceMessageIds : [],
      clearClosing: commercialConfirmation.currentState === "commercial_confirmation_complete",
      protocolCompliant: analysis.protocolAssessment.protocolCompliant,
      missingProtocolSteps: analysis.protocolAssessment.missingProtocolSteps,
      protocolApplicability: analysis.protocolAssessment.applicability ?? "unknown"
    },
    evidenceSummary: {
      evidenceMessageIds: messages.map((m) => m.id).filter((id) => allEvidence.has(id)),
      sectionConfidence: {
        interaction: conversationCase.confidence.level,
        need: customerNeed.confidence.level,
        journey: analysis.journeyState.confidence.level,
        attribution: attribution.attributionLevel,
        lostOpportunity: analysis.lostOpportunity.confidence.level
      }
    },
    review: { required: analysis.needsHumanReview || reasons.length > 0, reasons }
  };
}
function dedupeFacts(facts) {
  const seen = /* @__PURE__ */ new Set();
  return facts.filter((fact) => {
    const key = `${fact.fact}|${fact.messageId}|${fact.productKey ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// src/lib/salesIntelligence/caseOperationalDispositionEngine.ts
var OPERATIONAL_DISPOSITION_VERSION = "case-operational-disposition-v1";
var REASON_BUCKET = {
  staff_no_response: "pharmacy",
  stock_check_pending: "pharmacy",
  staff_promised_check: "pharmacy",
  callback_requested: "pharmacy",
  delivery_unresolved: "delivery",
  stock_unavailable: "stock",
  customer_asked_to_wait: "stock",
  alternative_open: "customer",
  customer_considering: "customer",
  price_objection: "customer",
  prescription_incomplete: "customer",
  customer_no_response: "customer"
};
var BUCKET_RANK = { pharmacy: 0, delivery: 1, stock: 2, invoice: 3, customer: 4 };
var PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
var STATE_BY_BUCKET = {
  pharmacy: "action_required_pharmacy",
  delivery: "awaiting_delivery",
  stock: "awaiting_stock",
  invoice: "awaiting_invoice",
  customer: "awaiting_customer"
};
var LOST_WAITING_BUCKET = {
  staff: "pharmacy",
  customer: "customer",
  stock: "stock",
  invoice: "invoice"
};
var LOST_WAITING_ACTION = {
  pharmacy: "respond_to_customer_request",
  delivery: "resolve_delivery_status",
  stock: "contact_customer_when_product_available",
  invoice: null,
  customer: null
};
var TERMINAL_COMMERCIAL = /* @__PURE__ */ new Set([
  "won",
  "closed_order_unproven",
  "lost",
  "no_commercial_opportunity"
]);
function pickOpportunity(opportunities) {
  return opportunities.filter((o) => o.status === "actionable" || o.status === "blocked").slice().sort(
    (a, b) => BUCKET_RANK[REASON_BUCKET[a.reason]] - BUCKET_RANK[REASON_BUCKET[b.reason]] || (a.status === "actionable" ? 0 : 1) - (b.status === "actionable" ? 0 : 1) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.followUpKey.localeCompare(b.followUpKey)
  )[0] ?? null;
}
function deriveCaseOperationalDisposition(input) {
  const { lostOpportunity, followUp, journeyState } = input;
  const opportunity = pickOpportunity(followUp.opportunities);
  const lostBucket = followUp.decision === "review_required" && lostOpportunity.state === "no_commercial_opportunity" ? null : (lostOpportunity.state === "open" || lostOpportunity.state === "recoverable") && lostOpportunity.waitingOn ? LOST_WAITING_BUCKET[lostOpportunity.waitingOn] : journeyState.currentState === "awaiting_invoice" ? "invoice" : null;
  let decision;
  const fromOpportunity = (o) => ({
    bucket: REASON_BUCKET[o.reason],
    opportunity: o,
    reasonCodes: [
      `disposition.follow_up.${o.reason}`,
      ...o.status === "blocked" && o.blocker ? [`disposition.blocked.${o.blocker}`] : []
    ],
    evidenceMessageIds: o.evidenceMessageIds,
    confidence: o.confidence,
    nextBestAction: o.nextBestAction
  });
  if (opportunity && (!lostBucket || BUCKET_RANK[REASON_BUCKET[opportunity.reason]] <= BUCKET_RANK[lostBucket])) {
    decision = fromOpportunity(opportunity);
  } else if (lostBucket) {
    decision = {
      bucket: lostBucket,
      opportunity: null,
      reasonCodes: [`disposition.lost_opportunity.waiting_on_${lostOpportunity.waitingOn ?? "invoice"}`, lostOpportunity.explanation],
      evidenceMessageIds: lostOpportunity.evidenceMessageIds,
      confidence: lostOpportunity.confidence,
      nextBestAction: LOST_WAITING_ACTION[lostBucket]
    };
  } else if (followUp.decision === "review_required") {
    decision = {
      bucket: "unknown",
      opportunity: null,
      reasonCodes: ["disposition.manual_review_pending"],
      evidenceMessageIds: [],
      confidence: lostOpportunity.confidence,
      nextBestAction: null
    };
  } else if (TERMINAL_COMMERCIAL.has(lostOpportunity.state)) {
    decision = {
      bucket: "closed",
      opportunity: null,
      reasonCodes: [`disposition.closed.${lostOpportunity.state}`, lostOpportunity.explanation],
      evidenceMessageIds: lostOpportunity.evidenceMessageIds,
      confidence: lostOpportunity.confidence,
      nextBestAction: null
    };
  } else {
    decision = {
      bucket: "unknown",
      opportunity: null,
      reasonCodes: ["disposition.open_unknown", lostOpportunity.explanation],
      evidenceMessageIds: lostOpportunity.evidenceMessageIds,
      confidence: lostOpportunity.confidence,
      nextBestAction: null
    };
  }
  const state = decision.bucket === "closed" ? "closed" : decision.bucket === "unknown" ? "open_unknown" : STATE_BY_BUCKET[decision.bucket];
  const actionOwner = decision.bucket === "closed" ? "none" : decision.bucket === "unknown" ? "unknown" : decision.bucket;
  const productScoped = decision.opportunity ? [decision.opportunity] : followUp.opportunities.filter((o) => o.status !== "suppressed" && REASON_BUCKET[o.reason] === decision.bucket);
  return {
    version: OPERATIONAL_DISPOSITION_VERSION,
    caseId: input.caseId,
    state,
    waitingOn: actionOwner === "none" || actionOwner === "unknown" ? null : actionOwner,
    actionOwner,
    assignedRole: decision.opportunity?.assignedRole ?? null,
    assignedStaffId: decision.opportunity?.assignedStaffId ?? null,
    assignedStaffName: decision.opportunity?.assignedStaffName ?? null,
    nextBestAction: decision.nextBestAction,
    decisiveFollowUpKey: decision.opportunity?.followUpKey ?? null,
    decisiveFollowUpReason: decision.opportunity?.reason ?? null,
    productKeys: [...new Set(productScoped.map((o) => o.productKey).filter((v) => Boolean(v)))],
    productIds: [...new Set(productScoped.map((o) => o.productId).filter((v) => Boolean(v)))],
    commercialState: lostOpportunity.state,
    reasonCodes: [...new Set(decision.reasonCodes.filter(Boolean))],
    evidenceMessageIds: [...new Set(decision.evidenceMessageIds)],
    confidence: decision.confidence
  };
}

// src/lib/salesIntelligence/productIdentityReviewClosure.ts
function evaluateAuditedProductIdentityClosure(input) {
  if (input.saleProofState !== "proven" || !input.invoiceId || !input.activeItems.length) {
    return { resolved: false, reviewIds: [] };
  }
  const unresolved = input.activeItems.filter((item) => item.resolutionStatus !== "proven" || !item.productId);
  if (!unresolved.length) return { resolved: false, reviewIds: [] };
  const used = /* @__PURE__ */ new Set();
  const accepted = [];
  for (const item of unresolved) {
    const matching = input.reviews.filter(
      (review) => review.sourceId === input.sourceId && review.caseId === input.caseId && review.invoiceId === input.invoiceId && review.basketItemId === item.itemId && review.sourceMessageId === item.sourceMessageId && review.rawPhrase === item.productNameRaw && review.catalogProductId === item.productId && review.catalogProductCode === item.productCode && item.quantity !== null && review.quantity === item.quantity && !used.has(review.reviewId)
    );
    if (matching.length !== 1) return { resolved: false, reviewIds: [] };
    used.add(matching[0].reviewId);
    accepted.push(matching[0].reviewId);
  }
  return { resolved: true, reviewIds: accepted.sort() };
}

// src/lib/salesIntelligence/canonicalCaseBranch.ts
function canonicalCaseBranchFromRecommendation(input) {
  const { recommendation, ownership } = input;
  const reasons = [...recommendation?.reasons ?? []];
  const none = { linkedCaseId: null, linkedInvoiceId: null };
  if (ownership?.department === "customer_service") {
    return { branch: null, decided: false, basis: "customer_service", ...none, reasons };
  }
  if (recommendation?.strength === "conflict") {
    return { branch: null, decided: false, basis: "conflict", ...none, reasons };
  }
  if (recommendation?.strength === "decided" && recommendation.branch) {
    const basis = ownership?.operationalBranch && ownership.branchBasis === "explicit_introduction" ? "explicit_introduction" : ownership?.operationalBranch && ownership.branchBasis === "source" ? "operating_source" : "proven_invoice";
    return {
      branch: recommendation.branch,
      decided: true,
      basis,
      linkedCaseId: null,
      linkedInvoiceId: basis === "proven_invoice" ? input.provenInvoiceId : null,
      reasons
    };
  }
  return { branch: null, decided: false, basis: "unresolved", ...none, reasons };
}
var SERVICE_CASE_TYPES = /* @__PURE__ */ new Set(["follow_up", "complaint"]);
var time = (value) => {
  const t = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(t) ? t : null;
};
function linkSiblingServiceCaseBranches(cases) {
  const result = new Map(cases.map((c) => [c.caseId, c.caseBranch]));
  const saleCases = cases.filter(
    (c) => c.caseBranch.basis === "proven_invoice" && c.caseBranch.decided && c.provenInvoice
  );
  for (const service of cases) {
    if (!SERVICE_CASE_TYPES.has(service.caseType)) continue;
    if (service.department !== "pharmacy") continue;
    if (service.caseBranch.decided || service.caseBranch.basis !== "unresolved") continue;
    if (!saleCases.length) continue;
    const blocked = (reason) => result.set(service.caseId, {
      ...service.caseBranch,
      reasons: [...service.caseBranch.reasons, reason]
    });
    if (saleCases.length > 1) {
      blocked(
        "\u062A\u0648\u062C\u062F \u0623\u0643\u062B\u0631 \u0645\u0646 \u062D\u0627\u0644\u0629 \u0628\u064A\u0639 \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u062B\u0628\u062A\u0629 \u0641\u064A \u0646\u0641\u0633 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629\u061B \u0644\u0627 \u064A\u064F\u0646\u0642\u0644 \u0641\u0631\u0639 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u062A\u0644\u0642\u0627\u0626\u064A\u064B\u0627."
      );
      continue;
    }
    const sale = saleCases[0];
    if (sale.caseId === service.caseId) continue;
    const invoiceBranch = isOperatingBranch(sale.provenInvoice.branch) ? normalizeBranchName(sale.provenInvoice.branch) : null;
    if (!invoiceBranch || invoiceBranch !== sale.caseBranch.branch) {
      blocked("\u0641\u0631\u0639 \u0641\u0627\u062A\u0648\u0631\u0629 \u062D\u0627\u0644\u0629 \u0627\u0644\u0628\u064A\u0639 \u0644\u064A\u0633 \u0641\u0631\u0639 \u062A\u0634\u063A\u064A\u0644 \u0645\u0639\u062A\u0645\u062F\u064B\u0627\u061B \u0644\u0627 \u064A\u064F\u0646\u0642\u0644 \u0641\u0631\u0639.");
      continue;
    }
    if (!service.customerResolved || !sale.customerResolved || !service.customerId || service.customerId !== sale.customerId) {
      blocked("\u0647\u0648\u064A\u0629 \u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645\u0629 \u0623\u0648 \u0645\u062E\u062A\u0644\u0641\u0629 \u0628\u064A\u0646 \u0627\u0644\u062D\u0627\u0644\u062A\u064A\u0646\u061B \u0644\u0627 \u064A\u064F\u0646\u0642\u0644 \u0641\u0631\u0639 \u0627\u0644\u0639\u0645\u0644\u064A\u0629.");
      continue;
    }
    const sharedSession = service.coarseSessionIndexes.some(
      (i) => sale.coarseSessionIndexes.includes(i)
    );
    const serviceStart = time(service.startedAt);
    const saleStart = time(sale.startedAt);
    if (!sharedSession || serviceStart == null || saleStart == null || serviceStart < saleStart) {
      blocked(
        "\u0644\u0627 \u064A\u0648\u062C\u062F \u0627\u0631\u062A\u0628\u0627\u0637 \u0632\u0645\u0646\u064A \u0645\u0628\u0627\u0634\u0631 \u0628\u062D\u0627\u0644\u0629 \u0627\u0644\u0628\u064A\u0639 (\u0644\u064A\u0633\u062A \u0641\u064A \u0646\u0641\u0633 \u062C\u0644\u0633\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0628\u0639\u062F \u0627\u0644\u0637\u0644\u0628)\u061B \u0644\u0627 \u064A\u064F\u0646\u0642\u0644 \u0641\u0631\u0639."
      );
      continue;
    }
    const salePharmacists = new Set(sale.pharmacistOwnerIds);
    const sharedDoctor = service.pharmacistOwnerIds.length > 0 && service.pharmacistOwnerIds.every((id) => salePharmacists.has(id)) && service.ownerIds.every((id) => service.pharmacistOwnerIds.includes(id));
    if (!sharedDoctor) {
      blocked("\u0644\u0627 \u064A\u0648\u062C\u062F \u062F\u0643\u062A\u0648\u0631 \u0645\u0633\u0624\u0648\u0644 \u0645\u062D\u0633\u0648\u0645 \u0645\u0634\u062A\u0631\u0643 \u0628\u064A\u0646 \u062D\u0627\u0644\u0629 \u0627\u0644\u062E\u062F\u0645\u0629 \u0648\u062D\u0627\u0644\u0629 \u0627\u0644\u0628\u064A\u0639\u061B \u0644\u0627 \u064A\u064F\u0646\u0642\u0644 \u0641\u0631\u0639.");
      continue;
    }
    if (service.ownSelectedInvoiceId && service.ownSelectedInvoiceId !== sale.provenInvoice.invoiceId) {
      blocked("\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u062E\u062F\u0645\u0629 \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0631\u0634\u062D\u0629 \u0623\u062E\u0631\u0649\u061B \u062A\u0639\u0627\u0631\u0636 \u064A\u062D\u062A\u0627\u062C \u0645\u0631\u0627\u062C\u0639\u0629.");
      continue;
    }
    const homeBranch = isOperatingBranch(service.suggestedStaffBranch) ? normalizeBranchName(service.suggestedStaffBranch) : null;
    if (homeBranch && homeBranch !== invoiceBranch) {
      blocked(
        `\u0641\u0631\u0639 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 (${homeBranch}) \u064A\u062E\u0627\u0644\u0641 \u0641\u0631\u0639 \u0641\u0627\u062A\u0648\u0631\u0629 \u062D\u0627\u0644\u0629 \u0627\u0644\u0628\u064A\u0639 (${invoiceBranch})\u061B \u064A\u062D\u062A\u0627\u062C \u0645\u0631\u0627\u062C\u0639\u0629.`
      );
      continue;
    }
    result.set(service.caseId, {
      branch: invoiceBranch,
      decided: true,
      basis: "linked_sale_case",
      linkedCaseId: sale.caseId,
      linkedInvoiceId: sale.provenInvoice.invoiceId,
      reasons: [
        ...service.caseBranch.reasons,
        `\u0641\u0631\u0639 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0645\u0646 \u062D\u0627\u0644\u0629 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0645\u0631\u062A\u0628\u0637\u0629: \u0646\u0641\u0633 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0646\u0641\u0633 \u062C\u0644\u0633\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0648\u0646\u0641\u0633 \u0627\u0644\u062F\u0643\u062A\u0648\u0631\u060C \u0648\u0641\u0627\u062A\u0648\u0631\u062A\u0647\u0627 \u0627\u0644\u0645\u062B\u0628\u062A\u0629 \u0627\u0644\u0648\u062D\u064A\u062F\u0629 \u0645\u0646 ${invoiceBranch}. \u0644\u0627 \u064A\u0639\u0646\u064A \u0630\u0644\u0643 \u0631\u0628\u0637 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0623\u0648 \u0627\u0644\u0628\u064A\u0639 \u0628\u0647\u0630\u0647 \u0627\u0644\u062D\u0627\u0644\u0629.`
      ]
    });
  }
  return result;
}

// src/lib/salesIntelligence/salesIntelligencePipeline.ts
function messagesForMessageIds(understanding, messageIds) {
  const ids = new Set(messageIds);
  return understanding.messages.filter((m) => ids.has(m.id));
}
function computeActiveBasketValue(items) {
  let sum = 0;
  let any = false;
  for (const item of items) {
    if (item.lineTotal != null) {
      sum += item.lineTotal;
      any = true;
    }
  }
  return any ? sum : null;
}
function invoiceRowLookupId(row) {
  const value = row.id ?? row.invoice_number ?? row.invoice_no;
  return String(value ?? "").trim();
}
function computeOverallEvidenceLevel(completeness) {
  if (!completeness.conversationAvailable) return "insufficient";
  if (!completeness.basketDetected) {
    return completeness.customerIdentityResolved ? "low" : "insufficient";
  }
  const coreSignals = [
    completeness.customerIdentityResolved,
    completeness.caseSegmentationConfident,
    completeness.finalBasketDetected,
    completeness.announcedTotalAvailable,
    completeness.customerConfirmationDetected,
    completeness.staffConfirmationDetected,
    completeness.invoiceCandidatesAvailable,
    completeness.invoiceAttributed
  ];
  const ratio = coreSignals.filter(Boolean).length / coreSignals.length;
  if (ratio >= 0.85) return "high";
  if (ratio >= 0.55) return "medium";
  if (ratio >= 0.25) return "low";
  return "insufficient";
}
function enrichBasketProductIdentities(itemsByBasketId, productIndex) {
  if (!productIndex) return itemsByBasketId;
  const productsById = new Map(productIndex.catalog.map((product) => [product.productId, product]));
  return Object.fromEntries(
    Object.entries(itemsByBasketId).map(([basketId, items]) => [
      basketId,
      items.map((item) => {
        if (item.resolutionStatus === "contradicted" || item.resolutionStatus === "missing") {
          return item;
        }
        if (item.productId) {
          const product = productsById.get(item.productId);
          return product ? { ...item, productCode: product.productCode, canonicalName: product.canonicalName } : item;
        }
        const resolution = resolveProductMention(item.productNameRaw, productIndex);
        const selected2 = resolution.selected;
        if (!selected2 || !isBasketEligibleProductResolution(selected2)) {
          return item.resolutionStatus === "proven" ? { ...item, resolutionStatus: "partially_proven" } : item;
        }
        return {
          ...item,
          productId: selected2.product.productId,
          productCode: selected2.product.productCode,
          canonicalName: selected2.product.canonicalName,
          // Exact code is canonical proof. Exact canonical name / approved alias remains
          // partially proven even though we can safely carry the canonical id forward. An explicit
          // cross-script seed also retains its weak confidence and is never promoted to proven.
          resolutionStatus: selected2.confidence === "proven" ? "proven" : "partially_proven"
        };
      })
    ])
  );
}
function staffEvidenceForCase(input, scopedMessages) {
  const staffIdBySender = { ...input.staffIdBySender ?? {} };
  const introductionIdsBySender = /* @__PURE__ */ new Map();
  for (const message2 of scopedMessages) {
    const staffId = input.staffIdByIntroductionMessageId?.[message2.id];
    if (!staffId || message2.direction !== "outbound") continue;
    const ids = introductionIdsBySender.get(message2.sender) ?? /* @__PURE__ */ new Set();
    ids.add(staffId);
    introductionIdsBySender.set(message2.sender, ids);
  }
  for (const [sender, staffIds2] of introductionIdsBySender) {
    if (staffIds2.size === 1) staffIdBySender[sender] = [...staffIds2][0];
    else delete staffIdBySender[sender];
  }
  return staffIdBySender;
}
function analyzeOneCase(conversationCase, scopedMessages, input, interaction = null, conversationTimeline = scopedMessages, sourceHasMultipleIntroducedStaff = false) {
  const pipelineWarnings = [];
  const caseStaffIdBySender = staffEvidenceForCase(input, scopedMessages);
  const scopedIntroducedStaffIds = new Set(
    scopedMessages.filter((message2) => message2.direction === "outbound").map((message2) => input.staffIdByIntroductionMessageId?.[message2.id]).filter((id) => Boolean(id))
  );
  const caseHasNamedIntroduction = scopedMessages.some((message2) => Boolean(extractIntroducedStaffName(message2)));
  const sourceStaffFallbackAllowed = !sourceHasMultipleIntroducedStaff && !caseHasNamedIntroduction;
  const caseKnownStaffIds = [
    .../* @__PURE__ */ new Set([
      ...scopedIntroducedStaffIds.size === 1 ? [...scopedIntroducedStaffIds] : sourceStaffFallbackAllowed && scopedIntroducedStaffIds.size === 0 ? input.knownStaffIds ?? [] : [],
      // Multiple or unresolved introductions never inherit a different employee.
      ...Object.values(caseStaffIdBySender)
    ])
  ];
  const {
    baskets,
    itemsByBasketId: rawItemsByBasketId,
    summaryEvents,
    customerConfirmationEvents,
    staffFinalConfirmationEvents
  } = buildCaseBaskets(conversationCase.caseId, scopedMessages, input.productIndex);
  const itemsByBasketId = enrichBasketProductIdentities(rawItemsByBasketId, input.productIndex);
  const activeBasketResolution = resolveActiveBasket(baskets);
  const activeBasket = activeBasketResolution.outcome === "selected" ? activeBasketResolution.basket : null;
  if (activeBasketResolution.outcome === "needs_human_review") {
    pipelineWarnings.push("active_basket_conflict_multiple_non_superseded_versions");
  }
  const commercialConfirmation = deriveCommercialConfirmationState(
    conversationCase.caseId,
    baskets,
    summaryEvents,
    customerConfirmationEvents,
    staffFinalConfirmationEvents
  );
  const hasMeaningfulBasketItems = baskets.some((basket) => (itemsByBasketId[basket.basketId] ?? []).length > 0);
  const activeItems = activeBasket ? itemsByBasketId[activeBasket.basketId] ?? [] : [];
  const complaintAssessment = deriveCanonicalComplaintAssessment({
    caseId: conversationCase.caseId,
    messages: scopedMessages.map((message2) => ({
      id: message2.id,
      role: message2.role,
      text: message2.text,
      meaningful: message2.isMeaningful
    }))
  });
  const customerNeed = deriveCustomerNeedModel({
    caseId: conversationCase.caseId,
    messages: scopedMessages,
    baskets,
    itemsByBasketId,
    activeBasket,
    staffIdBySender: caseStaffIdBySender,
    complaintAssessment,
    productIndex: input.productIndex
  });
  const unavailableDemand = deriveUnavailableDemand({
    conversationCase,
    customerNeed,
    messages: scopedMessages,
    customerIdentityStatus: input.customerIdentityStatus
  });
  const activeBasketValue = computeActiveBasketValue(activeItems);
  const historicalClosure = deriveHistoricalCommercialClosureAssessment(
    conversationCase.caseId,
    scopedMessages,
    commercialConfirmation,
    activeItems,
    activeBasket?.announcedTotal != null
  );
  const applicability = deriveOrderConfirmationProtocolApplicability({
    caseType: conversationCase.caseType,
    commercial: commercialConfirmation,
    hasMeaningfulBasketItems,
    historicalClosure
  });
  const protocolAssessment = { ...assessOrderConfirmationProtocol(commercialConfirmation), applicability };
  const candidateContext = {
    caseId: conversationCase.caseId,
    customerId: conversationCase.customerId,
    customerPhone: conversationCase.customerPhone,
    customerCode: input.customerCodeHint ?? null,
    customerName: input.customerNameHint ?? null,
    branchNameRaw: conversationCase.branchNameRaw,
    caseStartedAt: conversationCase.startedAt,
    caseEndedAt: conversationCase.endedAt
  };
  const invoiceCandidates = input.resolveInvoiceCandidates(candidateContext);
  const invoiceCandidatePoolComplete = invoiceCandidates.candidatePoolComplete !== false;
  const attributionCtx = {
    caseId: conversationCase.caseId,
    customerId: conversationCase.customerId,
    customerPhone: conversationCase.customerPhone,
    customerCode: input.customerCodeHint ?? null,
    customerName: input.customerNameHint ?? null,
    branchNameRaw: conversationCase.branchNameRaw,
    branchEvidenceConflict: conversationCase.ownership?.branchBasis === "conflict",
    // Same rule as candidateContext above — this exact segmented case interval, never coarse
    // whole-thread timestamps.
    caseStartedAt: conversationCase.startedAt,
    caseEndedAt: conversationCase.endedAt,
    commercialConfirmation,
    activeAnnouncedTotal: activeBasket?.announcedTotal ?? null,
    activeBasketValue,
    activeBasketItems: activeItems.map((item) => ({
      productNameRaw: item.productNameRaw,
      productId: item.productId,
      productCode: item.productCode ?? null,
      quantity: item.quantity,
      resolutionStatus: item.resolutionStatus,
      catalogCandidateCount: item.productId ? 0 : unresolvedCatalogCandidates(item.productNameRaw, input.productIndex).length
    })),
    knownStaffIds: caseKnownStaffIds,
    resolveInvoiceStaffIdByName: input.resolveInvoiceStaffIdByName,
    invoiceCandidatePoolComplete,
    legacyMatchedInvoiceId: input.legacyMatchedInvoiceId ?? null,
    legacyMatchedInvoiceNumber: input.legacyMatchedInvoiceNumber ?? null,
    trustedInvoiceId: input.trustedInvoiceId ?? null,
    trustedInvoiceNumber: input.trustedInvoiceNumber ?? null
  };
  const itemEvidenceProvider = input.itemEvidenceProvider ?? unavailableInvoiceItemEvidenceProvider;
  const rawAttribution = deriveSaleAttributionAssessment(
    attributionCtx,
    invoiceCandidates,
    itemEvidenceProvider,
    input.competingSelections ?? []
  );
  const invoiceRow = rawAttribution.selectedInvoiceId ? invoiceCandidates.find((row) => invoiceRowLookupId(row) === rawAttribution.selectedInvoiceId) ?? null : null;
  if (rawAttribution.selectedInvoiceId && !invoiceRow) {
    pipelineWarnings.push("selected_invoice_row_not_found_in_candidate_pool");
  }
  const basketInvoiceMatch = deriveBasketInvoiceMatch({
    caseId: conversationCase.caseId,
    baskets,
    itemsByBasketId,
    attribution: rawAttribution,
    invoiceRow,
    itemEvidenceProvider,
    documentedAdjustments: input.documentedAdjustments,
    invoiceCancelledOrReturned: input.invoiceCancelledOrReturned
  });
  const financialSettlement = deriveFinancialSettlementAssessment({
    caseId: conversationCase.caseId,
    messages: scopedMessages,
    attribution: rawAttribution,
    selectedInvoiceRow: invoiceRow,
    customerIdentityStatus: input.customerIdentityStatus
  });
  const integrityAssessment = deriveSalesIntegrityAssessment({
    caseId: conversationCase.caseId,
    commercialConfirmation,
    protocolAssessment,
    attribution: rawAttribution,
    basketInvoiceMatch,
    invoiceStatusHint: input.invoiceStatusHint ?? null,
    knownStaffIds: caseKnownStaffIds,
    caseEndedAt: conversationCase.endedAt,
    protocolPolicyEffectiveAt: input.protocolPolicyEffectiveAt
  });
  const evidenceCompletenessBase = {
    conversationAvailable: scopedMessages.length > 0,
    customerIdentityResolved: Boolean(conversationCase.customerId) || Boolean(conversationCase.customerPhone),
    caseSegmentationConfident: !conversationCase.needsHumanReview || financialSettlement.status === "settled",
    // A meaningful customer message alone can produce an empty 'draft' CaseBasket record with no
    // items (see buildCaseBaskets's own ongoing-basket-building fallback in caseBasketEngine.ts) —
    // that artifact is not real evidence of commercial intent, so this requires at least one item.
    basketDetected: hasMeaningfulBasketItems,
    finalBasketDetected: activeBasket !== null && activeBasket.status !== "draft",
    announcedTotalAvailable: activeBasket?.announcedTotal != null || financialSettlement.announcedPaymentAmount != null,
    customerConfirmationDetected: commercialConfirmation.customerConfirmed,
    staffConfirmationDetected: commercialConfirmation.staffConfirmed,
    invoiceCandidatesAvailable: invoiceCandidates.length > 0,
    invoiceAttributed: rawAttribution.hasAttributedInvoice,
    invoiceItemsAvailable: basketInvoiceMatch.itemEvidenceReady,
    // Always false today — no fulfillment/delivery evidence source exists yet. A staff message
    // like "جاري الإرسال" is staff INTENT/confirmation (already captured as staffConfirmationDetected
    // via caseBasketEngine's STAFF_FINAL_CONFIRMATION_RX), never actual delivery fulfillment.
    fulfillmentEvidenceAvailable: false
  };
  const evidenceCompleteness = {
    ...evidenceCompletenessBase,
    overallEvidenceLevel: computeOverallEvidenceLevel(evidenceCompletenessBase)
  };
  const unresolvedActiveBasketProductIdentity = activeItems.some(
    (item) => item.resolutionStatus !== "proven" || Boolean(input.productIndex) && !item.productId
  );
  const failureReasons = [];
  if (conversationCase.needsHumanReview && financialSettlement.status !== "settled") failureReasons.push("case_segmentation_uncertain");
  if (!conversationCase.customerId && !conversationCase.customerPhone) failureReasons.push("customer_identity_unresolved");
  if (!evidenceCompleteness.basketDetected) failureReasons.push("basket_not_detected");
  if (unresolvedActiveBasketProductIdentity) {
    failureReasons.push("product_identity_unresolved");
  }
  if (activeItems.some((item) => item.quantity == null)) failureReasons.push("quantity_unknown");
  if (evidenceCompleteness.basketDetected && !commercialConfirmation.summaryPresented) failureReasons.push("final_summary_missing");
  if (evidenceCompleteness.basketDetected && !commercialConfirmation.announcedTotalPresent && financialSettlement.announcedPaymentAmount == null) failureReasons.push("announced_total_missing");
  if (evidenceCompleteness.basketDetected && !commercialConfirmation.customerConfirmed && financialSettlement.status !== "settled" && commercialConfirmation.currentState !== "unknown" && commercialConfirmation.currentState !== "rejected") {
    failureReasons.push("customer_confirmation_uncertain");
  }
  if (commercialConfirmation.currentState === "commercial_confirmation_complete" && invoiceCandidates.length === 0) {
    failureReasons.push("invoice_candidate_missing");
  }
  if (rawAttribution.contradictions.includes("ambiguous_multiple_candidates")) failureReasons.push("invoice_candidates_ambiguous");
  if (rawAttribution.hasAttributedInvoice && !basketInvoiceMatch.itemEvidenceReady) failureReasons.push("invoice_items_unavailable");
  if (commercialConfirmation.staffConfirmed && caseKnownStaffIds.length === 0) failureReasons.push("staff_identity_unresolved");
  if (!conversationCase.endedAt) failureReasons.push("conversation_timestamp_quality_issue");
  const isGenuinelyInformationOnly = conversationCase.caseType === "information_only" && !evidenceCompleteness.basketDetected;
  const rawNeedsHumanReview = conversationCase.needsHumanReview || commercialConfirmation.needsHumanReview || rawAttribution.needsHumanReview || basketInvoiceMatch.needsHumanReview || unresolvedActiveBasketProductIdentity || financialSettlement.needsHumanReview || !isGenuinelyInformationOnly && integrityAssessment.needsHumanReview || activeBasketResolution.outcome === "needs_human_review";
  const rawHumanReviewReasons = Array.from(
    /* @__PURE__ */ new Set([
      ...conversationCase.humanReviewReasons,
      ...commercialConfirmation.humanReviewReasons,
      ...rawAttribution.humanReviewReasons,
      ...basketInvoiceMatch.humanReviewReasons,
      ...unresolvedActiveBasketProductIdentity ? ["product_identity_unresolved"] : [],
      ...financialSettlement.needsHumanReview ? financialSettlement.ruleIds : [],
      ...isGenuinelyInformationOnly ? [] : integrityAssessment.humanReviewReasons,
      ...activeBasketResolution.outcome === "needs_human_review" ? ["active_basket_conflict"] : []
    ])
  );
  const derivedSaleProof = deriveSaleProofState({
    attribution: rawAttribution,
    basketInvoiceMatch,
    integrityAssessment
  });
  const identityStatus = input.customerIdentityStatus;
  const identityBlocked = identityStatus !== void 0 && identityStatus !== "resolved";
  const noncommercialCase = conversationCase.caseType === "follow_up";
  const attributionBlocked = identityBlocked || noncommercialCase;
  const identityReason = `customer_identity_${identityStatus}`;
  const blockedReasons = [
    ...identityBlocked ? [identityReason] : [],
    ...noncommercialCase ? ["noncommercial_followup_not_attributable"] : []
  ];
  const attribution = attributionBlocked ? {
    ...rawAttribution,
    isOfficialForStaffEvaluation: false,
    humanReviewReasons: Array.from(/* @__PURE__ */ new Set([...rawAttribution.humanReviewReasons, ...blockedReasons]))
  } : rawAttribution;
  const saleProof = attributionBlocked && derivedSaleProof.state === "proven" ? {
    ...derivedSaleProof,
    state: identityStatus === "contradicted" ? "contradicted" : "strongly_supported",
    trustedInvoiceId: null,
    contradictions: identityStatus === "contradicted" ? Array.from(/* @__PURE__ */ new Set([...derivedSaleProof.contradictions, "customer_identity_contradicted"])) : derivedSaleProof.contradictions,
    ruleIds: Array.from(/* @__PURE__ */ new Set([
      ...derivedSaleProof.ruleIds,
      ...identityBlocked ? ["sale_proof.customer_identity_not_resolved"] : [],
      ...noncommercialCase ? ["sale_proof.noncommercial_followup_not_attributable"] : []
    ])),
    needsHumanReview: true
  } : derivedSaleProof;
  const reviewReasonsResolvedByProvenInvoice = /* @__PURE__ */ new Set(["no_basket_state_for_case"]);
  const reviewReasonsResolvedByFinancialSettlement = /* @__PURE__ */ new Set([
    "possible_unsegmented_multiple_requests",
    "statistical_invoice_lacks_transactional_corroboration"
  ]);
  const invoiceBackedOrderClosure = commercialConfirmation.currentState === "commercial_confirmation_complete" && attribution.hasAttributedInvoice && attribution.isOfficialForStaffEvaluation && attribution.selectedCandidate?.announcedTotalMatch === "exact" && attribution.contradictions.length === 0 && saleProof.state === "strongly_supported";
  const reviewReasonsResolvedByInvoiceBackedClosure = /* @__PURE__ */ new Set([
    "product_identity_unresolved",
    "customer_need_product_context_ambiguous"
  ]);
  let humanReviewReasons = saleProof.state === "proven" ? rawHumanReviewReasons.filter((reason) => !reviewReasonsResolvedByProvenInvoice.has(reason)) : [...rawHumanReviewReasons];
  if (financialSettlement.status === "settled") {
    humanReviewReasons = humanReviewReasons.filter(
      (reason) => !reviewReasonsResolvedByFinancialSettlement.has(reason)
    );
  }
  if (invoiceBackedOrderClosure) {
    humanReviewReasons = humanReviewReasons.filter(
      (reason) => !reviewReasonsResolvedByInvoiceBackedClosure.has(reason)
    );
  }
  const auditedProductIdentity = evaluateAuditedProductIdentityClosure({
    sourceId: input.conversationId,
    caseId: conversationCase.caseId,
    invoiceId: saleProof.trustedInvoiceId,
    saleProofState: saleProof.state,
    activeItems,
    reviews: input.verifiedProductIdentityReviews ?? []
  });
  if (auditedProductIdentity.resolved) {
    humanReviewReasons = humanReviewReasons.filter((reason) => reason !== "product_identity_unresolved");
  }
  if (identityBlocked && !humanReviewReasons.includes(identityReason)) humanReviewReasons.push(identityReason);
  const unexplainedBooleanReviewFlag = rawNeedsHumanReview && rawHumanReviewReasons.length === 0;
  let needsHumanReview = humanReviewReasons.length > 0 || unexplainedBooleanReviewFlag;
  if (identityBlocked) needsHumanReview = true;
  const salesOutcome = deriveCanonicalSalesOutcome({
    caseId: conversationCase.caseId,
    caseType: conversationCase.caseType,
    commercialConfirmation,
    saleProof,
    financialSettlement,
    invoiceBackedOrderClosure,
    hasMeaningfulBasketItems,
    needsHumanReview
  });
  const operationallySettled = financialSettlement.status === "settled" && salesOutcome.outcome === "order_confirmed_unproven";
  const operationallyInvoiced = invoiceBackedOrderClosure && salesOutcome.outcome === "order_confirmed_unproven";
  const operationallyClosed = operationallySettled || operationallyInvoiced;
  const effectiveConversationCase = operationallyClosed ? { ...conversationCase, status: "invoiced" } : conversationCase;
  const journeyState = deriveCommercialJourneyState({
    caseId: conversationCase.caseId,
    messages: scopedMessages,
    customerNeed,
    commercialConfirmation,
    salesOutcome,
    financialSettlement
  });
  const lostOpportunity = deriveLostOpportunity({
    caseId: conversationCase.caseId,
    messages: scopedMessages,
    customerNeed,
    unavailableDemand,
    commercialConfirmation,
    journeyState,
    salesOutcome
  });
  const followUp = deriveFollowUpOpportunities({
    conversationCase: effectiveConversationCase,
    messages: scopedMessages,
    customerNeed,
    unavailableDemand,
    lostOpportunity,
    salesOutcome,
    customerIdentityStatus: input.customerIdentityStatus,
    staffIdBySender: caseStaffIdBySender,
    conversationTimeline
  });
  const operationalDisposition = deriveCaseOperationalDisposition({
    caseId: conversationCase.caseId,
    lostOpportunity,
    followUp,
    journeyState
  });
  let status;
  if (isGenuinelyInformationOnly) {
    status = "analyzed";
  } else if (needsHumanReview) {
    status = "needs_human_review";
  } else if (salesOutcome.outcome === "sale_proven") {
    status = "analyzed";
  } else if (operationallyClosed) {
    status = "analyzed";
  } else if (evidenceCompleteness.overallEvidenceLevel === "insufficient") {
    status = "insufficient_data";
  } else if (evidenceCompleteness.overallEvidenceLevel === "low" || evidenceCompleteness.overallEvidenceLevel === "medium") {
    status = "partial";
  } else {
    status = "analyzed";
  }
  const customerRequestAssessment = deriveCanonicalCustomerRequestAssessment({
    caseId: conversationCase.caseId,
    customerNeed,
    unavailableDemand,
    salesOutcome,
    lostOpportunity
  });
  const analysis = {
    complaintAssessment,
    customerRequestAssessment,
    caseId: conversationCase.caseId,
    conversationId: input.conversationId,
    conversationCase: effectiveConversationCase,
    customerNeed,
    unavailableDemand,
    basketHistory: baskets,
    itemsByBasketId,
    activeBasket,
    commercialConfirmation,
    protocolAssessment,
    historicalClosure,
    financialSettlement,
    invoiceCandidateIds: invoiceCandidates.map(invoiceRowLookupId),
    attribution,
    basketInvoiceMatch,
    integrityAssessment,
    salesOutcome,
    journeyState,
    lostOpportunity,
    followUp,
    operationalDisposition,
    evidenceCompleteness,
    status,
    pipelineWarnings,
    needsHumanReview,
    humanReviewReasons,
    failureReasons: auditedProductIdentity.resolved ? failureReasons.filter((reason) => reason !== "product_identity_unresolved") : failureReasons,
    managerProductIdentityReviewIds: auditedProductIdentity.reviewIds,
    careFollowUp: deriveCareFollowUpSuggestion(conversationCase, scopedMessages),
    branchRecommendation: recommendCaseBranch({
      ownership: conversationCase.ownership,
      invoiceBranch: attribution.selectedCandidate?.invoiceBranch ?? null,
      invoiceCandidateStrong: attribution.candidateRecommendation?.level === "strong_candidate_requires_approval",
      invoiceAttributionProven: attribution.attributionLevel === "proven" && Boolean(attribution.selectedCandidate?.directInvoiceLink),
      attributionUsedCaseBranch: Boolean(attribution.selectedCandidate?.ruleIds.some((rule) => rule.includes("branch_exact") || rule.includes("branch_alias"))),
      invoiceSellerIsCaseStaff: attribution.selectedCandidate?.staffMatch === "same"
    })
  };
  return {
    ...analysis,
    caseIntelligence: buildCaseIntelligenceView(analysis, {
      messages: scopedMessages,
      interaction,
      customerIdentityStatus: input.customerIdentityStatus,
      customerNameHint: input.customerNameHint ?? null,
      customerCodeHint: input.customerCodeHint ?? null,
      staffIdBySender: caseStaffIdBySender,
      catalogCandidatesFor: (name) => unresolvedCatalogCandidates(name, input.productIndex)
    })
  };
}
function unresolvedCatalogCandidates(name, productIndex) {
  if (!productIndex || !name.trim()) return [];
  const resolution = resolveProductMention(name, productIndex);
  if (resolution.selected && isBasketEligibleProductResolution(resolution.selected) || !resolution.candidates.length) return [];
  const top = resolution.candidates[0].confidence;
  return resolution.candidates.filter((candidate) => candidate.confidence === top).slice(0, 10).map((candidate) => ({
    productId: candidate.product.productId,
    productCode: candidate.product.productCode,
    name: candidate.product.canonicalName
  }));
}
function deriveSegmentedCases(input) {
  const pipelineWarnings = [];
  const cases = [];
  const parsedMessages = parseWhatsAppExport(input.rawWhatsAppExportText, {
    trustedConversationStartedAt: input.trustedConversationStartedAt ?? null
  });
  if (parsedMessages.length === 0) {
    pipelineWarnings.push("raw_text_produced_no_parsed_messages");
    return { sessionsProcessed: 0, cases: [], pipelineWarnings };
  }
  const coarseSessions = splitWhatsAppSessions(parsedMessages, input.sessionSplitGapMinutes ?? 120);
  if (coarseSessions.length === 0) {
    pipelineWarnings.push("no_sessions_derived_from_raw_text");
    return { sessionsProcessed: 0, cases: [], pipelineWarnings };
  }
  const semanticSession = splitWhatsAppSessions(parsedMessages, Number.MAX_SAFE_INTEGER)[0];
  if (!semanticSession) {
    pipelineWarnings.push("no_semantic_session_derived_from_raw_text");
    return { sessionsProcessed: coarseSessions.length, cases: [], pipelineWarnings };
  }
  if (input.knownStaffSenders?.length) {
    semanticSession.outboundStaffNames = Array.from(
      /* @__PURE__ */ new Set([...semanticSession.outboundStaffNames || [], ...input.knownStaffSenders])
    );
  }
  const customerServiceMessageIds = new Set(semanticSession.messages.filter((message2) => {
    const id = input.staffIdByIntroductionMessageId?.[message2.id] || input.staffIdBySender?.[message2.sender];
    return id && input.staffProfilesById?.[id]?.function === "customer_service";
  }).map((message2) => message2.id));
  const understanding = buildConversationUnderstandingV32(semanticSession, { customerServiceMessageIds });
  const rawCases = deriveConversationCases({
    understanding,
    conversationId: input.conversationId,
    sourceCaseIdV22: input.sourceCaseIdV22 ?? null,
    customerIdHint: input.customerIdHint ?? null,
    customerPhoneHint: input.customerPhoneHint ?? null,
    branchIdHint: input.branchIdHint ?? null,
    branchNameRawHint: input.branchNameRawHint ?? null
  });
  const coarseSessionIndexByMessageId = /* @__PURE__ */ new Map();
  coarseSessions.forEach((session, sessionIndex) => {
    session.messages.forEach((message2) => coarseSessionIndexByMessageId.set(message2.id, sessionIndex));
  });
  const localInteractionCountBySession = /* @__PURE__ */ new Map();
  let crossedCoarseBoundary = false;
  understanding.interactions.forEach((interaction, index) => {
    const rawCase = rawCases[index];
    const coarseSessionIndexes = Array.from(
      new Set(
        interaction.messageIds.map((messageId2) => coarseSessionIndexByMessageId.get(messageId2)).filter((value) => typeof value === "number")
      )
    ).sort((a, b) => a - b);
    const anchorSessionIndex = coarseSessionIndexes[0] ?? 0;
    const localInteractionIndex = localInteractionCountBySession.get(anchorSessionIndex) ?? 0;
    localInteractionCountBySession.set(anchorSessionIndex, localInteractionIndex + 1);
    if (coarseSessionIndexes.length > 1) crossedCoarseBoundary = true;
    const rawConversationCase = coarseSessions.length > 1 ? {
      ...rawCase,
      caseId: `${input.conversationId}:interaction:${localInteractionIndex}:session:${anchorSessionIndex}`
    } : rawCase;
    const scopedMessages = messagesForMessageIds(understanding, interaction.messageIds);
    const ownership = deriveCaseOwnershipContext({
      messages: scopedMessages,
      sourceBranch: input.branchNameRawHint,
      staffIdBySender: input.staffIdBySender,
      staffIdByIntroductionMessageId: input.staffIdByIntroductionMessageId,
      staffProfilesById: input.staffProfilesById
    });
    const conversationCase = {
      ...rawConversationCase,
      branchNameRaw: ownership.operationalBranch,
      branchId: ownership.branchBasis === "source" ? rawConversationCase.branchId : null,
      ownership,
      needsHumanReview: rawConversationCase.needsHumanReview || ownership.blockers.some((b) => ["case_branch_evidence_conflict", "multiple_staff_functions_require_review", "multiple_staff_owners_require_review"].includes(b)),
      humanReviewReasons: [.../* @__PURE__ */ new Set([...rawConversationCase.humanReviewReasons, ...ownership.blockers.filter((b) => ["case_branch_evidence_conflict", "multiple_staff_functions_require_review", "multiple_staff_owners_require_review"].includes(b))])]
    };
    cases.push({ conversationCase, scopedMessages, conversationTimeline: understanding.messages, interaction, coarseSessionIndexes });
  });
  if (crossedCoarseBoundary) {
    pipelineWarnings.push("semantic_interaction_crossed_coarse_session_boundary");
  }
  return { sessionsProcessed: coarseSessions.length, cases, pipelineWarnings };
}
function segmentationInputFromPipelineInput(input) {
  return {
    conversationId: input.conversationId,
    rawWhatsAppExportText: input.rawWhatsAppExportText,
    trustedConversationStartedAt: input.trustedConversationStartedAt ?? null,
    sourceCaseIdV22: input.sourceCaseIdV22 ?? null,
    customerIdHint: input.customerIdHint ?? null,
    customerPhoneHint: input.customerPhoneHint ?? null,
    branchIdHint: input.branchIdHint ?? null,
    branchNameRawHint: input.branchNameRawHint ?? null,
    sessionSplitGapMinutes: input.sessionSplitGapMinutes,
    knownStaffSenders: Object.keys(input.staffIdBySender ?? {}),
    staffIdBySender: input.staffIdBySender,
    staffIdByIntroductionMessageId: input.staffIdByIntroductionMessageId,
    staffProfilesById: input.staffProfilesById
  };
}
function deriveCasesOnly(input) {
  const result = deriveSegmentedCases(input);
  return {
    sessionsProcessed: result.sessionsProcessed,
    cases: result.cases.map((c) => c.conversationCase),
    pipelineWarnings: result.pipelineWarnings
  };
}
function runSalesIntelligencePipeline(input) {
  const segmented = deriveSegmentedCases(segmentationInputFromPipelineInput(input));
  const namedIntroductions = new Set(
    (segmented.cases[0]?.conversationTimeline ?? []).map((message2) => extractIntroducedStaffName(message2)).filter((name) => Boolean(name)).map((name) => name.trim().toLocaleLowerCase("ar"))
  );
  const sourceHasMultipleIntroducedStaff = namedIntroductions.size > 1;
  const perCase = segmented.cases.map(
    ({ conversationCase, scopedMessages, conversationTimeline, interaction }) => analyzeOneCase(conversationCase, scopedMessages, input, interaction, conversationTimeline, sourceHasMultipleIntroducedStaff)
  );
  const caseAnalyses = withCanonicalCaseBranches(perCase, segmented.cases, input.customerIdentityStatus);
  return {
    conversationId: input.conversationId,
    sessionsProcessed: segmented.sessionsProcessed,
    caseAnalyses,
    pipelineWarnings: segmented.pipelineWarnings
  };
}
function withCanonicalCaseBranches(analyses, segmentedCases, customerIdentityStatus) {
  const sessionsByCaseId = new Map(
    segmentedCases.map((c) => [c.conversationCase.caseId, c.coarseSessionIndexes ?? []])
  );
  const linkInputs = analyses.map((analysis) => {
    const ownership = analysis.conversationCase.ownership;
    const provenDirect = analysis.attribution.attributionLevel === "proven" && Boolean(analysis.attribution.selectedCandidate?.directInvoiceLink) && Boolean(analysis.attribution.selectedInvoiceId);
    const caseBranch = canonicalCaseBranchFromRecommendation({
      recommendation: analysis.branchRecommendation,
      ownership,
      provenInvoiceId: provenDirect ? analysis.attribution.selectedInvoiceId : null
    });
    return {
      caseId: analysis.caseId,
      caseType: analysis.conversationCase.caseType,
      department: ownership?.department ?? null,
      customerId: analysis.conversationCase.customerId,
      customerResolved: customerIdentityStatus === "resolved" && Boolean(analysis.conversationCase.customerId),
      startedAt: analysis.conversationCase.startedAt,
      endedAt: analysis.conversationCase.endedAt,
      coarseSessionIndexes: sessionsByCaseId.get(analysis.caseId) ?? [],
      pharmacistOwnerIds: (ownership?.owners ?? []).filter((o) => o.function === "pharmacist").map((o) => o.staffId),
      ownerIds: (ownership?.owners ?? []).map((o) => o.staffId),
      suggestedStaffBranch: ownership?.suggestedStaffBranch ?? null,
      ownSelectedInvoiceId: analysis.attribution.selectedInvoiceId ?? null,
      provenInvoice: provenDirect && caseBranch.basis === "proven_invoice" ? {
        invoiceId: String(analysis.attribution.selectedInvoiceId),
        branch: analysis.attribution.selectedCandidate?.invoiceBranch ?? null
      } : null,
      caseBranch
    };
  });
  const branches = linkSiblingServiceCaseBranches(linkInputs);
  return analyses.map((analysis) => {
    const caseBranch = branches.get(analysis.caseId);
    return {
      ...analysis,
      caseBranch,
      caseIntelligence: analysis.caseIntelligence ? { ...analysis.caseIntelligence, branch: { ...analysis.caseIntelligence.branch, caseBranch } } : analysis.caseIntelligence
    };
  });
}

// src/lib/customers/canonicalCustomerIdentityResolver.ts
var EVIDENCE_CONFIDENCE = {
  customer_id: 1,
  customer_code: 0.99,
  contact_phone: 0.97,
  mentioned_phone: 0.9,
  historical_link: 0.95
};
function uniq(values) {
  return Array.from(new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean)));
}
function validPhones(values) {
  return uniq(values.map((value) => normalizeEgyptianCustomerPhone(value))).filter(
    (phone) => isValidEgyptianCustomerMobile(phone)
  );
}
function canonicalId(id, candidates) {
  const row = candidates.byId.get(id);
  const alias = candidates.aliasToCanonical.get(id);
  if (alias) return alias;
  if (!row || row.isDuplicate) return null;
  return row.id;
}
function matchIds(kind, value, rows, candidates) {
  const ids = uniq(rows.map((row) => canonicalId(row.id, candidates)));
  return {
    kind,
    value,
    customerIds: ids,
    result: ids.length === 1 ? "match" : ids.length > 1 ? "ambiguous" : "none"
  };
}
function resolveCanonicalCustomerIdentity(evidence, candidates) {
  const rows = [...candidates.byId.values()];
  const results = [];
  if (evidence.customerId && isCustomerIdentityUuid(evidence.customerId)) {
    results.push(
      matchIds(
        "customer_id",
        evidence.customerId,
        rows.filter((row) => row.id === evidence.customerId),
        candidates
      )
    );
  }
  const codes = uniq(evidence.customerCodes.map((code) => normalizeDawaaCustomerCode(code)));
  for (const code of codes) {
    results.push(
      matchIds(
        "customer_code",
        code,
        rows.filter((row) => row.customerCode === code),
        candidates
      )
    );
  }
  const phoneKind = evidence.contactPhones.length ? "contact_phone" : "mentioned_phone";
  const phones = evidence.contactPhones.length ? evidence.contactPhones : evidence.mentionedPhones;
  for (const phone of phones) {
    results.push(
      matchIds(
        phoneKind,
        phone,
        rows.filter((row) => row.phones.includes(phone)),
        candidates
      )
    );
  }
  if (evidence.trustedHistoricalCustomerId && isCustomerIdentityUuid(evidence.trustedHistoricalCustomerId)) {
    results.push(
      matchIds(
        "historical_link",
        evidence.trustedHistoricalCustomerId,
        rows.filter((row) => row.id === evidence.trustedHistoricalCustomerId),
        candidates
      )
    );
  }
  const contactPhone = evidence.contactPhones[0] ?? null;
  const unresolvedBase = (status, reason, candidateIds) => ({
    status,
    customerId: null,
    customerCode: codes.length === 1 ? codes[0] : null,
    normalizedPhone: contactPhone,
    customerName: evidence.displayName ?? null,
    branch: null,
    resolvedBy: null,
    reason,
    confidence: 0,
    evidence: results,
    candidates: candidateIds.map((id) => {
      const row = candidates.byId.get(id);
      return { id, customerCode: row?.customerCode ?? null, name: row?.name ?? null };
    })
  });
  if (codes.length > 1) {
    return unresolvedBase(
      "contradicted",
      `customer_code_conflict:${codes.join("|")}`,
      uniq(results.flatMap((r) => r.customerIds))
    );
  }
  const matched = results.filter((row) => row.result === "match");
  const matchedIds = uniq(matched.flatMap((row) => row.customerIds));
  if (matchedIds.length > 1) {
    return unresolvedBase(
      "contradicted",
      `identity_evidence_conflict:${matched.map((row) => `${row.kind}=${row.customerIds[0]}`).join("|")}`,
      matchedIds
    );
  }
  if (matchedIds.length === 1) {
    const id = matchedIds[0];
    const conflicting = results.find(
      (row2) => row2.result === "ambiguous" && !row2.customerIds.includes(id)
    );
    if (conflicting) {
      return unresolvedBase(
        "contradicted",
        `${conflicting.kind}_points_to_other_customers:${conflicting.value}`,
        uniq([id, ...conflicting.customerIds])
      );
    }
    const by = matched[0];
    const row = candidates.byId.get(id);
    return {
      status: "resolved",
      customerId: id,
      customerCode: row?.customerCode ?? null,
      normalizedPhone: row?.phones[0] ?? null,
      customerName: row?.name ?? null,
      branch: row?.branch ?? null,
      resolvedBy: by.kind,
      reason: `unique_${by.kind}_match`,
      confidence: EVIDENCE_CONFIDENCE[by.kind],
      evidence: results,
      candidates: [{ id, customerCode: row?.customerCode ?? null, name: row?.name ?? null }]
    };
  }
  const ambiguous = results.filter((row) => row.result === "ambiguous");
  if (ambiguous.length) {
    return unresolvedBase(
      "ambiguous",
      `identity_ambiguous:${ambiguous.map((row) => `${row.kind}=${row.value}`).join("|")}`,
      uniq(ambiguous.flatMap((row) => row.customerIds))
    );
  }
  return unresolvedBase(
    "unresolved",
    results.length ? "no_matching_customer" : "no_identity_evidence",
    []
  );
}
var CHUNK = 40;
var CUSTOMER_COLUMNS = "id,customer_code,effective_customer_code,code,name,display_name,customer_name,branch,effective_branch,is_duplicate,normalized_phone,phone,customer_phone,mobile,whatsapp_phone,whatsapp,phone_alt";
function toCandidate(row) {
  return {
    id: String(row.id),
    customerCode: normalizeDawaaCustomerCode(row.effective_customer_code) || normalizeDawaaCustomerCode(row.customer_code) || normalizeDawaaCustomerCode(row.code) || null,
    phones: validPhones([
      row.normalized_phone,
      row.phone,
      row.customer_phone,
      row.mobile,
      row.whatsapp_phone,
      row.whatsapp,
      row.phone_alt
    ]),
    name: String(row.display_name || row.name || row.customer_name || "").trim() || null,
    branch: String(row.effective_branch || row.branch || "").trim() || null,
    isDuplicate: Boolean(row.is_duplicate)
  };
}
function chunks(values) {
  const out = [];
  for (let index = 0; index < values.length; index += CHUNK)
    out.push(values.slice(index, index + CHUNK));
  return out;
}
async function loadCustomerIdentityCandidates(client, evidences) {
  const ids = uniq(
    evidences.flatMap((e) => [e.customerId, e.trustedHistoricalCustomerId]).filter((id) => isCustomerIdentityUuid(id))
  );
  const codes = uniq(
    evidences.flatMap((e) => e.customerCodes.map((code) => normalizeDawaaCustomerCode(code)))
  );
  const phones = uniq(evidences.flatMap((e) => [...e.contactPhones, ...e.mentionedPhones]));
  const byId = /* @__PURE__ */ new Map();
  const add = (rows) => {
    for (const row of rows || []) byId.set(String(row.id), toCandidate(row));
  };
  const run = async (label, query) => {
    const { data, error } = await query;
    if (error) throw new Error(`customer_identity_${label}_lookup_failed: ${error.message}`);
    add(data);
  };
  for (const chunk of chunks(ids)) {
    await run("id", client.from("customers").select(CUSTOMER_COLUMNS).in("id", chunk));
  }
  for (const chunk of chunks(codes)) {
    const list = chunk.join(",");
    await run(
      "code",
      client.from("customers").select(CUSTOMER_COLUMNS).or(`effective_customer_code.in.(${list}),customer_code.in.(${list}),code.in.(${list})`).limit(500)
    );
  }
  for (const chunk of chunks(phones)) {
    const list = chunk.join(",");
    await run(
      "phone",
      client.from("customers").select(CUSTOMER_COLUMNS).or(
        [
          "normalized_phone",
          "phone",
          "customer_phone",
          "mobile",
          "whatsapp_phone",
          "whatsapp",
          "phone_alt"
        ].map((column) => `${column}.in.(${list})`).join(",")
      ).limit(500)
    );
  }
  const aliasToCanonical = /* @__PURE__ */ new Map();
  const duplicateIds = [...byId.values()].filter((row) => row.isDuplicate).map((row) => row.id);
  for (const chunk of chunks(duplicateIds)) {
    const { data, error } = await client.from("customer_aliases").select("alias_customer_id,canonical_customer_id").in("alias_customer_id", chunk);
    if (error) throw new Error(`customer_identity_alias_lookup_failed: ${error.message}`);
    for (const row of data || []) {
      if (row.alias_customer_id && row.canonical_customer_id) {
        aliasToCanonical.set(String(row.alias_customer_id), String(row.canonical_customer_id));
      }
    }
  }
  const missingCanonical = uniq([...aliasToCanonical.values()]).filter((id) => !byId.has(id));
  for (const chunk of chunks(missingCanonical)) {
    await run("alias_canonical", client.from("customers").select(CUSTOMER_COLUMNS).in("id", chunk));
  }
  return { byId, aliasToCanonical };
}
async function resolveCanonicalCustomerIdentities(client, evidences) {
  const candidates = await loadCustomerIdentityCandidates(client, evidences);
  return evidences.map((evidence) => resolveCanonicalCustomerIdentity(evidence, candidates));
}

// src/lib/readModels/staffDirectoryReadModel.ts
function text(value) {
  return String(value ?? "").trim();
}
function read(row, keys, fallback = null) {
  for (const key of keys) {
    const value = row[key];
    if (value !== void 0 && value !== null && value !== "") return value;
  }
  return fallback;
}
function identityFromRow(row, idKeys, nameKeys, source) {
  return {
    id: text(read(row, idKeys, "")) || null,
    name: text(read(row, nameKeys, "")) || null,
    branch: normalizeBranchName(read(row, ["branch", "branch_name"], null)) || null,
    role: text(read(row, ["role", "staff_role", "job_title"], "")) || null,
    type: text(read(row, ["type"], "")) || null,
    username: text(read(row, ["username"], "")) || null,
    status: text(read(row, ["status"], "")) || null,
    active: read(row, ["active"], true) !== false && read(row, ["is_active"], true) !== false && read(row, ["can_login"], true) !== false,
    source
  };
}
function uniqueBaseIdentities(rows) {
  const byId = /* @__PURE__ */ new Map();
  const withoutId = /* @__PURE__ */ new Map();
  for (const row of rows) {
    if (row.id) {
      const existing = byId.get(row.id);
      if (!existing || existing.source !== "staff" && row.source === "staff") byId.set(row.id, row);
      continue;
    }
    const key = `${row.name || ""}|${row.branch || ""}|${row.role || ""}|${row.username || ""}`;
    if (!withoutId.has(key)) withoutId.set(key, row);
  }
  return [...byId.values(), ...withoutId.values()];
}
async function loadStaffDirectoryFrom(client, options = {}) {
  const [staffResult, accountResult, aliasResult] = await Promise.all([
    client.from("staff").select("id,name,username,branch,role,type,status,active,is_active").limit(800),
    client.rpc("get_staff_accounts_directory"),
    client.from("staff_identity_aliases").select("staff_id,alias_name,normalized_alias,active,confidence,priority").eq("active", true).limit(2e3)
  ]);
  if (options.requireComplete) {
    const failed = [
      ["staff", staffResult.error],
      ["accounts", accountResult.error],
      ["aliases", aliasResult.error]
    ].filter(([, error]) => Boolean(error));
    if (failed.length) {
      throw new Error(`\u062A\u0639\u0630\u0631 \u062A\u062D\u0645\u064A\u0644 \u062F\u0644\u064A\u0644 \u0627\u0644\u0645\u0648\u0638\u0641\u064A\u0646 (staff_directory_incomplete: ${failed.map(([source]) => source).join(",")})`);
    }
    if ((staffResult.data?.length ?? 0) >= 800 || (aliasResult.data?.length ?? 0) >= 2e3) {
      throw new Error("staff_directory_incomplete: read_limit_reached");
    }
  }
  if (staffResult.error && accountResult.error) {
    throw new Error(
      `\u062A\u0639\u0630\u0631 \u062A\u062D\u0645\u064A\u0644 \u062F\u0644\u064A\u0644 \u0627\u0644\u0645\u0648\u0638\u0641\u064A\u0646: ${staffResult.error.message}; ${accountResult.error.message}`
    );
  }
  const staffRows = staffResult.error ? [] : (staffResult.data ?? []).map((row) => identityFromRow(row, ["id"], ["name"], "staff"));
  const accountRows = accountResult.error ? [] : (accountResult.data ?? []).map(
    (row) => identityFromRow(row, ["staff_id"], ["staff_name", "name"], "staff_account")
  );
  const baseRows = options.requireComplete ? staffRows : uniqueBaseIdentities([...staffRows, ...accountRows]);
  const byId = new Map(baseRows.filter((row) => row.id).map((row) => [row.id, row]));
  const accountEvidence = options.requireComplete && !accountResult.error ? (accountResult.data ?? []).flatMap((raw) => {
    const row = identityFromRow(raw, ["staff_id"], ["staff_name", "name"], "staff_account");
    const base = byId.get(row.id || "");
    if (!base || !row.active || !base.active) return [];
    return [{ ...row, branch: base.branch, accountId: text(raw.account_id || raw.id) || null }];
  }) : [];
  const aliases = aliasResult.error ? [] : (aliasResult.data ?? []).flatMap((alias) => {
    const base = byId.get(text(alias.staff_id));
    const aliasName = text(alias.alias_name);
    if (!aliasName) return [];
    if (!options.requireComplete && (!base || base.active === false)) return [];
    return [{
      ...base || { id: text(alias.staff_id) || null, branch: null, role: null, username: null, status: null, active: false },
      name: aliasName,
      normalizedAlias: text(alias.normalized_alias) || null,
      source: "alias"
    }];
  });
  return [...baseRows, ...accountEvidence, ...aliases];
}

// src/lib/core/permissionSystem.ts
var PERMISSION_CATEGORIES = [
  {
    key: "dashboard",
    label: "\u0644\u0648\u062D\u0629 \u0627\u0644\u062A\u062D\u0643\u0645",
    permissions: [
      { key: "view_dashboard", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0644\u0648\u062D\u0629 \u0627\u0644\u062A\u062D\u0643\u0645" },
      { key: "view_dashboard_stats", label: "\u0625\u062D\u0635\u0627\u0626\u064A\u0627\u062A \u0644\u0648\u062D\u0629 \u0627\u0644\u062A\u062D\u0643\u0645" },
      { key: "view_executive_dashboard", label: "\u0644\u0648\u062D\u0629 \u0627\u0644\u062A\u062D\u0643\u0645 \u0627\u0644\u062A\u0646\u0641\u064A\u0630\u064A\u0629" },
      { key: "view_branch_dashboard", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0644\u0648\u062D\u0629 \u0627\u0644\u0641\u0631\u0639 \u0627\u0644\u062A\u0646\u0641\u064A\u0630\u064A\u0629" },
      { key: "view_alerts", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u062A\u0646\u0628\u064A\u0647\u0627\u062A" },
      { key: "manage_alerts", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u062A\u0646\u0628\u064A\u0647\u0627\u062A", sensitive: true }
    ]
  },
  {
    key: "shift_performance",
    label: "\u062A\u0642\u064A\u064A\u0645 \u0627\u0644\u0634\u064A\u0641\u062A\u0627\u062A",
    permissions: [
      { key: "view_shift_performance", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u062A\u0642\u064A\u064A\u0645 \u0627\u0644\u0634\u064A\u0641\u062A\u0627\u062A" },
      { key: "create_shift_evaluation", label: "\u0625\u0646\u0634\u0627\u0621 \u062A\u0642\u064A\u064A\u0645 \u0634\u064A\u0641\u062A" },
      { key: "edit_shift_evaluation", label: "\u062A\u0639\u062F\u064A\u0644 \u062A\u0642\u064A\u064A\u0645 \u0634\u064A\u0641\u062A" },
      { key: "delete_shift_evaluation", label: "\u062D\u0630\u0641 \u062A\u0642\u064A\u064A\u0645 \u0634\u064A\u0641\u062A", sensitive: true },
      { key: "approve_shift_evaluation", label: "\u0627\u0639\u062A\u0645\u0627\u062F \u062A\u0642\u064A\u064A\u0645 \u0634\u064A\u0641\u062A", sensitive: true }
    ]
  },
  {
    key: "doctor",
    label: "\u0644\u0648\u062D\u0629 \u0627\u0644\u0635\u064A\u062F\u0644\u0627\u0646\u064A",
    permissions: [
      { key: "view_doctor_dashboard", label: "\u0644\u0648\u062D\u0629 \u0627\u0644\u0635\u064A\u062F\u0644\u0627\u0646\u064A" },
      { key: "view_own_performance", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0623\u062F\u0627\u0621\u0647 \u0627\u0644\u0634\u062E\u0635\u064A" },
      { key: "view_all_doctors_performance", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0623\u062F\u0627\u0621 \u0643\u0644 \u0627\u0644\u0635\u064A\u0627\u062F\u0644\u0629" },
      { key: "view_branch_comparison", label: "\u0645\u0642\u0627\u0631\u0646\u0629 \u0627\u0644\u0641\u0631\u0648\u0639" }
    ]
  },
  {
    key: "customers",
    label: "\u0627\u0644\u0639\u0645\u0644\u0627\u0621",
    permissions: [
      { key: "view_customers", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621" },
      { key: "view_customer_details", label: "\u062A\u0641\u0627\u0635\u064A\u0644 \u0627\u0644\u0639\u0645\u064A\u0644" },
      { key: "create_customer", label: "\u0625\u0636\u0627\u0641\u0629 \u0639\u0645\u064A\u0644" },
      { key: "edit_customer", label: "\u062A\u0639\u062F\u064A\u0644 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0639\u0645\u064A\u0644" },
      { key: "delete_customer", label: "\u062D\u0630\u0641 \u0639\u0645\u064A\u0644", sensitive: true },
      { key: "export_customers", label: "\u062A\u0635\u062F\u064A\u0631 \u0627\u0644\u0639\u0645\u0644\u0627\u0621" },
      { key: "import_customers", label: "\u0627\u0633\u062A\u064A\u0631\u0627\u062F \u0627\u0644\u0639\u0645\u0644\u0627\u0621", sensitive: true },
      { key: "view_customer_360", label: "\u0645\u0644\u0641 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u0643\u0627\u0645\u0644 360\xB0" }
    ]
  },
  {
    key: "customer_service",
    label: "\u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0648\u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0627\u062A",
    permissions: [
      { key: "view_customer_service", label: "\u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621" },
      { key: "create_followup", label: "\u0625\u0646\u0634\u0627\u0621 \u0645\u062A\u0627\u0628\u0639\u0629" },
      { key: "edit_followup", label: "\u062A\u0639\u062F\u064A\u0644 \u0645\u062A\u0627\u0628\u0639\u0629" },
      { key: "close_followup", label: "\u0625\u063A\u0644\u0627\u0642 \u0645\u062A\u0627\u0628\u0639\u0629" },
      { key: "assign_followup", label: "\u0625\u0633\u0646\u0627\u062F \u0645\u062A\u0627\u0628\u0639\u0629 \u0644\u0645\u0648\u0638\u0641", sensitive: true },
      { key: "whatsapp_customer", label: "\u0648\u0627\u062A\u0633\u0627\u0628 \u0645\u0639 \u0627\u0644\u0639\u0645\u064A\u0644" },
      { key: "customer_welcome_messages_view", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u0631\u0633\u0627\u0626\u0644 \u0627\u0644\u062A\u0631\u062D\u064A\u0628\u064A\u0629" },
      { key: "customer_welcome_messages_create", label: "\u062A\u0633\u062C\u064A\u0644 \u0631\u0633\u0627\u0644\u0629 \u062A\u0631\u062D\u064A\u0628\u064A\u0629" },
      { key: "customer_welcome_messages_update", label: "\u062A\u062D\u062F\u064A\u062B \u062D\u0627\u0644\u0629 \u0631\u0633\u0627\u0644\u0629 \u062A\u0631\u062D\u064A\u0628\u064A\u0629", sensitive: true },
      { key: "customer_service_daily_tasks", label: "\u0645\u0647\u0627\u0645 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0627\u0644\u064A\u0648\u0645\u064A\u0629 (\u0627\u0644\u0634\u064A\u062A)" },
      { key: "customer_service_daily_tasks_manage", label: "\u0625\u062F\u0627\u0631\u0629 \u0645\u0647\u0627\u0645 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0627\u0644\u064A\u0648\u0645\u064A\u0629 \u0648\u0627\u0644\u0641\u0631\u064A\u0642", sensitive: true },
      { key: "view_customer_requests", label: "\u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621" },
      { key: "manage_customer_requests", label: "\u0625\u062F\u0627\u0631\u0629 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621" },
      { key: "view_customer_incubation", label: "\u062D\u0636\u0627\u0646\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621" },
      { key: "manage_customer_incubation", label: "\u0625\u062F\u0627\u0631\u0629 \u062D\u0636\u0627\u0646\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621", sensitive: true },
      { key: "view_crm", label: "\u0645\u0631\u0643\u0632 CRM" }
    ]
  },
  {
    key: "loyalty",
    label: "\u0627\u0644\u0648\u0644\u0627\u0621 \u0648\u0627\u0644\u0643\u0627\u0634\u0628\u0627\u0643",
    permissions: [
      { key: "view_cashback", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u0643\u0627\u0634\u0628\u0627\u0643" },
      { key: "manage_cashback", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0643\u0627\u0634\u0628\u0627\u0643", sensitive: true },
      { key: "view_loyalty_tiers", label: "\u0645\u0633\u062A\u0648\u064A\u0627\u062A \u0627\u0644\u0648\u0644\u0627\u0621" },
      { key: "manage_loyalty_tiers", label: "\u0625\u062F\u0627\u0631\u0629 \u0645\u0633\u062A\u0648\u064A\u0627\u062A \u0627\u0644\u0648\u0644\u0627\u0621", sensitive: true }
    ]
  },
  {
    key: "team",
    label: "\u0627\u0644\u0641\u0631\u064A\u0642 \u0648\u0627\u0644\u0645\u0648\u0638\u0641\u0648\u0646",
    permissions: [
      { key: "view_team", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u0641\u0631\u064A\u0642" },
      { key: "view_staff_details", label: "\u062A\u0641\u0627\u0635\u064A\u0644 \u0627\u0644\u0645\u0648\u0638\u0641 \u0627\u0644\u0643\u0627\u0645\u0644\u0629" },
      { key: "employee_operating_system_view", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0645\u0647\u0627\u0645 \u0627\u0644\u0641\u0631\u064A\u0642 \u0627\u0644\u064A\u0648\u0645\u064A\u0629" },
      { key: "employee_operating_system_manage", label: "\u0625\u062F\u0627\u0631\u0629 \u0645\u0647\u0627\u0645 \u0627\u0644\u0641\u0631\u064A\u0642 \u0627\u0644\u064A\u0648\u0645\u064A\u0629", sensitive: true },
      { key: "create_team_member", label: "\u0625\u0636\u0627\u0641\u0629 \u0645\u0648\u0638\u0641", sensitive: true },
      { key: "edit_team_member", label: "\u062A\u0639\u062F\u064A\u0644 \u0628\u064A\u0627\u0646\u0627\u062A \u0645\u0648\u0638\u0641", sensitive: true },
      { key: "disable_team_member", label: "\u062A\u0639\u0637\u064A\u0644 \u062D\u0633\u0627\u0628 \u0645\u0648\u0638\u0641", sensitive: true }
    ]
  },
  {
    key: "schedule",
    label: "\u0627\u0644\u062C\u062F\u0627\u0648\u0644 \u0648\u0627\u0644\u062D\u0636\u0648\u0631",
    permissions: [
      { key: "view_schedule", label: "\u0627\u0644\u062C\u062F\u0648\u0644 \u0627\u0644\u0623\u0633\u0628\u0648\u0639\u064A" },
      { key: "manage_schedule", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u062C\u062F\u0648\u0644", sensitive: true },
      { key: "view_attendance_leaves", label: "\u0627\u0644\u062D\u0636\u0648\u0631 \u0648\u0627\u0644\u0625\u062C\u0627\u0632\u0627\u062A" },
      { key: "create_leave_request", label: "\u0637\u0644\u0628 \u0625\u062C\u0627\u0632\u0629 / \u0625\u0630\u0646" },
      { key: "record_attendance", label: "\u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062D\u0636\u0648\u0631" },
      { key: "approve_leave_request", label: "\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u0625\u062C\u0627\u0632\u0627\u062A", sensitive: true },
      { key: "manage_time_off", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0625\u0630\u0648\u0646\u0627\u062A \u0648\u0627\u0644\u0625\u062C\u0627\u0632\u0627\u062A", sensitive: true }
    ]
  },
  {
    key: "points",
    label: "\u0627\u0644\u0646\u0642\u0627\u0637 \u0648\u0627\u0644\u0645\u0643\u0627\u0641\u0622\u062A",
    permissions: [
      { key: "view_points", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u0646\u0642\u0627\u0637" },
      { key: "manage_points", label: "\u0625\u0636\u0627\u0641\u0629 \u0646\u0642\u0627\u0637" },
      { key: "approve_points", label: "\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u0646\u0642\u0627\u0637", sensitive: true },
      { key: "create_reward", label: "\u0625\u0636\u0627\u0641\u0629 \u0645\u0643\u0627\u0641\u0623\u0629" },
      { key: "create_deduction", label: "\u0625\u0636\u0627\u0641\u0629 \u062E\u0635\u0645", sensitive: true },
      { key: "edit_points_transaction", label: "\u062A\u0639\u062F\u064A\u0644 \u0645\u0639\u0627\u0645\u0644\u0629 \u0646\u0642\u0627\u0637", sensitive: true },
      { key: "export_points_report", label: "\u062A\u0635\u062F\u064A\u0631 \u062A\u0642\u0631\u064A\u0631 \u0627\u0644\u0646\u0642\u0627\u0637" },
      { key: "view_salary_calculator", label: "\u062D\u0627\u0633\u0628\u0629 \u0627\u0644\u0631\u0627\u062A\u0628" },
      { key: "manage_payroll", label: "\u0625\u062F\u0627\u0631\u0629 \u0643\u0634\u0648\u0641 \u0627\u0644\u0631\u0648\u0627\u062A\u0628", sensitive: true }
    ]
  },
  {
    key: "reviews",
    label: "\u062A\u0642\u064A\u064A\u0645 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0627\u062A",
    permissions: [
      { key: "view_reviews", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u062A\u0642\u064A\u064A\u0645\u0627\u062A" },
      { key: "add_reviews", label: "\u0625\u0636\u0627\u0641\u0629 \u062A\u0642\u064A\u064A\u0645" },
      { key: "edit_reviews", label: "\u062A\u0639\u062F\u064A\u0644 \u062A\u0642\u064A\u064A\u0645", sensitive: true },
      { key: "delete_reviews", label: "\u062D\u0630\u0641 \u062A\u0642\u064A\u064A\u0645", sensitive: true },
      { key: "approve_reviews", label: "\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u0642\u064A\u064A\u0645\u0627\u062A", sensitive: true },
      { key: "manage_whatsapp_capture", label: "\u0627\u0644\u062A\u0642\u0627\u0637 \u0645\u062D\u0627\u062F\u062B\u0627\u062A \u0648\u0627\u062A\u0633\u0627\u0628 \u0648\u0645\u0631\u0627\u062C\u0639\u0629 \u062D\u0627\u0644\u0627\u062A \u0630\u0643\u0627\u0621 \u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A", sensitive: true }
    ]
  },
  {
    key: "medicines",
    label: "\u0627\u0644\u0623\u062F\u0648\u064A\u0629 \u0648\u0627\u0644\u0645\u062E\u0632\u0648\u0646",
    permissions: [
      { key: "view_medicines", label: "\u0627\u0644\u0623\u062F\u0648\u064A\u0629" },
      { key: "manage_medicines", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0623\u062F\u0648\u064A\u0629", sensitive: true },
      { key: "view_stagnant_medicines", label: "\u0627\u0644\u0623\u062F\u0648\u064A\u0629 \u0627\u0644\u0631\u0627\u0643\u062F\u0629" },
      { key: "manage_stagnant_medicines", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0623\u062F\u0648\u064A\u0629 \u0627\u0644\u0631\u0627\u0643\u062F\u0629" },
      { key: "view_incentive_medicines", label: "\u0623\u062F\u0648\u064A\u0629 \u0627\u0644\u062D\u0648\u0627\u0641\u0632" },
      { key: "manage_incentive_medicines", label: "\u0625\u062F\u0627\u0631\u0629 \u0623\u062F\u0648\u064A\u0629 \u0627\u0644\u062D\u0648\u0627\u0641\u0632", sensitive: true },
      { key: "view_inventory", label: "\u0627\u0644\u0645\u062E\u0632\u0648\u0646" },
      { key: "manage_inventory", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0645\u062E\u0632\u0648\u0646", sensitive: true },
      { key: "view_shortages", label: "\u0627\u0644\u0646\u0648\u0627\u0642\u0635" },
      { key: "manage_shortages", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0646\u0648\u0627\u0642\u0635" },
      { key: "view_expiry_tracker", label: "\u062A\u062A\u0628\u0639 \u0627\u0646\u062A\u0647\u0627\u0621 \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0629" }
    ]
  },
  {
    key: "delivery",
    label: "\u0627\u0644\u062A\u0648\u0635\u064A\u0644",
    permissions: [
      { key: "view_delivery", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u062A\u0648\u0635\u064A\u0644" },
      { key: "manage_delivery", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u062A\u0648\u0635\u064A\u0644" },
      { key: "view_delivery_reports", label: "\u062A\u0642\u0627\u0631\u064A\u0631 \u0627\u0644\u062A\u0648\u0635\u064A\u0644" },
      { key: "approve_delivery_deduction", label: "\u0627\u0639\u062A\u0645\u0627\u062F \u062E\u0635\u0645 \u0627\u0644\u062A\u0648\u0635\u064A\u0644", sensitive: true }
    ]
  },
  {
    key: "analytics",
    label: "\u0627\u0644\u062A\u062D\u0644\u064A\u0644\u0627\u062A \u0648\u0627\u0644\u062A\u0642\u0627\u0631\u064A\u0631",
    permissions: [
      { key: "view_analytics", label: "\u0627\u0644\u062A\u062D\u0644\u064A\u0644\u0627\u062A" },
      { key: "view_analytics_sales", label: "\u062A\u062D\u0644\u064A\u0644\u0627\u062A \u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A" },
      { key: "view_sales_reports", label: "\u062A\u0642\u0627\u0631\u064A\u0631 \u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A" },
      { key: "export_sales_reports", label: "\u062A\u0635\u062F\u064A\u0631 \u062A\u0642\u0627\u0631\u064A\u0631 \u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A" },
      { key: "view_invoices", label: "\u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631" },
      { key: "view_invoice_import", label: "\u0648\u0627\u062C\u0647\u0629 \u0627\u0633\u062A\u064A\u0631\u0627\u062F \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631" },
      { key: "import_sales_invoices", label: "\u0627\u0633\u062A\u064A\u0631\u0627\u062F \u0641\u0648\u0627\u062A\u064A\u0631 \u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A", sensitive: true }
    ]
  },
  {
    key: "operations",
    label: "\u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A \u0627\u0644\u062A\u0634\u063A\u064A\u0644\u064A\u0629",
    permissions: [
      { key: "view_operations", label: "\u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A" },
      { key: "manage_operations", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A", sensitive: true },
      { key: "view_supplies", label: "\u0627\u0644\u0645\u0633\u062A\u0644\u0632\u0645\u0627\u062A" },
      { key: "manage_supplies", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0645\u0633\u062A\u0644\u0632\u0645\u0627\u062A" },
      { key: "view_procurement_workspace", label: "\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0645\u0634\u062A\u0631\u064A\u0627\u062A \u0648\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0648\u0631\u062F\u064A\u0646", sensitive: true },
      { key: "manage_procurement_operations", label: "\u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062A\u0648\u0631\u064A\u062F \u0648\u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645 \u0648\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0637\u0644\u0628\u0627\u062A \u0648\u0627\u0644\u0625\u0643\u0633\u0628\u064A\u0631", sensitive: true },
      { key: "view_purchases", label: "\u0627\u0644\u0645\u0634\u062A\u0631\u064A\u0627\u062A" },
      { key: "manage_purchases", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0645\u0634\u062A\u0631\u064A\u0627\u062A", sensitive: true },
      { key: "view_branch_inspection", label: "\u062A\u0641\u062A\u064A\u0634 \u0627\u0644\u0641\u0631\u0639" },
      { key: "manage_branch_inspection", label: "\u0625\u062F\u0627\u0631\u0629 \u062A\u0641\u062A\u064A\u0634 \u0627\u0644\u0641\u0631\u0639" }
    ]
  },
  {
    key: "incentives",
    label: "\u0627\u0644\u062D\u0648\u0627\u0641\u0632 \u0648\u0627\u0644\u0645\u0643\u0627\u0641\u0622\u062A \u0627\u0644\u062F\u0648\u0631\u064A\u0629",
    permissions: [
      { key: "view_incentives", label: "\u0627\u0644\u062D\u0648\u0627\u0641\u0632" },
      { key: "manage_incentives", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u062D\u0648\u0627\u0641\u0632", sensitive: true },
      { key: "view_quarterly_incentives", label: "\u0627\u0644\u062D\u0648\u0627\u0641\u0632 \u0627\u0644\u0631\u0628\u0639 \u0633\u0646\u0648\u064A\u0629" },
      { key: "manage_quarterly_incentives", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u062D\u0648\u0627\u0641\u0632 \u0627\u0644\u0631\u0628\u0639 \u0633\u0646\u0648\u064A\u0629", sensitive: true },
      { key: "view_penalty_management", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u062C\u0632\u0627\u0621\u0627\u062A" },
      { key: "manage_penalty_management", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u062C\u0632\u0627\u0621\u0627\u062A \u0648\u0627\u0644\u0645\u0643\u0627\u0641\u0622\u062A", sensitive: true }
    ]
  },
  {
    key: "activity",
    label: "\u0633\u062C\u0644 \u0627\u0644\u0623\u0646\u0634\u0637\u0629",
    permissions: [
      { key: "view_activity_log", label: "\u0633\u062C\u0644 \u0627\u0644\u0623\u0646\u0634\u0637\u0629" },
      { key: "view_activity_logs", label: "\u0643\u0644 \u0633\u062C\u0644\u0627\u062A \u0627\u0644\u0623\u0646\u0634\u0637\u0629" },
      { key: "export_activity_logs", label: "\u062A\u0635\u062F\u064A\u0631 \u0633\u062C\u0644 \u0627\u0644\u0623\u0646\u0634\u0637\u0629" },
      { key: "view_diagnostics", label: "\u062A\u0634\u062E\u064A\u0635 \u0627\u0644\u0646\u0638\u0627\u0645", sensitive: true },
      { key: "manage_evaluation_rules", label: "\u0625\u062F\u0627\u0631\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u062A\u0642\u064A\u064A\u0645 \u0648\u0627\u0644\u062D\u0648\u0627\u0641\u0632", sensitive: true }
    ]
  },
  {
    key: "accounts",
    label: "\u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A \u0648\u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0627\u062A",
    permissions: [
      { key: "view_staff_accounts", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A" },
      { key: "manage_staff_accounts", label: "\u0625\u062F\u0627\u0631\u0629 \u062D\u0633\u0627\u0628\u0627\u062A \u0627\u0644\u0645\u0648\u0638\u0641\u064A\u0646", sensitive: true },
      { key: "view_roles_permissions", label: "\u0645\u0634\u0627\u0647\u062F\u0629 \u0627\u0644\u0623\u062F\u0648\u0627\u0631 \u0648\u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0627\u062A" },
      { key: "manage_permissions", label: "\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0627\u062A", sensitive: true },
      { key: "manage_roles", label: "\u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0623\u062F\u0648\u0627\u0631", sensitive: true }
    ]
  },
  {
    key: "settings",
    label: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0648\u0627\u0644\u0646\u0638\u0627\u0645",
    permissions: [
      { key: "view_settings", label: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A" },
      { key: "manage_settings", label: "\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A", sensitive: true },
      { key: "view_data_health", label: "\u0635\u062D\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A" },
      { key: "manage_data_health", label: "\u0625\u062F\u0627\u0631\u0629 \u0635\u062D\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A", sensitive: true }
    ]
  }
];
var ALL_PERMISSION_KEYS = PERMISSION_CATEGORIES.flatMap(
  (cat) => cat.permissions.map((p) => p.key)
);
var PERMISSION_MAP = Object.fromEntries(
  PERMISSION_CATEGORIES.flatMap((cat) => cat.permissions.map((p) => [p.key, p]))
);
var DR_WAEL_FINGERPRINTS_PATH = "/dr-wael-fingerprints";
var DR_WAEL_SHOKRY_REPORTS_PATH = "/dr-wael-shokry-reports";
var DR_WAEL_ACCOUNT = "e1454077-98eb-4f54-8fa8-2e4094991435";
var BRANCH_SHIFT_PATH = "/branch-shift";
var BRANCH_SHIFT_ACCOUNTS = {
  "b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a01": "\u0641\u0631\u0639 \u0634\u0643\u0631\u064A",
  "b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a02": "\u0641\u0631\u0639 \u0627\u0644\u0634\u0627\u0645\u064A"
};
var ACCOUNT_ROUTE_ACCOUNTS = {
  [BRANCH_SHIFT_PATH]: ["748fad73-5aab-4e61-bfd6-8be299af8aa9", ...Object.keys(BRANCH_SHIFT_ACCOUNTS)],
  [DR_WAEL_FINGERPRINTS_PATH]: ["748fad73-5aab-4e61-bfd6-8be299af8aa9", DR_WAEL_ACCOUNT],
  [DR_WAEL_SHOKRY_REPORTS_PATH]: ["748fad73-5aab-4e61-bfd6-8be299af8aa9", DR_WAEL_ACCOUNT]
};
var ACCOUNT_ROUTE_ONLY = {
  "3ce8b0bd-6bc2-4d33-948d-9bb55933e650": ["/procurement"],
  ...Object.fromEntries(Object.keys(BRANCH_SHIFT_ACCOUNTS).map((id) => [id, [BRANCH_SHIFT_PATH]])),
  [DR_WAEL_ACCOUNT]: ["/", DR_WAEL_FINGERPRINTS_PATH, DR_WAEL_SHOKRY_REPORTS_PATH]
};
var ACCOUNT_DASHBOARD_BRANCH = {
  [DR_WAEL_ACCOUNT]: "\u0641\u0631\u0639 \u0634\u0643\u0631\u064A"
};

// src/lib/security/userDataScope.ts
function normalizeArabicName(value) {
  return String(value ?? "").replace(/[\u064B-\u065F\u0640]/g, "").replace(/[\u0623\u0625\u0622]/g, "\u0627").replace(/\u0649/g, "\u064A").replace(/\u0629/g, "\u0647").replace(/^(?:\s*(?:الدكتور|دكتور(?:ه|ة)?)(?=\s|[./]|$)[./]?\s*|\s*د(?:[./]\s*|\s+))+/i, "").replace(/[.,،;:()[\]{}_\-/\\|]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

// src/lib/staff/staffIdentityResolver.ts
var PHARMACIST_ROLE_PATTERN = /صيدلاني|pharmacist|دكتور|doctor/i;
function normalizeStaffName(name) {
  if (!name) return "";
  return normalizeArabicName(String(name).trim());
}
function normalizeDoctorName(value) {
  return normalizeStaffName(String(value ?? ""));
}
function normalizeIdentifier(value) {
  return String(value ?? "").trim();
}
function normalizedBranch(value) {
  const raw = normalizeIdentifier(value);
  return normalizeBranchName(raw) || raw;
}
function isStaffRowActive(row) {
  if (row.active === false || row.is_active === false) return false;
  const status = normalizeIdentifier(row.status).toLowerCase();
  return !status || status === "active" || status === "\u0646\u0634\u0637";
}
function isPrimaryPharmacistRow(row) {
  if (!isStaffRowActive(row)) return false;
  const role = normalizeIdentifier(row.role);
  return !role || PHARMACIST_ROLE_PATTERN.test(role);
}
function staffRowId(row) {
  return normalizeIdentifier(row.staff_id || row.id);
}
function staffRowDisplayName(row) {
  return normalizeIdentifier(row.name || row.staff_name || row.username);
}
function makeEntry(row) {
  const staffId = staffRowId(row);
  if (!staffId) return null;
  const displayName = staffRowDisplayName(row);
  return {
    staffId,
    displayName,
    normalizedName: normalizeDoctorName(displayName),
    branch: normalizedBranch(row.branch),
    username: normalizeIdentifier(row.username),
    role: normalizeIdentifier(row.role),
    isPrimary: isPrimaryPharmacistRow(row)
  };
}
function uniqueByStaffId(rows) {
  const seen = /* @__PURE__ */ new Set();
  return rows.filter((row) => {
    const id = staffRowId(row);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
function staffDirectoryRowsFromIdentities(rows) {
  return rows.map((row) => ({
    id: row.id,
    staff_id: row.id,
    name: row.name,
    staff_name: row.name,
    username: row.username,
    branch: row.branch,
    role: row.role,
    status: row.status,
    active: row.active,
    is_active: row.active,
    source: row.source,
    normalizedAlias: row.normalizedAlias
  }));
}
function buildStaffIdentityMap(staffRows) {
  const map = /* @__PURE__ */ new Map();
  const activeRows = staffRows.filter(isStaffRowActive);
  for (const row of activeRows) {
    const entry = makeEntry(row);
    if (!entry) continue;
    map.set(`id:${entry.staffId}`, entry);
    if (entry.username) map.set(`username:${entry.username.toLowerCase()}`, entry);
  }
  const names = /* @__PURE__ */ new Map();
  for (const row of activeRows) {
    const key = normalizeDoctorName(staffRowDisplayName(row));
    if (!key) continue;
    names.set(key, [...names.get(key) || [], row]);
  }
  for (const [name, candidates] of names) {
    const unique2 = uniqueByStaffId(candidates);
    if (unique2.length !== 1) continue;
    const entry = makeEntry(unique2[0]);
    if (entry) map.set(`name:${name}`, entry);
  }
  return map;
}

// src/lib/salesIntelligence/pharmacyProducts/canonicalProduct.ts
var ARABIC_CHAR_RX = /[ء-ي]/;
var LATIN_CHAR_RX = /[A-Za-z]/;
function splitScriptName(name) {
  const hasArabic = ARABIC_CHAR_RX.test(name);
  const hasLatin = LATIN_CHAR_RX.test(name);
  if (hasArabic && !hasLatin) return { arabicName: name, englishName: null };
  if (hasLatin && !hasArabic) return { arabicName: null, englishName: name };
  return { arabicName: null, englishName: null };
}
function buildCanonicalProduct(row, normalizedNameCounts, normalizeFn) {
  const { arabicName, englishName } = splitScriptName(row.name);
  const normalizedFromName = normalizeFn(row.name);
  const normalizedFromColumn = normalizeFn(row.normalized_name);
  const normalizedNames = Array.from(new Set([normalizedFromName.normalized, normalizedFromColumn.normalized].filter(Boolean)));
  const price = row.price === null ? null : Number(row.price);
  const collisionCount = normalizedNameCounts.get(normalizedFromColumn.normalized) ?? 1;
  return {
    productId: row.id,
    productCode: row.product_code,
    barcode: null,
    canonicalName: row.name,
    arabicName,
    englishName,
    normalizedNames,
    strengths: normalizedFromName.strengths,
    dosageForms: normalizedFromName.dosageForms,
    packSizes: normalizedFromName.packSizes,
    category: row.category,
    manufacturer: null,
    price: price !== null && Number.isFinite(price) ? price : null,
    sourceTable: row.source,
    qualityFlags: {
      hasNormalizedNameCollision: collisionCount > 1,
      missingStrength: normalizedFromName.strengths.length === 0,
      missingDosageForm: normalizedFromName.dosageForms.length === 0,
      missingAnyQuantitySignal: !/[0-9]/.test(normalizedFromName.normalized)
    }
  };
}
function countNormalizedNames(rows) {
  const counts = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const key = row.normalized_name.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

// src/lib/salesIntelligence/pharmacyProductCatalogRepository.ts
var PRODUCT_CATALOG_TTL_MS = 10 * 60 * 1e3;
var catalogCache = /* @__PURE__ */ new WeakMap();
async function fetchAllProductRows(supabaseClient) {
  const rows = [];
  const pageSize = 1e3;
  let from = 0;
  for (; ; ) {
    const { data, error } = await supabaseClient.from("products").select("id,name,product_code,normalized_name,category,price,source").order("id", { ascending: true }).range(from, from + pageSize - 1);
    if (error) throw error;
    const page = (data ?? []).filter((row) => row?.id && row?.name && row?.product_code).map((row) => ({
      id: String(row.id),
      name: String(row.name),
      product_code: String(row.product_code),
      normalized_name: String(row.normalized_name ?? row.name),
      category: row.category == null ? null : String(row.category),
      price: row.price,
      source: String(row.source ?? "products")
    }));
    rows.push(...page);
    if ((data ?? []).length < pageSize) break;
    from += pageSize;
  }
  return rows;
}
async function fetchPharmacyProductIndex(supabaseClient, options = {}) {
  const cacheable = Boolean(supabaseClient) && typeof supabaseClient === "object";
  const cached = cacheable ? catalogCache.get(supabaseClient) : void 0;
  if (!options.forceRefresh && cached && Date.now() - cached.loadedAt < PRODUCT_CATALOG_TTL_MS) {
    return cached.promise;
  }
  const promise = (async () => {
    const rows = await fetchAllProductRows(supabaseClient);
    const counts = countNormalizedNames(rows);
    const catalog = rows.map(
      (row) => buildCanonicalProduct(row, counts, normalizePharmacyText)
    );
    return buildPharmacyProductIndex(catalog);
  })();
  if (cacheable) catalogCache.set(supabaseClient, { promise, loadedAt: Date.now() });
  try {
    return await promise;
  } catch (error) {
    if (cacheable && catalogCache.get(supabaseClient)?.promise === promise) {
      catalogCache.delete(supabaseClient);
    }
    throw error;
  }
}

// src/lib/staff/staffRoleCapabilities.ts
function token(value) {
  return String(value || "").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}
var CUSTOMER_SERVICE_TEAM_LABELS = ["team dawaa alpha", "\u0641\u0631\u064A\u0642 \u062F\u0648\u0627\u0621 \u0623\u0644\u0641\u0627", "\u0641\u0631\u064A\u0642 \u062F\u0648\u0627\u0621 \u0627\u0644\u0641\u0627"];
function isCustomerServiceTeamLabel(value) {
  return CUSTOMER_SERVICE_TEAM_LABELS.includes(token(value)) || canonicalStaffRole(value) === "customer_service";
}
function canonicalStaffRole(value) {
  const role = token(value);
  if (!role) return "other";
  if (["\u0635\u064A\u062F\u0644\u0627\u0646\u064A", "\u0635\u064A\u062F\u0644\u064A", "\u062F\u0643\u062A\u0648\u0631", "doctor", "pharmacist"].includes(role)) return "doctor";
  if (["\u0645\u0633\u0627\u0639\u062F", "\u0645\u0633\u0627\u0639\u062F \u0635\u064A\u062F\u0644\u064A", "assistant", "pharmacy assistant"].includes(role)) return "assistant";
  if (role === "inventory assistant" || role.includes("\u0645\u0633\u0627\u0639\u062F \u0645\u062E\u0632\u0646") || role.includes("\u0645\u0633\u0627\u0639\u062F \u062C\u0631\u062F") || role.includes("\u0645\u0633\u0627\u0639\u062F \u0645\u062E\u0632\u0648\u0646")) return "inventory_assistant";
  if (role.includes("\u0646\u0638\u0627\u0641") || ["cleaning", "cleaner", "cleaning supervisor"].includes(role)) return "cleaning";
  if (["\u062A\u0648\u0635\u064A\u0644", "\u062F\u0644\u064A\u0641\u0631\u064A", "\u0645\u0646\u062F\u0648\u0628 \u062A\u0648\u0635\u064A\u0644", "delivery", "delivery rider", "delivery driver", "rider"].includes(role)) return "delivery";
  if (["\u062E\u062F\u0645\u0629 \u0639\u0645\u0644\u0627\u0621", "\u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621", "\u0645\u0633\u0624\u0648\u0644 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621", "\u0645\u0633\u0626\u0648\u0644 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621", "\u0645\u0633\u0624\u0648\u0644\u0629 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621", "customer service"].includes(role)) return "customer_service";
  if (["\u0645\u062F\u064A\u0631 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621", "\u0645\u062F\u064A\u0631\u0629 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621", "customer service manager"].includes(role)) return "customer_service_manager";
  if (["\u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0634\u064A\u0641\u062A", "\u0645\u0633\u0626\u0648\u0644 \u0627\u0644\u0634\u064A\u0641\u062A", "\u0645\u0633\u0626\u0648\u0644\u0629 \u0627\u0644\u0634\u064A\u0641\u062A", "shift supervisor"].includes(role) || /^(shift supervisor) (morning|evening)$/.test(role) || /^(مسؤول|مسئول|مسئولة|مشرف|مشرفة) شيفت (صباحي|مسائي)$/.test(role)) return "shift_supervisor";
  if (["\u0645\u062F\u064A\u0631 \u0641\u0631\u0639", "\u0645\u062F\u064A\u0631\u0629 \u0641\u0631\u0639", "branch manager"].includes(role) || /^branch manager (shamy|shokry)$/.test(role)) return "branch_manager";
  if (["\u0645\u062F\u064A\u0631 \u0627\u0644\u0641\u0631\u0648\u0639", "\u0645\u062F\u064A\u0631\u0629 \u0627\u0644\u0641\u0631\u0648\u0639", "branches manager"].includes(role)) return "branches_manager";
  if (role.includes("\u0645\u0634\u062A\u0631\u064A\u0627\u062A") || ["purchasing", "purchasing manager"].includes(role)) return "purchasing";
  if (["\u0645\u062F\u064A\u0631 \u062A\u0646\u0641\u064A\u0630\u064A", "\u0645\u062F\u064A\u0631 \u0639\u0627\u0645", "executive manager", "general manager"].includes(role)) return "executive";
  if (["admin", "\u0623\u062F\u0645\u0646", "owner"].includes(role)) return "admin";
  return "other";
}

// src/lib/salesIntelligence/runtimeContext.ts
function buildSalesIntelligenceRuntimeContext(input) {
  const rows = staffDirectoryRowsFromIdentities(input.staffDirectory);
  const staffIdentityMap = buildStaffIdentityMap(rows);
  const activeIds = new Set([...staffIdentityMap.values()].map((entry) => entry.staffId));
  const staffLikeNames = new Set(
    rows.filter((row) => activeIds.has(String(row.staff_id || row.id || ""))).map((row) => normalizeDoctorName(row.name || row.staff_name || "")).filter(Boolean)
  );
  const profileOf = (row) => {
    const role = canonicalStaffRole(row.role);
    const service = isCustomerServiceTeamLabel(row.type) || isCustomerServiceTeamLabel(row.role) || role === "customer_service_manager";
    return {
      staffId: row.id,
      name: row.name || "",
      homeBranch: row.branch,
      function: service ? "customer_service" : role === "doctor" ? "pharmacist" : "other"
    };
  };
  const staffProfilesById = {};
  for (const row of input.staffDirectory.filter((r) => r.source !== "alias" && r.active && r.id)) {
    if (staffProfilesById[row.id] && row.source !== "staff") continue;
    staffProfilesById[row.id] = profileOf(row);
  }
  const staffNamesById = {};
  const confirmableStaffProfilesById = {};
  for (const row of input.staffDirectory) {
    if (row.source !== "staff" || !row.id || !row.name) continue;
    staffNamesById[row.id] = row.name;
    confirmableStaffProfilesById[row.id] = profileOf(row);
  }
  return {
    staffIdentityMap,
    staffLikeNames,
    staffProfilesById,
    staffNamesById,
    confirmableStaffProfilesById,
    productIndex: input.productIndex
  };
}
function greetingNameTokens(value) {
  return String(value || "").trim().replace(/[أإآ]/g, "\u0627").replace(/ة/g, "\u0647").replace(/ى/g, "\u064A").replace(/^(?:الدكتور(?=\s)|دكتوره?(?=\s)|د\s*[/.]|د(?=\s))\s*/u, "").split(/\s+/).filter(Boolean);
}
function managerConfirmedIntroStaffId(introducedName, managerConfirmedStaffId, staffNamesById) {
  if (!managerConfirmedStaffId || !staffNamesById) return null;
  const directoryName = staffNamesById[managerConfirmedStaffId];
  if (!directoryName) return null;
  const greeting = greetingNameTokens(introducedName);
  const owner = new Set(greetingNameTokens(directoryName));
  return greeting.length > 0 && greeting.every((token2) => owner.has(token2)) ? managerConfirmedStaffId : null;
}
function resolveCanonicalStaffIdByName(name, staffIdentityMap) {
  const normalized = normalizeDoctorName(name);
  return normalized ? staffIdentityMap.get(`name:${normalized}`)?.staffId ?? null : null;
}
async function loadSalesIntelligenceRuntimeContext(client) {
  const [staffDirectory, productIndex] = await Promise.all([
    loadStaffDirectoryFrom(client, { requireComplete: true }),
    fetchPharmacyProductIndex(client)
  ]);
  return buildSalesIntelligenceRuntimeContext({ staffDirectory, productIndex });
}
function resolveConversationStaffIdentity(conversation, context) {
  const { staffIdentityMap, staffLikeNames } = context;
  if (!staffIdentityMap.size || !conversation.rawWhatsAppExportText) {
    return { staffIdBySender: {}, staffIdByIntroductionMessageId: {} };
  }
  const messages = parseWhatsAppExport(conversation.rawWhatsAppExportText, {
    trustedConversationStartedAt: conversation.trustedConversationStartedAt ?? null
  }).filter((message2) => message2.direction !== "system" && message2.kind !== "system");
  const staffIdByIntroductionMessageId = {};
  for (const message2 of messages) {
    const introducedName = extractIntroducedStaffName(message2);
    if (!introducedName) continue;
    const staffId = resolveCanonicalStaffIdByName(introducedName, staffIdentityMap) ?? managerConfirmedIntroStaffId(introducedName, conversation.managerConfirmedStaffId, context.staffNamesById);
    if (staffId) staffIdByIntroductionMessageId[message2.id] = staffId;
  }
  const customerName = normalizeDoctorName(conversation.customerNameHint ?? "");
  const directionBySender = /* @__PURE__ */ new Map();
  for (const message2 of messages) {
    const sender = String(message2.sender ?? "").trim();
    if (!sender) continue;
    const directions = directionBySender.get(sender) ?? /* @__PURE__ */ new Set();
    directions.add(message2.direction);
    directionBySender.set(sender, directions);
  }
  const resolved = /* @__PURE__ */ new Map();
  for (const sender of directionBySender.keys()) {
    const normalized = normalizeDoctorName(sender);
    if (!normalized || customerName && normalized === customerName) continue;
    const entry = staffIdentityMap.get(`name:${normalized}`);
    if (entry?.staffId) resolved.set(sender, entry.staffId);
  }
  const inboundSenders = [...directionBySender.entries()].filter(([, directions]) => directions.has("inbound")).map(([sender]) => sender);
  const customerRemains = inboundSenders.some((sender) => {
    const normalized = normalizeDoctorName(sender);
    if (customerName && normalized === customerName) return true;
    return !resolved.has(sender) && !staffLikeNames.has(normalized);
  });
  const staffIdBySender = {};
  for (const [sender, staffId] of resolved) {
    const isInbound = directionBySender.get(sender)?.has("inbound") ?? false;
    if (isInbound && !customerRemains) continue;
    staffIdBySender[sender] = staffId;
  }
  return { staffIdBySender, staffIdByIntroductionMessageId };
}
async function prepareSalesIntelligenceConversations(client, conversations, context) {
  const evidences = conversations.map((conversation) => {
    const phone = normalizeEgyptianCustomerPhone(conversation.customerPhoneHint ?? "");
    const code = normalizeDawaaCustomerCode(conversation.customerCodeHint);
    return {
      customerId: conversation.customerIdHint ?? null,
      customerCodes: code ? [code] : [],
      contactPhones: isValidEgyptianCustomerMobile(phone) ? [phone] : [],
      mentionedPhones: [],
      displayName: conversation.customerNameHint ?? null
    };
  });
  const identities = await resolveCanonicalCustomerIdentities(client, evidences);
  return conversations.map((conversation, index) => {
    const identity = identities[index];
    const resolved = identity.status === "resolved";
    const staffIdentity = resolveConversationStaffIdentity(conversation, context);
    return {
      ...conversation,
      customerIdHint: resolved ? identity.customerId : null,
      customerPhoneHint: resolved ? identity.normalizedPhone ?? conversation.customerPhoneHint ?? null : conversation.customerPhoneHint ?? null,
      customerIdentityStatus: identity.status,
      staffIdBySender: staffIdentity.staffIdBySender,
      staffIdByIntroductionMessageId: staffIdentity.staffIdByIntroductionMessageId
    };
  });
}
function profilesWithConfirmedDoctor(conversation, context) {
  const confirmed = conversation.managerConfirmedStaffId;
  if (!confirmed || context.staffProfilesById?.[confirmed]) return context.staffProfilesById;
  if (!Object.values(conversation.staffIdByIntroductionMessageId).includes(confirmed)) return context.staffProfilesById;
  const profile = context.confirmableStaffProfilesById?.[confirmed];
  return profile ? { ...context.staffProfilesById || {}, [confirmed]: profile } : context.staffProfilesById;
}
function pipelineBaseInputFor(conversation, context) {
  return {
    conversationId: conversation.conversationId,
    rawWhatsAppExportText: conversation.rawWhatsAppExportText,
    trustedConversationStartedAt: conversation.trustedConversationStartedAt ?? null,
    sourceCaseIdV22: conversation.sourceCaseIdV22 ?? null,
    customerIdHint: conversation.customerIdHint ?? null,
    customerPhoneHint: conversation.customerPhoneHint ?? null,
    customerNameHint: conversation.customerNameHint ?? null,
    customerCodeHint: conversation.customerCodeHint ?? null,
    customerIdentityStatus: conversation.customerIdentityStatus,
    branchIdHint: conversation.branchIdHint ?? null,
    branchNameRawHint: conversation.branchNameRawHint ?? null,
    knownStaffIds: conversation.knownStaffIds,
    staffIdBySender: conversation.staffIdBySender,
    staffIdByIntroductionMessageId: conversation.staffIdByIntroductionMessageId,
    staffProfilesById: profilesWithConfirmedDoctor(conversation, context),
    resolveInvoiceStaffIdByName: (name) => resolveCanonicalStaffIdByName(name, context.staffIdentityMap),
    legacyMatchedInvoiceId: conversation.legacyMatchedInvoiceId,
    legacyMatchedInvoiceNumber: conversation.legacyMatchedInvoiceNumber,
    trustedInvoiceId: conversation.trustedInvoiceId,
    trustedInvoiceNumber: conversation.trustedInvoiceNumber,
    invoiceCancelledOrReturned: conversation.invoiceCancelledOrReturned,
    invoiceStatusHint: conversation.invoiceStatusHint,
    sessionSplitGapMinutes: conversation.sessionSplitGapMinutes,
    protocolPolicyEffectiveAt: conversation.protocolPolicyEffectiveAt,
    productIndex: context.productIndex
  };
}

// src/lib/salesIntelligence/persistence/caseWriter.ts
async function upsertSalesIntelligenceCase(supabaseClient, caseId, content, deferPublication = false) {
  const { data: existing, error: readError } = await supabaseClient.from("sales_intelligence_cases").select("case_id, conversation_id, source_case_id_v22, customer_id, customer_phone, branch_id, branch_name_raw").eq("case_id", caseId).maybeSingle();
  if (readError) throw readError;
  const canonicalIdentityChanged = !existing || existing.conversation_id !== content.conversationId || existing.source_case_id_v22 !== content.sourceCaseIdV22 || existing.customer_id !== content.customerId || existing.customer_phone !== content.customerPhone || existing.branch_id !== content.branchId || existing.branch_name_raw !== content.branchNameRaw;
  const payload = {
    case_id: caseId,
    conversation_id: content.conversationId,
    source_case_id_v22: content.sourceCaseIdV22,
    customer_id: content.customerId,
    customer_phone: content.customerPhone,
    branch_id: content.branchId,
    branch_name_raw: content.branchNameRaw,
    case_started_at: content.caseStartedAt,
    case_ended_at: content.caseEndedAt,
    last_seen_at: (/* @__PURE__ */ new Date()).toISOString()
  };
  if (deferPublication) {
    const { error } = await supabaseClient.from("sales_intelligence_cases").upsert({ ...payload, is_active: false }, { onConflict: "case_id", ignoreDuplicates: true });
    if (error) throw error;
  }
  const { error: upsertError } = deferPublication ? await supabaseClient.from("sales_intelligence_cases").update(payload).eq("case_id", caseId) : await supabaseClient.from("sales_intelligence_cases").upsert(payload, { onConflict: "case_id" });
  if (upsertError) throw upsertError;
  return { caseId, wasCreated: !existing, canonicalIdentityChanged };
}

// src/lib/salesIntelligence/persistence/hashing.ts
function canonicalize(value) {
  if (Array.isArray(value)) return value.map((item) => canonicalize(item));
  if (value !== null && typeof value === "object") {
    const source = value;
    const sorted = {};
    for (const key of Object.keys(source).sort()) {
      sorted[key] = canonicalize(source[key]);
    }
    return sorted;
  }
  return value;
}
function canonicalJsonStringify(value) {
  return JSON.stringify(canonicalize(value));
}
function fallbackDeterministicHash(input) {
  let h1 = 3735928559 ^ input.length;
  let h2 = 1103547991 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
  return `fallback-${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}
async function sha256Hex(input) {
  if (typeof crypto !== "undefined" && crypto.subtle && typeof TextEncoder !== "undefined") {
    const bytes = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return fallbackDeterministicHash(input);
}
async function hashCanonical(value) {
  return sha256Hex(canonicalJsonStringify(value));
}
function normalizeRawExportTextForHashing(rawWhatsAppExportText) {
  return rawWhatsAppExportText.replace(/\r\n?/g, "\n").replace(/^\n+/, "").replace(/\n+$/, "");
}
function saleProofFingerprint(analysis) {
  const { salesOutcome, attribution } = analysis;
  if (salesOutcome.saleProofState === "unknown" && !attribution.selectedInvoiceId) return null;
  return JSON.stringify([
    salesOutcome.outcome,
    salesOutcome.saleProofState,
    attribution.selectedInvoiceId,
    attribution.selectedCandidate?.directInvoiceLink === true
  ]);
}
async function computeSemanticSourceHash(input) {
  return hashCanonical({
    rawWhatsAppExportText: normalizeRawExportTextForHashing(input.rawWhatsAppExportText),
    trustedConversationStartedAt: input.trustedConversationStartedAt ?? null,
    branchIdentityMappingVersion: input.branchIdentityMappingVersion,
    ...input.caseOwnership ? { caseOwnership: input.caseOwnership } : {},
    ...input.resolvedCustomerId ? { resolvedCustomerId: input.resolvedCustomerId } : {},
    ...input.saleProofFingerprint ? { saleProofFingerprint: input.saleProofFingerprint } : {},
    ...input.managerProductIdentityReviewIds?.length ? { managerProductIdentityReviewIds: [...input.managerProductIdentityReviewIds].sort() } : {}
  });
}
async function computeAttributionInputHash(input) {
  return hashCanonical({
    customerId: input.customerId,
    customerPhone: input.customerPhone,
    customerCode: input.customerCode ?? null,
    customerName: input.customerName ?? null,
    candidateInvoiceIds: [...input.candidateInvoiceIds].sort(),
    branchNameRaw: input.branchNameRaw,
    activeBasketItems: input.activeBasketItems ?? [],
    invoiceItemEvidenceSnapshot: input.invoiceItemEvidenceSnapshot ?? null
  });
}
async function computePolicyInputHash(input) {
  return hashCanonical({
    protocolApplicability: input.protocolApplicability,
    caseEndedAt: input.caseEndedAt,
    policyConfigId: input.policyConfigId
  });
}
async function computeMatchingInputHash(input) {
  return hashCanonical({
    basketId: input.basketId,
    basketVersion: input.basketVersion,
    activeItems: [...input.activeItems].map((item) => ({ productNameRaw: item.productNameRaw, productId: item.productId ?? null, quantity: item.quantity })).sort((a, b) => a.productNameRaw.localeCompare(b.productNameRaw)),
    selectedInvoiceId: input.selectedInvoiceId,
    selectedInvoiceNumber: input.selectedInvoiceNumber,
    matchingEngineVersion: input.matchingEngineVersion,
    invoiceItemEvidenceSnapshot: input.invoiceItemEvidenceSnapshot ?? null
  });
}

// src/lib/salesIntelligence/persistence/versions.ts
var PIPELINE_VERSION = "sales-intelligence-v66-group-requests-evaluation";
var ENGINE_VERSIONS = {
  caseSegmentation: "case-segmentation-v15-caption-priced-offer-continuity",
  historicalClosure: "historical-closure-v1",
  commercialConfirmation: "commercial-confirmation-v7-independent-announced-total",
  protocolApplicability: "protocol-applicability-v1",
  attribution: "attribution-v13-scoped-name-annotations",
  matching: "matching-v4-phonetic-invoice-line-display",
  policyEvaluation: "policy-evaluation-v1"
};
var BRANCH_IDENTITY_MAPPING_VERSION = "branch-identity-mapping-v2";

// src/lib/salesIntelligence/persistence/analysisWriter.ts
async function persistCaseAnalysis(supabaseClient, caseId, rawWhatsAppExportText, content, trustedConversationStartedAt, saleProofFingerprint2, deferPublication = false, semanticContext) {
  const semanticSourceHash = await computeSemanticSourceHash({
    rawWhatsAppExportText,
    trustedConversationStartedAt: trustedConversationStartedAt ?? null,
    branchIdentityMappingVersion: BRANCH_IDENTITY_MAPPING_VERSION,
    saleProofFingerprint: saleProofFingerprint2 ?? null,
    caseOwnership: semanticContext?.caseOwnership,
    resolvedCustomerId: semanticContext?.resolvedCustomerId ?? null,
    managerProductIdentityReviewIds: semanticContext?.managerProductIdentityReviewIds
  });
  const { data, error } = await supabaseClient.rpc(deferPublication ? "sales_intelligence_stage_case_analysis_v1" : "sales_intelligence_write_case_analysis", {
    p_case_id: caseId,
    p_row: dropBrokenCharacters({
      pipeline_version: PIPELINE_VERSION,
      engine_version_case_segmentation: ENGINE_VERSIONS.caseSegmentation,
      engine_version_historical_closure: ENGINE_VERSIONS.historicalClosure,
      engine_version_commercial_confirmation: ENGINE_VERSIONS.commercialConfirmation,
      engine_version_protocol_applicability: ENGINE_VERSIONS.protocolApplicability,
      semantic_source_hash: semanticSourceHash,
      case_type: content.caseType,
      case_status: content.caseStatus,
      pipeline_status: content.pipelineStatus,
      overall_evidence_level: content.overallEvidenceLevel,
      identity_customer_id: content.identityAtAnalysis.customerId,
      identity_customer_phone: content.identityAtAnalysis.customerPhone,
      identity_branch_id: content.identityAtAnalysis.branchId,
      identity_branch_name_raw: content.identityAtAnalysis.branchNameRaw,
      case_started_at: content.caseStartedAt,
      case_ended_at: content.caseEndedAt,
      historical_closure_level: content.historicalClosureLevel,
      commercial_confirmation_state: content.commercialConfirmationState,
      protocol_applicability: content.protocolApplicability,
      attribution_level: content.attributionLevel,
      integrity_evaluation_scope: content.integrityEvaluationScope,
      needs_human_review: content.needsHumanReview,
      human_review_reasons: content.humanReviewReasons,
      failure_reasons: content.failureReasons,
      pipeline_warnings: content.pipelineWarnings,
      evidence_snapshot: content.evidenceSnapshot
    })
  });
  if (error) throw error;
  return {
    analysisId: data.analysis_id,
    analysisVersion: data.analysis_version,
    isCurrent: data.is_current,
    isNew: data.is_new,
    semanticSourceHash
  };
}

// src/lib/salesIntelligence/persistence/mappers.ts
function mapCaseRowContent(analysis, conversationRowId) {
  const cc = analysis.conversationCase;
  return {
    conversationId: conversationRowId,
    sourceCaseIdV22: cc.sourceCaseIdV22,
    customerId: cc.customerId,
    customerPhone: cc.customerPhone,
    branchId: cc.branchId,
    branchNameRaw: cc.branchNameRaw,
    caseStartedAt: cc.startedAt,
    caseEndedAt: cc.endedAt
  };
}
function mapCaseAnalysisRowContent(analysis) {
  const cc = analysis.conversationCase;
  return {
    caseType: cc.caseType,
    caseStatus: cc.status,
    pipelineStatus: analysis.status,
    overallEvidenceLevel: analysis.evidenceCompleteness.overallEvidenceLevel,
    identityAtAnalysis: {
      customerId: cc.customerId,
      customerPhone: cc.customerPhone,
      branchId: cc.branchId,
      branchNameRaw: cc.branchNameRaw
    },
    caseStartedAt: cc.startedAt,
    caseEndedAt: cc.endedAt,
    historicalClosureLevel: analysis.historicalClosure.closureLevel,
    commercialConfirmationState: analysis.commercialConfirmation.currentState,
    protocolApplicability: analysis.protocolAssessment.applicability ?? "applicable",
    attributionLevel: analysis.attribution.attributionLevel,
    integrityEvaluationScope: analysis.basketInvoiceMatch.integrityEvaluationScope,
    needsHumanReview: analysis.needsHumanReview,
    humanReviewReasons: analysis.humanReviewReasons,
    failureReasons: analysis.failureReasons,
    pipelineWarnings: analysis.pipelineWarnings,
    evidenceSnapshot: {
      conversationCaseConfidence: {
        level: cc.confidence.level,
        score: cc.confidence.score,
        ruleIds: cc.confidence.ruleIds
      },
      evidenceCompleteness: analysis.evidenceCompleteness,
      // v5+: one consolidated read model instead of separate need/demand/lost/follow-up/journey keys.
      caseIntelligence: analysis.caseIntelligence,
      managerProductIdentityReviewIds: analysis.managerProductIdentityReviewIds ?? [],
      historicalClosureEvidence: analysis.historicalClosure.confidence.evidence,
      // No dedicated applicability-rule-id field exists on OrderConfirmationProtocolAssessment —
      // applicability is DERIVED from historicalClosure + commercialConfirmation (see
      // salesIntelligencePipeline.ts's own data-flow comment: "historicalClosure is computed
      // BEFORE applicability and consumed BY it as one evidence source"), so the rule ids that
      // actually explain an applicability verdict are historicalClosure's own ruleIds. Documented
      // choice, not a guess.
      protocolApplicabilityRuleIds: analysis.historicalClosure.ruleIds,
      canonicalSalesOutcome: analysis.salesOutcome,
      canonicalComplaintAssessment: analysis.complaintAssessment,
      canonicalCustomerRequestAssessment: analysis.customerRequestAssessment,
      financialSettlement: analysis.financialSettlement ?? null,
      caseBranch: analysis.caseBranch ?? null
    }
  };
}
function mapAttributionRowContent(analysis) {
  const attribution = analysis.attribution;
  const selected2 = attribution.selectedCandidate;
  return {
    identityAtEvaluation: {
      customerId: analysis.conversationCase.customerId,
      customerPhone: analysis.conversationCase.customerPhone
    },
    selectedInvoiceId: attribution.selectedInvoiceId,
    selectedInvoiceNumber: attribution.selectedInvoiceNumber,
    attributionLevel: attribution.attributionLevel,
    confidenceScore: attribution.confidence.score,
    isOfficialForStaffEvaluation: attribution.isOfficialForStaffEvaluation,
    competingCaseIds: attribution.competingCaseIds,
    ambiguityStatus: attribution.contradictions.includes("ambiguous_multiple_candidates") ? "ambiguous_multiple_candidates" : "none",
    identityConflict: selected2?.identityConflict ?? "none",
    branchConflict: selected2?.branchMatch === "mismatch",
    candidateCount: attribution.candidateCount,
    primaryEvidence: attribution.primaryEvidence,
    contradictions: attribution.contradictions,
    ruleIds: attribution.ruleIds,
    legacyEvidenceUsed: attribution.legacyEvidenceUsed
  };
}
function mapBasketInvoiceMatchRowContent(analysis) {
  const match = analysis.basketInvoiceMatch;
  return {
    basketId: match.basketId,
    basketVersion: match.basketVersion,
    invoiceId: match.invoiceId,
    invoiceNumber: match.invoiceNumber,
    totalMatch: match.totalMatch,
    itemMatch: match.itemMatch,
    quantityMatch: match.quantityMatch,
    overallMatch: match.overallMatch,
    headerEvidenceReady: match.headerEvidenceReady,
    itemEvidenceReady: match.itemEvidenceReady,
    // Never upgraded here (H.1B instruction #11) — this is exactly what basketInvoiceMatchingEngine
    // itself returned; the writer/mapper layer has no opinion and applies no promotion logic.
    integrityEvaluationScope: match.integrityEvaluationScope,
    differences: match.differences.map((difference) => ({
      type: difference.type,
      key: difference.key,
      before: difference.before,
      after: difference.after,
      explanation: difference.explanation
    })),
    needsHumanReview: match.needsHumanReview,
    humanReviewReasons: match.humanReviewReasons
  };
}
function mapPolicyEvaluationRowContent(analysis, protocolPolicyEffectiveAt) {
  return {
    protocolPolicyEffectiveAt,
    protocolApplicability: analysis.protocolAssessment.applicability ?? "applicable",
    protocolPolicyCompliance: analysis.integrityAssessment.protocolPolicyCompliance
  };
}
function invoiceRowLookupId2(row) {
  const value = row.id ?? row.invoice_number ?? row.invoice_no;
  return String(value ?? "").trim();
}

// src/lib/salesIntelligence/persistence/policyEvaluationWriter.ts
async function fetchCurrentPolicyConfig(supabaseClient) {
  const { data, error } = await supabaseClient.from("sales_intelligence_policy_config").select("policy_config_id, policy_config_version, protocol_policy_effective_at").eq("is_current", true).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    policyConfigId: data.policy_config_id,
    policyConfigVersion: data.policy_config_version,
    protocolPolicyEffectiveAt: data.protocol_policy_effective_at
  };
}
async function persistPolicyEvaluation(supabaseClient, analysisId, caseId, analysis, currentPolicyConfig) {
  if (!currentPolicyConfig) return { skipped: true, reason: "no_current_policy_config" };
  const content = mapPolicyEvaluationRowContent(analysis, currentPolicyConfig.protocolPolicyEffectiveAt);
  const policyInputHash = await computePolicyInputHash({
    protocolApplicability: content.protocolApplicability,
    caseEndedAt: analysis.conversationCase.endedAt,
    policyConfigId: currentPolicyConfig.policyConfigId
  });
  const { data, error } = await supabaseClient.rpc("sales_intelligence_write_policy_evaluation", {
    p_analysis_id: analysisId,
    p_row: {
      case_id: caseId,
      policy_config_id: currentPolicyConfig.policyConfigId,
      policy_config_version: currentPolicyConfig.policyConfigVersion,
      protocol_policy_effective_at: content.protocolPolicyEffectiveAt,
      protocol_applicability: content.protocolApplicability,
      protocol_policy_compliance: content.protocolPolicyCompliance,
      policy_input_hash: policyInputHash
    }
  });
  if (error) throw error;
  return {
    skipped: false,
    policyEvaluationId: data.policy_evaluation_id,
    evaluationVersion: data.evaluation_version,
    isCurrent: data.is_current,
    isNew: data.is_new,
    policyInputHash
  };
}

// src/lib/invoices/invoiceItemCommercialMeta.ts
function num(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function text2(value) {
  const s = String(value ?? "").trim();
  return s && s !== "." ? s : null;
}
function readInvoiceItemCommercialMeta(rawData) {
  const raw = rawData && typeof rawData === "object" ? rawData : {};
  const commercial = raw.__dawaa_commercial;
  if (commercial && typeof commercial === "object") {
    const m = commercial;
    return {
      format: "dawaa_commercial",
      effectiveQuantity: num(m.effective_quantity),
      returnedQuantity: num(m.returned_quantity),
      unitName: text2(m.unit_name),
      expiryRaw: text2(m.expiry_raw),
      itemDiscountAmount: num(m.item_discount_amount),
      itemDiscountPercent: num(m.item_discount_percent),
      grossLineAmount: num(m.gross_line_amount),
      effectiveGrossAfterReturn: num(m.effective_gross_after_return),
      netLineAmount: num(m.net_line_amount),
      invoiceDiscountAmount: num(m.invoice_discount_amount),
      allocatedInvoiceDiscountAmount: num(m.allocated_invoice_discount_amount),
      invoiceNetAmount: num(m.invoice_net_amount)
    };
  }
  const isCompact = ["gross_line", "line_discount", "returned", "invoice_net", "unit"].some(
    (key) => key in raw
  );
  if (!isCompact) {
    return {
      format: "none",
      effectiveQuantity: null,
      returnedQuantity: null,
      unitName: null,
      expiryRaw: null,
      itemDiscountAmount: null,
      itemDiscountPercent: null,
      grossLineAmount: null,
      effectiveGrossAfterReturn: null,
      netLineAmount: null,
      invoiceDiscountAmount: null,
      allocatedInvoiceDiscountAmount: null,
      invoiceNetAmount: null
    };
  }
  return {
    format: "compact_import",
    // The compact row stores the sold quantity and the returned quantity; callers derive the
    // effective quantity from the row's own quantity column.
    effectiveQuantity: null,
    returnedQuantity: num(raw.returned),
    unitName: text2(raw.unit),
    expiryRaw: text2(raw.expiry),
    itemDiscountAmount: num(raw.line_discount),
    itemDiscountPercent: num(raw.line_discount_pct),
    grossLineAmount: num(raw.gross_line),
    effectiveGrossAfterReturn: null,
    // The net line value of a compact row is the row's line_total column.
    netLineAmount: null,
    invoiceDiscountAmount: null,
    allocatedInvoiceDiscountAmount: null,
    invoiceNetAmount: num(raw.invoice_net)
  };
}
function reconciledLegacyBconnectMeta(rows, headerNet) {
  const result = /* @__PURE__ */ new Map();
  const total = num(headerNet);
  if (!rows.length || total == null || total <= 0) return result;
  let sum = 0;
  for (const row of rows) {
    const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
    const keys = Object.keys(raw).sort().join("|");
    const qty = num(row.quantity), amount = num(row.unit_price), stored = num(row.line_total);
    if (keys !== "expiry|line_discount|returned_qty|unit" || num(raw.returned_qty) !== 0 || num(raw.line_discount) !== 0 || qty == null || qty <= 0 || amount == null || amount < 0 || stored == null || Math.abs(stored - qty * amount) > 0.02) return result;
    sum += amount;
  }
  if (Math.abs(sum - total) > 0.02) return result;
  for (const row of rows) {
    const raw = row.raw_data;
    result.set(row, {
      ...readInvoiceItemCommercialMeta(raw),
      format: "legacy_reconciled",
      effectiveQuantity: num(row.quantity),
      returnedQuantity: 0,
      grossLineAmount: num(row.unit_price),
      effectiveGrossAfterReturn: num(row.unit_price),
      netLineAmount: num(row.unit_price)
    });
  }
  return result;
}

// src/lib/salesIntelligence/persistence/productIdentityReviewEvidenceRepository.ts
async function fetchVerifiedProductIdentityReviews(client, sourceIds) {
  const ids = [...new Set(sourceIds.filter(Boolean))];
  if (!ids.length) return {};
  const { data: reviewRows, error: reviewError } = await client.from("whatsapp_product_identity_manager_reviews_v1").select("id,source_id,source_hash,case_id,basket_item_id,source_message_id,raw_phrase,catalog_product_id,catalog_product_code,invoice_id,invoice_item_id,quantity,decision,is_current").eq("is_current", true).in("source_id", ids).limit(5001);
  if (reviewError) throw new Error(`product_identity_review_read_failed: ${reviewError.message}`);
  if ((reviewRows ?? []).length >= 5001) throw new Error("product_identity_review_read_limit_reached");
  if (!reviewRows?.length) return {};
  const [{ data: sources, error: sourceError }, { data: lines, error: lineError }] = await Promise.all([
    client.from("whatsapp_review_sources").select("id,source_hash,invoice_link_confirmed,invoice_link_confirmed_invoice_id").in("id", [...new Set(reviewRows.map((row) => row.source_id))]),
    client.from("sales_invoice_items_v21").select("id,invoice_id,product_id,product_code,quantity,raw_data").in("invoice_id", [...new Set(reviewRows.map((row) => row.invoice_id))]).limit(10001)
  ]);
  if (sourceError || lineError) throw new Error(`product_identity_review_proof_read_failed: ${sourceError?.message || lineError?.message}`);
  if ((lines ?? []).length >= 10001) throw new Error("product_identity_invoice_line_read_limit_reached");
  const sourceById = new Map((sources ?? []).map((row) => [String(row.id), row]));
  const lineById = new Map((lines ?? []).map((row) => [String(row.id), row]));
  const result = {};
  for (const review of reviewRows) {
    const sourceId = String(review.source_id);
    const source = sourceById.get(sourceId);
    const line = lineById.get(String(review.invoice_item_id));
    const quantity = Number(review.quantity);
    const commercial = readInvoiceItemCommercialMeta(line?.raw_data);
    const lineQuantity = line?.quantity == null ? NaN : Number(line.quantity);
    const returnedQuantity = commercial.returnedQuantity ?? 0;
    const effectiveQuantity = commercial.effectiveQuantity ?? lineQuantity - returnedQuantity;
    const matchingLineCount = (lines ?? []).filter(
      (candidate) => candidate.invoice_id === review.invoice_id && (candidate.product_id === review.catalog_product_id || candidate.product_code === review.catalog_product_code)
    ).length;
    if (!source || !line || review.decision !== "identity_confirmed" || review.is_current !== true || source.source_hash !== review.source_hash || source.invoice_link_confirmed !== true || source.invoice_link_confirmed_invoice_id !== review.invoice_id || line.invoice_id !== review.invoice_id || line.product_id !== review.catalog_product_id || line.product_code !== review.catalog_product_code || matchingLineCount !== 1 || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(lineQuantity) || !Number.isFinite(returnedQuantity) || !Number.isFinite(effectiveQuantity) || effectiveQuantity !== quantity) continue;
    const confirmed = {
      reviewId: String(review.id),
      sourceId,
      caseId: String(review.case_id),
      basketItemId: String(review.basket_item_id),
      sourceMessageId: String(review.source_message_id),
      rawPhrase: String(review.raw_phrase),
      catalogProductId: String(review.catalog_product_id),
      catalogProductCode: String(review.catalog_product_code),
      quantity,
      invoiceId: String(review.invoice_id),
      invoiceItemId: String(review.invoice_item_id)
    };
    (result[sourceId] ??= []).push(confirmed);
  }
  return result;
}

// src/lib/salesIntelligence/persistence/attributionWriter.ts
async function persistAttribution(supabaseClient, analysisId, caseId, inputContext, content) {
  const attributionInputHash = await computeAttributionInputHash(inputContext);
  const { data, error } = await supabaseClient.rpc("sales_intelligence_write_attribution", {
    p_analysis_id: analysisId,
    p_row: {
      case_id: caseId,
      attribution_engine_version: ENGINE_VERSIONS.attribution,
      attribution_input_hash: attributionInputHash,
      identity_customer_id: content.identityAtEvaluation.customerId,
      identity_customer_phone: content.identityAtEvaluation.customerPhone,
      selected_invoice_id: content.selectedInvoiceId,
      selected_invoice_number: content.selectedInvoiceNumber,
      attribution_level: content.attributionLevel,
      confidence_score: content.confidenceScore,
      is_official_for_staff_evaluation: content.isOfficialForStaffEvaluation,
      competing_case_ids: content.competingCaseIds,
      ambiguity_status: content.ambiguityStatus,
      identity_conflict: content.identityConflict,
      branch_conflict: content.branchConflict,
      candidate_count: content.candidateCount,
      primary_evidence: content.primaryEvidence,
      contradictions: content.contradictions,
      rule_ids: content.ruleIds,
      legacy_evidence_used: content.legacyEvidenceUsed
    }
  });
  if (error) throw error;
  return {
    attributionRowId: data.id,
    evaluationVersion: data.evaluation_version,
    isCurrentEvaluation: data.is_current_evaluation,
    isNew: data.is_new,
    attributionInputHash
  };
}

// src/lib/salesIntelligence/persistence/basketInvoiceMatchWriter.ts
async function persistBasketInvoiceMatch(supabaseClient, analysisId, caseId, attributionRowId, activeItems, content, invoiceItemEvidenceSnapshot = null) {
  const matchingInputHash = await computeMatchingInputHash({
    basketId: content.basketId,
    basketVersion: content.basketVersion,
    activeItems,
    selectedInvoiceId: content.invoiceId,
    selectedInvoiceNumber: content.invoiceNumber,
    matchingEngineVersion: ENGINE_VERSIONS.matching,
    invoiceItemEvidenceSnapshot
  });
  const { data, error } = await supabaseClient.rpc("sales_intelligence_write_basket_invoice_match", {
    p_analysis_id: analysisId,
    p_row: {
      case_id: caseId,
      attribution_row_id: attributionRowId,
      matching_engine_version: ENGINE_VERSIONS.matching,
      matching_input_hash: matchingInputHash,
      basket_id: content.basketId,
      basket_version: content.basketVersion,
      invoice_id: content.invoiceId,
      invoice_number: content.invoiceNumber,
      total_match: content.totalMatch,
      item_match: content.itemMatch,
      quantity_match: content.quantityMatch,
      overall_match: content.overallMatch,
      header_evidence_ready: content.headerEvidenceReady,
      item_evidence_ready: content.itemEvidenceReady,
      integrity_evaluation_scope: content.integrityEvaluationScope,
      differences: content.differences,
      needs_human_review: content.needsHumanReview,
      human_review_reasons: content.humanReviewReasons
    }
  });
  if (error) throw error;
  return {
    matchRowId: data.id,
    evaluationVersion: data.evaluation_version,
    isCurrentEvaluation: data.is_current_evaluation,
    isNew: data.is_new,
    matchingInputHash
  };
}

// src/lib/salesIntelligence/invoiceClaimResolution.ts
var SCORE_MARGIN = 0.05;
function corroborationCount(candidate) {
  let count = 0;
  if (candidate.announcedTotalMatch === "exact" || candidate.announcedTotalMatch === "near_match") count += 1;
  if (candidate.basketValueMatch === "exact" || candidate.basketValueMatch === "near_match") count += 1;
  if (candidate.productMatch === "available_match") count += 1;
  if (candidate.quantityMatch === "available_match") count += 1;
  if (candidate.staffMatch === "same") count += 1;
  return count;
}
function timeRank(candidate) {
  switch (candidate.timeMatchStrength) {
    case "very_strong":
      return 5;
    case "strong":
      return 4;
    case "moderate":
      return 3;
    case "weak":
      return 2;
    case "very_weak":
      return 1;
    default:
      return 0;
  }
}
function compareClaimStrength(a, b) {
  const directDiff = Number(a.candidate.directInvoiceLink) - Number(b.candidate.directInvoiceLink);
  if (directDiff !== 0) return directDiff;
  const corroborationDiff = corroborationCount(a.candidate) - corroborationCount(b.candidate);
  if (corroborationDiff !== 0) return corroborationDiff;
  const timeDiff = timeRank(a.candidate) - timeRank(b.candidate);
  if (timeDiff !== 0) return timeDiff;
  const scoreDiff = a.candidate.confidenceAssessment.score - b.candidate.confidenceAssessment.score;
  if (Math.abs(scoreDiff) > SCORE_MARGIN) return scoreDiff;
  return 0;
}
function addDenied(map, caseId, invoiceId2) {
  const bucket = map.get(caseId) ?? /* @__PURE__ */ new Set();
  bucket.add(invoiceId2);
  map.set(caseId, bucket);
}
function resolveExclusiveInvoiceClaims(analyses) {
  const claimsByInvoice = /* @__PURE__ */ new Map();
  for (const analysis of analyses) {
    const invoiceId2 = analysis.attribution.selectedInvoiceId;
    const candidate = analysis.attribution.selectedCandidate;
    if (!invoiceId2 || !candidate) continue;
    const bucket = claimsByInvoice.get(invoiceId2) ?? [];
    bucket.push({ caseId: analysis.caseId, invoiceId: invoiceId2, candidate });
    claimsByInvoice.set(invoiceId2, bucket);
  }
  const deniedInvoiceIdsByCase = /* @__PURE__ */ new Map();
  const unresolvedCompetingSelections = [];
  const resolvedWinners = [];
  for (const [invoiceId2, claims] of claimsByInvoice.entries()) {
    if (claims.length <= 1) continue;
    const sorted = [...claims].sort((a, b) => {
      const strength = compareClaimStrength(b, a);
      return strength !== 0 ? strength : a.caseId.localeCompare(b.caseId);
    });
    const top = sorted[0];
    const second = sorted[1];
    if (compareClaimStrength(top, second) <= 0) {
      for (const claim of claims) unresolvedCompetingSelections.push({ caseId: claim.caseId, invoiceId: invoiceId2 });
      continue;
    }
    const losers = claims.filter((claim) => claim.caseId !== top.caseId);
    for (const loser of losers) addDenied(deniedInvoiceIdsByCase, loser.caseId, invoiceId2);
    resolvedWinners.push({ invoiceId: invoiceId2, winnerCaseId: top.caseId, loserCaseIds: losers.map((x) => x.caseId).sort() });
  }
  return { deniedInvoiceIdsByCase, unresolvedCompetingSelections, resolvedWinners };
}
function mergeDeniedInvoiceMaps(target, incoming) {
  let added = 0;
  for (const [caseId, invoiceIds] of incoming.entries()) {
    const bucket = target.get(caseId) ?? /* @__PURE__ */ new Set();
    for (const invoiceId2 of invoiceIds) {
      if (!bucket.has(invoiceId2)) {
        bucket.add(invoiceId2);
        added += 1;
      }
    }
    target.set(caseId, bucket);
  }
  return added;
}

// src/lib/salesIntelligence/invoiceItemEvidenceRepository.ts
function clean2(value) {
  return String(value ?? "").trim();
}
function numberOrNull(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function invoiceId(row) {
  return clean2(row.id ?? row.invoice_number ?? row.invoice_no);
}
function invoiceNumber(row) {
  return clean2(row.invoice_number ?? row.invoice_no);
}
function candidateKey(number, branch) {
  return `${number}|${normalizeBranchName(branch || "")}`;
}
function sameOrNull(values) {
  const present = values.filter((value) => value != null);
  if (!present.length) return null;
  return present.every((value) => value === present[0]) ? present[0] : null;
}
function sumNullable(values) {
  const present = values.filter((value) => value != null && Number.isFinite(value));
  return present.length ? present.reduce((sum, value) => sum + value, 0) : null;
}
function aggregateInvoiceItems(items) {
  const grouped = /* @__PURE__ */ new Map();
  const passthrough = [];
  for (const item of items) {
    const key = item.productId ? `id:${item.productId}` : item.productCode ? `code:${item.productCode}` : "";
    if (!key) {
      passthrough.push(item);
      continue;
    }
    const bucket = grouped.get(key) ?? [];
    bucket.push(item);
    grouped.set(key, bucket);
  }
  const aggregated = Array.from(grouped.values()).map((bucket) => {
    if (bucket.length === 1) return bucket[0];
    return {
      productNameRaw: bucket[0].productNameRaw,
      productId: sameOrNull(bucket.map((item) => item.productId ?? null)),
      productCode: sameOrNull(bucket.map((item) => item.productCode ?? null)),
      quantity: sumNullable(bucket.map((item) => item.quantity)),
      unitName: sameOrNull(bucket.map((item) => item.unitName ?? null)),
      expiryRaw: sameOrNull(bucket.map((item) => item.expiryRaw ?? null)),
      returnedQuantity: sumNullable(bucket.map((item) => item.returnedQuantity)),
      unitPrice: sameOrNull(bucket.map((item) => item.unitPrice ?? null)),
      itemDiscountAmount: sumNullable(bucket.map((item) => item.itemDiscountAmount)),
      itemDiscountPercent: sameOrNull(bucket.map((item) => item.itemDiscountPercent ?? null)),
      grossLineAmount: sumNullable(bucket.map((item) => item.grossLineAmount)),
      netLineAmount: sumNullable(bucket.map((item) => item.netLineAmount)),
      lineTotal: sumNullable(bucket.map((item) => item.lineTotal))
    };
  });
  return [...aggregated, ...passthrough];
}
function chunks2(rows, size) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
function buildInvoiceItemEvidenceProvider(invoiceRows, itemRows) {
  const candidateIds = new Set(invoiceRows.map(invoiceId).filter(Boolean));
  const candidateIdsByNumberBranch = /* @__PURE__ */ new Map();
  for (const invoice of invoiceRows) {
    const id = invoiceId(invoice);
    const number = invoiceNumber(invoice);
    if (!id || !number) continue;
    const key = candidateKey(number, getInvoiceBranch(invoice));
    const ids = candidateIdsByNumberBranch.get(key) ?? [];
    if (!ids.includes(id)) ids.push(id);
    candidateIdsByNumberBranch.set(key, ids);
  }
  const itemsByInvoiceId = /* @__PURE__ */ new Map();
  const legacyMeta = /* @__PURE__ */ new Map();
  const directRows = /* @__PURE__ */ new Map();
  for (const row of itemRows) {
    const id = clean2(row.invoice_id);
    if (id) {
      const bucket = directRows.get(id) ?? [];
      bucket.push(row);
      directRows.set(id, bucket);
    }
  }
  for (const invoice of invoiceRows) {
    const rows = directRows.get(invoiceId(invoice)) ?? [];
    for (const [row, meta] of reconciledLegacyBconnectMeta(rows, getInvoiceAmount(invoice))) legacyMeta.set(row, meta);
  }
  for (const row of itemRows) {
    const directId = clean2(row.invoice_id);
    let resolvedId = directId && candidateIds.has(directId) ? directId : "";
    if (!resolvedId) {
      const number = clean2(row.invoice_number);
      if (!number) continue;
      const ids = candidateIdsByNumberBranch.get(candidateKey(number, row.branch)) ?? [];
      if (ids.length !== 1) continue;
      resolvedId = ids[0];
    }
    const productName = clean2(row.product_name);
    if (!productName) continue;
    const bucket = itemsByInvoiceId.get(resolvedId) ?? [];
    const meta = legacyMeta.get(row) ?? readInvoiceItemCommercialMeta(row.raw_data);
    bucket.push({
      productNameRaw: productName,
      productId: clean2(row.product_id) || null,
      productCode: clean2(row.product_code) || null,
      quantity: meta.effectiveQuantity ?? (() => {
        const quantity = numberOrNull(row.quantity);
        const returned = meta.returnedQuantity ?? 0;
        return quantity == null ? null : Math.max(0, quantity - Math.max(0, returned));
      })(),
      unitName: meta.unitName,
      expiryRaw: meta.expiryRaw,
      returnedQuantity: meta.returnedQuantity,
      unitPrice: legacyMeta.has(row) ? meta.netLineAmount / Number(row.quantity) : numberOrNull(row.unit_price),
      itemDiscountAmount: meta.itemDiscountAmount,
      itemDiscountPercent: meta.itemDiscountPercent,
      grossLineAmount: meta.grossLineAmount,
      netLineAmount: meta.netLineAmount ?? numberOrNull(row.line_total),
      lineTotal: meta.netLineAmount ?? numberOrNull(row.line_total)
    });
    itemsByInvoiceId.set(resolvedId, bucket);
  }
  return {
    getItemsForInvoice(id) {
      const rows = itemsByInvoiceId.get(clean2(id));
      return rows && rows.length ? aggregateInvoiceItems(rows) : "unavailable";
    }
  };
}
async function fetchInvoiceItemEvidenceProvider(supabaseClient, invoiceRows) {
  const uniqueInvoices = /* @__PURE__ */ new Map();
  for (const row of invoiceRows) {
    const id = invoiceId(row);
    if (id) uniqueInvoices.set(id, row);
  }
  const candidates = Array.from(uniqueInvoices.values());
  if (!candidates.length) return buildInvoiceItemEvidenceProvider([], []);
  const ids = Array.from(new Set(candidates.map(invoiceId).filter(Boolean)));
  const numbers = Array.from(new Set(candidates.map(invoiceNumber).filter(Boolean)));
  const itemMap = /* @__PURE__ */ new Map();
  for (const group of chunks2(ids, 100)) {
    const { data, error } = await supabaseClient.from("sales_invoice_items_v21").select("id,invoice_id,invoice_number,branch,product_id,product_code,product_name,quantity,unit_price,line_total,raw_data").in("invoice_id", group).limit(5e3);
    if (error) throw error;
    for (const row of data ?? []) itemMap.set(String(row.id), row);
  }
  for (const group of chunks2(numbers, 100)) {
    const { data, error } = await supabaseClient.from("sales_invoice_items_v21").select("id,invoice_id,invoice_number,branch,product_id,product_code,product_name,quantity,unit_price,line_total,raw_data").in("invoice_number", group).limit(5e3);
    if (error) throw error;
    for (const row of data ?? []) itemMap.set(String(row.id), row);
  }
  return buildInvoiceItemEvidenceProvider(candidates, Array.from(itemMap.values()));
}
function snapshotInvoiceItemEvidence(provider, invoiceIds) {
  return Array.from(new Set(invoiceIds.filter(Boolean))).sort().map((invoiceId2) => {
    const items = provider.getItemsForInvoice(invoiceId2, null);
    if (items === "unavailable") return { invoiceId: invoiceId2, items: "unavailable" };
    const normalized = [...items].map((item) => ({
      productNameRaw: item.productNameRaw,
      productId: item.productId ?? null,
      productCode: item.productCode ?? null,
      quantity: item.quantity,
      unitName: item.unitName ?? null,
      expiryRaw: item.expiryRaw ?? null,
      returnedQuantity: item.returnedQuantity ?? null,
      unitPrice: item.unitPrice ?? null,
      itemDiscountAmount: item.itemDiscountAmount ?? null,
      itemDiscountPercent: item.itemDiscountPercent ?? null,
      grossLineAmount: item.grossLineAmount ?? null,
      netLineAmount: item.netLineAmount ?? null,
      lineTotal: item.lineTotal
    })).sort(
      (a, b) => String(a.productId ?? a.productCode ?? a.productNameRaw).localeCompare(
        String(b.productId ?? b.productCode ?? b.productNameRaw)
      )
    );
    return { invoiceId: invoiceId2, items: normalized };
  });
}

// src/lib/salesIntelligence/persistence/batchPersistenceService.ts
function canonicalCustomerKey(conversationCase) {
  if (conversationCase.customerId) return { key: `id:${conversationCase.customerId}`, customerId: conversationCase.customerId, phone: null };
  const normalized = conversationCase.customerPhone ? normalizeEgyptianCustomerPhone(conversationCase.customerPhone) : "";
  if (isValidEgyptianCustomerMobile(normalized)) return { key: `phone:${normalized}`, customerId: null, phone: normalized };
  return { key: null, customerId: null, phone: null };
}
function groupCasesByCustomer(segmented) {
  const groups = /* @__PURE__ */ new Map();
  let ungroupedCounter = 0;
  for (const entry of segmented) {
    const { key, customerId, phone } = canonicalCustomerKey(entry.conversationCase);
    const effectiveKey = key ?? `case:${entry.conversationCase.caseId}:${ungroupedCounter++}`;
    let group = groups.get(effectiveKey);
    const entryCode = normalizeDawaaCustomerCode(entry.conversation.customerCodeHint);
    if (!group) {
      group = {
        key: effectiveKey,
        customerId,
        customerPhoneNormalized: phone,
        customerCodeNormalized: entryCode,
        cases: []
      };
      groups.set(effectiveKey, group);
    } else if (entryCode) {
      if (group.customerCodeNormalized && group.customerCodeNormalized !== entryCode) {
        group.customerCodeNormalized = null;
      } else if (!group.customerCodeNormalized) {
        group.customerCodeNormalized = entryCode;
      }
    }
    group.cases.push(entry);
  }
  return Array.from(groups.values());
}
function groupTimeWindow(group) {
  let minStart = Infinity;
  let maxEnd = -Infinity;
  for (const { conversationCase } of group.cases) {
    const startMs = new Date(conversationCase.startedAt).getTime();
    const endMsRaw = conversationCase.endedAt ? new Date(conversationCase.endedAt).getTime() : NaN;
    const endMs = Number.isFinite(endMsRaw) ? Math.max(endMsRaw, startMs) : startMs;
    minStart = Math.min(minStart, startMs);
    maxEnd = Math.max(maxEnd, endMs);
  }
  const windowStart = new Date(minStart - CANDIDATE_RETRIEVAL_TIME_WINDOW.beforeCaseStartHours * 36e5);
  const windowEnd = new Date(maxEnd + CANDIDATE_RETRIEVAL_TIME_WINDOW.afterCaseEndHours * 36e5);
  return { windowStartIso: windowStart.toISOString(), windowEndIso: windowEnd.toISOString() };
}
async function fetchCandidatesForGroup(supabaseClient, group) {
  if (!group.customerCodeNormalized && !group.customerId && !group.customerPhoneNormalized) return [];
  const { windowStartIso, windowEndIso } = groupTimeWindow(group);
  const query = {
    caseId: group.key,
    customerId: group.customerId,
    customerPhoneNormalized: group.customerPhoneNormalized,
    customerCodeNormalized: group.customerCodeNormalized,
    customerNameRaw: null,
    branchNameRaw: null,
    windowStartIso,
    windowEndIso,
    limit: CANDIDATE_RETRIEVAL_MAX_ROWS
  };
  return fetchInvoiceCandidates(supabaseClient, query);
}
function filterCandidatesToCaseWindow(candidates, context) {
  const { windowStartIso, windowEndIso } = buildInvoiceCandidateQuery(context);
  const windowStartMs = new Date(windowStartIso).getTime();
  const windowEndMs = new Date(windowEndIso).getTime();
  const filtered = candidates.filter((row) => {
    const iso = parseInvoiceDateTime(row.invoice_datetime);
    if (!iso) return false;
    const ms = new Date(iso).getTime();
    return ms >= windowStartMs && ms <= windowEndMs;
  });
  return withCandidatePoolCompleteness(filtered, candidates.candidatePoolComplete !== false);
}
async function planCase(supabaseClient, caseId) {
  const { data, error } = await supabaseClient.from("sales_intelligence_cases").select("case_id, conversation_id, source_case_id_v22, customer_id, customer_phone, branch_id, branch_name_raw").eq("case_id", caseId).maybeSingle();
  if (error) throw error;
  return { exists: Boolean(data), identityChanged: !data, existingRow: data ?? null };
}
async function planAnalysis(supabaseClient, caseId, semanticSourceHash) {
  const { data, error } = await supabaseClient.from("sales_intelligence_case_analyses").select(
    "analysis_id, analysis_version, semantic_source_hash, pipeline_version, engine_version_case_segmentation, engine_version_historical_closure, engine_version_commercial_confirmation, engine_version_protocol_applicability"
  ).eq("case_id", caseId).eq("is_current", true).maybeSingle();
  if (error) throw error;
  const isNoOp = Boolean(data) && data.semantic_source_hash === semanticSourceHash && data.pipeline_version === PIPELINE_VERSION && data.engine_version_case_segmentation === ENGINE_VERSIONS.caseSegmentation && data.engine_version_historical_closure === ENGINE_VERSIONS.historicalClosure && data.engine_version_commercial_confirmation === ENGINE_VERSIONS.commercialConfirmation && data.engine_version_protocol_applicability === ENGINE_VERSIONS.protocolApplicability;
  return {
    caseId,
    semanticSourceHash,
    currentAnalysisId: data?.analysis_id ?? null,
    currentAnalysisVersion: data?.analysis_version ?? null,
    nextAnalysisVersion: isNoOp ? data.analysis_version : (data?.analysis_version ?? 0) + 1,
    isNoOp
  };
}
async function runBatchPersistence(supabaseClient, input) {
  const pureComputeStart = Date.now();
  const runtimeContext = await loadSalesIntelligenceRuntimeContext(supabaseClient);
  const effectiveConversations = await prepareSalesIntelligenceConversations(
    supabaseClient,
    input.conversations,
    runtimeContext
  );
  const managerReviewsBySource = input.applyManagerProductIdentityReviews ? await fetchVerifiedProductIdentityReviews(supabaseClient, effectiveConversations.map((c) => c.conversationId)) : {};
  const baseInputByConversationId = new Map(
    effectiveConversations.map((conversation) => [
      conversation.conversationId,
      pipelineBaseInputFor(conversation, runtimeContext)
    ])
  );
  const baseInputFor = (conversation) => baseInputByConversationId.get(conversation.conversationId);
  const segmented = [];
  let previousTheoreticalFetchCount = 0;
  for (const conversation of effectiveConversations) {
    const result = deriveCasesOnly(segmentationInputFromPipelineInput(baseInputFor(conversation)));
    for (const conversationCase of result.cases) {
      segmented.push({ conversationCase, conversation });
      previousTheoreticalFetchCount += 1;
    }
  }
  const groups = groupCasesByCustomer(segmented);
  const candidatesByGroupKey = /* @__PURE__ */ new Map();
  for (const group of groups) {
    candidatesByGroupKey.set(group.key, await fetchCandidatesForGroup(supabaseClient, group));
  }
  const candidateInvoiceFetches = groups.length;
  const candidateInvoicesEvaluated = Array.from(candidatesByGroupKey.values()).reduce((sum, rows) => sum + rows.length, 0);
  const allCandidateInvoices = Array.from(candidatesByGroupKey.values()).flat();
  const itemEvidenceProvider = await fetchInvoiceItemEvidenceProvider(supabaseClient, allCandidateInvoices);
  const pass1ByConversation = /* @__PURE__ */ new Map();
  const groupKeyByCaseId = /* @__PURE__ */ new Map();
  for (const group of groups) {
    for (const { conversationCase } of group.cases) groupKeyByCaseId.set(conversationCase.caseId, group.key);
  }
  const conversationToGroupCandidates = (_conversation, context) => {
    const groupKey = groupKeyByCaseId.get(context.caseId);
    const groupCandidates = groupKey ? candidatesByGroupKey.get(groupKey) ?? [] : [];
    return filterCandidatesToCaseWindow(groupCandidates, context);
  };
  for (const conversation of effectiveConversations) {
    const pipelineInput = {
      ...baseInputFor(conversation),
      competingSelections: [],
      resolveInvoiceCandidates: (context) => conversationToGroupCandidates(conversation, context),
      itemEvidenceProvider,
      verifiedProductIdentityReviews: managerReviewsBySource[conversation.conversationId] ?? []
    };
    const result = runSalesIntelligencePipeline(pipelineInput);
    pass1ByConversation.set(conversation.conversationId, result.caseAnalyses);
  }
  const deniedInvoiceIdsByCase = /* @__PURE__ */ new Map();
  const resolvedInvoiceIds = /* @__PURE__ */ new Set();
  let invoiceResolutionIterations = 0;
  let workingAnalyses = Array.from(pass1ByConversation.values()).flat();
  const rerunForResolution = (competingSelections2 = []) => {
    const analyses = [];
    for (const conversation of effectiveConversations) {
      const pipelineInput = {
        ...baseInputFor(conversation),
        competingSelections: competingSelections2,
        resolveInvoiceCandidates: (context) => {
          const denied = deniedInvoiceIdsByCase.get(context.caseId);
          const rows = conversationToGroupCandidates(conversation, context);
          return denied?.size ? withCandidatePoolCompleteness(
            rows.filter((row) => !denied.has(invoiceRowLookupId2(row))),
            rows.candidatePoolComplete !== false
          ) : rows;
        },
        itemEvidenceProvider,
        verifiedProductIdentityReviews: managerReviewsBySource[conversation.conversationId] ?? []
      };
      analyses.push(...runSalesIntelligencePipeline(pipelineInput).caseAnalyses);
    }
    return analyses;
  };
  for (let iteration = 0; iteration < 5; iteration += 1) {
    const resolution = resolveExclusiveInvoiceClaims(workingAnalyses);
    for (const winner of resolution.resolvedWinners) resolvedInvoiceIds.add(winner.invoiceId);
    const addedDenials = mergeDeniedInvoiceMaps(deniedInvoiceIdsByCase, resolution.deniedInvoiceIdsByCase);
    if (addedDenials === 0) break;
    invoiceResolutionIterations += 1;
    workingAnalyses = rerunForResolution([]);
  }
  const finalResolution = resolveExclusiveInvoiceClaims(workingAnalyses);
  const competingSelections = finalResolution.unresolvedCompetingSelections;
  const caseAnalyses = rerunForResolution(competingSelections);
  const purePipelineComputeMs = Date.now() - pureComputeStart;
  const planningStart = Date.now();
  const plan = {
    casesToInsert: [],
    casesToUpdateCanonicalIdentity: [],
    casesUnchanged: [],
    analysesToInsert: [],
    analysesNoOp: [],
    analysesToSupersede: [],
    policyEvaluationsToInsert: [],
    policyEvaluationsNoOp: [],
    policyEvaluationsSkippedNoConfig: [],
    attributionsToInsert: [],
    attributionsNoOp: [],
    matchesToInsert: [],
    matchesNoOp: [],
    conflicts: [],
    warnings: []
  };
  const caseOutcomes = [];
  const currentPolicyConfig = await fetchCurrentPolicyConfig(supabaseClient);
  if (!currentPolicyConfig) {
    plan.warnings.push({
      caseId: null,
      kind: "no_current_policy_config",
      detail: "No current sales_intelligence_policy_config row exists \u2014 every case will skip policy-evaluation persistence (see policyEvaluationWriter.ts)."
    });
  }
  for (const analysis of caseAnalyses) {
    const conversationCase = analysis.conversationCase;
    const groupKey = groupKeyByCaseId.get(analysis.caseId) ?? null;
    const conversationInput = effectiveConversations.find((c) => c.conversationId === analysis.conversationId);
    const conversationRowId = conversationInput?.conversationId ?? analysis.conversationId;
    const caseContent = mapCaseRowContent(analysis, conversationRowId);
    const caseAnalysisContent = mapCaseAnalysisRowContent(analysis);
    const semanticSourceHash = await computeSemanticSourceHash({
      rawWhatsAppExportText: conversationInput?.rawWhatsAppExportText ?? "",
      trustedConversationStartedAt: conversationInput?.trustedConversationStartedAt ?? null,
      branchIdentityMappingVersion: BRANCH_IDENTITY_MAPPING_VERSION,
      caseOwnership: conversationCase.ownership,
      resolvedCustomerId: conversationCase.customerId ?? null,
      saleProofFingerprint: saleProofFingerprint(analysis),
      managerProductIdentityReviewIds: analysis.managerProductIdentityReviewIds ?? []
    });
    const casePlan = await planCase(supabaseClient, analysis.caseId);
    const planCaseEntry = { caseId: analysis.caseId, conversationId: analysis.conversationId, customerGroupKey: groupKey };
    if (!casePlan.exists) plan.casesToInsert.push(planCaseEntry);
    else if (casePlan.identityChanged) plan.casesToUpdateCanonicalIdentity.push(planCaseEntry);
    else plan.casesUnchanged.push(planCaseEntry);
    const analysisPlan = await planAnalysis(supabaseClient, analysis.caseId, semanticSourceHash);
    const planAnalysisEntry = {
      caseId: analysis.caseId,
      semanticSourceHash,
      currentAnalysisId: analysisPlan.currentAnalysisId,
      currentAnalysisVersion: analysisPlan.currentAnalysisVersion,
      nextAnalysisVersion: analysisPlan.nextAnalysisVersion
    };
    if (analysisPlan.isNoOp) plan.analysesNoOp.push(planAnalysisEntry);
    else {
      plan.analysesToInsert.push(planAnalysisEntry);
      if (analysisPlan.currentAnalysisId) plan.analysesToSupersede.push(planAnalysisEntry);
    }
    const effectiveAnalysisId = analysisPlan.currentAnalysisId;
    const activeItems = analysis.activeBasket ? analysis.itemsByBasketId[analysis.activeBasket.basketId] ?? [] : [];
    const attributionItemSnapshot = snapshotInvoiceItemEvidence(
      itemEvidenceProvider,
      analysis.invoiceCandidateIds
    );
    const attributionInputHash = await computeAttributionInputHash({
      customerId: conversationCase.customerId,
      customerPhone: conversationCase.customerPhone,
      customerCode: conversationInput?.customerCodeHint ?? null,
      customerName: conversationInput?.customerNameHint ?? null,
      candidateInvoiceIds: analysis.invoiceCandidateIds,
      branchNameRaw: conversationCase.branchNameRaw,
      activeBasketItems: activeItems.map((item) => ({
        productNameRaw: item.productNameRaw,
        productId: item.productId,
        quantity: item.quantity,
        resolutionStatus: item.resolutionStatus
      })),
      invoiceItemEvidenceSnapshot: attributionItemSnapshot
    });
    let currentAttributionRowId = null;
    if (effectiveAnalysisId) {
      const { data } = await supabaseClient.from("sales_intelligence_attributions").select("id, attribution_input_hash, attribution_engine_version").eq("analysis_id", effectiveAnalysisId).eq("is_current_evaluation", true).maybeSingle();
      if (data && data.attribution_input_hash === attributionInputHash && data.attribution_engine_version === ENGINE_VERSIONS.attribution) {
        currentAttributionRowId = data.id;
      }
    }
    const planAttributionEntry = {
      caseId: analysis.caseId,
      analysisId: effectiveAnalysisId,
      attributionInputHash,
      currentAttributionRowId,
      competingCaseIds: analysis.attribution.competingCaseIds
    };
    if (currentAttributionRowId) plan.attributionsNoOp.push(planAttributionEntry);
    else plan.attributionsToInsert.push(planAttributionEntry);
    const selectedInvoiceItemSnapshot = analysis.basketInvoiceMatch.invoiceId ? snapshotInvoiceItemEvidence(itemEvidenceProvider, [analysis.basketInvoiceMatch.invoiceId]) : [];
    const matchingInputHash = await computeMatchingInputHash({
      basketId: analysis.basketInvoiceMatch.basketId,
      basketVersion: analysis.basketInvoiceMatch.basketVersion,
      activeItems: activeItems.map((item) => ({
        productNameRaw: item.productNameRaw,
        productId: item.productId,
        quantity: item.quantity,
        resolutionStatus: item.resolutionStatus
      })),
      selectedInvoiceId: analysis.basketInvoiceMatch.invoiceId,
      selectedInvoiceNumber: analysis.basketInvoiceMatch.invoiceNumber,
      matchingEngineVersion: ENGINE_VERSIONS.matching,
      invoiceItemEvidenceSnapshot: selectedInvoiceItemSnapshot
    });
    let currentMatchRowId = null;
    if (effectiveAnalysisId) {
      const { data } = await supabaseClient.from("sales_intelligence_basket_invoice_matches").select("id, matching_input_hash, matching_engine_version").eq("analysis_id", effectiveAnalysisId).eq("is_current_evaluation", true).maybeSingle();
      if (data && data.matching_input_hash === matchingInputHash && data.matching_engine_version === ENGINE_VERSIONS.matching) {
        currentMatchRowId = data.id;
      }
    }
    const planMatchEntry = { caseId: analysis.caseId, analysisId: effectiveAnalysisId, matchingInputHash, currentMatchRowId };
    if (currentMatchRowId) plan.matchesNoOp.push(planMatchEntry);
    else plan.matchesToInsert.push(planMatchEntry);
    if (!currentPolicyConfig) {
      plan.policyEvaluationsSkippedNoConfig.push({ caseId: analysis.caseId, analysisId: effectiveAnalysisId, policyInputHash: null, currentPolicyEvaluationId: null });
    } else {
      const policyContent = mapPolicyEvaluationRowContent(analysis, currentPolicyConfig.protocolPolicyEffectiveAt);
      const policyInputHash = await computePolicyInputHash({
        protocolApplicability: policyContent.protocolApplicability,
        caseEndedAt: conversationCase.endedAt,
        policyConfigId: currentPolicyConfig.policyConfigId
      });
      let currentPolicyEvaluationId = null;
      if (effectiveAnalysisId) {
        const { data } = await supabaseClient.from("sales_intelligence_policy_evaluations").select("policy_evaluation_id, policy_input_hash, policy_config_id").eq("analysis_id", effectiveAnalysisId).eq("is_current", true).maybeSingle();
        if (data && data.policy_input_hash === policyInputHash && data.policy_config_id === currentPolicyConfig.policyConfigId) {
          currentPolicyEvaluationId = data.policy_evaluation_id;
        }
      }
      const planPolicyEvaluationEntry = {
        caseId: analysis.caseId,
        analysisId: effectiveAnalysisId,
        policyInputHash,
        currentPolicyEvaluationId
      };
      if (currentPolicyEvaluationId) plan.policyEvaluationsNoOp.push(planPolicyEvaluationEntry);
      else plan.policyEvaluationsToInsert.push(planPolicyEvaluationEntry);
    }
    if (analysis.attribution.contradictions.includes("ambiguous_multiple_candidates")) {
      plan.conflicts.push({ caseId: analysis.caseId, kind: "ambiguous_attribution", detail: "Multiple invoice candidates scored ambiguously \u2014 see attribution.contradictions." });
    }
    if (analysis.attribution.competingCaseIds.length > 0) {
      plan.conflicts.push({
        caseId: analysis.caseId,
        kind: "competing_case_attribution",
        detail: `Competing with case(s): ${analysis.attribution.competingCaseIds.join(", ")}`
      });
    }
    for (const warning of analysis.pipelineWarnings) {
      plan.warnings.push({ caseId: analysis.caseId, kind: "pipeline_warning", detail: warning });
    }
    if (!input.dryRun) {
      const outcome = {
        caseId: analysis.caseId,
        success: false,
        error: null,
        caseUpsert: null,
        analysis: null,
        policyEvaluation: null,
        attribution: null,
        match: null
      };
      try {
        outcome.caseUpsert = await upsertSalesIntelligenceCase(supabaseClient, analysis.caseId, caseContent, input.deferPublication === true);
        outcome.analysis = await persistCaseAnalysis(
          supabaseClient,
          analysis.caseId,
          conversationInput?.rawWhatsAppExportText ?? "",
          caseAnalysisContent,
          conversationInput?.trustedConversationStartedAt ?? null,
          saleProofFingerprint(analysis),
          input.deferPublication === true,
          {
            caseOwnership: conversationCase.ownership,
            resolvedCustomerId: conversationCase.customerId ?? null,
            managerProductIdentityReviewIds: analysis.managerProductIdentityReviewIds ?? []
          }
        );
        outcome.attribution = await persistAttribution(
          supabaseClient,
          outcome.analysis.analysisId,
          analysis.caseId,
          {
            customerId: conversationCase.customerId,
            customerPhone: conversationCase.customerPhone,
            candidateInvoiceIds: analysis.invoiceCandidateIds,
            branchNameRaw: conversationCase.branchNameRaw,
            activeBasketItems: activeItems.map((item) => ({
              productNameRaw: item.productNameRaw,
              productId: item.productId,
              quantity: item.quantity,
              resolutionStatus: item.resolutionStatus
            })),
            invoiceItemEvidenceSnapshot: attributionItemSnapshot
          },
          mapAttributionRowContent(analysis)
        );
        outcome.match = await persistBasketInvoiceMatch(
          supabaseClient,
          outcome.analysis.analysisId,
          analysis.caseId,
          outcome.attribution.attributionRowId,
          activeItems.map((item) => ({
            productNameRaw: item.productNameRaw,
            productId: item.productId,
            quantity: item.quantity,
            resolutionStatus: item.resolutionStatus
          })),
          mapBasketInvoiceMatchRowContent(analysis),
          selectedInvoiceItemSnapshot
        );
        outcome.policyEvaluation = await persistPolicyEvaluation(
          supabaseClient,
          outcome.analysis.analysisId,
          analysis.caseId,
          analysis,
          currentPolicyConfig
        );
        outcome.success = true;
      } catch (err) {
        outcome.success = false;
        outcome.error = errorText(err);
      }
      caseOutcomes.push(outcome);
    }
  }
  const persistencePlanningMs = Date.now() - planningStart;
  return {
    dryRun: input.dryRun,
    plan,
    caseOutcomes: input.dryRun ? null : caseOutcomes,
    caseAnalyses,
    performance: {
      conversations: effectiveConversations.length,
      cases: caseAnalyses.length,
      customerGroups: groups.length,
      candidateInvoiceFetches,
      previousTheoreticalFetchCount,
      candidateInvoicesEvaluated,
      exclusiveInvoicesResolved: resolvedInvoiceIds.size,
      invoiceClaimsDenied: Array.from(deniedInvoiceIdsByCase.values()).reduce((sum, ids) => sum + ids.size, 0),
      unresolvedInvoiceCompetitions: new Set(finalResolution.unresolvedCompetingSelections.map((item) => item.invoiceId)).size,
      invoiceResolutionIterations,
      purePipelineComputeMs,
      persistencePlanningMs
    }
  };
}

// src/lib/salesIntelligence/persistence/canonicalFollowupProjector.ts
var CANONICAL_FOLLOWUP_PROJECTION_VERSION = "si-canonical-followup-projection-v1";
var CANONICAL_FOLLOWUP_RECONCILE_RPC = "dawaa_reconcile_canonical_followup_actions_v1";
function text3(value) {
  return String(value ?? "").trim();
}
function uuidOrNull(value) {
  const raw = text3(value);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
}
function materializerPriority(priority) {
  if (priority === "high") return "urgent";
  if (priority === "medium") return "important";
  return "normal";
}
function operationalReason(reason) {
  const reasons = {
    stock_unavailable: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u0648\u064A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629 \u0639\u0646\u062F \u0627\u0644\u062A\u0648\u0641\u0631",
    stock_check_pending: "\u0641\u062D\u0635 \u0627\u0644\u062A\u0648\u0641\u0631 \u0645\u0627 \u0632\u0627\u0644 \u0645\u0639\u0644\u0642\u064B\u0627 \u0648\u064A\u062D\u062A\u0627\u062C \u0631\u062F \u0644\u0644\u0639\u0645\u064A\u0644",
    customer_asked_to_wait: "\u0627\u0644\u0639\u0645\u064A\u0644 \u0637\u0644\u0628 \u0627\u0644\u0627\u0646\u062A\u0638\u0627\u0631 \u0648\u064A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629",
    customer_considering: "\u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0627 \u0632\u0627\u0644 \u064A\u062F\u0631\u0633 \u0627\u0644\u0627\u062E\u062A\u064A\u0627\u0631 \u0648\u064A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629",
    price_objection: "\u0627\u0639\u062A\u0631\u0627\u0636 \u0627\u0644\u0633\u0639\u0631 \u0645\u0627 \u0632\u0627\u0644 \u0645\u0641\u062A\u0648\u062D\u064B\u0627 \u0648\u064A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629 \u0645\u0646\u0627\u0633\u0628\u0629",
    alternative_open: "\u0627\u0644\u0628\u062F\u064A\u0644 \u0645\u0639\u0631\u0648\u0636 \u0648\u0642\u0631\u0627\u0631 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0627 \u0632\u0627\u0644 \u0645\u0641\u062A\u0648\u062D\u064B\u0627",
    prescription_incomplete: "\u062A\u0641\u0627\u0635\u064A\u0644 \u0627\u0644\u0631\u0648\u0634\u062A\u0629 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629 \u0648\u062A\u062D\u062A\u0627\u062C \u0627\u0633\u062A\u0643\u0645\u0627\u0644\u064B\u0627",
    staff_promised_check: "\u062A\u0645 \u0648\u0639\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u0648\u064A\u062C\u0628 \u0627\u0633\u062A\u0643\u0645\u0627\u0644 \u0627\u0644\u0631\u062F",
    callback_requested: "\u0627\u0644\u0639\u0645\u064A\u0644 \u0637\u0644\u0628 \u0645\u0639\u0627\u0648\u062F\u0629 \u0627\u0644\u062A\u0648\u0627\u0635\u0644 \u0641\u064A \u0645\u0648\u0639\u062F \u0645\u062D\u062F\u062F",
    delivery_unresolved: "\u062D\u0627\u0644\u0629 \u0627\u0644\u062A\u0648\u0635\u064A\u0644 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645\u0629 \u0648\u062A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629",
    customer_no_response: "\u0627\u0644\u0639\u0645\u064A\u0644 \u0644\u0645 \u064A\u0631\u062F \u0628\u0639\u062F \u0648\u064A\u062D\u062A\u0627\u062C \u0645\u062D\u0627\u0648\u0644\u0629 \u0645\u062A\u0627\u0628\u0639\u0629 \u0648\u0627\u062D\u062F\u0629",
    staff_no_response: "\u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0627 \u0632\u0627\u0644 \u0628\u062F\u0648\u0646 \u0631\u062F \u0648\u064A\u062D\u062A\u0627\u062C \u0627\u0633\u062A\u0643\u0645\u0627\u0644\u064B\u0627"
  };
  return reasons[reason];
}
function buildCanonicalFollowupActionRows(analyses, sources) {
  const sourceById = new Map(sources.map((source) => [text3(source.id), source]));
  const byIdentity = /* @__PURE__ */ new Map();
  const skipped = [];
  for (const analysis of analyses) {
    const sourceId = text3(analysis.conversationId);
    const source = sourceById.get(sourceId);
    for (const opportunity of analysis.followUp.opportunities) {
      if (opportunity.status !== "actionable") continue;
      if (opportunity.blocker) {
        skipped.push({
          caseId: analysis.caseId,
          followUpKey: opportunity.followUpKey,
          reason: "blocked"
        });
        continue;
      }
      if (!source) {
        skipped.push({
          caseId: analysis.caseId,
          followUpKey: opportunity.followUpKey,
          reason: "missing_source"
        });
        continue;
      }
      const customerName = text3(source.customer_name);
      const branch = text3(analysis.conversationCase.branchNameRaw);
      if (!customerName) {
        skipped.push({
          caseId: analysis.caseId,
          followUpKey: opportunity.followUpKey,
          reason: "missing_customer_name"
        });
        continue;
      }
      if (!branch) {
        skipped.push({
          caseId: analysis.caseId,
          followUpKey: opportunity.followUpKey,
          reason: "missing_branch"
        });
        continue;
      }
      const explicitAssignedStaffId = uuidOrNull(opportunity.assignedStaffId);
      const row = {
        source_id: sourceId,
        action_key: `canonical-followup:${opportunity.followUpKey}`,
        action_type: "customer_followup",
        status: "ready",
        work_status: "unassigned",
        auto_eligible: false,
        branch,
        customer_id: uuidOrNull(opportunity.customerId),
        customer_code: text3(source.customer_code) || null,
        customer_name: customerName,
        customer_phone: text3(analysis.conversationCase.customerPhone) || null,
        product_id: uuidOrNull(opportunity.productId),
        product_name: text3(opportunity.productRaw) || null,
        quantity: opportunity.quantity == null ? null : Number(opportunity.quantity),
        due_at: text3(opportunity.dueAt) || null,
        reason: operationalReason(opportunity.reason),
        evidence: [...opportunity.evidenceMessageIds],
        payload: {
          canonicalProjectionVersion: CANONICAL_FOLLOWUP_PROJECTION_VERSION,
          caseId: analysis.caseId,
          followUpKey: opportunity.followUpKey,
          canonicalReason: opportunity.reason,
          priority: materializerPriority(opportunity.priority),
          canonicalPriority: opportunity.priority,
          duePolicy: opportunity.duePolicy,
          requestedDelayDays: opportunity.requestedDelayDays,
          assignedRole: opportunity.assignedRole,
          goal: opportunity.goal,
          nextBestAction: opportunity.nextBestAction,
          demandKey: opportunity.demandKey,
          evidenceMessageIds: [...opportunity.evidenceMessageIds],
          confidenceLevel: opportunity.confidence.level
        },
        followup_identity: opportunity.followUpKey,
        assigned_to_id: explicitAssignedStaffId,
        assigned_to_name: explicitAssignedStaffId ? text3(opportunity.assignedStaffName) || null : null,
        created_by: CANONICAL_FOLLOWUP_PROJECTION_VERSION
      };
      const existing = byIdentity.get(opportunity.followUpKey);
      if (existing) {
        if (existing.source_id !== row.source_id || existing.payload.caseId !== row.payload.caseId) {
          throw new Error(`canonical_followup_identity_collision:${opportunity.followUpKey}`);
        }
        continue;
      }
      byIdentity.set(opportunity.followUpKey, row);
    }
  }
  return { rows: [...byIdentity.values()], skipped };
}
async function projectCanonicalFollowupsToActions(supabaseClient, analyses, sources, publications) {
  const built = buildCanonicalFollowupActionRows(analyses, sources);
  if (built.skipped.some((row) => row.reason !== "blocked")) {
    throw new Error("canonical_followup_projection_metadata_incomplete");
  }
  const result = { ...built, inserted: 0, existing: 0, updated: 0, withdrawn: 0 };
  const publishedSources = new Set(publications.map((row) => row.sourceId));
  if (publishedSources.size !== publications.length || analyses.some((row) => !publishedSources.has(row.conversationId))) {
    throw new Error("canonical_followup_publication_incomplete");
  }
  for (const publication of publications) {
    const sourceAnalyses = analyses.filter((row) => row.conversationId === publication.sourceId);
    const caseIds = sourceAnalyses.map((row) => row.caseId);
    if (new Set(caseIds).size !== caseIds.length || Object.keys(publication.analysisIds).length !== caseIds.length || caseIds.some((id) => !uuidOrNull(publication.analysisIds[id]))) {
      throw new Error("canonical_followup_publication_incomplete");
    }
    const rows = built.rows.filter((row) => row.source_id === publication.sourceId).map((row) => ({
      ...row,
      payload: { ...row.payload, canonicalAnalysisId: publication.analysisIds[String(row.payload.caseId)] }
    }));
    const { data, error } = await supabaseClient.rpc(CANONICAL_FOLLOWUP_RECONCILE_RPC, {
      p_source_id: publication.sourceId,
      p_analysis_ids: publication.analysisIds,
      p_rows: rows
    });
    if (error) throw error;
    if (data?.ok !== true) throw new Error(`canonical_followup_reconcile_failed:${data?.status || "empty_result"}`);
    for (const key of ["inserted", "existing", "updated", "withdrawn"]) {
      if (!Number.isSafeInteger(data[key]) || data[key] < 0) {
        throw new Error("canonical_followup_reconcile_invalid_result");
      }
      result[key] += data[key];
    }
  }
  return result;
}

// src/lib/salesIntelligence/persistence/canonicalCustomerRequestProjector.ts
var CANONICAL_CUSTOMER_REQUEST_PROJECTION_VERSION = "si-canonical-customer-request-projection-v1";
function text4(value) {
  return String(value ?? "").trim();
}
function uuidOrNull2(value) {
  const raw = text4(value);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
}
var IDENTITY_PENDING_BLOCKERS = /* @__PURE__ */ new Set(["product_identity_unresolved", "customer_identity_unresolved", "quantity_conflict"]);
function isIdentityPending(request) {
  return request.status === "review_required" && Boolean(request.blockers?.length) && request.blockers.every((blocker) => IDENTITY_PENDING_BLOCKERS.has(blocker));
}
function confidencePercent(score) {
  const numeric = Number(score);
  if (!Number.isFinite(numeric)) return 0;
  const scaled = numeric <= 1 ? numeric * 100 : numeric;
  return Math.max(0, Math.min(100, Math.round(scaled)));
}
function buildCanonicalCustomerRequestActionRows(analyses, sources) {
  const sourceById = new Map(sources.map((source) => [text4(source.id), source]));
  const byIdentity = /* @__PURE__ */ new Map();
  const skipped = [];
  for (const analysis of analyses) {
    const assessment7 = analysis.customerRequestAssessment;
    if (!assessment7 || assessment7.caseId !== analysis.caseId) {
      skipped.push({ caseId: analysis.caseId, requestKey: "", reason: "missing_canonical_assessment" });
      continue;
    }
    const sourceId = text4(analysis.conversationId);
    const source = sourceById.get(sourceId);
    for (const request of assessment7.requests) {
      if (request.status !== "qualified" && !isIdentityPending(request)) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "not_qualified" });
        continue;
      }
      if (!source) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "missing_source" });
        continue;
      }
      const customerName = text4(source.customer_name);
      const branch = text4(analysis.conversationCase.branchNameRaw);
      const staffId = uuidOrNull2(source.staff_id);
      const customerId = uuidOrNull2(request.customerId);
      const productId = uuidOrNull2(request.productId);
      const product = analysis.customerNeed.products.find((row2) => row2.key === request.productKey) ?? null;
      const productCode = text4(product?.productCode);
      const productName = text4(product?.canonicalName || request.productRaw);
      const demand = analysis.unavailableDemand.find((row2) => row2.demandKey === request.demandKey) ?? null;
      if (!customerName) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "missing_customer_name" });
        continue;
      }
      if (!branch) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "missing_branch" });
        continue;
      }
      if (!isOperatingBranch(branch)) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "non_transaction_branch" });
        continue;
      }
      if (!staffId) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "missing_staff_identity" });
        continue;
      }
      const evidenceStaffIds = (analysis.caseIntelligence?.staff?.participants ?? []).map((participant) => uuidOrNull2(participant.staffId)).filter((id) => Boolean(id));
      if (evidenceStaffIds.some((id) => id !== staffId)) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "staff_evidence_conflict" });
        continue;
      }
      const identityBlockers = [
        ...customerId ? [] : ["customer_identity_unresolved"],
        ...productId ? [] : ["product_identity_unresolved"],
        ...productCode ? [] : ["product_code_missing"],
        ...(request.blockers || []).filter((blocker) => blocker === "quantity_conflict")
      ];
      if (!productName) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "missing_product_identity" });
        continue;
      }
      const timeline = parseWhatsAppExport(text4(source.raw_text));
      if (!timeline.length) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "missing_timeline" });
        continue;
      }
      const evidenceAt = demand?.requestedAt ? new Date(demand.requestedAt) : null;
      if (!evidenceAt || !Number.isFinite(evidenceAt.getTime())) {
        skipped.push({ caseId: analysis.caseId, requestKey: request.requestKey, reason: "invalid_evidence_time" });
        continue;
      }
      const operation = stableOperationIdentity({
        timeline: timeline.map((message2) => ({
          timestamp: message2.timestamp,
          direction: message2.direction,
          sender: message2.sender,
          text: message2.text,
          kind: message2.kind,
          mediaPlaceholder: message2.mediaPlaceholder
        })),
        evidenceAt,
        operationType: "customer_request",
        reasonKey: productName
      });
      const row = {
        source_id: sourceId,
        action_key: `canonical-request:${operation.identity}`,
        action_type: "customer_request",
        status: "proposed",
        work_status: "unassigned",
        auto_eligible: false,
        confidence: confidencePercent(request.confidence.score),
        branch,
        customer_id: customerId,
        customer_code: text4(source.customer_code) || null,
        customer_name: customerName,
        customer_phone: text4(analysis.conversationCase.customerPhone) || null,
        staff_id: staffId,
        staff_name: null,
        product_id: productId,
        product_code: productCode || null,
        product_name: productName,
        quantity: request.quantity == null ? null : Number(request.quantity),
        due_at: null,
        reason: identityBlockers.length ? "\u0635\u0646\u0641 \u0645\u0637\u0644\u0648\u0628 \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u062B\u0628\u062A \u0639\u062F\u0645 \u062A\u0648\u0641\u0631\u0647\u061B \u064A\u062D\u062A\u0627\u062C \u0631\u0628\u0637 \u0627\u0644\u0635\u0646\u0641 \u0623\u0648 \u0627\u0644\u0639\u0645\u064A\u0644 \u0642\u0628\u0644 \u0627\u0639\u062A\u0645\u0627\u062F \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0637\u0644\u0628." : "\u0635\u0646\u0641 \u0645\u0637\u0644\u0648\u0628 \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u062B\u0628\u062A \u0639\u062F\u0645 \u062A\u0648\u0641\u0631\u0647 \u0648\u064A\u062D\u062A\u0627\u062C \u0627\u0639\u062A\u0645\u0627\u062F \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0637\u0644\u0628.",
        evidence: [...request.evidenceMessageIds],
        payload: {
          canonicalProjectionVersion: CANONICAL_CUSTOMER_REQUEST_PROJECTION_VERSION,
          caseId: analysis.caseId,
          requestKey: request.requestKey,
          demandKey: request.demandKey,
          canonicalReason: request.reason,
          priority: request.priority,
          evidenceMessageIds: [...request.evidenceMessageIds],
          confidenceLevel: request.confidence.level,
          approvalRequired: true,
          // When the customer asked, from the conversation timeline (request capture matching).
          requestedAt: evidenceAt.toISOString(),
          qualification: request.status,
          identityBlockers
        },
        followup_identity: operation.identity,
        created_by: CANONICAL_CUSTOMER_REQUEST_PROJECTION_VERSION
      };
      const existing = byIdentity.get(operation.identity);
      if (existing) {
        if (existing.source_id !== row.source_id) {
          throw new Error(`canonical_customer_request_identity_collision:${operation.identity}`);
        }
        continue;
      }
      byIdentity.set(operation.identity, row);
    }
  }
  return { rows: [...byIdentity.values()], skipped };
}
async function projectCanonicalCustomerRequestsToActions(supabaseClient, analyses, sources) {
  const built = buildCanonicalCustomerRequestActionRows(analyses, sources);
  if (!built.rows.length) return { ...built, inserted: 0, existing: 0 };
  const identities = built.rows.map((row) => row.followup_identity);
  const { data: existingRows, error: existingError } = await supabaseClient.from("whatsapp_conversation_actions").select("id,followup_identity,status,target_table,target_id,customer_id,product_id,product_code,payload").in("followup_identity", identities);
  if (existingError) throw existingError;
  const existingByIdentity = new Map(
    (existingRows || []).filter((row) => text4(row.followup_identity)).map((row) => [text4(row.followup_identity), row])
  );
  const existing = new Set(existingByIdentity.keys());
  let inserted = 0;
  for (const row of built.rows) {
    const current = existingByIdentity.get(row.followup_identity);
    if (current) {
      const pending = text4(current.status) === "proposed" && (!text4(current.customer_id) || !text4(current.product_id) || !text4(current.product_code));
      const resolvesMore = !text4(current.customer_id) && row.customer_id || !text4(current.product_id) && row.product_id || !text4(current.product_code) && row.product_code;
      if (pending && resolvesMore) {
        const { error: fillError } = await supabaseClient.from("whatsapp_conversation_actions").update({
          customer_id: row.customer_id,
          product_id: row.product_id,
          product_code: row.product_code,
          product_name: row.product_name,
          reason: row.reason,
          payload: { ...current.payload || {}, ...row.payload }
        }).eq("id", text4(current.id)).eq("status", "proposed");
        if (fillError) throw fillError;
      }
      continue;
    }
    const { error } = await supabaseClient.from("whatsapp_conversation_actions").insert(row);
    if (!error) {
      inserted += 1;
      existing.add(row.followup_identity);
      continue;
    }
    if (String(error.code || "") !== "23505") throw error;
    const { data: raced, error: raceReadError } = await supabaseClient.from("whatsapp_conversation_actions").select("id,followup_identity").eq("followup_identity", row.followup_identity).maybeSingle();
    if (raceReadError) throw raceReadError;
    if (!raced) throw error;
    existing.add(row.followup_identity);
  }
  return {
    ...built,
    inserted,
    existing: built.rows.length - inserted
  };
}

// src/lib/salesIntelligence/persistence/canonicalComplaintProjector.ts
var CANONICAL_COMPLAINT_PROJECTION_VERSION = "si-canonical-complaint-projection-v1";
function text5(value) {
  return String(value ?? "").trim();
}
function uuidOrNull3(value) {
  const raw = text5(value);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
}
function complaintConfidence(value) {
  return value === "high" ? 95 : value === "medium" ? 80 : 65;
}
function firstEvidenceAt(analysis, evidenceIds) {
  const wanted = new Set(evidenceIds.map(String));
  const values = analysis.caseIntelligence.interaction.messages.filter((message2) => wanted.has(String(message2.id))).map((message2) => new Date(message2.at)).filter((value) => Number.isFinite(value.getTime())).sort((a, b) => a.getTime() - b.getTime());
  return values[0] ?? null;
}
function buildCanonicalComplaintActionRows(analyses, sources) {
  const sourceById = new Map(sources.map((source) => [text5(source.id), source]));
  const byIdentity = /* @__PURE__ */ new Map();
  const skipped = [];
  const ordered4 = [...analyses].sort((a, b) => String(a.conversationId).localeCompare(String(b.conversationId)) || String(a.caseId).localeCompare(String(b.caseId)));
  for (const analysis of ordered4) {
    const complaint = analysis.complaintAssessment;
    if (!complaint || complaint.caseId !== analysis.caseId) {
      skipped.push({ caseId: analysis.caseId, reason: "missing_canonical_assessment" });
      continue;
    }
    if (!["detected", "recovery_attempted", "unresolved"].includes(complaint.state)) {
      if (complaint.state !== "none") {
        skipped.push({ caseId: analysis.caseId, reason: "not_actionable" });
      }
      continue;
    }
    const sourceId = text5(analysis.conversationId);
    const source = sourceById.get(sourceId);
    if (!source) {
      skipped.push({ caseId: analysis.caseId, reason: "missing_source" });
      continue;
    }
    const customerName = text5(source.customer_name);
    const branch = text5(analysis.conversationCase.branchNameRaw);
    if (!customerName) {
      skipped.push({ caseId: analysis.caseId, reason: "missing_customer_name" });
      continue;
    }
    if (!branch) {
      skipped.push({ caseId: analysis.caseId, reason: "missing_branch" });
      continue;
    }
    const timeline = parseWhatsAppExport(text5(source.raw_text));
    if (!timeline.length) {
      skipped.push({ caseId: analysis.caseId, reason: "missing_timeline" });
      continue;
    }
    const evidenceAt = firstEvidenceAt(analysis, complaint.complaintMessageIds);
    if (!evidenceAt) {
      skipped.push({ caseId: analysis.caseId, reason: "missing_complaint_time" });
      continue;
    }
    const operationTimeline = timeline.map((message2) => ({
      timestamp: message2.timestamp,
      direction: message2.direction,
      sender: message2.sender,
      text: message2.text,
      kind: message2.kind,
      mediaPlaceholder: message2.mediaPlaceholder
    }));
    let operation = stableOperationIdentity({
      timeline: operationTimeline,
      evidenceAt,
      operationType: "complaint_followup",
      reasonKey: null
    });
    const claimed = byIdentity.get(operation.identity);
    if (claimed && claimed.source_id === sourceId && claimed.payload.caseId !== analysis.caseId) {
      operation = stableOperationIdentity({
        timeline: operationTimeline,
        evidenceAt,
        operationType: "complaint_followup",
        reasonKey: `complaint-at-${evidenceAt.toISOString()}`
      });
    }
    const customerId = uuidOrNull3(analysis.conversationCase.customerId);
    const row = {
      source_id: sourceId,
      action_key: `canonical-complaint:${operation.identity}`,
      action_type: "complaint_followup",
      status: customerId || text5(source.customer_code) ? "ready" : "proposed",
      work_status: "unassigned",
      auto_eligible: false,
      confidence: complaintConfidence(complaint.confidence),
      branch,
      customer_id: customerId,
      customer_code: text5(source.customer_code) || null,
      customer_name: customerName,
      customer_phone: text5(analysis.conversationCase.customerPhone) || null,
      due_at: evidenceAt.toISOString(),
      reason: complaint.state === "recovery_attempted" ? "\u0628\u062F\u0623\u062A \u0645\u0639\u0627\u0644\u062C\u0629 \u0634\u0643\u0648\u0649 \u0627\u0644\u0639\u0645\u064A\u0644 \u0644\u0643\u0646 \u0644\u0627 \u064A\u0648\u062C\u062F \u0625\u063A\u0644\u0627\u0642 \u0635\u0631\u064A\u062D\u061B \u062A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629 \u0631\u0636\u0627 \u0627\u0644\u0639\u0645\u064A\u0644." : "\u0634\u0643\u0648\u0649 \u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645\u0629 \u0648\u062A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621.",
      evidence: [...complaint.evidenceMessageIds],
      payload: {
        canonicalProjectionVersion: CANONICAL_COMPLAINT_PROJECTION_VERSION,
        caseId: analysis.caseId,
        canonicalComplaintState: complaint.state,
        complaintRuleIds: [...complaint.ruleIds],
        complaintMessageIds: [...complaint.complaintMessageIds],
        staffResponseMessageIds: [...complaint.staffResponseMessageIds],
        apologyMessageIds: [...complaint.apologyMessageIds],
        remedyAttemptMessageIds: [...complaint.remedyAttemptMessageIds],
        hostileResponseMessageIds: [...complaint.hostileResponseMessageIds],
        resolutionMessageIds: [...complaint.resolutionMessageIds],
        ownerRole: "customer_service",
        priority: complaint.hostileResponseMessageIds.length ? "urgent" : "important",
        reviewRequired: true
      },
      followup_identity: operation.identity,
      assigned_to_id: null,
      assigned_to_name: null,
      created_by: CANONICAL_COMPLAINT_PROJECTION_VERSION
    };
    const existing = byIdentity.get(operation.identity);
    if (existing) {
      if (existing.source_id !== row.source_id) {
        throw new Error(`canonical_complaint_identity_collision:${operation.identity}`);
      }
      continue;
    }
    byIdentity.set(operation.identity, row);
  }
  return { rows: [...byIdentity.values()], skipped };
}
var LEGACY_WORK_FIELDS = [
  "assigned_at",
  "started_at",
  "completed_at",
  "outcome",
  "outcome_note",
  "last_followup_at",
  "next_followup_at",
  "recovered_at",
  "recovered_invoice_id",
  "assigned_to_id",
  "assigned_to_name",
  "target_table",
  "target_id"
];
var LEGACY_SELECT = [
  "id",
  "source_id",
  "action_key",
  "action_type",
  "status",
  "work_status",
  "updated_at",
  "payload",
  "evidence",
  "followup_attempts",
  ...LEGACY_WORK_FIELDS
].join(",");
async function withdrawReplacedLegacyComplaints(client, rows) {
  const sourceIds = [...new Set(rows.map((row) => row.source_id))];
  const { data, error } = await client.from("whatsapp_conversation_actions").select(LEGACY_SELECT).in("source_id", sourceIds).eq("action_key", "complaint-followup").eq("action_type", "complaint_followup").in("status", ["ready", "proposed"]);
  if (error) throw error;
  for (const legacy of data || []) {
    const evidence = Array.isArray(legacy.evidence) ? legacy.evidence.map(String) : [];
    const replacements = rows.filter((row) => row.source_id === legacy.source_id && row.payload.complaintMessageIds.some((id) => evidence.includes(id)));
    if (replacements.length !== 1) throw new Error("canonical_complaint_legacy_evidence_requires_review");
    const replacement = replacements[0];
    if (legacy.work_status !== "unassigned" || LEGACY_WORK_FIELDS.some((key) => legacy[key] != null) || Number(legacy.followup_attempts || 0) !== 0) {
      throw new Error("canonical_complaint_legacy_work_requires_review");
    }
    const payload = {
      ...legacy.payload || {},
      canonicalLifecycle: "withdrawn",
      canonicalWithdrawalReason: "replaced_by_canonical_complaint",
      canonicalReplacementIdentity: replacement.followup_identity
    };
    let update = client.from("whatsapp_conversation_actions").update({ status: "dismissed", auto_eligible: false, payload, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", legacy.id).eq("source_id", legacy.source_id).eq("action_key", "complaint-followup").eq("action_type", "complaint_followup").eq("status", legacy.status).eq("work_status", "unassigned").eq("updated_at", legacy.updated_at);
    for (const key of LEGACY_WORK_FIELDS) update = update.is(key, null);
    update = legacy.followup_attempts == null ? update.is("followup_attempts", null) : update.eq("followup_attempts", 0);
    const { data: changed, error: updateError } = await update.select("id").maybeSingle();
    if (updateError) throw updateError;
    if (changed) continue;
    const { data: raced, error: raceError } = await client.from("whatsapp_conversation_actions").select("status,payload").eq("id", legacy.id).maybeSingle();
    if (raceError) throw raceError;
    if (raced?.status !== "dismissed" || raced.payload?.canonicalWithdrawalReason !== "replaced_by_canonical_complaint" || raced.payload?.canonicalReplacementIdentity !== replacement.followup_identity) {
      throw new Error("canonical_complaint_legacy_concurrent_work_requires_review");
    }
  }
}
async function withdrawNoLongerActionableCanonicalComplaints(client, analyses) {
  const inactiveCases = analyses.filter(
    (analysis) => uuidOrNull3(analysis.conversationId) !== null && analysis.complaintAssessment?.caseId === analysis.caseId && !["detected", "recovery_attempted", "unresolved"].includes(analysis.complaintAssessment.state)
  );
  for (const analysis of inactiveCases) {
    const { data, error } = await client.from("whatsapp_conversation_actions").select(LEGACY_SELECT + ",created_by,auto_eligible").eq("source_id", analysis.conversationId).eq("action_type", "complaint_followup").in("status", ["ready", "proposed"]);
    if (error) throw error;
    for (const row of data || []) {
      if (row.created_by !== CANONICAL_COMPLAINT_PROJECTION_VERSION || row.payload?.canonicalProjectionVersion !== CANONICAL_COMPLAINT_PROJECTION_VERSION || row.payload?.caseId !== analysis.caseId) continue;
      if (row.work_status !== "unassigned" || LEGACY_WORK_FIELDS.some((key) => row[key] != null) || Number(row.followup_attempts || 0) !== 0) {
        throw new Error("canonical_complaint_stale_proposal_has_human_work");
      }
      const updated = {
        status: "dismissed",
        auto_eligible: false,
        updated_at: (/* @__PURE__ */ new Date()).toISOString(),
        payload: {
          ...row.payload,
          canonicalLifecycle: "withdrawn",
          canonicalWithdrawalReason: "canonical_complaint_no_longer_actionable"
        }
      };
      let update = client.from("whatsapp_conversation_actions").update(updated).eq("id", row.id).eq("source_id", analysis.conversationId).eq("action_type", "complaint_followup").eq("status", row.status).eq("work_status", "unassigned").eq("updated_at", row.updated_at);
      for (const key of LEGACY_WORK_FIELDS) update = update.is(key, null);
      update = row.followup_attempts == null ? update.is("followup_attempts", null) : update.eq("followup_attempts", 0);
      const { data: changed, error: updateError } = await update.select("id").maybeSingle();
      if (updateError) throw updateError;
      if (!changed) {
        const { data: latest, error: latestError } = await client.from("whatsapp_conversation_actions").select("status,payload").eq("id", row.id).maybeSingle();
        if (latestError) throw latestError;
        if (latest?.status !== "dismissed" || latest.payload?.canonicalWithdrawalReason !== "canonical_complaint_no_longer_actionable") {
          throw new Error("canonical_complaint_stale_proposal_concurrent_work_requires_review");
        }
      }
    }
  }
}
async function projectCanonicalComplaintsToActions(supabaseClient, analyses, sources) {
  const built = buildCanonicalComplaintActionRows(analyses, sources);
  await withdrawNoLongerActionableCanonicalComplaints(supabaseClient, analyses);
  if (!built.rows.length) return { ...built, inserted: 0, existing: 0 };
  await withdrawReplacedLegacyComplaints(supabaseClient, built.rows);
  const identities = built.rows.map((row) => row.followup_identity);
  const { data: existingRows, error: existingError } = await supabaseClient.from("whatsapp_conversation_actions").select("id,source_id,action_type,followup_identity,status,target_table,target_id").in("followup_identity", identities);
  if (existingError) throw existingError;
  for (const existingRow of existingRows || []) {
    const expected = built.rows.find((row) => row.followup_identity === existingRow.followup_identity);
    if (!expected || existingRow.source_id !== expected.source_id || existingRow.action_type !== "complaint_followup") {
      throw new Error("canonical_complaint_identity_collision");
    }
  }
  const existing = new Set(
    (existingRows || []).map((row) => text5(row.followup_identity)).filter(Boolean)
  );
  let inserted = 0;
  for (const row of built.rows) {
    if (existing.has(row.followup_identity)) continue;
    const { error } = await supabaseClient.from("whatsapp_conversation_actions").insert(row);
    if (!error) {
      inserted += 1;
      existing.add(row.followup_identity);
      continue;
    }
    if (String(error.code || "") !== "23505") throw error;
    const { data: raced, error: raceReadError } = await supabaseClient.from("whatsapp_conversation_actions").select("id,followup_identity").eq("followup_identity", row.followup_identity).maybeSingle();
    if (raceReadError) throw raceReadError;
    if (!raced) throw error;
    existing.add(row.followup_identity);
  }
  return {
    ...built,
    inserted,
    existing: built.rows.length - inserted
  };
}

// src/lib/salesIntelligence/trustedInvoiceEvidenceBridge.ts
function resolveTrustedInvoiceEvidenceFromReviewSource(input) {
  const reviewerConfirmed = input.reviewerConfirmed === true;
  const invoiceLinkConfirmed = input.invoiceLinkConfirmed === true;
  const confirmedInvoiceId = String(input.confirmedInvoiceId || "").trim();
  const confirmedBy = String(input.confirmedBy || "").trim();
  const confirmedAt = String(input.confirmedAt || "").trim();
  const confirmedInvoiceNumber = String(input.confirmedInvoiceNumber || "").trim() || null;
  if (invoiceLinkConfirmed && confirmedInvoiceId && confirmedBy && confirmedAt) {
    const ruleIds2 = [
      "trusted_invoice.eligible.manual_invoice_link_confirmation",
      "trusted_invoice.rule.exact_invoice_id_confirmed",
      "trusted_invoice.rule.confirmed_by_present",
      "trusted_invoice.rule.confirmed_at_present",
      "trusted_invoice.rule.legacy_suggestion_does_not_override_manual_confirmation"
    ];
    return {
      trustedInvoiceId: confirmedInvoiceId,
      trustedInvoiceNumber: confirmedInvoiceNumber,
      trustedInvoiceBranch: input.branch || null,
      source: "whatsapp_review_sources",
      evidenceType: "manual_invoice_link_confirmation",
      reviewerConfirmed,
      ruleIds: ruleIds2,
      confidence: { level: "proven", score: 1, ruleIds: ruleIds2, evidence: [] }
    };
  }
  const ruleIds = [
    "trusted_invoice.ineligible.no_invoice_specific_confirmation_source"
  ];
  if (!input.matchedInvoiceId) ruleIds.push("trusted_invoice.ineligible.no_matched_invoice");
  if (!invoiceLinkConfirmed) ruleIds.push("trusted_invoice.ineligible.invoice_link_not_confirmed");
  if (invoiceLinkConfirmed && !confirmedInvoiceId) ruleIds.push("trusted_invoice.ineligible.confirmed_invoice_id_missing");
  if (invoiceLinkConfirmed && !confirmedBy) ruleIds.push("trusted_invoice.ineligible.confirmed_by_missing");
  if (invoiceLinkConfirmed && !confirmedAt) ruleIds.push("trusted_invoice.ineligible.confirmed_at_missing");
  if (input.invoiceMatchStatus !== "verified") ruleIds.push("trusted_invoice.ineligible.match_status_not_verified");
  if (!reviewerConfirmed) {
    ruleIds.push("trusted_invoice.ineligible.reviewer_not_confirmed");
  } else {
    ruleIds.push("trusted_invoice.ineligible.overall_review_confirmation_not_invoice_confirmation");
  }
  if (reviewerConfirmed && !input.reviewerId) {
    ruleIds.push("trusted_invoice.ineligible.reviewer_id_missing");
  }
  return {
    trustedInvoiceId: null,
    trustedInvoiceNumber: null,
    trustedInvoiceBranch: null,
    source: "none",
    evidenceType: "none",
    reviewerConfirmed,
    ruleIds,
    confidence: { level: "unknown", score: 0, ruleIds, evidence: [] }
  };
}

// src/lib/salesIntelligence/persistence/reviewSourceBatchAdapter.ts
var REVIEW_SOURCE_BATCH_INPUT_COLUMNS = [
  "id",
  "raw_text",
  "conversation_started_at",
  "customer_id",
  "customer_phone",
  "customer_name",
  "customer_code",
  "branch",
  "staff_id",
  "staff_link_confirmed",
  "matched_invoice_id",
  "matched_invoice_number",
  "invoice_match_status",
  "reviewer_confirmed",
  "reviewer_id",
  "invoice_link_confirmed",
  "invoice_link_confirmed_invoice_id",
  "invoice_link_confirmed_invoice_number",
  "invoice_link_confirmed_by",
  "invoice_link_confirmed_at"
];
function reviewSourceRowToBatchConversation(row) {
  const trustedEvidence = resolveTrustedInvoiceEvidenceFromReviewSource({
    sourceId: row.id,
    matchedInvoiceId: row.matched_invoice_id ?? null,
    matchedInvoiceNumber: row.matched_invoice_number ?? null,
    invoiceMatchStatus: row.invoice_match_status ?? null,
    reviewerConfirmed: row.reviewer_confirmed ?? null,
    reviewerId: row.reviewer_id ?? null,
    branch: row.branch ?? null,
    invoiceLinkConfirmed: row.invoice_link_confirmed ?? null,
    confirmedInvoiceId: row.invoice_link_confirmed_invoice_id ?? null,
    confirmedInvoiceNumber: row.invoice_link_confirmed_invoice_number ?? null,
    confirmedBy: row.invoice_link_confirmed_by ?? null,
    confirmedAt: row.invoice_link_confirmed_at ?? null
  });
  return {
    conversationId: row.id,
    sourceCaseIdV22: row.source_case_id_v22 ?? null,
    rawWhatsAppExportText: row.raw_text ?? "",
    trustedConversationStartedAt: row.conversation_started_at ?? null,
    customerIdHint: row.customer_id ?? null,
    customerPhoneHint: row.customer_phone ?? null,
    customerNameHint: row.customer_name ?? null,
    customerCodeHint: normalizeDawaaCustomerCode(row.customer_code) || extractTrailingCustomerCodeFromDisplayName(row.customer_name) || null,
    branchNameRawHint: row.branch ?? null,
    knownStaffIds: row.staff_id ? [String(row.staff_id)] : [],
    managerConfirmedStaffId: row.staff_link_confirmed === true && row.staff_id ? String(row.staff_id) : null,
    legacyMatchedInvoiceId: row.matched_invoice_id ?? null,
    legacyMatchedInvoiceNumber: row.matched_invoice_number ?? null,
    trustedInvoiceId: trustedEvidence.trustedInvoiceId,
    trustedInvoiceNumber: trustedEvidence.trustedInvoiceNumber
  };
}

// src/lib/salesIntelligence/persistence/followupPurchaseClosureGuard.ts
var MESSAGE_TIME = /^(?:case:)?([0-9]{13})(?:-|$)/;
function messageTimeKey(value) {
  return MESSAGE_TIME.exec(String(value ?? "").trim())?.[1] ?? null;
}
function resolveActionCaseId(action, cases) {
  const payloadCaseId = String(action.payloadCaseId ?? "").trim();
  if (payloadCaseId) {
    return cases.some((c) => c.caseId === payloadCaseId) ? { caseId: payloadCaseId, basis: "payload_case_id" } : { caseId: null, basis: "unresolved" };
  }
  const anchors = new Set(
    (action.evidence ?? []).map(messageTimeKey).filter((key) => Boolean(key))
  );
  if (!anchors.size) return { caseId: null, basis: "unresolved" };
  const matched = cases.filter(
    (c) => c.messageIds.some((id) => anchors.has(messageTimeKey(id) ?? ""))
  );
  if (matched.length === 1) return { caseId: matched[0].caseId, basis: "evidence_message_time" };
  return { caseId: null, basis: matched.length ? "ambiguous" : "unresolved" };
}

// src/lib/salesIntelligence/persistence/canonicalSourceGate.ts
var CANONICAL_SOURCE_GATE_CODES = {
  nonCanonical: "blocked_non_canonical_source",
  missingCase: "blocked_missing_canonical_case",
  ambiguousCase: "blocked_ambiguous_canonical_case"
};
var SIBLING_LIMIT = 1e3;
var V22_LOOKUP_CONCURRENCY = 4;
var V22_ID_CHUNK = 40;
function time2(value) {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}
function containedSiblingIds(source, siblings) {
  const fileName = String(source.source_filename || "");
  const rawText = String(source.raw_text || "");
  const start = time2(source.conversation_started_at);
  const end = time2(source.conversation_ended_at);
  if (!fileName || !rawText || start === null || end === null) return [];
  return siblings.filter((row) => {
    if (row.id === source.id || row.source_filename !== fileName) return false;
    if (String(row.review_status || "") === "archived") return false;
    const siblingText = String(row.raw_text || "");
    const siblingStart = time2(row.conversation_started_at);
    const siblingEnd = time2(row.conversation_ended_at);
    if (!siblingText || siblingStart === null || siblingEnd === null) return false;
    return siblingStart >= start && siblingEnd <= end && rawText.includes(siblingText);
  }).map((row) => row.id);
}
function evaluateCanonicalSourceGate(source, context) {
  const sourceId = String(source.id);
  const ownCaseIds = context.v22CaseIdsBySource.get(sourceId) || [];
  if (source.deleted_at) {
    return {
      allowed: false,
      sourceId,
      code: CANONICAL_SOURCE_GATE_CODES.nonCanonical,
      reason: "source_deleted",
      v22CaseIds: ownCaseIds,
      supersedingSourceIds: []
    };
  }
  if (String(source.review_status || "") === "archived") {
    return {
      allowed: false,
      sourceId,
      code: CANONICAL_SOURCE_GATE_CODES.nonCanonical,
      reason: "source_archived",
      v22CaseIds: ownCaseIds,
      supersedingSourceIds: []
    };
  }
  const supersedingSourceIds = containedSiblingIds(source, context.siblings).filter(
    (id) => (context.v22CaseIdsBySource.get(id) || []).length > 0
  );
  if (supersedingSourceIds.length) {
    const supersedingCaseIds = Array.from(
      new Set(supersedingSourceIds.flatMap((id) => context.v22CaseIdsBySource.get(id) || []))
    ).sort();
    return {
      allowed: false,
      sourceId,
      code: CANONICAL_SOURCE_GATE_CODES.nonCanonical,
      reason: "superseded_by_finer_canonical_sources",
      v22CaseIds: supersedingCaseIds,
      supersedingSourceIds: supersedingSourceIds.sort()
    };
  }
  if (ownCaseIds.length === 0) {
    return {
      allowed: false,
      sourceId,
      code: CANONICAL_SOURCE_GATE_CODES.missingCase,
      reason: "no_customer_case_v22",
      v22CaseIds: [],
      supersedingSourceIds: []
    };
  }
  if (ownCaseIds.length > 1) {
    return {
      allowed: false,
      sourceId,
      code: CANONICAL_SOURCE_GATE_CODES.ambiguousCase,
      reason: "multiple_customer_cases_v22",
      v22CaseIds: [...ownCaseIds].sort(),
      supersedingSourceIds: []
    };
  }
  return { allowed: true, sourceId, v22CaseId: ownCaseIds[0] };
}
async function loadCanonicalSourceGateContext(service, sources) {
  const fileNames = Array.from(
    new Set(sources.map((row) => String(row.source_filename || "")).filter(Boolean))
  );
  let siblings = [];
  for (const fileName of fileNames) {
    const fileRows = sources.filter((row) => String(row.source_filename || "") === fileName);
    const fileStarts = fileRows.map((row) => time2(row.conversation_started_at)).filter((x) => x !== null);
    const fileEnds = fileRows.map((row) => time2(row.conversation_ended_at)).filter((x) => x !== null);
    if (!fileStarts.length || !fileEnds.length) continue;
    const { data, error } = await service.from("whatsapp_review_sources").select(
      "id,review_status,source_filename,conversation_started_at,conversation_ended_at,raw_text"
    ).eq("source_filename", fileName).gte("conversation_started_at", new Date(Math.min(...fileStarts)).toISOString()).lte("conversation_ended_at", new Date(Math.max(...fileEnds)).toISOString()).or("review_status.is.null,review_status.neq.archived").limit(SIBLING_LIMIT);
    if (error) throw new Error(`canonical_source_gate_sibling_lookup_failed: ${error.message}`);
    if ((data || []).length >= SIBLING_LIMIT)
      throw new Error("canonical_source_gate_sibling_lookup_unbounded");
    siblings = siblings.concat((data || []).map((row) => ({ ...row, id: String(row.id) })));
  }
  const lookupIds = new Set(sources.map((row) => String(row.id)));
  for (const source of sources) {
    for (const id of containedSiblingIds(source, siblings)) lookupIds.add(id);
  }
  const v22CaseIdsBySource = await loadV22CaseOwnership(service, Array.from(lookupIds));
  return { siblings, v22CaseIdsBySource };
}
async function loadV22CaseOwnership(service, sourceIds) {
  const v22CaseIdsBySource = /* @__PURE__ */ new Map();
  const ids = Array.from(new Set(sourceIds.map(String).filter(Boolean)));
  const chunks3 = [];
  for (let index = 0; index < ids.length; index += V22_ID_CHUNK)
    chunks3.push(ids.slice(index, index + V22_ID_CHUNK));
  const lookup = async (chunk) => {
    const { data, error } = await service.from("whatsapp_customer_cases_v22").select("id,root_source_id,source_ids").or(
      `root_source_id.in.(${chunk.join(",")}),source_ids.ov.{${chunk.join(",")}}`
    );
    if (error) throw new Error(`canonical_source_gate_case_lookup_failed: ${error.message}`);
    return data || [];
  };
  for (let wave = 0; wave < chunks3.length; wave += V22_LOOKUP_CONCURRENCY) {
    const waveChunks = chunks3.slice(wave, wave + V22_LOOKUP_CONCURRENCY);
    const results = await Promise.all(waveChunks.map(lookup));
    results.forEach((rows, offset) => {
      const wanted = new Set(waveChunks[offset]);
      for (const row of rows) {
        const owners = /* @__PURE__ */ new Set([
          String(row.root_source_id || ""),
          ...(row.source_ids || []).map(String)
        ]);
        for (const owner of owners) {
          if (!wanted.has(owner)) continue;
          const current = v22CaseIdsBySource.get(owner) || [];
          if (!current.includes(String(row.id)))
            v22CaseIdsBySource.set(owner, [...current, String(row.id)]);
        }
      }
    });
  }
  return v22CaseIdsBySource;
}

// src/lib/conversationReviews.ts
var REVIEW_CRITERIA = [
  {
    key: "first_response_speed",
    label: "\u0633\u0631\u0639\u0629 \u0623\u0648\u0644 \u0631\u062F",
    hint: "\u064A\u062A\u0645 \u062D\u0633\u0627\u0628\u0647\u0627 \u0637\u0648\u0627\u0644 24 \u0633\u0627\u0639\u0629 \u0628\u062F\u0648\u0646 \u0627\u0633\u062A\u062B\u0646\u0627\u0621 \u062E\u0627\u0631\u062C \u0645\u0648\u0627\u0639\u064A\u062F \u0627\u0644\u0639\u0645\u0644.",
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: "within_5",
    choices: [
      { value: "within_5", label: "\u0645\u0646 0 \u0625\u0644\u0649 5 \u062F\u0642\u0627\u0626\u0642", pointsEarned: 10 },
      {
        value: "five_to_10",
        label: "\u0623\u0643\u062B\u0631 \u0645\u0646 5 \u0625\u0644\u0649 10 \u062F\u0642\u0627\u0626\u0642",
        pointsEarned: 5,
        training: "\u062A\u0642\u0644\u064A\u0644 \u0632\u0645\u0646 \u0623\u0648\u0644 \u0631\u062F \u0644\u0644\u0639\u0645\u064A\u0644."
      },
      {
        value: "ten_to_20",
        label: "\u0623\u0643\u062B\u0631 \u0645\u0646 10 \u0625\u0644\u0649 20 \u062F\u0642\u064A\u0642\u0629",
        pointsEarned: 0,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0633\u0631\u0639\u0629 \u0627\u0644\u0627\u0633\u062A\u062C\u0627\u0628\u0629 \u0648\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0631\u0633\u0627\u0626\u0644."
      },
      {
        value: "over_20",
        label: "\u0623\u0643\u062B\u0631 \u0645\u0646 20 \u062F\u0642\u064A\u0642\u0629",
        pointsEarned: 0,
        training: "\u0645\u0631\u0627\u062C\u0639\u0629 \u062A\u0648\u0632\u064A\u0639 \u0645\u0633\u0624\u0648\u0644\u064A\u0629 \u0627\u0644\u0631\u062F \u0623\u062B\u0646\u0627\u0621 \u0627\u0644\u0634\u064A\u0641\u062A."
      },
      {
        value: "over_30",
        label: "\u0623\u0643\u062B\u0631 \u0645\u0646 30 \u062F\u0642\u064A\u0642\u0629",
        pointsEarned: 0,
        training: "\u062A\u062F\u062E\u0644 \u0625\u062F\u0627\u0631\u064A \u0644\u062A\u062D\u0633\u064A\u0646 \u0633\u0631\u0639\u0629 \u0627\u0644\u0631\u062F."
      }
    ]
  },
  {
    key: "greeting",
    label: "\u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u062A\u0631\u062D\u064A\u0628 \u0627\u0644\u0631\u0633\u0645\u064A\u0629",
    hint: "\u064A\u0641\u0636\u0644 \u0623\u0646 \u062A\u062D\u062A\u0648\u064A \u0639\u0644\u0649 \u062A\u062D\u064A\u0629\u060C \u0627\u0633\u0645 \u0635\u064A\u062F\u0644\u064A\u0627\u062A \u062F\u0648\u0627\u0621\u060C \u0627\u0633\u0645 \u0627\u0644\u062F\u0643\u062A\u0648\u0631\u060C \u0648\u0639\u0631\u0636 \u0627\u0644\u0645\u0633\u0627\u0639\u062F\u0629.",
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: "official_full",
    choices: [
      { value: "official_full", label: "\u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u0631\u0633\u0645\u064A\u0629 \u0643\u0627\u0645\u0644\u0629", pointsEarned: 10 },
      { value: "close_with_name", label: "\u0631\u0633\u0627\u0644\u0629 \u0642\u0631\u064A\u0628\u0629 \u0648\u0628\u0647\u0627 \u0627\u0633\u0645 \u0627\u0644\u062F\u0643\u062A\u0648\u0631", pointsEarned: 8 },
      {
        value: "greeting_no_name",
        label: "\u0631\u062D\u0628 \u0628\u062F\u0648\u0646 \u0627\u0633\u0645 \u0627\u0644\u062F\u0643\u062A\u0648\u0631",
        pointsEarned: 5,
        errorType: "missing_doctor_name"
      },
      {
        value: "direct_reply",
        label: "\u0631\u062F \u0645\u0628\u0627\u0634\u0631\u0629 \u0628\u062F\u0648\u0646 \u062A\u0631\u062D\u064A\u0628 \u0645\u0646\u0627\u0633\u0628",
        pointsEarned: 2,
        errorType: "missing_greeting",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u062A\u0631\u062D\u064A\u0628 \u0627\u0644\u0631\u0633\u0645\u064A\u0629 \u0648\u0630\u0643\u0631 \u0627\u0633\u0645 \u0627\u0644\u062F\u0643\u062A\u0648\u0631."
      },
      {
        value: "none",
        label: "\u0644\u0645 \u064A\u0633\u062A\u062E\u062F\u0645 \u062A\u0631\u062D\u064A\u0628 \u0623\u0648 \u0628\u062F\u0627\u064A\u0629 \u063A\u064A\u0631 \u0645\u0647\u0646\u064A\u0629",
        pointsEarned: 0,
        errorType: "missing_greeting",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u062A\u0631\u062D\u064A\u0628 \u0627\u0644\u0631\u0633\u0645\u064A\u0629 \u0644\u0635\u064A\u062F\u0644\u064A\u0627\u062A \u062F\u0648\u0627\u0621."
      }
    ]
  },
  {
    key: "doctor_name",
    label: "\u0630\u0643\u0631 \u0627\u0633\u0645 \u0627\u0644\u062F\u0643\u062A\u0648\u0631",
    hint: "\u064A\u0632\u064A\u062F \u0627\u0644\u062B\u0642\u0629 \u0648\u064A\u062D\u062F\u062F \u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u0639\u0646 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629.",
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: "start",
    choices: [
      { value: "start", label: "\u0630\u0643\u0631 \u0627\u0633\u0645\u0647 \u0641\u064A \u0628\u062F\u0627\u064A\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629", pointsEarned: 10 },
      { value: "later", label: "\u0630\u0643\u0631\u0647 \u0644\u0627\u062D\u0642\u064B\u0627", pointsEarned: 5 },
      {
        value: "none",
        label: "\u0644\u0645 \u064A\u0630\u0643\u0631 \u0627\u0633\u0645\u0647",
        pointsEarned: 0,
        errorType: "missing_doctor_name",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u062A\u0642\u062F\u064A\u0645 \u0627\u0644\u0646\u0641\u0633 \u0641\u064A \u0628\u062F\u0627\u064A\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0644\u0632\u064A\u0627\u062F\u0629 \u062B\u0642\u0629 \u0627\u0644\u0639\u0645\u064A\u0644."
      }
    ]
  },
  {
    key: "customer_name",
    label: "\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0644\u0627\u0647\u062A\u0645\u0627\u0645 \u0627\u0644\u0634\u062E\u0635\u064A",
    hint: "\u0641\u0639\u0644\u0647 \u0641\u0642\u0637 \u0644\u0648 \u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u062A\u0627\u062D \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645 \u0623\u0648 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629.",
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: "used",
    choices: [
      { value: "used", label: "\u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0634\u0643\u0644 \u0645\u062D\u062A\u0631\u0645 \u0648\u0645\u0646\u0627\u0633\u0628", pointsEarned: 10 },
      { value: "not_used_good", label: "\u0644\u0645 \u064A\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0627\u0633\u0645 \u0644\u0643\u0646 \u0627\u0644\u0623\u0633\u0644\u0648\u0628 \u0643\u0627\u0646 \u0645\u0647\u062A\u0645\u064B\u0627", pointsEarned: 5 },
      {
        value: "ignored_dry",
        label: "\u062A\u062C\u0627\u0647\u0644 \u0627\u0644\u0627\u0633\u0645 \u0648\u0643\u0627\u0646 \u0627\u0644\u0631\u062F \u062C\u0627\u0641\u064B\u0627",
        pointsEarned: 0,
        errorType: "poor_tone",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u062A\u062E\u0635\u064A\u0635 \u0627\u0644\u0631\u062F \u0628\u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0639\u0646\u062F \u062A\u0648\u0641\u0631\u0647."
      }
    ]
  },
  {
    key: "tone",
    label: "\u0627\u062D\u062A\u0631\u0627\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u062C\u0648\u062F\u0629 \u0627\u0644\u0623\u0633\u0644\u0648\u0628",
    hint: "\u064A\u0642\u064A\u0633 \u0646\u0628\u0631\u0629 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0648\u0627\u062D\u062A\u0631\u0627\u0641\u0647 \u0641\u064A \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629.",
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: "professional",
    choices: [
      { value: "professional", label: "\u0623\u0633\u0644\u0648\u0628 \u0645\u062D\u062A\u0631\u0645 \u0648\u0645\u0647\u0646\u064A \u0648\u0648\u0627\u0636\u062D", pointsEarned: 10 },
      { value: "acceptable", label: "\u0623\u0633\u0644\u0648\u0628 \u0645\u0642\u0628\u0648\u0644", pointsEarned: 7 },
      {
        value: "dry",
        label: "\u0623\u0633\u0644\u0648\u0628 \u062C\u0627\u0641 \u0623\u0648 \u0645\u062E\u062A\u0635\u0631 \u0628\u0637\u0631\u064A\u0642\u0629 \u0633\u064A\u0626\u0629",
        pointsEarned: 4,
        errorType: "poor_tone",
        training: "\u062A\u062D\u0633\u064A\u0646 \u0635\u064A\u0627\u063A\u0629 \u0627\u0644\u0631\u062F\u0648\u062F \u0644\u062A\u0643\u0648\u0646 \u0623\u0647\u062F\u0623 \u0648\u0623\u0648\u0636\u062D."
      },
      {
        value: "bad",
        label: "\u0623\u0633\u0644\u0648\u0628 \u0633\u064A\u0626 \u0623\u0648 \u0641\u064A\u0647 \u062A\u062C\u0627\u0647\u0644",
        pointsEarned: 0,
        errorType: "poor_tone",
        training: "\u0645\u0631\u0627\u062C\u0639\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u062A\u0639\u0627\u0645\u0644 \u0645\u0639 \u0627\u0644\u0639\u0645\u0644\u0627\u0621."
      },
      {
        value: "very_bad",
        label: "\u0623\u0633\u0644\u0648\u0628 \u0633\u064A\u0626 \u062C\u062F\u064B\u0627 \u0623\u0648 \u062A\u0633\u0628\u0628 \u0641\u064A \u063A\u0636\u0628 \u0627\u0644\u0639\u0645\u064A\u0644",
        pointsEarned: 0,
        errorType: "poor_tone",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0627\u062C\u0644 \u0639\u0644\u0649 \u0625\u062F\u0627\u0631\u0629 \u063A\u0636\u0628 \u0627\u0644\u0639\u0645\u064A\u0644."
      },
      {
        value: "insult",
        label: "\u0625\u0633\u0627\u0621\u0629 \u0648\u0627\u0636\u062D\u0629 \u0644\u0644\u0639\u0645\u064A\u0644",
        pointsEarned: 0,
        errorType: "poor_tone",
        severe: true,
        training: "\u062A\u0635\u0639\u064A\u062F \u0625\u062F\u0627\u0631\u064A \u0628\u0633\u0628\u0628 \u0625\u0633\u0627\u0621\u0629 \u0644\u0644\u0639\u0645\u064A\u0644."
      }
    ]
  },
  {
    key: "understanding",
    label: "\u0641\u0647\u0645 \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644",
    hint: "\u0647\u0644 \u0641\u0647\u0645 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0642\u0628\u0644 \u0627\u0644\u0631\u062F \u0623\u0648 \u0627\u0644\u0628\u064A\u0639\u061F",
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: "strong",
    choices: [
      { value: "strong", label: "\u0641\u0647\u0645 \u0627\u0644\u0637\u0644\u0628 \u0628\u062F\u0642\u0629 \u0648\u0633\u0623\u0644 \u0623\u0633\u0626\u0644\u0629 \u0645\u0646\u0627\u0633\u0628\u0629", pointsEarned: 10 },
      { value: "acceptable", label: "\u0641\u0647\u0645 \u0645\u0642\u0628\u0648\u0644", pointsEarned: 7 },
      { value: "medium", label: "\u0641\u0647\u0645 \u0645\u062A\u0648\u0633\u0637", pointsEarned: 5 },
      {
        value: "rushed",
        label: "\u0627\u0633\u062A\u0639\u062C\u0644 \u0642\u0628\u0644 \u0641\u0647\u0645 \u0627\u0644\u0637\u0644\u0628",
        pointsEarned: 2,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0637\u0631\u062D \u0623\u0633\u0626\u0644\u0629 \u0642\u0628\u0644 \u0627\u0644\u062A\u0631\u0634\u064A\u062D \u0623\u0648 \u0627\u0644\u0628\u064A\u0639."
      },
      {
        value: "wrong",
        label: "\u0641\u0647\u0645 \u0627\u0644\u0637\u0644\u0628 \u063A\u0644\u0637",
        pointsEarned: 0,
        training: "\u0645\u0631\u0627\u062C\u0639\u0629 \u0637\u0631\u064A\u0642\u0629 \u0642\u0631\u0627\u0621\u0629 \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644."
      },
      {
        value: "caused_error",
        label: "\u062A\u0633\u0628\u0628 \u0641\u064A \u062E\u0637\u0623 \u0628\u0633\u0628\u0628 \u0633\u0648\u0621 \u0627\u0644\u0641\u0647\u0645",
        pointsEarned: 0,
        errorType: "medical_error",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0637\u0644\u0628 \u0642\u0628\u0644 \u0627\u0644\u062A\u0635\u0631\u0641."
      }
    ]
  },
  {
    key: "followup_after_wait",
    label: "\u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0628\u0639\u062F \u0643\u0644\u0645\u0629 \u0644\u062D\u0638\u0627\u062A \u0623\u0648 \u0647\u0631\u0627\u062C\u0639",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0644\u0648 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0648\u0639\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0627\u0644\u0631\u062C\u0648\u0639 \u0623\u0648 \u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u062A\u0648\u0641\u0631.",
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: "within_5",
    choices: [
      { value: "within_5", label: "\u0631\u062C\u0639 \u062E\u0644\u0627\u0644 5 \u062F\u0642\u0627\u0626\u0642", pointsEarned: 10 },
      { value: "five_to_10", label: "\u0631\u062C\u0639 \u062E\u0644\u0627\u0644 5 \u0625\u0644\u0649 10 \u062F\u0642\u0627\u0626\u0642", pointsEarned: 5 },
      {
        value: "over_10",
        label: "\u0631\u062C\u0639 \u0628\u0639\u062F \u0623\u0643\u062B\u0631 \u0645\u0646 10 \u062F\u0642\u0627\u0626\u0642",
        pointsEarned: 2,
        errorType: "forgotten_customer",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0628\u0639\u062F \u0643\u0644\u0645\u0629 \u0644\u062D\u0638\u0627\u062A."
      },
      {
        value: "over_20",
        label: "\u0631\u062C\u0639 \u0628\u0639\u062F \u0623\u0643\u062B\u0631 \u0645\u0646 20 \u062F\u0642\u064A\u0642\u0629",
        pointsEarned: 0,
        errorType: "forgotten_customer",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0639\u062F\u0645 \u062A\u0631\u0643 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0639\u062F \u0648\u0639\u062F \u0628\u0627\u0644\u0631\u062C\u0648\u0639."
      },
      {
        value: "never",
        label: "\u0644\u0645 \u064A\u0631\u062C\u0639 \u0646\u0647\u0627\u0626\u064A\u064B\u0627",
        pointsEarned: 0,
        errorType: "forgotten_customer",
        forgottenCustomer: true,
        training: "\u062A\u0635\u0639\u064A\u062F \u0648\u0645\u0631\u0627\u062C\u0639\u0629 \u0628\u0633\u0628\u0628 \u0646\u0633\u064A\u0627\u0646 \u0627\u0644\u0639\u0645\u064A\u0644."
      }
    ]
  },
  {
    key: "consultation_quality",
    label: "\u062C\u0648\u062F\u0629 \u0627\u0644\u0627\u0633\u062A\u0634\u0627\u0631\u0629",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0641\u0642\u0637 \u0644\u0648 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0641\u064A\u0647\u0627 \u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u062F\u0648\u0627\u0626\u064A\u0629 \u0623\u0648 \u0635\u062D\u064A\u0629.",
    maxPoints: 15,
    defaultApplies: false,
    defaultChoice: "strong_safe",
    choices: [
      { value: "strong_safe", label: "\u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u0642\u0648\u064A\u0629 \u0648\u0622\u0645\u0646\u0629 \u0648\u0645\u0641\u064A\u062F\u0629", pointsEarned: 15 },
      { value: "good", label: "\u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u062C\u064A\u062F\u0629", pointsEarned: 12 },
      { value: "medium", label: "\u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u0645\u062A\u0648\u0633\u0637\u0629", pointsEarned: 8 },
      {
        value: "weak",
        label: "\u0631\u062F \u0639\u0627\u0645 \u0648\u0636\u0639\u064A\u0641",
        pointsEarned: 4,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0627\u0644\u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u0627\u0644\u0622\u0645\u0646\u0629 \u0648\u062D\u062F\u0648\u062F \u0627\u0644\u0631\u062F \u0627\u0644\u0635\u064A\u062F\u0644\u064A."
      },
      {
        value: "rushed",
        label: "\u0627\u0633\u062A\u0639\u062C\u0644 \u0628\u062F\u0648\u0646 \u0623\u0633\u0626\u0644\u0629 \u0645\u0647\u0645\u0629",
        pointsEarned: 2,
        training: "\u0645\u0631\u0627\u062C\u0639\u0629 \u062E\u0637\u0648\u0627\u062A \u0627\u0644\u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u0642\u0628\u0644 \u0627\u0644\u062A\u0631\u0634\u064A\u062D."
      },
      {
        value: "dangerous",
        label: "\u0645\u0639\u0644\u0648\u0645\u0629 \u062E\u0637\u0623 \u0623\u0648 \u062E\u0637\u0631",
        pointsEarned: 0,
        errorType: "medical_error",
        severe: true,
        training: "\u062A\u0635\u0639\u064A\u062F \u0625\u062F\u0627\u0631\u064A \u0648\u062A\u062F\u0631\u064A\u0628 \u062F\u0648\u0627\u0626\u064A \u0639\u0627\u062C\u0644."
      }
    ]
  },
  {
    key: "dosage_explanation",
    label: "\u062A\u0648\u0636\u064A\u062D \u0627\u0644\u062C\u0631\u0639\u0629 \u0648\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0644\u0648 \u0627\u0644\u062F\u0648\u0627\u0621 \u0623\u0648 \u0627\u0644\u0645\u0646\u062A\u062C \u064A\u062D\u062A\u0627\u062C \u0634\u0631\u062D.",
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: "full",
    choices: [
      { value: "full", label: "\u0634\u0631\u062D \u0643\u0627\u0645\u0644 \u0644\u0644\u062C\u0631\u0639\u0629 \u0648\u0627\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0648\u0627\u0644\u062A\u062D\u0630\u064A\u0631\u0627\u062A", pointsEarned: 10 },
      { value: "good", label: "\u0634\u0631\u062D \u062C\u064A\u062F \u0644\u0643\u0646 \u0646\u0627\u0642\u0635 \u062A\u0641\u0635\u064A\u0644\u0629 \u0628\u0633\u064A\u0637\u0629", pointsEarned: 8 },
      { value: "medium", label: "\u0634\u0631\u062D \u0645\u062A\u0648\u0633\u0637", pointsEarned: 5 },
      {
        value: "incomplete",
        label: "\u0634\u0631\u062D \u0646\u0627\u0642\u0635",
        pointsEarned: 2,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0634\u0631\u062D \u0627\u0644\u062C\u0631\u0639\u0627\u062A \u0648\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0648\u0627\u0644\u062A\u062D\u0630\u064A\u0631\u0627\u062A."
      },
      {
        value: "none",
        label: "\u0644\u0645 \u064A\u0634\u0631\u062D \u0631\u063A\u0645 \u0627\u0644\u062D\u0627\u062C\u0629",
        pointsEarned: 0,
        training: "\u0625\u0644\u0632\u0627\u0645 \u0634\u0631\u062D \u0627\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0639\u0646\u062F \u0627\u0644\u062D\u0627\u062C\u0629."
      },
      {
        value: "wrong",
        label: "\u0634\u0631\u062D \u062E\u0627\u0637\u0626",
        pointsEarned: 0,
        errorType: "medical_error",
        severe: true,
        training: "\u062A\u0635\u0639\u064A\u062F \u0628\u0633\u0628\u0628 \u0634\u0631\u062D \u062C\u0631\u0639\u0629 \u062E\u0627\u0637\u0626."
      }
    ]
  },
  {
    key: "unavailable_items",
    label: "\u0627\u0644\u0646\u0648\u0627\u0642\u0635 \u0648\u062A\u0631\u0634\u064A\u062D \u0627\u0644\u0628\u062F\u0627\u0626\u0644",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0644\u0648 \u0627\u0644\u0639\u0645\u064A\u0644 \u0633\u0623\u0644 \u0639\u0646 \u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u0623\u0648 \u0646\u0627\u0642\u0635.",
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: "alternative_explained",
    choices: [
      {
        value: "alternative_explained",
        label: "\u0627\u0639\u062A\u0630\u0631 \u0648\u0631\u0634\u062D \u0628\u062F\u064A\u0644 \u0645\u0646\u0627\u0633\u0628 \u0648\u0634\u0631\u062D \u0627\u0644\u0641\u0631\u0642",
        pointsEarned: 10
      },
      { value: "alternative_no_explain", label: "\u0631\u0634\u062D \u0628\u062F\u064A\u0644 \u0628\u062F\u0648\u0646 \u0634\u0631\u062D \u0643\u0627\u0641\u064A", pointsEarned: 7 },
      {
        value: "helped_without_alternative",
        label: "\u0633\u0627\u0639\u062F \u0628\u0627\u0644\u062A\u0648\u0641\u064A\u0631/\u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629/\u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0628\u062F\u0648\u0646 \u0628\u062F\u064A\u0644",
        pointsEarned: 8
      },
      {
        value: "unavailable_only",
        label: "\u0642\u0627\u0644 \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0641\u0642\u0637 \u0628\u062F\u0648\u0646 \u0645\u062D\u0627\u0648\u0644\u0629 \u0645\u0633\u0627\u0639\u062F\u0629",
        pointsEarned: 3,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u062A\u0631\u0634\u064A\u062D \u0627\u0644\u0628\u062F\u0627\u0626\u0644 \u0628\u062F\u0644 \u0625\u0646\u0647\u0627\u0621 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629."
      },
      {
        value: "ignored",
        label: "\u062A\u062C\u0627\u0647\u0644 \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644",
        pointsEarned: 0,
        training: "\u0645\u0631\u0627\u062C\u0639\u0629 \u0645\u062A\u0627\u0628\u0639\u0629 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0646\u0648\u0627\u0642\u0635."
      },
      {
        value: "bad_alternative",
        label: "\u0631\u0634\u062D \u0628\u062F\u064A\u0644 \u063A\u064A\u0631 \u0645\u0646\u0627\u0633\u0628",
        pointsEarned: 0,
        errorType: "medical_error",
        severe: true,
        training: "\u062A\u062F\u0631\u064A\u0628 \u062F\u0648\u0627\u0626\u064A \u0639\u0644\u0649 \u0627\u0644\u0628\u062F\u0627\u0626\u0644 \u0627\u0644\u0645\u0646\u0627\u0633\u0628\u0629."
      }
    ]
  },
  {
    key: "sales_closing",
    label: "\u062C\u0648\u062F\u0629 \u0639\u0645\u0644\u064A\u0629 \u0627\u0644\u0628\u064A\u0639 \u0648\u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0637\u0644\u0628",
    hint: "\u064A\u0642\u064A\u0633 \u0647\u0644 \u0623\u062F\u0627\u0631 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0639\u0645\u0644\u064A\u0629 \u0627\u0644\u0628\u064A\u0639 \u0628\u0627\u062D\u062A\u0631\u0627\u0641 \u0628\u062F\u0648\u0646 \u0636\u063A\u0637.",
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: "clear_order",
    choices: [
      { value: "clear_order", label: "\u0642\u0627\u062F \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0644\u0637\u0644\u0628 \u0648\u0627\u0636\u062D \u0628\u0627\u062D\u062A\u0631\u0627\u0641", pointsEarned: 10 },
      { value: "helped", label: "\u0633\u0627\u0639\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0639\u0644\u0649 \u0627\u0644\u0642\u0631\u0627\u0631 \u0628\u062F\u0648\u0646 \u0636\u063A\u0637", pointsEarned: 8 },
      {
        value: "passive",
        label: "\u0631\u062F \u0641\u0642\u0637 \u0628\u062F\u0648\u0646 \u0645\u062D\u0627\u0648\u0644\u0629 \u0625\u063A\u0644\u0627\u0642 \u0631\u063A\u0645 \u0648\u062C\u0648\u062F \u0641\u0631\u0635\u0629",
        pointsEarned: 4,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0637\u0644\u0628 \u0628\u0637\u0631\u064A\u0642\u0629 \u0645\u062D\u062A\u0631\u0645\u0629."
      },
      {
        value: "missed",
        label: "\u0623\u0636\u0627\u0639 \u0641\u0631\u0635\u0629 \u0628\u064A\u0639 \u0648\u0627\u0636\u062D\u0629",
        pointsEarned: 0,
        errorType: "missed_sale",
        missedSale: true,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u062A\u062D\u0648\u064A\u0644 \u0627\u0644\u0627\u0647\u062A\u0645\u0627\u0645 \u0625\u0644\u0649 \u0637\u0644\u0628 \u0648\u0627\u0636\u062D."
      },
      {
        value: "pressure",
        label: "\u0636\u063A\u0637 \u0639\u0644\u0649 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0637\u0631\u064A\u0642\u0629 \u0633\u064A\u0626\u0629",
        pointsEarned: 0,
        errorType: "poor_tone",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0627\u0644\u0628\u064A\u0639 \u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u0628\u062F\u0648\u0646 \u0636\u063A\u0637."
      }
    ]
  },
  {
    key: "cross_sell_upsell",
    label: "Cross-selling / Upselling",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0641\u0642\u0637 \u0644\u0648 \u062A\u0648\u062C\u062F \u0641\u0631\u0635\u0629 \u062D\u0642\u064A\u0642\u064A\u0629 \u0648\u0645\u0641\u064A\u062F\u0629 \u0644\u0644\u0639\u0645\u064A\u0644.",
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: "useful",
    choices: [
      {
        value: "useful",
        label: "\u0627\u0642\u062A\u0631\u062D \u0645\u0646\u062A\u062C \u0645\u0643\u0645\u0644 \u0623\u0648 \u0627\u062E\u062A\u064A\u0627\u0631 \u0623\u0641\u0636\u0644 \u0628\u0634\u0643\u0644 \u0645\u0641\u064A\u062F \u0648\u0645\u062D\u062A\u0631\u0645",
        pointsEarned: 10,
        successfulCrossSell: true
      },
      { value: "partial", label: "\u0645\u062D\u0627\u0648\u0644\u0629 \u062C\u064A\u062F\u0629 \u0644\u0643\u0646 \u0646\u0627\u0642\u0635\u0629", pointsEarned: 7 },
      {
        value: "missed",
        label: "\u0643\u0627\u0646\u062A \u0647\u0646\u0627\u0643 \u0641\u0631\u0635\u0629 \u0648\u0627\u0636\u062D\u0629 \u0648\u0644\u0645 \u064A\u062D\u0627\u0648\u0644",
        pointsEarned: 2,
        errorType: "missed_sale",
        missedSale: true,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0627\u0642\u062A\u0631\u0627\u062D \u0627\u0644\u0645\u0646\u062A\u062C\u0627\u062A \u0627\u0644\u0645\u0643\u0645\u0644\u0629 \u0628\u062F\u0648\u0646 \u0636\u063A\u0637."
      },
      {
        value: "unsuitable",
        label: "\u0627\u0642\u062A\u0631\u062D \u0634\u064A\u0621 \u063A\u064A\u0631 \u0645\u0646\u0627\u0633\u0628",
        pointsEarned: 0,
        training: "\u0645\u0631\u0627\u062C\u0639\u0629 \u0645\u0646\u0627\u0633\u0628\u0629 \u0627\u0644\u0627\u0642\u062A\u0631\u0627\u062D \u0644\u0627\u062D\u062A\u064A\u0627\u062C \u0627\u0644\u0639\u0645\u064A\u0644."
      },
      {
        value: "pressure",
        label: "\u0636\u063A\u0637 \u0639\u0644\u0649 \u0627\u0644\u0639\u0645\u064A\u0644",
        pointsEarned: 0,
        errorType: "poor_tone",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0627\u0644\u0628\u064A\u0639 \u0627\u0644\u0645\u0633\u0624\u0648\u0644."
      }
    ]
  },
  {
    key: "angry_customer",
    label: "\u0627\u0644\u062A\u0639\u0627\u0645\u0644 \u0645\u0639 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u063A\u0627\u0636\u0628 \u0623\u0648 \u0627\u0644\u0634\u0643\u0648\u0649",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0644\u0648 \u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u0627\u0636\u0628 \u0623\u0648 \u0639\u0646\u062F\u0647 \u0634\u0643\u0648\u0649.",
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: "solved",
    choices: [
      {
        value: "solved",
        label: "\u0627\u0645\u062A\u0635 \u063A\u0636\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0639\u062A\u0630\u0631 \u0648\u0642\u062F\u0645 \u062D\u0644 \u0648\u0627\u0636\u062D",
        pointsEarned: 10,
        handledAngryCustomerWell: true,
        excellentCase: true
      },
      {
        value: "good",
        label: "\u062A\u0639\u0627\u0645\u0644 \u062C\u064A\u062F \u0648\u062D\u0627\u0641\u0638 \u0639\u0644\u0649 \u0627\u0644\u0639\u0645\u064A\u0644",
        pointsEarned: 8,
        handledAngryCustomerWell: true
      },
      { value: "medium", label: "\u062A\u0639\u0627\u0645\u0644 \u0645\u062A\u0648\u0633\u0637", pointsEarned: 5 },
      {
        value: "ignored",
        label: "\u0644\u0645 \u064A\u062A\u0639\u0627\u0645\u0644 \u0645\u0639 \u0627\u0644\u0634\u0643\u0648\u0649 \u0623\u0648 \u062A\u0631\u0643\u0647\u0627 \u0628\u062F\u0648\u0646 \u0631\u062F/\u062D\u0644",
        pointsEarned: 0,
        errorType: "poor_tone",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0627\u062D\u062A\u0648\u0627\u0621 \u0627\u0644\u0634\u0643\u0648\u0649 \u0648\u0627\u0644\u0631\u062F \u0639\u0644\u064A\u0647\u0627 \u0628\u0648\u0636\u0648\u062D."
      },
      {
        value: "argued",
        label: "\u062C\u0627\u062F\u0644 \u0627\u0644\u0639\u0645\u064A\u0644 \u0623\u0648 \u0632\u0627\u062F \u063A\u0636\u0628\u0647",
        pointsEarned: 0,
        errorType: "poor_tone",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0627\u0645\u062A\u0635\u0627\u0635 \u063A\u0636\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u062D\u0644 \u0627\u0644\u0634\u0643\u0627\u0648\u0649."
      },
      {
        value: "inappropriate",
        label: "\u0631\u062F \u063A\u064A\u0631 \u0644\u0627\u0626\u0642",
        pointsEarned: 0,
        errorType: "poor_tone",
        severe: true,
        training: "\u062A\u0635\u0639\u064A\u062F \u0625\u062F\u0627\u0631\u064A \u0628\u0633\u0628\u0628 \u0631\u062F \u063A\u064A\u0631 \u0644\u0627\u0626\u0642."
      }
    ]
  },
  {
    key: "order_confirmation",
    label: "\u062A\u0623\u0643\u064A\u062F \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0637\u0644\u0628",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0644\u0648 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0627\u0646\u062A\u0647\u062A \u0628\u0637\u0644\u0628 \u0623\u0648 \u062F\u0644\u064A\u0641\u0631\u064A.",
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: "full",
    choices: [
      { value: "full", label: "\u0623\u0643\u062F \u0643\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629", pointsEarned: 10 },
      { value: "minor_missing", label: "\u0646\u0627\u0642\u0635 \u0628\u0646\u062F \u0628\u0633\u064A\u0637", pointsEarned: 7 },
      {
        value: "many_missing",
        label: "\u0646\u0627\u0642\u0635 \u0623\u0643\u062B\u0631 \u0645\u0646 \u0628\u0646\u062F",
        pointsEarned: 4,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0642\u0627\u0626\u0645\u0629 \u062A\u0623\u0643\u064A\u062F \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0637\u0644\u0628."
      },
      {
        value: "important_missing",
        label: "\u0644\u0645 \u064A\u0624\u0643\u062F \u0628\u064A\u0627\u0646\u0627\u062A \u0645\u0647\u0645\u0629",
        pointsEarned: 0,
        errorType: "missing_order_confirmation",
        training: "\u0625\u0644\u0632\u0627\u0645 \u062A\u0623\u0643\u064A\u062F \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0637\u0644\u0628 \u0642\u0628\u0644 \u0627\u0644\u062A\u0646\u0641\u064A\u0630."
      },
      {
        value: "caused_error",
        label: "\u062A\u0633\u0628\u0628 \u0641\u064A \u062E\u0637\u0623 \u0641\u0627\u062A\u0648\u0631\u0629 \u0623\u0648 \u062F\u0644\u064A\u0641\u0631\u064A",
        pointsEarned: 0,
        errorType: "missing_order_confirmation",
        training: "\u0645\u0631\u0627\u062C\u0639\u0629 \u0623\u062E\u0637\u0627\u0621 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0637\u0644\u0628."
      }
    ]
  },
  {
    key: "order_delay_handling",
    label: "\u0645\u062A\u0627\u0628\u0639\u0629 \u062A\u0623\u062E\u064A\u0631 \u0627\u0644\u0623\u0648\u0631\u062F\u0631",
    hint: "\u0644\u0627 \u062A\u062A\u0645 \u0645\u062D\u0627\u0633\u0628\u0629 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0639\u0644\u0649 \u0633\u0628\u0628 \u062E\u0627\u0631\u062C \u0625\u0631\u0627\u062F\u062A\u0647\u060C \u0644\u0643\u0646 \u064A\u062A\u0645 \u062A\u0642\u064A\u064A\u0645 \u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062A\u0639\u0627\u0645\u0644: \u0625\u0628\u0644\u0627\u063A \u0627\u0644\u0639\u0645\u064A\u0644\u060C \u0627\u0644\u0627\u0639\u062A\u0630\u0627\u0631\u060C \u062A\u062D\u062F\u064A\u062F \u0648\u0642\u062A \u0648\u0627\u0642\u0639\u064A\u060C \u0648\u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u062D\u062A\u0649 \u0627\u0644\u062A\u0646\u0641\u064A\u0630.",
    maxPoints: 15,
    defaultApplies: false,
    defaultChoice: "handled_full",
    choices: [
      {
        value: "handled_full",
        label: "\u0623\u0628\u0644\u063A \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0639\u062A\u0630\u0631 \u0648\u062D\u062F\u062F \u0648\u0642\u062A\u064B\u0627 \u0648\u0627\u0642\u0639\u064A\u064B\u0627 \u0648\u062A\u0627\u0628\u0639 \u062D\u062A\u0649 \u0627\u0644\u062A\u0646\u0641\u064A\u0630",
        pointsEarned: 15,
        handledAngryCustomerWell: true,
        excellentCase: true
      },
      {
        value: "outside_reason_handled",
        label: "\u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u062E\u0627\u0631\u062C \u0625\u0631\u0627\u062F\u062A\u0647 \u0648\u062A\u0639\u0627\u0645\u0644 \u0645\u0639\u0647 \u0628\u0627\u0647\u062A\u0645\u0627\u0645 \u0648\u0627\u0636\u062D",
        pointsEarned: 15,
        handledAngryCustomerWell: true
      },
      {
        value: "informed_only",
        label: "\u0623\u0628\u0644\u063A \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u0644\u0643\u0646 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0623\u0648 \u0627\u0644\u0648\u0642\u062A \u0627\u0644\u062C\u062F\u064A\u062F \u0643\u0627\u0646 \u0646\u0627\u0642\u0635\u064B\u0627",
        pointsEarned: 9,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0623\u0648\u0631\u062F\u0631 \u0627\u0644\u0645\u062A\u0623\u062E\u0631 \u062D\u062A\u0649 \u0627\u0644\u062A\u0646\u0641\u064A\u0630."
      },
      {
        value: "late_apology",
        label: "\u0627\u0639\u062A\u0630\u0631 \u0628\u0639\u062F \u062A\u0623\u062E\u064A\u0631 \u0648\u0627\u0636\u062D \u0623\u0648 \u0628\u0639\u062F \u0633\u0624\u0627\u0644 \u0627\u0644\u0639\u0645\u064A\u0644",
        pointsEarned: 5,
        errorType: "poor_order_delay_handling",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0625\u0628\u0644\u0627\u063A \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0628\u0643\u0631\u064B\u0627 \u0642\u0628\u0644 \u0623\u0646 \u064A\u0637\u0644\u0628 \u0647\u0648 \u0627\u0644\u062A\u0648\u0636\u064A\u062D."
      },
      {
        value: "not_informed",
        label: "\u0644\u0645 \u064A\u0628\u0644\u063A \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u0648\u0644\u0645 \u064A\u062D\u062F\u062F \u0648\u0642\u062A\u064B\u0627 \u062C\u062F\u064A\u062F\u064B\u0627",
        pointsEarned: 0,
        errorType: "poor_order_delay_handling",
        forgottenCustomer: true,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0627\u062C\u0644 \u0639\u0644\u0649 \u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u062A\u0623\u062E\u064A\u0631 \u0627\u0644\u0623\u0648\u0631\u062F\u0631."
      },
      {
        value: "lost_customer",
        label: "\u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u0623\u062F\u0649 \u0644\u0636\u064A\u0627\u0639 \u0627\u0644\u0639\u0645\u064A\u0644 \u0623\u0648 \u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0637\u0644\u0628 \u0628\u0633\u0628\u0628 \u0636\u0639\u0641 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629",
        pointsEarned: 0,
        errorType: "poor_order_delay_handling",
        forgottenCustomer: true,
        severe: true,
        training: "\u0645\u0631\u0627\u062C\u0639\u0629 \u0625\u062F\u0627\u0631\u064A\u0629 \u0648\u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0625\u0646\u0642\u0627\u0630 \u0627\u0644\u0639\u0645\u064A\u0644 \u0639\u0646\u062F \u062A\u0623\u062E\u064A\u0631 \u0627\u0644\u0623\u0648\u0631\u062F\u0631."
      }
    ]
  },
  {
    key: "customer_request_registration",
    label: "\u062A\u0633\u062C\u064A\u0644 \u0637\u0644\u0628\u0627\u062A \u0648\u0627\u062D\u062A\u064A\u0627\u062C\u0627\u062A \u0627\u0644\u0639\u0645\u064A\u0644",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0639\u0646\u062F\u0645\u0627 \u064A\u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0635\u0646\u0641\u064B\u0627 \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u0623\u0648 \u0648\u0639\u062F \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0628\u062A\u0648\u0641\u064A\u0631\u0647. \u0627\u0644\u062A\u0633\u062C\u064A\u0644 \u0639\u0644\u0649 \u062C\u0631\u0648\u0628 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621\u060C \u0648\u0627\u0644\u0645\u062E\u0627\u0644\u0641\u0629 \u0627\u0644\u0623\u0633\u0627\u0633\u064A\u0629: \u0627\u0644\u0648\u0639\u062F \u0645\u0646 \u063A\u064A\u0631 \u062A\u0633\u062C\u064A\u0644.",
    maxPoints: 15,
    defaultApplies: false,
    defaultChoice: "registered_complete",
    choices: [
      {
        value: "registered_complete",
        label: "\u0633\u062C\u0644 \u0627\u0644\u0637\u0644\u0628 \u0643\u0627\u0645\u0644\u064B\u0627: \u0627\u0644\u0639\u0645\u064A\u0644\u060C \u0627\u0644\u0643\u0648\u062F\u060C \u0627\u0644\u0647\u0627\u062A\u0641\u060C \u0627\u0644\u0635\u0646\u0641\u060C \u0627\u0644\u062A\u0631\u0643\u064A\u0632\u060C \u0627\u0644\u0643\u0645\u064A\u0629\u060C \u0627\u0644\u0641\u0631\u0639\u060C \u0645\u0648\u0639\u062F \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629",
        pointsEarned: 15,
        excellentCase: true
      },
      {
        value: "registered_minor_missing",
        label: "\u0633\u062C\u0644 \u0627\u0644\u0637\u0644\u0628 \u0645\u0639 \u0646\u0642\u0635 \u0628\u0633\u064A\u0637 \u0644\u0627 \u064A\u0645\u0646\u0639 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629",
        pointsEarned: 10,
        training: "\u0645\u0631\u0627\u062C\u0639\u0629 \u0628\u064A\u0627\u0646\u0627\u062A \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0642\u0628\u0644 \u0627\u0644\u062D\u0641\u0638."
      },
      {
        value: "registered_late",
        label: "\u0633\u062C\u0644 \u0627\u0644\u0637\u0644\u0628 \u0645\u062A\u0623\u062E\u0631\u064B\u0627 \u0628\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629",
        pointsEarned: 7,
        errorType: "unregistered_customer_request",
        training: "\u062A\u0633\u062C\u064A\u0644 \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u0648\u0631 \u0627\u0644\u0648\u0639\u062F \u0628\u0627\u0644\u062A\u0648\u0641\u064A\u0631."
      },
      {
        value: "promised_not_registered",
        label: "\u0648\u0639\u062F \u0628\u062A\u0648\u0641\u064A\u0631 \u0627\u0644\u0635\u0646\u0641 \u0628\u062F\u0648\u0646 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0637\u0644\u0628",
        pointsEarned: 0,
        errorType: "unregistered_customer_request",
        forgottenCustomer: true,
        training: "\u0645\u062E\u0627\u0644\u0641\u0629 \u0639\u062F\u0645 \u062A\u0633\u062C\u064A\u0644 \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644: \u064A\u062C\u0628 \u062A\u0633\u062C\u064A\u0644 \u0623\u064A \u0648\u0639\u062F \u0623\u0648 \u0627\u062D\u062A\u064A\u0627\u062C \u0641\u0648\u0631\u064B\u0627."
      },
      {
        value: "wrong_or_incomplete",
        label: "\u0633\u062C\u0644 \u0627\u0633\u0645/\u062A\u0631\u0643\u064A\u0632/\u0643\u0645\u064A\u0629 \u062E\u0637\u0623 \u0623\u0648 \u0628\u064A\u0627\u0646\u0627\u062A \u0646\u0627\u0642\u0635\u0629 \u0645\u0624\u062B\u0631\u0629",
        pointsEarned: 0,
        errorType: "unregistered_customer_request",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0646\u0645\u0648\u0630\u062C \u062A\u0633\u062C\u064A\u0644 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621."
      },
      {
        value: "arrived_no_contact",
        label: "\u0648\u0635\u0644 \u0627\u0644\u0635\u0646\u0641 \u0648\u0644\u0645 \u064A\u062A\u0645 \u0627\u0644\u062A\u0648\u0627\u0635\u0644 \u0645\u0639 \u0627\u0644\u0639\u0645\u064A\u0644",
        pointsEarned: 0,
        errorType: "unregistered_customer_request",
        forgottenCustomer: true,
        severe: true,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0645\u062A\u0627\u0628\u0639\u0629 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0628\u0639\u062F \u0648\u0635\u0648\u0644 \u0627\u0644\u0635\u0646\u0641."
      },
      {
        value: "verbal_handoff",
        label: "\u062D\u0648\u0651\u0644 \u0627\u0644\u0637\u0644\u0628 \u0634\u0641\u0647\u064A\u064B\u0627 \u0628\u062F\u0648\u0646 \u062A\u0633\u062C\u064A\u0644 \u062E\u0637\u0648\u0629 \u062A\u0627\u0644\u064A\u0629",
        pointsEarned: 0,
        errorType: "unregistered_customer_request",
        training: "\u0645\u0646\u0639 \u0627\u0644\u062A\u062D\u0648\u064A\u0644 \u0627\u0644\u0634\u0641\u0647\u064A \u0628\u062F\u0648\u0646 \u062A\u0633\u062C\u064A\u0644 \u062F\u0627\u062E\u0644 \u0627\u0644\u0646\u0638\u0627\u0645."
      }
    ]
  },
  {
    key: "exceptional_followup_recognition",
    label: "\u0627\u0644\u062A\u0639\u0631\u0641 \u0639\u0644\u0649 \u0641\u0631\u0635\u0629 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629 \u0648\u062A\u0633\u062C\u064A\u0644\u0647\u0627",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0644\u0648 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0641\u064A\u0647\u0627 \u062D\u0627\u0644\u0629 \u062A\u0633\u062A\u0627\u0647\u0644 \u0627\u0647\u062A\u0645\u0627\u0645 \u062E\u0627\u0635 (\u0631\u0648\u0634\u062A\u0629 \u062C\u062F\u064A\u062F\u0629\u060C \u0645\u0631\u064A\u0636 \u0645\u0632\u0645\u0646\u060C \u0639\u0645\u064A\u0644 \u0645\u0647\u0645) \u2014 \u0647\u0644 \u0644\u0627\u062D\u0638\u0647\u0627 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0648\u0633\u062C\u0651\u0644\u0647\u0627 \u0643\u0637\u0644\u0628 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629\u061F",
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: "registered_correctly",
    choices: [
      {
        value: "registered_correctly",
        label: "\u0644\u0627\u062D\u0638 \u0627\u0644\u062D\u0627\u0644\u0629 \u0648\u0633\u062C\u0651\u0644\u0647\u0627 \u0643\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629 \u0628\u0633\u0628\u0628 \u0648\u0627\u0636\u062D \u0648\u0645\u0641\u0635\u0651\u0644",
        pointsEarned: 10,
        excellentCase: true
      },
      {
        value: "registered_generic",
        label: "\u0633\u062C\u0651\u0644\u0647\u0627 \u0644\u0643\u0646 \u0628\u0633\u0628\u0628 \u0639\u0627\u0645 \u063A\u064A\u0631 \u0645\u0641\u0635\u0651\u0644",
        pointsEarned: 6,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u062A\u0648\u062B\u064A\u0642 \u0633\u0628\u0628 \u0648\u0627\u0636\u062D \u0648\u0645\u0641\u064A\u062F \u0639\u0646\u062F \u062A\u0633\u062C\u064A\u0644 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629."
      },
      {
        value: "missed_opportunity",
        label: "\u0627\u0644\u062D\u0627\u0644\u0629 \u0643\u0627\u0646\u062A \u0648\u0627\u0636\u062D\u0629 \u0648\u0644\u0645 \u064A\u0633\u062C\u0651\u0644\u0647\u0627",
        pointsEarned: 0,
        errorType: "missed_exceptional_followup",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0627\u0644\u062A\u0639\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u062D\u0627\u0644\u0627\u062A \u0627\u0644\u0645\u0633\u062A\u062D\u0642\u0629 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629 (\u0645\u0631\u064A\u0636 \u0645\u0632\u0645\u0646 / \u0631\u0648\u0634\u062A\u0629 \u062C\u062F\u064A\u062F\u0629 / \u0639\u0645\u064A\u0644 \u0645\u0647\u0645) \u0648\u062A\u0633\u062C\u064A\u0644\u0647\u0627 \u0641\u0648\u0631\u064B\u0627."
      }
    ]
  },
  {
    key: "purchase_history_usage",
    label: "\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0634\u0631\u0627\u0621 \u0627\u0644\u0633\u0627\u0628\u0642 \u0644\u0644\u0639\u0645\u064A\u0644",
    hint: "\u064A\u0646\u0637\u0628\u0642 \u0644\u0648 \u062A\u0627\u0631\u064A\u062E \u0634\u0631\u0627\u0621 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u062A\u0627\u062D \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645 \u2014 \u0647\u0644 \u0627\u0633\u062A\u062E\u062F\u0645\u0647 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0641\u064A \u0627\u0644\u062A\u0631\u0634\u064A\u062D \u0623\u0648 \u0627\u0644\u062A\u0630\u0643\u064A\u0631 \u0628\u0645\u0648\u0639\u062F \u062F\u0648\u0627\u0621 \u0645\u062A\u0643\u0631\u0631\u061F",
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: "used_well",
    choices: [
      {
        value: "used_well",
        label: "\u0627\u0633\u062A\u062E\u062F\u0645 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0634\u0631\u0627\u0621 \u0644\u062A\u0631\u0634\u064A\u062D \u0645\u0646\u0627\u0633\u0628 \u0623\u0648 \u062A\u0630\u0643\u064A\u0631 \u0628\u0645\u0648\u0639\u062F \u0627\u0644\u062F\u0648\u0627\u0621",
        pointsEarned: 10
      },
      {
        value: "used_partial",
        label: "\u0623\u0634\u0627\u0631 \u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0634\u0631\u0627\u0621 \u0644\u0643\u0646 \u0628\u062F\u0648\u0646 \u0627\u0633\u062A\u0641\u0627\u062F\u0629 \u0643\u0627\u0645\u0644\u0629 \u0645\u0646\u0647",
        pointsEarned: 6
      },
      {
        value: "ignored",
        label: "\u062A\u062C\u0627\u0647\u0644 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0634\u0631\u0627\u0621 \u0631\u063A\u0645 \u062A\u0648\u0641\u0631\u0647 \u0648\u0648\u0636\u0648\u062D \u0641\u0627\u0626\u062F\u062A\u0647",
        pointsEarned: 0,
        errorType: "ignored_purchase_history",
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0645\u0631\u0627\u062C\u0639\u0629 \u062A\u0627\u0631\u064A\u062E \u0634\u0631\u0627\u0621 \u0627\u0644\u0639\u0645\u064A\u0644 \u0642\u0628\u0644 \u0627\u0644\u062A\u0631\u0634\u064A\u062D \u0623\u0648 \u0627\u0644\u0631\u062F."
      }
    ]
  },
  {
    key: "closing_message",
    label: "\u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u062E\u062A\u0627\u0645",
    hint: "\u0625\u063A\u0644\u0627\u0642 \u0645\u062D\u062A\u0631\u0645 \u064A\u062D\u0627\u0641\u0638 \u0639\u0644\u0649 \u0639\u0644\u0627\u0642\u0629 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629.",
    maxPoints: 5,
    defaultApplies: true,
    defaultChoice: "official",
    choices: [
      { value: "official", label: "\u0627\u0633\u062A\u062E\u062F\u0645 \u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u062E\u062A\u0627\u0645 \u0627\u0644\u0631\u0633\u0645\u064A\u0629", pointsEarned: 5 },
      { value: "respectful", label: "\u062E\u062A\u0627\u0645 \u0645\u062D\u062A\u0631\u0645 \u0642\u0631\u064A\u0628 \u0645\u0646 \u0627\u0644\u0631\u0633\u0645\u064A", pointsEarned: 3 },
      {
        value: "none_completed",
        label: "\u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u062A\u0627\u0645 \u0631\u063A\u0645 \u0627\u0643\u062A\u0645\u0627\u0644 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629",
        pointsEarned: 0,
        training: "\u062A\u062F\u0631\u064A\u0628 \u0639\u0644\u0649 \u0625\u0646\u0647\u0627\u0621 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0628\u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u062E\u062A\u0627\u0645 \u0627\u0644\u0631\u0633\u0645\u064A\u0629."
      },
      {
        value: "left_open",
        label: "\u062A\u0631\u0643 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u062F\u0648\u0646 \u0625\u063A\u0644\u0627\u0642",
        pointsEarned: 0,
        training: "\u062A\u062D\u0633\u064A\u0646 \u0645\u062A\u0627\u0628\u0639\u0629 \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629."
      }
    ]
  }
];
var RETIRED_CRITERIA = /* @__PURE__ */ new Set(["customer_name"]);
var isRetiredCriterion = (key) => RETIRED_CRITERIA.has(key);
var ACTIVE_REVIEW_CRITERIA = REVIEW_CRITERIA.filter((criterion5) => !isRetiredCriterion(criterion5.key));
function conversationLevel(score) {
  if (score >= 95) return "\u0645\u0645\u062A\u0627\u0632\u0629";
  if (score >= 90) return "\u0642\u0648\u064A\u0629";
  if (score >= 85) return "\u062C\u064A\u062F\u0629";
  if (score >= 80) return "\u0645\u0642\u0628\u0648\u0644\u0629";
  if (score >= 70) return "\u062A\u062D\u062A\u0627\u062C \u062A\u062D\u0633\u064A\u0646";
  if (score >= 60) return "\u0636\u0639\u064A\u0641\u0629";
  return "\u062D\u0631\u062C\u0629";
}
function monthCycleFromDate(dateInput = /* @__PURE__ */ new Date()) {
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  const { year, month, day } = cairoCalendarParts(date);
  const cycleDate = new Date(Date.UTC(year, month - 1 + (day >= 26 ? 1 : 0), 1));
  return `${cycleDate.getUTCFullYear()}-${String(cycleDate.getUTCMonth() + 1).padStart(2, "0")}`;
}

// src/lib/salesIntelligence/conversationDeliveryDelayEvidence.ts
var ORDER_CONTEXT_RX = /(?:اوردر|أوردر|الاوردر|الأوردر|طلب|المندوب|توصيل|دليفري)/i;
var DELAY_RX2 = /(?:اتأخر|اتاخر|متأخر|متاخر|تأخير|تاخير|لسه|فين|مجاش|ماجاش|موصلش|ماوصلش|هييجي\s*امتى|هيوصل\s*امتى)/i;
var STAFF_DELAY_NOTICE_RX = /(?:(?:الطلب|الاوردر|الأوردر|المندوب|التوصيل)[^\n]{0,40}(?:ه?يتأخر|متأخر|في\s*تأخير|فيه\s*تأخير)|(?:في|فيه)\s*تأخير[^\n]{0,30}(?:الطلب|الاوردر|المندوب|التوصيل)|المندوب[^\n]{0,25}برا[^\n]{0,35}هيرجع[^\n]{0,35}(?:ابعته|أبعته|نبعته))/i;
function orderDelayEvidenceIds(view) {
  return view.interaction.messages.filter((m) => m.meaningful && (m.role === "staff" ? STAFF_DELAY_NOTICE_RX.test(m.text) : m.role === "customer" && ORDER_CONTEXT_RX.test(m.text) && DELAY_RX2.test(m.text))).map((m) => m.id);
}
function isStaffOrderDelayNotice(text6) {
  return STAFF_DELAY_NOTICE_RX.test(text6);
}
function isCustomerOrderDelay(text6) {
  return ORDER_CONTEXT_RX.test(text6) && DELAY_RX2.test(text6);
}

// src/lib/salesIntelligence/conversationClosingEvidence.ts
var OFFICIAL = /(?:(?:نتشرف|تشرفنا)[^\n]{0,60}(?:ب\s*خدم(?:ة|ه)?|خدمت)[^\n]{0,40}(?:24|٢٤|أي\s*وقت|اى\s*وقت|اي\s*وقت)|صيدليات?\s*دواء[^\n]{0,60}(?:تحت\s*(?:أمر|امر)|نتشرف|تتشرف|في\s*خدمت)|(?:نتشرف|تشرفنا)\s*ب\s*خدم(?:ة|ه)\s*حضرتك\s*(?:دائم|في\s*أي\s*وقت)?)/i;
var RESPECTFUL = /(?:تحت\s*(?:أمر|امر)\s*حضرتك|تحت\s*امرك|شكر(?:ا|ًا)\s*(?:لحضرتك|لتواصلك)|العفو\s*(?:يا\s*فندم)?|تشرفنا\s*(?:بخدمت|بالكلام)|في\s*(?:أي|اي|أى)\s*وقت|(?:ألف|الف)\s*سلام[ةه])/i;
var THANKS = /شكرا|شكرًا|شكراً|متشكر|تسلم|تسلمى|تسلمي|جزاك|ربنا\s*يكرمك|الله\s*يخليك/i;
var NEW_NEED = /عايز|عاوز|محتاج|ممكن|ينفع|بكام|سعر|موجود|متوفر|ابعت|ابعث|هات|لو\s*سمحت|سؤال|استفسار|كمان|[؟?]/i;
var BARE_ACK = /^(?:تمام|ماشي|حاضر|اوكي|أوكي|اوك|ok|العفو)[\s🌷🌸✨💚🙏!.،]*$/iu;
function isClosingCourtesy(text6) {
  return BARE_ACK.test(text6.trim()) || THANKS.test(text6) && !NEW_NEED.test(text6);
}
function observableClosing(view) {
  const messages = view.interaction.messages.filter((m) => m.role === "staff" || m.role === "customer").slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const meaningful = messages.filter((m) => m.meaningful);
  let respectful = null;
  for (const candidate of meaningful.slice(-5).reverse()) {
    if (candidate.role !== "staff") continue;
    const index = messages.findIndex((m) => m.id === candidate.id);
    const before = messages.slice(0, index);
    if (!messages.some((m) => m.role === "customer")) continue;
    const laterCustomer = messages.slice(index + 1).filter((m) => m.role === "customer");
    if (laterCustomer.some((m) => !m.meaningful || !isClosingCourtesy(m.text))) continue;
    if (OFFICIAL.test(candidate.text)) return { kind: "official", messageId: candidate.id };
    if (!RESPECTFUL.test(candidate.text)) continue;
    const lastCustomer = before.filter((m) => m.role === "customer" && m.meaningful).at(-1);
    const explicitFarewell = /العفو|تشرفنا|في\s*(?:أي|اي|أى)\s*وقت|(?:ألف|الف)\s*سلام[ةه]/i.test(candidate.text);
    if (explicitFarewell || lastCustomer && isClosingCourtesy(lastCustomer.text)) {
      respectful ??= { kind: "respectful", messageId: candidate.id };
    }
  }
  return respectful;
}
function closingAbsenceAssessable(view) {
  const last = view.interaction.messages.filter((m) => m.role === "customer" || m.role === "staff" && m.meaningful).at(-1);
  if (last?.role === "customer" && (!last.meaningful || !isClosingCourtesy(last.text))) return false;
  return ["sale_proven", "financially_settled", "awaiting_invoice", "customer_declined"].includes(view.journey.currentState) || view.lostOpportunity.state === "lost" && view.lostOpportunity.recoverability === "none" || view.journey.currentState === "information_only" && last?.role === "customer" && isClosingCourtesy(last.text);
}

// src/lib/salesIntelligence/conversationClinicalReview.ts
var CONSULTATION_CONTEXT_RX = /(?:استشار(?:ة|ه)|تشخيص|اعراض|أعراض|حامل|حمل|رضاع(?:ة|ه)|مرضع|طفل|رضيع|حساسي(?:ة|ه)|ضغط|سكر|حرار(?:ة|ه)|كح(?:ة|ه)|اسهال|إسهال|قيء|ترجيع|استفراغ|دوخ(?:ة|ه)|التهاب|صداع|وجع|ألم|الم(?=$|[\s،,.!?؟])|رشح|برد|جرح|تداخل|يتعارض|روشت(?:ة|ه)|تحليل|مناسب\s+(?:ل|مع)|آمن\s+(?:ل|مع)|امن\s+(?:ل|مع))/i;
var DOSAGE_USAGE_RX = /(?:جرع(?:ة|ه)|طريق(?:ة|ه)\s*الاستخدام|طريقة\s*الإستخدام|(?:مرة|مره|مرتين|ثلاث\s*مرات|اربع\s*مرات|أربع\s*مرات)\s*(?:في|ف)?\s*(?:اليوم|يوميا|يوميًا)?|كل\s*\d+\s*(?:ساع(?:ة|ه)|ساعات)|(?:قبل|بعد)\s*(?:الاكل|الأكل)|على\s*الريق|لمد(?:ة|ه)\s*\d+\s*(?:يوم|ايام|أيام)|(?:خد|خدي|خدوا|ياخد|تاخد|تاخدي|يتاخد|تؤخذ|استخدم|استخدمي|يستخدم)\s+[^\n]{0,40}(?:قرص|كبسول(?:ة|ه)|مل|ملي|نقط(?:ة|ه)?|بخ(?:ة|ه)|بختين|ملعق(?:ة|ه)|معلق(?:ة|ه)))/i;
var MEDIA_PLACEHOLDER_RX = /(?:<image omitted>|<voice message omitted>|audio omitted|<video omitted>|<document omitted>|صورة محذوفة|صوت محذوف|فيديو محذوف)/i;
function ordered(view) {
  return view.interaction.messages.slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}
function contextWindow(messages, triggerIds) {
  const triggerSet = new Set(triggerIds);
  const indexes = messages.map((message2, index) => triggerSet.has(message2.id) ? index : -1).filter((index) => index >= 0);
  const picked = /* @__PURE__ */ new Set();
  for (const index of indexes) {
    for (let i = Math.max(0, index - 2); i <= Math.min(messages.length - 1, index + 2); i += 1) {
      const message2 = messages[i];
      if (message2.role === "system") continue;
      picked.add(message2.id);
    }
  }
  return messages.filter((message2) => picked.has(message2.id)).map((message2) => message2.id);
}
function section(messages, triggerMessageIds, kind) {
  if (!triggerMessageIds.length) {
    return {
      present: false,
      evidenceMessageIds: [],
      triggerMessageIds: [],
      mediaContextMissing: false,
      reason: kind === "consultation" ? "\u0644\u0645 \u064A\u062A\u0645 \u0631\u0635\u062F \u0633\u064A\u0627\u0642 \u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u0637\u0628\u064A\u0629 \u0648\u0627\u0636\u062D \u0641\u064A \u0627\u0644\u0646\u0635 \u0627\u0644\u0645\u062A\u0627\u062D." : "\u0644\u0645 \u064A\u062A\u0645 \u0631\u0635\u062F \u0634\u0631\u062D \u062C\u0631\u0639\u0629 \u0623\u0648 \u0637\u0631\u064A\u0642\u0629 \u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0641\u064A \u0631\u0633\u0627\u0626\u0644 \u0627\u0644\u0645\u0648\u0638\u0641."
    };
  }
  const evidenceMessageIds = contextWindow(messages, triggerMessageIds);
  const evidenceSet = new Set(evidenceMessageIds);
  const mediaContextMissing = messages.some(
    (message2) => evidenceSet.has(message2.id) && MEDIA_PLACEHOLDER_RX.test(message2.text)
  );
  return {
    present: true,
    evidenceMessageIds,
    triggerMessageIds,
    mediaContextMissing,
    reason: kind === "consultation" ? "\u062A\u0645 \u0631\u0635\u062F \u0633\u064A\u0627\u0642 \u0627\u0633\u062A\u0634\u0627\u0631\u0629/\u062D\u0627\u0644\u0629 \u0635\u062D\u064A\u0629. \u064A\u064F\u0639\u0631\u0636 \u0644\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u0645\u0646\u0641\u0635\u0644\u064B\u0627 \u0648\u0644\u0627 \u064A\u0635\u062F\u0631 \u0639\u0646\u0647 \u062A\u0642\u064A\u064A\u0645 \u0637\u0628\u064A \u0622\u0644\u064A." : "\u0648\u0631\u062F \u0633\u064A\u0627\u0642 \u062C\u0631\u0639\u0629 \u0623\u0648 \u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0641\u064A \u0631\u0633\u0627\u0644\u0629 \u0645\u0648\u0638\u0641\u061B \u0642\u062F \u064A\u0643\u0648\u0646 \u0633\u0624\u0627\u0644\u064B\u0627 \u0623\u0648 \u0634\u0631\u062D\u064B\u0627. \u064A\u064F\u0639\u0631\u0636 \u0627\u0644\u0646\u0635 \u0644\u0644\u0645\u0631\u0627\u062C\u0639 \u0648\u0644\u0627 \u064A\u0639\u0646\u064A \u0627\u0644\u0631\u0635\u062F \u0623\u0646 \u0634\u0631\u062D\u064B\u0627 \u0643\u0627\u0645\u0644\u064B\u0627 \u0623\u0648 \u0635\u062D\u064A\u062D\u064B\u0627 \u0642\u062F \u062A\u0645."
  };
}
function buildConversationClinicalReview(view) {
  const messages = ordered(view);
  const consultationTriggers = messages.filter((message2) => message2.meaningful && CONSULTATION_CONTEXT_RX.test(message2.text)).map((message2) => message2.id);
  const dosageTriggers = messages.filter(
    (message2) => message2.role === "staff" && message2.meaningful && DOSAGE_USAGE_RX.test(message2.text)
  ).map((message2) => message2.id);
  const consultation = section(messages, consultationTriggers, "consultation");
  const dosageUsage = section(messages, dosageTriggers, "dosage");
  return {
    version: "conversation-clinical-review-v1",
    caseId: view.caseId,
    detected: consultation.present || dosageUsage.present,
    manualReviewOnly: true,
    consultation,
    dosageUsage
  };
}

// src/lib/salesIntelligence/conversationEvaluationEvidence.ts
var CONVERSATION_EVALUATION_CONTRACT = {
  first_response_speed: {
    key: "first_response_speed",
    sources: ["interaction_timing"],
    externalSources: [],
    question: "\u0643\u0645 \u0627\u0633\u062A\u063A\u0631\u0642 \u0623\u0648\u0644 \u0631\u062F \u062D\u0642\u064A\u0642\u064A \u0645\u0646 \u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629 \u0628\u0639\u062F \u0623\u0648\u0644 \u0631\u0633\u0627\u0644\u0629 \u0639\u0645\u064A\u0644 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644\u061F",
    forbiddenShortcuts: ["created_at \u0644\u0644\u0645\u0635\u062F\u0631", "\u0648\u0642\u062A \u0631\u0641\u0639 \u0627\u0644\u0645\u0644\u0641", "\u062A\u0648\u0642\u064A\u062A \u0631\u0633\u0627\u0644\u0629 \u0645\u0646 \u062A\u0641\u0627\u0639\u0644 \u0622\u062E\u0631"]
  },
  greeting: {
    key: "greeting",
    sources: ["interaction_text"],
    externalSources: [],
    question: "\u0647\u0644 \u0628\u062F\u0623 \u0627\u0644\u0631\u062F \u0628\u062A\u0631\u062D\u064A\u0628 \u0645\u0647\u0646\u064A \u0645\u0646\u0627\u0633\u0628 \u0644\u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644\u061F",
    forbiddenShortcuts: ["\u0648\u062C\u0648\u062F \u0643\u0644\u0645\u0629 \u0627\u0644\u0633\u0644\u0627\u0645 \u0641\u064A \u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u0639\u0645\u064A\u0644", "\u0631\u0633\u0627\u0644\u0629 \u062A\u0631\u062D\u064A\u0628 \u0645\u0646 \u062A\u0641\u0627\u0639\u0644 \u0622\u062E\u0631"]
  },
  doctor_name: {
    key: "doctor_name",
    sources: ["interaction_text", "staff_identity"],
    externalSources: [],
    question: "\u0647\u0644 \u0639\u0631\u0651\u0641 \u0627\u0644\u0645\u0648\u0638\u0641 \u0646\u0641\u0633\u0647 \u0628\u0648\u0636\u0648\u062D \u0641\u064A \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629\u061F",
    forbiddenShortcuts: ["sender \u062A\u0642\u0646\u064A \u0645\u062B\u0644 You", "\u062A\u062E\u0645\u064A\u0646 \u0627\u0644\u0627\u0633\u0645 \u0645\u0646 \u0627\u0644\u0641\u0631\u0639 \u0623\u0648 \u0627\u0644\u0634\u064A\u0641\u062A"]
  },
  customer_name: {
    key: "customer_name",
    sources: ["customer_identity", "interaction_text"],
    externalSources: [],
    question: "\u0625\u0630\u0627 \u0643\u0627\u0646\u062A \u0647\u0648\u064A\u0629 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0648\u062B\u0648\u0642\u0629\u060C \u0647\u0644 \u062A\u0645 \u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0627\u0633\u0645\u0647 \u0628\u0634\u0643\u0644 \u0645\u0646\u0627\u0633\u0628\u061F",
    forbiddenShortcuts: ["\u0627\u0633\u0645 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645", "\u062C\u0632\u0621 \u0631\u0642\u0645\u064A \u0645\u0646 \u0643\u0648\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0643\u0623\u0646\u0647 \u0627\u0633\u0645"]
  },
  tone: {
    key: "tone",
    sources: ["interaction_text"],
    externalSources: [],
    question: "\u0647\u0644 \u0623\u0633\u0644\u0648\u0628 \u0627\u0644\u0631\u062F \u0645\u062D\u062A\u0631\u0645 \u0648\u0648\u0627\u0636\u062D \u0648\u0645\u0647\u0646\u064A \u0639\u0628\u0631 \u0627\u0644\u0631\u0633\u0627\u0626\u0644 \u0627\u0644\u0641\u0639\u0644\u064A\u0629\u061F",
    forbiddenShortcuts: ["\u0643\u0644\u0645\u0629 \u0648\u0627\u062D\u062F\u0629 \u0645\u0646\u0641\u0631\u062F\u0629", "\u0625\u064A\u0645\u0648\u062C\u064A \u0648\u0627\u062D\u062F", "\u0637\u0648\u0644 \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0648\u062D\u062F\u0647"]
  },
  understanding: {
    key: "understanding",
    sources: ["customer_need", "interaction_text", "product_lifecycle"],
    externalSources: [],
    question: "\u0647\u0644 \u0641\u0647\u0645 \u0627\u0644\u0645\u0648\u0638\u0641 \u0627\u062D\u062A\u064A\u0627\u062C \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u062D\u0642\u064A\u0642\u064A \u0648\u062A\u0639\u0627\u0645\u0644 \u0645\u0639\u0647 \u062F\u0648\u0646 \u0627\u062E\u062A\u0631\u0627\u0639 \u0637\u0644\u0628 \u0623\u0648 \u0635\u0646\u0641\u061F",
    forbiddenShortcuts: ["\u062C\u0645\u0644\u0629 \u062A\u0631\u062D\u064A\u0628 \u0643\u0637\u0644\u0628", "\u0627\u0644\u062D\u0627\u062C\u0627\u062A \u062F\u064A \u0643\u0627\u0633\u0645 \u0635\u0646\u0641", "\u0645\u062D\u062A\u0648\u0649 \u0635\u0648\u0631\u0629/\u0641\u0648\u064A\u0633 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D"]
  },
  followup_after_wait: {
    key: "followup_after_wait",
    sources: ["interaction_timing", "follow_up", "interaction_text"],
    externalSources: [],
    question: "\u0625\u0630\u0627 \u0648\u0639\u062F \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0627\u0644\u0631\u062C\u0648\u0639\u060C \u0647\u0644 \u0631\u062C\u0639 \u062E\u0644\u0627\u0644 \u0627\u0644\u0648\u0642\u062A \u0627\u0644\u0645\u0646\u0627\u0633\u0628 \u0648\u0628\u0646\u0641\u0633 \u0645\u0648\u0636\u0648\u0639 \u0627\u0644\u0637\u0644\u0628\u061F",
    forbiddenShortcuts: ["\u0623\u064A \u0631\u0633\u0627\u0644\u0629 \u0644\u0627\u062D\u0642\u0629 \u063A\u064A\u0631 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0627\u0644\u0648\u0639\u062F", "\u0641\u0631\u0642 \u0648\u0642\u062A \u0628\u064A\u0646 \u062C\u0644\u0633\u062A\u064A\u0646 \u0645\u062E\u062A\u0644\u0641\u062A\u064A\u0646"]
  },
  consultation_quality: {
    key: "consultation_quality",
    sources: ["customer_need", "product_lifecycle", "interaction_text"],
    externalSources: [],
    question: "\u0625\u0630\u0627 \u0643\u0627\u0646\u062A \u0647\u0646\u0627\u0643 \u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u0641\u0639\u0644\u064A\u0629\u060C \u0647\u0644 \u0627\u0644\u0631\u062F \u0645\u0646\u0627\u0633\u0628 \u0644\u0644\u0627\u062D\u062A\u064A\u0627\u062C \u0648\u0645\u0633\u0646\u0648\u062F \u0628\u0645\u062D\u062A\u0648\u0649 \u0648\u0627\u0636\u062D\u061F",
    forbiddenShortcuts: ["\u062A\u0642\u064A\u064A\u0645 \u0637\u0628\u064A \u0645\u0646 \u0635\u0648\u0631\u0629/\u0641\u0648\u064A\u0633 \u063A\u064A\u0631 \u0645\u0642\u0631\u0648\u0621", "\u0642\u0648\u0629 \u0627\u0644\u0628\u064A\u0639 \u0643\u0628\u062F\u064A\u0644 \u0639\u0646 \u062C\u0648\u062F\u0629 \u0627\u0644\u0627\u0633\u062A\u0634\u0627\u0631\u0629"]
  },
  dosage_explanation: {
    key: "dosage_explanation",
    sources: ["interaction_text", "product_lifecycle"],
    externalSources: [],
    question: "\u0639\u0646\u062F\u0645\u0627 \u064A\u0644\u0632\u0645 \u0634\u0631\u062D \u0627\u0633\u062A\u062E\u062F\u0627\u0645/\u062C\u0631\u0639\u0629\u060C \u0647\u0644 \u062A\u0645 \u0634\u0631\u062D\u0647 \u0646\u0635\u064A\u064B\u0627 \u0628\u0634\u0643\u0644 \u0648\u0627\u0636\u062D\u061F",
    forbiddenShortcuts: ["\u0627\u0641\u062A\u0631\u0627\u0636 \u0627\u0644\u062C\u0631\u0639\u0629 \u0645\u0646 \u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641", "\u0627\u0641\u062A\u0631\u0627\u0636 \u0623\u0646 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u062A\u062B\u0628\u062A \u0634\u0631\u062D \u0627\u0644\u062C\u0631\u0639\u0629"]
  },
  unavailable_items: {
    key: "unavailable_items",
    sources: ["product_lifecycle", "customer_need", "lost_opportunity", "follow_up"],
    externalSources: [],
    question: "\u0625\u0630\u0627 \u0643\u0627\u0646 \u0647\u0646\u0627\u0643 \u0646\u0642\u0635 \u0645\u062B\u0628\u062A\u060C \u0647\u0644 \u062A\u0645 \u0627\u0644\u062A\u0639\u0627\u0645\u0644 \u0645\u0639\u0647 \u0628\u0628\u062F\u064A\u0644/\u062A\u0633\u062C\u064A\u0644/\u0645\u062A\u0627\u0628\u0639\u0629 \u0645\u0646\u0627\u0633\u0628\u0629\u061F",
    forbiddenShortcuts: ["\u0643\u0644\u0645\u0629 \u0645\u062A\u0627\u062D\u0629 \u0641\u064A \u0633\u064A\u0627\u0642 \u0627\u0644\u062A\u0648\u0635\u064A\u0644", "\u0633\u0624\u0627\u0644 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u062D\u062F\u0647 \u0643\u0625\u062B\u0628\u0627\u062A \u0639\u062F\u0645 \u0627\u0644\u062A\u0648\u0641\u0631"]
  },
  sales_closing: {
    key: "sales_closing",
    sources: ["customer_need", "basket", "sale_proof", "journey", "lost_opportunity"],
    externalSources: [],
    question: "\u0647\u0644 \u0623\u062F\u0627\u0631 \u0627\u0644\u0645\u0648\u0638\u0641 \u0641\u0631\u0635\u0629 \u0627\u0644\u0628\u064A\u0639 \u062D\u062A\u0649 \u0646\u062A\u064A\u062C\u0629 \u0648\u0627\u0636\u062D\u0629\u060C \u0645\u0639 \u0641\u0635\u0644 \u0627\u0644\u0628\u064A\u0639 \u0627\u0644\u0645\u062B\u0628\u062A \u0639\u0646 \u0627\u0644\u0641\u0631\u0635\u0629 \u0627\u0644\u0645\u0641\u062A\u0648\u062D\u0629\u061F",
    forbiddenShortcuts: ["\u0645\u062C\u0631\u062F \u0648\u062C\u0648\u062F \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0631\u0634\u062D\u0629", "\u0631\u0633\u0627\u0644\u0629 \u062C\u0627\u0631\u064A \u0627\u0644\u0625\u0631\u0633\u0627\u0644 \u0648\u062D\u062F\u0647\u0627 \u0643\u0628\u064A\u0639", "\u0627\u0644\u0639\u0645\u064A\u0644 \u0644\u0645 \u064A\u0631\u062F = \u062A\u0642\u0635\u064A\u0631 \u0645\u0648\u0638\u0641"]
  },
  cross_sell_upsell: {
    key: "cross_sell_upsell",
    sources: ["customer_need", "product_lifecycle", "interaction_text"],
    externalSources: [],
    question: "\u0647\u0644 \u0643\u0627\u0646\u062A \u0647\u0646\u0627\u0643 \u0641\u0631\u0635\u0629 \u0645\u0643\u0645\u0644\u0629 \u062D\u0642\u064A\u0642\u064A\u0629 \u0648\u0647\u0644 \u062A\u0645 \u0627\u0642\u062A\u0631\u0627\u062D\u0647\u0627 \u0628\u0634\u0643\u0644 \u0645\u0646\u0627\u0633\u0628 \u062F\u0648\u0646 \u0636\u063A\u0637\u061F",
    forbiddenShortcuts: ["\u0648\u062C\u0648\u062F \u0623\u0643\u062B\u0631 \u0645\u0646 \u0635\u0646\u0641 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0648\u062D\u062F\u0647", "\u0623\u064A \u0625\u0636\u0627\u0641\u0629 \u0644\u0644\u0633\u0644\u0629 = Cross-sell"]
  },
  angry_customer: {
    key: "angry_customer",
    sources: ["interaction_text", "lost_opportunity", "journey"],
    externalSources: [],
    question: "\u0625\u0630\u0627 \u0648\u064F\u062C\u062F \u063A\u0636\u0628/\u0634\u0643\u0648\u0649 \u062D\u0642\u064A\u0642\u064A\u0629\u060C \u0643\u064A\u0641 \u0627\u062D\u062A\u0648\u0627\u0647\u0627 \u0627\u0644\u0645\u0648\u0638\u0641 \u0648\u0647\u0644 \u0642\u062F\u0645 \u062D\u0644\u064B\u0627 \u0648\u0627\u0636\u062D\u064B\u0627\u061F",
    forbiddenShortcuts: ["\u0643\u0644\u0645\u0629 \u0645\u0634\u0643\u0644\u0629 \u0648\u062D\u062F\u0647\u0627", "\u062A\u0623\u062E\u064A\u0631 \u062A\u0634\u063A\u064A\u0644\u064A \u0648\u062D\u062F\u0647 \u0643\u062E\u0637\u0623 \u0645\u0648\u0638\u0641"]
  },
  order_confirmation: {
    key: "order_confirmation",
    sources: ["basket", "sale_proof", "journey", "interaction_text"],
    externalSources: [],
    question: "\u0647\u0644 \u062A\u0645 \u062A\u0644\u062E\u064A\u0635 \u0627\u0644\u0637\u0644\u0628 \u0648\u062A\u0623\u0643\u064A\u062F\u0647 \u0628\u0634\u0643\u0644 \u0645\u0646\u0627\u0633\u0628 \u0642\u0628\u0644 \u0627\u0644\u062A\u0646\u0641\u064A\u0630\u060C \u0639\u0646\u062F\u0645\u0627 \u064A\u0643\u0648\u0646 \u0627\u0644\u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0645\u0646\u0637\u0628\u0642\u064B\u0627\u061F",
    forbiddenShortcuts: ["\u062A\u0637\u0628\u064A\u0642 \u0627\u0644\u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0639\u0644\u0649 \u0627\u0633\u062A\u0641\u0633\u0627\u0631 \u0641\u0642\u0637", "\u0627\u0639\u062A\u0628\u0627\u0631 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0628\u062F\u064A\u0644\u064B\u0627 \u0639\u0646 \u0633\u0644\u0648\u0643 \u0627\u0644\u062A\u0623\u0643\u064A\u062F \u062F\u0627\u062E\u0644 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629"]
  },
  order_delay_handling: {
    key: "order_delay_handling",
    sources: ["interaction_timing", "follow_up", "lost_opportunity", "interaction_text"],
    externalSources: [],
    question: "\u0639\u0646\u062F \u0648\u062C\u0648\u062F \u062A\u0623\u062E\u064A\u0631 \u0645\u062B\u0628\u062A\u060C \u0647\u0644 \u0623\u0628\u0644\u063A \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u062A\u0627\u0628\u0639 \u0628\u0635\u0648\u0631\u0629 \u0645\u0646\u0627\u0633\u0628\u0629 \u062F\u0648\u0646 \u062A\u062D\u0645\u064A\u0644\u0647 \u0633\u0628\u0628\u064B\u0627 \u062E\u0627\u0631\u062C \u0625\u0631\u0627\u062F\u062A\u0647\u061F",
    forbiddenShortcuts: ["\u0632\u0645\u0646 \u0637\u0648\u064A\u0644 \u0628\u062F\u0648\u0646 \u062F\u0644\u064A\u0644 \u0623\u0646\u0647 \u062A\u0623\u062E\u064A\u0631 \u0623\u0648\u0631\u062F\u0631", "\u0646\u0633\u0628\u0629 \u062E\u0637\u0623 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0644\u0644\u062F\u0643\u062A\u0648\u0631 \u062A\u0644\u0642\u0627\u0626\u064A\u064B\u0627"]
  },
  customer_request_registration: {
    key: "customer_request_registration",
    sources: ["customer_need", "follow_up", "interaction_text"],
    externalSources: ["operational_request_log"],
    question: "\u0625\u0630\u0627 \u0648\u0639\u062F \u0628\u062A\u0648\u0641\u064A\u0631 \u0635\u0646\u0641 \u0623\u0648 \u0645\u062A\u0627\u0628\u0639\u0629 \u0637\u0644\u0628\u060C \u0647\u0644 \u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0637\u0644\u0628 \u0641\u0639\u0644\u064A\u064B\u0627 \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645\u061F",
    forbiddenShortcuts: ["\u0642\u0627\u0644 \u0633\u062C\u0644\u062A \u0641\u064A \u0648\u0627\u062A\u0633\u0627\u0628 = \u0625\u062B\u0628\u0627\u062A \u0627\u0644\u062A\u0633\u062C\u064A\u0644", "\u0648\u062C\u0648\u062F Follow-up \u0646\u0635\u064A \u0628\u062F\u0648\u0646 \u0633\u062C\u0644 \u0646\u0638\u0627\u0645"]
  },
  exceptional_followup_recognition: {
    key: "exceptional_followup_recognition",
    sources: ["customer_need", "follow_up", "customer_identity"],
    externalSources: ["operational_request_log"],
    question: "\u0625\u0630\u0627 \u0643\u0627\u0646\u062A \u0627\u0644\u062D\u0627\u0644\u0629 \u062A\u0633\u062A\u062D\u0642 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629\u060C \u0647\u0644 \u062A\u0645 \u0627\u0644\u062A\u0639\u0631\u0641 \u0639\u0644\u064A\u0647\u0627 \u0648\u062A\u0633\u062C\u064A\u0644\u0647\u0627 \u0628\u0627\u0644\u0641\u0639\u0644\u061F",
    forbiddenShortcuts: ["\u0627\u0639\u062A\u0628\u0627\u0631 \u0643\u0644 \u0639\u0645\u064A\u0644 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629", "\u0627\u0633\u062A\u0646\u062A\u0627\u062C \u0627\u0644\u062A\u0633\u062C\u064A\u0644 \u0645\u0646 \u0646\u0635 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0641\u0642\u0637"]
  },
  purchase_history_usage: {
    key: "purchase_history_usage",
    sources: ["customer_identity", "interaction_text"],
    externalSources: ["purchase_history"],
    question: "\u0625\u0630\u0627 \u0643\u0627\u0646 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0634\u0631\u0627\u0621 \u0645\u062A\u0627\u062D\u064B\u0627 \u0648\u0645\u0641\u064A\u062F\u064B\u0627\u060C \u0647\u0644 \u0627\u0633\u062A\u064F\u062E\u062F\u0645 \u0628\u0634\u0643\u0644 \u0635\u062D\u064A\u062D \u0641\u064A \u0627\u0644\u0631\u062F \u0623\u0648 \u0627\u0644\u062A\u0631\u0634\u064A\u062D\u061F",
    forbiddenShortcuts: ["\u0648\u062C\u0648\u062F \u0641\u0627\u062A\u0648\u0631\u0629 \u062D\u0627\u0644\u064A\u0629 \u0643\u0623\u0646\u0647 \u062A\u0627\u0631\u064A\u062E \u0634\u0631\u0627\u0621 \u0633\u0627\u0628\u0642", "\u062E\u0635\u0645 \u0644\u0639\u062F\u0645 \u0627\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0628\u062F\u0648\u0646 \u0625\u062B\u0628\u0627\u062A \u0623\u0646 \u0627\u0644\u062A\u0627\u0631\u064A\u062E \u0643\u0627\u0646 \u0645\u062A\u0627\u062D\u064B\u0627 \u0648\u0645\u0641\u064A\u062F\u064B\u0627"]
  },
  closing_message: {
    key: "closing_message",
    sources: ["interaction_text", "journey"],
    externalSources: [],
    question: "\u0647\u0644 \u0648\u0631\u062F \u062E\u062A\u0627\u0645 \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u0641\u064A \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u062A\u0628\u0627\u062F\u0644 \u0627\u0644\u0645\u062A\u0627\u062D\u061F \u0648\u0625\u0630\u0627 \u063A\u0627\u0628\u060C \u0647\u0644 \u062A\u0648\u062C\u062F \u0646\u0647\u0627\u064A\u0629 \u0645\u062B\u0628\u062A\u0629 \u062A\u0633\u0645\u062D \u0628\u062A\u0642\u064A\u064A\u0645 \u063A\u064A\u0627\u0628\u0647\u061F",
    forbiddenShortcuts: ["\u0645\u0639\u0627\u0642\u0628\u0629 \u0645\u062D\u0627\u062F\u062B\u0629 \u0645\u0627 \u0632\u0627\u0644\u062A \u0645\u0641\u062A\u0648\u062D\u0629", "\u0627\u0639\u062A\u0628\u0627\u0631 \u0623\u064A \u0631\u0633\u0627\u0644\u0629 \u0634\u0643\u0631 \u062E\u062A\u0627\u0645\u064B\u0627 \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641", "\u0627\u0634\u062A\u0631\u0627\u0637 \u0625\u062B\u0628\u0627\u062A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0644\u0644\u0627\u0639\u062A\u0631\u0627\u0641 \u0628\u0639\u0628\u0627\u0631\u0629 \u0627\u0644\u062E\u062A\u0627\u0645 \u0646\u0641\u0633\u0647\u0627"]
  }
};
function hasSubstantiveBasket(view) {
  return view.basket.activeItems.length > 0 || view.basket.confirmed || view.basket.announcedTotal != null || view.basket.versions.some((version) => version.itemCount > 0 || Boolean(version.confirmedAt) || version.announcedTotal != null);
}
function extraOfferCandidates(view) {
  return view.products.filter((product) => {
    if (!product.roles.includes("offered") || product.roles.includes("requested") || product.roles.includes("alternative")) return false;
    const lifecycle = view.need.products.find((candidate) => candidate.key === product.productKey);
    if (!lifecycle?.confidence.ruleIds.includes("need.product.explicit_staff_offer")) return true;
    const ids = new Set(lifecycle.evidenceMessageIds);
    return view.products.some((other) => other.roles.includes("requested") && other.productKey !== product.productKey) && view.interaction.messages.some((message2) => message2.role === "staff" && ids.has(message2.id) && /كمان|معاه|معاها|بجانب|إضاف|اضاف|مكمل/u.test(message2.text));
  });
}
var ORDER_STATUS_INQUIRY_RX = /(?:الطلب|الاوردر|الأوردر|المندوب|الدليفري|التوصيل)[^\n]{0,30}(?:فين|امتى|إمتى|هيوصل|هيجي|اتأخر|اتاخر|متأخر|لسه|مجاش|موصلش)/u;
function isOrderStatusServiceOnly(view) {
  if (view.products.length > 0 || hasSubstantiveBasket(view)) return false;
  const customerTurns = view.interaction.messages.filter((message2) => message2.role === "customer" && message2.meaningful);
  return customerTurns.some((message2) => ORDER_STATUS_INQUIRY_RX.test(message2.text));
}
function conversationComplaintAssessment(view) {
  return deriveCanonicalComplaintAssessment({
    caseId: view.caseId,
    messages: view.interaction.messages.slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
  });
}
function isComplaintServiceOnly(view) {
  const complaint = conversationComplaintAssessment(view);
  return Boolean(complaint && ["detected", "recovery_attempted", "resolved", "unresolved"].includes(complaint.state)) && !view.sale.isSaleCountable && !hasSubstantiveBasket(view) && !view.products.some((product) => product.roles.includes("requested") || product.roles.includes("offered"));
}
function salesCriteriaApplicable(view) {
  if (view.sale.isSaleCountable) return true;
  if (isComplaintServiceOnly(view)) return false;
  if (view.interaction.caseType === "follow_up" || view.interaction.caseType === "information_only") return false;
  if (isOrderStatusServiceOnly(view)) return false;
  return view.interaction.caseType === "sales_opportunity" || view.interaction.caseType === "mixed" || hasSubstantiveBasket(view);
}
function uniq2(values) {
  return Array.from(new Set(values.filter(Boolean)));
}
function interactionEvidence(view) {
  return view.interaction.messages.map((message2) => message2.id);
}
function sourceAvailability(view, external) {
  const available = /* @__PURE__ */ new Set();
  if (view.interaction.messages.length) {
    available.add("interaction_text");
    available.add("interaction_timing");
  }
  if (view.customer.identityStatus === "resolved") available.add("customer_identity");
  if (view.staff.participants.some((participant) => participant.staffId)) available.add("staff_identity");
  if (view.need.primaryNeed || view.need.evidenceMessageIds.length || view.need.needDeclined) available.add("customer_need");
  if (view.products.length) available.add("product_lifecycle");
  if (hasSubstantiveBasket(view)) available.add("basket");
  if (view.sale.proofState !== "unknown" || view.sale.selectedInvoiceId) available.add("sale_proof");
  if (view.journey) available.add("journey");
  if (view.lostOpportunity) available.add("lost_opportunity");
  if (view.followUp) available.add("follow_up");
  if (external.invoiceItemsAvailable) available.add("invoice_items");
  if (external.operationalRequestLogAvailable) available.add("operational_request_log");
  if (external.purchaseHistoryAvailable) available.add("purchase_history");
  return available;
}
function criterionApplicable(view, key, clinical) {
  switch (key) {
    case "customer_name":
      return view.customer.identityStatus === "resolved";
    case "followup_after_wait":
      return view.interaction.messages.some(
        (message2) => message2.role === "staff" && message2.meaningful && isStaffFollowUpPromiseV32(message2.text)
      );
    case "consultation_quality":
      return clinical.consultation.present;
    case "dosage_explanation":
      return clinical.dosageUsage.present;
    case "unavailable_items":
      return view.unavailableDemand.length > 0 || view.products.some((product) => product.availability === "unavailable") || view.need.unlinkedAvailability.some((item) => item.state === "unavailable");
    case "sales_closing":
      return salesCriteriaApplicable(view);
    case "order_confirmation": {
      const applicability = view.coachingEvidence.protocolApplicability;
      if (applicability) return applicability === "applicable";
      return view.basket.confirmed || view.sale.summaryPresented || view.sale.customerConfirmed || view.sale.staffConfirmed;
    }
    case "cross_sell_upsell":
      return salesCriteriaApplicable(view) && extraOfferCandidates(view).length > 0;
    case "angry_customer":
      return view.coachingEvidence.delayComplaintMessageIds.length > 0 || view.interaction.messages.some((message2) => /شكوى|زعلان|غاضب|مشكله|مشكلة|متأخر|تأخير/i.test(message2.text));
    case "order_delay_handling":
      return orderDelayEvidenceIds(view).length > 0;
    case "customer_request_registration":
      return view.unavailableDemand.length > 0 || view.followUp.opportunities.length > 0;
    case "exceptional_followup_recognition":
      return view.followUp.opportunities.length > 0;
    case "purchase_history_usage":
      return view.customer.identityStatus === "resolved";
    case "closing_message":
      return Boolean(observableClosing(view)) || closingAbsenceAssessable(view) || view.journey.currentState === "information_only";
    default:
      return true;
  }
}
function evidenceIdsFor(view, key, clinical) {
  switch (key) {
    case "understanding":
    case "unavailable_items":
      return uniq2([...view.need.evidenceMessageIds, ...view.evidenceSummary.evidenceMessageIds]);
    case "consultation_quality":
      return clinical.consultation.evidenceMessageIds;
    case "dosage_explanation":
      return clinical.dosageUsage.evidenceMessageIds;
    case "followup_after_wait":
      return uniq2([
        ...view.interaction.messages.filter((message2) => message2.role === "staff" && message2.meaningful && isStaffFollowUpPromiseV32(message2.text)).map((message2) => message2.id),
        ...view.followUp.opportunities.flatMap((item) => item.evidenceMessageIds)
      ]);
    case "order_delay_handling":
      return orderDelayEvidenceIds(view);
    case "customer_request_registration":
    case "exceptional_followup_recognition":
      return uniq2(view.followUp.opportunities.flatMap((item) => item.evidenceMessageIds));
    case "sales_closing":
    case "order_confirmation":
      return uniq2([...view.sale.confirmationMessageIds, ...view.lostOpportunity.evidenceMessageIds]);
    case "angry_customer":
      return uniq2([...view.coachingEvidence.delayComplaintMessageIds, ...view.lostOpportunity.evidenceMessageIds]);
    default:
      return interactionEvidence(view);
  }
}
function buildConversationEvaluationEvidence(view, external = {}) {
  const available = sourceAvailability(view, external);
  const clinical = buildConversationClinicalReview(view);
  const criteria4 = Object.keys(CONVERSATION_EVALUATION_CONTRACT).map((key) => {
    const contract = CONVERSATION_EVALUATION_CONTRACT[key];
    const applicable = criterionApplicable(view, key, clinical);
    if (!applicable) {
      return {
        key,
        readiness: "not_applicable",
        availableSources: contract.sources.filter((source) => available.has(source)),
        missingSources: [],
        evidenceMessageIds: evidenceIdsFor(view, key, clinical),
        reason: "\u0627\u0644\u0628\u0646\u062F \u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644 \u0648\u0641\u0642 \u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0646\u0641\u0633\u0647\u0627."
      };
    }
    if (key === "consultation_quality" || key === "dosage_explanation") {
      return {
        key,
        readiness: "manual_review_required",
        availableSources: contract.sources.filter((source) => available.has(source)),
        missingSources: [],
        evidenceMessageIds: evidenceIdsFor(view, key, clinical),
        reason: key === "consultation_quality" ? "\u062A\u0645 \u0631\u0635\u062F \u062C\u0632\u0621 \u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u0637\u0628\u064A\u0629\u061B \u064A\u064F\u0641\u0635\u0644 \u0644\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u0648\u0644\u0627 \u064A\u062D\u0635\u0644 \u0639\u0644\u0649 \u062F\u0631\u062C\u0629 \u0622\u0644\u064A\u0629." : "\u062A\u0645 \u0631\u0635\u062F \u062C\u0631\u0639\u0629/\u0637\u0631\u064A\u0642\u0629 \u0627\u0633\u062A\u062E\u062F\u0627\u0645\u061B \u062A\u064F\u0641\u0635\u0644 \u0644\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u0648\u0644\u0627 \u062A\u062D\u0635\u0644 \u0639\u0644\u0649 \u062F\u0631\u062C\u0629 \u0622\u0644\u064A\u0629."
      };
    }
    const missingExternal = contract.externalSources.filter((source) => !available.has(source));
    if (missingExternal.length) {
      return {
        key,
        readiness: "needs_external_evidence",
        availableSources: contract.sources.filter((source) => available.has(source)),
        missingSources: missingExternal,
        evidenceMessageIds: evidenceIdsFor(view, key, clinical),
        reason: "\u0627\u0644\u062A\u062D\u0644\u064A\u0644 \u064A\u062D\u062A\u0627\u062C \u0645\u0635\u062F\u0631 \u0646\u0638\u0627\u0645 \u0625\u0636\u0627\u0641\u064A \u0642\u0628\u0644 \u0625\u0635\u062F\u0627\u0631 \u062D\u0643\u0645 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0628\u0646\u062F."
      };
    }
    const hasCanonicalEvidence = contract.sources.some((source) => available.has(source));
    return {
      key,
      readiness: hasCanonicalEvidence ? "ready" : "insufficient_evidence",
      availableSources: contract.sources.filter((source) => available.has(source)),
      missingSources: hasCanonicalEvidence ? [] : [...contract.sources],
      evidenceMessageIds: evidenceIdsFor(view, key, clinical),
      reason: hasCanonicalEvidence ? "\u064A\u0648\u062C\u062F \u062F\u0644\u064A\u0644 \u0645\u0633\u0645\u0648\u062D \u0643\u0627\u0641\u064D \u0644\u0628\u062F\u0621 \u062A\u062D\u0644\u064A\u0644 \u0647\u0630\u0627 \u0627\u0644\u0628\u0646\u062F." : "\u0644\u0627 \u064A\u0648\u062C\u062F \u062F\u0644\u064A\u0644 \u0643\u0627\u0641\u064D\u061B \u0644\u0627 \u064A\u062C\u0648\u0632 \u062A\u062D\u0648\u064A\u0644 \u063A\u064A\u0627\u0628 \u0627\u0644\u062F\u0644\u064A\u0644 \u0625\u0644\u0649 \u062E\u0635\u0645 \u0623\u0648 \u0645\u062F\u062D."
    };
  });
  return {
    version: "conversation-evaluation-evidence-v1",
    caseId: view.caseId,
    criteria: criteria4
  };
}

// src/lib/salesIntelligence/conversationEvaluationFoundation.ts
var criterionMap = new Map(REVIEW_CRITERIA.map((criterion5) => [criterion5.key, criterion5]));
var GREETING_RX = /(?:وعليكم\s*السلام|السلام\s*عليكم|أهل[ًاا]?|اهل[ًاا]?|أهلا|اهلا|صباح\s*(?:الخير|النور)|مساء\s*(?:الخير|النور)|نورت(?:نا)?|[تن]رحب\s*(?:بكم|بك|بحضرتك|بحضراتكم))/i;
var BRAND_RX = /صيدليات?\s*دواء/i;
var STAFF_INTRO_RX = /(?:مع\s*حضرتك|معاك|معاكي|معاكم)\s+(?:د(?:كتور(?:ة)?)?\.?\s*)?([^\n،,!.]{2,40})/i;
var OFFER_HELP_RX = /(?:تحت\s*(?:أمر|امر)|أقدر\s*أساعد|اقدر\s*اساعد|نقدر\s*نساعد|[أا]ساعد\s*حضرتك|تؤمر|تؤمري|خدم(?:ة|ه|ات)\s*التوصيل\s*(?:متاح[ةه]|متوفر))/i;
function officialChoice(key, option, status, confidence3, reason, evidenceMessageIds, measuredValue) {
  const criterion5 = criterionMap.get(key);
  if (!criterion5) throw new Error(`Unknown review criterion: ${key}`);
  const choice = option ? criterion5.choices.find((item) => item.value === option) ?? null : null;
  return {
    key,
    label: criterion5.label,
    status,
    selectedOption: option,
    selectedLabel: status === "not_applicable" ? "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629" : status === "insufficient_evidence" ? "\u0627\u0644\u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u0644\u062D\u0643\u0645" : choice?.label || "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645",
    pointsEarned: status === "assessed" ? choice?.pointsEarned ?? null : null,
    maxPoints: criterion5.maxPoints,
    confidence: confidence3,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds.filter(Boolean))),
    measuredValue
  };
}
function orderedMessages(view) {
  return view.interaction.messages.slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}
function firstCustomerAndReply(view) {
  const messages = orderedMessages(view);
  const firstCustomerIndex = messages.findIndex((m) => m.role === "customer" && (m.meaningful || isUnavailableMediaPlaceholderText(m.text)));
  if (firstCustomerIndex < 0) {
    return { messages, firstCustomer: null, firstStaff: null, firstStaffIndex: -1, openingStaff: [] };
  }
  const firstCustomer = messages[firstCustomerIndex];
  const firstStaffIndex = messages.findIndex(
    (m, index) => index > firstCustomerIndex && m.role === "staff" && m.meaningful
  );
  const firstStaff = firstStaffIndex >= 0 ? messages[firstStaffIndex] : null;
  if (!firstStaff) {
    return { messages, firstCustomer, firstStaff: null, firstStaffIndex: -1, openingStaff: [] };
  }
  const firstStaffAt = new Date(firstStaff.at).getTime();
  const openingStaff = [];
  for (let i = firstStaffIndex; i < messages.length; i += 1) {
    const message2 = messages[i];
    if (i > firstStaffIndex && message2.role === "customer" && message2.meaningful) break;
    if (message2.role !== "staff" || !message2.meaningful) continue;
    const at = new Date(message2.at).getTime();
    if (Number.isFinite(at) && Number.isFinite(firstStaffAt) && at - firstStaffAt > 3 * 60 * 1e3) break;
    openingStaff.push(message2);
    if (openingStaff.length >= 4) break;
  }
  return { messages, firstCustomer, firstStaff, firstStaffIndex, openingStaff };
}
function responseOption(seconds) {
  if (seconds <= 5 * 60) return "within_5";
  if (seconds <= 10 * 60) return "five_to_10";
  if (seconds <= 20 * 60) return "ten_to_20";
  if (seconds <= 30 * 60) return "over_20";
  return "over_30";
}
function assessFirstResponse(view) {
  const { firstCustomer, firstStaff } = firstCustomerAndReply(view);
  if (!firstCustomer || !firstStaff) {
    return officialChoice(
      "first_response_speed",
      null,
      "insufficient_evidence",
      25,
      "\u0644\u0627 \u064A\u0648\u062C\u062F \u0632\u0648\u062C \u0648\u0627\u0636\u062D \u0639\u0645\u064A\u0644 \u2190 \u0645\u0648\u0638\u0641 \u062F\u0627\u062E\u0644 \u0646\u0641\u0633 \u0627\u0644\u062A\u0641\u0627\u0639\u0644 \u064A\u0633\u0645\u062D \u0628\u062D\u0633\u0627\u0628 \u0623\u0648\u0644 \u0631\u062F \u0628\u062F\u0642\u0629.",
      firstCustomer ? [firstCustomer.id] : []
    );
  }
  const customerAt = new Date(firstCustomer.at).getTime();
  const staffAt = new Date(firstStaff.at).getTime();
  const seconds = Math.max(0, Math.round((staffAt - customerAt) / 1e3));
  if (!Number.isFinite(seconds)) {
    return officialChoice(
      "first_response_speed",
      null,
      "insufficient_evidence",
      20,
      "\u062A\u0648\u0642\u064A\u062A \u0627\u0644\u0631\u0633\u0627\u0626\u0644 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0644\u062D\u0633\u0627\u0628 \u0623\u0648\u0644 \u0631\u062F.",
      [firstCustomer.id, firstStaff.id]
    );
  }
  return officialChoice(
    "first_response_speed",
    responseOption(seconds),
    "assessed",
    100,
    `\u0623\u0648\u0644 \u0631\u062F \u062D\u0642\u064A\u0642\u064A \u0645\u0646 \u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629 \u062C\u0627\u0621 \u0628\u0639\u062F ${seconds} \u062B\u0627\u0646\u064A\u0629 \u0645\u0646 \u0623\u0648\u0644 \u0631\u0633\u0627\u0644\u0629 \u0639\u0645\u064A\u0644 \u0641\u064A \u0646\u0641\u0633 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.`,
    [firstCustomer.id, firstStaff.id],
    seconds
  );
}
function proactiveOpening(view) {
  const messages = orderedMessages(view);
  const first = messages.findIndex((m) => m.role !== "system" && (m.meaningful || isUnavailableMediaPlaceholderText(m.text)));
  if (first < 0 || messages[first].role !== "staff") return [];
  const block = [];
  for (const message2 of messages.slice(first)) {
    if (message2.role === "customer") break;
    if (message2.role === "staff" && message2.meaningful) block.push(message2);
    if (block.length >= 4) break;
  }
  return block;
}
var greets = (messages) => messages.some((m) => GREETING_RX.test(m.text));
function assessGreeting(view) {
  const reply = firstCustomerAndReply(view);
  const proactive = proactiveOpening(view);
  const startedByPharmacy = greets(proactive) && !greets(reply.openingStaff);
  if (!reply.firstCustomer && !startedByPharmacy) {
    return officialChoice(
      "greeting",
      null,
      "not_applicable",
      90,
      "\u0631\u0633\u0627\u0644\u0629 \u0645\u0646 \u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629 \u062A\u0643\u0645\u0644\u0629 \u0644\u0643\u0644\u0627\u0645 \u0633\u0627\u0628\u0642 \u0648\u0645\u0641\u064A\u0634 \u0628\u062F\u0627\u064A\u0629 \u0645\u062D\u0627\u062F\u062B\u0629 \u0647\u0646\u0627\u060C \u0641\u0628\u0646\u062F \u0627\u0644\u062A\u0631\u062D\u064A\u0628 \u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642.",
      []
    );
  }
  const { firstCustomer, firstStaff } = reply;
  const openingStaff = startedByPharmacy ? proactive : reply.openingStaff;
  if (!firstStaff && !startedByPharmacy) {
    return officialChoice(
      "greeting",
      "none",
      "assessed",
      95,
      "\u0644\u0627 \u064A\u0648\u062C\u062F \u0631\u062F \u0645\u0646 \u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629 \u0628\u0639\u062F \u0628\u062F\u0627\u064A\u0629 \u0627\u0644\u0639\u0645\u064A\u0644 \u062F\u0627\u062E\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644\u060C \u0648\u0628\u0627\u0644\u062A\u0627\u0644\u064A \u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0631\u062D\u064A\u0628.",
      firstCustomer ? [firstCustomer.id] : []
    );
  }
  const openingText = openingStaff.map((m) => m.text).join("\n");
  const greeting = GREETING_RX.test(openingText);
  const brand = BRAND_RX.test(openingText);
  const intro = STAFF_INTRO_RX.test(openingText);
  const help = startedByPharmacy || OFFER_HELP_RX.test(openingText);
  const evidenceIds = openingStaff.map((m) => m.id);
  if (greeting && brand && intro && help) {
    return officialChoice(
      "greeting",
      "official_full",
      "assessed",
      98,
      "\u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D \u062C\u0645\u0639 \u0627\u0644\u062A\u062D\u064A\u0629 \u0648\u0627\u0633\u0645 \u0635\u064A\u062F\u0644\u064A\u0627\u062A \u062F\u0648\u0627\u0621 \u0648\u062A\u0639\u0631\u064A\u0641 \u0627\u0644\u0645\u0648\u0638\u0641 \u0648\u0639\u0631\u0636 \u0627\u0644\u062E\u062F\u0645\u0629/\u0627\u0644\u0645\u0633\u0627\u0639\u062F\u0629.",
      evidenceIds
    );
  }
  if (greeting && intro) {
    return officialChoice(
      "greeting",
      "close_with_name",
      "assessed",
      95,
      "\u062A\u0645 \u0631\u0635\u062F \u062A\u0631\u062D\u064A\u0628 \u0648\u0627\u0636\u062D \u0648\u062A\u0639\u0631\u064A\u0641 \u0628\u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0638\u0641\u060C \u0644\u0643\u0646 \u0639\u0646\u0627\u0635\u0631 \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u0631\u0633\u0645\u064A\u0629 \u0627\u0644\u0643\u0627\u0645\u0644\u0629 \u0644\u0645 \u062A\u062C\u062A\u0645\u0639 \u0643\u0644\u0647\u0627.",
      evidenceIds
    );
  }
  if (greeting) {
    return officialChoice(
      "greeting",
      "greeting_no_name",
      "assessed",
      94,
      "\u062A\u0645 \u0631\u0635\u062F \u062A\u0631\u062D\u064A\u0628 \u0648\u0627\u0636\u062D \u0641\u064A \u0627\u0641\u062A\u062A\u0627\u062D \u0631\u062F \u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629 \u062F\u0648\u0646 \u062A\u0639\u0631\u064A\u0641 \u0648\u0627\u0636\u062D \u0628\u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0638\u0641 \u0641\u064A \u0646\u0641\u0633 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D.",
      evidenceIds
    );
  }
  return officialChoice(
    "greeting",
    "direct_reply",
    "assessed",
    92,
    "\u0628\u062F\u0623 \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0627\u0644\u0631\u062F \u0639\u0644\u0649 \u0627\u0644\u0637\u0644\u0628 \u0645\u0628\u0627\u0634\u0631\u0629 \u062F\u0648\u0646 \u062A\u0631\u062D\u064A\u0628 \u0648\u0627\u0636\u062D \u0641\u064A \u0627\u0641\u062A\u062A\u0627\u062D \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.",
    firstStaff ? [firstStaff.id] : []
  );
}
function introducedStaffName(text6) {
  const match = text6.match(STAFF_INTRO_RX);
  return cleanIntroducedStaffName(match?.[1]) ?? extractIntroducedStaffName({ direction: "outbound", text: text6 });
}
function assessDoctorName(view) {
  const { messages, firstStaff, openingStaff } = firstCustomerAndReply(view);
  const staffMessages2 = messages.filter((m) => m.role === "staff" && m.meaningful);
  const openingIds = new Set([...proactiveOpening(view), ...openingStaff].map((m) => m.id));
  const intro = staffMessages2.map((message2) => ({ message: message2, name: introducedStaffName(message2.text) })).find((row) => Boolean(row.name));
  if (intro) {
    const early = openingIds.has(intro.message.id);
    return officialChoice(
      "doctor_name",
      early ? "start" : "later",
      "assessed",
      98,
      early ? `\u0639\u0631\u0651\u0641 \u0627\u0644\u0645\u0648\u0638\u0641 \u0646\u0641\u0633\u0647 \u0641\u064A \u0628\u062F\u0627\u064A\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0628\u0627\u0633\u0645 "${intro.name}".` : `\u062A\u0645 \u0630\u0643\u0631 \u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0638\u0641 \u0644\u0627\u062D\u0642\u064B\u0627 \u0628\u0627\u0633\u0645 "${intro.name}".`,
      [intro.message.id],
      intro.name
    );
  }
  return officialChoice(
    "doctor_name",
    "none",
    "assessed",
    firstStaff ? 94 : 80,
    firstStaff ? "\u0644\u0645 \u064A\u062A\u0645 \u0627\u0644\u0639\u062B\u0648\u0631 \u0639\u0644\u0649 \u062A\u0639\u0631\u064A\u0641 \u0646\u0635\u064A \u0648\u0627\u0636\u062D \u0628\u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0638\u0641 \u062F\u0627\u062E\u0644 \u0631\u0633\u0627\u0626\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644." : "\u0644\u0645 \u064A\u0648\u062C\u062F \u0631\u062F \u0645\u0648\u0638\u0641 \u064A\u0645\u0643\u0646 \u0623\u0646 \u064A\u062A\u0636\u0645\u0646 \u062A\u0639\u0631\u064A\u0641\u064B\u0627 \u0628\u0627\u0644\u0627\u0633\u0645.",
    firstStaff ? [firstStaff.id] : []
  );
}
function analyzeConversationEvaluationFoundation(view) {
  const evidence = buildConversationEvaluationEvidence(view);
  const readiness = new Map(evidence.criteria.map((item) => [item.key, item.readiness]));
  const items = [
    assessFirstResponse(view),
    assessGreeting(view),
    assessDoctorName(view)
  ].map((item) => {
    const gate = readiness.get(item.key);
    if (gate === "not_applicable") {
      return item.status === "not_applicable" ? item : officialChoice(item.key, null, "not_applicable", 100, "\u0627\u0644\u0628\u0646\u062F \u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0648\u0641\u0642 \u0639\u0642\u062F \u0627\u0644\u0623\u062F\u0644\u0629.", []);
    }
    if (gate === "insufficient_evidence" && item.status === "assessed") {
      return officialChoice(
        item.key,
        null,
        "insufficient_evidence",
        30,
        "\u0639\u0642\u062F \u0627\u0644\u0623\u062F\u0644\u0629 \u0644\u0627 \u064A\u0645\u0644\u0643 \u0645\u0635\u062F\u0631\u064B\u0627 \u0643\u0627\u0641\u064A\u064B\u0627 \u0644\u0644\u062D\u0643\u0645 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0628\u0646\u062F.",
        item.evidenceMessageIds
      );
    }
    return item;
  });
  return {
    version: "conversation-evaluation-foundation-v1",
    caseId: view.caseId,
    items
  };
}

// src/lib/salesIntelligence/conversationEvaluationCore.ts
var criterionMap2 = new Map(REVIEW_CRITERIA.map((criterion5) => [criterion5.key, criterion5]));
var RESPECT_RX = /(?:حضرتك|يا\s*فندم|يا\s*افندم|تحت\s*(?:أمر|امر)(?:\s*حضرتك)?|من\s*فضلك|لو\s*سمحت|حاضر|عنيا|نورتنا|نتشرف|شكرا|شكرًا)/i;
var APOLOGY_RX2 = /(?:معلش|متاسف|متأسف|آسف|اسف|بنعتذر|نعتذر)/i;
var STRONG_HOSTILITY_RX = /(?:يا\s*(?:غبي|اهبل|أهبل|حمار)|اخرس|اخرسي|قليل\s*الادب|قليلة\s*الادب|مش\s*ناقصينك|لو\s*مش\s*عاجبك|روح\s*اشتكي)/i;
var DISMISSIVE_RX = /(?:مش\s*فاضي|مش\s*شغلي|مش\s*مسؤوليتي|بلاش\s*زن|ما\s*تزنش|خلصنا\s*بقى|استنى\s*بقى)/i;
var CLARIFICATION_RX = /(?:تقصد|حضرتك\s*تقصد|كام\s*(?:علبة|علب|شريط|سن[ةه])|الكمية|التركيز|(?:^|\s)سن\s*(?:كام|الطفل|حضرتك|[؟?]|$)|الوزن|الأعراض|الاعراض|حضرتك\s*(?:عايز|عاوزه|عايزة)|(?:علب|اقراص|أقراص|شرايط|حقن)\s*ولا\s*(?:علب|اقراص|أقراص|شرايط|حقن)|(?:^|\s)(?:صح|صحيح)\s*[؟?])/i;
var CUSTOMER_CORRECTION_RX = /(?:(?:لا|لأ)\s*(?:قصدي|اقصد)|مش\s*(?:ده|دي|دا|هو)\s*(?:اللي\s*)?(?:طلبت|قصدي|عايز|عاوزه|عايزة)|انا\s*(?:قلت|قولت)|أنا\s*(?:قلت|قولت))/i;
var CLARIFYING_QUESTION_RX = /(?:تقصد|حضرتك\s*تقصد|يعني\s*حضرتك|هل\s*تقصد|صح\s*[؟?]?|صحيح\s*[؟?]?)/i;
function make(key, option, status, confidence3, reason, evidenceMessageIds) {
  const criterion5 = criterionMap2.get(key);
  if (!criterion5) throw new Error(`Unknown review criterion: ${key}`);
  const choice = option ? criterion5.choices.find((item) => item.value === option) ?? null : null;
  return {
    key,
    label: criterion5.label,
    status,
    selectedOption: option,
    selectedLabel: status === "not_applicable" ? "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629" : status === "insufficient_evidence" ? "\u0627\u0644\u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u0644\u062D\u0643\u0645" : choice?.label || "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645",
    pointsEarned: status === "assessed" ? choice?.pointsEarned ?? null : null,
    maxPoints: criterion5.maxPoints,
    confidence: confidence3,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds.filter(Boolean)))
  };
}
function staffMessages(view) {
  return view.interaction.messages.filter((message2) => message2.role === "staff" && message2.meaningful).slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}
function customerMessages(view) {
  return view.interaction.messages.filter((message2) => message2.role === "customer" && message2.meaningful).slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}
function wordCount(value) {
  return String(value || "").trim().split(/\s+/).filter(Boolean).length;
}
function assessTone(view) {
  const staff = staffMessages(view);
  if (!staff.length) {
    return make("tone", null, "insufficient_evidence", 25, "\u0644\u0627 \u062A\u0648\u062C\u062F \u0631\u0633\u0627\u0626\u0644 \u0645\u0648\u0638\u0641 \u0643\u0627\u0641\u064A\u0629 \u0644\u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0623\u0633\u0644\u0648\u0628.", []);
  }
  const hostile = staff.find((message2) => STRONG_HOSTILITY_RX.test(message2.text));
  if (hostile) {
    return make(
      "tone",
      "insult",
      "assessed",
      99,
      "\u062A\u0645 \u0631\u0635\u062F \u0625\u0633\u0627\u0621\u0629 \u0646\u0635\u064A\u0629 \u0635\u0631\u064A\u062D\u0629 \u0641\u064A \u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0638\u0641\u061B \u0627\u0644\u062D\u0643\u0645 \u0645\u0628\u0646\u064A \u0639\u0644\u0649 \u0646\u0635 \u0645\u0628\u0627\u0634\u0631 \u0648\u0644\u064A\u0633 \u0639\u0644\u0649 \u0637\u0648\u0644 \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0623\u0648 \u0627\u0644\u0627\u0646\u0637\u0628\u0627\u0639.",
      [hostile.id]
    );
  }
  const dismissive = staff.find((message2) => DISMISSIVE_RX.test(message2.text));
  if (dismissive) {
    return make(
      "tone",
      "bad",
      "assessed",
      96,
      "\u062A\u0645 \u0631\u0635\u062F \u0635\u064A\u0627\u063A\u0629 \u0631\u0641\u0636/\u062A\u062C\u0627\u0647\u0644 \u063A\u064A\u0631 \u0645\u0647\u0646\u064A\u0629 \u0628\u0634\u0643\u0644 \u0645\u0628\u0627\u0634\u0631 \u0641\u064A \u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0638\u0641.",
      [dismissive.id]
    );
  }
  const respectMessages = staff.filter((message2) => RESPECT_RX.test(message2.text) || APOLOGY_RX2.test(message2.text));
  const serviceClarificationMessages = staff.filter(
    (message2) => !respectMessages.some((respect) => respect.id === message2.id) && CLARIFICATION_RX.test(message2.text)
  );
  if (respectMessages.length >= 2 || respectMessages.length >= 1 && serviceClarificationMessages.length >= 1) {
    const evidence = [...respectMessages, ...serviceClarificationMessages];
    return make(
      "tone",
      "professional",
      "assessed",
      94,
      respectMessages.length >= 2 ? "\u062A\u0643\u0631\u0631 \u0639\u0628\u0631 \u0623\u0643\u062B\u0631 \u0645\u0646 \u0631\u0633\u0627\u0644\u0629 \u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0645\u062E\u0627\u0637\u0628\u0629 \u0645\u062D\u062A\u0631\u0645\u0629/\u0627\u0647\u062A\u0645\u0627\u0645 \u0648\u0627\u0636\u062D \u0628\u062F\u0648\u0646 \u062F\u0644\u064A\u0644 \u0646\u0635\u064A \u0639\u0644\u0649 \u0625\u0633\u0627\u0621\u0629 \u0623\u0648 \u062A\u062C\u0627\u0647\u0644." : "\u0638\u0647\u0631 \u0627\u062D\u062A\u0631\u0627\u0645 \u0648\u0627\u0636\u062D \u0644\u0644\u0639\u0645\u064A\u0644 \u062B\u0645 \u0627\u0633\u062A\u064A\u0636\u0627\u062D \u0639\u0645\u0644\u064A \u0645\u0646\u0641\u0635\u0644 \u064A\u0633\u0627\u0639\u062F \u0639\u0644\u0649 \u062A\u0646\u0641\u064A\u0630 \u0627\u0644\u0637\u0644\u0628 \u0628\u062F\u0642\u0629\u060C \u0628\u062F\u0648\u0646 \u0625\u0633\u0627\u0621\u0629 \u0623\u0648 \u062A\u062C\u0627\u0647\u0644.",
      evidence.map((message2) => message2.id)
    );
  }
  if (respectMessages.length === 1) {
    return make(
      "tone",
      "acceptable",
      "assessed",
      86,
      "\u064A\u0648\u062C\u062F \u062F\u0644\u064A\u0644 \u0648\u0627\u0636\u062D \u0639\u0644\u0649 \u0645\u062E\u0627\u0637\u0628\u0629 \u0645\u062D\u062A\u0631\u0645\u0629\u060C \u0644\u0643\u0646 \u0627\u0644\u062F\u0644\u064A\u0644 \u0627\u0644\u0645\u062A\u0627\u062D \u0644\u0627 \u064A\u0643\u0641\u064A \u0644\u0631\u0641\u0639 \u0627\u0644\u062D\u0643\u0645 \u0625\u0644\u0649 \u0623\u0639\u0644\u0649 \u0645\u0633\u062A\u0648\u0649.",
      [respectMessages[0].id]
    );
  }
  const terse = staff.filter((message2) => {
    const text6 = message2.text.trim();
    return text6.length <= 14 && wordCount(text6) <= 2;
  });
  if (staff.length >= 3 && terse.length / staff.length >= 0.67) {
    return make(
      "tone",
      "dry",
      "assessed",
      84,
      "\u0645\u0639\u0638\u0645 \u0631\u062F\u0648\u062F \u0627\u0644\u0645\u0648\u0638\u0641 \u0642\u0635\u064A\u0631\u0629 \u062C\u062F\u064B\u0627 \u0648\u0645\u062A\u062A\u0627\u0628\u0639\u0629 \u0628\u062F\u0648\u0646 \u0645\u0624\u0634\u0631\u0627\u062A \u0645\u062E\u0627\u0637\u0628\u0629 \u0645\u062D\u062A\u0631\u0645\u0629 \u0623\u0648 \u0627\u062D\u062A\u0648\u0627\u0621\u061B \u0627\u0644\u0646\u0645\u0637 \u0643\u0627\u0645\u0644\u064B\u0627 \u0647\u0648 \u0627\u0644\u062F\u0644\u064A\u0644 \u0648\u0644\u064A\u0633 \u0631\u0633\u0627\u0644\u0629 \u0648\u0627\u062D\u062F\u0629.",
      terse.map((message2) => message2.id)
    );
  }
  return make(
    "tone",
    null,
    "insufficient_evidence",
    55,
    "\u0644\u0627 \u064A\u0648\u062C\u062F \u062F\u0644\u064A\u0644 \u0643\u0627\u0641\u064D \u0644\u0645\u062F\u062D \u0627\u0644\u0623\u0633\u0644\u0648\u0628 \u0623\u0648 \u062E\u0635\u0645\u0647: \u0627\u0644\u0631\u062F\u0648\u062F \u0644\u064A\u0633\u062A \u0645\u0633\u064A\u0626\u0629\u060C \u0644\u0643\u0646 \u0644\u0627 \u062A\u0648\u062C\u062F \u0625\u0634\u0627\u0631\u0627\u062A \u0643\u0627\u0641\u064A\u0629 \u0644\u0644\u062D\u0643\u0645 \u0639\u0644\u0649 \u062C\u0648\u062F\u062A\u0647\u0627 \u0628\u062B\u0642\u0629.",
    staff.slice(0, 3).map((message2) => message2.id)
  );
}
function precedingStaffMessage(view, messageId2) {
  const ordered4 = view.interaction.messages.slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const index = ordered4.findIndex((message2) => message2.id === messageId2);
  if (index < 0) return null;
  for (let i = index - 1; i >= 0; i -= 1) {
    if (ordered4[i].role === "staff" && ordered4[i].meaningful) return ordered4[i];
    if (ordered4[i].role === "customer" && ordered4[i].meaningful) break;
  }
  return null;
}
function assessUnderstanding(view) {
  const unavailableMedia = view.interaction.messages.filter((message2) => message2.role === "customer" && (isUnavailableMediaPlaceholderText(message2.text) || /<[^<>]*omitted>/i.test(message2.text)));
  if (!view.need.primaryNeed) {
    return make(
      "understanding",
      null,
      unavailableMedia.length ? "insufficient_evidence" : "not_applicable",
      95,
      unavailableMedia.length ? "\u0648\u0631\u062F \u0637\u0644\u0628 \u0639\u0628\u0631 \u0648\u0633\u064A\u0637 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u060C \u0641\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0644\u062D\u0643\u0645 \u0639\u0644\u0649 \u0641\u0647\u0645 \u0645\u062D\u062A\u0648\u0627\u0647 \u0623\u0648 \u0627\u0639\u062A\u0628\u0627\u0631\u0647 \u0628\u0644\u0627 \u0627\u062D\u062A\u064A\u0627\u062C. \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645 \u0622\u0644\u064A." : "\u0644\u0627 \u064A\u0648\u062C\u062F \u0627\u062D\u062A\u064A\u0627\u062C \u0639\u0645\u064A\u0644 \u0648\u0627\u0636\u062D \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644 \u064A\u062C\u0639\u0644 \u0628\u0646\u062F \u0641\u0647\u0645 \u0627\u0644\u0637\u0644\u0628 \u0642\u0627\u0628\u0644\u064B\u0627 \u0644\u0644\u062A\u0642\u064A\u064A\u0645.",
      unavailableMedia.map((message2) => message2.id)
    );
  }
  const customers = customerMessages(view);
  const staff = staffMessages(view);
  const correction = customers.find((message2) => CUSTOMER_CORRECTION_RX.test(message2.text));
  if (correction) {
    const preceding = precedingStaffMessage(view, correction.id);
    if (preceding && CLARIFYING_QUESTION_RX.test(preceding.text)) {
      return make(
        "understanding",
        "strong",
        "assessed",
        93,
        "\u0627\u0644\u0639\u0645\u064A\u0644 \u0635\u062D\u062D/\u062D\u062F\u062F \u0627\u0644\u0645\u0642\u0635\u0648\u062F \u0628\u0639\u062F \u0633\u0624\u0627\u0644 \u0627\u0633\u062A\u064A\u0636\u0627\u062D \u0635\u0631\u064A\u062D \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641\u061B \u062F\u0647 \u062F\u0644\u064A\u0644 \u0639\u0644\u0649 \u0623\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u0644\u0645 \u064A\u062E\u0645\u0646 \u0648\u0637\u0644\u0628 \u062A\u0648\u0636\u064A\u062D\u064B\u0627 \u0642\u0628\u0644 \u0627\u0644\u062D\u0633\u0645.",
        [preceding.id, correction.id]
      );
    }
    if (preceding) {
      return make(
        "understanding",
        "wrong",
        "assessed",
        95,
        "\u0638\u0647\u0631 \u062A\u0635\u062D\u064A\u062D \u0635\u0631\u064A\u062D \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0639\u062F \u0631\u062F \u0645\u0648\u0638\u0641 \u063A\u064A\u0631 \u0627\u0633\u062A\u064A\u0636\u0627\u062D\u064A\u060C \u0645\u0627 \u064A\u062F\u0644 \u0639\u0644\u0649 \u0623\u0646 \u0627\u0644\u0637\u0644\u0628 \u0641\u064F\u0647\u0645 \u0628\u0634\u0643\u0644 \u062E\u0627\u0637\u0626 \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u0646\u0642\u0637\u0629.",
        [preceding.id, correction.id]
      );
    }
  }
  if (isComplaintServiceOnly(view)) {
    const complaint = conversationComplaintAssessment(view);
    const complaintMessages = customers.filter((message2) => complaint.complaintMessageIds.includes(message2.id) && !isUnavailableMediaPlaceholderText(message2.text));
    const complaintAt = complaintMessages[0]?.at;
    const responses = staff.filter((message2) => complaint.staffResponseMessageIds.includes(message2.id) && complaintAt && new Date(message2.at) >= new Date(complaintAt));
    const acknowledgments = responses.filter((message2) => /فهما[كق]|فاهم|حق\s*(?:حضرتك|حضرتاك|ك)|الموقف|الموضوع|الشكوى|شكوتك/u.test(message2.text) && !/(?:مش|غير|لم)\s*(?:فاهم|فاهما|[أا]فهم|واضح)/u.test(message2.text));
    const remedies = responses.filter((message2) => complaint.remedyAttemptMessageIds.includes(message2.id));
    if (complaintMessages.length && acknowledgments.length) {
      return make(
        "understanding",
        remedies.length ? "strong" : "acceptable",
        "assessed",
        93,
        remedies.length ? "\u0627\u0644\u0634\u0643\u0648\u0649 \u0648\u0627\u0636\u062D\u0629 \u0646\u0635\u064A\u064B\u0627\u060C \u0648\u0631\u062F \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0627\u0639\u062A\u0631\u0627\u0641 \u0628\u0627\u0644\u0645\u0648\u0642\u0641 \u0648\u0625\u062C\u0631\u0627\u0621 \u0644\u0645\u0639\u0627\u0644\u062C\u062A\u0647. \u0627\u0644\u0635\u0648\u0631 \u0627\u0644\u0645\u0641\u0642\u0648\u062F\u0629 \u0644\u0627 \u062A\u0644\u063A\u064A \u0647\u0630\u0627 \u0627\u0644\u062F\u0644\u064A\u0644 \u0648\u0644\u0627 \u062A\u062B\u0628\u062A \u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0634\u0643\u0648\u0649." : "\u0627\u0644\u0634\u0643\u0648\u0649 \u0648\u0627\u0636\u062D\u0629 \u0646\u0635\u064A\u064B\u0627\u060C \u0648\u0623\u0642\u0631 \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0627\u0644\u0645\u0648\u0642\u0641 \u0641\u064A \u0631\u0633\u0627\u0626\u0644\u0647\u061B \u0647\u0630\u0627 \u062F\u0644\u064A\u0644 \u0641\u0647\u0645\u060C \u0645\u0639 \u0628\u0642\u0627\u0621 \u0627\u0644\u0645\u0639\u0627\u0644\u062C\u0629 \u0648\u0627\u0644\u0625\u063A\u0644\u0627\u0642 \u0645\u0633\u062A\u0642\u0644\u064A\u0646.",
        [...complaintMessages.map((message2) => message2.id), ...acknowledgments.map((message2) => message2.id), ...remedies.map((message2) => message2.id)]
      );
    }
  }
  if (view.need.unresolvedNeed && view.products.length === 0 && unavailableMedia.length > 0) {
    return make(
      "understanding",
      null,
      "insufficient_evidence",
      100,
      "\u0627\u0644\u0627\u062D\u062A\u064A\u0627\u062C \u0645\u0631\u062A\u0628\u0637 \u0628\u0645\u062D\u062A\u0648\u0649 \u063A\u064A\u0631 \u0638\u0627\u0647\u0631 \u0641\u064A \u0627\u0644\u062A\u0635\u062F\u064A\u0631 (\u0645\u062B\u0644 \u0635\u0648\u0631\u0629/\u0641\u0648\u064A\u0633) \u0648\u0644\u0627 \u062A\u0648\u062C\u062F \u0647\u0648\u064A\u0629 \u0635\u0646\u0641 \u0646\u0635\u064A\u0629 \u0645\u0648\u062B\u0648\u0642\u0629\u061B \u0644\u0627 \u064A\u062C\u0648\u0632 \u0645\u062F\u062D \u0623\u0648 \u062E\u0635\u0645 \u0641\u0647\u0645 \u0627\u0644\u0645\u0648\u0638\u0641 \u0645\u0646 \u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D.",
      [...view.need.evidenceMessageIds, ...unavailableMedia.map((message2) => message2.id)]
    );
  }
  const needAt = view.interaction.messages.find((message2) => message2.id === view.need.primaryNeedMessageId)?.at;
  const replies = staff.filter((message2) => !needAt || new Date(message2.at) >= new Date(needAt));
  const clarification = replies.find((message2) => CLARIFICATION_RX.test(message2.text));
  const response = replies.find((message2) => /حاضر|تحت\s*(?:أمر|امر)|هبعت|جاري|متوفر|موجود|تقصد|كام\s*سن[ةه]/i.test(message2.text));
  const requested = view.products.filter((product) => product.roles.includes("requested"));
  const coveredKeys = new Set(
    view.staff.facts.filter(
      (fact) => ["stated_available", "stated_unavailable", "stated_check_pending", "offered_product", "offered_alternative", "confirmed_order"].includes(fact.fact)
    ).map((fact) => fact.productKey).filter((key) => Boolean(key))
  );
  const covered = requested.filter((product) => coveredKeys.has(product.productKey));
  if (requested.length > 0 && covered.length === requested.length && unavailableMedia.length === 0 && !view.need.unresolvedNeed) {
    const evidence = [
      ...view.need.evidenceMessageIds,
      ...view.staff.facts.filter((fact) => fact.productKey && coveredKeys.has(fact.productKey)).map((fact) => fact.messageId),
      ...clarification ? [clarification.id] : []
    ];
    return make(
      "understanding",
      "strong",
      "assessed",
      clarification ? 96 : 91,
      clarification ? "\u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0646\u0635\u064A \u0645\u062D\u062F\u062F\u060C \u0648\u062A\u0645 \u0631\u0628\u0637 \u0627\u0644\u0623\u0635\u0646\u0627\u0641 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u0628\u0631\u062F\u0648\u062F \u0627\u0644\u0645\u0648\u0638\u0641 \u0645\u0639 \u0627\u0633\u062A\u064A\u0636\u0627\u062D \u0645\u0646\u0627\u0633\u0628 \u0642\u0628\u0644 \u0627\u0644\u0625\u0643\u0645\u0627\u0644." : "\u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0646\u0635\u064A \u0645\u062D\u062F\u062F\u060C \u0648\u062A\u0645 \u0631\u0628\u0637 \u062C\u0645\u064A\u0639 \u0627\u0644\u0623\u0635\u0646\u0627\u0641 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u0628\u0631\u062F\u0648\u062F \u0627\u0644\u0645\u0648\u0638\u0641/\u0627\u0644\u0633\u0644\u0629 \u0628\u062F\u0648\u0646 \u062A\u0639\u0627\u0631\u0636 \u0623\u0648 \u0627\u062D\u062A\u064A\u0627\u062C \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645.",
      evidence
    );
  }
  if (requested.length > 0 && (covered.length > 0 || response)) {
    return make(
      "understanding",
      "acceptable",
      "assessed",
      82,
      "\u064A\u0648\u062C\u062F \u0637\u0644\u0628 \u0646\u0635\u064A \u0648\u0631\u062F \u0639\u0644\u064A\u0647 \u0627\u0644\u0645\u0648\u0638\u0641\u060C \u0644\u0643\u0646 \u0631\u0628\u0637 \u062C\u0645\u064A\u0639 \u0639\u0646\u0627\u0635\u0631\u0647 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644. \u0639\u062F\u0645 \u062D\u0633\u0645 \u0647\u0648\u064A\u0629 \u0627\u0644\u0635\u0646\u0641 \u0623\u0648 \u0627\u0644\u0643\u062A\u0627\u0644\u0648\u062C \u0644\u0627 \u064A\u062B\u0628\u062A \u0633\u0648\u0621 \u0641\u0647\u0645 \u0627\u0644\u0645\u0648\u0638\u0641\u060C \u0648\u0644\u0627 \u064A\u062D\u0633\u0645 \u0635\u062D\u0629 \u0627\u0644\u0627\u0633\u062A\u0634\u0627\u0631\u0629.",
      [
        ...view.need.evidenceMessageIds,
        ...response ? [response.id] : [],
        ...view.staff.facts.filter((fact) => fact.productKey && coveredKeys.has(fact.productKey)).map((fact) => fact.messageId)
      ]
    );
  }
  if (clarification) {
    return make(
      "understanding",
      "acceptable",
      "assessed",
      80,
      "\u062A\u0645 \u0631\u0635\u062F \u0633\u0624\u0627\u0644 \u0627\u0633\u062A\u064A\u0636\u0627\u062D \u0645\u0646\u0627\u0633\u0628 \u0645\u0631\u062A\u0628\u0637 \u0628\u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644\u060C \u0644\u0643\u0646 \u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u062F\u0644\u0629 \u0645\u0646\u062A\u062C \u0643\u0627\u0641\u064A\u0629 \u0644\u0627\u0639\u062A\u0628\u0627\u0631 \u0627\u0644\u0641\u0647\u0645 \u0642\u0648\u064A\u064B\u0627 \u0628\u0627\u0644\u0643\u0627\u0645\u0644.",
      [...view.need.evidenceMessageIds, clarification.id]
    );
  }
  if (view.need.unresolvedNeed && staff.length) {
    return make(
      "understanding",
      null,
      "insufficient_evidence",
      65,
      "\u0627\u0644\u0637\u0644\u0628 \u0645\u0627 \u0632\u0627\u0644 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645\u060C \u0644\u0643\u0646 \u0627\u0644\u062F\u0644\u064A\u0644 \u0627\u0644\u062D\u0627\u0644\u064A \u0644\u0627 \u064A\u062B\u0628\u062A \u0623\u0646 \u0627\u0644\u0633\u0628\u0628 \u0627\u0633\u062A\u0639\u062C\u0627\u0644 \u0623\u0648 \u0633\u0648\u0621 \u0641\u0647\u0645 \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641\u061B \u0644\u0630\u0644\u0643 \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645 \u062A\u0644\u0642\u0627\u0626\u064A.",
      [...view.need.evidenceMessageIds, ...staff.slice(0, 2).map((message2) => message2.id)]
    );
  }
  return make(
    "understanding",
    null,
    "insufficient_evidence",
    50,
    "\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u062F\u0644\u0629 \u0643\u0627\u0641\u064A\u0629 \u062A\u0631\u0628\u0637 \u0627\u062D\u062A\u064A\u0627\u062C \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0631\u062F \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0634\u0643\u0644 \u064A\u0633\u0645\u062D \u0628\u062F\u0631\u062C\u0629 \u0639\u0627\u062F\u0644\u0629.",
    view.need.evidenceMessageIds
  );
}
function analyzeConversationEvaluationCore(view) {
  const contract = buildConversationEvaluationEvidence(view);
  const readiness = new Map(contract.criteria.map((item) => [item.key, item.readiness]));
  const items = [assessTone(view), assessUnderstanding(view)].map((item) => {
    const gate = readiness.get(item.key);
    if (gate === "not_applicable") {
      return item.status === "not_applicable" ? item : make(item.key, null, "not_applicable", 100, "\u0627\u0644\u0628\u0646\u062F \u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0648\u0641\u0642 \u0639\u0642\u062F \u0627\u0644\u0623\u062F\u0644\u0629.", []);
    }
    if (gate === "insufficient_evidence" && item.status === "assessed") {
      return make(
        item.key,
        null,
        "insufficient_evidence",
        30,
        "\u0639\u0642\u062F \u0627\u0644\u0623\u062F\u0644\u0629 \u0644\u0627 \u064A\u0645\u0644\u0643 \u0645\u0635\u062F\u0631\u064B\u0627 \u0643\u0627\u0641\u064A\u064B\u0627 \u0644\u0644\u062D\u0643\u0645 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0628\u0646\u062F.",
        item.evidenceMessageIds
      );
    }
    return item;
  });
  return { version: "conversation-evaluation-core-v1", caseId: view.caseId, items };
}

// src/lib/followUpPromiseLifecycle.ts
var FOLLOWUP_PROMISE_LIFECYCLE_VERSION = "followup-promise-lifecycle-v1";
var FOLLOWUP_PROMISE_SLA = {
  /** Same boundary as the slowest scored band ("رجع بعد أكثر من 20 دقيقة"). */
  dueAfterMinutes: 20,
  /** Same boundary as a raw WhatsApp session gap: the conversation is mature for judgement. */
  violationAfterMinutes: 120
};
function toTime(value) {
  if (value == null || value === "") return null;
  const time3 = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(time3) ? time3 : null;
}
var MINUTE = 6e4;
function evaluateFollowUpPromiseLifecycle(input) {
  const promise = toTime(input.promiseAt);
  if (promise == null) return null;
  const sla = input.sla ?? FOLLOWUP_PROMISE_SLA;
  const due = promise + sla.dueAfterMinutes * MINUTE;
  const violation = promise + sla.violationAfterMinutes * MINUTE;
  const returned = toTime(input.returnedAt);
  const observedRaw = toTime(input.observedUntil);
  const observed = observedRaw != null && observedRaw > promise ? observedRaw : null;
  const observedMinutes = observed == null ? 0 : Math.floor((observed - promise) / MINUTE);
  const base = {
    version: FOLLOWUP_PROMISE_LIFECYCLE_VERSION,
    promiseAt: new Date(promise).toISOString(),
    dueAt: new Date(due).toISOString(),
    violationAt: new Date(violation).toISOString(),
    observedUntil: observed == null ? null : new Date(observed).toISOString(),
    observedMinutes
  };
  if (returned != null && returned >= promise) {
    const waitMinutes = Math.round((returned - promise) / MINUTE);
    return {
      ...base,
      status: "completed",
      returnedAt: new Date(returned).toISOString(),
      waitMinutes,
      penaltyEligible: false,
      reason: `\u062A\u0645 \u062A\u0646\u0641\u064A\u0630 \u0648\u0639\u062F \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0628\u0639\u062F ${waitMinutes} \u062F\u0642\u064A\u0642\u0629.`
    };
  }
  if (observed == null || observed < due) {
    return {
      ...base,
      status: "pending",
      returnedAt: null,
      waitMinutes: null,
      penaltyEligible: false,
      reason: `\u0648\u0639\u062F \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0645\u0627 \u0632\u0627\u0644 \u062F\u0627\u062E\u0644 \u0627\u0644\u0645\u0647\u0644\u0629 (${sla.dueAfterMinutes} \u062F\u0642\u064A\u0642\u0629) \u2014 \u0627\u0644\u0645\u0631\u0627\u0642\u0628 \u0628\u0639\u062F \u0627\u0644\u0648\u0639\u062F ${observedMinutes} \u062F\u0642\u064A\u0642\u0629 \u0641\u0642\u0637. \u0646\u0647\u0627\u064A\u0629 \u0645\u0644\u0641 \u0627\u0644\u062A\u0635\u062F\u064A\u0631 \u0644\u064A\u0633\u062A \u062F\u0644\u064A\u0644 \u0646\u0633\u064A\u0627\u0646\u061B \u0644\u0627 \u062E\u0635\u0645.`
    };
  }
  if (observed < violation) {
    return {
      ...base,
      status: "overdue",
      returnedAt: null,
      waitMinutes: null,
      penaltyEligible: false,
      reason: `\u062A\u062C\u0627\u0648\u0632 \u0648\u0639\u062F \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0645\u0647\u0644\u0629 (${sla.dueAfterMinutes} \u062F\u0642\u064A\u0642\u0629) \u062F\u0648\u0646 \u0631\u062C\u0648\u0639 \u0638\u0627\u0647\u0631\u060C \u0644\u0643\u0646 \u0627\u0644\u0623\u062F\u0644\u0629 \u063A\u064A\u0631 \u0646\u0627\u0636\u062C\u0629 \u0628\u0639\u062F (\u0645\u0631\u0627\u0642\u0628\u0629 ${observedMinutes} \u0645\u0646 ${sla.violationAfterMinutes} \u062F\u0642\u064A\u0642\u0629) \u2014 \u064A\u062D\u062A\u0627\u062C \u0645\u0631\u0627\u062C\u0639\u0629 \u0628\u0634\u0631\u064A\u0629\u060C \u0628\u062F\u0648\u0646 \u062E\u0635\u0645 \u062A\u0644\u0642\u0627\u0626\u064A.`
    };
  }
  return {
    ...base,
    status: "violated",
    returnedAt: null,
    waitMinutes: null,
    penaltyEligible: true,
    reason: `\u0644\u0645 \u064A\u0631\u062C\u0639 \u0627\u0644\u0645\u0648\u0638\u0641 \u0644\u0644\u0639\u0645\u064A\u0644 \u0631\u063A\u0645 \u0645\u0631\u0648\u0631 ${observedMinutes} \u062F\u0642\u064A\u0642\u0629 \u0645\u0631\u0627\u0642\u0628\u0629 \u0628\u0639\u062F \u0627\u0644\u0648\u0639\u062F (\u0627\u0644\u0645\u0647\u0644\u0629 ${sla.dueAfterMinutes} \u062F\u0642\u064A\u0642\u0629\u060C \u0627\u0644\u0646\u0636\u062C ${sla.violationAfterMinutes} \u062F\u0642\u064A\u0642\u0629).`
  };
}

// src/lib/salesIntelligence/conversationEvaluationFollowUp.ts
var criterion = REVIEW_CRITERIA.find((item) => item.key === "followup_after_wait");
if (!criterion) throw new Error("Missing followup_after_wait review criterion");
var PROMISE_OBLIGATION_REASONS = /* @__PURE__ */ new Set(["staff_promised_check", "stock_check_pending", "delivery_unresolved"]);
var NUDGE_RX = /^(?:[؟?]+|يا\s*دكتور|دكتور|لسه|تمام|طيب|اوك|أوك|اوكي|ok|حضرتك|معلش)$/i;
function make2(option, status, confidence3, reason, evidenceMessageIds, waitSeconds, promiseCount, lifecycle = null, labelOverride = null) {
  const choice = option ? criterion.choices.find((item) => item.value === option) ?? null : null;
  return {
    key: "followup_after_wait",
    label: criterion.label,
    status,
    selectedOption: option,
    selectedLabel: labelOverride || (status === "not_applicable" ? "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629" : status === "insufficient_evidence" ? "\u0627\u0644\u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u0644\u062D\u0643\u0645" : choice?.label || "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645"),
    pointsEarned: status === "assessed" ? choice?.pointsEarned ?? null : null,
    maxPoints: criterion.maxPoints,
    confidence: confidence3,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds.filter(Boolean))),
    waitSeconds,
    promiseCount,
    lifecycle
  };
}
function waitOption(seconds) {
  if (seconds <= 5 * 60) return "within_5";
  if (seconds <= 10 * 60) return "five_to_10";
  if (seconds <= 20 * 60) return "over_10";
  return "over_20";
}
function pointsFor(option) {
  return criterion.choices.find((choice) => choice.value === option)?.pointsEarned ?? 0;
}
function analyzeConversationEvaluationFollowUp(view) {
  const contract = buildConversationEvaluationEvidence(view);
  const gate = contract.criteria.find((item) => item.key === "followup_after_wait");
  if (gate?.readiness === "not_applicable") {
    return {
      version: "conversation-evaluation-followup-v2",
      caseId: view.caseId,
      item: make2(null, "not_applicable", 100, "\u0644\u0645 \u064A\u062A\u0645 \u0631\u0635\u062F \u0648\u0639\u062F \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0627\u0644\u0631\u062C\u0648\u0639/\u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u062F\u0627\u062E\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.", [], null, 0)
    };
  }
  const ordered4 = view.interaction.messages.slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const promises = ordered4.filter(
    (message2) => message2.role === "staff" && message2.meaningful && isStaffFollowUpPromiseV32(message2.text)
  );
  if (!promises.length) {
    return {
      version: "conversation-evaluation-followup-v2",
      caseId: view.caseId,
      item: make2(null, "not_applicable", 100, "\u0644\u0645 \u064A\u062A\u0645 \u0631\u0635\u062F \u0648\u0639\u062F \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0627\u0644\u0631\u062C\u0648\u0639/\u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u062F\u0627\u062E\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.", [], null, 0)
    };
  }
  const assessed = [];
  const ambiguousEvidence = [];
  const unfulfilled = [];
  const observedUntil = ordered4.length ? ordered4[ordered4.length - 1].at : null;
  for (const promise of promises) {
    const promiseIndex = ordered4.findIndex((message2) => message2.id === promise.id);
    const after = ordered4.slice(promiseIndex + 1);
    const nextReturn = after.find(
      (message2) => message2.role === "staff" && message2.meaningful && !isStaffFollowUpPromiseV32(message2.text) && (!isDeliveryFollowUpPromiseV32(promise.text) || isDeliveryFollowUpCompletionV32(message2.text))
    );
    const beforeReturn = nextReturn ? after.slice(0, after.findIndex((message2) => message2.id === nextReturn.id)) : after;
    const substantiveNewCustomerRequest = beforeReturn.find(
      (message2) => message2.role === "customer" && message2.meaningful && !NUDGE_RX.test(message2.text.trim())
    );
    if (substantiveNewCustomerRequest) {
      ambiguousEvidence.push(promise.id, substantiveNewCustomerRequest.id);
      continue;
    }
    if (nextReturn) {
      const promiseAt = new Date(promise.at).getTime();
      const returnAt = new Date(nextReturn.at).getTime();
      const seconds = Math.max(0, Math.round((returnAt - promiseAt) / 1e3));
      if (!Number.isFinite(seconds)) {
        ambiguousEvidence.push(promise.id, nextReturn.id);
        continue;
      }
      const option = waitOption(seconds);
      assessed.push({
        option,
        seconds,
        confidence: 98,
        reason: `\u0627\u0644\u0645\u0648\u0638\u0641 \u0648\u0639\u062F \u0628\u0627\u0644\u0631\u062C\u0648\u0639 \u062B\u0645 \u0623\u0631\u0633\u0644 \u0646\u062A\u064A\u062C\u0629/\u0631\u062F\u064B\u0627 \u062C\u062F\u064A\u062F\u064B\u0627 \u0628\u0639\u062F ${seconds} \u062B\u0627\u0646\u064A\u0629 \u062F\u0627\u062E\u0644 \u0646\u0641\u0633 \u0627\u0644\u062A\u0641\u0627\u0639\u0644\u060C \u062F\u0648\u0646 \u0638\u0647\u0648\u0631 \u0637\u0644\u0628 \u0639\u0645\u064A\u0644 \u062C\u062F\u064A\u062F \u064A\u063A\u064A\u0651\u0631 \u0627\u0644\u0633\u064A\u0627\u0642 \u0628\u064A\u0646\u0647\u0645\u0627.`,
        evidence: [promise.id, nextReturn.id]
      });
      continue;
    }
    const unresolvedPromise = view.followUp.opportunities.find(
      (opportunity) => PROMISE_OBLIGATION_REASONS.has(opportunity.reason) && opportunity.evidenceMessageIds.includes(promise.id)
    );
    if (unresolvedPromise) {
      const lifecycle = evaluateFollowUpPromiseLifecycle({ promiseAt: promise.at, observedUntil });
      const evidence = [promise.id, ...unresolvedPromise.evidenceMessageIds];
      if (lifecycle?.status === "violated") {
        assessed.push({
          option: "never",
          seconds: null,
          confidence: 99,
          reason: `\u062A\u0645 \u0631\u0635\u062F \u0648\u0639\u062F \u0635\u0631\u064A\u062D \u0628\u0627\u0644\u0631\u062C\u0648\u0639\u060C \u0648\u0645\u062D\u0631\u0643 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A \u0623\u0643\u062F \u0623\u0646\u0647 \u0644\u0645 \u064A\u0638\u0647\u0631 \u0631\u062F \u0645\u0648\u0638\u0641 \u0644\u0627\u062D\u0642 \u064A\u0646\u0641\u0630 \u0647\u0630\u0627 \u0627\u0644\u0648\u0639\u062F. ${lifecycle.reason}`,
          evidence
        });
      } else if (lifecycle) {
        unfulfilled.push({ lifecycle, evidence });
      } else {
        ambiguousEvidence.push(promise.id);
      }
    } else {
      ambiguousEvidence.push(promise.id);
    }
  }
  if (!assessed.length && unfulfilled.length) {
    const weakest = unfulfilled.find((row) => row.lifecycle.status === "overdue") || unfulfilled[0];
    return {
      version: "conversation-evaluation-followup-v2",
      caseId: view.caseId,
      item: make2(
        null,
        "insufficient_evidence",
        weakest.lifecycle.status === "overdue" ? 70 : 90,
        weakest.lifecycle.reason,
        [...weakest.evidence, ...ambiguousEvidence],
        null,
        promises.length,
        weakest.lifecycle,
        weakest.lifecycle.status === "overdue" ? "\u0648\u0639\u062F \u0645\u062A\u0627\u0628\u0639\u0629 \u0645\u062A\u0623\u062E\u0631 \u2014 \u064A\u062D\u062A\u0627\u062C \u0645\u0631\u0627\u062C\u0639\u0629 \u0628\u0634\u0631\u064A\u0629 (\u0628\u062F\u0648\u0646 \u062E\u0635\u0645 \u062A\u0644\u0642\u0627\u0626\u064A)" : "\u0648\u0639\u062F \u0645\u062A\u0627\u0628\u0639\u0629 \u0642\u064A\u062F \u0627\u0644\u0627\u0646\u062A\u0638\u0627\u0631 \u2014 \u0644\u0627 \u062E\u0635\u0645"
      )
    };
  }
  if (!assessed.length) {
    return {
      version: "conversation-evaluation-followup-v2",
      caseId: view.caseId,
      item: make2(
        null,
        "insufficient_evidence",
        60,
        "\u064A\u0648\u062C\u062F \u0648\u0639\u062F \u0628\u0627\u0644\u0631\u062C\u0648\u0639\u060C \u0644\u0643\u0646 \u062A\u0633\u0644\u0633\u0644 \u0627\u0644\u0631\u0633\u0627\u0626\u0644 \u0644\u0627 \u064A\u0633\u0645\u062D \u0628\u0631\u0628\u0637 \u0631\u0633\u0627\u0644\u0629 \u0644\u0627\u062D\u0642\u0629 \u0628\u0647\u0630\u0627 \u0627\u0644\u0648\u0639\u062F \u0628\u062B\u0642\u0629\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645 \u062A\u0644\u0642\u0627\u0626\u064A.",
        ambiguousEvidence,
        null,
        promises.length
      )
    };
  }
  const worst = assessed.slice().sort((a, b) => pointsFor(a.option) - pointsFor(b.option) || (b.seconds ?? Number.MAX_SAFE_INTEGER) - (a.seconds ?? Number.MAX_SAFE_INTEGER))[0];
  return {
    version: "conversation-evaluation-followup-v2",
    caseId: view.caseId,
    item: make2(
      worst.option,
      "assessed",
      worst.confidence,
      promises.length > 1 ? `${worst.reason} \u062A\u0645 \u0631\u0635\u062F ${promises.length} \u0648\u0639\u0648\u062F \u0641\u064A \u0627\u0644\u062A\u0641\u0627\u0639\u0644\u060C \u0648\u062A\u0645 \u0627\u0639\u062A\u0645\u0627\u062F \u0623\u0636\u0639\u0641 \u062A\u0646\u0641\u064A\u0630 \u0645\u062B\u0628\u062A \u062D\u062A\u0649 \u0644\u0627 \u064A\u062E\u062A\u0641\u064A \u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u062F\u0627\u062E\u0644 \u0627\u0644\u0645\u062A\u0648\u0633\u0637.` : worst.reason,
      worst.evidence,
      worst.seconds,
      promises.length
    )
  };
}

// src/lib/salesIntelligence/conversationEvaluationAvailability.ts
var criterion2 = REVIEW_CRITERIA.find((item) => item.key === "unavailable_items");
if (!criterion2) throw new Error("Missing unavailable_items review criterion");
var EXPLANATION_RX = /(?:نفس\s*(?:المادة|التركيز|الاستخدام|الفعالية)|بديل[^\n]{0,50}(?:نفس|لأن|علشان|عشان|مناسب)|الفرق\s*(?:بين|انه|إنه)|يماثل|يعادل|بديل\s+له\s+في)/i;
function choicePoints(option) {
  return criterion2.choices.find((choice) => choice.value === option)?.pointsEarned ?? 0;
}
function make3(option, status, confidence3, reason, evidenceMessageIds, demandKeys) {
  const choice = option ? criterion2.choices.find((item) => item.value === option) ?? null : null;
  return {
    key: "unavailable_items",
    label: criterion2.label,
    status,
    selectedOption: option,
    selectedLabel: status === "not_applicable" ? "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629" : status === "insufficient_evidence" ? "\u0627\u0644\u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u0644\u062D\u0643\u0645" : choice?.label || "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645",
    pointsEarned: status === "assessed" ? choice?.pointsEarned ?? null : null,
    maxPoints: criterion2.maxPoints,
    confidence: confidence3,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds.filter(Boolean))),
    demandKeys
  };
}
function staffEvidenceMessages(view, demand) {
  const ids = new Set(demand.evidenceMessageIds);
  return view.interaction.messages.filter(
    (message2) => ids.has(message2.id) && message2.role === "staff" && message2.meaningful
  );
}
var ASKS_ALTERNATIVE_RX = /(?:بديل|مثيل|حاجه?\s*(?:زيه|شبه)|حاجة\s*(?:زيه|شبه))/u;
var ANSWERS_ALTERNATIVE_RX = /(?:بديل|مثيل|زيه|شبه|نفس|متاح|موجود|متوفر|نوع|اسمه|يوجد|(?:^|\s)(?:في|فيه|لا|للاسف|للأسف)(?=\s|$))/u;
var UNAVAILABLE_TEMPLATE_RX = /(?:الصنف\s*)?غير\s*متوفر\s*حالي[^\n]*/gu;
function ignoredAlternativeRequest(view) {
  const messages = view.interaction.messages;
  const asked = messages.findIndex((m) => m.role === "customer" && m.meaningful && ASKS_ALTERNATIVE_RX.test(m.text));
  if (asked < 0) return [];
  const later = messages.slice(asked + 1).filter((m) => m.role === "staff");
  if (!later.some((m) => m.meaningful && /غير\s*(?:متوفر|متاح|موجود)|مش\s*(?:متوفر|متاح|موجود)/u.test(m.text))) return [];
  if (later.some((m) => /<[^<>]*omitted>/i.test(m.text))) return [];
  return later.some((m) => ANSWERS_ALTERNATIVE_RX.test(m.text.replace(UNAVAILABLE_TEMPLATE_RX, " ").replace(/نورتنا[^\n]*|اقدر[^\n]*|أهل[^\n]*|خدم[ةه]\s*التوصيل[^\n]*/gu, " "))) ? [] : [messages[asked].id, ...later.filter((m) => m.meaningful).map((m) => m.id)];
}
function hasOperationalHelp(view, demand) {
  if (demand.availabilityState === "check_pending") return true;
  if (demand.followUpCandidate) return true;
  return view.followUp.opportunities.some(
    (opportunity) => opportunity.demandKey === demand.demandKey && ["stock_check_pending", "staff_promised_check", "stock_unavailable", "customer_asked_to_wait"].includes(opportunity.reason)
  );
}
function assessDemand(view, demand) {
  const staffMessages2 = staffEvidenceMessages(view, demand);
  if (demand.alternativeOffered) {
    const explained = staffMessages2.some((message2) => EXPLANATION_RX.test(message2.text));
    return {
      option: explained ? "alternative_explained" : "alternative_no_explain",
      confidence: explained ? 93 : 96,
      reason: explained ? "\u062A\u0645 \u0631\u0635\u062F \u0639\u062F\u0645 \u062A\u0648\u0641\u0631 \u0627\u0644\u0635\u0646\u0641\u060C \u062B\u0645 \u0639\u0631\u0636 \u0628\u062F\u064A\u0644 \u0645\u0639 \u0634\u0631\u062D \u0646\u0635\u064A \u0644\u0644\u0641\u0631\u0642/\u0633\u0628\u0628 \u0627\u0644\u062A\u0631\u0634\u064A\u062D. \u0627\u0644\u062D\u0643\u0645 \u0647\u0646\u0627 \u0639\u0644\u0649 \u0623\u0633\u0644\u0648\u0628 \u0627\u0644\u062A\u0639\u0627\u0645\u0644 \u0641\u0642\u0637\u060C \u0648\u0644\u064A\u0633 \u0639\u0644\u0649 \u0627\u0644\u0645\u0644\u0627\u0621\u0645\u0629 \u0627\u0644\u0637\u0628\u064A\u0629 \u0644\u0644\u0628\u062F\u064A\u0644." : "\u062A\u0645 \u0631\u0635\u062F \u0639\u062F\u0645 \u062A\u0648\u0641\u0631 \u0627\u0644\u0635\u0646\u0641 \u0648\u0639\u0631\u0636 \u0628\u062F\u064A\u0644\u060C \u0644\u0643\u0646 \u0644\u0627 \u064A\u0648\u062C\u062F \u0634\u0631\u062D \u0646\u0635\u064A \u0643\u0627\u0641\u064D \u0644\u0644\u0641\u0631\u0642 \u0623\u0648 \u0633\u0628\u0628 \u0627\u0644\u062A\u0631\u0634\u064A\u062D. \u0644\u0627 \u064A\u062A\u0645 \u0627\u0644\u062D\u0643\u0645 \u0622\u0644\u064A\u064B\u0627 \u0639\u0644\u0649 \u0627\u0644\u0645\u0644\u0627\u0621\u0645\u0629 \u0627\u0644\u0637\u0628\u064A\u0629 \u0644\u0644\u0628\u062F\u064A\u0644.",
      evidence: demand.evidenceMessageIds,
      demandKey: demand.demandKey
    };
  }
  if (hasOperationalHelp(view, demand)) {
    return {
      option: "helped_without_alternative",
      confidence: 94,
      reason: demand.availabilityState === "check_pending" ? "\u0627\u0644\u0635\u0646\u0641 \u0643\u0627\u0646 \u0642\u064A\u062F \u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629/\u0627\u0644\u062A\u062D\u0642\u0642 \u0648\u062A\u0645 \u0641\u062A\u062D \u0645\u0633\u0627\u0631 \u0645\u062A\u0627\u0628\u0639\u0629 \u0628\u062F\u0644 \u0625\u0646\u0647\u0627\u0621 \u0627\u0644\u0639\u0645\u064A\u0644 \u0639\u0646\u062F \u0627\u0644\u0646\u0642\u0635." : '\u0644\u0645 \u064A\u0638\u0647\u0631 \u0628\u062F\u064A\u0644\u060C \u0644\u0643\u0646 \u062A\u0645 \u0631\u0635\u062F \u0645\u0633\u0627\u0639\u062F\u0629 \u0641\u0639\u0644\u064A\u0629 \u0628\u0627\u0644\u062A\u0648\u0641\u064A\u0631 \u0623\u0648 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0628\u062F\u0644 \u0627\u0644\u0627\u0643\u062A\u0641\u0627\u0621 \u0628\u0639\u0628\u0627\u0631\u0629 "\u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631".',
      evidence: demand.evidenceMessageIds,
      demandKey: demand.demandKey
    };
  }
  if (demand.availabilityState === "unavailable") {
    return {
      option: "unavailable_only",
      confidence: 95,
      reason: "\u062A\u0645 \u0625\u0628\u0644\u0627\u063A \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0639\u062F\u0645 \u062A\u0648\u0641\u0631 \u0627\u0644\u0635\u0646\u0641\u060C \u0648\u0644\u0645 \u064A\u0638\u0647\u0631 \u0628\u062F\u064A\u0644 \u0623\u0648 \u0645\u0633\u0627\u0631 \u0645\u0633\u0627\u0639\u062F\u0629/\u0645\u062A\u0627\u0628\u0639\u0629 \u0645\u0631\u062A\u0628\u0637 \u0628\u0647\u0630\u0627 \u0627\u0644\u0646\u0642\u0635.",
      evidence: demand.evidenceMessageIds,
      demandKey: demand.demandKey
    };
  }
  return null;
}
function analyzeConversationEvaluationAvailability(view) {
  const contract = buildConversationEvaluationEvidence(view);
  const gate = contract.criteria.find((item) => item.key === "unavailable_items");
  const ignored = ignoredAlternativeRequest(view);
  if (ignored.length && !view.unavailableDemand.some((demand) => demand.alternativeOffered)) {
    return {
      version: "conversation-evaluation-availability-v1",
      caseId: view.caseId,
      item: make3(
        "unavailable_only",
        "assessed",
        92,
        "\u0627\u0644\u0639\u0645\u064A\u0644 \u0633\u0623\u0644 \u0639\u0646 \u0628\u062F\u064A\u0644\u060C \u0648\u0627\u0644\u0631\u062F \u0643\u0627\u0646 \u0625\u0646 \u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u0645\u0646 \u063A\u064A\u0631 \u0645\u0627 \u064A\u062A\u0631\u062F \u0639\u0644\u0649 \u0633\u0624\u0627\u0644 \u0627\u0644\u0628\u062F\u064A\u0644.",
        ignored,
        view.unavailableDemand.map((demand) => demand.demandKey)
      )
    };
  }
  const unlinked = view.need.unlinkedAvailability.filter((item) => item.state === "unavailable");
  if (view.unavailableDemand.length === 0 && unlinked.length) {
    return {
      version: "conversation-evaluation-availability-v1",
      caseId: view.caseId,
      item: make3(
        null,
        "insufficient_evidence",
        70,
        "\u0639\u062F\u0645 \u0627\u0644\u062A\u0648\u0641\u0631 \u0645\u0630\u0643\u0648\u0631 \u0635\u0631\u0627\u062D\u0629\u060C \u0644\u0643\u0646 \u0647\u0648\u064A\u0629 \u0627\u0644\u0635\u0646\u0641 \u0623\u0648 \u0631\u0628\u0637\u0647 \u0628\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645\u0629. \u0644\u0627 \u064A\u062A\u0645 \u062A\u062E\u0645\u064A\u0646 \u0627\u0644\u0635\u0646\u0641 \u0623\u0648 \u062E\u0635\u0645 \u062F\u0631\u062C\u0627\u062A \u0628\u0633\u0628\u0628 \u0627\u0644\u062F\u0644\u064A\u0644 \u0627\u0644\u0646\u0627\u0642\u0635.",
        unlinked.map((item) => item.messageId),
        []
      )
    };
  }
  if (gate?.readiness === "not_applicable" || view.unavailableDemand.length === 0) {
    return {
      version: "conversation-evaluation-availability-v1",
      caseId: view.caseId,
      item: make3(
        null,
        "not_applicable",
        100,
        "\u0644\u0645 \u064A\u062A\u0645 \u0625\u062B\u0628\u0627\u062A \u0646\u0642\u0635/\u0639\u062F\u0645 \u062A\u0648\u0641\u0631 \u0644\u0635\u0646\u0641 \u0637\u0644\u0628\u0647 \u0627\u0644\u0639\u0645\u064A\u0644 \u062F\u0627\u062E\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.",
        [],
        []
      )
    };
  }
  const perDemand = view.unavailableDemand.map((demand) => assessDemand(view, demand)).filter((item) => Boolean(item));
  if (!perDemand.length) {
    return {
      version: "conversation-evaluation-availability-v1",
      caseId: view.caseId,
      item: make3(
        null,
        "insufficient_evidence",
        55,
        "\u064A\u0648\u062C\u062F \u0633\u064A\u0627\u0642 \u062A\u0648\u0641\u0631 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u060C \u0644\u0643\u0646 \u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u062F\u0644\u0629 \u0643\u0627\u0641\u064A\u0629 \u0644\u062A\u062D\u062F\u064A\u062F \u0637\u0631\u064A\u0642\u0629 \u062A\u0639\u0627\u0645\u0644 \u0627\u0644\u0645\u0648\u0638\u0641 \u0645\u0639\u0647.",
        gate?.evidenceMessageIds ?? [],
        view.unavailableDemand.map((demand) => demand.demandKey)
      )
    };
  }
  const worst = perDemand.slice().sort((a, b) => choicePoints(a.option) - choicePoints(b.option))[0];
  return {
    version: "conversation-evaluation-availability-v1",
    caseId: view.caseId,
    item: make3(
      worst.option,
      "assessed",
      worst.confidence,
      perDemand.length > 1 ? `${worst.reason} \u062A\u0645 \u062A\u0642\u064A\u064A\u0645 ${perDemand.length} \u0623\u0635\u0646\u0627\u0641 \u0646\u0627\u0642\u0635\u0629 \u0648\u0627\u0639\u062A\u0645\u0627\u062F \u0623\u0636\u0639\u0641 \u062A\u0639\u0627\u0645\u0644 \u0645\u062B\u0628\u062A.` : worst.reason,
      worst.evidence,
      perDemand.map((item) => item.demandKey)
    )
  };
}

// src/lib/salesIntelligence/conversationEvaluationSales.ts
var criteria = new Map(REVIEW_CRITERIA.map((criterion5) => [criterion5.key, criterion5]));
function make4(key, option, status, confidence3, reason, evidenceMessageIds, productKeys = []) {
  const criterion5 = criteria.get(key);
  if (!criterion5) throw new Error(`Missing criterion ${key}`);
  const choice = option ? criterion5.choices.find((item) => item.value === option) ?? null : null;
  return {
    key,
    label: criterion5.label,
    status,
    selectedOption: option,
    selectedLabel: status === "not_applicable" ? "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629" : status === "insufficient_evidence" ? "\u0627\u0644\u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u0644\u062D\u0643\u0645" : choice?.label || "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645",
    pointsEarned: status === "assessed" ? choice?.pointsEarned ?? null : null,
    maxPoints: criterion5.maxPoints,
    confidence: confidence3,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds.filter(Boolean))),
    productKeys
  };
}
function assessClosing(view) {
  if (!salesCriteriaApplicable(view)) {
    return make4(
      "sales_closing",
      null,
      "not_applicable",
      100,
      "\u0644\u0627 \u062A\u0648\u062C\u062F \u0641\u0631\u0635\u0629 \u0628\u064A\u0639 \u0641\u0639\u0644\u064A\u0629 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.",
      []
    );
  }
  if (view.sale.outcome === "sale_proven" && view.sale.isSaleCountable) {
    const strongConversationClose = view.basket.confirmed || view.sale.summaryPresented || view.sale.customerConfirmed && view.sale.staffConfirmed;
    if (strongConversationClose) {
      return make4(
        "sales_closing",
        "clear_order",
        "assessed",
        98,
        "\u0627\u0644\u0628\u064A\u0639 \u0645\u062B\u0628\u062A\u060C \u0648\u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0646\u0641\u0633\u0647\u0627 \u062A\u062D\u062A\u0648\u064A \u062A\u0623\u0643\u064A\u062F/\u062A\u0644\u062E\u064A\u0635 \u0648\u0627\u0636\u062D \u0644\u0644\u0637\u0644\u0628\u061B \u0644\u0630\u0644\u0643 \u0646\u062C\u0627\u062D \u0627\u0644\u0628\u064A\u0639 \u0645\u062F\u0639\u0648\u0645 \u0628\u0633\u0644\u0648\u0643 \u0625\u063A\u0644\u0627\u0642 \u0648\u0627\u0636\u062D \u0648\u0644\u064A\u0633 \u0628\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0648\u062D\u062F\u0647\u0627.",
        [...view.sale.confirmationMessageIds, ...view.evidenceSummary.evidenceMessageIds]
      );
    }
    return make4(
      "sales_closing",
      "helped",
      "assessed",
      94,
      "\u0627\u0644\u0628\u064A\u0639 \u0645\u062B\u0628\u062A \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0648\u062B\u0648\u0642\u0629\u060C \u0644\u0643\u0646 \u0644\u0627 \u064A\u0648\u062C\u062F \u062F\u0644\u064A\u0644 \u0645\u062D\u0627\u062F\u062B\u0629 \u0643\u0627\u0641\u064D \u0639\u0644\u0649 \u062A\u0644\u062E\u064A\u0635/\u062A\u0623\u0643\u064A\u062F \u0643\u0627\u0645\u0644 \u0644\u0644\u0637\u0644\u0628\u061B \u0644\u0630\u0644\u0643 \u0644\u0627 \u062A\u064F\u0645\u0646\u062D \u0627\u0644\u062F\u0631\u062C\u0629 \u0627\u0644\u0643\u0627\u0645\u0644\u0629 \u0644\u0645\u062C\u0631\u062F \u0648\u062C\u0648\u062F \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629.",
      [...view.sale.confirmationMessageIds, ...view.lostOpportunity.evidenceMessageIds]
    );
  }
  if ((view.lostOpportunity.reason === "staff_no_response" || view.lostOpportunity.reason === "slow_response") && view.lostOpportunity.responsibility === "staff") {
    return make4(
      "sales_closing",
      "missed",
      "assessed",
      96,
      "\u0641\u0631\u0635\u0629 \u0627\u0644\u0628\u064A\u0639 \u062A\u0639\u062B\u0631\u062A \u0628\u0633\u0628\u0628 \u0645\u0633\u0624\u0648\u0644\u064A\u0629 \u0645\u062B\u0628\u062A\u0629 \u0639\u0644\u0649 \u0627\u0644\u0645\u0648\u0638\u0641 \u0641\u064A \u0627\u0644\u0631\u062F/\u0627\u0644\u0627\u0633\u062A\u062C\u0627\u0628\u0629\u060C \u0648\u0641\u0642 Lost Opportunity canonical.",
      view.lostOpportunity.evidenceMessageIds
    );
  }
  if (view.lostOpportunity.state === "open" || view.lostOpportunity.state === "recoverable") {
    if (view.lostOpportunity.waitingOn === "customer") {
      return make4(
        "sales_closing",
        "helped",
        "assessed",
        90,
        "\u0627\u0644\u0645\u0648\u0638\u0641 \u062F\u0641\u0639 \u0627\u0644\u0637\u0644\u0628 \u0625\u0644\u0649 \u0646\u0642\u0637\u0629 \u0623\u0635\u0628\u062D \u0627\u0644\u0642\u0631\u0627\u0631 \u0641\u064A\u0647\u0627 \u0639\u0646\u062F \u0627\u0644\u0639\u0645\u064A\u0644\u061B \u0627\u0644\u0641\u0631\u0635\u0629 \u0645\u0627 \u0632\u0627\u0644\u062A \u0645\u0641\u062A\u0648\u062D\u0629/\u0642\u0627\u0628\u0644\u0629 \u0644\u0644\u0627\u0633\u062A\u0631\u062C\u0627\u0639 \u0648\u0644\u064A\u0633\u062A \u0641\u0631\u0635\u0629 \u0636\u0627\u0626\u0639\u0629 \u0639\u0644\u0649 \u0627\u0644\u0645\u0648\u0638\u0641.",
        view.lostOpportunity.evidenceMessageIds
      );
    }
    if (view.lostOpportunity.waitingOn === "staff") {
      return make4(
        "sales_closing",
        "passive",
        "assessed",
        90,
        "\u0627\u0644\u0641\u0631\u0635\u0629 \u0645\u0627 \u0632\u0627\u0644\u062A \u062A\u062D\u062A\u0627\u062C \u062E\u0637\u0648\u0629 \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u0648\u0644\u0645 \u064A\u0638\u0647\u0631 \u0625\u063A\u0644\u0627\u0642 \u0623\u0648 \u0645\u062A\u0627\u0628\u0639\u0629 \u0643\u0627\u0641\u064A\u0629 \u062F\u0627\u062E\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.",
        view.lostOpportunity.evidenceMessageIds
      );
    }
  }
  if (hasSubstantiveBasket(view)) {
    return make4(
      "sales_closing",
      "helped",
      "assessed",
      85,
      "\u062A\u0645 \u0628\u0646\u0627\u0621 \u0633\u0644\u0629/\u0637\u0644\u0628 \u0641\u0639\u0644\u064A\u060C \u0644\u0643\u0646 \u0627\u0644\u0628\u064A\u0639 \u0644\u0645 \u064A\u062B\u0628\u062A \u0628\u0639\u062F\u061B \u064A\u062A\u0645 \u062A\u0642\u064A\u064A\u0645 \u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0642\u0631\u0627\u0631 \u0628\u0634\u0643\u0644 \u0625\u064A\u062C\u0627\u0628\u064A \u062F\u0648\u0646 \u0627\u062F\u0639\u0627\u0621 \u0625\u063A\u0644\u0627\u0642 \u0646\u0647\u0627\u0626\u064A.",
      view.evidenceSummary.evidenceMessageIds
    );
  }
  if (view.coachingEvidence.staffReplied && view.need.primaryNeed) {
    return make4(
      "sales_closing",
      null,
      "insufficient_evidence",
      55,
      "\u0638\u0647\u0631 \u0631\u062F \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641\u060C \u0644\u0643\u0646 \u0644\u0645 \u062A\u062B\u0628\u062A \u0645\u0633\u0624\u0648\u0644\u064A\u0629 \u062E\u0637\u0648\u0629 \u0627\u0644\u0625\u063A\u0644\u0627\u0642 \u0623\u0648 \u0627\u0644\u062A\u0642\u0635\u064A\u0631 \u0641\u064A\u0647\u0627\u061B \u0639\u062F\u0645 \u0627\u0643\u062A\u0645\u0627\u0644 \u0627\u0644\u0637\u0644\u0628 \u0648\u062D\u062F\u0647 \u0644\u0627 \u064A\u0628\u0631\u0631 \u062E\u0635\u0645\u064B\u0627. \u064A\u0644\u0632\u0645 \u062F\u0644\u064A\u0644 \u0642\u0631\u0627\u0631 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0644\u062A\u0648\u0641\u0631 \u0648\u0645\u062D\u062A\u0648\u0649 \u0627\u0644\u0648\u0633\u0627\u0626\u0637 \u0639\u0646\u062F \u0627\u0644\u062D\u0627\u062C\u0629.",
      [...view.need.evidenceMessageIds, ...view.lostOpportunity.evidenceMessageIds]
    );
  }
  return make4(
    "sales_closing",
    null,
    "insufficient_evidence",
    55,
    "\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u062F\u0644\u0629 \u0643\u0627\u0641\u064A\u0629 \u0644\u0644\u062D\u0643\u0645 \u0627\u0644\u0639\u0627\u062F\u0644 \u0639\u0644\u0649 \u062C\u0648\u062F\u0629 \u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0628\u064A\u0639.",
    view.evidenceSummary.evidenceMessageIds
  );
}
function assessCrossSell(view) {
  const offeredExtra = extraOfferCandidates(view);
  if (!offeredExtra.length) {
    return make4(
      "cross_sell_upsell",
      null,
      "not_applicable",
      100,
      "\u0644\u0645 \u064A\u062A\u0645 \u0631\u0635\u062F \u0627\u0642\u062A\u0631\u0627\u062D \u0625\u0636\u0627\u0641\u064A \u0641\u0639\u0644\u064A \u062E\u0627\u0631\u062C \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644\u061B \u0644\u0627 \u0646\u0641\u062A\u0631\u0636 \u0648\u062C\u0648\u062F \u0641\u0631\u0635\u0629 \u0628\u064A\u0639 \u0625\u0636\u0627\u0641\u064A \u0645\u0647\u062F\u0631\u0629.",
      []
    );
  }
  const recommendationRx = /(?:أنصح|انصح|أرشح|ارشح|نرشح|ممكن\s+(?:تستخدم|تاخد|تاخدي)|ناخد|نستخدم|جرب(?:ي)?|خد(?:ي)?\s+كمان|تاخد(?:ي)?\s+كمان)/iu;
  const staffRecommendationMessagesByProduct = /* @__PURE__ */ new Map();
  for (const product of offeredExtra) {
    const lifecycle = view.need.products.find((candidate) => candidate.key === product.productKey);
    const evidenceIds = new Set(lifecycle?.evidenceMessageIds ?? []);
    const recommendations = view.interaction.messages.filter(
      (message2) => message2.role === "staff" && evidenceIds.has(message2.id) && recommendationRx.test(message2.text)
    );
    if (recommendations.length) {
      staffRecommendationMessagesByProduct.set(product.productKey, recommendations.map((message2) => message2.id));
    }
  }
  const hasRecommendationEvidence = offeredExtra.every((product) => staffRecommendationMessagesByProduct.has(product.productKey));
  const hasUnreadCustomerMediaBeforeOffer = offeredExtra.some((product) => {
    const offerIds = new Set(staffRecommendationMessagesByProduct.get(product.productKey) ?? []);
    if (!offerIds.size) return false;
    const firstOfferIndex = view.interaction.messages.findIndex((message2) => offerIds.has(message2.id));
    return view.interaction.messages.slice(0, firstOfferIndex).some(
      (message2) => message2.role === "customer" && /<(?:image|audio|voice message) omitted>|\[(?:image|audio|voice message) omitted\]/iu.test(message2.text)
    );
  });
  if (!hasRecommendationEvidence || hasUnreadCustomerMediaBeforeOffer) {
    return make4(
      "cross_sell_upsell",
      null,
      "insufficient_evidence",
      45,
      hasUnreadCustomerMediaBeforeOffer ? "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u062D\u062F\u064A\u062F \u0645\u0627 \u0625\u0630\u0627 \u0643\u0627\u0646 \u0627\u0644\u0635\u0646\u0641 \u0625\u0636\u0627\u0641\u0629 \u062E\u0627\u0631\u062C \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0623\u0635\u0644\u064A \u0644\u0623\u0646 \u0631\u0633\u0627\u0644\u0629 \u0635\u0648\u0631\u0629/\u0635\u0648\u062A \u0633\u0627\u0628\u0642\u0629 \u063A\u064A\u0631 \u0645\u0642\u0631\u0648\u0621\u0629 \u0641\u064A \u0627\u0644\u062A\u0635\u062F\u064A\u0631." : "\u0648\u062C\u0648\u062F \u0627\u0644\u0635\u0646\u0641 \u0641\u064A \u062A\u0644\u062E\u064A\u0635 \u0623\u0648 \u0633\u0644\u0629 \u0644\u0627 \u064A\u062B\u0628\u062A \u0623\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u0627\u0642\u062A\u0631\u062D\u0647 \u0643\u0625\u0636\u0627\u0641\u0629\u061B \u064A\u0644\u0632\u0645 \u062F\u0644\u064A\u0644 \u0627\u0642\u062A\u0631\u0627\u062D \u0635\u0631\u064A\u062D \u0645\u0631\u062A\u0628\u0637 \u0628\u0627\u0644\u0635\u0646\u0641.",
      Array.from(staffRecommendationMessagesByProduct.values()).flat()
    );
  }
  const accepted = offeredExtra.filter(
    (product) => product.inFinalBasket || product.roles.includes("accepted") || product.roles.includes("final_basket")
  );
  if (accepted.length) {
    const ids2 = accepted.flatMap((product) => staffRecommendationMessagesByProduct.get(product.productKey) ?? []);
    return make4(
      "cross_sell_upsell",
      "useful",
      "assessed",
      92,
      "\u062A\u0645 \u0631\u0635\u062F \u0627\u0642\u062A\u0631\u0627\u062D \u0625\u0636\u0627\u0641\u064A \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641 \u062E\u0627\u0631\u062C \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0623\u0635\u0644\u064A\u060C \u0648\u062F\u062E\u0644 \u0627\u0644\u0627\u0642\u062A\u0631\u0627\u062D \u0627\u0644\u0633\u0644\u0629/\u062A\u0645 \u0642\u0628\u0648\u0644\u0647. \u0647\u0630\u0627 \u062D\u0643\u0645 \u0639\u0644\u0649 \u0646\u062C\u0627\u062D \u0627\u0644\u0627\u0642\u062A\u0631\u0627\u062D \u062A\u062C\u0627\u0631\u064A\u064B\u0627 \u0641\u0642\u0637\u060C \u0648\u0644\u064A\u0633 \u0639\u0644\u0649 \u0645\u0644\u0627\u0621\u0645\u062A\u0647 \u0627\u0644\u0637\u0628\u064A\u0629.",
      ids2,
      accepted.map((product) => product.productKey)
    );
  }
  const ids = offeredExtra.flatMap((product) => staffRecommendationMessagesByProduct.get(product.productKey) ?? []);
  return make4(
    "cross_sell_upsell",
    "partial",
    "assessed",
    82,
    "\u062A\u0645 \u0631\u0635\u062F \u0627\u0642\u062A\u0631\u0627\u062D \u0625\u0636\u0627\u0641\u064A \u0641\u0639\u0644\u064A\u060C \u0644\u0643\u0646 \u0644\u0627 \u064A\u0648\u062C\u062F \u062F\u0644\u064A\u0644 \u0623\u0646\u0647 \u062F\u062E\u0644 \u0627\u0644\u0633\u0644\u0629 \u0623\u0648 \u062A\u0645 \u0642\u0628\u0648\u0644\u0647\u061B \u062A\u064F\u062D\u0633\u0628 \u0645\u062D\u0627\u0648\u0644\u0629 \u062C\u0632\u0626\u064A\u0629 \u0641\u0642\u0637 \u0648\u0644\u0627 \u064A\u064F\u0641\u062A\u0631\u0636 \u0646\u062C\u0627\u062D\u0647\u0627.",
    ids,
    offeredExtra.map((product) => product.productKey)
  );
}
function analyzeConversationEvaluationSales(view) {
  const contract = buildConversationEvaluationEvidence(view);
  const readiness = new Map(contract.criteria.map((item) => [item.key, item.readiness]));
  const items = [assessClosing(view), assessCrossSell(view)].map((item) => {
    const gate = readiness.get(item.key);
    if (gate === "not_applicable" && item.status !== "not_applicable") {
      return make4(item.key, null, "not_applicable", 100, "\u0627\u0644\u0628\u0646\u062F \u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0648\u0641\u0642 \u0639\u0642\u062F \u0627\u0644\u0623\u062F\u0644\u0629.", []);
    }
    return item;
  });
  return {
    version: "conversation-evaluation-sales-v1",
    caseId: view.caseId,
    items
  };
}

// src/lib/salesIntelligence/conversationEvaluationServiceRecovery.ts
var criteria2 = new Map(REVIEW_CRITERIA.map((criterion5) => [criterion5.key, criterion5]));
var APOLOGY_RX3 = /(?:متاسف|متأسف|آسف|اسف|بنعتذر|نعتذر|حقك\s*علينا|معلش)/i;
var ETA_RX = /(?:خلال\s*\d+\s*(?:دقيقه|دقيقة|دقائق|ساعه|ساعة|ساعات)|نص\s*ساعه|نصف\s*ساعه|هيوصل\s*(?:خلال|في)|هيكون\s*عند\s*حضرتك|موعد\s*جديد)/i;
var DELIVERY_PROGRESS_RX = /(?:خرج\s*(?:مع|ل)\s*المندوب|في\s*الطريق|جاري\s*الارسال|جاري\s*الإرسال|تم\s*الارسال|تم\s*الإرسال)/i;
var DELIVERY_CLOSURE_RX = /(?:تم\s*التسليم|اتسلم|استلم(?:ت|نا)?|وصل(?:ت)?\s*(?:تمام|الحمد|شكرا|شكرًا)|المشكله\s*اتحلت|المشكلة\s*اتحلت|تم\s*الحل)/i;
var CANCEL_RX = /(?:الغ(?:ي|ى)\s*(?:الطلب|الاوردر)|مش\s*عايزه|مش\s*عايز|خلاص\s*مش\s*محتاج|هجيب\s*من\s*مكان\s*تاني)/i;
function make5(key, option, status, confidence3, reason, evidenceMessageIds) {
  const criterion5 = criteria2.get(key);
  if (!criterion5) throw new Error(`Missing criterion ${key}`);
  const choice = option ? criterion5.choices.find((item) => item.value === option) ?? null : null;
  return {
    key,
    label: criterion5.label,
    status,
    selectedOption: option,
    selectedLabel: status === "not_applicable" ? "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629" : status === "insufficient_evidence" ? "\u0627\u0644\u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u0644\u062D\u0643\u0645" : choice?.label || "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645",
    pointsEarned: status === "assessed" ? choice?.pointsEarned ?? null : null,
    maxPoints: criterion5.maxPoints,
    confidence: confidence3,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds.filter(Boolean)))
  };
}
function ordered2(view) {
  return view.interaction.messages.slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}
function assessComplaint(view) {
  const complaint = conversationComplaintAssessment(view);
  if (complaint.state === "none") {
    return make5(
      "angry_customer",
      null,
      "not_applicable",
      100,
      "\u0627\u0644\u0639\u0642\u0644 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A\u0643\u0627\u0644 \u0644\u0645 \u064A\u062B\u0628\u062A \u0648\u062C\u0648\u062F \u0634\u0643\u0648\u0649/\u063A\u0636\u0628 \u0635\u0631\u064A\u062D \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.",
      []
    );
  }
  if (complaint.hostileResponseMessageIds.length > 0) {
    return make5(
      "angry_customer",
      "inappropriate",
      "assessed",
      99,
      "\u0627\u0644\u0639\u0642\u0644 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A\u0643\u0627\u0644 \u0623\u062B\u0628\u062A \u0631\u062F\u064B\u0627 \u063A\u064A\u0631 \u0644\u0627\u0626\u0642 \u0628\u0639\u062F \u0634\u0643\u0648\u0649 \u0627\u0644\u0639\u0645\u064A\u0644.",
      complaint.evidenceMessageIds
    );
  }
  if (complaint.state === "unresolved" && complaint.staffResponseMessageIds.length === 0) {
    return make5(
      "angry_customer",
      "ignored",
      "assessed",
      98,
      "\u0627\u0644\u0639\u0642\u0644 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A\u0643\u0627\u0644 \u0623\u062B\u0628\u062A \u0634\u0643\u0648\u0649 \u0648\u0644\u0645 \u064A\u062B\u0628\u062A \u0623\u064A \u0631\u062F \u0645\u0648\u0638\u0641 \u0644\u0627\u062D\u0642 \u062F\u0627\u062E\u0644 \u0646\u0641\u0633 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.",
      complaint.complaintMessageIds
    );
  }
  const hasApology = complaint.apologyMessageIds.length > 0;
  const hasRemedy = complaint.remedyAttemptMessageIds.length > 0;
  if (complaint.state === "resolved" && hasApology && hasRemedy) {
    return make5(
      "angry_customer",
      "solved",
      "assessed",
      96,
      "\u0627\u0644\u0639\u0642\u0644 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A\u0643\u0627\u0644 \u0623\u062B\u0628\u062A \u0627\u0639\u062A\u0630\u0627\u0631\u064B\u0627 \u0648\u0625\u062C\u0631\u0627\u0621\u064B \u062B\u0645 \u0625\u063A\u0644\u0627\u0642\u064B\u0627 \u0635\u0631\u064A\u062D\u064B\u0627 \u0644\u0644\u0645\u0634\u0643\u0644\u0629.",
      complaint.evidenceMessageIds
    );
  }
  if (complaint.state === "recovery_attempted" && hasApology && hasRemedy) {
    return make5(
      "angry_customer",
      "good",
      "assessed",
      92,
      "\u0627\u0644\u0639\u0642\u0644 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A\u0643\u0627\u0644 \u0623\u062B\u0628\u062A \u0627\u062D\u062A\u0648\u0627\u0621 \u0627\u0644\u0634\u0643\u0648\u0649 \u0628\u0627\u0639\u062A\u0630\u0627\u0631 \u0648\u0625\u062C\u0631\u0627\u0621 \u0648\u0627\u0636\u062D\u060C \u0644\u0643\u0646 \u0644\u0645 \u064A\u062B\u0628\u062A \u0625\u063A\u0644\u0627\u0642\u0647\u0627 \u0646\u0647\u0627\u0626\u064A\u064B\u0627.",
      complaint.evidenceMessageIds
    );
  }
  if (complaint.state === "resolved") {
    return make5(
      "angry_customer",
      "medium",
      "assessed",
      86,
      "\u0627\u0644\u0639\u0642\u0644 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A\u0643\u0627\u0644 \u0623\u062B\u0628\u062A \u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0645\u0634\u0643\u0644\u0629\u060C \u0644\u0643\u0646 \u0639\u0646\u0627\u0635\u0631 \u0627\u0644\u0627\u0639\u062A\u0630\u0627\u0631/\u0627\u0644\u0625\u062C\u0631\u0627\u0621 \u0642\u0628\u0644 \u0627\u0644\u0625\u063A\u0644\u0627\u0642 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629 \u0641\u064A \u0627\u0644\u062F\u0644\u064A\u0644.",
      complaint.evidenceMessageIds
    );
  }
  if (complaint.state === "recovery_attempted" || hasApology || hasRemedy) {
    return make5(
      "angry_customer",
      "medium",
      "assessed",
      84,
      "\u0627\u0644\u0639\u0642\u0644 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A\u0643\u0627\u0644 \u0623\u062B\u0628\u062A \u0645\u062D\u0627\u0648\u0644\u0629 \u062A\u0639\u0627\u0641\u064D \u062C\u0632\u0626\u064A\u0629\u060C \u0644\u0643\u0646 \u0627\u0644\u0627\u062D\u062A\u0648\u0627\u0621 \u0623\u0648 \u0627\u0644\u0625\u063A\u0644\u0627\u0642 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644.",
      complaint.evidenceMessageIds
    );
  }
  return make5(
    "angry_customer",
    "medium",
    "assessed",
    76,
    "\u0627\u0644\u0639\u0642\u0644 \u0627\u0644\u0643\u0627\u0646\u0648\u0646\u064A\u0643\u0627\u0644 \u0623\u062B\u0628\u062A \u0648\u062C\u0648\u062F \u0627\u0644\u0634\u0643\u0648\u0649 \u0648\u0631\u062F\u064B\u0627 \u0639\u0644\u064A\u0647\u0627\u060C \u0644\u0643\u0646 \u0644\u0645 \u064A\u062B\u0628\u062A \u0627\u0639\u062A\u0630\u0627\u0631\u064B\u0627 \u0623\u0648 \u0625\u062C\u0631\u0627\u0621 \u062A\u0639\u0627\u0641\u064D \u0648\u0627\u0636\u062D\u064B\u0627.",
    complaint.evidenceMessageIds
  );
}
function assessDelay(view) {
  const messages = ordered2(view);
  const customerDelayIndex = messages.findIndex(
    (message2) => message2.role === "customer" && message2.meaningful && isCustomerOrderDelay(message2.text)
  );
  const proactiveNoticeIndex = messages.findIndex(
    (message2) => message2.role === "staff" && message2.meaningful && isStaffOrderDelayNotice(message2.text)
  );
  if (customerDelayIndex < 0 && proactiveNoticeIndex < 0) {
    return make5(
      "order_delay_handling",
      null,
      "not_applicable",
      100,
      "\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0623\u062E\u064A\u0631 \u0623\u0648\u0631\u062F\u0631/\u062A\u0648\u0635\u064A\u0644 \u0645\u062B\u0628\u062A \u0646\u0635\u064A\u064B\u0627 \u062F\u0627\u062E\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644.",
      []
    );
  }
  const anchorIndex = customerDelayIndex >= 0 ? customerDelayIndex : proactiveNoticeIndex;
  const anchor = messages[anchorIndex];
  const laterMessages = messages.slice(anchorIndex + 1).filter((message2) => message2.meaningful);
  const laterStaff = laterMessages.filter((message2) => message2.role === "staff");
  const apology = anchor.role === "staff" && APOLOGY_RX3.test(anchor.text) ? anchor : laterStaff.find((message2) => APOLOGY_RX3.test(message2.text)) || null;
  const eta = anchor.role === "staff" && ETA_RX.test(anchor.text) ? anchor : laterStaff.find((message2) => ETA_RX.test(message2.text)) || null;
  const progress = laterStaff.find((message2) => DELIVERY_PROGRESS_RX.test(message2.text)) || null;
  const closure = laterMessages.find(
    (message2) => (message2.role === "customer" || message2.role === "staff") && DELIVERY_CLOSURE_RX.test(message2.text)
  ) || null;
  const cancelled = messages.slice(anchorIndex + 1).find(
    (message2) => message2.role === "customer" && message2.meaningful && CANCEL_RX.test(message2.text)
  );
  if (cancelled && view.lostOpportunity.reason === "delivery_issue") {
    return make5(
      "order_delay_handling",
      "lost_customer",
      "assessed",
      98,
      "\u0627\u0644\u0639\u0645\u064A\u0644 \u0623\u0644\u063A\u0649/\u062A\u0631\u0643 \u0627\u0644\u0637\u0644\u0628 \u0628\u0639\u062F \u0633\u064A\u0627\u0642 \u062A\u0623\u062E\u064A\u0631 \u062A\u0648\u0635\u064A\u0644\u060C \u0648Lost Opportunity \u0631\u0628\u0637 \u0627\u0644\u062E\u0633\u0627\u0631\u0629 \u0628\u0645\u0634\u0643\u0644\u0629 \u0627\u0644\u062F\u0644\u064A\u0641\u0631\u064A. \u0627\u0644\u062A\u0642\u064A\u064A\u0645 \u0647\u0646\u0627 \u0644\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0644\u0627 \u0644\u0633\u0628\u0628 \u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u0646\u0641\u0633\u0647.",
      [anchor.id, cancelled.id, ...view.lostOpportunity.evidenceMessageIds]
    );
  }
  if (proactiveNoticeIndex >= 0 && apology && eta && closure) {
    return make5(
      "order_delay_handling",
      view.lostOpportunity.responsibility === "delivery" || view.lostOpportunity.responsibility === "inventory" ? "outside_reason_handled" : "handled_full",
      "assessed",
      97,
      "\u062A\u0645 \u0625\u0628\u0644\u0627\u063A \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u0648\u0627\u0644\u0627\u0639\u062A\u0630\u0627\u0631 \u0648\u0625\u0639\u0637\u0627\u0621 \u062A\u0648\u0642\u064A\u062A \u062C\u062F\u064A\u062F\u060C \u062B\u0645 \u0638\u0647\u0631 \u062F\u0644\u064A\u0644 \u0625\u063A\u0644\u0627\u0642 \u0635\u0631\u064A\u062D. \u0644\u0627 \u064A\u062A\u0645 \u062A\u062D\u0645\u064A\u0644 \u0627\u0644\u0645\u0648\u0638\u0641 \u0633\u0628\u0628\u064B\u0627 \u062A\u0634\u063A\u064A\u0644\u064A\u064B\u0627 \u062E\u0627\u0631\u062C \u0625\u0631\u0627\u062F\u062A\u0647.",
      [messages[proactiveNoticeIndex].id, apology.id, eta.id, closure.id]
    );
  }
  if ((proactiveNoticeIndex >= 0 || laterStaff.length > 0) && eta) {
    return make5(
      "order_delay_handling",
      "informed_only",
      "assessed",
      90,
      progress ? "\u062A\u0645 \u0625\u0628\u0644\u0627\u063A \u0627\u0644\u0639\u0645\u064A\u0644/\u0627\u0644\u0631\u062F \u0639\u0644\u064A\u0647 \u0628\u0648\u0642\u062A \u062C\u062F\u064A\u062F \u0648\u0638\u0647\u0631\u062A \u0645\u062A\u0627\u0628\u0639\u0629 \u062A\u0634\u063A\u064A\u0644\u064A\u0629\u060C \u0644\u0643\u0646 \u0644\u0627 \u064A\u0648\u062C\u062F \u062F\u0644\u064A\u0644 \u0625\u063A\u0644\u0627\u0642 \u0635\u0631\u064A\u062D\u061B \u062D\u0627\u0644\u0629 \xAB\u0641\u064A \u0627\u0644\u0637\u0631\u064A\u0642\xBB \u0644\u0627 \u062A\u064F\u0639\u0627\u0645\u0644 \u0643\u062A\u0633\u0644\u064A\u0645 \u0645\u0643\u062A\u0645\u0644." : "\u062A\u0645 \u0625\u0628\u0644\u0627\u063A \u0627\u0644\u0639\u0645\u064A\u0644/\u0627\u0644\u0631\u062F \u0639\u0644\u064A\u0647 \u0645\u0639 \u0648\u0642\u062A \u0623\u0648 \u062A\u0648\u0642\u0639 \u062C\u062F\u064A\u062F\u060C \u0644\u0643\u0646 \u0644\u0627 \u064A\u0648\u062C\u062F \u062F\u0644\u064A\u0644 \u0625\u063A\u0644\u0627\u0642 \u0635\u0631\u064A\u062D.",
      [anchor.id, eta.id, ...apology ? [apology.id] : [], ...progress ? [progress.id] : []]
    );
  }
  if (customerDelayIndex >= 0 && apology) {
    return make5(
      "order_delay_handling",
      "late_apology",
      "assessed",
      92,
      "\u0627\u0644\u0627\u0639\u062A\u0630\u0627\u0631 \u0638\u0647\u0631 \u0628\u0639\u062F \u0623\u0646 \u0633\u0623\u0644 \u0627\u0644\u0639\u0645\u064A\u0644 \u0623\u0648 \u0627\u0634\u062A\u0643\u0649 \u0645\u0646 \u0627\u0644\u062A\u0623\u062E\u064A\u0631\u060C \u0628\u062F\u0648\u0646 \u0648\u0642\u062A \u062C\u062F\u064A\u062F/\u0645\u062A\u0627\u0628\u0639\u0629 \u0643\u0627\u0645\u0644\u0629 \u0645\u062B\u0628\u062A\u0629.",
      [anchor.id, apology.id]
    );
  }
  if (customerDelayIndex >= 0 && !laterStaff.length) {
    return make5(
      "order_delay_handling",
      "not_informed",
      "assessed",
      99,
      "\u0627\u0644\u0639\u0645\u064A\u0644 \u0633\u0623\u0644/\u0627\u0634\u062A\u0643\u0649 \u0645\u0646 \u062A\u0623\u062E\u064A\u0631 \u0627\u0644\u0623\u0648\u0631\u062F\u0631 \u0648\u0644\u0645 \u064A\u0638\u0647\u0631 \u0631\u062F \u0644\u0627\u062D\u0642 \u064A\u0628\u0644\u063A\u0647 \u0628\u0627\u0644\u062D\u0627\u0644\u0629 \u0623\u0648 \u0648\u0642\u062A \u062C\u062F\u064A\u062F.",
      [anchor.id]
    );
  }
  return make5(
    "order_delay_handling",
    "informed_only",
    "assessed",
    78,
    "\u064A\u0648\u062C\u062F \u062A\u0639\u0627\u0645\u0644 \u0645\u0639 \u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u0644\u0643\u0646\u0647 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644 \u0628\u0645\u0627 \u064A\u0643\u0641\u064A \u0644\u0625\u062B\u0628\u0627\u062A \u0645\u062A\u0627\u0628\u0639\u0629 \u0643\u0627\u0645\u0644\u0629.",
    [anchor.id, ...laterStaff.slice(0, 2).map((message2) => message2.id)]
  );
}
function analyzeConversationEvaluationServiceRecovery(view) {
  return {
    version: "conversation-evaluation-service-recovery-v1",
    caseId: view.caseId,
    items: [assessComplaint(view), assessDelay(view)]
  };
}

// src/lib/salesIntelligence/conversationEvaluationOrderConfirmation.ts
var criterion3 = REVIEW_CRITERIA.find((item) => item.key === "order_confirmation");
if (!criterion3) throw new Error("Missing order_confirmation criterion");
function make6(option, status, confidence3, reason, evidenceMessageIds, missingProtocolSteps) {
  const choice = option ? criterion3.choices.find((item) => item.value === option) ?? null : null;
  return {
    key: "order_confirmation",
    label: criterion3.label,
    status,
    selectedOption: option,
    selectedLabel: status === "not_applicable" ? "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629" : status === "insufficient_evidence" ? "\u0627\u0644\u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u0644\u062D\u0643\u0645" : choice?.label || "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645",
    pointsEarned: status === "assessed" ? choice?.pointsEarned ?? null : null,
    maxPoints: criterion3.maxPoints,
    confidence: confidence3,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds.filter(Boolean))),
    missingProtocolSteps
  };
}
var STEP_LABELS = {
  final_basket_summary: "\u062A\u0644\u062E\u064A\u0635 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0646\u0647\u0627\u0626\u064A",
  announced_total: "\u0625\u0639\u0644\u0627\u0646 \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A",
  customer_final_confirmation: "\u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0644\u0644\u0633\u0644\u0629 \u0627\u0644\u0646\u0647\u0627\u0626\u064A\u0629 \u0627\u0644\u0645\u0644\u062E\u0635\u0629",
  staff_final_confirmation: "\u0627\u0644\u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0646\u0647\u0627\u0626\u064A \u0627\u0644\u0645\u0631\u062A\u0628\u0637 \u0628\u0627\u0644\u0633\u0644\u0629 \u0627\u0644\u0645\u0644\u062E\u0635\u0629"
};
var TOTAL_RX = /(?:الحساب|الاجمالي|الإجمالي|المجموع)[^\n\d]{0,25}\d{2,5}|(?:^|\s)\d{2,5}\s*(?:ج(?:نيه)?(?=\s|$)|يا?\s*فندم|ان\s*شاء|إن\s*شاء|باذن|بإذن)/u;
var AGREES_RX = /(?:^|\s)(?:تمام|ماشي|اوك|أوك|اوكي|اه|أه|ايوه|أيوه|ابعت(?:ه|ها|هم|لي)?|تسلم(?:ي)?|شكرا)(?=\s|$|[.!،])/u;
function priceAgreedIds(view) {
  const messages = view.interaction.messages.filter((m) => m.meaningful);
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role !== "staff" || !TOTAL_RX.test(messages[i].text)) continue;
    const agreed = messages.slice(i + 1).find((m) => m.role === "customer" && AGREES_RX.test(m.text));
    if (agreed) return [messages[i].id, agreed.id];
  }
  return [];
}
function labels(steps) {
  return steps.map((step) => STEP_LABELS[step] || step).join("\u060C ");
}
function analyzeConversationEvaluationOrderConfirmation(view) {
  const applicability = view.coachingEvidence.protocolApplicability;
  if (applicability === "not_applicable" || applicability === "not_reached") {
    return {
      version: "conversation-evaluation-order-confirmation-v1",
      caseId: view.caseId,
      item: make6(
        null,
        "not_applicable",
        100,
        applicability === "not_reached" ? "\u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0644\u0645 \u062A\u0635\u0644 \u0644\u0645\u0631\u062D\u0644\u0629 \u0625\u063A\u0644\u0627\u0642 \u062A\u062C\u0639\u0644 \u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0637\u0644\u0628 \u0648\u0627\u062C\u0628 \u0627\u0644\u062A\u0637\u0628\u064A\u0642\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645." : "\u0647\u0630\u0647 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0644\u064A\u0633\u062A \u0645\u0633\u0627\u0631 \u0637\u0644\u0628/\u0625\u063A\u0644\u0627\u0642 \u064A\u0646\u0637\u0628\u0642 \u0639\u0644\u064A\u0647 \u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0627\u0644\u062A\u0623\u0643\u064A\u062F.",
        [],
        []
      )
    };
  }
  if (applicability === "unknown" || !applicability) {
    const hasClosingEvidence = view.basket.confirmed || view.sale.summaryPresented || view.sale.customerConfirmed || view.sale.staffConfirmed;
    if (!hasClosingEvidence) {
      return {
        version: "conversation-evaluation-order-confirmation-v1",
        caseId: view.caseId,
        item: make6(
          null,
          "insufficient_evidence",
          55,
          "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u062B\u0628\u0627\u062A \u0623\u0646 \u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0637\u0644\u0628 \u0643\u0627\u0646 \u0645\u0646\u0637\u0628\u0642\u064B\u0627 \u0639\u0644\u0649 \u0647\u0630\u0647 \u0627\u0644\u0646\u0633\u062E\u0629 \u0645\u0646 \u0627\u0644\u062D\u0627\u0644\u0629\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645 \u062A\u0644\u0642\u0627\u0626\u064A.",
          view.sale.confirmationMessageIds,
          view.coachingEvidence.missingProtocolSteps
        )
      };
    }
  }
  const missing = view.coachingEvidence.missingProtocolSteps;
  const evidence = view.sale.confirmationMessageIds;
  if (view.need.unresolvedNeed && missing.includes("final_basket_summary") && view.interaction.messages.some((message2) => /<[^<>]*omitted>/i.test(message2.text))) {
    return {
      version: "conversation-evaluation-order-confirmation-v1",
      caseId: view.caseId,
      item: make6(
        null,
        "insufficient_evidence",
        90,
        "\u0628\u0639\u0636 \u0645\u062D\u062A\u0648\u0649 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D \u0641\u064A \u0627\u0644\u062A\u0635\u062F\u064A\u0631 \u0648\u0644\u0627 \u064A\u0645\u0643\u0646 \u0645\u0637\u0627\u0628\u0642\u0629 \u062A\u0644\u062E\u064A\u0635 \u0627\u0644\u0633\u0644\u0629 \u0643\u0627\u0645\u0644\u0629\u061B \u0644\u0627 \u064A\u064F\u062E\u0635\u0645 \u0628\u0646\u062F \u0627\u0644\u062A\u0623\u0643\u064A\u062F \u0645\u0646 \u062F\u0644\u064A\u0644 \u0646\u0627\u0642\u0635. \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0638\u0627\u0647\u0631 \u0648\u0631\u062F\u0648\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u062A\u0628\u0642\u0649 \u0623\u062F\u0644\u0629 \u0645\u0633\u062A\u0642\u0644\u0629.",
        [...evidence, ...view.interaction.messages.filter((message2) => /<[^<>]*omitted>/i.test(message2.text)).map((message2) => message2.id)],
        missing
      )
    };
  }
  if (view.coachingEvidence.protocolCompliant && missing.length === 0) {
    return {
      version: "conversation-evaluation-order-confirmation-v1",
      caseId: view.caseId,
      item: make6(
        "full",
        "assessed",
        99,
        "\u062A\u0645 \u0627\u0633\u062A\u064A\u0641\u0627\u0621 \u062E\u0637\u0648\u0627\u062A \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u062F\u0627\u062E\u0644 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629.",
        evidence,
        []
      )
    };
  }
  const importantMissing = missing.includes("final_basket_summary") || missing.includes("customer_final_confirmation");
  const agreed = importantMissing ? priceAgreedIds(view) : [];
  if (agreed.length) {
    const oneLine = view.basket.activeItems.length <= 1;
    return {
      version: "conversation-evaluation-order-confirmation-v1",
      caseId: view.caseId,
      item: make6(
        oneLine ? "minor_missing" : "many_missing",
        "assessed",
        90,
        oneLine ? "\u0627\u0644\u0633\u0639\u0631 \u0627\u062A\u0642\u0627\u0644 \u0648\u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0641\u0642 \u0639\u0644\u064A\u0647\u060C \u0648\u0627\u0644\u0646\u0627\u0642\u0635 \u0628\u0633 \u062A\u0623\u0643\u064A\u062F \u0623\u062E\u064A\u0631 \u0644\u0644\u0637\u0644\u0628." : "\u0627\u0644\u0633\u0639\u0631 \u0627\u062A\u0642\u0627\u0644 \u0648\u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0641\u0642 \u0639\u0644\u064A\u0647\u060C \u0644\u0643\u0646 \u0627\u0644\u0637\u0644\u0628 \u0641\u064A\u0647 \u0623\u0643\u062A\u0631 \u0645\u0646 \u0635\u0646\u0641 \u0648\u0645\u0627\u0627\u062A\u0644\u062E\u0635\u0634 \u0642\u0628\u0644 \u0627\u0644\u062A\u0646\u0641\u064A\u0630.",
        [...evidence, ...agreed],
        missing
      )
    };
  }
  if (importantMissing) {
    return {
      version: "conversation-evaluation-order-confirmation-v1",
      caseId: view.caseId,
      item: make6(
        "important_missing",
        "assessed",
        97,
        `\u0627\u0644\u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0645\u0646\u0637\u0628\u0642 \u0644\u0643\u0646 \u062E\u0637\u0648\u0629 \u0645\u0647\u0645\u0629 \u063A\u064A\u0631 \u0645\u062B\u0628\u062A\u0629: ${labels(missing)}. \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0625\u0646 \u0648\u062C\u062F\u062A \u062A\u062B\u0628\u062A \u0627\u0644\u0628\u064A\u0639 \u0648\u0644\u0627 \u062A\u0639\u0648\u0636 \u063A\u064A\u0627\u0628 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629.`,
        evidence,
        missing
      )
    };
  }
  if (missing.length === 1) {
    return {
      version: "conversation-evaluation-order-confirmation-v1",
      caseId: view.caseId,
      item: make6(
        "minor_missing",
        "assessed",
        96,
        `\u0627\u0644\u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0645\u0646\u0637\u0628\u0642 \u0648\u064A\u0648\u062C\u062F \u0646\u0642\u0635 \u0648\u0627\u062D\u062F \u0641\u0642\u0637: ${labels(missing)}.`,
        evidence,
        missing
      )
    };
  }
  if (missing.length >= 2) {
    return {
      version: "conversation-evaluation-order-confirmation-v1",
      caseId: view.caseId,
      item: make6(
        "many_missing",
        "assessed",
        96,
        `\u0627\u0644\u0628\u0631\u0648\u062A\u0648\u0643\u0648\u0644 \u0645\u0646\u0637\u0628\u0642 \u0644\u0643\u0646 \u0623\u0643\u062B\u0631 \u0645\u0646 \u062E\u0637\u0648\u0629 \u063A\u064A\u0631 \u0645\u062B\u0628\u062A\u0629: ${labels(missing)}.`,
        evidence,
        missing
      )
    };
  }
  return {
    version: "conversation-evaluation-order-confirmation-v1",
    caseId: view.caseId,
    item: make6(
      null,
      "insufficient_evidence",
      50,
      "\u062D\u0627\u0644\u0629 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u062A\u0633\u0642\u0629 \u0648\u0644\u0627 \u062A\u0633\u0645\u062D \u0628\u062F\u0631\u062C\u0629 \u0639\u0627\u062F\u0644\u0629.",
      evidence,
      missing
    )
  };
}

// src/lib/salesIntelligence/conversationEvaluationOperational.ts
var criteria3 = new Map(REVIEW_CRITERIA.map((criterion5) => [criterion5.key, criterion5]));
function make7(key, option, status, confidence3, reason, evidenceMessageIds, systemRecordIds = []) {
  const criterion5 = criteria3.get(key);
  if (!criterion5) throw new Error(`Missing criterion ${key}`);
  const choice = option ? criterion5.choices.find((item) => item.value === option) ?? null : null;
  return {
    key,
    label: criterion5.label,
    status,
    selectedOption: option,
    selectedLabel: status === "not_applicable" ? "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629" : status === "insufficient_evidence" ? "\u0627\u0644\u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u0644\u062D\u0643\u0645" : choice?.label || "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645",
    pointsEarned: status === "assessed" ? choice?.pointsEarned ?? null : null,
    maxPoints: criterion5.maxPoints,
    confidence: confidence3,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds.filter(Boolean))),
    systemRecordIds: Array.from(new Set(systemRecordIds.filter(Boolean)))
  };
}
function norm(value) {
  return String(value ?? "").trim().toLowerCase().replace(/[أإآ]/g, "\u0627").replace(/ى/g, "\u064A").replace(/ة/g, "\u0647").replace(/[\u064B-\u065F]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
function productNames(view) {
  return Array.from(new Set([
    ...view.unavailableDemand.map((d) => d.requestedProductRaw),
    ...view.products.filter((p) => p.roles.includes("requested")).map((p) => p.productNameRaw)
  ].map(norm).filter((x) => x.length >= 3)));
}
function requestProductMatches(view, row) {
  const names = productNames(view);
  if (!names.length) return null;
  const medicine = norm(row.medicine_name);
  if (!medicine) return false;
  return names.some((name) => medicine.includes(name) || name.includes(medicine));
}
var STAFF_PROVIDE_PROMISE_RX = /(?:(?:^|\s)(?:ا|أ|ه|ن|هن)س[شس]?جل(?:ه|ها|هم|هولك)(?=\s|$)|(?:^|\s)(?:و)?(?:ه|هن|ن)وفر(?:ه|ها|هم|هولك|هالك)?(?=\s|$)|(?:ا|أ|ه|ن|هن)(?:سجل|قدم|عمل|رفع)[^\n]{0,30}طلب|(?:سجلت|قدمت|عملت|عامل)[^\n]{0,30}طلب|(?:^|\s)(?:ا|أ|ه|هن)طلب(?:ه|ها|هم|هولك)?\s+لحضرتك|طلبت(?:ه|ها|هم)?\s+لحضرتك|(?:اول|أول)\s*ما\s*[يت]توفر(?!\s*(?:ال)?مند)|لما\s*[يت]توفر(?!\s*(?:ال)?مند))/u;
var OFFER_BEFORE_PROMISE_RX = /(?:^|\s)(?:ممكن|تحب\S*|لو|هنحاول|هحاول|نحاول|است[أا]ذن\S*)(?=\s|$)/u;
var ACCEPTS_OFFER_RX = /(?:^|\s)(?:تمام|ماشي|اوك|أوك|اوكي\S*|اه|أه|ايوه|أيوه|ياريت|يا ريت|موافق\S*)(?=\s|$|[.!،])/u;
var CANNED_APOLOGY_RX = /هنحاول\s+نوفر\S*\s+لحضرتك\s+في\s+[أا]قرب\s+وقت/u;
var OTHER_BRANCH_RX = /(?:ال)?[اأ]?فرع\s*(?:ال)?(?:تاني|ثاني)/u;
var CUSTOMER_NOTIFY_RX = /(?:(?:لما|اول\s*ما|أول\s*ما|عما|وقت\s*ما)\s*[يت]توفر|(?:ممكن|عاوز(?:ه|ة)?|عايز(?:ه|ة)?)\s*(?:توفر|توفري|توفروا)(?=\s|$))/u;
var PROVIDED_RX = /(?:^|\s)(?:وفرت|اتوفر|توفر\s*(?:دلوقتي|خلاص)|وصل(?:ت)?\s+لحضرتك)/u;
function registrationObligation(view) {
  const messages = view.interaction.messages.filter((m) => m.meaningful);
  const ids = [];
  let owed = false;
  let last = 0;
  messages.forEach((message2, index) => {
    if (message2.role === "customer") {
      if (!CUSTOMER_NOTIFY_RX.test(message2.text)) return;
      owed = true;
    } else if (message2.role === "staff") {
      const promise = STAFF_PROVIDE_PROMISE_RX.exec(message2.text);
      if (!promise || OTHER_BRANCH_RX.test(message2.text)) return;
      if (!OFFER_BEFORE_PROMISE_RX.test(message2.text.slice(0, promise.index + 1))) owed = true;
      else if (!CANNED_APOLOGY_RX.test(message2.text)) {
        const answer = messages.slice(index + 1).find((m) => m.role === "customer");
        if (answer && ACCEPTS_OFFER_RX.test(answer.text) && !/(?:^|\s)(?:و)?ه(?:شوف|فكر|سال|أكد|اكد)/u.test(answer.text)) owed = true;
      }
    } else return;
    ids.push(message2.id);
    last = new Date(message2.at).getTime();
  });
  const provided = messages.some((m) => m.role === "staff" && new Date(m.at).getTime() > last && PROVIDED_RX.test(m.text));
  return provided ? { ids: [], owed: false } : { ids, owed };
}
var GROUP_ON_TIME_MINUTES = 120;
function bestGroupMatch(rows) {
  const rank = (m) => m.staffMatched === true ? 0 : m.staffMatched === null ? 1 : 2;
  return rows.slice().sort((a, b) => rank(a) - rank(b) || Math.abs(a.minutesFromInteractionEnd ?? 9999) - Math.abs(b.minutesFromInteractionEnd ?? 9999))[0] ?? null;
}
function assessGroupRegistration(match, evidenceIds) {
  const id = match.row.fingerprint;
  if (match.staffMatched === false) {
    return make7(
      "customer_request_registration",
      null,
      "insufficient_evidence",
      80,
      "\u0627\u0644\u0637\u0644\u0628 \u0645\u062A\u0633\u062C\u0644 \u0639\u0644\u0649 \u062C\u0631\u0648\u0628 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621\u060C \u0644\u0643\u0646 \u0632\u0645\u064A\u0644 \u062A\u0627\u0646\u064A \u0647\u0648 \u0627\u0644\u0644\u064A \u0633\u062C\u0644\u0647\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645 \u0648\u0644\u0627 \u062F\u0631\u062C\u0629.",
      evidenceIds,
      [id]
    );
  }
  const mins = match.minutesFromInteractionEnd ?? 0;
  if (mins > GROUP_ON_TIME_MINUTES) {
    return make7(
      "customer_request_registration",
      "registered_late",
      "assessed",
      94,
      `\u0627\u0644\u0637\u0644\u0628 \u0627\u062A\u0633\u062C\u0644 \u0639\u0644\u0649 \u062C\u0631\u0648\u0628 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0628\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0628\u062D\u0648\u0627\u0644\u064A ${Math.round(mins / 60)} \u0633\u0627\u0639\u0629.`,
      evidenceIds,
      [id]
    );
  }
  const missing = [];
  if (match.staffMatched === null) missing.push("\u0627\u0633\u0645 \u0627\u0644\u062F\u0643\u062A\u0648\u0631");
  if (!match.row.customer_code) missing.push("\u0643\u0648\u062F \u0627\u0644\u0639\u0645\u064A\u0644");
  if (!Array.isArray(match.row.items) || !match.row.items.length) missing.push("\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641 \u0645\u0643\u062A\u0648\u0628");
  return missing.length ? make7(
    "customer_request_registration",
    "registered_minor_missing",
    "assessed",
    94,
    `\u0627\u0644\u0637\u0644\u0628 \u0645\u062A\u0633\u062C\u0644 \u0639\u0644\u0649 \u062C\u0631\u0648\u0628 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621\u060C \u0648\u0646\u0627\u0642\u0635\u0647: ${missing.join("\u060C ")}.`,
    evidenceIds,
    [id]
  ) : make7(
    "customer_request_registration",
    "registered_complete",
    "assessed",
    98,
    "\u0627\u0644\u0637\u0644\u0628 \u0645\u062A\u0633\u062C\u0644 \u0639\u0644\u0649 \u062C\u0631\u0648\u0628 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0628\u0627\u0633\u0645 \u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0648\u0643\u0648\u062F \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0644\u0635\u0646\u0641.",
    evidenceIds,
    [id]
  );
}
function bestRequestMatch(view, rows) {
  const candidates = rows.filter((match) => {
    if (match.staffMatched === false) return false;
    const productMatch = requestProductMatches(view, match.row);
    return productMatch !== false;
  });
  return candidates.sort((a, b) => {
    const aStaff = a.staffMatched === true ? 0 : 1;
    const bStaff = b.staffMatched === true ? 0 : 1;
    if (aStaff !== bStaff) return aStaff - bStaff;
    return Math.abs(a.minutesFromInteractionEnd ?? 9999) - Math.abs(b.minutesFromInteractionEnd ?? 9999);
  })[0] ?? null;
}
function requestCompleteness(row) {
  const importantMissing = [];
  const minorMissing = [];
  if (!row.medicine_name) importantMissing.push("\u0627\u0644\u0635\u0646\u0641");
  if (row.quantity == null || Number(row.quantity) <= 0) importantMissing.push("\u0627\u0644\u0643\u0645\u064A\u0629");
  if (!row.branch) minorMissing.push("\u0627\u0644\u0641\u0631\u0639");
  if (!row.customer_code) minorMissing.push("\u0643\u0648\u062F \u0627\u0644\u0639\u0645\u064A\u0644");
  if (!row.customer_phone) minorMissing.push("\u0627\u0644\u0647\u0627\u062A\u0641");
  if (!row.due_date && !row.next_action_at) minorMissing.push("\u0645\u0648\u0639\u062F \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629");
  return { importantMissing, minorMissing };
}
function assessRegistration(view, system) {
  const { ids: obligationIds, owed } = registrationObligation(view);
  const registered = Boolean(system?.groupRequests.length || system?.customerRequests.length);
  if (!obligationIds.length || !owed && !registered) {
    return make7(
      "customer_request_registration",
      null,
      "not_applicable",
      100,
      "\u0644\u0627 \u064A\u0648\u062C\u062F \u0648\u0639\u062F \u062A\u0648\u0641\u064A\u0631/\u0646\u0642\u0635 \u064A\u062D\u062A\u0627\u062C \u062A\u0633\u062C\u064A\u0644 \u0637\u0644\u0628 \u062A\u0634\u063A\u064A\u0644\u064A \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629.",
      [],
      []
    );
  }
  const evidenceIds = Array.from(/* @__PURE__ */ new Set([
    ...obligationIds,
    ...view.unavailableDemand.flatMap((d) => d.evidenceMessageIds)
  ]));
  if (!system) {
    return make7(
      "customer_request_registration",
      null,
      "insufficient_evidence",
      100,
      "\u0647\u0630\u0627 \u0627\u0644\u0628\u0646\u062F \u0645\u0646\u0637\u0628\u0642\u060C \u0644\u0643\u0646 \u0645\u0635\u062F\u0631 \u0633\u062C\u0644 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0644\u0645 \u064A\u062A\u0645 \u062A\u062D\u0645\u064A\u0644\u0647\u061B \u063A\u064A\u0627\u0628 \u0627\u0644\u062F\u0627\u062A\u0627 \u0644\u0627 \u064A\u064F\u0639\u0627\u0645\u0644 \u0643\u0639\u062F\u0645 \u062A\u0633\u062C\u064A\u0644.",
      evidenceIds,
      []
    );
  }
  const match = bestRequestMatch(view, system.customerRequests);
  if (!match) {
    const group = bestGroupMatch(system.groupRequests);
    if (group) return assessGroupRegistration(group, evidenceIds);
    if (system.earlierGroupRequest) {
      return make7(
        "customer_request_registration",
        null,
        "insufficient_evidence",
        80,
        "\u0644\u0644\u0639\u0645\u064A\u0644 \u0637\u0644\u0628 \u0645\u062A\u0633\u062C\u0644 \u0639\u0644\u0649 \u062C\u0631\u0648\u0628 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0642\u0628\u0644 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629\u060C \u0641\u063A\u0627\u0644\u0628\u064B\u0627 \u0627\u0644\u0643\u0644\u0627\u0645 \u0639\u0646 \u0646\u0641\u0633 \u0627\u0644\u0637\u0644\u0628\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645.",
        evidenceIds,
        []
      );
    }
    if (view.customer.identityStatus !== "resolved" || !system.groupLogCoversInteraction) {
      return make7(
        "customer_request_registration",
        null,
        "insufficient_evidence",
        80,
        view.customer.identityStatus !== "resolved" ? "\u0641\u064A\u0647 \u0648\u0639\u062F \u0628\u062A\u0648\u0641\u064A\u0631 \u0635\u0646\u0641\u060C \u0644\u0643\u0646 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0634 \u0645\u062A\u062D\u062F\u062F \u0628\u0643\u0648\u062F \u0641\u0645\u064A\u0646\u0641\u0639\u0634 \u0646\u0637\u0627\u0628\u0642\u0647 \u0645\u0639 \u062C\u0631\u0648\u0628 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645." : "\u0641\u064A\u0647 \u0648\u0639\u062F \u0628\u062A\u0648\u0641\u064A\u0631 \u0635\u0646\u0641\u060C \u0644\u0643\u0646 \u062C\u0631\u0648\u0628 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0644\u0633\u0647 \u0645\u0627\u0627\u062A\u0631\u0641\u0639\u0634 \u0644\u062D\u062F \u0627\u0644\u064A\u0648\u0645 \u0627\u0644\u0644\u064A \u0628\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645.",
        evidenceIds,
        []
      );
    }
    return make7(
      "customer_request_registration",
      "promised_not_registered",
      "assessed",
      95,
      "\u0641\u064A\u0647 \u0648\u0639\u062F \u0628\u062A\u0648\u0641\u064A\u0631 \u0635\u0646\u0641\u060C \u0648\u0645\u0641\u064A\u0634 \u0637\u0644\u0628 \u0644\u0644\u0639\u0645\u064A\u0644 \u0639\u0644\u0649 \u062C\u0631\u0648\u0628 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0644\u062D\u062F 24 \u0633\u0627\u0639\u0629 \u0628\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629.",
      evidenceIds,
      []
    );
  }
  if (match.staffMatched == null) {
    return make7(
      "customer_request_registration",
      null,
      "insufficient_evidence",
      70,
      "\u0648\u064F\u062C\u062F \u0633\u062C\u0644 \u0637\u0644\u0628 \u0645\u0637\u0627\u0628\u0642 \u0644\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0644\u062A\u0648\u0642\u064A\u062A\u060C \u0644\u0643\u0646 \u0647\u0648\u064A\u0629 \u0645\u0646 \u0642\u0627\u0645 \u0628\u0627\u0644\u062A\u0633\u062C\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064A\u0629 \u0644\u0646\u0633\u0628\u0647 \u0644\u0644\u062F\u0643\u062A\u0648\u0631 \u062A\u0644\u0642\u0627\u0626\u064A\u064B\u0627.",
      evidenceIds,
      [match.row.id]
    );
  }
  const mins = match.minutesFromInteractionEnd;
  const complete = requestCompleteness(match.row);
  if (complete.importantMissing.length) {
    return make7(
      "customer_request_registration",
      "wrong_or_incomplete",
      "assessed",
      96,
      `\u0627\u0644\u0633\u062C\u0644 \u0645\u0648\u062C\u0648\u062F \u0644\u0643\u0646 \u0628\u064A\u0627\u0646\u0627\u062A \u0645\u0624\u062B\u0631\u0629 \u0646\u0627\u0642\u0635\u0629: ${complete.importantMissing.join("\u060C ")}.`,
      evidenceIds,
      [match.row.id]
    );
  }
  if (mins != null && mins > 15) {
    return make7(
      "customer_request_registration",
      "registered_late",
      "assessed",
      94,
      `\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0637\u0644\u0628 \u0628\u0639\u062F \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u062A\u0641\u0627\u0639\u0644 \u0628\u062D\u0648\u0627\u0644\u064A ${mins} \u062F\u0642\u064A\u0642\u0629.`,
      evidenceIds,
      [match.row.id]
    );
  }
  if (complete.minorMissing.length) {
    return make7(
      "customer_request_registration",
      "registered_minor_missing",
      "assessed",
      94,
      `\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0637\u0644\u0628 \u0641\u064A \u0627\u0644\u0648\u0642\u062A \u0627\u0644\u0645\u0646\u0627\u0633\u0628\u060C \u0645\u0639 \u0646\u0642\u0635 \u0628\u0633\u064A\u0637: ${complete.minorMissing.join("\u060C ")}.`,
      evidenceIds,
      [match.row.id]
    );
  }
  return make7(
    "customer_request_registration",
    "registered_complete",
    "assessed",
    98,
    "\u062A\u0645 \u0627\u0644\u0639\u062B\u0648\u0631 \u0639\u0644\u0649 \u0633\u062C\u0644 \u0637\u0644\u0628 \u0645\u0637\u0627\u0628\u0642 \u0644\u0646\u0641\u0633 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0644\u062F\u0643\u062A\u0648\u0631 \u0648\u0627\u0644\u062A\u0648\u0642\u064A\u062A\u060C \u0648\u0628\u064A\u0627\u0646\u0627\u062A\u0647 \u0627\u0644\u0623\u0633\u0627\u0633\u064A\u0629 \u0645\u0643\u062A\u0645\u0644\u0629.",
    evidenceIds,
    [match.row.id]
  );
}
var EXCEPTIONAL_SIGNAL_RX = /(?:^|[^\p{L}\p{N}])(?:مريض\s*(?:مزمن|ضغط|سكر|قلب)|عندي\s*(?:ضغط|سكر|سيولة)|كل\s*شهر|شهري(?:ا|اً)?|باخد[هة]?\s*باستمرار|باخده\s*بانتظام|روشت(?:ة|ه)\s*جديد(?:ة|ه)|بدأت\s*علاج|بدات\s*علاج|الدكتور\s*غير\s*العلاج|متابعة\s*خاصة)(?=$|[^\p{L}\p{N}])/iu;
function exceptionalSignalIds(view) {
  return view.interaction.messages.filter((m) => m.meaningful && m.role === "customer" && !/[؟?]/.test(m.text) && !/(?:مش|لست|ماني|ما\s*عنديش)\s*(?:مريض|عندي|مزمن)/.test(m.text) && EXCEPTIONAL_SIGNAL_RX.test(m.text)).map((m) => m.id);
}
function bestExceptional(rows) {
  return rows.filter((match) => match.staffMatched !== false).sort((a, b) => {
    const aStaff = a.staffMatched === true ? 0 : 1;
    const bStaff = b.staffMatched === true ? 0 : 1;
    if (aStaff !== bStaff) return aStaff - bStaff;
    return Math.abs(a.minutesFromInteractionEnd ?? 9999) - Math.abs(b.minutesFromInteractionEnd ?? 9999);
  })[0] ?? null;
}
function assessExceptional(view, system) {
  const signalIds = exceptionalSignalIds(view);
  if (!signalIds.length) {
    return make7(
      "exceptional_followup_recognition",
      null,
      "not_applicable",
      100,
      "\u0644\u0627 \u062A\u0648\u062C\u062F \u0625\u0634\u0627\u0631\u0629 \u0648\u0627\u0636\u062D\u0629 \u0641\u064A \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0644\u062D\u0627\u0644\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629 \u062A\u0633\u062A\u062D\u0642 \u062A\u0633\u062C\u064A\u0644 \u0645\u062A\u0627\u0628\u0639\u0629 \u062E\u0627\u0635\u0629.",
      [],
      []
    );
  }
  if (!system) {
    return make7(
      "exceptional_followup_recognition",
      null,
      "insufficient_evidence",
      100,
      "\u062A\u0645 \u0631\u0635\u062F \u062D\u0627\u0644\u0629 \u062A\u0633\u062A\u062D\u0642 \u0641\u062D\u0635 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629\u060C \u0644\u0643\u0646 \u0633\u062C\u0644 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0627\u062A \u0644\u0645 \u064A\u062A\u0645 \u062A\u062D\u0645\u064A\u0644\u0647\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645 \u062A\u0644\u0642\u0627\u0626\u064A.",
      signalIds,
      []
    );
  }
  const match = bestExceptional(system.exceptionalFollowups);
  if (!match) {
    return make7(
      "exceptional_followup_recognition",
      "missed_opportunity",
      "assessed",
      92,
      "\u062A\u0645 \u0631\u0635\u062F \u0633\u0628\u0628 \u0648\u0627\u0636\u062D \u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629\u060C \u0648\u0644\u0645 \u064A\u0648\u062C\u062F \u0637\u0644\u0628 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629 \u0645\u0637\u0627\u0628\u0642 \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645 \u062E\u0644\u0627\u0644 \u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629.",
      signalIds,
      []
    );
  }
  if (match.staffMatched == null) {
    return make7(
      "exceptional_followup_recognition",
      null,
      "insufficient_evidence",
      70,
      "\u0648\u064F\u062C\u062F\u062A \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629 \u0644\u0644\u0639\u0645\u064A\u0644\u060C \u0644\u0643\u0646 \u0644\u0627 \u064A\u0645\u0643\u0646 \u0646\u0633\u0628 \u062A\u0633\u062C\u064A\u0644\u0647\u0627 \u0644\u0644\u062F\u0643\u062A\u0648\u0631 \u0628\u062B\u0642\u0629 \u0645\u0646 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u0648\u0638\u0641 \u0627\u0644\u062D\u0627\u0644\u064A\u0629.",
      signalIds,
      [match.row.id]
    );
  }
  const detail = `${match.row.followup_reason ?? ""} ${match.row.request_details ?? ""} ${match.row.followup_summary ?? ""}`.trim();
  const detailed = norm(detail).length >= 20 && !/^(?:متابعه|متابعة|عميل مهم|حاله خاصه|حالة خاصة)$/.test(norm(detail));
  return make7(
    "exceptional_followup_recognition",
    detailed ? "registered_correctly" : "registered_generic",
    "assessed",
    94,
    detailed ? "\u062A\u0645 \u0631\u0635\u062F \u0627\u0644\u062D\u0627\u0644\u0629 \u0648\u062A\u0633\u062C\u064A\u0644 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0646\u0641\u0633 \u0627\u0644\u0639\u0645\u064A\u0644 \u0648\u0627\u0644\u062F\u0643\u062A\u0648\u0631\u060C \u0645\u0639 \u0633\u0628\u0628/\u062A\u0641\u0627\u0635\u064A\u0644 \u0645\u0641\u064A\u062F\u0629." : "\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0633\u062A\u062B\u0646\u0627\u0626\u064A\u0629\u060C \u0644\u0643\u0646 \u0627\u0644\u0633\u0628\u0628 \u0627\u0644\u0645\u0633\u062C\u0644 \u0639\u0627\u0645 \u0648\u063A\u064A\u0631 \u0645\u0641\u0635\u0644.",
    signalIds,
    [match.row.id]
  );
}
var HISTORY_RELEVANCE_RX = /(?:المرة\s*اللي\s*فاتت|المره\s*اللي\s*فاتت|اخر\s*مرة|آخر\s*مرة|زي\s*كل\s*مرة|زي\s*المرة\s*اللي\s*فاتت|نفس\s*اللي\s*كنت|الدواء\s*المعتاد|باخده\s*كل\s*شهر|باخده\s*باستمرار|كنت\s*باخد)/i;
var STAFF_HISTORY_USE_RX = /(?:المرة\s*اللي\s*فاتت|المره\s*اللي\s*فاتت|اخر\s*مرة|آخر\s*مرة|حضرتك\s*كنت|كنت\s*واخد|كنت\s*واخده|نفس\s*اللي\s*اخدت|تاريخ\s*الشراء|طلبت\s*قبل\s*كده)/i;
var HISTORY_ACTION_RX = /(?:نفس|ميعاد|موعد|نكمل|تكرر|نجدد|أفكرك|افكرك|ترشيح|مناسب|المعتاد)/i;
function assessPurchaseHistory(view, system) {
  const relevant = view.interaction.messages.filter(
    (m) => m.role === "customer" && m.meaningful && HISTORY_RELEVANCE_RX.test(m.text)
  );
  if (!relevant.length) {
    return make7(
      "purchase_history_usage",
      null,
      "not_applicable",
      100,
      "\u0644\u0627 \u064A\u0648\u062C\u062F \u0641\u064A \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 \u0633\u064A\u0627\u0642 \u0648\u0627\u0636\u062D \u064A\u062C\u0639\u0644 \u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0634\u0631\u0627\u0621 \u0627\u0644\u0633\u0627\u0628\u0642 \u0636\u0631\u0648\u0631\u064A\u064B\u0627 \u0623\u0648 \u0645\u0641\u064A\u062F\u064B\u0627 \u0628\u0634\u0643\u0644 \u064A\u0645\u0643\u0646 \u0642\u064A\u0627\u0633\u0647.",
      [],
      []
    );
  }
  if (!system) {
    return make7(
      "purchase_history_usage",
      null,
      "insufficient_evidence",
      100,
      "\u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u062C\u0639\u0644\u062A \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0634\u0631\u0627\u0621 \u0627\u0644\u0633\u0627\u0628\u0642 \u0630\u0627 \u0635\u0644\u0629\u060C \u0644\u0643\u0646 \u0633\u062C\u0644 \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u0627\u0644\u0633\u0627\u0628\u0642\u0629 \u0644\u0645 \u064A\u062A\u0645 \u062A\u062D\u0645\u064A\u0644\u0647\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645 \u062A\u0644\u0642\u0627\u0626\u064A.",
      relevant.map((m) => m.id),
      []
    );
  }
  if (system.purchaseHistory.priorInvoiceCount === 0) {
    return make7(
      "purchase_history_usage",
      null,
      "insufficient_evidence",
      100,
      "\u0627\u0644\u0639\u0645\u064A\u0644 \u0623\u0634\u0627\u0631 \u0625\u0644\u0649 \u0634\u0631\u0627\u0621/\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0633\u0627\u0628\u0642\u060C \u0644\u0643\u0646 \u0627\u0644\u0646\u0638\u0627\u0645 \u0644\u0645 \u064A\u062C\u062F \u0641\u0627\u062A\u0648\u0631\u0629 \u0633\u0627\u0628\u0642\u0629 \u0645\u0648\u062B\u0648\u0642\u0629 \u0642\u0628\u0644 \u0628\u062F\u0627\u064A\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645.",
      relevant.map((m) => m.id),
      []
    );
  }
  const staff = view.interaction.messages.filter((m) => m.role === "staff" && m.meaningful);
  const used = staff.find((m) => STAFF_HISTORY_USE_RX.test(m.text));
  if (used) {
    const acted = HISTORY_ACTION_RX.test(used.text);
    return make7(
      "purchase_history_usage",
      acted ? "used_well" : "used_partial",
      "assessed",
      acted ? 94 : 86,
      acted ? "\u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0627\u0633\u062A\u062F\u0639\u062A \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0634\u0631\u0627\u0621\u060C \u0648\u0627\u0644\u0646\u0638\u0627\u0645 \u0623\u0643\u062F \u0648\u062C\u0648\u062F \u062A\u0627\u0631\u064A\u062E \u0633\u0627\u0628\u0642\u060C \u0648\u0627\u0644\u0645\u0648\u0638\u0641 \u0627\u0633\u062A\u062E\u062F\u0645\u0647 \u0641\u064A \u0627\u0644\u0631\u062F/\u0627\u0644\u0627\u0633\u062A\u0645\u0631\u0627\u0631 \u0645\u0639 \u0627\u0644\u0639\u0645\u064A\u0644." : "\u062A\u0645\u062A \u0627\u0644\u0625\u0634\u0627\u0631\u0629 \u0625\u0644\u0649 \u0627\u0644\u0634\u0631\u0627\u0621 \u0627\u0644\u0633\u0627\u0628\u0642\u060C \u0644\u0643\u0646 \u0627\u0644\u0627\u0633\u062A\u0641\u0627\u062F\u0629 \u0645\u0646\u0647 \u0641\u064A \u0627\u0644\u0631\u062F \u0643\u0627\u0646\u062A \u0645\u062D\u062F\u0648\u062F\u0629.",
      [...relevant.map((m) => m.id), used.id],
      system.purchaseHistory.invoices.slice(0, 3).map((row) => row.id)
    );
  }
  return make7(
    "purchase_history_usage",
    "ignored",
    "assessed",
    90,
    "\u0627\u0644\u0639\u0645\u064A\u0644 \u0631\u0628\u0637 \u0637\u0644\u0628\u0647 \u0635\u0631\u0627\u062D\u0629 \u0628\u062A\u0627\u0631\u064A\u062E \u0634\u0631\u0627\u0621 \u0633\u0627\u0628\u0642\u060C \u0648\u0627\u0644\u0646\u0638\u0627\u0645 \u0623\u0643\u062F \u0648\u062C\u0648\u062F \u062A\u0627\u0631\u064A\u062E \u0633\u0627\u0628\u0642\u060C \u0644\u0643\u0646 \u0631\u062F\u0648\u062F \u0627\u0644\u0645\u0648\u0638\u0641 \u0644\u0645 \u062A\u0633\u062A\u062E\u062F\u0645 \u0647\u0630\u0627 \u0627\u0644\u0633\u064A\u0627\u0642.",
    relevant.map((m) => m.id),
    system.purchaseHistory.invoices.slice(0, 3).map((row) => row.id)
  );
}
function analyzeConversationEvaluationOperational(view, system) {
  return {
    version: "conversation-evaluation-operational-v1",
    caseId: view.caseId,
    items: [
      assessRegistration(view, system),
      assessExceptional(view, system),
      assessPurchaseHistory(view, system)
    ]
  };
}

// src/lib/salesIntelligence/conversationEvaluationClosing.ts
var criterion4 = REVIEW_CRITERIA.find((item) => item.key === "closing_message");
if (!criterion4) throw new Error("Missing closing_message criterion");
function make8(option, status, confidence3, reason, evidenceMessageIds) {
  const choice = option ? criterion4.choices.find((item) => item.value === option) ?? null : null;
  return {
    key: "closing_message",
    label: criterion4.label,
    status,
    selectedOption: option,
    selectedLabel: status === "not_applicable" ? "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629" : status === "insufficient_evidence" ? "\u0627\u0644\u062F\u0644\u064A\u0644 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D \u0644\u0644\u062D\u0643\u0645" : choice?.label || "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645",
    pointsEarned: status === "assessed" ? choice?.pointsEarned ?? null : null,
    maxPoints: criterion4.maxPoints,
    confidence: confidence3,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds.filter(Boolean)))
  };
}
function ordered3(view) {
  return view.interaction.messages.filter((message2) => message2.meaningful && (message2.role === "staff" || message2.role === "customer")).slice().sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}
function analyzeConversationEvaluationClosing(view) {
  const ending = observableClosing(view);
  if (ending) {
    return {
      version: "conversation-evaluation-closing-v1",
      caseId: view.caseId,
      item: make8(
        ending.kind,
        "assessed",
        98,
        ending.kind === "official" ? "\u0648\u0631\u062F\u062A \u0631\u0633\u0627\u0644\u0629 \u062E\u062A\u0627\u0645 \u0631\u0633\u0645\u064A\u0629 \u0641\u064A \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u062A\u0628\u0627\u062F\u0644 \u0627\u0644\u0645\u062A\u0627\u062D. \u0647\u0630\u0627 \u062A\u0642\u064A\u064A\u0645 \u0644\u0623\u0633\u0644\u0648\u0628 \u0627\u0644\u062E\u062A\u0627\u0645 \u0641\u0642\u0637\u060C \u0648\u0644\u0627 \u064A\u062B\u0628\u062A \u0627\u0644\u0628\u064A\u0639 \u0623\u0648 \u0627\u0644\u062A\u0633\u0644\u064A\u0645 \u0623\u0648 \u062D\u0644 \u0627\u0644\u0634\u0643\u0648\u0649." : "\u0648\u0631\u062F \u062E\u062A\u0627\u0645 \u0645\u062D\u062A\u0631\u0645 \u0641\u064A \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u062A\u0628\u0627\u062F\u0644 \u0627\u0644\u0645\u062A\u0627\u062D. \u0644\u0627 \u064A\u062A\u062D\u0648\u0644 \u0625\u0644\u0649 \u0625\u062B\u0628\u0627\u062A \u0628\u064A\u0639 \u0623\u0648 \u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u062A\u0632\u0627\u0645 \u062A\u0634\u063A\u064A\u0644\u064A.",
        [ending.messageId]
      )
    };
  }
  if (!closingAbsenceAssessable(view)) {
    const unknownEnd = view.journey.currentState === "information_only";
    return {
      version: "conversation-evaluation-closing-v1",
      caseId: view.caseId,
      item: make8(
        null,
        unknownEnd ? "insufficient_evidence" : "not_applicable",
        90,
        unknownEnd ? "\u0644\u0627 \u062A\u0648\u062C\u062F \u0639\u0644\u0627\u0645\u0629 \u0635\u0631\u064A\u062D\u0629 \u062A\u0643\u0641\u064A \u0644\u0625\u062B\u0628\u0627\u062A \u0627\u0646\u062A\u0647\u0627\u0621 \u0627\u0644\u0627\u0633\u062A\u0634\u0627\u0631\u0629\u061B \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u0645\u0644\u0641 \u0623\u0648 \u062A\u0635\u0646\u064A\u0641 \u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0641\u0642\u0637 \u0644\u0627 \u064A\u062B\u0628\u062A\u0627\u0646 \u0627\u0646\u062A\u0647\u0627\u0621 \u0627\u0644\u062D\u0648\u0627\u0631\u060C \u0641\u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645 \u0639\u0644\u0649 \u0627\u0644\u062E\u062A\u0627\u0645." : "\u0644\u0627 \u062A\u0648\u062C\u062F \u0646\u0647\u0627\u064A\u0629 \u062D\u0648\u0627\u0631 \u0645\u062B\u0628\u062A\u0629 \u062A\u0633\u0645\u062D \u0628\u0627\u0644\u062E\u0635\u0645 \u0639\u0644\u0649 \u063A\u064A\u0627\u0628 \u0627\u0644\u062E\u062A\u0627\u0645\u061B \u0627\u0644\u062A\u0641\u0627\u0639\u0644 \u0645\u0627 \u0632\u0627\u0644 \u0645\u0641\u062A\u0648\u062D\u064B\u0627 \u0623\u0648 \u064A\u0646\u062A\u0638\u0631 \u062E\u0637\u0648\u0629.",
        []
      )
    };
  }
  if (view.review.required && view.journey.currentState === "unknown") {
    return {
      version: "conversation-evaluation-closing-v1",
      caseId: view.caseId,
      item: make8(
        null,
        "insufficient_evidence",
        60,
        "\u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u062A\u0641\u0627\u0639\u0644 \u0646\u0641\u0633\u0647\u0627 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645\u0629\u061B \u0644\u0627 \u064A\u0648\u062C\u062F \u062E\u0635\u0645 \u0622\u0644\u064A \u0639\u0644\u0649 \u0627\u0644\u062E\u062A\u0627\u0645.",
        view.evidenceSummary.evidenceMessageIds.slice(-3)
      )
    };
  }
  const messages = ordered3(view);
  return {
    version: "conversation-evaluation-closing-v1",
    caseId: view.caseId,
    item: make8(
      "none_completed",
      "assessed",
      94,
      "\u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0648\u0635\u0644\u062A \u0644\u0646\u0647\u0627\u064A\u0629 \u0641\u0639\u0644\u064A\u0629\u060C \u0648\u0644\u0645 \u064A\u062A\u0645 \u0631\u0635\u062F \u0631\u0633\u0627\u0644\u0629 \u062E\u062A\u0627\u0645 \u0645\u062D\u062A\u0631\u0645\u0629 \u0642\u0631\u0628 \u0627\u0644\u0646\u0647\u0627\u064A\u0629.",
      messages.slice(-3).map((message2) => message2.id)
    )
  };
}

// src/lib/salesIntelligence/conversationEvaluation.ts
var criterionByKey = new Map(ACTIVE_REVIEW_CRITERIA.map((criterion5) => [criterion5.key, criterion5]));
var STAFF_BEHAVIOUR_CRITERIA = /* @__PURE__ */ new Set([
  "first_response_speed",
  "greeting",
  "doctor_name",
  "tone",
  "understanding",
  "followup_after_wait",
  "unavailable_items",
  "sales_closing",
  "cross_sell_upsell",
  "angry_customer",
  "order_confirmation",
  "order_delay_handling",
  "closing_message"
]);
function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(value)));
}
function band(points, maxPoints) {
  const normalizedScore10 = Math.round(points / Math.max(1, maxPoints) * 100) / 10;
  return {
    normalizedScore10,
    performanceBand: normalizedScore10 >= 8.5 ? "strength" : normalizedScore10 >= 7 ? "acceptable" : "needs_development"
  };
}
function normalizeAutomatic(item) {
  const criterion5 = criterionByKey.get(item.key);
  if (!criterion5) throw new Error(`Unknown conversation evaluation criterion: ${item.key}`);
  const scored = item.status === "assessed" && item.pointsEarned != null;
  const perf = scored ? band(item.pointsEarned, criterion5.maxPoints) : null;
  return {
    key: criterion5.key,
    label: criterion5.label,
    status: item.status,
    source: "automatic",
    selectedOption: item.selectedOption,
    selectedLabel: item.selectedLabel,
    pointsEarned: scored ? item.pointsEarned : null,
    maxPoints: criterion5.maxPoints,
    normalizedScore10: perf?.normalizedScore10 ?? null,
    performanceBand: perf?.performanceBand ?? null,
    confidence: clamp(item.confidence),
    reason: item.reason,
    evidenceMessageIds: Array.from(new Set(item.evidenceMessageIds || [])),
    systemRecordIds: Array.from(new Set(item.systemRecordIds || []))
  };
}
function clinicalItem(key, present, evidenceMessageIds, reason) {
  const criterion5 = criterionByKey.get(key);
  if (!present) {
    return {
      key,
      label: criterion5.label,
      status: "not_applicable",
      source: "manual_clinical",
      selectedOption: null,
      selectedLabel: "\u063A\u064A\u0631 \u0645\u0646\u0637\u0628\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629",
      pointsEarned: null,
      maxPoints: criterion5.maxPoints,
      normalizedScore10: null,
      performanceBand: null,
      confidence: 100,
      reason,
      evidenceMessageIds: [],
      systemRecordIds: []
    };
  }
  return {
    key,
    label: criterion5.label,
    status: "manual_review_required",
    source: "manual_clinical",
    selectedOption: null,
    selectedLabel: "\u0645\u0631\u0627\u062C\u0639\u0629 \u064A\u062F\u0648\u064A\u0629 \u2014 \u0628\u0644\u0627 \u062F\u0631\u062C\u0629 \u0622\u0644\u064A\u0629",
    pointsEarned: null,
    maxPoints: criterion5.maxPoints,
    normalizedScore10: null,
    performanceBand: null,
    confidence: 100,
    reason,
    evidenceMessageIds: Array.from(new Set(evidenceMessageIds)),
    systemRecordIds: []
  };
}
function analyzeConversationEvaluation(view, systemEvidence = null) {
  const foundation = analyzeConversationEvaluationFoundation(view);
  const core = analyzeConversationEvaluationCore(view);
  const followup = analyzeConversationEvaluationFollowUp(view);
  const clinical = buildConversationClinicalReview(view);
  const availability = analyzeConversationEvaluationAvailability(view);
  const sales = analyzeConversationEvaluationSales(view);
  const recovery = analyzeConversationEvaluationServiceRecovery(view);
  const orderConfirmation = analyzeConversationEvaluationOrderConfirmation(view);
  const operational = analyzeConversationEvaluationOperational(view, systemEvidence);
  const closing = analyzeConversationEvaluationClosing(view);
  const automaticRaw = [
    ...foundation.items,
    ...core.items,
    followup.item,
    availability.item,
    ...sales.items,
    ...recovery.items,
    orderConfirmation.item,
    ...operational.items,
    closing.item
  ];
  const collected = [
    ...automaticRaw.map(normalizeAutomatic),
    clinicalItem(
      "consultation_quality",
      clinical.consultation.present,
      clinical.consultation.evidenceMessageIds,
      clinical.consultation.reason
    ),
    clinicalItem(
      "dosage_explanation",
      clinical.dosageUsage.present,
      clinical.dosageUsage.evidenceMessageIds,
      clinical.dosageUsage.reason
    )
  ];
  const byKey = /* @__PURE__ */ new Map();
  for (const item of collected) {
    if (byKey.has(item.key)) throw new Error(`Duplicate conversation evaluation criterion: ${item.key}`);
    byKey.set(item.key, item);
  }
  const staffSpoke = view.interaction.messages.some((message2) => message2.role === "staff" && message2.meaningful);
  const items = ACTIVE_REVIEW_CRITERIA.map((criterion5) => {
    const item = byKey.get(criterion5.key);
    if (!item) throw new Error(`Missing conversation evaluation criterion: ${criterion5.key}`);
    if (!staffSpoke && item.source === "automatic" && item.status === "assessed" && STAFF_BEHAVIOUR_CRITERIA.has(item.key)) {
      return {
        ...item,
        status: "insufficient_evidence",
        selectedOption: null,
        selectedLabel: "\u0644\u0627 \u064A\u0648\u062C\u062F \u0631\u062F \u0645\u0648\u0638\u0641 \u062F\u0627\u062E\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644",
        pointsEarned: null,
        normalizedScore10: null,
        performanceBand: null,
        reason: "\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u064A \u0631\u0633\u0627\u0644\u0629 \u0645\u0646 \u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629 \u062F\u0627\u062E\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0641\u0627\u0639\u0644\u061B \u063A\u064A\u0627\u0628 \u0627\u0644\u0631\u062F \u062F\u0627\u062E\u0644 \u0627\u0644\u0645\u0644\u0641 \u0644\u064A\u0633 \u062F\u0644\u064A\u0644\u064B\u0627 \u0643\u0627\u0641\u064A\u064B\u0627 \u0639\u0644\u0649 \u062A\u0642\u0635\u064A\u0631\u060C \u0648\u064A\u064F\u0639\u0631\u0636 \u0644\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0628\u0634\u0631\u064A\u0629 \u062F\u0648\u0646 \u062E\u0635\u0645."
      };
    }
    return item;
  });
  const autoItems = items.filter((item) => item.source === "automatic");
  const applicableAuto = autoItems.filter((item) => item.status !== "not_applicable");
  const assessed = autoItems.filter((item) => item.status === "assessed" && item.pointsEarned != null);
  const earnedAutoPoints = assessed.reduce((sum, item) => sum + (item.pointsEarned ?? 0), 0);
  const assessedAutoMaxPoints = assessed.reduce((sum, item) => sum + item.maxPoints, 0);
  const applicableAutoMaxPoints = applicableAuto.reduce((sum, item) => sum + item.maxPoints, 0);
  const autoScore = assessedAutoMaxPoints > 0 ? clamp(earnedAutoPoints / assessedAutoMaxPoints * 100) : null;
  const evidenceCoveragePercent = applicableAutoMaxPoints > 0 ? clamp(assessedAutoMaxPoints / applicableAutoMaxPoints * 100) : 100;
  const confidenceWeight = assessed.reduce((sum, item) => sum + item.maxPoints, 0);
  const averageAssessmentConfidence = confidenceWeight > 0 ? clamp(
    assessed.reduce((sum, item) => sum + item.confidence * item.maxPoints, 0) / confidenceWeight
  ) : 0;
  const automaticReliabilityPercent = clamp(
    averageAssessmentConfidence * evidenceCoveragePercent / 100
  );
  return {
    version: "conversation-evaluation-v2",
    caseId: view.caseId,
    items,
    summary: {
      autoScore,
      level: autoScore == null ? null : conversationLevel(autoScore),
      earnedAutoPoints,
      assessedAutoMaxPoints,
      applicableAutoMaxPoints,
      evidenceCoveragePercent,
      averageAssessmentConfidence,
      automaticReliabilityPercent,
      assessedCount: items.filter((item) => item.status === "assessed").length,
      notApplicableCount: items.filter((item) => item.status === "not_applicable").length,
      insufficientEvidenceCount: items.filter((item) => item.status === "insufficient_evidence").length,
      manualReviewRequiredCount: items.filter((item) => item.status === "manual_review_required").length,
      manualClinicalExcludedFromScore: true
    }
  };
}

// src/lib/salesIntelligence/conversationEvaluationSystemEvidence.ts
var GROUP_REQUEST_WINDOW_MINUTES = 24 * 60;
var GROUP_REQUEST_LOOKBACK_MS = 30 * 24 * 60 * 6e4;
function clean3(value) {
  return String(value ?? "").trim();
}
function normalizePhone(value) {
  return clean3(value).replace(/\D/g, "").replace(/^(?:00)?20(?=1\d{9}$)/, "0");
}
function toMs(value) {
  const ms = Date.parse(String(value ?? ""));
  return Number.isFinite(ms) ? ms : null;
}
function staffIds(view) {
  return new Set(
    view.staff.participants.map((participant) => clean3(participant.staffId)).filter(Boolean)
  );
}
function systemIdentityMatches(view, row) {
  const viewId = clean3(view.customer.customerId);
  const rowId = clean3(row.customer_id);
  if (viewId && rowId) return viewId === rowId;
  const viewCode = clean3(view.customer.customerCode);
  const rowCode = clean3(row.customer_code);
  if (viewCode && rowCode) return viewCode === rowCode;
  const viewPhone = normalizePhone(view.customer.customerPhone);
  const rowPhone = normalizePhone(row.customer_phone);
  return Boolean(viewPhone && rowPhone && viewPhone === rowPhone);
}
function systemStaffMatches(view, rowStaffIds) {
  const expected = staffIds(view);
  if (!expected.size) return null;
  const candidates = rowStaffIds.map(clean3).filter(Boolean);
  if (!candidates.length) return null;
  return candidates.some((id) => expected.has(id));
}
function minutesFromInteractionEnd(view, timestamp) {
  const end = toMs(view.interaction.endedAt || view.interaction.startedAt);
  const at = toMs(timestamp);
  if (end == null || at == null) return null;
  return Math.round((at - end) / 6e4);
}
function buildConversationEvaluationSystemEvidenceSnapshot(view, input) {
  const customerRequests = (input.customerRequests ?? []).filter((row) => systemIdentityMatches(view, row)).map((row) => ({
    row,
    identityMatched: true,
    staffMatched: systemStaffMatches(view, [row.doctor_id, row.source_recorded_staff_id]),
    minutesFromInteractionEnd: minutesFromInteractionEnd(view, row.requested_at || row.created_at)
  })).filter((match) => match.minutesFromInteractionEnd == null || match.minutesFromInteractionEnd >= -15 && match.minutesFromInteractionEnd <= 120);
  const interactionStart = toMs(view.interaction.startedAt);
  const interactionEnd = toMs(view.interaction.endedAt || view.interaction.startedAt);
  const groupRequests = (input.groupRequests ?? []).filter((row) => systemIdentityMatches(view, row)).map((row) => ({
    row,
    identityMatched: true,
    staffMatched: systemStaffMatches(view, [row.staff_id]),
    minutesFromInteractionEnd: minutesFromInteractionEnd(view, row.sent_at)
  })).filter((match) => {
    const at = toMs(match.row.sent_at);
    return at != null && interactionStart != null && at >= interactionStart - 15 * 6e4 && match.minutesFromInteractionEnd != null && match.minutesFromInteractionEnd <= GROUP_REQUEST_WINDOW_MINUTES;
  });
  const earlierGroupRequest = (input.groupRequests ?? []).some((row) => {
    const at = toMs(row.sent_at);
    return systemIdentityMatches(view, row) && at != null && interactionStart != null && at < interactionStart - 15 * 6e4 && at >= interactionStart - GROUP_REQUEST_LOOKBACK_MS;
  });
  const groupUntil = toMs(input.groupLogUntil);
  const groupLogCoversInteraction = groupUntil != null && interactionEnd != null && groupUntil >= interactionEnd + GROUP_REQUEST_WINDOW_MINUTES * 6e4;
  const exceptionalFollowups = (input.exceptionalFollowups ?? []).filter((row) => systemIdentityMatches(view, row)).filter(
    (row) => clean3(row.request_type).toLowerCase() === "exceptional_followup" || clean3(row.followup_type).toLowerCase().includes("exceptional") || clean3(row.request_source).toLowerCase().includes("exceptional")
  ).map((row) => ({
    row,
    identityMatched: true,
    staffMatched: systemStaffMatches(view, [row.requested_by_staff_id, row.staff_id]),
    minutesFromInteractionEnd: minutesFromInteractionEnd(view, row.created_at)
  })).filter((match) => match.minutesFromInteractionEnd == null || match.minutesFromInteractionEnd >= -15 && match.minutesFromInteractionEnd <= 120);
  const startMs = toMs(view.interaction.startedAt);
  const invoices = (input.purchaseHistory ?? []).filter((row) => systemIdentityMatches(view, row)).filter((row) => {
    const invoiceMs = toMs(row.invoice_datetime);
    return startMs != null && invoiceMs != null && invoiceMs < startMs;
  }).sort((a, b) => (toMs(b.invoice_datetime) ?? 0) - (toMs(a.invoice_datetime) ?? 0));
  return {
    version: "conversation-evaluation-system-evidence-v1",
    caseId: view.caseId,
    customerRequests,
    groupRequests,
    groupLogCoversInteraction,
    earlierGroupRequest,
    exceptionalFollowups,
    purchaseHistory: {
      invoices,
      priorInvoiceCount: invoices.length,
      lastPurchaseAt: invoices[0]?.invoice_datetime ?? null
    }
  };
}
function identityOrFilter(view) {
  const parts = [];
  if (view.customer.customerId) parts.push(`customer_id.eq.${view.customer.customerId}`);
  if (view.customer.customerCode) parts.push(`customer_code.eq.${view.customer.customerCode}`);
  if (view.customer.customerPhone) parts.push(`customer_phone.eq.${view.customer.customerPhone}`);
  return parts.length ? parts.join(",") : null;
}
async function loadGroupRequests(client, view, identityFilter, startMs, endMs) {
  const branch = clean3(view.branch.branchNameRaw);
  if (!branch) return { rows: [], until: null };
  const [rows, latest] = await Promise.all([
    client.from("customer_request_group_log_v1").select("fingerprint,staff_id,branch,sent_at,customer_id,customer_code,customer_phone,items").or(identityFilter).gte("sent_at", new Date(startMs - GROUP_REQUEST_LOOKBACK_MS).toISOString()).lte("sent_at", new Date(endMs + GROUP_REQUEST_WINDOW_MINUTES * 6e4).toISOString()).order("sent_at", { ascending: false }).limit(50),
    client.from("customer_request_group_log_v1").select("sent_at").eq("branch", branch).order("sent_at", { ascending: false }).limit(1)
  ]);
  if (rows.error || latest.error) return { rows: [], until: null };
  return {
    rows: rows.data ?? [],
    until: clean3(latest.data?.[0]?.sent_at) || null
  };
}
async function loadConversationEvaluationSystemEvidenceWithClient(client, view) {
  const identityFilter = identityOrFilter(view);
  if (!identityFilter) return buildConversationEvaluationSystemEvidenceSnapshot(view, {});
  const startMs = toMs(view.interaction.startedAt) ?? Date.now();
  const endMs = toMs(view.interaction.endedAt || view.interaction.startedAt) ?? startMs;
  const from = new Date(startMs - 15 * 6e4).toISOString();
  const to = new Date(endMs + 120 * 6e4).toISOString();
  const [requestResult, followupResult, historyResult, group] = await Promise.all([
    client.from("customer_requests").select("id,customer_id,customer_code,customer_phone,branch,medicine_name,quantity,doctor_id,doctor_name,source_recorded_staff_id,created_by,created_by_name,requested_at,created_at,due_date,next_action_at,status").or(identityFilter).gte("created_at", from).lte("created_at", to).limit(100),
    client.from("daily_followups").select("id,customer_id,customer_code,customer_phone,branch,request_type,followup_type,request_source,followup_reason,request_details,followup_summary,requested_by_staff_id,staff_id,created_by,created_by_name,created_at").or(identityFilter).gte("created_at", from).lte("created_at", to).limit(100),
    (async () => {
      const beforeInteraction = new Date(Math.max(0, startMs - 1)).toISOString();
      const identities = [
        { column: "customer_id", value: clean3(view.customer.customerId) },
        { column: "customer_code", value: clean3(view.customer.customerCode) },
        { column: "customer_phone", value: clean3(view.customer.customerPhone) }
      ].filter((identity) => Boolean(identity.value));
      const batches = await Promise.all(
        identities.map(
          (identity) => readInvoiceRecordsByIdentityWindow({
            column: identity.column,
            value: identity.value,
            windowStartIso: "1970-01-01T00:00:00.000Z",
            windowEndIso: beforeInteraction,
            limit: 30,
            client
          })
        )
      );
      const byId = /* @__PURE__ */ new Map();
      for (const row of batches.flat()) {
        const id = clean3(row.id);
        if (!id) continue;
        const rawTotal = row.net_total;
        const parsedTotal = rawTotal == null ? null : Number(rawTotal);
        byId.set(id, {
          id,
          invoice_number: clean3(row.invoice_number) || null,
          customer_id: clean3(row.customer_id) || null,
          customer_code: clean3(row.customer_code) || null,
          customer_phone: clean3(row.customer_phone) || null,
          invoice_datetime: clean3(row.invoice_datetime) || null,
          branch_name: clean3(row.branch_name) || null,
          net_total: parsedTotal != null && Number.isFinite(parsedTotal) ? parsedTotal : null
        });
      }
      return [...byId.values()].sort((a, b) => (toMs(b.invoice_datetime) ?? 0) - (toMs(a.invoice_datetime) ?? 0)).slice(0, 30);
    })(),
    loadGroupRequests(client, view, identityFilter, startMs, endMs)
  ]);
  if (requestResult.error) throw new Error(`customer_requests: ${requestResult.error.message}`);
  if (followupResult.error) throw new Error(`daily_followups: ${followupResult.error.message}`);
  return buildConversationEvaluationSystemEvidenceSnapshot(view, {
    groupRequests: group.rows,
    groupLogUntil: group.until,
    customerRequests: requestResult.data ?? [],
    exceptionalFollowups: followupResult.data ?? [],
    purchaseHistory: historyResult
  });
}

// src/lib/supabaseError.ts
function logSupabaseError(context, error) {
  console.error("Supabase error:", {
    context,
    message: error.message,
    details: error.details,
    hint: error.hint,
    code: error.code
  });
}

// src/lib/salesIntelligence/conversationEvaluationPersistence.ts
function itemByKey(evaluation, key) {
  return evaluation.items.find((item) => item.key === key) ?? null;
}
function score10(evaluation, key) {
  const item = itemByKey(evaluation, key);
  return item?.status === "assessed" ? item.normalizedScore10 : null;
}
function selected(evaluation, key, values) {
  const item = itemByKey(evaluation, key);
  return Boolean(item?.status === "assessed" && item.selectedOption && values.includes(item.selectedOption));
}
function mainReason(evaluation, band2) {
  const candidates = evaluation.items.filter((item) => item.status === "assessed" && item.performanceBand === band2).sort((a, b) => {
    const left = a.normalizedScore10 ?? (band2 === "strength" ? -1 : 99);
    const right = b.normalizedScore10 ?? (band2 === "strength" ? -1 : 99);
    return band2 === "strength" ? right - left : left - right;
  });
  const first = candidates[0];
  return first ? `${first.label}: ${first.reason}` : null;
}
function trainingRecommendation(evaluation) {
  const weak = evaluation.items.filter(
    (item) => item.source === "automatic" && item.status === "assessed" && item.performanceBand === "needs_development"
  ).slice().sort((a, b) => (a.normalizedScore10 ?? 99) - (b.normalizedScore10 ?? 99)).slice(0, 3);
  if (!weak.length) return null;
  return `\u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0628\u0646\u0648\u062F \u0627\u0644\u062A\u0627\u0644\u064A\u0629 \u0641\u064A \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629: ${weak.map((item) => item.label).join("\u060C ")}.`;
}
function distinctStaffIds(view) {
  return Array.from(
    new Set(
      view.staff.participants.map((participant) => String(participant.staffId ?? "").trim()).filter(Boolean)
    )
  );
}
function buildCaseConversationReviewPayload(input) {
  const { sourceId, view, evaluation, staffRow } = input;
  const automaticItems = evaluation.items.filter((item) => item.source === "automatic");
  const assessedAutomatic = automaticItems.filter(
    (item) => item.status === "assessed" && item.pointsEarned != null
  );
  const manualClinicalRequired = evaluation.items.some(
    (item) => item.status === "manual_review_required"
  );
  const positive = mainReason(evaluation, "strength");
  const negative = mainReason(evaluation, "needs_development");
  const score = evaluation.summary.autoScore;
  const closing = itemByKey(evaluation, "closing_message");
  return {
    // System-authored conversation analysis. This stage deliberately has NO doctor-points effect.
    reviewer_id: null,
    reviewer_name: null,
    reviewer_role: null,
    staff_id: staffRow.id,
    doctor_id: staffRow.id,
    staff_name: staffRow.name,
    doctor_name: staffRow.name,
    staff_role: staffRow.role ?? null,
    // This is the case's operational branch. A staff member's home branch is only a hint and
    // must not be persisted as if the conversation happened there when case evidence is unresolved.
    branch: view.branch.branchNameRaw || null,
    branch_id: view.branch.branchId || null,
    customer_id: view.customer.customerId,
    customer_name: view.customer.customerName ?? null,
    customer_code: view.customer.customerCode ?? null,
    customer_phone: view.customer.customerPhone,
    evaluation_kind: "automatic",
    evaluation_reason: "\u062A\u062D\u0644\u064A\u0644 \u0645\u062D\u0627\u062F\u062B\u0629 \u0622\u0644\u064A Case-level \u0645\u0646 Sales Intelligence. \u0627\u0644\u062F\u0644\u064A\u0644 \u0627\u0644\u0646\u0627\u0642\u0635 \u0644\u0627 \u064A\u062A\u062D\u0648\u0644 \u0625\u0644\u0649 \u062E\u0635\u0645\u060C \u0648\u0627\u0644\u0627\u0633\u062A\u0634\u0627\u0631\u0629 \u0648\u0627\u0644\u062C\u0631\u0639\u0629/\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u062E\u0627\u0631\u062C \u0627\u0644\u062F\u0631\u062C\u0629 \u0627\u0644\u0622\u0644\u064A\u0629.",
    conversation_date: view.interaction.startedAt,
    conversation_type: "whatsapp",
    review_date: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    month_cycle: monthCycleFromDate(view.interaction.startedAt),
    // A review row names an invoice only when that invoice is proven for THIS case; a weak or
    // candidate selection stays in the analysis evidence, never on the staff evaluation record.
    invoice_number: view.sale.proofState === "proven" ? view.sale.selectedInvoiceNumber ?? null : null,
    final_score: score,
    total_score: score,
    base_score: 100,
    earned_points: evaluation.summary.earnedAutoPoints,
    total_applicable_points: evaluation.summary.assessedAutoMaxPoints,
    total_applicable_items: assessedAutomatic.length,
    total_not_applicable_items: evaluation.summary.notApplicableCount,
    // CRITICAL SCOPE GUARD: conversation analysis only. No doctor/incentive points yet.
    point_impact: 0,
    doctor_points_impact: 0,
    base_points_impact: 0,
    extra_penalty_points: 0,
    positive_points: 0,
    negative_points: 0,
    severe_error_points: 0,
    impact_status: "approved",
    level: evaluation.summary.level,
    conversation_level: evaluation.summary.level,
    main_positive_reason: positive,
    top_positive_reason: positive,
    main_negative_reason: negative,
    top_deduction_reason: negative,
    training_recommendation: trainingRecommendation(evaluation),
    // These severe/medical conclusions are NOT made automatically by this conversation analyzer.
    has_critical_error: false,
    has_medical_error: false,
    has_invoice_error: false,
    has_delivery_issue: false,
    has_complaint: itemByKey(evaluation, "angry_customer")?.status === "assessed",
    missed_sale_opportunity: selected(evaluation, "sales_closing", ["missed"]),
    missed_sales_opportunity: selected(evaluation, "sales_closing", ["missed"]),
    successful_cross_sell: selected(evaluation, "cross_sell_upsell", ["useful"]),
    handled_angry_customer_well: selected(evaluation, "angry_customer", ["solved", "good"]),
    excellent_case: score != null && score >= 95 && evaluation.summary.evidenceCoveragePercent >= 85 && evaluation.summary.automaticReliabilityPercent >= 80,
    repeated_error_type: null,
    repeat_count: 0,
    repeat_multiplier: 1,
    response_speed_score: score10(evaluation, "first_response_speed"),
    greeting_score: score10(evaluation, "greeting"),
    doctor_name_score: score10(evaluation, "doctor_name"),
    customer_name_score: score10(evaluation, "customer_name"),
    tone_language_score: score10(evaluation, "tone"),
    understanding_score: score10(evaluation, "understanding"),
    follow_up_score: score10(evaluation, "followup_after_wait"),
    // Explicitly NULL: user requested manual review only for clinical consultation/dose/usage.
    consultation_quality_score: null,
    dosage_explanation_score: null,
    alternative_handling_score: score10(evaluation, "unavailable_items"),
    sales_quality_score: score10(evaluation, "sales_closing"),
    upsell_cross_sell_score: score10(evaluation, "cross_sell_upsell"),
    complaint_handling_score: score10(evaluation, "angry_customer"),
    order_confirmation_score: score10(evaluation, "order_confirmation"),
    closing_message_score: score10(evaluation, "closing_message"),
    closing_message_used: closing?.status === "assessed" && ["official", "respectful"].includes(closing.selectedOption ?? ""),
    raw_scores: {
      engine: evaluation.version,
      caseId: evaluation.caseId,
      summary: evaluation.summary,
      criteria: evaluation.items
    },
    review_items: evaluation.items.map((item) => ({
      key: item.key,
      label: item.label,
      applies: item.status === "assessed",
      selectedOption: item.selectedOption ?? "",
      pointsEarned: item.status === "assessed" ? item.pointsEarned ?? 0 : 0,
      maxPoints: item.maxPoints,
      notes: item.reason,
      evaluationStatus: item.status,
      confidence: item.confidence,
      evidenceMessageIds: item.evidenceMessageIds,
      systemRecordIds: item.systemRecordIds
    })),
    whatsapp_review_source_id: sourceId,
    sales_intelligence_case_id: view.caseId,
    automatic_evaluation_version: evaluation.version,
    automatic_evaluation_json: evaluation,
    evidence_coverage_percent: evaluation.summary.evidenceCoveragePercent,
    automatic_reliability_percent: evaluation.summary.automaticReliabilityPercent,
    manual_clinical_review_required: manualClinicalRequired,
    submission_fingerprint: `auto-case:${sourceId}:${view.caseId}`
  };
}
var customerKey = (row) => String(row.customer_code ?? "").trim() || String(row.customer_id ?? "").trim() || String(row.customer_name ?? "").trim().toLowerCase();
async function resolveSameConversationReview(client, currentPayload) {
  const finalScore = currentPayload.final_score ?? null;
  const failed = (error2, reviewId = null) => ({ status: "failed", reviewId, finalScore, error: error2 });
  const { data, error } = await client.from("conversation_sales_reviews").select(
    "id, customer_code, customer_id, customer_name, superseded_at, superseded_reason, manager_reviewed_at, final_score"
  ).eq("evaluation_kind", "automatic").eq("staff_id", currentPayload.staff_id).eq("conversation_date", currentPayload.conversation_date);
  if (error) return failed(error.message);
  const rows = (data || []).filter((row) => customerKey(row) === customerKey(currentPayload));
  const active = rows.find((row) => !row.superseded_at);
  if (active) {
    return {
      status: "skipped_existing",
      reviewId: String(active.id),
      finalScore: active.final_score ?? null,
      error: null
    };
  }
  const retired = rows.find(
    (row) => row.superseded_reason === "sales_intelligence_case_retired" && !row.manager_reviewed_at
  );
  if (!retired) return failed("automatic_review_race_resolution_failed");
  const { data: taken, error: takeError } = await client.from("conversation_sales_reviews").update(currentPayload).eq("id", retired.id).not("superseded_at", "is", null).is("manager_reviewed_at", null).select("id").maybeSingle();
  if (takeError) return failed(takeError.message, String(retired.id));
  if (!taken?.id) return failed("retired_review_changed", String(retired.id));
  return { status: "updated", reviewId: String(taken.id), finalScore, error: null };
}
async function persistAutomaticCaseConversationReviewWithClient(client, input) {
  const { sourceId, view, evaluation } = input;
  if (evaluation.caseId !== view.caseId) {
    return {
      status: "failed",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: "evaluation_case_mismatch"
    };
  }
  const { data: currentCase, error: currentError } = await client.from("sales_intelligence_current_case_analyses").select("case_id").eq("case_id", view.caseId).maybeSingle();
  if (currentError) {
    logSupabaseError("case conversation review current-case gate", currentError);
    return {
      status: "failed",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: currentError.message
    };
  }
  if (!currentCase?.case_id) {
    return {
      status: "skipped_non_current_case",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: null
    };
  }
  const { data: owner, error: ownerError } = await client.from("sales_intelligence_cases").select("case_id, conversation_id").eq("case_id", view.caseId).maybeSingle();
  if (ownerError) {
    logSupabaseError("case conversation review owner gate", ownerError);
    return {
      status: "failed",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: ownerError.message
    };
  }
  if (!owner || String(owner.conversation_id ?? "") !== String(sourceId)) {
    return {
      status: "skipped_source_mismatch",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: null
    };
  }
  const staffIds2 = distinctStaffIds(view);
  if (staffIds2.length === 0) {
    return {
      status: "skipped_no_staff",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: null
    };
  }
  if (staffIds2.length > 1) {
    return {
      status: "skipped_ambiguous_staff",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: "multiple_staff_ids_in_case"
    };
  }
  const { data: correction, error: correctionError } = await client.from("conversation_sales_reviews").select("id").eq("whatsapp_review_source_id", sourceId).eq("sales_intelligence_case_id", view.caseId).eq("evaluation_kind", "manager_correction").limit(1).maybeSingle();
  if (correctionError) {
    logSupabaseError("case conversation review correction gate", correctionError);
    return {
      status: "failed",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: correctionError.message
    };
  }
  if (correction?.id) {
    return {
      status: "skipped_manager_corrected",
      reviewId: String(correction.id),
      finalScore: evaluation.summary.autoScore,
      error: null
    };
  }
  const { data: existing, error: existingError } = await client.from("conversation_sales_reviews").select("id, evaluation_kind").eq("whatsapp_review_source_id", sourceId).eq("sales_intelligence_case_id", view.caseId).maybeSingle();
  if (existingError && existingError.code !== "PGRST116") {
    logSupabaseError("case conversation review existing gate", existingError);
    return {
      status: "failed",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: existingError.message
    };
  }
  if (existing?.id && String(existing.evaluation_kind || "") !== "automatic") {
    return {
      status: "failed",
      reviewId: String(existing.id),
      finalScore: evaluation.summary.autoScore,
      error: "existing_case_review_not_automatic"
    };
  }
  const { data: staffRow, error: staffError } = await client.from("staff").select("id, name, branch, branch_id, role").eq("id", staffIds2[0]).maybeSingle();
  if (staffError || !staffRow) {
    if (staffError) logSupabaseError("case conversation review staff gate", staffError);
    return {
      status: "failed",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: staffError?.message ?? "staff_not_found"
    };
  }
  const { submission_fingerprint: insertFingerprint, ...payload } = dropBrokenCharacters(buildCaseConversationReviewPayload({
    sourceId,
    view,
    evaluation,
    staffRow: {
      id: String(staffRow.id),
      name: String(staffRow.name ?? ""),
      branch: staffRow.branch ?? null,
      branch_id: staffRow.branch_id ?? null,
      role: staffRow.role ?? null
    }
  }));
  const currentPayload = {
    ...payload,
    is_current: true,
    superseded_at: null,
    superseded_reason: null,
    updated_at: (/* @__PURE__ */ new Date()).toISOString()
  };
  if (existing?.id) {
    const { error: updateError } = await client.from("conversation_sales_reviews").update(currentPayload).eq("id", existing.id);
    if (updateError) {
      logSupabaseError("case conversation review update", updateError);
      return {
        status: "failed",
        reviewId: String(existing.id),
        finalScore: evaluation.summary.autoScore,
        error: updateError.message
      };
    }
    return {
      status: "updated",
      reviewId: String(existing.id),
      finalScore: evaluation.summary.autoScore,
      error: null
    };
  }
  const { data: inserted, error: insertError } = await client.from("conversation_sales_reviews").insert({ ...currentPayload, submission_fingerprint: insertFingerprint }).select("id").single();
  if (insertError) {
    if (insertError.code === "23505") {
      const { data: raced, error: racedError } = await client.from("conversation_sales_reviews").select("id, evaluation_kind").eq("whatsapp_review_source_id", sourceId).eq("sales_intelligence_case_id", view.caseId).maybeSingle();
      if (!racedError && !raced?.id) {
        return resolveSameConversationReview(client, currentPayload);
      }
      if (racedError || !raced?.id || String(raced.evaluation_kind || "") !== "automatic") {
        return {
          status: "failed",
          reviewId: raced?.id ? String(raced.id) : null,
          finalScore: evaluation.summary.autoScore,
          error: racedError?.message ?? "automatic_review_race_resolution_failed"
        };
      }
      const { error: racedUpdateError } = await client.from("conversation_sales_reviews").update(currentPayload).eq("id", raced.id);
      if (racedUpdateError) {
        return {
          status: "failed",
          reviewId: String(raced.id),
          finalScore: evaluation.summary.autoScore,
          error: racedUpdateError.message
        };
      }
      return {
        status: "updated",
        reviewId: String(raced.id),
        finalScore: evaluation.summary.autoScore,
        error: null
      };
    }
    logSupabaseError("case conversation review insert", insertError);
    return {
      status: "failed",
      reviewId: null,
      finalScore: evaluation.summary.autoScore,
      error: insertError.message
    };
  }
  return {
    status: "saved",
    reviewId: inserted?.id ? String(inserted.id) : null,
    finalScore: evaluation.summary.autoScore,
    error: null
  };
}

// src/lib/salesIntelligence/refresh/v22SemanticProjection.ts
var V22_SEMANTIC_PROJECTION_VERSION = "v22-semantic-projection-v2-review-preservation";
var V22_PROJECTED_COLUMNS = [
  "order_intent",
  "commercial_opportunity",
  "case_type",
  "case_state",
  "proposed_outcome",
  "outcome_confidence",
  "next_action",
  "summary",
  "needs_human_review"
];
var NEXT_ACTION_LABEL = {
  respond_to_customer_request: "\u0627\u0644\u0631\u062F \u0639\u0644\u0649 \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u0645\u0641\u062A\u0648\u062D.",
  complete_stock_check_and_reply: "\u0625\u0643\u0645\u0627\u0644 \u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u062A\u0648\u0641\u0631 \u0648\u0627\u0644\u0631\u062F \u0639\u0644\u0649 \u0627\u0644\u0639\u0645\u064A\u0644.",
  complete_promised_check: "\u062A\u0646\u0641\u064A\u0630 \u0645\u0627 \u0648\u0639\u062F \u0628\u0647 \u0627\u0644\u0645\u0648\u0638\u0641 \u0648\u0627\u0644\u0631\u062C\u0648\u0639 \u0644\u0644\u0639\u0645\u064A\u0644.",
  contact_customer_when_product_available: "\u0627\u0644\u062A\u0648\u0627\u0635\u0644 \u0645\u0639 \u0627\u0644\u0639\u0645\u064A\u0644 \u0639\u0646\u062F \u062A\u0648\u0641\u0631 \u0627\u0644\u0635\u0646\u0641.",
  confirm_alternative_decision: "\u0645\u062A\u0627\u0628\u0639\u0629 \u0642\u0631\u0627\u0631 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0627\u0644\u0628\u062F\u064A\u0644 \u0627\u0644\u0645\u0642\u062A\u0631\u062D.",
  check_customer_decision: "\u0645\u062A\u0627\u0628\u0639\u0629 \u0642\u0631\u0627\u0631 \u0627\u0644\u0639\u0645\u064A\u0644.",
  follow_up_with_value_or_allowed_offer: "\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0639\u062A\u0631\u0627\u0636 \u0627\u0644\u0633\u0639\u0631 \u0628\u0642\u064A\u0645\u0629 \u0623\u0648 \u0639\u0631\u0636 \u0645\u0633\u0645\u0648\u062D.",
  request_missing_prescription_details: "\u0637\u0644\u0628 \u0628\u064A\u0627\u0646\u0627\u062A/\u0635\u0648\u0631\u0629 \u0627\u0644\u0631\u0648\u0634\u062A\u0629 \u0627\u0644\u0646\u0627\u0642\u0635\u0629.",
  resolve_delivery_status: "\u062D\u0644 \u0645\u0634\u0643\u0644\u0629 \u0627\u0644\u062A\u0648\u0635\u064A\u0644 \u0648\u062A\u0623\u0643\u064A\u062F\u0647\u0627 \u0645\u0639 \u0627\u0644\u0639\u0645\u064A\u0644.",
  contact_customer_at_requested_time: "\u0627\u0644\u062A\u0648\u0627\u0635\u0644 \u0645\u0639 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0627\u0644\u0648\u0642\u062A \u0627\u0644\u0630\u064A \u0637\u0644\u0628\u0647.",
  send_single_recovery_followup: "\u0631\u0633\u0627\u0644\u0629 \u0645\u062A\u0627\u0628\u0639\u0629 \u0648\u0627\u062D\u062F\u0629 \u0644\u0627\u0633\u062A\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u064A\u0644."
};
var STATE_LABEL = {
  action_required_pharmacy: "\u0645\u0637\u0644\u0648\u0628 \u0625\u062C\u0631\u0627\u0621 \u0645\u0646 \u0627\u0644\u0635\u064A\u062F\u0644\u064A\u0629",
  awaiting_customer: "\u0641\u064A \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0639\u0645\u064A\u0644",
  awaiting_stock: "\u0641\u064A \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0648\u0641\u0631 \u0627\u0644\u0635\u0646\u0641",
  awaiting_delivery: "\u0641\u064A \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u062A\u0648\u0635\u064A\u0644",
  awaiting_invoice: "\u0641\u064A \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629",
  closed: "\u0645\u063A\u0644\u0642\u0629",
  open_unknown: "\u0645\u0641\u062A\u0648\u062D\u0629"
};
function projectSingleCase(fact) {
  const view = fact.view;
  const disposition = view.operationalDisposition;
  const outcome = view.sale.outcome;
  const requested = view.need.products.some((p) => p.roles.includes("requested"));
  const orderIntent = requested || outcome === "order_confirmed_unproven" || outcome === "customer_confirmed_unproven" || outcome === "sale_proven";
  const commercial = view.lostOpportunity.state !== "no_commercial_opportunity" && outcome !== "information_only";
  let caseState;
  switch (disposition.state) {
    case "action_required_pharmacy":
    case "awaiting_stock":
      caseState = "awaiting_pharmacy";
      break;
    case "awaiting_customer":
      caseState = "awaiting_customer";
      break;
    case "awaiting_delivery":
    case "awaiting_invoice":
      caseState = view.sale.customerConfirmed || outcome === "order_confirmed_unproven" || outcome === "sale_proven" ? "confirmed_order" : "awaiting_pharmacy";
      break;
    case "closed":
      caseState = "closed";
      break;
    default:
      caseState = "open";
  }
  let proposedOutcome;
  if (disposition.state === "action_required_pharmacy" || disposition.state === "awaiting_stock") proposedOutcome = "awaiting_pharmacy";
  else if (disposition.state === "awaiting_customer") proposedOutcome = "awaiting_customer";
  else if (disposition.state === "awaiting_delivery") proposedOutcome = "followup_needed";
  else if (disposition.state === "awaiting_invoice" || disposition.commercialState === "closed_order_unproven") proposedOutcome = "order_confirmed_waiting_invoice";
  else if (disposition.state === "open_unknown") proposedOutcome = "open";
  const need = view.need.primaryNeed ? `\u0627\u0644\u0627\u062D\u062A\u064A\u0627\u062C: ${view.need.primaryNeed}` : null;
  const values = {
    order_intent: orderIntent,
    commercial_opportunity: commercial,
    case_state: caseState,
    outcome_confidence: Math.round((disposition.confidence.score || 0) * 100),
    next_action: disposition.nextBestAction ? NEXT_ACTION_LABEL[disposition.nextBestAction] : null,
    summary: [need, `\u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u062A\u0634\u063A\u064A\u0644\u064A\u0629: ${STATE_LABEL[disposition.state]}`].filter(Boolean).join(" \xB7 "),
    _state: disposition.state,
    _nba: disposition.nextBestAction
  };
  if (orderIntent) values.case_type = "order";
  if (proposedOutcome) values.proposed_outcome = proposedOutcome;
  return values;
}
function aggregateV22Projection(facts) {
  if (!facts.length) return { status: "skipped", reason: "no_active_sales_intelligence_case" };
  if (facts.some((fact) => !fact.view?.operationalDisposition)) {
    return { status: "skipped", reason: "incomplete_canonical_analyses" };
  }
  const sorted = facts.slice().sort((a, b) => a.salesCaseId.localeCompare(b.salesCaseId));
  const projected = sorted.map(projectSingleCase);
  const canonicalReviewRequired = sorted.some((fact) => fact.view.review?.required === true);
  const evidenceMessageIds = [...new Set(sorted.flatMap((f) => f.view.operationalDisposition.evidenceMessageIds))];
  const reasonCodes = [...new Set(sorted.flatMap((f) => f.view.operationalDisposition.reasonCodes))];
  const confidence3 = Math.min(...sorted.map((f) => f.view.operationalDisposition.confidence.score || 0));
  if (projected.length === 1) {
    const { _state, _nba, ...values } = projected[0];
    return { status: "ok", values: { ...values, needs_human_review: canonicalReviewRequired }, reasonCodes, evidenceMessageIds, confidence: confidence3, mode: "direct" };
  }
  const states = new Set(projected.map((p) => p._state));
  const openStates = [...states].filter((s) => s !== "closed");
  const orderIntent = projected.some((p) => p.order_intent === true);
  const commercial = projected.some((p) => p.commercial_opportunity === true);
  const base = {
    order_intent: orderIntent,
    commercial_opportunity: commercial,
    ...orderIntent ? { case_type: "order" } : {},
    outcome_confidence: Math.round(confidence3 * 100)
  };
  if (openStates.length <= 1) {
    const leader = projected.find((p) => p._state === (openStates[0] ?? "closed"));
    const { _state, _nba, ...values } = leader;
    return {
      status: "ok",
      values: { ...values, ...base, needs_human_review: canonicalReviewRequired },
      reasonCodes: [...reasonCodes, "v22_projection.aggregate_agreeing_cases"],
      evidenceMessageIds,
      confidence: confidence3,
      mode: "aggregate"
    };
  }
  const actions = [...new Set(projected.map((p) => p.next_action).filter(Boolean))];
  return {
    status: "ok",
    values: {
      ...base,
      case_state: "open",
      proposed_outcome: "followup_needed",
      next_action: actions.join(" / ") || null,
      summary: `\u062D\u0627\u0644\u0627\u062A \u0645\u062A\u0639\u062F\u062F\u0629 \u0628\u062D\u0627\u0644\u0627\u062A \u062A\u0634\u063A\u064A\u0644\u064A\u0629 \u0645\u062E\u062A\u0644\u0641\u0629: ${openStates.map((s) => STATE_LABEL[s]).join("\u060C ")}`,
      needs_human_review: true
    },
    reasonCodes: [...reasonCodes, "v22_projection.mixed_operational_states"],
    evidenceMessageIds,
    confidence: confidence3,
    mode: "mixed"
  };
}
function same(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
function decideV22Projection(row, facts, nowIso) {
  const aggregate = aggregateV22Projection(facts);
  if (aggregate.status === "skipped") {
    return { v22CaseId: row.id, status: "skipped", reason: aggregate.reason, patch: null };
  }
  const caseJson = row.case_json && typeof row.case_json === "object" ? row.case_json : {};
  const previous = caseJson.canonicalSemanticProjection || null;
  const preliminary = previous?.preliminary ?? Object.fromEntries(V22_PROJECTED_COLUMNS.map((column) => [column, row[column] ?? null]));
  const guards = [];
  const values = { ...aggregate.values };
  if (row.needs_human_review === true || Number(row.media_missing) > 0 || caseJson.requiresHumanApproval === true) {
    values.needs_human_review = true;
    guards.push("v22_projection.review_clearance_requires_explicit_command");
  }
  if (String(caseJson.canonicalSaleProof?.state || "") === "proven") {
    delete values.proposed_outcome;
    delete values.outcome_confidence;
    guards.push("v22_projection.sale_proof_owned_by_proof_writer");
  }
  if (row.confirmed_outcome) {
    delete values.proposed_outcome;
    delete values.case_state;
    guards.push("v22_projection.human_confirmed_outcome_outranks");
  }
  const columnPatch = {};
  for (const [column, value] of Object.entries(values)) {
    if (!same(row[column], value)) columnPatch[column] = value;
  }
  const sorted = facts.slice().sort((a, b) => a.salesCaseId.localeCompare(b.salesCaseId));
  const projectionCore = {
    source: "sales_intelligence",
    version: V22_SEMANTIC_PROJECTION_VERSION,
    mode: aggregate.mode,
    salesCaseIds: sorted.map((f) => f.salesCaseId),
    analysisIds: sorted.map((f) => f.analysisId),
    pipelineVersions: [...new Set(sorted.map((f) => f.pipelineVersion))],
    reasonCodes: [...aggregate.reasonCodes, ...guards],
    evidenceMessageIds: aggregate.evidenceMessageIds,
    confidence: aggregate.confidence,
    projectedValues: values,
    preliminary
  };
  const previousCore = previous ? { ...previous } : null;
  if (previousCore) delete previousCore.projectedAt;
  if (!Object.keys(columnPatch).length && same(previousCore, projectionCore)) {
    return { v22CaseId: row.id, status: "unchanged", reason: null, patch: null };
  }
  return {
    v22CaseId: row.id,
    status: "projected",
    reason: null,
    patch: {
      ...columnPatch,
      case_json: { ...caseJson, canonicalSemanticProjection: { ...projectionCore, projectedAt: nowIso } }
    }
  };
}
function v22EnvelopeValue(row, column) {
  const preliminary = row.case_json?.canonicalSemanticProjection?.preliminary;
  return preliminary && Object.prototype.hasOwnProperty.call(preliminary, column) ? preliminary[column] : row[column];
}
var V22_CHUNK = 40;
async function projectCanonicalSemanticsToV22(service, v22CaseIds, nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
  const ids = [...new Set(v22CaseIds.filter(Boolean))];
  const out = [];
  for (let index = 0; index < ids.length; index += V22_CHUNK) {
    const chunk = ids.slice(index, index + V22_CHUNK);
    try {
      const { data: cases, error: caseError } = await service.from("sales_intelligence_cases").select("case_id,source_case_id_v22").in("source_case_id_v22", chunk).eq("is_active", true).limit(500);
      if (caseError) throw caseError;
      const salesCaseIds = (cases || []).map((row) => String(row.case_id));
      const factsByV22 = /* @__PURE__ */ new Map();
      if (salesCaseIds.length) {
        const { data: analyses, error: analysisError } = await service.from("sales_intelligence_case_analyses").select("analysis_id,case_id,pipeline_version,case_intelligence:evidence_snapshot->caseIntelligence").in("case_id", salesCaseIds).eq("is_current", true).limit(500);
        if (analysisError) throw analysisError;
        const v22ByCase = new Map((cases || []).map((row) => [String(row.case_id), String(row.source_case_id_v22)]));
        for (const row of analyses || []) {
          const v22Id = v22ByCase.get(String(row.case_id));
          if (!v22Id) continue;
          const list = factsByV22.get(v22Id) || [];
          list.push({
            salesCaseId: String(row.case_id),
            analysisId: String(row.analysis_id),
            pipelineVersion: String(row.pipeline_version || ""),
            view: row.case_intelligence
          });
          factsByV22.set(v22Id, list);
        }
      }
      for (const v22Id of chunk) {
        out.push(await projectOne(service, v22Id, factsByV22.get(v22Id) || [], nowIso));
      }
    } catch (error) {
      for (const v22Id of chunk) {
        out.push({ v22CaseId: v22Id, status: "skipped", reason: "projection_lookup_failed", patch: null, error: errorText2(error) });
      }
    }
  }
  return out;
}
var ROW_COLUMNS = ["id", "case_json", "confirmed_outcome", "updated_at", "media_missing", ...V22_PROJECTED_COLUMNS].join(",");
async function projectOne(service, v22Id, facts, nowIso) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data: row, error } = await service.from("whatsapp_customer_cases_v22").select(ROW_COLUMNS).eq("id", v22Id).maybeSingle();
    if (error) return { v22CaseId: v22Id, status: "skipped", reason: "v22_lookup_failed", patch: null, error: errorText2(error) };
    if (!row) return { v22CaseId: v22Id, status: "skipped", reason: "v22_case_not_found", patch: null };
    const decision = decideV22Projection(row, facts, nowIso);
    if (decision.status !== "projected") return decision;
    const { data: updated, error: updateError } = await service.from("whatsapp_customer_cases_v22").update({ ...decision.patch, updated_at: nowIso }).eq("id", v22Id).eq("updated_at", row.updated_at).select("id");
    if (updateError) return { ...decision, status: "skipped", reason: "v22_update_failed", error: errorText2(updateError) };
    if ((updated || []).length) return decision;
  }
  return { v22CaseId: v22Id, status: "skipped", reason: "concurrent_update_retry_exhausted", patch: null };
}
function errorText2(error) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return String(error);
}

// src/lib/salesIntelligence/refresh/canonicalRefreshService.ts
var CASE_SET_RECONCILE_RPC = "sales_intelligence_reconcile_case_set_v2";
var CANONICAL_PROOF_WRITER_RPC = "dawaa_reconcile_sales_intelligence_case_v22_v1";
var CANONICAL_REFRESH_SOURCE_COLUMNS = [
  ...REVIEW_SOURCE_BATCH_INPUT_COLUMNS,
  "source_filename",
  "conversation_ended_at",
  "message_count",
  "created_at",
  "review_status",
  "deleted_at"
].join(",");
var PROOF_ACCEPTED_STATUSES = /* @__PURE__ */ new Set(["reconciled", "already_reconciled"]);
function proofAcceptedCaseIds(rows) {
  return new Set(
    rows.filter((row) => {
      if (row.ok !== true || !PROOF_ACCEPTED_STATUSES.has(String(row.status))) return false;
      if (typeof row.caseId !== "string" || row.caseId.trim() === "") return false;
      if (typeof row.salesCaseId !== "string" || row.salesCaseId.trim() === "") return false;
      if (row.salesCaseId !== row.caseId) return false;
      const owner = row.ownerSalesCaseId;
      return owner === void 0 || owner === null || owner === row.caseId;
    }).map((row) => row.caseId)
  );
}
function toBlocked(decision) {
  return {
    sourceId: decision.sourceId,
    error: decision.code,
    reason: decision.reason,
    v22CaseIds: decision.v22CaseIds,
    supersedingSourceIds: decision.supersedingSourceIds
  };
}
var V22_ANALYSIS_CONTEXT_CHUNK = 40;
var PAYMENT_CONTINUATION_MAX_GAP_MS = 24 * 60 * 60 * 1e3;
function sourceTime(value) {
  const parsed = value ? Date.parse(String(value)) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}
function buildCanonicalAnalysisConversations(admitted, v22CaseIdBySource, v22ContextByCaseId) {
  const groups = /* @__PURE__ */ new Map();
  for (const source of admitted) {
    const sourceId = String(source.id || "");
    const caseId = v22CaseIdBySource.get(sourceId) || "";
    const context = v22ContextByCaseId.get(caseId);
    const fileName = String(source.source_filename || "");
    if (!sourceId || !caseId || !context?.journeyId || !context.customerId || !fileName) continue;
    const key = `${fileName}|${context.journeyId}|${context.customerId}`;
    const members = groups.get(key) || [];
    members.push({ source, sourceId, context });
    groups.set(key, members);
  }
  const followersByAnchor = /* @__PURE__ */ new Map();
  const mergedFollowers = /* @__PURE__ */ new Set();
  for (const members of groups.values()) {
    const anchors = members.filter(
      (member) => member.context.caseType === "order" && (member.context.orderIntent || member.context.orderConfirmed)
    );
    if (anchors.length !== 1) continue;
    const anchor = anchors[0];
    const anchorEnd = sourceTime(anchor.source.conversation_ended_at);
    if (anchorEnd === null) continue;
    const paymentFollowers = members.filter((member) => {
      if (member.sourceId === anchor.sourceId || member.context.caseType !== "followup") return false;
      if (!hasPaymentSettlementHandoffText(String(member.source.raw_text || ""))) return false;
      const followerStart = sourceTime(member.source.conversation_started_at);
      if (followerStart === null || followerStart < anchorEnd) return false;
      return followerStart - anchorEnd <= PAYMENT_CONTINUATION_MAX_GAP_MS;
    });
    if (!paymentFollowers.length) continue;
    followersByAnchor.set(anchor.sourceId, new Set(paymentFollowers.map((row) => row.sourceId)));
    for (const follower of paymentFollowers) mergedFollowers.add(follower.sourceId);
  }
  const conversations = [];
  for (const source of admitted) {
    const sourceId = String(source.id || "");
    if (mergedFollowers.has(sourceId)) continue;
    const followerIds = followersByAnchor.get(sourceId);
    let analysisSource = source;
    if (followerIds?.size) {
      const parts = admitted.filter((row) => String(row.id || "") === sourceId || followerIds.has(String(row.id || ""))).sort(
        (a, b) => (sourceTime(a.conversation_started_at) ?? 0) - (sourceTime(b.conversation_started_at) ?? 0)
      );
      analysisSource = {
        ...source,
        raw_text: parts.map((row) => String(row.raw_text || "").trim()).filter(Boolean).join(String.fromCharCode(10))
      };
    }
    conversations.push(
      reviewSourceRowToBatchConversation({
        ...analysisSource,
        source_case_id_v22: v22CaseIdBySource.get(sourceId) || null
      })
    );
  }
  return conversations;
}
async function loadV22AnalysisContexts(service, caseIds) {
  const out = /* @__PURE__ */ new Map();
  const ids = Array.from(new Set(caseIds.map(String).filter(Boolean)));
  for (let index = 0; index < ids.length; index += V22_ANALYSIS_CONTEXT_CHUNK) {
    const { data, error } = await service.from("whatsapp_customer_cases_v22").select("id,journey_id,customer_id,case_type,order_intent,order_confirmed,case_json").in("id", ids.slice(index, index + V22_ANALYSIS_CONTEXT_CHUNK));
    if (error) throw new Error(`canonical_refresh_v22_context_lookup_failed: ${error.message}`);
    for (const row of data || []) {
      out.set(String(row.id), {
        id: String(row.id),
        journeyId: row.journey_id ? String(row.journey_id) : null,
        customerId: row.customer_id ? String(row.customer_id) : null,
        // Envelope (preliminary) values only: once SI projected its meaning onto these columns, the
        // preliminary snapshot is read instead, so SI never consumes its own output (no feedback loop).
        caseType: v22EnvelopeValue(row, "case_type") ? String(v22EnvelopeValue(row, "case_type")) : null,
        orderIntent: Boolean(v22EnvelopeValue(row, "order_intent")),
        orderConfirmed: Boolean(row.order_confirmed)
      });
    }
  }
  return out;
}
async function runCanonicalSalesIntelligenceRefresh(service, input) {
  const sources = input.sources.filter(
    (row) => typeof row.raw_text === "string" && String(row.raw_text).trim().length > 0
  );
  const empty = {
    dryRun: input.dryRun,
    batch: null,
    persistenceFailures: [],
    caseSetReconciliation: [],
    canonicalReconciliation: [],
    actionReconciliation: { reconciledActions: 0 },
    complaintEnrichment: { enrichedComplaintActions: 0 },
    operationalProjection: {
      followups: { inserted: 0, existing: 0, skipped: 0 },
      customerRequests: { inserted: 0, existing: 0, skipped: 0 },
      complaints: { inserted: 0, existing: 0, skipped: 0 },
      errors: []
    },
    semanticProjection: [],
    conversationEvaluations: []
  };
  const gateContext = await loadCanonicalSourceGateContext(service, sources);
  const decisions = sources.map(
    (source) => evaluateCanonicalSourceGate(source, gateContext)
  );
  const blockedSources = decisions.filter(
    (decision) => !decision.allowed
  ).map(toBlocked);
  const v22CaseIdBySource = new Map(
    decisions.filter(
      (decision) => decision.allowed
    ).map((decision) => [decision.sourceId, decision.v22CaseId])
  );
  const admitted = sources.filter((source) => v22CaseIdBySource.has(String(source.id || "")));
  const admittedSourceIds = admitted.map((source) => String(source.id));
  if (!admitted.length)
    return { ...empty, status: "nothing_admitted", admittedSourceIds, blockedSources };
  const v22ContextByCaseId = await loadV22AnalysisContexts(
    service,
    Array.from(new Set(v22CaseIdBySource.values()))
  );
  const conversations = buildCanonicalAnalysisConversations(
    admitted,
    v22CaseIdBySource,
    v22ContextByCaseId
  );
  const batch = await runBatchPersistence(service, {
    conversations,
    dryRun: input.dryRun,
    deferPublication: true,
    applyManagerProductIdentityReviews: true
  });
  if (input.dryRun) return { ...empty, status: "ok", admittedSourceIds, blockedSources, batch };
  const deletedCaseIds = await loadDeletedCaseIds(
    service,
    batch.caseAnalyses.map((row) => String(row.caseId))
  );
  const caseAnalyses = batch.caseAnalyses.filter((row) => !deletedCaseIds.has(String(row.caseId)));
  const skippedDeletedCaseIds = Array.from(deletedCaseIds).sort();
  const outcomes = (batch.caseOutcomes || []).filter((row) => !deletedCaseIds.has(row.caseId));
  const persistenceFailures = outcomes.filter((row) => !row.success).map((row) => ({ caseId: row.caseId, error: row.error }));
  const caseSetReconciliation = [];
  const followupPublications = [];
  const hasIndependentInput = (sourceId) => conversations.some((row) => row.conversationId === sourceId);
  const publicationOrder = [
    ...admitted.filter((row) => hasIndependentInput(String(row.id))),
    ...admitted.filter((row) => !hasIndependentInput(String(row.id)))
  ];
  for (const source of publicationOrder) {
    const sourceId = String(source.id || "");
    const activeCaseIds = caseAnalyses.filter((row) => String(row.conversationId || "") === sourceId).map((row) => String(row.caseId));
    const assemblyPending = !hasIndependentInput(sourceId) && (caseAnalyses.some((row) => !outcomes.some((outcome) => outcome.caseId === row.caseId && outcome.success)) || caseSetReconciliation.some((row) => !row.ok));
    const sourceOutcomes = outcomes.filter((row) => activeCaseIds.includes(row.caseId));
    if (assemblyPending || activeCaseIds.some((id) => !sourceOutcomes.some((row) => row.caseId === id && row.success && row.analysis?.analysisId))) {
      caseSetReconciliation.push({
        sourceId,
        ok: false,
        status: assemblyPending ? "dependency_pending_retry" : "persistence_failed_pending_retry",
        activeCaseIds,
        retiredCaseIds: [],
        reactivatedCaseIds: [],
        error: "source_case_set_incomplete"
      });
      continue;
    }
    let data = null;
    let error = null;
    try {
      ({ data, error } = await service.rpc(CASE_SET_RECONCILE_RPC, {
        p_conversation_id: sourceId,
        p_active_case_ids: activeCaseIds,
        p_analysis_ids: Object.fromEntries(sourceOutcomes.map((row) => [row.caseId, row.analysis.analysisId]))
      }));
    } catch (caught) {
      error = { message: caught instanceof Error ? caught.message : String(caught) };
    }
    const payload = data && typeof data === "object" ? data : null;
    if (!error && payload?.ok === true && payload?.status === "reconciled") {
      followupPublications.push({
        sourceId,
        analysisIds: Object.fromEntries(sourceOutcomes.map((row) => [row.caseId, row.analysis.analysisId]))
      });
    }
    caseSetReconciliation.push({
      sourceId,
      ok: !error && payload?.ok === true && payload?.status === "reconciled",
      status: error ? "rpc_error" : String(payload?.status || "empty_reconcile_result"),
      activeCaseIds,
      retiredCaseIds: Array.isArray(payload?.retiredCaseIds) ? payload.retiredCaseIds.map(String) : [],
      reactivatedCaseIds: Array.isArray(payload?.reactivatedCaseIds) ? payload.reactivatedCaseIds.map(String) : [],
      error: error?.message ?? null
    });
  }
  const reconciledSources = new Set(caseSetReconciliation.filter((row) => row.ok).map((row) => row.sourceId));
  const lifecycleStatus = persistenceFailures.length || caseSetReconciliation.some((row) => row.status === "persistence_failed_pending_retry") ? "persistence_partial_failure" : caseSetReconciliation.some((row) => !row.ok) ? "case_set_reconciliation_failure" : "ok";
  const persisted = new Set(outcomes.filter((row) => row.success).map((row) => row.caseId));
  const reconcileCandidates = caseAnalyses.filter((row) => persisted.has(row.caseId) && reconciledSources.has(String(row.conversationId)));
  const canonicalReconciliation = [];
  for (const analysis of reconcileCandidates) {
    const { data, error } = await service.rpc(CANONICAL_PROOF_WRITER_RPC, {
      p_sales_case_id: analysis.caseId
    });
    canonicalReconciliation.push({
      caseId: analysis.caseId,
      ...error ? { ok: false, status: "rpc_error", error: error.message } : data || { ok: false, status: "empty_reconcile_result" }
    });
  }
  if (canonicalReconciliation.some((row) => row.status === "rpc_error")) {
    return {
      ...empty,
      status: lifecycleStatus === "ok" ? "proof_bridge_transport_failure" : lifecycleStatus,
      persistenceFailures,
      admittedSourceIds,
      blockedSources,
      skippedDeletedCaseIds,
      batch,
      caseSetReconciliation,
      canonicalReconciliation
    };
  }
  const touchedV22 = Array.from(
    new Set(
      reconcileCandidates.map((row) => String(row.conversationCase?.sourceCaseIdV22 || v22CaseIdBySource.get(String(row.conversationId || "")) || "")).filter(Boolean)
    )
  );
  const semanticProjection = (await projectCanonicalSemanticsToV22(service, touchedV22)).map((row) => ({
    v22CaseId: row.v22CaseId,
    status: row.status,
    reason: row.reason,
    ...row.error ? { error: row.error } : {}
  }));
  const projectionSources = admitted.map((source) => ({
    id: String(source.id || ""),
    raw_text: typeof source.raw_text === "string" ? source.raw_text : null,
    customer_name: source.customer_name ? String(source.customer_name) : null,
    customer_code: source.customer_code ? String(source.customer_code) : null,
    staff_id: source.staff_id ? String(source.staff_id) : null
  }));
  const projectionErrors = [];
  let followupProjection = { inserted: 0, existing: 0, skipped: 0, updated: 0, withdrawn: 0 };
  let customerRequestProjection = { inserted: 0, existing: 0, skipped: 0 };
  let complaintProjection = { inserted: 0, existing: 0, skipped: 0 };
  try {
    const result = await projectCanonicalFollowupsToActions(
      service,
      reconcileCandidates,
      projectionSources,
      followupPublications
    );
    followupProjection = {
      inserted: result.inserted,
      existing: result.existing,
      skipped: result.skipped.length,
      updated: result.updated,
      withdrawn: result.withdrawn
    };
  } catch (error) {
    projectionErrors.push(
      `canonical_followup_projection_failed: ${errorText(error)}`
    );
  }
  try {
    const result = await projectCanonicalCustomerRequestsToActions(
      service,
      reconcileCandidates,
      projectionSources
    );
    customerRequestProjection = {
      inserted: result.inserted,
      existing: result.existing,
      skipped: result.skipped.length
    };
  } catch (error) {
    projectionErrors.push(
      `canonical_customer_request_projection_failed: ${errorText(error)}`
    );
  }
  try {
    const result = await projectCanonicalComplaintsToActions(
      service,
      reconcileCandidates,
      projectionSources
    );
    complaintProjection = {
      inserted: result.inserted,
      existing: result.existing,
      skipped: result.skipped.length
    };
  } catch (error) {
    projectionErrors.push(
      `canonical_complaint_projection_failed: ${errorText(error)}`
    );
  }
  const operationalProjection = {
    followups: followupProjection,
    customerRequests: customerRequestProjection,
    complaints: complaintProjection,
    errors: projectionErrors
  };
  const conversationEvaluations = [];
  for (const analysis of reconcileCandidates) {
    const view = analysis.caseIntelligence;
    const sourceId = String(analysis.conversationId || "");
    if (!view) {
      conversationEvaluations.push({
        caseId: analysis.caseId,
        sourceId,
        status: "skipped_missing_case_intelligence",
        reviewId: null,
        finalScore: null,
        evidenceCoveragePercent: null,
        automaticReliabilityPercent: null,
        warning: null,
        error: null
      });
      continue;
    }
    let systemEvidence = null;
    let warning = null;
    try {
      systemEvidence = await loadConversationEvaluationSystemEvidenceWithClient(service, view);
    } catch (error) {
      warning = `system_evidence_unavailable: ${errorText(error)}`;
    }
    const evaluation = analyzeConversationEvaluation(view, systemEvidence);
    try {
      const persistedReview = await persistAutomaticCaseConversationReviewWithClient(service, {
        sourceId,
        view,
        evaluation
      });
      conversationEvaluations.push({
        caseId: analysis.caseId,
        sourceId,
        status: persistedReview.status,
        reviewId: persistedReview.reviewId,
        finalScore: persistedReview.finalScore,
        evidenceCoveragePercent: evaluation.summary.evidenceCoveragePercent,
        automaticReliabilityPercent: evaluation.summary.automaticReliabilityPercent,
        warning,
        error: persistedReview.error
      });
    } catch (error) {
      conversationEvaluations.push({
        caseId: analysis.caseId,
        sourceId,
        status: "failed",
        reviewId: null,
        finalScore: evaluation.summary.autoScore,
        evidenceCoveragePercent: evaluation.summary.evidenceCoveragePercent,
        automaticReliabilityPercent: evaluation.summary.automaticReliabilityPercent,
        warning,
        error: errorText(error)
      });
    }
  }
  const reconciledCaseIds = proofAcceptedCaseIds(canonicalReconciliation);
  let reconciledActions = 0;
  let enrichedComplaintActions = 0;
  for (const source of admitted) {
    const sourceId = String(source.id);
    const sourceAnalyses = reconcileCandidates.filter((row) => row.conversationId === sourceId);
    const provenAnalyses = sourceAnalyses.filter((row) => reconciledCaseIds.has(row.caseId));
    if (provenAnalyses.length) {
      reconciledActions += (await reconcileSoldCustomerRequestActions(service, sourceId, provenAnalyses)).reconciledActions;
    }
    enrichedComplaintActions += (await enrichComplaintFollowupContext(service, source, sourceAnalyses)).enrichedComplaintActions;
  }
  return {
    ...empty,
    status: lifecycleStatus,
    persistenceFailures,
    admittedSourceIds,
    blockedSources,
    skippedDeletedCaseIds,
    batch,
    caseSetReconciliation,
    canonicalReconciliation,
    actionReconciliation: { reconciledActions },
    complaintEnrichment: { enrichedComplaintActions },
    operationalProjection,
    semanticProjection,
    conversationEvaluations
  };
}
var DELETED_CASE_LOOKUP_CHUNK = 200;
async function loadDeletedCaseIds(service, caseIds) {
  const unique2 = Array.from(new Set(caseIds.filter(Boolean)));
  const deleted = /* @__PURE__ */ new Set();
  for (let index = 0; index < unique2.length; index += DELETED_CASE_LOOKUP_CHUNK) {
    const { data, error } = await service.from("sales_intelligence_cases").select("case_id").in("case_id", unique2.slice(index, index + DELETED_CASE_LOOKUP_CHUNK)).not("deleted_at", "is", null);
    if (error) throw new Error(`deleted_case_lookup_failed: ${error.message}`);
    for (const row of data || []) deleted.add(String(row.case_id));
  }
  return deleted;
}
async function reconcileSoldCustomerRequestActions(service, sourceId, caseAnalyses) {
  const { data: actions, error: actionsError } = await service.from("whatsapp_conversation_actions").select(
    "id,action_key,action_type,status,work_status,product_id,product_code,product_name,quantity,payload,confidence,evidence"
  ).eq("source_id", sourceId).eq("action_type", "customer_request").in("status", ["proposed", "ready", "created"]);
  if (actionsError) throw actionsError;
  if (!actions?.length) return { reconciledActions: 0 };
  let reconciledActions = 0;
  const reconciledIds = /* @__PURE__ */ new Set();
  const caseScopes = caseMessageScopes(caseAnalyses);
  const actionCaseId = new Map(
    actions.map((action) => [String(action.id), actionCaseIdFor(action, caseScopes)])
  );
  for (const analysis of caseAnalyses) {
    const attribution = analysis?.attribution;
    const match = analysis?.basketInvoiceMatch;
    const invoiceId2 = String(attribution?.selectedInvoiceId || "").trim();
    const invoiceNumber2 = String(attribution?.selectedInvoiceNumber || "").trim();
    const attributionLevel = String(attribution?.attributionLevel || "");
    const contradictions = Array.isArray(attribution?.contradictions) ? attribution.contradictions : [];
    if (!invoiceId2 || !invoiceNumber2) continue;
    if (attributionLevel !== "proven") continue;
    if (contradictions.length > 0) continue;
    if (match?.itemMatch !== "exact" || match?.itemEvidenceReady !== true) continue;
    const { data: invoiceItems, error: invoiceItemsError } = await service.from("sales_invoice_items_v21").select("invoice_id,invoice_number,product_id,product_code,product_name,quantity,line_total").eq("invoice_id", invoiceId2);
    if (invoiceItemsError) throw invoiceItemsError;
    if (!invoiceItems?.length) continue;
    const invoiceValue = invoiceItems.reduce(
      (sum, row) => sum + (Number(row.line_total) || 0),
      0
    );
    for (const action of actions) {
      if (reconciledIds.has(String(action.id))) continue;
      if (!action.product_id) continue;
      if (actionCaseId.get(String(action.id)) !== analysis.caseId) continue;
      const matchingLines = invoiceItems.filter(
        (row) => String(row.product_id || "") === String(action.product_id)
      );
      if (!matchingLines.length) continue;
      const soldQuantity = matchingLines.reduce(
        (sum, row) => sum + (Number(row.quantity) || 0),
        0
      );
      const primaryLine = matchingLines[0];
      const requestPrefix = String(action.action_key || "").match(/^(request:\d+:)/)?.[1] || null;
      const relatedActions = actions.filter((candidate) => {
        if (reconciledIds.has(String(candidate.id))) return false;
        if (String(candidate.id) === String(action.id)) return true;
        if (actionCaseId.get(String(candidate.id)) !== analysis.caseId) return false;
        if (!requestPrefix) return false;
        return String(candidate.action_key || "").startsWith(requestPrefix) && !candidate.product_id;
      });
      for (const related of relatedActions) {
        const nowIso = (/* @__PURE__ */ new Date()).toISOString();
        const payload = related.payload && typeof related.payload === "object" && !Array.isArray(related.payload) ? related.payload : {};
        const canonicalSale = {
          case_id: analysis.caseId,
          invoice_id: invoiceId2,
          invoice_number: invoiceNumber2,
          product_id: String(primaryLine.product_id || action.product_id || ""),
          product_code: String(primaryLine.product_code || action.product_code || ""),
          product_name: String(primaryLine.product_name || action.product_name || ""),
          sold_quantity: soldQuantity,
          invoice_value: invoiceValue,
          attribution_level: attributionLevel,
          item_match: match.itemMatch,
          verified_at: nowIso
        };
        const { error: updateError } = await service.from("whatsapp_conversation_actions").update({
          status: "dismissed",
          work_status: "completed",
          outcome: "sold",
          outcome_note: "\u062A\u0645 \u0625\u063A\u0644\u0627\u0642 \u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u062A\u0644\u0642\u0627\u0626\u064A\u064B\u0627 \u0628\u0639\u062F \u0625\u062B\u0628\u0627\u062A \u0627\u0644\u0628\u064A\u0639 \u0648\u0631\u0628\u0637\u0647 \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u0641\u0639\u0644\u064A\u0629.",
          completed_at: nowIso,
          // Execution owns target_table/target_id. Sale proof belongs in canonical_sale;
          // omitting target fields also preserves materialization that races this refresh.
          reason: "\u062A\u0645 \u0625\u062B\u0628\u0627\u062A \u0628\u064A\u0639 \u0627\u0644\u0637\u0644\u0628 \u0648\u0631\u0628\u0637\u0647 \u0628\u0641\u0627\u062A\u0648\u0631\u0629 \u0641\u0639\u0644\u064A\u0629\u061B \u0644\u0627 \u064A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629 \u0643\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u063A\u0644\u0642.",
          payload: { ...payload, canonical_sale: canonicalSale },
          updated_at: nowIso
        }).eq("id", related.id);
        if (updateError) throw updateError;
        reconciledIds.add(String(related.id));
        reconciledActions += 1;
      }
    }
  }
  return { reconciledActions };
}
function caseMessageScopes(caseAnalyses) {
  return caseAnalyses.map((analysis) => ({
    caseId: String(analysis?.caseId || ""),
    // The case's own message set is the persisted case view's interaction (segmentation output).
    messageIds: Array.isArray(analysis?.caseIntelligence?.interaction?.messageIds) ? analysis.caseIntelligence.interaction.messageIds.map(String) : []
  })).filter((scope) => scope.caseId);
}
function actionCaseIdFor(action, scopes) {
  const payload = action?.payload && typeof action.payload === "object" && !Array.isArray(action.payload) ? action.payload : {};
  return resolveActionCaseId(
    { payloadCaseId: payload.caseId ?? null, evidence: Array.isArray(action?.evidence) ? action.evidence : [] },
    scopes
  ).caseId;
}
async function enrichComplaintFollowupContext(service, source, caseAnalyses) {
  const sourceId = String(source.id || "");
  if (!sourceId) return { enrichedComplaintActions: 0 };
  const { data: actions, error: actionError } = await service.from("whatsapp_conversation_actions").select("id,status,action_type,payload,evidence").eq("source_id", sourceId).eq("action_type", "complaint_followup").in("status", ["proposed", "ready", "created"]);
  if (actionError) throw actionError;
  if (!actions?.length) return { enrichedComplaintActions: 0 };
  const scopes = caseMessageScopes(caseAnalyses);
  const invoiceByCase = /* @__PURE__ */ new Map();
  for (const analysis of caseAnalyses) {
    const attribution = analysis?.attribution;
    const level = String(attribution?.attributionLevel || "");
    const selected2 = String(attribution?.selectedInvoiceId || "").trim();
    if (analysis?.caseId && selected2 && ["proven", "strongly_inferred"].includes(level)) {
      invoiceByCase.set(String(analysis.caseId), { invoiceId: selected2, linkageBasis: `canonical_${level}` });
    }
  }
  if (!invoiceByCase.size) return { enrichedComplaintActions: 0 };
  const invoiceById = /* @__PURE__ */ new Map();
  let updated = 0;
  for (const action of actions) {
    const caseId = actionCaseIdFor(action, scopes);
    const link = caseId ? invoiceByCase.get(caseId) : void 0;
    if (!link) continue;
    if (!invoiceById.has(link.invoiceId)) {
      invoiceById.set(link.invoiceId, await readInvoiceRecordById(link.invoiceId, service));
    }
    const invoice = invoiceById.get(link.invoiceId);
    if (!invoice) continue;
    const existingPayload = action.payload && typeof action.payload === "object" && !Array.isArray(action.payload) ? action.payload : {};
    const deliveryContext = {
      invoice_id: String(invoice.id || ""),
      invoice_number: String(invoice.invoice_number || ""),
      invoice_datetime: invoice.invoice_datetime || null,
      branch: invoice.branch || null,
      delivery_staff: invoice.delivery_staff || null,
      sale_staff: invoice.staff_name || invoice.seller_name || null,
      linkage_basis: link.linkageBasis,
      case_id: caseId,
      review_required: true,
      responsibility_status: "context_only_not_fault_assignment",
      linked_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    const { error } = await service.from("whatsapp_conversation_actions").update({
      payload: { ...existingPayload, delivery_context: deliveryContext },
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    }).eq("id", action.id);
    if (error) throw error;
    updated += 1;
  }
  return { enrichedComplaintActions: updated };
}

// src/lib/salesIntelligence/refresh/storyProjectionRefresh.ts
var MAX_SOURCES = 50;
var MAX_STORIES = 20;
function storyErrorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return String(error);
}
async function refreshCustomerStoryProjectionsForSources(client, sourceIds) {
  const ids = Array.from(new Set(sourceIds.filter(Boolean))).slice(0, MAX_SOURCES);
  const result = { status: "skipped", storyIds: [], refreshed: 0, errors: [] };
  if (!ids.length) return result;
  try {
    const { data: links, error: linkError } = await client.from("whatsapp_customer_journey_sessions").select("journey_id").in("source_id", ids).limit(200);
    if (linkError) throw linkError;
    const journeyIds = Array.from(
      new Set((links || []).map((row) => String(row?.journey_id || "")).filter(Boolean))
    );
    if (!journeyIds.length) return result;
    const { data: journeys, error: journeyError } = await client.from("whatsapp_customer_journeys").select("story_id").in("id", journeyIds).limit(200);
    if (journeyError) throw journeyError;
    result.storyIds = Array.from(
      new Set((journeys || []).map((row) => String(row?.story_id || "")).filter(Boolean))
    ).slice(0, MAX_STORIES);
  } catch (error) {
    return { ...result, status: "failed", errors: [`story_lookup_failed: ${storyErrorMessage(error)}`] };
  }
  if (!result.storyIds.length) return result;
  for (const storyId of result.storyIds) {
    try {
      const { error } = await client.rpc("dawaa_refresh_whatsapp_customer_story_v16", { p_story_id: storyId });
      if (error) throw error;
      result.refreshed += 1;
    } catch (error) {
      result.errors.push(`${storyId}: ${storyErrorMessage(error)}`);
    }
  }
  result.status = !result.errors.length ? "refreshed" : result.refreshed > 0 ? "partial" : "failed";
  return result;
}

// src/lib/deployEnvironmentGuard.ts
var PRODUCTION_SUPABASE_PROJECT_REF = "jkjqeqkshllustwlzzbf";
var DELIVERY_SUPABASE_PROJECT_REF = "qlugjplnnkjzxcbhwopg";
var FORBIDDEN_OUTSIDE_PRODUCTION = {
  [PRODUCTION_SUPABASE_PROJECT_REF]: "the production project",
  [DELIVERY_SUPABASE_PROJECT_REF]: "the delivery project (dawaa-delivery-os)"
};
var CLIENT_PREFIXES = ["VITE_", "NEXT_PUBLIC_"];
var URL_VARS = ["VITE_SUPABASE_URL", "SUPABASE_URL"];
var KEY_VARS = ["VITE_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
function supabaseProjectRefFromUrl(value) {
  const match = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/i.exec(String(value || "").trim());
  return match ? match[1].toLowerCase() : null;
}
function isLoopbackUrl(value) {
  try {
    const parsed = new URL(String(value || "").trim());
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
function jwtPayload(value) {
  const parts = String(value || "").trim().split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base64 + "=".repeat((4 - base64.length % 4) % 4)));
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}
function supabaseProjectRefFromKey(value) {
  const ref3 = jwtPayload(value)?.ref;
  return typeof ref3 === "string" ? ref3.toLowerCase() : null;
}
function clientExposedSecrets(env) {
  return Object.keys(env).filter((name) => CLIENT_PREFIXES.some((prefix) => name.startsWith(prefix)) && env[name]).filter((name) => {
    const value = String(env[name]).trim();
    return /SERVICE_ROLE|SECRET/i.test(name) || value.startsWith("sb_secret_") || jwtPayload(value)?.role === "service_role";
  }).sort();
}
function environmentOf(env) {
  const vercel = String(env.VERCEL_ENV || "").trim().toLowerCase();
  const declared = String(env.DAWAA_DEPLOY_ENV || "").trim().toLowerCase();
  if (vercel === "development" && declared === "local")
    return { environment: "local", enforced: true };
  if (vercel === "production" || vercel === "preview" || vercel === "development")
    return { environment: vercel, enforced: true };
  if (declared === "production" || declared === "preview" || declared === "development" || declared === "local") {
    return { environment: declared, enforced: true };
  }
  return { environment: "local", enforced: false };
}
function evaluateDeployEnvironment(env) {
  const { environment, enforced } = environmentOf(env);
  const errors = [];
  const warnings = [];
  const projectRefs = {};
  for (const name of URL_VARS)
    if (env[name]) projectRefs[name] = supabaseProjectRefFromUrl(env[name]);
  for (const name of KEY_VARS)
    if (env[name]) projectRefs[name] = supabaseProjectRefFromKey(env[name]);
  const production = PRODUCTION_SUPABASE_PROJECT_REF;
  const pointsAtProduction = Object.entries(projectRefs).filter(([, ref3]) => ref3 === production).map(([name]) => name);
  for (const name of URL_VARS) {
    if (env[name] && String(env[name]).includes(production) && !pointsAtProduction.includes(name))
      pointsAtProduction.push(name);
  }
  for (const name of clientExposedSecrets(env))
    errors.push(`${name} is readable by the browser bundle and holds a service-role or secret key`);
  if (environment === "production") {
    if (!env.VITE_SUPABASE_URL) warnings.push("VITE_SUPABASE_URL is not set for production");
    for (const [name, ref3] of Object.entries(projectRefs)) {
      if (ref3 && ref3 !== production)
        warnings.push(`${name} points to project ${ref3}, not the production project`);
    }
  } else if (environment === "preview" || environment === "development") {
    const approvedSha = String(env.DAWAA_APPROVED_PRODUCTION_PREVIEW_SHA || "").trim();
    const productionReview = environment === "preview" && /^[a-f0-9]{40}$/.test(approvedSha) && approvedSha === env.VERCEL_GIT_COMMIT_SHA;
    const expected = String(productionReview ? production : env.DAWAA_STAGING_SUPABASE_REF || "").trim().toLowerCase();
    if (!env.VITE_SUPABASE_URL)
      errors.push("VITE_SUPABASE_URL is missing: a preview must use the staging Supabase project");
    if (!env.VITE_SUPABASE_ANON_KEY)
      errors.push(
        "VITE_SUPABASE_ANON_KEY is missing: a preview must use the staging Supabase project"
      );
    if (!expected)
      errors.push(
        "DAWAA_STAGING_SUPABASE_REF is missing: declare the staging project ref this preview must use"
      );
    if (productionReview) warnings.push(`Explicitly approved Preview ${approvedSha} uses Production data; normal application authorization remains required`);
    if (!productionReview && FORBIDDEN_OUTSIDE_PRODUCTION[expected])
      errors.push(`DAWAA_STAGING_SUPABASE_REF is ${FORBIDDEN_OUTSIDE_PRODUCTION[expected]}`);
    if (!productionReview)
      for (const name of pointsAtProduction) errors.push(`${name} points to the production project`);
    for (const [name, ref3] of Object.entries(projectRefs)) {
      if (ref3 === DELIVERY_SUPABASE_PROJECT_REF)
        errors.push(`${name} points to the delivery project`);
    }
    for (const name of URL_VARS) {
      if (env[name] && String(env[name]).includes(DELIVERY_SUPABASE_PROJECT_REF) && projectRefs[name] !== DELIVERY_SUPABASE_PROJECT_REF)
        errors.push(`${name} points to the delivery project`);
    }
    for (const name of URL_VARS) {
      if (!env[name]) continue;
      const ref3 = projectRefs[name];
      if (!ref3) errors.push(`${name} is not a https://<ref>.supabase.co project URL`);
      else if (expected && ref3 !== expected)
        errors.push(`${name} points to project ${ref3}, expected staging ${expected}`);
    }
    for (const name of KEY_VARS) {
      const ref3 = projectRefs[name];
      if (ref3 && expected && ref3 !== expected)
        errors.push(`${name} belongs to project ${ref3}, expected staging ${expected}`);
    }
  } else if (enforced) {
    for (const [name, ref3] of Object.entries(projectRefs)) {
      if (ref3 === DELIVERY_SUPABASE_PROJECT_REF)
        errors.push(`${name} points to the delivery project`);
    }
    for (const name of pointsAtProduction)
      errors.push(
        `${name} points to the production project; local must use a local or test database`
      );
    for (const name of URL_VARS) {
      if (env[name] && !isLoopbackUrl(env[name]))
        errors.push(`${name} must be a loopback URL when DAWAA_DEPLOY_ENV=local`);
    }
  } else if (pointsAtProduction.length) {
    warnings.push(
      `local run points to the production project (${pointsAtProduction.join(", ")}); set DAWAA_DEPLOY_ENV=local to enforce isolation`
    );
  }
  return { environment, enforced, ok: errors.length === 0, errors, warnings, projectRefs };
}

// server/sales-intelligence-refresh-authorization.ts
var SALES_INTELLIGENCE_REFRESH_PERMISSIONS = [
  "edit_reviews",
  "approve_reviews",
  "manage_conversation_evaluations"
];
function isActiveStaff(staff) {
  return Boolean(
    staff?.id && staff.active && staff.is_active && staff.status === "active" && staff.can_login !== false
  );
}
async function readBooleanRpc(client, functionName, args) {
  const { data, error } = await client.rpc(functionName, args);
  if (error) {
    throw new Error(`${functionName}_failed${error.message ? `: ${error.message}` : ""}`);
  }
  return data === true;
}
async function authorizeRefreshActor(input) {
  const { client, sessionAccountId, staff } = input;
  if (!isActiveStaff(staff) || staff.id.toLowerCase() !== sessionAccountId.toLowerCase()) {
    return { allowed: false, topManagement: false };
  }
  const { data: currentActorId, error: identityError } = await client.rpc(
    "dawaa_current_staff_account_id_strict"
  );
  if (identityError) {
    throw new Error(`verified_staff_identity_check_failed${identityError.message ? `: ${identityError.message}` : ""}`);
  }
  if (typeof currentActorId !== "string" || currentActorId.toLowerCase() !== sessionAccountId.toLowerCase()) {
    return { allowed: false, topManagement: false };
  }
  const hasReviewPermission = await readBooleanRpc(client, "dawaa_current_actor_can", {
    required_permissions: [...SALES_INTELLIGENCE_REFRESH_PERMISSIONS]
  });
  if (!hasReviewPermission) return { allowed: false, topManagement: false };
  const topManagement = await readBooleanRpc(client, "dawaa_actor_is_top_management_v1");
  return { allowed: true, topManagement };
}
async function isRefreshSourceInActorScope(input) {
  const { client, actor, source, topManagement } = input;
  if (topManagement) return true;
  const role = String(actor.role || "").trim().toLowerCase();
  if (role === "team_dawaa_alpha" || role === "customer_service_manager") return true;
  if (actor.staff_id != null && source.staff_id != null && String(actor.staff_id) === String(source.staff_id)) {
    return true;
  }
  if (![
    "branch_manager",
    "customer_service",
    "shift_supervisor_morning",
    "shift_supervisor_evening"
  ].includes(role)) {
    return false;
  }
  const [actorBranch, sourceBranch] = await Promise.all([
    client.rpc("dawaa_customer_request_branch_key", { p_branch: actor.branch ?? null }),
    client.rpc("dawaa_customer_request_branch_key", { p_branch: source.branch ?? null })
  ]);
  if (actorBranch.error || sourceBranch.error) {
    throw new Error(
      `refresh_source_scope_check_failed: ${actorBranch.error?.message || sourceBranch.error?.message || "branch_scope_lookup_failed"}`
    );
  }
  return typeof actorBranch.data === "string" && actorBranch.data.length > 0 && actorBranch.data === sourceBranch.data;
}

// server/whatsapp-analysis-queue.ts
var WORKER_BUDGET_MS = 4e4;
var MAX_ENQUEUE_SOURCES = 200;
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function parseEnqueueSourceIds(value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_ENQUEUE_SOURCES) return null;
  const ids = Array.from(new Set(value.map((id) => String(id || "").trim())));
  return ids.every((id) => UUID.test(id)) ? ids : null;
}
var message = (error) => error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
function queueOutcomeOf(refresh) {
  if (refresh.status === "persistence_partial_failure" || refresh.status === "case_set_reconciliation_failure" || refresh.status === "proof_bridge_transport_failure") {
    return {
      ok: false,
      outcome: refresh.status,
      error: JSON.stringify(refresh.persistenceFailures ?? null)
    };
  }
  const evaluations = refresh.conversationEvaluations || [];
  const failed = evaluations.find((row) => row?.status === "failed");
  if (failed) {
    return { ok: false, outcome: "evaluation_failed", error: String(failed.error || "unknown") };
  }
  const missingData = (error) => error.endsWith("canonical_followup_projection_metadata_incomplete");
  const projectionErrors = refresh.operationalProjection?.errors || [];
  if (projectionErrors.some((error) => !missingData(error))) {
    return {
      ok: false,
      outcome: "operational_projection_failure",
      error: projectionErrors.join("; ")
    };
  }
  const blocked = refresh.blockedSources?.[0];
  if (blocked) {
    return {
      ok: true,
      outcome: `blocked:${blocked.reason || blocked.error || "unknown"}`,
      error: null
    };
  }
  return {
    ok: true,
    outcome: [
      Array.from(new Set(evaluations.map((row) => String(row?.status)))).join(",") || "refreshed",
      ...projectionErrors.length ? ["followup_missing_branch_or_name"] : []
    ].join(" | "),
    error: null
  };
}
async function analyseSource(service, sourceId) {
  const { data, error } = await service.from("whatsapp_review_sources").select(CANONICAL_REFRESH_SOURCE_COLUMNS).eq("id", sourceId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (!String(data?.raw_text || "").trim()) {
    return { ok: true, outcome: "source_empty", error: null };
  }
  const refresh = await runCanonicalSalesIntelligenceRefresh(service, {
    sources: [data],
    dryRun: false
  });
  const story = await refreshCustomerStoryProjectionsForSources(
    service,
    refresh.admittedSourceIds || []
  );
  if (story.errors.length) {
    console.warn("[whatsapp-analysis-queue] story projection incomplete", {
      sourceId,
      errors: story.errors
    });
  }
  return queueOutcomeOf(refresh);
}
async function drainWhatsAppAnalysisQueue(service, token2, deps = {}) {
  const analyse = deps.analyse ?? analyseSource;
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const result = { authorized: true, processed: 0, failed: 0 };
  do {
    const { data: sourceId, error } = await service.rpc("claim_whatsapp_analysis_job_v1", {
      p_token: token2
    });
    if (error) {
      if (error.code === "42501") return { ...result, authorized: result.processed > 0 };
      throw error;
    }
    if (!sourceId) break;
    let outcome;
    try {
      outcome = await analyse(service, String(sourceId));
    } catch (analysisError) {
      outcome = { ok: false, outcome: "refresh_failed", error: message(analysisError) };
    }
    const { error: finishError } = await service.rpc("finish_whatsapp_analysis_job_v1", {
      p_token: token2,
      p_source_id: sourceId,
      p_ok: outcome.ok,
      p_outcome: outcome.outcome,
      p_error: outcome.error
    });
    result.processed += 1;
    if (!outcome.ok) result.failed += 1;
    if (finishError || !outcome.ok) break;
  } while (now() - startedAt < WORKER_BUDGET_MS);
  return result;
}

// server/sales-intelligence-refresh-source.ts
function json(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}
var sharedService = null;
function createServiceClient(url, serviceRoleKey) {
  return createClient2(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}
function getServiceClient(url, serviceRoleKey) {
  const key = `${url}|${serviceRoleKey}`;
  if (sharedService?.key !== key) {
    sharedService = { key, client: createServiceClient(url, serviceRoleKey) };
  }
  return sharedService.client;
}
async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "method_not_allowed" });
  }
  const supabaseUrl2 = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  if (!supabaseUrl2) return json(res, 503, { error: "missing_supabase_url" });
  const deployEnvironment = evaluateDeployEnvironment(process.env);
  if (!deployEnvironment.ok) return json(res, 503, { error: "deploy_environment_isolation_failed" });
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    return json(res, 503, { error: "missing_service_role_key" });
  }
  const queueToken = String(req.headers["x-dawaa-queue-token"] || "").trim();
  if (queueToken) {
    try {
      const drained = await drainWhatsAppAnalysisQueue(
        getServiceClient(supabaseUrl2, serviceRoleKey),
        queueToken
      );
      return json(res, drained.authorized ? 200 : 401, drained);
    } catch (error) {
      console.error("[whatsapp-analysis-queue] worker failed", error);
      return json(res, 500, { error: "queue_worker_failed" });
    }
  }
  const authHeader = String(req.headers.authorization || "");
  const token2 = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token2) return json(res, 401, { error: "missing_user_token" });
  const service = getServiceClient(supabaseUrl2, serviceRoleKey);
  const tokenHash = createHash("sha256").update(token2).digest("hex");
  const { data: loginSession, error: sessionLookupError } = await service.from("staff_login_sessions").select("id,staff_account_id,expires_at,revoked_at").eq("token_hash", tokenHash).maybeSingle();
  if (sessionLookupError) return json(res, 500, { error: "staff_session_lookup_failed" });
  if (!loginSession || loginSession.revoked_at || new Date(loginSession.expires_at).getTime() <= Date.now()) {
    return json(res, 401, { error: "invalid_or_expired_staff_session" });
  }
  const { data: staff, error: staffError } = await service.from("staff_accounts").select("id,staff_id,branch,role,active,is_active,status,can_login").eq("id", loginSession.staff_account_id).maybeSingle();
  if (staffError) return json(res, 500, { error: "staff_lookup_failed" });
  if (!staff) {
    return json(res, 403, { error: "not_authorized_for_sales_intelligence_refresh" });
  }
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!anonKey) return json(res, 503, { error: "missing_supabase_anon_key" });
  const permissionClient = createClient2(supabaseUrl2, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-dawaa-session-token": token2 } }
  });
  let refreshActorAuthorization;
  try {
    refreshActorAuthorization = await authorizeRefreshActor({
      client: permissionClient,
      sessionAccountId: String(loginSession.staff_account_id),
      staff
    });
  } catch (error) {
    console.error("[sales-intelligence-refresh-source] canonical permission check failed", {
      message: error instanceof Error ? error.message : String(error)
    });
    return json(res, 503, { error: "refresh_authorization_check_failed" });
  }
  if (!refreshActorAuthorization.allowed) {
    return json(res, 403, { error: "not_authorized_for_sales_intelligence_refresh" });
  }
  let body = req.body || {};
  if (typeof body === "string") {
    try {
      body = JSON.parse(body || "{}");
    } catch {
      return json(res, 400, { error: "invalid_json_body" });
    }
  }
  if (body.enqueue === true) {
    const sourceIds = parseEnqueueSourceIds(body.sourceIds);
    if (!sourceIds) return json(res, 400, { error: "invalid_source_ids" });
    const { data: rows, error: rowsError } = await service.from("whatsapp_review_sources").select("id,staff_id,branch").in("id", sourceIds).is("deleted_at", null);
    if (rowsError) {
      return json(res, 500, { error: "source_lookup_failed", detail: rowsError.message });
    }
    try {
      const scopes = /* @__PURE__ */ new Map();
      for (const row of rows || []) {
        const key = `${row.staff_id}|${row.branch}`;
        if (!scopes.has(key)) {
          scopes.set(
            key,
            await isRefreshSourceInActorScope({
              client: permissionClient,
              actor: staff,
              source: row,
              topManagement: refreshActorAuthorization.topManagement
            })
          );
        }
        if (!scopes.get(key)) {
          return json(res, 403, {
            error: "not_authorized_for_sales_intelligence_refresh",
            sourceId: String(row.id)
          });
        }
      }
    } catch (error) {
      console.error("[whatsapp-analysis-queue] source scope check failed", error);
      return json(res, 503, { error: "refresh_authorization_check_failed" });
    }
    const ids = (rows || []).map((row) => String(row.id));
    const { data: queued, error: enqueueError } = await service.rpc(
      "enqueue_whatsapp_analysis_v1",
      { p_source_ids: ids, p_requested_by: String(staff.id), p_bulk: body.bulk === true }
    );
    if (enqueueError) {
      return json(res, 500, { error: "queue_write_failed", detail: enqueueError.message });
    }
    return json(res, 200, { ok: true, queued: Number(queued || 0), queuedSourceIds: ids });
  }
  const sourceId = String(body.sourceId || "").trim();
  const sourceFileName = String(body.sourceFileName || "").trim();
  const sourceOffset = Math.max(0, Number(body.sourceOffset) || 0);
  const requestedSourceLimit = Math.max(1, Math.min(10, Number(body.sourceLimit) || 10));
  const validSourceId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sourceId);
  if (!validSourceId && !sourceFileName) {
    return json(res, 400, { error: "source_id_or_file_name_required" });
  }
  if (sourceFileName.length > 240) {
    return json(res, 400, { error: "source_file_name_too_long" });
  }
  let sourceRows = [];
  let totalSourceCount = null;
  if (sourceFileName) {
    const { count, error: countError } = await service.from("whatsapp_review_sources").select("id", { count: "exact", head: true }).eq("source_filename", sourceFileName);
    if (countError)
      return json(res, 500, { error: "source_count_failed", detail: countError.message });
    totalSourceCount = Number(count || 0);
    const { data, error } = await service.from("whatsapp_review_sources").select(CANONICAL_REFRESH_SOURCE_COLUMNS).eq("source_filename", sourceFileName).order("conversation_started_at", { ascending: true, nullsFirst: true }).order("id", { ascending: true }).range(sourceOffset, sourceOffset + requestedSourceLimit - 1);
    if (error) return json(res, 500, { error: "source_lookup_failed", detail: error.message });
    sourceRows = data || [];
  } else {
    const { data, error } = await service.from("whatsapp_review_sources").select(CANONICAL_REFRESH_SOURCE_COLUMNS).eq("id", sourceId).maybeSingle();
    if (error) return json(res, 500, { error: "source_lookup_failed", detail: error.message });
    sourceRows = data ? [data] : [];
  }
  if (!sourceRows.some(
    (row) => typeof row.raw_text === "string" && String(row.raw_text).trim().length > 0
  )) {
    return json(res, 404, { error: "source_not_found_or_empty" });
  }
  try {
    for (const source of sourceRows) {
      const inScope = await isRefreshSourceInActorScope({
        client: permissionClient,
        actor: staff,
        source: {
          id: String(source.id),
          staff_id: typeof source.staff_id === "string" ? source.staff_id : null,
          branch: typeof source.branch === "string" ? source.branch : null
        },
        topManagement: refreshActorAuthorization.topManagement
      });
      if (!inScope) {
        return json(res, 403, {
          error: "not_authorized_for_sales_intelligence_refresh",
          sourceId: String(source.id)
        });
      }
    }
  } catch (error) {
    console.error("[sales-intelligence-refresh-source] source scope check failed", {
      message: error instanceof Error ? error.message : String(error)
    });
    return json(res, 503, { error: "refresh_authorization_check_failed" });
  }
  const sessionRefreshAt = /* @__PURE__ */ new Date();
  const sessionRefreshExpiry = new Date(sessionRefreshAt.getTime() + 12 * 60 * 60 * 1e3);
  const { error: sessionRefreshError } = await service.from("staff_login_sessions").update({
    last_used_at: sessionRefreshAt.toISOString(),
    expires_at: sessionRefreshExpiry.toISOString()
  }).eq("id", loginSession.id);
  if (sessionRefreshError) {
    console.warn(
      "[sales-intelligence-refresh-source] staff session sliding refresh failed",
      sessionRefreshError.message
    );
  }
  const page = {
    sourceId: validSourceId ? sourceId : null,
    sourceFileName: sourceFileName || null,
    totalSourceCount,
    sourceOffset: sourceFileName ? sourceOffset : null,
    sourceLimit: sourceFileName ? requestedSourceLimit : null,
    nextOffset: sourceFileName ? sourceOffset + sourceRows.length : null,
    hasMore: sourceFileName ? sourceOffset + sourceRows.length < Number(totalSourceCount || 0) : false
  };
  let refresh;
  try {
    refresh = await runCanonicalSalesIntelligenceRefresh(service, {
      sources: sourceRows,
      dryRun: false
    });
  } catch (error) {
    const message2 = error instanceof Error ? error.message : error && typeof error === "object" && "message" in error && typeof error.message === "string" ? error.message : String(error);
    console.error("[sales-intelligence-refresh-source] canonical refresh failed", {
      ...page,
      message: message2,
      stack: error instanceof Error ? error.stack : null
    });
    return json(res, 500, {
      error: message2.startsWith("canonical_source_gate_") ? "canonical_source_gate_lookup_failed" : "canonical_refresh_failed",
      detail: message2
    });
  }
  const storyProjection = await refreshCustomerStoryProjectionsForSources(
    service,
    refresh.admittedSourceIds || []
  );
  if (storyProjection.errors.length) {
    console.warn("[sales-intelligence-refresh-source] story projection refresh incomplete", {
      ...page,
      errors: storyProjection.errors
    });
  }
  const sideProjections = { story: storyProjection };
  if (!sourceFileName && refresh.blockedSources.length) {
    return json(res, 409, { ...refresh.blockedSources[0], sourceId });
  }
  if (refresh.status === "persistence_partial_failure" || refresh.status === "case_set_reconciliation_failure" || refresh.status === "proof_bridge_transport_failure") {
    const errorCode = refresh.status === "persistence_partial_failure" ? "canonical_refresh_partial_failure" : refresh.status === "case_set_reconciliation_failure" ? "case_set_reconciliation_failure" : "canonical_reconciliation_failure";
    return json(res, 500, {
      error: errorCode,
      ...page,
      sourceCount: refresh.admittedSourceIds.length,
      blockedSources: refresh.blockedSources,
      failures: refresh.persistenceFailures,
      caseSetReconciliation: refresh.caseSetReconciliation,
      canonicalReconciliation: refresh.canonicalReconciliation,
      sideProjections
    });
  }
  if (refresh.operationalProjection?.errors.length) {
    return json(res, 500, {
      error: "canonical_operational_projection_failure",
      detail: refresh.operationalProjection.errors.join("; "),
      canonicalPublished: true,
      ...page,
      operationalProjection: refresh.operationalProjection,
      sideProjections
    });
  }
  const batch = refresh.batch;
  return json(res, 200, {
    ok: true,
    ...page,
    sourceCount: refresh.admittedSourceIds.length,
    blockedSources: refresh.blockedSources,
    caseSetReconciliation: refresh.caseSetReconciliation,
    canonicalReconciliation: refresh.canonicalReconciliation,
    actionReconciliation: refresh.actionReconciliation,
    operationalProjection: refresh.operationalProjection,
    complaintEnrichment: refresh.complaintEnrichment,
    semanticProjection: refresh.semanticProjection,
    conversationEvaluations: refresh.conversationEvaluations,
    sideProjections,
    derivedCases: (batch?.caseAnalyses || []).map((row) => ({
      conversationId: row.conversationId,
      caseId: row.caseId,
      status: row.status,
      sourceCaseIdV22: row.conversationCase?.sourceCaseIdV22 ?? null,
      customerId: row.conversationCase.customerId,
      customerPhone: row.conversationCase.customerPhone,
      selectedInvoiceNumber: row.attribution.selectedInvoiceNumber,
      attributionLevel: row.attribution.attributionLevel,
      salesOutcome: row.salesOutcome?.outcome ?? null,
      saleProofState: row.salesOutcome?.saleProofState ?? null,
      // Canonical read-only summary for ingestion UIs (Smart Folder): Product/Need and the
      // canonical Operational Disposition, straight from this analysis — never re-derived client-side.
      primaryNeed: row.customerNeed?.primaryNeed ?? null,
      products: (row.customerNeed?.products || []).map((product) => ({
        name: product.productNameRaw ?? product.key ?? null,
        productId: product.productId ?? null,
        availability: product.availability ?? null
      })),
      operationalDisposition: row.operationalDisposition ? {
        state: row.operationalDisposition.state,
        waitingOn: row.operationalDisposition.waitingOn,
        actionOwner: row.operationalDisposition.actionOwner,
        nextBestAction: row.operationalDisposition.nextBestAction,
        assignedStaffName: row.operationalDisposition.assignedStaffName,
        decisiveFollowUpReason: row.operationalDisposition.decisiveFollowUpReason
      } : null,
      failureReasons: row.failureReasons
    })),
    plan: batch ? {
      casesToInsert: batch.plan.casesToInsert.length,
      casesToUpdateCanonicalIdentity: batch.plan.casesToUpdateCanonicalIdentity.length,
      casesUnchanged: batch.plan.casesUnchanged.length,
      analysesToInsert: batch.plan.analysesToInsert.length,
      analysesToSupersede: batch.plan.analysesToSupersede.length,
      attributionsToInsert: batch.plan.attributionsToInsert.length,
      matchesToInsert: batch.plan.matchesToInsert.length,
      conflicts: batch.plan.conflicts,
      warnings: batch.plan.warnings
    } : null
  });
}
export {
  handler as default
};
