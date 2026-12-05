import { supabase } from '../supabase.js'
import { monthEnd } from './utils.js'

// Oy ichida berilgan avanslar (ym = '2026-12'). Admin hammasini, xodim faqat o'zinikini oladi (RLS).
export async function loadAdvances(ym, memberId) {
  let q = supabase.from('advances')
    .select('id, member_id, amount, given_on, note')
    .gte('given_on', `${ym}-01`).lte('given_on', monthEnd(`${ym}-01`))
    .order('given_on').order('created_at')
  if (memberId) q = q.eq('member_id', memberId)
  const { data, error } = await q
  return { list: data || [], error }
}

export const sumAdvances = (list) => (list || []).reduce((s, a) => s + Number(a.amount || 0), 0)

export function groupAdvances(list) {
  const by = {}
  for (const a of list || []) (by[a.member_id] ||= []).push(a)
  return by
}
