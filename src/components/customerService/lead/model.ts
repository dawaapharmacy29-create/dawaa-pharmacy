import type { LeadBonusInput, LeadTaskInput } from '@/lib/customerServiceTasks/leadPlan';

// شكل بيانات صفحات المسئولة. الصفحات بتقرا من هنا وبتنده على LeadActions، من غير ما تعرف البيانات جاية منين.
export type Complaint = {
  id: string;
  branch: string;
  code: string | null;
  name: string | null;
  phone: string | null;
  body: string;
  ageHours: number;
  reply: string | null;
  replyLate?: boolean;
  fix: string | null;
  closed: boolean;
};
export type Opinion = { id: string; name: string; kind: string; body: string };
export type LeadRequest = {
  id: string;
  branch: string;
  code: string;
  name: string;
  phone: string | null;
  items: string;
  doctor: string;
  ageHours: number;
  team: string | null;
  reminded: boolean;
  answer: string | null;
  note: string;
};
export type VipState = 'todo' | 'retry' | 'waiting' | 'answered' | 'bought';
export type Contact = { when: string; text: string };
export type Vip = {
  id: string;
  branch: string;
  code: string;
  name: string;
  phone: string;
  why: string;
  say: string;
  tag: string;
  spendYear: number;
  spendMonth: number;
  spendPrev: number;
  every: number;
  lastDays: number;
  items: string[];
  state: VipState;
  history: Contact[];
  next: string | null;
};
export type GroupMessage = {
  id: string;
  branch: string;
  doctor: string;
  ageHours: number;
  kind: string;
  body: string;
  code: string | null;
  guesses: Array<{ code: string; name: string }>;
  action: string | null;
};
export type QualityItem = {
  id: string;
  branch: string;
  kind: string;
  recorded: string;
  after: string;
  result: string | null;
  note: string;
};
export type BranchTeam = {
  branch: string;
  done: number;
  total: number;
  sheet: string;
  ok: boolean;
  reminded: boolean;
};
export type Chat = {
  id: string;
  doctor: string;
  branch: string;
  customer: string;
  auto: string[];
  messages: Array<{ me: boolean; text: string }>;
  score: number | null;
};
export type CameraSale = {
  id: string;
  origin: 'program' | 'picked';
  doctor: string;
  branch: string;
  when: string;
  net: number;
  items: number;
  left: string;
  score: number | null;
  note: string | null;
};
export type LeadState = {
  /** آخر حاجة اتسجلت وينفع يترجع فيها. */
  last: string | null;
  elapsed: number;
  periodLabel: string;
  /** أول أسبوع: المبلغ المتوقع لسه مالوش معنى. */
  early: boolean;
  tasks: LeadTaskInput[];
  today: Record<string, string>;
  bonuses: LeadBonusInput[];
  conversations: { done: number; target: number; floor: number; today: number };
  camera: { done: number; target: number; floor: number };
  complaints: Complaint[];
  opinions: Opinion[];
  opinionsTarget: number;
  opinionsDone: number;
  requests: LeadRequest[];
  /** رسايل في الجروب من غير عميل: للعلم بس، برّه النسبة. */
  looseRequests: Array<{ id: string; branch: string; body: string }>;
  vips: Vip[];
  vipToday: number;
  groups: GroupMessage[];
  quality: QualityItem[];
  team: BranchTeam[];
  chats: Chat[];
  cameraSales: CameraSale[];
  cameraChoices: CameraSale[];
};
export type LeadActions = {
  undo(): void;
  contact(kind: 'call' | 'whatsapp', phone: string): void;
  linkComplaint(id: string, code: string): string | null;
  replyComplaint(id: string, text: string): void;
  closeComplaint(id: string, fix: string, happy: boolean): void;
  addOpinion(code: string, kind: string, body: string): string | null;
  answerRequest(id: string, answer: string, note: string): void;
  remindRequest(id: string): void;
  logVip(
    id: string,
    reach: 'answered' | 'whatsapp' | 'no_answer',
    outcome: string,
    note: string,
    next: string | null
  ): void;
  routeGroup(id: string, action: string, code: string | null): void;
  rateQuality(id: string, result: string, note: string): void;
  remindTeam(branch: string): void;
  rateChat(id: string, score: number, note: string, toDoctor: boolean): void;
  skipChat(id: string, why: string): void;
  rateCamera(id: string, score: number, note: string): void;
  swapCamera(id: string, why: string): void;
  pickCamera(id: string): void;
};
