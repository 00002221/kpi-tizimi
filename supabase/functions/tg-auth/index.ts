// Telegram bot ichidagi sayt (Mini App) uchun:
//   login — Telegram'i ulangan xodimni parolsiz kiritadi
//   link  — kirgan xodimning Telegram'ini akkauntiga ulaydi
//   phone — Telegram raqami tizimdagi raqamga mos kelsa: ulaydi va kiritadi
// Ikkalasida ham Telegram imzosi (initData) kompaniya boti tokeni bilan tekshiriladi — soxtalashtirib bo'lmaydi.
import { createClient } from 'npm:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
let key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
try {
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
  if (keys.default) key = keys.default
} catch { /* eski kalitlar */ }
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const enc = new TextEncoder()
async function hmac(keyBytes: Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg)))
}
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')

// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
// Telegram imzolagan satr (initData yoki requestContact javobi) — imzo to'g'ri va 1 kundan eski bo'lmasa, maydonlari qaytadi
async function verifySigned(raw: string, botToken: string): Promise<URLSearchParams | null> {
  const p = new URLSearchParams(raw)
  const hash = p.get('hash')
  if (!hash) return null
  p.delete('hash')
  const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n')
  const secret = await hmac(enc.encode('WebAppData'), botToken)
  const calc = hex(await hmac(secret, check))
  if (calc.length !== hash.length) return null
  let diff = 0
  for (let i = 0; i < calc.length; i++) diff |= calc.charCodeAt(i) ^ hash.charCodeAt(i)
  if (diff !== 0) return null
  const authDate = Number(p.get('auth_date') ?? 0)
  if (!authDate || Date.now() / 1000 - authDate > 86400) return null
  return p
}
const field = (p: URLSearchParams, k: string) => { try { return JSON.parse(p.get(k) ?? 'null') } catch { return null } }

async function verifyInitData(initData: string, botToken: string): Promise<{ id: number; first_name?: string } | null> {
  const p = await verifySigned(initData, botToken)
  const user = p && field(p, 'user')
  return user?.id ? user : null
}

const digits9 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-9)

async function magicToken(userId: string) {
  const { data: u } = await db.auth.admin.getUserById(userId)
  const email = u?.user?.email
  if (!email) return null
  const { data: link, error } = await db.auth.admin.generateLink({ type: 'magiclink', email })
  return error ? null : link?.properties?.hashed_token ?? null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const WELCOME: Record<string, (n: string) => string> = {
  uz: (n) => `✅ Telegram ulandi, ${n}!\n\nEndi shu yerga kelish va ketish tasdig'i, eslatmalar, avans va oy yakuni haqida xabarlar keladi. Botdagi «📍 Keldim» tugmasi orqali parolsiz kirasiz.\n\nXabarlarni Profil bo'limida o'chirib qo'yish mumkin.`,
  ru: (n) => `✅ Telegram подключён, ${n}!\n\nТеперь сюда будут приходить подтверждения прихода и ухода, напоминания, авансы и итоги месяца. Через кнопку «📍 Пришёл» вход без пароля.\n\nУведомления можно отключить в разделе «Профиль».`,
  en: (n) => `✅ Telegram connected, ${n}!\n\nYou'll get check-in/out confirmations, reminders, advances and monthly summaries here. The «📍 Check in» button signs you in without a password.\n\nYou can turn notifications off under Profile.`,
}

async function welcome(botToken: string, company: string, chatId: number, name: string) {
  const { data: c } = await db.from('companies').select('default_lang').eq('id', company).maybeSingle()
  const text = (WELCOME[c?.default_lang ?? 'uz'] ?? WELCOME.uz)(name)
  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  }).catch(() => null)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'method' }, 405)
  const { action, initData, company, contact } = await req.json().catch(() => ({}))
  if (typeof initData !== 'string' || initData.length > 4096 || typeof company !== 'string' || !UUID.test(company)) {
    return reply({ error: 'bad_request' }, 400)
  }

  const { data: tg } = await db.from('company_telegram').select('bot_token').eq('company_id', company).maybeSingle()
  if (!tg?.bot_token) return reply({ error: 'no_bot' }, 404)
  const tgUser = await verifyInitData(initData, tg.bot_token)
  if (!tgUser) return reply({ error: 'bad_signature' }, 401)

  if (action === 'login') {
    const { data: m } = await db.from('members').select('user_id')
      .eq('company_id', company).eq('tg_user_id', tgUser.id).eq('status', 'active').maybeSingle()
    if (!m) return reply({ error: 'not_linked' }, 404)
    const token_hash = await magicToken(m.user_id)
    if (!token_hash) return reply({ error: 'link_failed' }, 500)
    return reply({ token_hash })
  }

  if (action === 'link') {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: who } = await db.auth.getUser(jwt)
    if (!who?.user) return reply({ error: 'not_signed_in' }, 401)
    const { data: m } = await db.from('members').select('id, company_id, full_name, tg_user_id, status')
      .eq('user_id', who.user.id).maybeSingle()
    if (!m) return reply({ error: 'no_member' }, 404)
    if (m.company_id !== company) return reply({ error: 'wrong_company' }, 409)
    if (m.tg_user_id === tgUser.id) return reply({ ok: true, already: true })
    // Shu Telegram boshqa xodimga ulangan bo'lsa — undan uziladi (bitta Telegram — bitta akkaunt)
    await db.from('members').update({ tg_user_id: null }).eq('company_id', company).eq('tg_user_id', tgUser.id).neq('id', m.id)
    const { error } = await db.from('members').update({ tg_user_id: tgUser.id }).eq('id', m.id)
    if (error) return reply({ error: 'db' }, 500)

    await welcome(tg.bot_token, company, tgUser.id, m.full_name)
    return reply({ ok: true })
  }

  // Telefon raqam bilan kirish: Telegram ulashgan raqam (imzolangan) xodimning tizimdagi raqamiga mos kelsa — ulanadi va kiradi.
  // Javob har doim 200: xato kodi «error» maydonida (sayt xodimga tushunarli matn ko'rsatadi)
  if (action === 'phone') {
    if (typeof contact !== 'string' || contact.length > 4096) return reply({ error: 'bad_request' }, 400)
    const cp = await verifySigned(contact, tg.bot_token)
    const c = cp && field(cp, 'contact')
    if (!c?.phone_number || Number(c.user_id) !== tgUser.id) return reply({ error: 'bad_contact' })
    const phone = digits9(c.phone_number)
    if (phone.length < 9) return reply({ error: 'bad_contact' })
    const { data: list } = await db.from('members').select('id, user_id, full_name, phone, tg_user_id')
      .eq('company_id', company).eq('status', 'active')
    const found = (list ?? []).filter((x) => digits9(x.phone) === phone)
    if (found.length === 0) return reply({ error: 'phone_not_found' })
    if (found.length > 1) return reply({ error: 'phone_many' })
    const m = found[0]
    if (m.tg_user_id !== tgUser.id) {
      await db.from('members').update({ tg_user_id: null }).eq('company_id', company).eq('tg_user_id', tgUser.id).neq('id', m.id)
      const { error } = await db.from('members').update({ tg_user_id: tgUser.id }).eq('id', m.id)
      if (error) return reply({ error: 'db' })
      // «Ulandi» xabarini bot o'zi yuboradi: Telegram ulashilgan raqamni botga ham jo'natadi (tg-bot)
    }
    const token_hash = await magicToken(m.user_id)
    if (!token_hash) return reply({ error: 'link_failed' })
    return reply({ token_hash })
  }

  return reply({ error: 'bad_action' }, 400)
})
