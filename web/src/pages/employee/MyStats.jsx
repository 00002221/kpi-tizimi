import { useEffect, useState } from 'react'
import { supabase } from '../../supabase.js'
import { useAuth } from '../../auth/AuthProvider.jsx'
import { useI18n } from '../../i18n/index.jsx'
import { Alert, Empty, Spinner } from '../../components/ui.jsx'
import KpiBreakdown from '../../components/KpiBreakdown.jsx'
import { loadAdvances } from '../../lib/advances.js'
import MonthCalendar from '../../components/MonthCalendar.jsx'
import { errorText, fmtMinutes, fmtNum, monthEnd, monthStart, todayIn } from '../../lib/utils.js'
import { MonthPicker } from '../../components/DatePickers.jsx'

// Oy xulosasi: kelgan / kech / kelmagan / erta ketgan / ishlagan
function Summary({ row, days }) {
  const { t } = useI18n()
  const came = row.on_time_days + row.late_days
  const earlyDays = days.filter((d) => (d.status === 'present' || d.status === 'late') && d.early_leave_minutes > 0).length
  const pct = came ? Math.round((100 * row.on_time_days) / came) : null
  const Tile = ({ kind, label, value, sub, wide }) => (
    <div className={`stat-tile sk-${kind}${wide ? ' wide' : ''}`}>
      <span className="stat-label">{label}</span>
      <b className="stat-value">{value}</b>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  )
  return (
    <section className="panel">
      {pct != null && (
        <div className="stats-hero">
          <b className={`stats-pct${row.late_days ? ' has-late' : ''}`}>{pct}%</b>
          <div>
            <div className="stats-hero-label">{t('stats.on_time_share')}</div>
            <div className="muted small">{t('stats.on_time_of', { n: row.on_time_days, m: came })}</div>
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
        <Tile kind="worked" wide label={t('stats.worked')} value={fmtMinutes(row.worked_minutes, t)}
          sub={came ? t('stats.per_day', { v: fmtNum(row.worked_minutes / 60 / came, 1) }) : null} />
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
          <Summary row={data.row} days={data.days} />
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
