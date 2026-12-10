import { useEffect, useState } from 'react'
import { supabase } from '../../supabase.js'
import { useAuth } from '../../auth/AuthProvider.jsx'
import { useI18n, LANGS } from '../../i18n/index.jsx'
import { Button, Field, Toggle, useToast } from '../../components/ui.jsx'
import { errorText } from '../../lib/utils.js'

export default function Profile() {
  const { t, lang, setLang } = useI18n()
  const { member, user, company, refresh, signOut } = useAuth()
  const toast = useToast()
  const [name, setName] = useState(member.full_name)
  const [phone, setPhone] = useState(member.phone || '')
  const [busy, setBusy] = useState(false)
  const [pw, setPw] = useState('')
  const [pwBusy, setPwBusy] = useState(false)

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.rpc('update_my_profile', { p_full_name: name, p_phone: phone })
    setBusy(false)
    if (error) return toast(errorText(error, t), 'error')
    toast(t('common.saved'))
    refresh()
  }

  const changePw = async (e) => {
    e.preventDefault()
    setPwBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setPwBusy(false)
    if (error) return toast(errorText(error, t), 'error')
    setPw('')
    toast(t('profile.pw_changed'))
  }

  return (
    <div className="stack">
      <h1 className="page-title">{t('nav.profile')}</h1>
      <section className="panel">
        <p className="muted">{company?.name}{member.position ? `, ${member.position}` : ''}</p>
        <form className="stack" onSubmit={save}>
          <Field label={t('auth.full_name')}><input required value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={t('auth.phone')}><input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label={t('auth.email')}><input value={user.email} disabled /></Field>
          <Button type="submit" loading={busy}>{t('common.save')}</Button>
        </form>
      </section>
      <TelegramCard />
      <section className="panel">
        <h2>{t('profile.language')}</h2>
        <div className="seg">
          {LANGS.map((l) => (
            <button key={l.code} aria-pressed={lang === l.code} onClick={() => setLang(l.code)}>{l.label}</button>
          ))}
        </div>
      </section>
      <section className="panel">
        <h2>{t('profile.password')}</h2>
        <form className="stack" onSubmit={changePw}>
          <Field label={t('profile.new_password')} hint={t('auth.password_hint')}>
            <input type="password" minLength={6} required autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </Field>
          <Button type="submit" variant="secondary" loading={pwBusy}>{t('profile.change_pw')}</Button>
        </form>
      </section>
      <Button variant="ghost" onClick={signOut}>{t('common.logout')}</Button>
    </div>
  )
}

// Telegram bot: ulanganmi, xabarlarni yoqish/o'chirish, uzish
function TelegramCard() {
  const { t } = useI18n()
  const toast = useToast()
  const [s, setS] = useState(null)
  const load = () => supabase.rpc('my_telegram').then(({ data }) => setS(data || null))
  useEffect(() => { load() }, [])
  if (!s?.available) return null

  const setNotify = async (v) => {
    setS({ ...s, notify: v })
    const { error } = await supabase.rpc('tg_set_notify', { p_on: v })
    if (error) { toast(errorText(error, t), 'error'); load() }
  }
  const unlink = async () => {
    const { error } = await supabase.rpc('tg_unlink')
    if (error) return toast(errorText(error, t), 'error')
    load()
  }

  return (
    <section className="panel">
      <h2>Telegram</h2>
      {s.linked ? (
        <div className="stack">
          <p className="tg-status tg-on">{t('tgp.linked')}</p>
          <Toggle checked={s.notify} onChange={setNotify} label={t('tgp.notify')} hint={t('tgp.notify_hint')} />
          <div><button type="button" className="link-btn" onClick={unlink}>{t('tgp.unlink')}</button></div>
        </div>
      ) : (
        <div className="stack">
          <p className="muted">{t('tgp.how')}</p>
          {s.bot && (
            <a className="btn btn-secondary" href={`https://t.me/${s.bot}`} target="_blank" rel="noreferrer">{t('tgp.open_bot', { bot: '@' + s.bot })}</a>
          )}
        </div>
      )}
    </section>
  )
}
