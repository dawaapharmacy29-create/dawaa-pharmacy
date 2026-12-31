// مهام المالك للموظفين على تليجرام. كل قرار (مين مربوط، والمهمة لمين) في القاعدة، وهنا الكلام والأزرار بس.
export type Bag = Record<string, any>;
export type Bot = {
  rpc: (action: string, args: Bag) => Promise<any>;
  /** بيرمي Error('telegram_http_<status>') لو تليجرام رفض. */
  tg: (action: string, body: Bag) => Promise<any>;
  sha: (value: string) => Promise<string>;
  tag: (uid: number) => Promise<string>;
  hide: (uid: number, tag: string) => Promise<string>;
  show: (cipher: string, tag: string) => Promise<number>;
  toOwner: (text: string, quiet: boolean, markup?: Bag) => Promise<number>;
  webhook: { url: string; secret: () => Promise<string> };
};
const APP = 'https://dawaa-pharmacy.vercel.app';
const line = (v: unknown, max = 300) =>
  Array.from(String(v ?? ''), (c) => (c.charCodeAt(0) < 32 && c !== '\n' ? ' ' : c))
    .join('')
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim()
    .slice(0, max);
const day = (iso: string) => iso.split('-').reverse().join('/');
export function hour(value: string) {
  const [h, m] = value.split(':').map(Number);
  return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? ' ص' : ' م');
}
const due = (b: Bag) =>
  b.due_on ? '⏰ الموعد: ' + day(b.due_on) + (b.due_time ? ' قبل ' + hour(b.due_time) : '') : '';
const title = (b: Bag) => (b.hidden ? 'مهمة تفاصيلها في التطبيق' : line(b.title));
export const buttons = (item: string, v: number, state = 'new') => ({
  inline_keyboard: [
    [
      { text: '✅ خلصت', callback_data: ['k', 'done', item, v].join('|') },
      { text: '⚠️ فيه مشكلة', callback_data: ['k', 'blocked', item, v].join('|') },
    ],
    ...(state === 'new'
      ? [[{ text: '▶️ بدأت فيها', callback_data: ['k', 'doing', item, v].join('|') }]]
      : []),
  ],
});
const taskText = (head: string, b: Bag) =>
  [
    head,
    title(b),
    b.hidden ? 'افتح التطبيق عشان تشوف التفاصيل: ' + APP : line(b.details, 3000),
    due(b),
  ]
    .filter(Boolean)
    .join('\n');
const states: Record<string, string> = {
  new: 'لسه مفيش رد',
  doing: 'بدأ الشغل فيها',
  done: 'خلصت',
  blocked: 'فيها مشكلة',
};

const HINT = '\n↩️ للرد: اعمل رد (Reply) على الرسالة دي، وهوصّل كلامك.';
/** نص رسالة الموظف أو المالك حسب نوعها. */
export function compose(kind: string, b: Bag): string {
  if (kind === 'test')
    return TEST + 'دي الرسالة اللي هتوصل للموظف. جرّب الأزرار.\n\n' + compose('task', sample);
  if (kind === 'task')
    return taskText(
      b.again ? '✏️ الإدارة عدّلت المهمة دي. ده المطلوب دلوقتي' : '📌 مهمة جديدة من الإدارة',
      b
    );
  if (kind === 'remind') return taskText('🔔 تذكير: المهمة دي مستنية ردك', b);
  if (kind === 'due') return taskText('⏳ فاضل أقل من ساعة على موعد المهمة', b);
  if (kind === 'recall') return 'المهمة دي اتلغت، ومش محتاجة منك حاجة:\n' + title(b);
  if (kind === 'linked')
    return (
      '🔗 ' +
      line(b.name) +
      ' ربط تليجرام' +
      (b.shown ? ' باسم «' + line(b.shown, 80) + '»' : '') +
      '.\nلو ده مش الشخص الصح، افصله من صفحة المهام في يوسف.'
    );
  if (kind === 'reply')
    return [
      (b.state === 'done' ? '✅ ' : '⚠️ ') +
        line(b.name) +
        ': ' +
        (b.state === 'done' ? 'المهمة خلصت' : 'فيه مشكلة ومحتاج ردك'),
      title(b),
      b.note ? '«' + line(b.note, 1000) + '»' : '',
      b.state === 'blocked' ? HINT : '',
      b.hidden ? 'التفاصيل في التطبيق: ' + APP + '/youssef' : '',
    ]
      .filter(Boolean)
      .join('\n');
  if (kind === 'late')
    return (
      '🕒 عدّى الموعد والمهمة لسه ماخلصتش\n' +
      line(b.name) +
      ': ' +
      title(b) +
      '\n' +
      states[b.state] +
      '. ' +
      due(b) +
      '\n' +
      HINT
    );
  if (kind === 'silent')
    return '🔕 مفيش رد من ' + line(b.name) + ' بعد التذكير\n' + title(b) + '\n' + HINT;
  if (kind === 'answer')
    return (
      '💬 رد الإدارة على: ' +
      title(b) +
      '\n«' +
      line(b.answer, 1000) +
      '»\n\nلو لسه فيه مشكلة، اضغط «فيه مشكلة» واكتبها.'
    );
  if (kind === 'summary') {
    const rows: Bag[] = b.rows;
    const part = (head: string, list: Bag[]) =>
      list.length
        ? '\n' +
          head +
          ' (' +
          list.length +
          ')\n' +
          list.map((r) => '• ' + line(r.name, 60) + ': ' + title(r).slice(0, 110)).join('\n')
        : '';
    const open = rows.filter((r) => r.state !== 'done');
    return (
      '📋 مهام الفريق • ' +
      day(b.day) +
      part(
        '✅ خلصت',
        rows.filter((r) => r.state === 'done')
      ) +
      part(
        '⚠️ فيها مشكلة',
        open.filter((r) => r.state === 'blocked')
      ) +
      part(
        '🕒 متأخرة',
        open.filter((r) => r.state !== 'blocked' && r.late)
      ) +
      part(
        '⏳ لسه شغالة',
        open.filter((r) => r.state === 'doing' && !r.late)
      ) +
      part(
        '🔕 من غير رد',
        open.filter((r) => r.state === 'new' && !r.late)
      ) +
      '\n\n«خلصت» كلام الموظف. راجعها واقفلها من التطبيق.'
    ).slice(0, 4000);
  }
  throw Error('kind');
}

const say = (bot: Bot, uid: number, text: string, markup?: Bag, quiet = false) =>
  bot.tg('sendMessage', {
    chat_id: uid,
    text: text.slice(0, 4000),
    protect_content: true,
    disable_notification: quiet,
    link_preview_options: { is_disabled: true },
    ...(markup ? { reply_markup: markup } : {}),
  });

// تجربة المالك على نفسه: نفس الرسايل، من غير أي قراءة أو كتابة في المهام.
const TEST = '🧪 تجربة • ';
const ASK = TEST + 'اكتب المشكلة في رسالة واحدة';
const sample: Bag = {
  name: 'موظف تجربة',
  title: 'مراجعة نواقص الفرع',
  details: 'مهمة تجريبية، مش مطلوب تنفيذها.',
};
const REPORT = TEST + 'اللي بيوصلك لما الموظف يبلّغ عن مشكلة:';
const testButtons = {
  inline_keyboard: [
    [
      { text: '✅ خلصت', callback_data: 't|done' },
      { text: '⚠️ فيه مشكلة', callback_data: 't|blocked' },
    ],
    [{ text: '▶️ بدأت فيها', callback_data: 't|doing' }],
  ],
};
/** زرار أو رد يخص التجربة من المالك نفسه. false = رسالة عادية ليوسف. */
export async function ownerTest(update: Bag, bot: Bot): Promise<boolean> {
  const press = update.callback_query;
  if (press) {
    await bot.tg('answerCallbackQuery', { callback_query_id: String(press.id) }).catch(() => {});
    if (press.message?.chat?.type !== 'private' || press.message.chat.id !== press.from.id)
      return true;
    const state = String(press.data || '').match(/^t\|(done|blocked|doing)$/)?.[1];
    if (state === 'blocked') await bot.toOwner(ASK, false, { force_reply: true });
    if (state === 'doing')
      await bot.toOwner(
        TEST + 'رد الموظف اتسجل: بدأ الشغل. مابيوصلكش إشعار بيها. اضغط «خلصت» عشان تكمّل.',
        false
      );
    if (state === 'done') {
      await bot.toOwner(
        TEST + 'اللي بيوصلك لما الموظف يخلص:\n\n' + compose('reply', { ...sample, state: 'done' }),
        false
      );
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
      const rows = [
        { ...sample, state: 'done' },
        { name: 'موظف تاني', title: 'مهمة تجريبية متأخرة', state: 'new', late: true },
      ];
      await bot.toOwner(
        TEST + 'وده شكل ملخص ٩ بالليل:\n\n' + compose('summary', { day, rows }),
        false
      );
    }
    return true;
  }
  const m = update.message;
  const about = m?.reply_to_message;
  if (!about?.from?.is_bot || typeof m.text !== 'string') return false;
  if (String(about.text || '').startsWith(REPORT)) {
    await bot.toOwner(
      TEST +
        'اللي بيوصل للموظف لما ترد:\n\n' +
        compose('answer', { ...sample, answer: m.text }) +
        '\n\n— وبعدها بيوصلك: ' +
        delivered(sample.name),
      false
    );
    return true;
  }
  if (about.text !== ASK) return false;
  await bot.toOwner(
    REPORT + '\n\n' + compose('reply', { ...sample, state: 'blocked', note: m.text }),
    false
  );
  return true;
}

const delivered = (name: unknown) => '✅ ردك اتبعت لـ ' + line(name, 60) + '.';
const refused: Record<string, string> = {
  off: 'الإرسال للموظفين مقفول دلوقتي، فردك ماتبعتش.',
  text: 'بوصّل الكلام المكتوب بس. ردك ماتبعتش، اكتبه في رسالة.',
  long: 'الرد طويل وماتبعتش. خليه أقصر من 1000 حرف.',
  private:
    'ردك فيه رقم طويل أو كلام عن مرتبات، فماتبعتش على تليجرام. اكتبه في تفاصيل المهمة من التطبيق.',
  gone: 'المهمة دي اتقفلت أو اتعدلت بعد الرسالة، فردك ماتبعتش.',
  unlinked: 'الموظف مش مربوط بتليجرام دلوقتي، فردك ماتبعتش.',
};
/** المالك رد على رسالة مهمة. false = رسالة عادية ليوسف. الهوية متأكدة قبل ما نوصل هنا. */
export async function ownerAnswer(update: Bag, bot: Bot): Promise<boolean> {
  const m = update.message;
  const about = m?.reply_to_message;
  if (
    !Number.isSafeInteger(update.update_id) ||
    !about?.from?.is_bot ||
    !Number.isSafeInteger(about.message_id) ||
    m.from?.is_bot !== false ||
    m.chat?.type !== 'private' ||
    m.chat.id !== m.from.id ||
    m.sender_chat ||
    m.forward_origin ||
    m.via_bot ||
    !Number.isSafeInteger(m.date) ||
    Math.abs(Date.now() / 1000 - m.date) > 3600
  )
    return false;
  const r = await bot.rpc('answer', {
    message: about.message_id,
    update: update.update_id,
    text: typeof m.text === 'string' ? m.text : '',
  });
  if (!r) return false;
  // التأكيد بيطلع بعد ما تليجرام يستلم الرسالة، مش هنا.
  if (r.error) await bot.toOwner('⚠️ ' + refused[r.error], false);
  return true;
}

/** يبعت اللي في الطابور. ticket لمرة واحدة من القاعدة نفسها. */
export async function staffDispatch(ticket: string, bot: Bot) {
  if (!/^[a-f0-9]{64}$/.test(ticket)) return false;
  const job = await bot.rpc('claim', { hash: await bot.sha(ticket) });
  if (!job) return false;
  if (job.setup) {
    // أزرار الرد محتاجة نوع تحديث زيادة. نفس العنوان ونفس السر، من غير ما نمسح رسايل مستنية.
    try {
      const info = await bot.tg('getWebhookInfo', {});
      const kinds: string[] = info?.allowed_updates || [];
      if (info?.url !== bot.webhook.url) throw Error('webhook_url');
      if (kinds.length && !kinds.includes('callback_query'))
        await bot.tg('setWebhook', {
          url: info.url,
          secret_token: await bot.webhook.secret(),
          allowed_updates: [...kinds, 'callback_query'],
          ...(info.max_connections ? { max_connections: info.max_connections } : {}),
        });
      await bot.rpc('webhook_ok', {});
    } catch {
      // من غير الأزرار الموظف مش هيعرف يرد، فمابنبعتش حاجة ونجرب في اللفة الجاية.
      for (const row of job.rows as Bag[])
        await bot.rpc('result', { id: row.id, state: 'refused' });
      return false;
    }
  }
  for (const row of job.rows as Bag[]) {
    let state = 'unknown';
    let message: number | null = null;
    try {
      const text = compose(row.kind, row.body);
      if (row.staff) {
        const uid = await bot.show(row.cipher, row.tag);
        const actions = ['task', 'remind', 'due'].includes(row.kind)
          ? buttons(row.item, row.v)
          : row.kind === 'answer'
            ? buttons(row.item, row.v, 'doing')
            : undefined;
        await say(bot, uid, text, actions, row.quiet);
      } else
        message = await bot.toOwner(text, row.quiet, row.kind === 'test' ? testButtons : undefined);
      state = 'sent';
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (row.staff && code === 'telegram_http_403') state = 'blocked';
      else if (/^telegram_http_(400|403|429)$/.test(code)) state = 'refused';
    }
    const end = await bot.rpc('result', { id: row.id, state, message });
    if (row.kind !== 'answer' || (end?.phase === 'queued' && end.attempt > 1)) continue;
    const name = line(row.body.name, 60);
    await bot
      .toOwner(
        end?.phase === 'sent'
          ? delivered(name)
          : end?.phase === 'queued'
            ? '⏳ تليجرام مااستلمش ردك لـ ' + name + ' لسه. هجرب تاني كل 10 دقايق.'
            : end?.phase === 'failed'
              ? '⚠️ ردك ماوصلش لـ ' + name + '. كلمه بطريقة تانية.'
              : '⚠️ مش متأكد إن ردك وصل لـ ' + name + '. اتأكد منه.',
        row.quiet
      )
      .catch(() => {});
  }
  return true;
}

async function showTasks(bot: Bot, uid: number, tasks: Bag[], hello = '') {
  await say(
    bot,
    uid,
    hello +
      (tasks.length
        ? 'عندك ' +
          (tasks.length === 1
            ? 'مهمة واحدة مفتوحة:'
            : tasks.length === 2
              ? 'مهمتين مفتوحين:'
              : tasks.length + ' مهام مفتوحة:')
        : 'مفيش مهام مفتوحة عندك دلوقتي.')
  );
  for (const t of tasks)
    await say(
      bot,
      uid,
      taskText('📌 ' + (t.state === 'new' ? 'مستنية ردك' : states[t.state]), t),
      buttons(t.id, t.v, t.state)
    );
}

/** رسالة أو زرار من أي حد غير المالك. الغريب مابيترضش عليه. */
export async function staffUpdate(update: Bag, bot: Bot) {
  const seq = update.update_id;
  const press = update.callback_query;
  const from = press?.from ?? update.message?.from;
  const chat = press?.message?.chat ?? update.message?.chat;
  const uid = from?.id;
  if (
    !Number.isSafeInteger(seq) ||
    !Number.isSafeInteger(uid) ||
    from.is_bot !== false ||
    chat?.type !== 'private' ||
    chat.id !== uid
  )
    return;
  const tag = await bot.tag(uid);
  if (press) {
    const [k, state, item, v] = String(press.data || '').split('|');
    const valid =
      k === 'k' &&
      ['doing', 'done', 'blocked'].includes(state) &&
      /^[a-f0-9-]{36}$/.test(item || '') &&
      /^\d{13}$/.test(v || '');
    const r = valid ? await bot.rpc('press', { tag, update: seq, item, state, v }) : null;
    // بيقفل علامة التحميل على الزرار، حتى لو مفيش حاجة تتعمل.
    await bot.tg('answerCallbackQuery', { callback_query_id: String(press.id) }).catch(() => {});
    if (!r || r.dup) return;
    if (r.off)
      return void (await say(bot, uid, 'استقبال الردود هنا متوقف دلوقتي. رد من التطبيق: ' + APP));
    await say(
      bot,
      uid,
      r.ask
        ? 'اكتب المشكلة في رسالة واحدة، وهوصلها للإدارة.'
        : r.done === 'done'
          ? 'تمام، سجلت إنها خلصت ووصّلت الرد للإدارة. ✅'
          : r.done === 'doing'
            ? 'تمام، سجلت إن الشغل بدأ. لما تخلص اضغط «خلصت».'
            : 'المهمة دي اتقفلت أو اتعدلت. ابعت أي كلمة وأنا أعرض المهام الحالية.'
    );
    return;
  }
  const m = update.message;
  if (
    m.sender_chat ||
    m.via_bot ||
    !Number.isSafeInteger(m.date) ||
    Math.abs(Date.now() / 1000 - m.date) > 3600
  )
    return;
  const code = typeof m.text === 'string' && m.text.match(/^\/start s_([a-f0-9]{32})$/)?.[1];
  if (code) {
    const shown = line(
      [from.first_name, from.last_name].filter(Boolean).join(' ') +
        (from.username ? ' @' + from.username : ''),
      80
    );
    const r = await bot.rpc('link', {
      code: await bot.sha(code),
      tag,
      cipher: await bot.hide(uid, tag),
      shown,
    });
    if (r?.error || !r)
      return void (await say(
        bot,
        uid,
        r?.error === 'taken'
          ? 'حساب تليجرام ده مربوط بموظف تاني. كلم الإدارة.'
          : 'الرابط ده انتهى أو اتستخدم قبل كده. اطلب رابط جديد من الإدارة.'
      ));
    return showTasks(
      bot,
      uid,
      r.tasks,
      'أهلًا ' +
        line(r.name, 60) +
        ' 👋\nأنا يوسف، مساعد الإدارة في صيدليات دواء. هبعتلك المهام هنا، وترد بالزراير.\n\n'
    );
  }
  const r = await bot.rpc('message', {
    tag,
    update: seq,
    text: typeof m.text === 'string' ? m.text : '',
  });
  if (!r || r.dup) return;
  if (r.off)
    return void (await say(bot, uid, 'استقبال الردود هنا متوقف دلوقتي. رد من التطبيق: ' + APP));
  if (r.done === 'blocked')
    return void (await say(bot, uid, 'وصّلت المشكلة للإدارة. لما يوصل رد هبعتهولك هنا.'));
  if (r.done === 'gone')
    return void (await say(bot, uid, 'المهمة دي اتقفلت أو اتسحبت، فماسجلتش الرسالة.'));
  await showTasks(
    bot,
    uid,
    r.tasks,
    typeof m.text === 'string' ? '' : 'أنا بقرا الكلام المكتوب بس.\n'
  );
}
