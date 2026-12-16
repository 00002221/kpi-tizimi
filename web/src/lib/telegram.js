// Telegram ichida (Mini App) ochilganda kerak bo'ladigan narsalar.
// Oddiy brauzerda bu fayldagi hech narsa ishlamaydi.

export const tg = () => (typeof window !== 'undefined' ? window.Telegram?.WebApp : null)
export const inTelegram = () => Boolean(tg()?.initData)

// Ilova ishga tushganda: to'liq ekran, ranglar va manzildagi Telegram qo'shimchasini tozalash.
// Telegram manzil oxiriga #tgWebAppData=... qo'shadi — HashRouter uni sahifa deb o'ylamasin.
export function initTelegram() {
  if (/tgWebAppData|tgWebAppVersion/.test(window.location.hash)) {
    // Bot tugmasi kerakli sahifani ?p= bilan ochadi (Natijalarim, Profil)
    const page = { stats: '/stats', profile: '/profile', tasks: '/tasks' }[new URLSearchParams(window.location.search).get('p')] || '/'
    window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + page)
  }
  const app = tg()
  if (!app?.initData) return
  document.documentElement.classList.add('in-telegram')
  try {
    app.ready()
    app.expand()
    if (app.isVersionAtLeast?.('6.1')) {
      app.setHeaderColor?.('#23255C')
      app.setBackgroundColor?.('#F3F4F8')
    }
    if (app.isVersionAtLeast?.('7.7')) app.disableVerticalSwipes?.()
  } catch { /* eski Telegram — oddiy holatda davom etamiz */ }
}

// Telegram'ning o'z joylashuv xizmati (Bot API 8.0+). iPhone'dagi Telegram ichida
// brauzer joylashuvi ishlamasligi mumkin — shuning uchun avval shu yo'l.
export const telegramLocationAvailable = () => Boolean(tg()?.LocationManager && tg()?.isVersionAtLeast?.('8.0'))

export function telegramLocation() {
  const lm = tg()?.LocationManager
  if (!lm || !tg()?.isVersionAtLeast?.('8.0')) return null
  return new Promise((resolve, reject) => {
    const ask = () => {
      if (!lm.isLocationAvailable) return reject(new Error('GEO_UNSUPPORTED'))
      lm.getLocation((loc) => {
        if (!loc) {
          // Ruxsat berilmagan — Telegram sozlamalarini ochishni taklif qilamiz
          if (lm.isAccessRequested && !lm.isAccessGranted) lm.openSettings?.()
          return reject(new Error('GEO_DENIED'))
        }
        resolve({ latitude: loc.latitude, longitude: loc.longitude, accuracy: loc.horizontal_accuracy ?? 50 })
      })
    }
    if (lm.isInited) ask()
    else lm.init(ask)
  })
}

// Bot qaysi kompaniyaniki — menyu tugmasi manzilida ?tgc=<kompaniya> bo'ladi
export function tgCompany() {
  try {
    const q = new URLSearchParams(window.location.search).get('tgc')
    if (q) sessionStorage.setItem('tgc', q)
    return q || sessionStorage.getItem('tgc')
  } catch { return null }
}

export const canTelegramLogin = () => inTelegram() && Boolean(tgCompany())

// Telegram'i ulangan xodim — parolsiz kirish. Muvaffaqiyatli bo'lsa true.
export async function telegramLogin(supabase) {
  try {
    const { data, error } = await supabase.functions.invoke('tg-auth', {
      body: { action: 'login', initData: tg().initData, company: tgCompany() },
    })
    if (error || !data?.token_hash) return false
    const { error: e2 } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'email' })
    return !e2
  } catch { return false }
}

// Kirgan xodimning Telegram'ini akkauntiga ulash (bot ichida birinchi kirishda)
export async function telegramLink(supabase) {
  try {
    const { data, error } = await supabase.functions.invoke('tg-auth', {
      body: { action: 'link', initData: tg().initData, company: tgCompany() },
    })
    if (error || !data?.ok) return false
    // Bot xodimga yoza olishi uchun ruxsat (oldin berilgan bo'lsa, so'ralmaydi)
    if (!data.already && tg()?.isVersionAtLeast?.('6.9')) tg().requestWriteAccess?.()
    return true
  } catch { return false }
}

// Telefon raqam bilan kirish (bot ichida): Telegram raqamni ulashishni so'raydi, server uni tizimdagi raqam bilan solishtiradi.
// Natija: 'OK' | 'CANCELLED' | 'phone_not_found' | 'phone_many' | boshqa xato kodi
export const canPhoneLogin = () => canTelegramLogin() && Boolean(tg()?.isVersionAtLeast?.('6.9') && tg()?.requestContact)

export function telegramPhoneLogin(supabase) {
  return new Promise((resolve) => {
    const app = tg()
    try {
      app.requestContact(async (shared, res) => {
        if (!shared || !res?.response) return resolve('CANCELLED')
        try {
          const { data, error } = await supabase.functions.invoke('tg-auth', {
            body: { action: 'phone', initData: app.initData, company: tgCompany(), contact: res.response },
          })
          if (error || !data) return resolve('FAILED')
          if (!data.token_hash) return resolve(data.error || 'FAILED')
          const { error: e2 } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'email' })
          resolve(e2 ? 'FAILED' : 'OK')
        } catch { resolve('FAILED') }
      })
    } catch { resolve('FAILED') }
  })
}

// Bot ichida «Keldim» ishlamasa — saytni oddiy brauzerda (Chrome/Safari) ochish.
// Xodim parol yozmasligi uchun bir martalik kirish kaliti havolaga qo'shiladi (?tgh=...);
// brauzer uni consumeHandoff() bilan ishlatadi va manzildan o'chiradi.
export async function openInBrowser(supabase) {
  const app = tg()
  let url = window.location.origin + '/#/'
  try {
    const { data } = await supabase.functions.invoke('tg-auth', {
      body: { action: 'login', initData: app.initData, company: tgCompany() },
    })
    if (data?.token_hash) url = window.location.origin + '/?tgh=' + encodeURIComponent(data.token_hash) + '#/'
  } catch { /* kalitsiz ham ochiladi — xodim parol bilan kiradi */ }
  if (app?.openLink) app.openLink(url, { try_instant_view: false })
  else window.open(url, '_blank')
}

// Brauzerda: botdan kelgan bir martalik kirish kaliti (bo'lsa) — manzildan olib tashlanadi
export function takeHandoff() {
  try {
    const q = new URLSearchParams(window.location.search)
    const h = q.get('tgh')
    if (!h) return null
    q.delete('tgh')
    const rest = q.toString()
    window.history.replaceState(null, '', window.location.pathname + (rest ? '?' + rest : '') + window.location.hash)
    return inTelegram() ? null : h
  } catch { return null }
}
