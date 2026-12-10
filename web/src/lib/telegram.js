// Telegram ichida (Mini App) ochilganda kerak bo'ladigan narsalar.
// Oddiy brauzerda bu fayldagi hech narsa ishlamaydi.

export const tg = () => (typeof window !== 'undefined' ? window.Telegram?.WebApp : null)
export const inTelegram = () => Boolean(tg()?.initData)

// Ilova ishga tushganda: to'liq ekran, ranglar va manzildagi Telegram qo'shimchasini tozalash.
// Telegram manzil oxiriga #tgWebAppData=... qo'shadi — HashRouter uni sahifa deb o'ylamasin.
export function initTelegram() {
  if (/tgWebAppData|tgWebAppVersion/.test(window.location.hash)) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search + '#/')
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
