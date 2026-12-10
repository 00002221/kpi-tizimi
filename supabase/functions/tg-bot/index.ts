// Kompaniya botining webhook'i: xodim botga /start yozadi → «📱 Raqamni yuborish» tugmasi →
// yuborilgan raqam (xodimning o'z raqami) tizimdagi raqamga mos kelsa, Telegram akkauntga ulanadi.
// Manzil: /functions/v1/tg-bot?c=<kompaniya id>. Telegram har so'rovda maxfiy belgini yuboradi
// (X-Telegram-Bot-Api-Secret-Token = sha256(bot tokeni)) — boshqa hech kim bu manzilga soxta xabar yubora olmaydi.
import { createClient } from 'npm:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
let key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
try {
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
  if (keys.default) key = keys.default
} catch { /* eski kalitlar */ }
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

const ok = () => new Response('ok')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const digits9 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-9)

async function sha256hex(s: string) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

type Lang = 'uz' | 'ru' | 'en'
const T = {
  share_btn: { uz: '📱 Raqamni yuborish', ru: '📱 Отправить номер', en: '📱 Send my number' },
  open_btn: { uz: '📍 Keldim', ru: '📍 Пришёл', en: '📍 Check in' },
  hello: {
    uz: "Assalomu alaykum! Bu — {company} KPI boti.\n\nUlanish uchun pastdagi «📱 Raqamni yuborish» tugmasini bosing. Raqamingiz tizimdagi raqamingiz bilan mos kelsa, Telegram akkauntingizga ulanadi: keyin botdan parolsiz kirasiz va eslatmalar shu yerga keladi.",
    ru: 'Здравствуйте! Это KPI-бот компании {company}.\n\nЧтобы подключиться, нажмите кнопку «📱 Отправить номер» внизу. Если номер совпадёт с номером в системе, Telegram подключится к аккаунту: вход без пароля, напоминания придут сюда.',
    en: "Hello! This is the {company} KPI bot.\n\nTo connect, tap «📱 Send my number» below. If it matches your number in the system, your Telegram is connected: password-free sign-in and reminders here.",
  },
  already: {
    uz: "Siz ulangansiz, {name}. Kelganingizni belgilash uchun «📍 Keldim» tugmasini bosing.",
    ru: 'Вы уже подключены, {name}. Чтобы отметить приход, нажмите «📍 Пришёл».',
    en: "You're already connected, {name}. Tap «📍 Check in» to check in.",
  },
  linked: {
    uz: "✅ Telegram ulandi, {name}!\n\nEndi shu yerga kelish va ketish tasdig'i, eslatmalar, avans va oy yakuni haqida xabarlar keladi. «📍 Keldim» tugmasi orqali parolsiz kirasiz.",
    ru: '✅ Telegram подключён, {name}!\n\nСюда будут приходить подтверждения прихода и ухода, напоминания, авансы и итоги месяца. Через «📍 Пришёл» вход без пароля.',
    en: "✅ Telegram connected, {name}!\n\nYou'll get check-in/out confirmations, reminders, advances and monthly summaries here. «📍 Check in» signs you in without a password.",
  },
  not_own: {
    uz: "Iltimos, o'z raqamingizni pastdagi «📱 Raqamni yuborish» tugmasi orqali yuboring.",
    ru: 'Пожалуйста, отправьте свой номер кнопкой «📱 Отправить номер» внизу.',
    en: 'Please send your own number with the «📱 Send my number» button below.',
  },
  not_found: {
    uz: "Telegram raqamingiz: {phone}\nBu raqam kompaniya xodimlari orasida topilmadi.\n\nTizimda boshqa raqamingiz yozilgan bo'lishi mumkin. Ikki yo'l bor:\n• rahbaringiz Xodimlar bo'limida raqamingizni {phone} ga o'zgartirsin, keyin qayta yuboring;\n• yoki «📍 Keldim» tugmasi orqali email va parol bilan bir marta kiring — Telegram avtomatik ulanadi.",
    ru: 'Ваш номер в Telegram: {phone}\nЭтот номер не найден среди сотрудников компании.\n\nВозможно, в системе указан другой номер. Варианты:\n• руководитель меняет ваш номер в разделе «Сотрудники» на {phone}, затем отправьте снова;\n• или войдите один раз по email и паролю через «📍 Пришёл» — Telegram подключится автоматически.',
    en: "Your Telegram number: {phone}\nThis number isn't on the company's employee list.\n\nThe system may have a different number for you. Either:\n• your manager changes your number under Employees to {phone}, then send it again;\n• or sign in once with email and password via «📍 Check in» — Telegram connects automatically.",
  },
  typed: {
    uz: "Raqamni yozib yuborish bilan ulanib bo'lmaydi — Telegram raqam sizniki ekanini tasdiqlashi kerak.\n\nPastdagi «📱 Raqamni yuborish» tugmasini bosing.",
    ru: 'Номер, набранный текстом, не подходит — Telegram должен подтвердить, что номер ваш.\n\nНажмите кнопку «📱 Отправить номер» внизу.',
    en: "A typed number can't be used — Telegram has to confirm the number is yours.\n\nTap «📱 Send my number» below.",
  },
  menu_stats: { uz: '📊 Natijalarim', ru: '📊 Мои итоги', en: '📊 My results' },
  menu_profile: { uz: '👤 Profil', ru: '👤 Профиль', en: '👤 Profile' },
  out_btn: { uz: '🏁 Ketdim', ru: '🏁 Ушёл', en: '🏁 Check out' },
  help: {
    uz: "Buyruqlar:\n/bugun — bugungi holatim (kelgan-ketgan vaqt)\n/oy — shu oy natijalarim va oylik\n/start — asosiy menyu\n\nKelganingizni belgilash: pastdagi «📍 Keldim» tugmasi. Eslatmalar va tasdiqlar shu chatga keladi.",
    ru: 'Команды:\n/bugun — мой статус сегодня (приход и уход)\n/oy — итоги месяца и зарплата\n/start — главное меню\n\nОтметить приход: кнопка «📍 Пришёл» внизу. Напоминания и подтверждения приходят в этот чат.',
    en: 'Commands:\n/bugun — my status today (check-in and out)\n/oy — this month and salary\n/start — main menu\n\nTo check in, use the «📍 Check in» button below. Reminders and confirmations arrive in this chat.',
  },
  many: {
    uz: "Bu raqam bir nechta xodimda yozilgan. Rahbaringizga ayting yoki «📍 Keldim» tugmasi orqali email va parol bilan kiring.",
    ru: 'Этот номер указан у нескольких сотрудников. Сообщите руководителю или войдите по email и паролю через «📍 Пришёл».',
    en: 'This number belongs to several employees. Tell your manager, or sign in with email and password via «📍 Check in».',
  },
}
const MONTHS: Record<Lang, string[]> = {
  uz: ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'],
  ru: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}
const money = (n: number, cur: string, lang: Lang) =>
  `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ${cur === 'UZS' ? ({ uz: "so'm", ru: 'сум', en: 'UZS' })[lang] : cur}`
const dur = (min: number, lang: Lang) => {
  const h = Math.floor(min / 60), m = min % 60
  const H = { uz: 'soat', ru: 'ч', en: 'h' }[lang], M = { uz: 'daqiqa', ru: 'мин', en: 'min' }[lang]
  return h ? `${h} ${H}${m ? ` ${m} ${M}` : ''}` : `${m} ${M}`
}

// /bugun — bugungi holat
// deno-lint-ignore no-explicit-any
function todayText(d: any, lang: Lang) {
  const [y, mo, da] = String(d.date).split('-').map(Number)
  const date = `${da}-${MONTHS[lang][mo - 1].toLowerCase()}`
  const L = {
    uz: { title: `📅 Bugun, ${date}`, off: 'Bugun dam olish kuni', hol: 'Bayram', work: 'Ish vaqti', inn: 'Keldingiz', out: 'Ketdingiz', not: 'hali belgilanmagan', ontime: 'vaqtida', late: 'kechikish', exc: 'Sababli kun', worked: 'Ishlagan vaqt' },
    ru: { title: `📅 Сегодня, ${date}`, off: 'Сегодня выходной', hol: 'Праздник', work: 'Рабочее время', inn: 'Приход', out: 'Уход', not: 'ещё не отмечен', ontime: 'вовремя', late: 'опоздание', exc: 'Уважительная причина', worked: 'Отработано' },
    en: { title: `📅 Today, ${date}`, off: 'Today is a day off', hol: 'Holiday', work: 'Work hours', inn: 'Checked in', out: 'Checked out', not: 'not yet', ontime: 'on time', late: 'late', exc: 'Excused', worked: 'Worked' },
  }[lang]
  void y
  const lines = [L.title]
  if (d.holiday != null) lines.push(`🎉 ${L.hol}${d.holiday ? `: ${d.holiday}` : ''}`)
  else if (!d.workday) lines.push(L.off)
  else lines.push(`${L.work}: ${d.work_start}–${d.work_end}`)
  if (d.status === 'excused' && !d.in) lines.push(L.exc)
  lines.push(`${L.inn}: ${d.in ? `${d.in} — ${d.status === 'late' ? `${L.late} ${dur(d.late ?? 0, lang)}` : L.ontime}` : L.not}`)
  if (d.in) lines.push(`${L.out}: ${d.out ?? L.not}`)
  if (d.worked) lines.push(`${L.worked}: ${dur(d.worked, lang)}`)
  return lines.join('\n')
}

// /oy — shu oy (hozirgacha)
// deno-lint-ignore no-explicit-any
function monthText(d: any, lang: Lang) {
  const mo = Number(String(d.month).split('-')[1])
  const L = {
    uz: { title: `📊 ${MONTHS.uz[mo - 1]} — hozirgacha`, on: '✅ Vaqtida', late: '⏰ Kechikkan', abs: '❌ Kelmagan', sal: 'Oylik (hozirgi hisob)', adv: 'Avans', hand: "Qo'lga", total: 'jami' },
    ru: { title: `📊 ${MONTHS.ru[mo - 1]} — на сегодня`, on: '✅ Вовремя', late: '⏰ Опозданий', abs: '❌ Пропусков', sal: 'Зарплата (текущий расчёт)', adv: 'Аванс', hand: 'К выплате', total: 'всего' },
    en: { title: `📊 ${MONTHS.en[mo - 1]} — so far`, on: '✅ On time', late: '⏰ Late', abs: '❌ Absent', sal: 'Salary (current estimate)', adv: 'Advance', hand: 'To be paid', total: 'total' },
  }[lang]
  const lines = [L.title, '', `${L.on}: ${d.on_time ?? 0}`,
    `${L.late}: ${d.late ?? 0}${d.late_min ? ` (${L.total} ${dur(d.late_min, lang)})` : ''}`, `${L.abs}: ${d.absent ?? 0}`]
  if (d.kpi_mode && d.kpi != null) lines.push(`KPI: ${Math.round(d.kpi)}%`)
  if (Number(d.base) > 0 && d.salary != null) {
    lines.push('', `${L.sal}: ${money(d.salary, d.currency, lang)}`)
    if (Number(d.advance) > 0) lines.push(`${L.adv}: −${money(Number(d.advance), d.currency, lang)}`, `${L.hand}: ${money(Math.max(0, d.salary - Number(d.advance)), d.currency, lang)}`)
  }
  return lines.join('\n')
}

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '')
const fmtPhone = (v: unknown) => {
  const d = String(v ?? '').replace(/\D/g, '')
  return d.length === 12 && d.startsWith('998') ? `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : `+${d}`
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok()
  const company = new URL(req.url).searchParams.get('c') ?? ''
  if (!UUID.test(company)) return ok()
  const { data: tg } = await db.from('company_telegram').select('bot_token').eq('company_id', company).maybeSingle()
  if (!tg?.bot_token) return ok()
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await sha256hex(tg.bot_token)) {
    return new Response('forbidden', { status: 403 })
  }

  const update = await req.json().catch(() => null)
  const msg = update?.message
  if (!msg || msg.chat?.type !== 'private' || !msg.from?.id) return ok() // guruhdagi xabarlar — e'tiborsiz

  const { data: co } = await db.from('companies').select('name, default_lang').eq('id', company).maybeSingle()
  const lang = (['uz', 'ru', 'en'].includes(co?.default_lang) ? co!.default_lang : 'uz') as Lang
  const { data: ps } = await db.from('platform_settings').select('app_url').maybeSingle()
  const appUrl = `${String(ps?.app_url ?? 'https://kpihub.uz').replace(/\/+$/, '')}/?tgc=${company}`

  const send = (text: string, markup?: unknown) => fetch(`https://api.telegram.org/bot${tg.bot_token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: msg.chat.id, text, ...(markup ? { reply_markup: markup } : {}) }),
  }).catch(() => null)
  const shareKb = { keyboard: [[{ text: T.share_btn[lang], request_contact: true }]], resize_keyboard: true, one_time_keyboard: true }

  const { data: me } = await db.from('members').select('id, full_name')
    .eq('company_id', company).eq('tg_user_id', msg.from.id).eq('status', 'active').maybeSingle()

  if (msg.contact) {
    if (Number(msg.contact.user_id) !== msg.from.id) {
      console.log(JSON.stringify({ ev: 'contact_not_own', company }))
      await send(T.not_own[lang], shareKb); return ok()
    }
    const phone = digits9(msg.contact.phone_number)
    const { data: list } = await db.from('members').select('id, full_name, phone, tg_user_id')
      .eq('company_id', company).eq('status', 'active')
    const found = phone.length === 9 ? (list ?? []).filter((x) => digits9(x.phone) === phone) : []
    console.log(JSON.stringify({ ev: 'contact', company, matched: found.length }))
    // Pastki «📍 Keldim» menyu tugmasi doim bor — shuning uchun alohida tugma shart emas
    if (found.length === 0) { await send(fill(T.not_found[lang], { phone: fmtPhone(msg.contact.phone_number) }), { remove_keyboard: true }); return ok() }
    if (found.length > 1) { await send(T.many[lang], { remove_keyboard: true }); return ok() }
    const m = found[0]
    if (m.tg_user_id !== msg.from.id) {
      await db.from('members').update({ tg_user_id: null }).eq('company_id', company).eq('tg_user_id', msg.from.id).neq('id', m.id)
      await db.from('members').update({ tg_user_id: msg.from.id }).eq('id', m.id)
    }
    await send(fill(T.linked[lang], { name: m.full_name }), { remove_keyboard: true })
    await send(T.help[lang], { inline_keyboard: [[{ text: T.open_btn[lang], web_app: { url: appUrl } }],
      [{ text: T.menu_stats[lang], web_app: { url: `${appUrl}&p=stats` } }, { text: T.menu_profile[lang], web_app: { url: `${appUrl}&p=profile` } }]] })
    return ok()
  }

  // /start yoki boshqa matn. Raqam yozib yuborilsa — tugmani ko'rsatamiz (yozilgan raqamni tasdiqlab bo'lmaydi)
  const typedPhone = !me && /^[\s+()\-\d]{9,20}$/.test(String(msg.text ?? '')) && String(msg.text).replace(/\D/g, '').length >= 9
  console.log(JSON.stringify({ ev: typedPhone ? 'typed_phone' : 'text', company, linked: Boolean(me) }))
  if (typedPhone) { await send(T.typed[lang], shareKb); return ok() }
  if (!me) { await send(fill(T.hello[lang], { company: co?.name ?? '' }), shareKb); return ok() }

  const cmd = String(msg.text ?? '').trim().split(/[\s@]/)[0].toLowerCase()
  const btn = (text: string, page?: string) => ({ text, web_app: { url: page ? `${appUrl}&p=${page}` : appUrl } })
  const menu = { inline_keyboard: [[btn(T.open_btn[lang])], [btn(T.menu_stats[lang], 'stats'), btn(T.menu_profile[lang], 'profile')]] }

  if (cmd === '/bugun' || cmd === '/today') {
    const { data: d } = await db.rpc('tg_member_today', { p_member: me.id })
    if (!d) { await send(fill(T.already[lang], { name: me.full_name }), menu); return ok() }
    const action = d.in && !d.out ? btn(T.out_btn[lang]) : btn(T.open_btn[lang])
    await send(todayText(d, lang), { inline_keyboard: [[action]] })
    return ok()
  }
  if (cmd === '/oy' || cmd === '/month') {
    const { data: d } = await db.rpc('tg_member_month', { p_member: me.id })
    if (!d?.found) { await send(fill(T.already[lang], { name: me.full_name }), menu); return ok() }
    await send(monthText(d, lang), { inline_keyboard: [[btn(T.menu_stats[lang], 'stats')]] })
    return ok()
  }
  if (cmd === '/yordam' || cmd === '/help') { await send(T.help[lang], menu); return ok() }
  await send(fill(T.already[lang], { name: me.full_name }), menu)
  return ok()
})
