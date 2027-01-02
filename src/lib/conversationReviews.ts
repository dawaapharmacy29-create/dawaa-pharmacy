import type { CustomerType } from '@/lib/constants';
import { cairoCalendarParts } from '@/lib/time/cairoDateBoundary';

// اسم ثابت وواضح للتقييمات اللي عملها النظام الآلي (whatsappAutomaticReviewPersistence)،
// عشان محدش يفتكر إن موظف حقيقي هو اللي كتب التقييم ده.
export const AUTOMATIC_REVIEW_REVIEWER_LABEL = 'تقييم آلي - نظام دواء';

/**
 * التمييز بين تقييم آلي وتقييم بشري لازم يعتمد على evaluation_kind فقط،
 * مش على reviewer_name: عمود reviewer_name في قاعدة البيانات بيتكتب فوقه
 * دايمًا بمعرفة trigger أمان (bind_conversation_review_reviewer_v1) بهوية
 * أي حساب موظف مسجّل دخول وقت الحفظ — حتى لو كان الحفظ آليًا بالكامل.
 * evaluation_kind هو الحقل الوحيد اللي بيوصل زي ما كتبه الكود بالظبط.
 */
export function isAutomaticReview(
  row: { evaluation_kind?: string | null } | null | undefined
): boolean {
  return String(row?.evaluation_kind ?? '').trim() === 'automatic';
}

/** اسم المراجع المعروض: التقييم الآلي دايمًا باسم ثابت، والتقييم اليدوي باسم المراجع الحقيقي. */
export function reviewerDisplayName(
  row: { evaluation_kind?: string | null; reviewer_name?: string | null } | null | undefined,
  fallback = 'غير محدد'
): string {
  if (isAutomaticReview(row)) return AUTOMATIC_REVIEW_REVIEWER_LABEL;
  return row?.reviewer_name?.trim() || fallback;
}

export type ReviewErrorType =
  | 'forgotten_customer'
  | 'missing_greeting'
  | 'missing_doctor_name'
  | 'poor_tone'
  | 'medical_error'
  | 'invoice_error'
  | 'delivery_error'
  | 'missed_sale'
  | 'missing_order_confirmation'
  | 'wrong_price'
  | 'promised_unavailable'
  | 'poor_order_delay_handling'
  | 'unregistered_customer_request'
  | 'missed_exceptional_followup'
  | 'ignored_purchase_history';

export type ReviewCriterionKey =
  | 'first_response_speed'
  | 'greeting'
  | 'doctor_name'
  | 'customer_name'
  | 'tone'
  | 'understanding'
  | 'followup_after_wait'
  | 'consultation_quality'
  | 'dosage_explanation'
  | 'unavailable_items'
  | 'sales_closing'
  | 'cross_sell_upsell'
  | 'angry_customer'
  | 'order_confirmation'
  | 'order_delay_handling'
  | 'customer_request_registration'
  | 'exceptional_followup_recognition'
  | 'purchase_history_usage'
  | 'closing_message';

export type SevereErrorKey =
  | 'medical_error'
  | 'invoice_error'
  | 'delivery_error'
  | 'wrong_price'
  | 'promised_unavailable'
  | 'request_not_registered'
  | 'insult';

export interface ReviewChoice {
  value: string;
  label: string;
  pointsEarned: number;
  errorType?: ReviewErrorType;
  forgottenCustomer?: boolean;
  missedSale?: boolean;
  successfulCrossSell?: boolean;
  handledAngryCustomerWell?: boolean;
  excellentCase?: boolean;
  severe?: boolean;
  training?: string;
}

export interface ReviewCriterion {
  key: ReviewCriterionKey;
  label: string;
  hint: string;
  maxPoints: number;
  defaultApplies: boolean;
  defaultChoice: string;
  choices: ReviewChoice[];
}

export type ConversationReviewState = Record<
  ReviewCriterionKey,
  { applies: boolean; choice: string; notes?: string }
>;
export type SevereErrorsState = Record<SevereErrorKey, boolean>;

export interface ReviewItemSummary {
  key: ReviewCriterionKey;
  label: string;
  applies: boolean;
  selectedOption: string;
  pointsEarned: number;
  maxPoints: number;
  notes?: string;
  errorType?: ReviewErrorType;
}

export interface ConversationReviewResult {
  finalScore: number;
  earnedPoints: number;
  totalApplicablePoints: number;
  totalApplicableItems: number;
  totalNotApplicableItems: number;
  baseDoctorImpact: number;
  extraPenaltyPoints: number;
  doctorPointsImpact: number;
  appliedCustomerWeightMultiplier: number;
  impactStatus: 'approved' | 'pending';
  impactLabel: string;
  impactReason: string;
  level: string;
  mainPositiveReason: string;
  mainNegativeReason: string;
  trainingRecommendation: string;
  hasSevereError: boolean;
  forgottenCustomer: boolean;
  missedSalesOpportunity: boolean;
  successfulCrossSell: boolean;
  handledAngryCustomerWell: boolean;
  excellentCase: boolean;
  repeatErrorType: ReviewErrorType | null;
  reviewItems: ReviewItemSummary[];
  extraPenalties: Array<{ key: ReviewErrorType; label: string; points: number }>;
}

export const REVIEW_CRITERIA: ReviewCriterion[] = [
  {
    key: 'first_response_speed',
    label: 'سرعة أول رد',
    hint: 'يتم حسابها طوال 24 ساعة بدون استثناء خارج مواعيد العمل.',
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: 'within_5',
    choices: [
      { value: 'within_5', label: 'من 0 إلى 5 دقائق', pointsEarned: 10 },
      {
        value: 'five_to_10',
        label: 'أكثر من 5 إلى 10 دقائق',
        pointsEarned: 5,
        training: 'تقليل زمن أول رد للعميل.',
      },
      {
        value: 'ten_to_20',
        label: 'أكثر من 10 إلى 20 دقيقة',
        pointsEarned: 0,
        training: 'تدريب على سرعة الاستجابة ومتابعة الرسائل.',
      },
      {
        value: 'over_20',
        label: 'أكثر من 20 دقيقة',
        pointsEarned: 0,
        training: 'مراجعة توزيع مسؤولية الرد أثناء الشيفت.',
      },
      {
        value: 'over_30',
        label: 'أكثر من 30 دقيقة',
        pointsEarned: 0,
        training: 'تدخل إداري لتحسين سرعة الرد.',
      },
    ],
  },
  {
    key: 'greeting',
    label: 'رسالة الترحيب الرسمية',
    hint: 'يفضل أن تحتوي على تحية، اسم صيدليات دواء، اسم الدكتور، وعرض المساعدة.',
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: 'official_full',
    choices: [
      { value: 'official_full', label: 'استخدم الرسالة الرسمية كاملة', pointsEarned: 10 },
      { value: 'close_with_name', label: 'رسالة قريبة وبها اسم الدكتور', pointsEarned: 8 },
      {
        value: 'greeting_no_name',
        label: 'رحب بدون اسم الدكتور',
        pointsEarned: 5,
        errorType: 'missing_doctor_name',
      },
      {
        value: 'direct_reply',
        label: 'رد مباشرة بدون ترحيب مناسب',
        pointsEarned: 2,
        errorType: 'missing_greeting',
        training: 'تدريب على استخدام رسالة الترحيب الرسمية وذكر اسم الدكتور.',
      },
      {
        value: 'none',
        label: 'لم يستخدم ترحيب أو بداية غير مهنية',
        pointsEarned: 0,
        errorType: 'missing_greeting',
        training: 'تدريب على رسالة الترحيب الرسمية لصيدليات دواء.',
      },
    ],
  },
  {
    key: 'doctor_name',
    label: 'ذكر اسم الدكتور',
    hint: 'يزيد الثقة ويحدد المسؤول عن المحادثة.',
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: 'start',
    choices: [
      { value: 'start', label: 'ذكر اسمه في بداية المحادثة', pointsEarned: 10 },
      { value: 'later', label: 'ذكره لاحقًا', pointsEarned: 5 },
      {
        value: 'none',
        label: 'لم يذكر اسمه',
        pointsEarned: 0,
        errorType: 'missing_doctor_name',
        training: 'تدريب على تقديم النفس في بداية المحادثة لزيادة ثقة العميل.',
      },
    ],
  },
  {
    key: 'customer_name',
    label: 'استخدام اسم العميل والاهتمام الشخصي',
    hint: 'فعله فقط لو اسم العميل متاح في النظام أو المحادثة.',
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: 'used',
    choices: [
      { value: 'used', label: 'استخدم اسم العميل بشكل محترم ومناسب', pointsEarned: 10 },
      { value: 'not_used_good', label: 'لم يستخدم الاسم لكن الأسلوب كان مهتمًا', pointsEarned: 5 },
      {
        value: 'ignored_dry',
        label: 'تجاهل الاسم وكان الرد جافًا',
        pointsEarned: 0,
        errorType: 'poor_tone',
        training: 'تدريب على تخصيص الرد باسم العميل عند توفره.',
      },
    ],
  },
  {
    key: 'tone',
    label: 'احترام العميل وجودة الأسلوب',
    hint: 'يقيس نبرة الدكتور واحترافه في المحادثة.',
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: 'professional',
    choices: [
      { value: 'professional', label: 'أسلوب محترم ومهني وواضح', pointsEarned: 10 },
      { value: 'acceptable', label: 'أسلوب مقبول', pointsEarned: 7 },
      {
        value: 'dry',
        label: 'أسلوب جاف أو مختصر بطريقة سيئة',
        pointsEarned: 4,
        errorType: 'poor_tone',
        training: 'تحسين صياغة الردود لتكون أهدأ وأوضح.',
      },
      {
        value: 'bad',
        label: 'أسلوب سيئ أو فيه تجاهل',
        pointsEarned: 0,
        errorType: 'poor_tone',
        training: 'مراجعة قواعد التعامل مع العملاء.',
      },
      {
        value: 'very_bad',
        label: 'أسلوب سيئ جدًا أو تسبب في غضب العميل',
        pointsEarned: 0,
        errorType: 'poor_tone',
        training: 'تدريب عاجل على إدارة غضب العميل.',
      },
      {
        value: 'insult',
        label: 'إساءة واضحة للعميل',
        pointsEarned: 0,
        errorType: 'poor_tone',
        severe: true,
        training: 'تصعيد إداري بسبب إساءة للعميل.',
      },
    ],
  },
  {
    key: 'understanding',
    label: 'فهم طلب العميل',
    hint: 'هل فهم الدكتور طلب العميل قبل الرد أو البيع؟',
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: 'strong',
    choices: [
      { value: 'strong', label: 'فهم الطلب بدقة وسأل أسئلة مناسبة', pointsEarned: 10 },
      { value: 'acceptable', label: 'فهم مقبول', pointsEarned: 7 },
      { value: 'medium', label: 'فهم متوسط', pointsEarned: 5 },
      {
        value: 'rushed',
        label: 'استعجل قبل فهم الطلب',
        pointsEarned: 2,
        training: 'تدريب على طرح أسئلة قبل الترشيح أو البيع.',
      },
      {
        value: 'wrong',
        label: 'فهم الطلب غلط',
        pointsEarned: 0,
        training: 'مراجعة طريقة قراءة طلب العميل.',
      },
      {
        value: 'caused_error',
        label: 'تسبب في خطأ بسبب سوء الفهم',
        pointsEarned: 0,
        errorType: 'medical_error',
        training: 'تدريب على تأكيد الطلب قبل التصرف.',
      },
    ],
  },
  {
    key: 'followup_after_wait',
    label: 'المتابعة بعد كلمة لحظات أو هراجع',
    hint: 'ينطبق لو الدكتور وعد العميل بالرجوع أو مراجعة التوفر.',
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: 'within_5',
    choices: [
      { value: 'within_5', label: 'رجع خلال 5 دقائق', pointsEarned: 10 },
      { value: 'five_to_10', label: 'رجع خلال 5 إلى 10 دقائق', pointsEarned: 5 },
      {
        value: 'over_10',
        label: 'رجع بعد أكثر من 10 دقائق',
        pointsEarned: 2,
        errorType: 'forgotten_customer',
        training: 'تدريب على متابعة العملاء بعد كلمة لحظات.',
      },
      {
        value: 'over_20',
        label: 'رجع بعد أكثر من 20 دقيقة',
        pointsEarned: 0,
        errorType: 'forgotten_customer',
        training: 'تدريب على عدم ترك العميل بعد وعد بالرجوع.',
      },
      {
        value: 'never',
        label: 'لم يرجع نهائيًا',
        pointsEarned: 0,
        errorType: 'forgotten_customer',
        forgottenCustomer: true,
        training: 'تصعيد ومراجعة بسبب نسيان العميل.',
      },
    ],
  },
  {
    key: 'consultation_quality',
    label: 'جودة الاستشارة',
    hint: 'ينطبق فقط لو المحادثة فيها استشارة دوائية أو صحية.',
    maxPoints: 15,
    defaultApplies: false,
    defaultChoice: 'strong_safe',
    choices: [
      { value: 'strong_safe', label: 'استشارة قوية وآمنة ومفيدة', pointsEarned: 15 },
      { value: 'good', label: 'استشارة جيدة', pointsEarned: 12 },
      { value: 'medium', label: 'استشارة متوسطة', pointsEarned: 8 },
      {
        value: 'weak',
        label: 'رد عام وضعيف',
        pointsEarned: 4,
        training: 'تدريب على الاستشارة الآمنة وحدود الرد الصيدلي.',
      },
      {
        value: 'rushed',
        label: 'استعجل بدون أسئلة مهمة',
        pointsEarned: 2,
        training: 'مراجعة خطوات الاستشارة قبل الترشيح.',
      },
      {
        value: 'dangerous',
        label: 'معلومة خطأ أو خطر',
        pointsEarned: 0,
        errorType: 'medical_error',
        severe: true,
        training: 'تصعيد إداري وتدريب دوائي عاجل.',
      },
    ],
  },
  {
    key: 'dosage_explanation',
    label: 'توضيح الجرعة وطريقة الاستخدام',
    hint: 'ينطبق لو الدواء أو المنتج يحتاج شرح.',
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: 'full',
    choices: [
      { value: 'full', label: 'شرح كامل للجرعة والاستخدام والتحذيرات', pointsEarned: 10 },
      { value: 'good', label: 'شرح جيد لكن ناقص تفصيلة بسيطة', pointsEarned: 8 },
      { value: 'medium', label: 'شرح متوسط', pointsEarned: 5 },
      {
        value: 'incomplete',
        label: 'شرح ناقص',
        pointsEarned: 2,
        training: 'تدريب على شرح الجرعات وطريقة الاستخدام والتحذيرات.',
      },
      {
        value: 'none',
        label: 'لم يشرح رغم الحاجة',
        pointsEarned: 0,
        training: 'إلزام شرح الاستخدام عند الحاجة.',
      },
      {
        value: 'wrong',
        label: 'شرح خاطئ',
        pointsEarned: 0,
        errorType: 'medical_error',
        severe: true,
        training: 'تصعيد بسبب شرح جرعة خاطئ.',
      },
    ],
  },
  {
    key: 'unavailable_items',
    label: 'النواقص وترشيح البدائل',
    hint: 'ينطبق لو العميل سأل عن صنف غير متوفر أو ناقص.',
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: 'alternative_explained',
    choices: [
      {
        value: 'alternative_explained',
        label: 'اعتذر ورشح بديل مناسب وشرح الفرق',
        pointsEarned: 10,
      },
      { value: 'alternative_no_explain', label: 'رشح بديل بدون شرح كافي', pointsEarned: 7 },
      {
        value: 'helped_without_alternative',
        label: 'ساعد بالتوفير/المراجعة/المتابعة بدون بديل',
        pointsEarned: 8,
      },
      {
        value: 'unavailable_only',
        label: 'قال مش موجود فقط بدون محاولة مساعدة',
        pointsEarned: 3,
        training: 'تدريب على ترشيح البدائل بدل إنهاء المحادثة.',
      },
      {
        value: 'ignored',
        label: 'تجاهل طلب العميل',
        pointsEarned: 0,
        training: 'مراجعة متابعة طلبات النواقص.',
      },
      {
        value: 'bad_alternative',
        label: 'رشح بديل غير مناسب',
        pointsEarned: 0,
        errorType: 'medical_error',
        severe: true,
        training: 'تدريب دوائي على البدائل المناسبة.',
      },
    ],
  },
  {
    key: 'sales_closing',
    label: 'جودة عملية البيع وإغلاق الطلب',
    hint: 'يقيس هل أدار الدكتور عملية البيع باحتراف بدون ضغط.',
    maxPoints: 10,
    defaultApplies: true,
    defaultChoice: 'clear_order',
    choices: [
      { value: 'clear_order', label: 'قاد المحادثة لطلب واضح باحتراف', pointsEarned: 10 },
      { value: 'helped', label: 'ساعد العميل على القرار بدون ضغط', pointsEarned: 8 },
      {
        value: 'passive',
        label: 'رد فقط بدون محاولة إغلاق رغم وجود فرصة',
        pointsEarned: 4,
        training: 'تدريب على إغلاق الطلب بطريقة محترمة.',
      },
      {
        value: 'missed',
        label: 'أضاع فرصة بيع واضحة',
        pointsEarned: 0,
        errorType: 'missed_sale',
        missedSale: true,
        training: 'تدريب على تحويل الاهتمام إلى طلب واضح.',
      },
      {
        value: 'pressure',
        label: 'ضغط على العميل بطريقة سيئة',
        pointsEarned: 0,
        errorType: 'poor_tone',
        training: 'تدريب على البيع المسؤول بدون ضغط.',
      },
    ],
  },
  {
    key: 'cross_sell_upsell',
    label: 'Cross-selling / Upselling',
    hint: 'ينطبق فقط لو توجد فرصة حقيقية ومفيدة للعميل.',
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: 'useful',
    choices: [
      {
        value: 'useful',
        label: 'اقترح منتج مكمل أو اختيار أفضل بشكل مفيد ومحترم',
        pointsEarned: 10,
        successfulCrossSell: true,
      },
      { value: 'partial', label: 'محاولة جيدة لكن ناقصة', pointsEarned: 7 },
      {
        value: 'missed',
        label: 'كانت هناك فرصة واضحة ولم يحاول',
        pointsEarned: 2,
        errorType: 'missed_sale',
        missedSale: true,
        training: 'تدريب على اقتراح المنتجات المكملة بدون ضغط.',
      },
      {
        value: 'unsuitable',
        label: 'اقترح شيء غير مناسب',
        pointsEarned: 0,
        training: 'مراجعة مناسبة الاقتراح لاحتياج العميل.',
      },
      {
        value: 'pressure',
        label: 'ضغط على العميل',
        pointsEarned: 0,
        errorType: 'poor_tone',
        training: 'تدريب على البيع المسؤول.',
      },
    ],
  },
  {
    key: 'angry_customer',
    label: 'التعامل مع العميل الغاضب أو الشكوى',
    hint: 'ينطبق لو العميل غاضب أو عنده شكوى.',
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: 'solved',
    choices: [
      {
        value: 'solved',
        label: 'امتص غضب العميل واعتذر وقدم حل واضح',
        pointsEarned: 10,
        handledAngryCustomerWell: true,
        excellentCase: true,
      },
      {
        value: 'good',
        label: 'تعامل جيد وحافظ على العميل',
        pointsEarned: 8,
        handledAngryCustomerWell: true,
      },
      { value: 'medium', label: 'تعامل متوسط', pointsEarned: 5 },
      {
        value: 'ignored',
        label: 'لم يتعامل مع الشكوى أو تركها بدون رد/حل',
        pointsEarned: 0,
        errorType: 'poor_tone',
        training: 'تدريب على احتواء الشكوى والرد عليها بوضوح.',
      },
      {
        value: 'argued',
        label: 'جادل العميل أو زاد غضبه',
        pointsEarned: 0,
        errorType: 'poor_tone',
        training: 'تدريب على امتصاص غضب العميل وحل الشكاوى.',
      },
      {
        value: 'inappropriate',
        label: 'رد غير لائق',
        pointsEarned: 0,
        errorType: 'poor_tone',
        severe: true,
        training: 'تصعيد إداري بسبب رد غير لائق.',
      },
    ],
  },
  {
    key: 'order_confirmation',
    label: 'تأكيد بيانات الطلب',
    hint: 'ينطبق لو المحادثة انتهت بطلب أو دليفري.',
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: 'full',
    choices: [
      { value: 'full', label: 'أكد كل البيانات المطلوبة', pointsEarned: 10 },
      { value: 'minor_missing', label: 'ناقص بند بسيط', pointsEarned: 7 },
      {
        value: 'many_missing',
        label: 'ناقص أكثر من بند',
        pointsEarned: 4,
        training: 'تدريب على قائمة تأكيد بيانات الطلب.',
      },
      {
        value: 'important_missing',
        label: 'لم يؤكد بيانات مهمة',
        pointsEarned: 0,
        errorType: 'missing_order_confirmation',
        training: 'إلزام تأكيد بيانات الطلب قبل التنفيذ.',
      },
      {
        value: 'caused_error',
        label: 'تسبب في خطأ فاتورة أو دليفري',
        pointsEarned: 0,
        errorType: 'missing_order_confirmation',
        training: 'مراجعة أخطاء تأكيد الطلب.',
      },
    ],
  },
  {
    key: 'order_delay_handling',
    label: 'متابعة تأخير الأوردر',
    hint: 'لا تتم محاسبة الدكتور على سبب خارج إرادته، لكن يتم تقييم طريقة التعامل: إبلاغ العميل، الاعتذار، تحديد وقت واقعي، والمتابعة حتى التنفيذ.',
    maxPoints: 15,
    defaultApplies: false,
    defaultChoice: 'handled_full',
    choices: [
      {
        value: 'handled_full',
        label: 'أبلغ العميل واعتذر وحدد وقتًا واقعيًا وتابع حتى التنفيذ',
        pointsEarned: 15,
        handledAngryCustomerWell: true,
        excellentCase: true,
      },
      {
        value: 'outside_reason_handled',
        label: 'التأخير خارج إرادته وتعامل معه باهتمام واضح',
        pointsEarned: 15,
        handledAngryCustomerWell: true,
      },
      {
        value: 'informed_only',
        label: 'أبلغ العميل بالتأخير لكن المتابعة أو الوقت الجديد كان ناقصًا',
        pointsEarned: 9,
        training: 'تدريب على متابعة الأوردر المتأخر حتى التنفيذ.',
      },
      {
        value: 'late_apology',
        label: 'اعتذر بعد تأخير واضح أو بعد سؤال العميل',
        pointsEarned: 5,
        errorType: 'poor_order_delay_handling',
        training: 'تدريب على إبلاغ العميل مبكرًا قبل أن يطلب هو التوضيح.',
      },
      {
        value: 'not_informed',
        label: 'لم يبلغ العميل بالتأخير ولم يحدد وقتًا جديدًا',
        pointsEarned: 0,
        errorType: 'poor_order_delay_handling',
        forgottenCustomer: true,
        training: 'تدريب عاجل على بروتوكول تأخير الأوردر.',
      },
      {
        value: 'lost_customer',
        label: 'التأخير أدى لضياع العميل أو إلغاء الطلب بسبب ضعف المتابعة',
        pointsEarned: 0,
        errorType: 'poor_order_delay_handling',
        forgottenCustomer: true,
        severe: true,
        training: 'مراجعة إدارية وبروتوكول إنقاذ العميل عند تأخير الأوردر.',
      },
    ],
  },
  {
    key: 'customer_request_registration',
    label: 'تسجيل طلبات واحتياجات العميل',
    hint: 'ينطبق عندما يطلب العميل صنفًا غير متوفر أو وعد الدكتور بتوفيره. التسجيل على جروب طلبات العملاء، والمخالفة الأساسية: الوعد من غير تسجيل.',
    maxPoints: 15,
    defaultApplies: false,
    defaultChoice: 'registered_complete',
    choices: [
      {
        value: 'registered_complete',
        label:
          'سجل الطلب كاملًا: العميل، الكود، الهاتف، الصنف، التركيز، الكمية، الفرع، موعد المتابعة',
        pointsEarned: 15,
        excellentCase: true,
      },
      {
        value: 'registered_minor_missing',
        label: 'سجل الطلب مع نقص بسيط لا يمنع المتابعة',
        pointsEarned: 10,
        training: 'مراجعة بيانات طلب العميل قبل الحفظ.',
      },
      {
        value: 'registered_late',
        label: 'سجل الطلب متأخرًا بعد المحادثة',
        pointsEarned: 7,
        errorType: 'unregistered_customer_request',
        training: 'تسجيل طلب العميل فور الوعد بالتوفير.',
      },
      {
        value: 'promised_not_registered',
        label: 'وعد بتوفير الصنف بدون تسجيل الطلب',
        pointsEarned: 0,
        errorType: 'unregistered_customer_request',
        forgottenCustomer: true,
        training: 'مخالفة عدم تسجيل طلب العميل: يجب تسجيل أي وعد أو احتياج فورًا.',
      },
      {
        value: 'wrong_or_incomplete',
        label: 'سجل اسم/تركيز/كمية خطأ أو بيانات ناقصة مؤثرة',
        pointsEarned: 0,
        errorType: 'unregistered_customer_request',
        training: 'تدريب على نموذج تسجيل طلبات العملاء.',
      },
      {
        value: 'arrived_no_contact',
        label: 'وصل الصنف ولم يتم التواصل مع العميل',
        pointsEarned: 0,
        errorType: 'unregistered_customer_request',
        forgottenCustomer: true,
        severe: true,
        training: 'تدريب على متابعة طلبات العملاء بعد وصول الصنف.',
      },
      {
        value: 'verbal_handoff',
        label: 'حوّل الطلب شفهيًا بدون تسجيل خطوة تالية',
        pointsEarned: 0,
        errorType: 'unregistered_customer_request',
        training: 'منع التحويل الشفهي بدون تسجيل داخل النظام.',
      },
    ],
  },
  {
    key: 'exceptional_followup_recognition',
    label: 'التعرف على فرصة متابعة استثنائية وتسجيلها',
    hint: 'ينطبق لو المحادثة فيها حالة تستاهل اهتمام خاص (روشتة جديدة، مريض مزمن، عميل مهم) — هل لاحظها الدكتور وسجّلها كطلب متابعة استثنائية؟',
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: 'registered_correctly',
    choices: [
      {
        value: 'registered_correctly',
        label: 'لاحظ الحالة وسجّلها كمتابعة استثنائية بسبب واضح ومفصّل',
        pointsEarned: 10,
        excellentCase: true,
      },
      {
        value: 'registered_generic',
        label: 'سجّلها لكن بسبب عام غير مفصّل',
        pointsEarned: 6,
        training: 'تدريب على توثيق سبب واضح ومفيد عند تسجيل متابعة استثنائية.',
      },
      {
        value: 'missed_opportunity',
        label: 'الحالة كانت واضحة ولم يسجّلها',
        pointsEarned: 0,
        errorType: 'missed_exceptional_followup',
        training:
          'تدريب على التعرف على الحالات المستحقة متابعة استثنائية (مريض مزمن / روشتة جديدة / عميل مهم) وتسجيلها فورًا.',
      },
    ],
  },
  {
    key: 'purchase_history_usage',
    label: 'استخدام تاريخ الشراء السابق للعميل',
    hint: 'ينطبق لو تاريخ شراء العميل متاح في النظام — هل استخدمه الدكتور في الترشيح أو التذكير بموعد دواء متكرر؟',
    maxPoints: 10,
    defaultApplies: false,
    defaultChoice: 'used_well',
    choices: [
      {
        value: 'used_well',
        label: 'استخدم تاريخ الشراء لترشيح مناسب أو تذكير بموعد الدواء',
        pointsEarned: 10,
      },
      {
        value: 'used_partial',
        label: 'أشار لتاريخ الشراء لكن بدون استفادة كاملة منه',
        pointsEarned: 6,
      },
      {
        value: 'ignored',
        label: 'تجاهل تاريخ الشراء رغم توفره ووضوح فائدته',
        pointsEarned: 0,
        errorType: 'ignored_purchase_history',
        training: 'تدريب على مراجعة تاريخ شراء العميل قبل الترشيح أو الرد.',
      },
    ],
  },
  {
    key: 'closing_message',
    label: 'رسالة الختام',
    hint: 'إغلاق محترم يحافظ على علاقة العميل بالصيدلية.',
    maxPoints: 5,
    defaultApplies: true,
    defaultChoice: 'official',
    choices: [
      { value: 'official', label: 'استخدم رسالة الختام الرسمية', pointsEarned: 5 },
      { value: 'respectful', label: 'ختام محترم قريب من الرسمي', pointsEarned: 3 },
      {
        value: 'none_completed',
        label: 'لا يوجد ختام رغم اكتمال المحادثة',
        pointsEarned: 0,
        training: 'تدريب على إنهاء المحادثة برسالة الختام الرسمية.',
      },
      {
        value: 'left_open',
        label: 'ترك العميل بدون إغلاق',
        pointsEarned: 0,
        training: 'تحسين متابعة نهاية المحادثة.',
      },
    ],
  },
];

/**
 * Criteria the owner removed (2026-12-29: using the customer's name). They stay in REVIEW_CRITERIA so
 * reviews saved before that still open with their own items, but no new review scores them.
 */
const RETIRED_CRITERIA: ReadonlySet<ReviewCriterionKey> = new Set<ReviewCriterionKey>(['customer_name']);
export const isRetiredCriterion = (key: ReviewCriterionKey) => RETIRED_CRITERIA.has(key);
export const ACTIVE_REVIEW_CRITERIA = REVIEW_CRITERIA.filter((criterion) => !isRetiredCriterion(criterion.key));

export const SEVERE_ERRORS: Record<
  SevereErrorKey,
  { label: string; points: number; errorType: ReviewErrorType; training: string }
> = {
  medical_error: {
    label: 'خطأ طبي مؤثر',
    points: -25,
    errorType: 'medical_error',
    training: 'تدريب دوائي عاجل ومراجعة مدير.',
  },
  invoice_error: {
    label: 'خطأ فاتورة',
    points: -15,
    errorType: 'invoice_error',
    training: 'مراجعة دقة الفاتورة قبل الإغلاق.',
  },
  delivery_error: {
    label: 'خطأ عنوان أو دليفري بسبب الدكتور',
    points: -15,
    errorType: 'delivery_error',
    training: 'تأكيد بيانات التوصيل قبل التنفيذ.',
  },
  wrong_price: {
    label: 'وعد بسعر أو خصم غير صحيح',
    points: -10,
    errorType: 'wrong_price',
    training: 'مراجعة سياسة الأسعار والعروض.',
  },
  promised_unavailable: {
    label: 'وعد بتوفر صنف وهو غير متوفر',
    points: -10,
    errorType: 'promised_unavailable',
    training: 'تأكيد التوفر قبل وعد العميل.',
  },
  request_not_registered: {
    label: 'عدم تسجيل طلب العميل',
    points: -15,
    errorType: 'unregistered_customer_request',
    training: 'تسجيل طلب العميل كاملًا فور الوعد بالتوفير أو المتابعة.',
  },
  insult: {
    label: 'إساءة واضحة للعميل',
    points: -25,
    errorType: 'poor_tone',
    training: 'تصعيد إداري بسبب إساءة للعميل.',
  },
};

const repeatPriority: ReviewErrorType[] = [
  'medical_error',
  'unregistered_customer_request',
  'poor_order_delay_handling',
  'forgotten_customer',
  'poor_tone',
  'invoice_error',
  'delivery_error',
  'missing_order_confirmation',
  'missed_sale',
  'missing_greeting',
  'missing_doctor_name',
  'wrong_price',
  'promised_unavailable',
  'missed_exceptional_followup',
  'ignored_purchase_history',
];

export function defaultReviewState(): ConversationReviewState {
  return REVIEW_CRITERIA.reduce((acc, criterion) => {
    acc[criterion.key] = {
      applies: criterion.defaultApplies,
      choice: criterion.defaultChoice,
      notes: '',
    };
    return acc;
  }, {} as ConversationReviewState);
}

export function defaultSevereErrors(): SevereErrorsState {
  return {
    medical_error: false,
    invoice_error: false,
    delivery_error: false,
    wrong_price: false,
    promised_unavailable: false,
    request_not_registered: false,
    insult: false,
  };
}

export function clampScore(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * أخطاء البند العادية لا يجب أن تُخصم مرتين:
 * مرة من درجة البند ومرة كـ extra penalty.
 * الـextra penalty محجوز للأخطاء التشغيلية/الجسيمة المثبتة فقط.
 */
const EXTRA_PENALTY_ERROR_TYPES = new Set<ReviewErrorType>([
  'medical_error',
  'invoice_error',
  'delivery_error',
  'forgotten_customer',
  'wrong_price',
  'promised_unavailable',
  'poor_order_delay_handling',
  'unregistered_customer_request',
]);

function shouldApplyExtraPenalty(type: ReviewErrorType, severe?: boolean) {
  if (type === 'poor_tone') return Boolean(severe);
  return EXTRA_PENALTY_ERROR_TYPES.has(type);
}

export function baseDoctorImpactFromScore(score: number) {
  // السلم المعتمد رسميًا من صاحب الصيدلية (نظام النقاط الجديد):
  // 96-100% = +6، 90-95% = +3، 85-89% = -3، 80-84% = -6، أقل من 80% = -10.
  if (score >= 96) return 6;
  if (score >= 90) return 3;
  if (score >= 85) return -3;
  if (score >= 80) return -6;
  return -10;
}

// أقصى خصم مسموح به لمحادثة واحدة (الأساسي + كل الأخطاء المحددة مجمّعة) قبل مضاعف أهمية العميل
export const MAX_CONVERSATION_PENALTY = -20;

export function conversationLevel(score: number) {
  if (score >= 95) return 'ممتازة';
  if (score >= 90) return 'قوية';
  if (score >= 85) return 'جيدة';
  if (score >= 80) return 'مقبولة';
  if (score >= 70) return 'تحتاج تحسين';
  if (score >= 60) return 'ضعيفة';
  return 'حرجة';
}

export function monthCycleFromDate(dateInput: Date | string = new Date()) {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  // The pharmacy cycle (26th → 25th) is a Cairo calendar rule; read the Cairo day explicitly so a
  // UTC server and a Cairo browser assign the same month_cycle.
  const { year, month, day } = cairoCalendarParts(date);
  const cycleDate = new Date(Date.UTC(year, month - 1 + (day >= 26 ? 1 : 0), 1));
  return `${cycleDate.getUTCFullYear()}-${String(cycleDate.getUTCMonth() + 1).padStart(2, '0')}`;
}

function scoreReason(score: number) {
  if (score >= 95) return 'تقييم محادثة ممتاز';
  if (score >= 90) return 'تقييم محادثة قوي';
  if (score >= 85) return 'تقييم محادثة جيد بدون تأثير نقاط';
  if (score >= 80) return 'تقييم محادثة أقل من 85';
  if (score >= 70) return 'تقييم محادثة أقل من 80';
  if (score >= 60) return 'تقييم محادثة ضعيف';
  return 'تقييم محادثة حرج';
}

export function evaluateConversationReview(
  state: ConversationReviewState,
  severeErrors: SevereErrorsState,
  _customerType?: CustomerType | string | null
): ConversationReviewResult {
  const reviewItems: ReviewItemSummary[] = [];
  let earnedPoints = 0;
  let totalApplicablePoints = 0;
  let totalApplicableItems = 0;
  let forgottenCustomer = false;
  let missedSalesOpportunity = false;
  let successfulCrossSell = false;
  let handledAngryCustomerWell = false;
  let excellentCase = false;
  let hasSevereError = false;
  const extraPenaltyMap = new Map<
    ReviewErrorType,
    { key: ReviewErrorType; label: string; points: number }
  >();

  for (const criterion of REVIEW_CRITERIA) {
    const item = state[criterion.key];
    const choice =
      criterion.choices.find((row) => row.value === item?.choice) || criterion.choices[0];
    const applies = Boolean(item?.applies);
    if (applies) {
      totalApplicableItems += 1;
      totalApplicablePoints += criterion.maxPoints;
      earnedPoints += choice.pointsEarned;
      if (choice.forgottenCustomer) forgottenCustomer = true;
      if (choice.missedSale) missedSalesOpportunity = true;
      if (choice.successfulCrossSell) successfulCrossSell = true;
      if (choice.handledAngryCustomerWell) handledAngryCustomerWell = true;
      if (choice.excellentCase) excellentCase = true;
      if (choice.severe) hasSevereError = true;
      if (
        choice.errorType &&
        choice.pointsEarned === 0 &&
        shouldApplyExtraPenalty(choice.errorType, choice.severe)
      ) {
        const extra = extraPenaltyForError(choice.errorType, choice.severe);
        // لو نفس نوع الخطأ اتسجل من معيار تاني بدرجة أخف، ناخد الأشد (الأقل نقاطًا) مش آخر واحد بالترتيب.
        const existing = extraPenaltyMap.get(extra?.key as ReviewErrorType);
        if (extra && (!existing || extra.points < existing.points))
          extraPenaltyMap.set(extra.key, extra);
      }
    }
    reviewItems.push({
      key: criterion.key,
      label: criterion.label,
      applies,
      selectedOption: choice.label,
      pointsEarned: applies ? choice.pointsEarned : 0,
      maxPoints: criterion.maxPoints,
      notes: item?.notes || '',
      errorType: applies ? choice.errorType : undefined,
    });
  }

  for (const [key, active] of Object.entries(severeErrors) as Array<[SevereErrorKey, boolean]>) {
    if (!active) continue;
    const severe = SEVERE_ERRORS[key];
    hasSevereError = true;
    extraPenaltyMap.set(severe.errorType, {
      key: severe.errorType,
      label: severe.label,
      points: severe.points,
    });
  }

  const finalScore =
    totalApplicablePoints > 0 ? clampScore((earnedPoints / totalApplicablePoints) * 100) : 100;
  const baseDoctorImpact = baseDoctorImpactFromScore(finalScore);
  const extraPenalties = Array.from(extraPenaltyMap.values());
  const extraPenaltyPoints = extraPenalties.reduce((sum, penalty) => sum + penalty.points, 0);
  // سقف الخصم: أي محادثة واحدة ميتخصمش منها أكتر من -20 حتى لو فيها أكتر من خطأ مجمّع
  const rawDoctorPointsImpact = Math.max(
    MAX_CONVERSATION_PENALTY,
    baseDoctorImpact + extraPenaltyPoints
  );
  // مضاعف أهمية العميل اتلغى بطلب صاحب الصيدلية — نقاط تقييم المحادثة بقت
  // ثابتة لكل العملاء بغض النظر عن تصنيفهم (عادي/مهم/مهم جدًا). الدالة
  // المشتركة (customerWeightMultiplier) لسه مستخدمة في مكان مختلف تمامًا
  // (نقاط تسجيل طلب متابعة استثنائية للدكتور)، فمتعمدين مانلغيهاش هي نفسها،
  // بس وقفنا استخدامها هنا في تقييم المحادثات تحديدًا.
  const appliedCustomerWeightMultiplier = 1;
  const doctorPointsImpact = rawDoctorPointsImpact;
  const impactStatus: 'approved' | 'pending' =
    doctorPointsImpact < 0 || hasSevereError ? 'pending' : 'approved';
  const impactLabel =
    doctorPointsImpact > 0
      ? `+${doctorPointsImpact} نقاط حافز`
      : doctorPointsImpact < 0
        ? `${doctorPointsImpact} نقاط خصم`
        : '0 — لا يوجد تأثير على النقاط';

  const appliedSorted = reviewItems
    .filter((item) => item.applies)
    .sort((a, b) => a.pointsEarned / a.maxPoints - b.pointsEarned / b.maxPoints);
  const positives = reviewItems.filter(
    (item) => item.applies && item.pointsEarned === item.maxPoints
  );
  const negative = appliedSorted.find((item) => item.pointsEarned < item.maxPoints);
  const errorTypes = reviewItems.map((item) => item.errorType).filter(Boolean) as ReviewErrorType[];
  extraPenalties.forEach((penalty) => errorTypes.push(penalty.key));
  const repeatErrorType = repeatPriority.find((type) => errorTypes.includes(type)) || null;
  const mainNegativeReason =
    extraPenalties[0]?.label ||
    (negative ? `${negative.label}: ${negative.selectedOption}` : scoreReason(finalScore));
  const mainPositiveReason = positives[0]
    ? `${positives[0].label}: ${positives[0].selectedOption}`
    : 'لا توجد نقطة إيجابية كاملة بارزة';
  const weakestTraining =
    appliedSorted
      .map((item) => {
        const criterion = REVIEW_CRITERIA.find((row) => row.key === item.key);
        const choice = criterion?.choices.find((row) => row.label === item.selectedOption);
        return choice?.training || (item.errorType ? trainingByErrorType(item.errorType) : '');
      })
      .find(Boolean) ||
    (repeatErrorType
      ? trainingByErrorType(repeatErrorType)
      : 'لا توجد توصية تدريب واضحة، استمر في متابعة جودة المحادثات.');

  return {
    finalScore,
    earnedPoints,
    totalApplicablePoints,
    totalApplicableItems,
    totalNotApplicableItems: REVIEW_CRITERIA.length - totalApplicableItems,
    baseDoctorImpact,
    extraPenaltyPoints,
    doctorPointsImpact,
    appliedCustomerWeightMultiplier,
    impactStatus,
    impactLabel,
    impactReason: scoreReason(finalScore),
    level: conversationLevel(finalScore),
    mainPositiveReason,
    mainNegativeReason,
    trainingRecommendation: weakestTraining,
    hasSevereError,
    forgottenCustomer,
    missedSalesOpportunity,
    successfulCrossSell,
    handledAngryCustomerWell,
    excellentCase,
    repeatErrorType,
    reviewItems,
    extraPenalties,
  };
}

function extraPenaltyForError(type: ReviewErrorType, severe?: boolean) {
  const map: Partial<
    Record<ReviewErrorType, { key: ReviewErrorType; label: string; points: number }>
  > = {
    medical_error: { key: 'medical_error', label: 'خطأ طبي مؤثر', points: -25 },
    invoice_error: { key: 'invoice_error', label: 'خطأ فاتورة', points: -15 },
    delivery_error: {
      key: 'delivery_error',
      label: 'خطأ عنوان أو دليفري بسبب الدكتور',
      points: -15,
    },
    forgotten_customer: {
      key: 'forgotten_customer',
      label: 'نسيان العميل بعد وعد بالمتابعة',
      points: -10,
    },
    // أسلوب سيء عادي (جاف / غير لائق بدرجة بسيطة) يفرق عن إساءة صريحة موسومة severe —
    // بدل ما الاتنين ياخدوا نفس الخصم رغم اختلاف الخطورة الواضح بينهم.
    poor_tone: {
      key: 'poor_tone',
      label: severe ? 'إساءة صريحة للعميل' : 'سوء أسلوب مؤثر',
      points: severe ? -20 : -10,
    },
    missed_sale: { key: 'missed_sale', label: 'إضاعة فرصة بيع واضحة', points: -10 },
    missing_order_confirmation: {
      key: 'missing_order_confirmation',
      label: 'عدم تأكيد بيانات الطلب',
      points: -10,
    },
    wrong_price: { key: 'wrong_price', label: 'وعد بسعر أو خصم غير صحيح', points: -10 },
    promised_unavailable: {
      key: 'promised_unavailable',
      label: 'وعد بتوفر صنف وهو غير متوفر',
      points: -10,
    },
    poor_order_delay_handling: {
      key: 'poor_order_delay_handling',
      label: 'سوء التعامل مع تأخير الأوردر',
      points: severe ? -20 : -10,
    },
    unregistered_customer_request: {
      key: 'unregistered_customer_request',
      label: 'عدم تسجيل طلب العميل',
      points: severe ? -20 : -15,
    },
  };
  return map[type] || null;
}

export function trainingByErrorType(type: ReviewErrorType) {
  const map: Record<ReviewErrorType, string> = {
    forgotten_customer: 'تدريب على متابعة العملاء وعدم ترك العميل بعد وعد بالرجوع.',
    missing_greeting: 'تدريب على استخدام رسالة الترحيب الرسمية وذكر اسم الدكتور.',
    missing_doctor_name: 'تدريب على تقديم النفس في بداية المحادثة لزيادة ثقة العميل.',
    poor_tone: 'تدريب على الأسلوب الودود وإدارة العميل الغاضب.',
    medical_error: 'تدريب على الاستشارة الآمنة وحدود الرد الصيدلي.',
    invoice_error: 'تدريب على مراجعة بيانات الفاتورة قبل الإغلاق.',
    delivery_error: 'تدريب على تأكيد العنوان والرقم وموعد التوصيل.',
    missed_sale: 'تدريب على إغلاق الطلب والـ Cross-selling بدون ضغط.',
    missing_order_confirmation: 'تدريب على قائمة تأكيد بيانات الطلب.',
    wrong_price: 'مراجعة سياسة الأسعار والعروض قبل الوعد للعميل.',
    promised_unavailable: 'تأكيد التوفر من السيستم أو الفرع قبل إبلاغ العميل.',
    poor_order_delay_handling:
      'تدريب على بروتوكول تأخير الأوردر: إبلاغ، اعتذار، وقت واقعي، متابعة حتى التنفيذ.',
    unregistered_customer_request:
      'تدريب على تسجيل طلب العميل كاملًا وعدم الوعد بتوفير صنف بدون تسجيله.',
    missed_exceptional_followup:
      'تدريب على التعرف على الحالات المستحقة متابعة استثنائية (مريض مزمن / روشتة جديدة / عميل مهم) وتسجيلها فورًا.',
    ignored_purchase_history: 'تدريب على مراجعة تاريخ شراء العميل قبل الترشيح أو الرد.',
  };
  return map[type];
}
