import { useEffect, useState } from 'react'
import { supabase } from '../../supabase.js'
import { useAuth } from '../../auth/AuthProvider.jsx'
import { useI18n } from '../../i18n/index.jsx'
import { Alert, Empty, Spinner } from '../../components/ui.jsx'
import KpiBreakdown from '../../components/KpiBreakdown.jsx'
import { loadAdvances } from '../../lib/advances.js'
import MonthCalendar from '../../components/MonthCalendar.jsx'
import { errorText, fmtMinutes, fmtNum, fmtTime, monthEnd, monthStart, todayIn } from '../../lib/utils.js'
import { MonthPicker } from '../../components/DatePickers.jsx'

// Oy xulosasi: kelgan / kech / kelmagan / erta ketgan / ishlagan
const toMin = (hm) => (hm ? Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)) : null)

function Summary({ row, days, tz, today }) {
  const { t } = useI18n()
  const came = row.on_time_days + row.late_days
  const earlyDays = days.filter((d) => (d.status === 'present' || d.status === 'late') && d.early_leave_minutes > 0).length
  // Foiz — barcha ish kunlaridan (kelmagan kunlar ham kiradi; sababli, dam olish va bugun hali kelmagan — kirmaydi)
  const workDays = came + row.absent_days
  const pct = workDays ? Math.round((100 * row.on_time_days) / workDays) : null
  const pctCls = pct >= 90 ? '' : pct >= 70 ? ' has-late' : ' is-bad'
  // Bugun ishda bo'lsa — hozirgacha ishlagan vaqt ham qo'shiladi
  const open = days.find((d) => d.day === today && d.check_in_at && !d.check_out_at)
  let live = 0
  if (open) {
    const nowM = toMin(fmtTime(new Date().toISOString(), tz))
    const endM = open.work_end ? toMin(open.work_end) : nowM
    live = Math.max(0, Math.min(nowM, endM) - toMin(fmtTime(open.check_in_at, tz)))
  }
  const autoDays = days.filter((d) => d.check_out_auto).length
  const worked = Number(row.worked_minutes || 0) + live
  const Tile = ({ kind, label, value, sub, wide }) => (
    <div className={`stat-tile sk-${kind}${wide ? ' wide' : ''}`}>
      <span className="stat-label">{label}</span>
      <b className="stat-value">{value}</b>
      {[].concat(sub).filter(Boolean).map((x, i) => <span key={i} className="stat-sub">{x}</span>)}
    </div>
  )
  return (
    <section className="panel">
      {pct != null && (
        <div className="stats-hero">
          <b className={`stats-pct${pctCls}`}>{pct}%</b>
          <div>
            <div className="stats-hero-label">{t('stats.on_time_share')}</div>
            <div className="muted small">{t('stats.on_time_of', { n: row.on_time_days, m: workDays })}</div>
          </div>
        </div>
      )}
      <div className="stat-tiles">
        <Tile kind="present" label={t('stats.came')} value={t('stats.days', { n: came })} />
        <Tile kind="late" label={t('stats.late')} value={t('stats.days', { n: row.late_days })}
          sub={row.late_days ? t('stats.total', { v: fmtMinutes(row.late_minutes, t) }) : null} />
        <Tile kind="absent" label={t('stats.absent')} value={t('stats.days', { n: row.absent_days })}
          sub={row.excused_days ? t('stats.excused', { n: row.excused_days }) : null} />
        <Tile kind="early" label={t('stats.early')} value={t('stats.days', { n: earlyDays })}
          sub={earlyDays ? t('stats.total', { v: fmtMinutes(row.early_minutes, t) }) : null} />
        <Tile kind="worked" wide label={t('stats.worked')} value={fmtMinutes(worked, t)}
          sub={[
            came ? t('stats.per_day', { v: fmtNum(worked / 60 / came, 1) }) : null,
            open ? t('stats.today_live', { v: fmtMinutes(live, t) }) : null,
            autoDays ? t('stats.auto_days', { n: autoDays }) : null,
          ]} />
      </div>
    </section>
  )
}

export default function MyStats() {
  const { t } = useI18n()
  const { member, company } = useAuth()
  const [month, setMonth] = useState(todayIn(company?.timezone).slice(0, 7))
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let alive = true
    setData(null)
    const d = month + '-01'
    Promise.all([
      supabase.rpc('month_report', { p_month: d }),
      supabase.rpc('attendance_grid', { p_from: monthStart(d), p_to: monthEnd(d) }),
      loadAdvances(month, member.id),
    ]).then(([rep, grid, adv]) => {
      if (!alive) return
      const err = rep.error || grid.error
      if (err) { setError(errorText(err, t)); setData({ row: null, days: [] }); return }
      setError(null)
      setData({
        row: (rep.data || []).find((r) => r.member_id === member.id) || null,
        days: (grid.data || []).filter((r) => r.member_id === member.id),
        advances: adv.list,
      })
    })
    return () => { alive = false }
  }, [month, member.id, t])

  return (
    <div className="stack">
      <div className="row-between">
        <h1 className="page-title">{t('nav.my_stats')}</h1>
        <MonthPicker value={month} max={todayIn(company?.timezone).slice(0, 7)} onChange={setMonth} />
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!data ? <Spinner /> : !data.row ? (
        <Empty title={t('stats.empty')} />
      ) : (
        <>
          <Summary row={data.row} days={data.days} tz={company?.timezone} today={todayIn(company?.timezone)} />
          <section className="panel">
            <h2>{t('stats.calendar')}</h2>
            <MonthCalendar rows={data.days} tz={company?.timezone} today={todayIn(company?.timezone)} />
          </section>
          <section className="panel">
            <h2>{t('stats.salary')}</h2>
            <KpiBreakdown row={data.row} company={company} showFacts={false} advances={data.advances} inProgress={month === todayIn(company?.timezone).slice(0, 7)} />
          </section>
        </>
      )}
    </div>
  )
}
