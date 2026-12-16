import { useState } from 'react'
import { supabase } from '../supabase.js'
import { useI18n } from '../i18n/index.jsx'
import { inTelegram, openInBrowser } from '../lib/telegram.js'

// Faqat Telegram ichida: «Keldim» ishlamasa — saytni brauzerda ochish (kirish avtomatik)
export default function OpenInBrowser() {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  if (!inTelegram()) return null
  return (
    <div className="open-browser">
      <p>{t('tgb.hint')}</p>
      <button type="button" className="btn btn-secondary" disabled={busy}
        onClick={async () => { setBusy(true); await openInBrowser(supabase); setBusy(false) }}>
        🌐 {t('tgb.open')}
      </button>
    </div>
  )
}
