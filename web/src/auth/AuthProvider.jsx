import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase } from '../supabase.js'
import { canTelegramLogin, takeHandoff, telegramLogin, telegramLink, tgCompany } from '../lib/telegram.js'

const AuthCtx = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined) // undefined = yuklanmoqda
  const [member, setMember] = useState(null)
  const [memberLoading, setMemberLoading] = useState(true)
  // Telegram bot ichida: ulangan xodim parolsiz kiradi (shu payt kirish sahifasi ko'rinmaydi)
  const [tgTrying, setTgTrying] = useState(() => canTelegramLogin())

  useEffect(() => {
    // Botdan «Brauzerda ochish» bilan kelgan bo'lsa — o'sha xodim sifatida kiriladi
    const handoff = takeHandoff()
    const ready = handoff
      ? supabase.auth.verifyOtp({ token_hash: handoff, type: 'email' }).catch(() => null)
      : Promise.resolve()
    ready.then(() => supabase.auth.getSession()).then(async ({ data }) => {
      if (!data.session && canTelegramLogin()) await telegramLogin(supabase)
      setTgTrying(false)
      if (!data.session) {
        const { data: again } = await supabase.auth.getSession()
        setSession(again.session ?? null)
      } else setSession(data.session)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s ?? null))
    return () => sub.subscription.unsubscribe()
  }, [])

  const userId = session?.user?.id

  const refresh = useCallback(async () => {
    if (!userId) { setMember(null); setMemberLoading(false); return }
    const { data } = await supabase
      .from('members')
      .select('*, company:companies(*)')
      .eq('user_id', userId)
      .maybeSingle()
    setMember(data ?? null)
    setMemberLoading(false)
  }, [userId])

  useEffect(() => {
    if (session === undefined) return
    setMemberLoading(true)
    refresh()
  }, [session === undefined, userId, refresh]) // eslint-disable-line react-hooks/exhaustive-deps

  // Bot ichida parol bilan kirgan xodimning Telegram'i akkauntiga ulanadi (keyingi safar parolsiz)
  const [linkTried, setLinkTried] = useState(false)
  useEffect(() => {
    if (linkTried || !member || member.tg_user_id || !canTelegramLogin()) return
    if (member.company_id !== tgCompany() || member.status !== 'active') return
    setLinkTried(true)
    telegramLink(supabase).then((ok) => { if (ok) refresh() })
  }, [member, linkTried, refresh])

  const signOut = useCallback(() => supabase.auth.signOut(), [])

  const value = {
    session,
    user: session?.user ?? null,
    member,
    company: member?.company ?? null,
    loading: session === undefined || tgTrying || (Boolean(userId) && memberLoading),
    refresh,
    signOut,
  }
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)
