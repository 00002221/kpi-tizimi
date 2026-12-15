// Filiallar (v12). Asosiy filial = kompaniyaning o'zi (branch_id = null), qo'shimchalari — branches jadvali.
// Admin panelida tanlangan filial (scope) barcha sahifalarda bir xil: 'all' | 'main' | <filial id>.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase.js'
import { useAuth } from '../auth/AuthProvider.jsx'
import { useI18n } from '../i18n/index.jsx'

const Ctx = createContext(null)
const KEY = 'kpi-branch-scope'

export function BranchProvider({ children }) {
  const { company } = useAuth()
  const { t } = useI18n()
  const [branches, setBranches] = useState([])
  const [homeOf, setHomeOf] = useState({}) // member_id -> branch_id (null — asosiy)
  const [scope, setScopeState] = useState(() => { try { return sessionStorage.getItem(KEY) || 'all' } catch { return 'all' } })

  const reload = useCallback(async () => {
    const [b, m] = await Promise.all([
      supabase.from('branches').select('*').eq('company_id', company.id).order('created_at'),
      supabase.from('members').select('id, branch_id').eq('company_id', company.id),
    ])
    setBranches(b.error ? [] : b.data || []) // baza eski bo'lsa (jadval yo'q) — filiallarsiz ishlaydi
    setHomeOf(Object.fromEntries((m.data || []).map((x) => [x.id, x.branch_id ?? null])))
  }, [company.id])
  useEffect(() => { reload() }, [reload])

  const active = useMemo(() => branches.filter((b) => !b.archived), [branches])
  const multi = active.length > 0
  const mainName = company.main_branch_name || t('br.main')
  const nameOf = useCallback((id) => (id == null ? mainName : branches.find((b) => b.id === id)?.name || '—'), [branches, mainName])

  // Tanlangan filial o'chirilgan/arxivlangan bo'lsa — "Barchasi"
  const valid = scope === 'all' || scope === 'main' || active.some((b) => b.id === scope)
  const cur = multi && valid ? scope : 'all'
  const setScope = (v) => { setScopeState(v); try { sessionStorage.setItem(KEY, v) } catch { /* */ } }
  const inScope = useCallback((memberId, branchId) => {
    if (cur === 'all') return true
    const b = branchId !== undefined ? branchId : homeOf[memberId] ?? null
    return cur === 'main' ? b == null : b === cur
  }, [cur, homeOf])

  const value = { branches, active, multi, mainName, nameOf, scope: cur, setScope, inScope, homeOf, reload }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// Provider tashqarisida (masalan, xodim ilovasida) — filiallarsiz holat
const NONE = { branches: [], active: [], multi: false, mainName: '', nameOf: () => '', scope: 'all', setScope: () => {}, inScope: () => true, homeOf: {}, reload: () => {} }
export const useBranches = () => useContext(Ctx) || NONE

// Sahifa tepasidagi filial tanlovi — faqat kompaniyada filiallar bo'lsa ko'rinadi
export function BranchFilter() {
  const { t } = useI18n()
  const { multi, active, mainName, scope, setScope } = useBranches()
  if (!multi) return null
  return (
    <label className="branch-filter">
      <span className="muted small">{t('br.filter')}</span>
      <select value={scope} onChange={(e) => setScope(e.target.value)}>
        <option value="all">{t('br.all')}</option>
        <option value="main">{mainName}</option>
        {active.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  )
}
