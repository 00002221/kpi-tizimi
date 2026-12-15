import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '../../supabase.js'
import { useAuth } from '../../auth/AuthProvider.jsx'
import { useI18n } from '../../i18n/index.jsx'
import { Alert, Empty, PageHeader, Spinner, StatusBadge } from '../../components/ui.jsx'
import { useBranches } from '../../lib/branches.jsx'
import { nowTimeIn, addDays, errorText, fmtDate, fmtNum, fmtTime, todayIn } from '../../lib/utils.js'

export const CHART = {
  present: '#138A5E', late: '#E9A100', absent: '#C93C3C', excused: '#6F63CC',
  grid: '#E4E6EF', axis: '#5D6280', kpi: '#23255C',
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="chart-tip-row">
          <i style={{ background: p.color || p.fill }} />
          <span>{p.name}</span>
          <b>{typeof p.value === 'number' ? fmtNum(p.value, p.dataKey === 'kpi' ? 1 : 0) : p.value}</b>
        </div>
      ))}
    </div>
  )
}

const toMin = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))

// attendance_grid qatorlaridan daily_stats ko'rinishi
function aggregate(rows) {
  const by = new Map()
  for (const g of rows) {
    const x = by.get(g.day) || { day: g.day, expected: 0, on_time: 0, late: 0, absent: 0, excused: 0, not_yet: 0 }
    if (g.expected) x.expected++
    if (g.status === 'present') x.on_time++
    else if (g.status === 'late') x.late++
    else if (g.status === 'absent') x.absent++
    else if (g.status === 'excused') x.excused++
    else if (g.status === 'not_yet') x.not_yet++
    by.set(g.day, x)
  }
  return [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1))
}

export default function Dashboard() {
  const { t } = useI18n()
  const { company } = useAuth()
  const tz = company.timezone
  const today = todayIn(tz)
  const [d, setD] = useState(null)
  const [error, setError] = useState(null)
  const br = useBranches()

  useEffect(() => {
    let alive = true
    Promise.all([
      supabase.rpc('attendance_grid', { p_from: today, p_to: today }),
      // Filiallar bo'lsa — kunlik ro'yxatdan (filial bo'yicha ajratish uchun), aks holda tayyor statistika
      br.multi
        ? supabase.rpc('attendance_grid', { p_from: addDays(today, -29), p_to: today })
        : supabase.rpc('daily_stats', { p_from: addDays(today, -29), p_to: today }),
      supabase.rpc('month_report', { p_month: today }),
      supabase.from('members').select('id', { count: 'exact', head: true }).eq('company_id', company.id).eq('status', 'pending'),
      supabase.from('company_telegram').select('enabled').eq('company_id', company.id).maybeSingle(),
    ]).then(([grid, stats, rep, pending, tg]) => {
      if (!alive) return
      const err = grid.error || stats.error || rep.error
      if (err) setError(errorText(err, t))
      setD({
        today: grid.data || [],
        stats: stats.data || [],
        statsRaw: br.multi,
        report: rep.data || [],
        pending: pending.count || 0,
        tgEnabled: tg.data?.enabled,
      })
    })
    return () => { alive = false }
  }, [company.id, today, t, br.multi])

  if (!d) return <Spinner />
  // Tanlangan filial bo'yicha
  const today_ = d.today.filter((r) => br.inScope(r.member_id))
  const report_ = d.report.filter((r) => br.inScope(r.member_id))
  const stats_ = (d.statsRaw ? aggregate(d.stats.filter((r) => br.inScope(r.member_id))) : d.stats).filter((r) => r.expected > 0)
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 860px)').matches

  const simple = Number(company.kpi_salary_share) === 0
  const exp = today_.filter((r) => r.expected || ['present', 'late'].includes(r.status))
  const count = (s) => exp.filter((r) => r.status === s).length
  // Raqam bosilsa — Davomat shu filtr bilan ochiladi
  const tiles = [
    { key: 'expected', f: 'all', label: t('dash.expected'), value: exp.length },
    { key: 'present', f: 'present', label: t('status.present'), value: count('present') },
    { key: 'late', f: 'late', label: t('status.late'), value: count('late') },
    { key: 'not_yet', f: 'not_yet', label: t('status.not_yet'), value: count('not_yet'), hideZero: true },
    { key: 'absent', f: 'absent', label: t('status.absent'), value: count('absent') },
    { key: 'excused', f: 'excused', label: t('status.excused'), value: count('excused'), hideZero: true },
  ].filter((x) => !x.hideZero || x.value > 0)
  const faceFlags = today_.filter((r) => r.face_status === 'mismatch' || r.face_status === 'no_face').length
  // Bugungi muammolar: kelmadi, hali kelmagan, kechikdi, erta ketdi, «Ketdim» bosilmagan
  const came = (r) => r.status === 'present' || r.status === 'late'
  const issueKind = (r) => r.status === 'absent' ? 'absent' : r.status === 'not_yet' ? 'not_yet'
    : came(r) && r.check_out_auto ? 'no_out' : came(r) && r.early_leave_minutes > 0 ? 'early' : r.status === 'late' ? 'late' : null
  const ORDER = { absent: 0, not_yet: 1, late: 2, early: 3, no_out: 4 }
  // Ish (va uzr vaqti) boshlanmagan xodim hali "kelmagan" muammosi emas
  const nowM = toMin(nowTimeIn(tz))
  const grace = Number(company.grace_minutes) || 0
  const started = (r) => !r.work_start || nowM > toMin(r.work_start) + grace
  const firstStart = exp.map((r) => r.work_start).filter(Boolean).sort()[0]
  const beforeWork = Boolean(firstStart) && exp.some((r) => r.status === 'not_yet' && !started(r))
  const allIssues = exp.map((r) => ({ ...r, kind: issueKind(r) })).filter((r) => r.kind && (r.kind !== 'not_yet' || started(r)))
    .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (b.late_minutes || 0) - (a.late_minutes || 0))
  // Hali kelmaganlar ko'p bo'lsa — har birini alohida emas, bitta qatorda
  const notYet = allIssues.filter((r) => r.kind === 'not_yet')
  const groupNotYet = notYet.length > 3
  const issues = (groupNotYet ? allIssues.filter((r) => r.kind !== 'not_yet') : allIssues).slice(0, 8)
  const moreIssues = allIssues.length - issues.length - (groupNotYet ? notYet.length : 0)
  // Sodda rejim: shu oy intizomi (kechikish daqiqalari, kelmagan kunlar, erta ketish)
  const discipline = report_
    .map((r) => ({ ...r, score: (r.absent_days || 0) * 600 + (r.late_minutes || 0) + (r.early_minutes || 0) }))
    .filter((r) => r.score > 0).sort((a, b) => b.score - a.score)

  const trend = stats_.map((r) => ({ label: fmtDate(r.day).slice(0, 5), on_time: r.on_time, late: r.late, absent: r.absent }))
  const kpiRows = report_.filter((r) => r.kpi != null).map((r) => ({ name: r.full_name, kpi: Number(r.kpi) }))
    .sort((a, b) => b.kpi - a.kpi)

  return (
    <div className="stack-lg">
      <PageHeader title={t('nav.dashboard')} sub={fmtDate(today)} />
      {error && <Alert kind="error">{error}</Alert>}

      {company.office_lat == null && (
        <Alert kind="warn" action={<Link className="btn btn-sm btn-primary" to="/settings">{t('nav.settings')}</Link>}>{t('dash.no_office')}</Alert>
      )}
      {faceFlags > 0 && (
        <Alert kind="warn" action={<Link className="btn btn-sm btn-primary" to="/attendance">{t('dash.check')}</Link>}>{t('dash.face_flags', { n: faceFlags })}</Alert>
      )}
      {d.pending > 0 && (
        <Alert kind="info" action={<Link className="btn btn-sm btn-primary" to="/employees">{t('dash.review')}</Link>}>{t('dash.pending', { n: d.pending })}</Alert>
      )}
      {d.tgEnabled === false && (
        <Alert kind="info" action={<Link className="btn btn-sm btn-ghost" to="/settings">{t('dash.setup')}</Link>}>{t('dash.no_telegram')}</Alert>
      )}

      <div className="tiles">
        {tiles.map((x) => (
          <Link key={x.key} to={x.f === 'all' ? '/attendance' : `/attendance?f=${x.f}`} className={`tile tile-${x.key}${x.value === 0 && x.key !== 'expected' ? ' tile-zero' : ''}`}>
            <span className="tile-num">{x.value}</span>
            <span className="tile-label">{x.label}</span>
          </Link>
        ))}
      </div>

      <div className="grid-2">
        <section className="panel">
          <h2>{t('dash.trend')}</h2>
          {trend.length === 0 ? <Empty title={t('dash.no_data')} /> : (
            <div className="chart-box">
              <ResponsiveContainer width="100%" height={narrow ? 190 : 260}>
                <BarChart data={trend} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barCategoryGap="18%">
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: CHART.axis }} tickLine={false} axisLine={{ stroke: CHART.grid }} interval="preserveStartEnd" minTickGap={14} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: CHART.axis }} tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(35,37,92,.06)' }} />
                  <Bar dataKey="on_time" name={t('status.present')} stackId="a" fill={CHART.present} stroke="#fff" strokeWidth={2} />
                  <Bar dataKey="late" name={t('status.late')} stackId="a" fill={CHART.late} stroke="#fff" strokeWidth={2} />
                  <Bar dataKey="absent" name={t('status.absent')} stackId="a" fill={CHART.absent} stroke="#fff" strokeWidth={2} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
              <div className="legend chart-legend">
                {[['present', t('status.present')], ['late', t('status.late')], ['absent', t('status.absent')]].map(([k, label]) => (
                  <span key={k} className="legend-item"><i className="legend-dot" style={{ background: CHART[k] }} />{label}</span>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="panel">
          <h2>{t('dash.today_issues')}</h2>
          {allIssues.length === 0 ? <Empty title={beforeWork ? t('dash.before_work', { time: firstStart.slice(0, 5) }) : t('dash.all_good')} /> : (
            <ul className="people-list">
              {groupNotYet && (
                <li>
                  <Link to="/attendance?f=not_yet" className="people-link">
                    <span>{t('dash.not_yet_group', { n: notYet.length })}</span>
                    <span className="muted small not-yet-names">{notYet.slice(0, 3).map((r) => r.full_name.split(' ')[0]).join(', ')}{notYet.length > 3 ? '…' : ''}</span>
                    <span className="disc-chips"><StatusBadge status="not_yet" /></span>
                  </Link>
                </li>
              )}
              {issues.map((r) => (
                <li key={r.member_id}>
                  <Link to={`/attendance?m=${r.member_id}`} className="people-link">
                    <span>{r.full_name}</span>
                    <span className="muted small">{r.check_in_at ? fmtTime(r.check_in_at, tz) : ''}{r.check_out_at && !r.check_out_auto ? `–${fmtTime(r.check_out_at, tz)}` : ''}</span>
                    <span className="disc-chips">
                      {['late', 'absent', 'not_yet'].includes(r.status) && <StatusBadge status={r.status} minutes={r.late_minutes} />}
                      {came(r) && r.early_leave_minutes > 0 && !r.check_out_auto && <span className="badge st-absent">{t('dash.left_early', { n: r.early_leave_minutes })}</span>}
                      {came(r) && r.check_out_auto && <span className="badge st-absent">{t('att.out_none')}</span>}
                    </span>
                  </Link>
                </li>
              ))}
              {moreIssues > 0 && <li className="list-more"><Link to="/attendance">{t('dash.more', { n: moreIssues })}</Link></li>}
            </ul>
          )}
        </section>
      </div>

      {simple ? (
      <section className="panel">
        <h2>{t('dash.discipline')}</h2>
        {discipline.length === 0 ? <Empty title={t('dash.all_on_time_month')} /> : (
          <ul className="people-list disc-list">
            {discipline.slice(0, 5).map((r) => (
              <li key={r.member_id}>
                <span>{r.full_name}</span>
                <span className="disc-chips">
                  {r.late_days > 0 && <span className="badge st-late">{t('dash.d_late', { n: r.late_days, m: r.late_minutes })}</span>}
                  {r.absent_days > 0 && <span className="badge st-absent">{t('dash.d_absent', { n: r.absent_days })}</span>}
                  {r.early_minutes > 0 && <span className="badge st-absent">{t('dash.d_early', { m: r.early_minutes })}</span>}
                </span>
              </li>
            ))}
            {discipline.length > 5 && <li className="list-more"><Link to="/attendance?tab=month">{t('dash.more', { n: discipline.length - 5 })}</Link></li>}
          </ul>
        )}
      </section>
      ) : (
      <section className="panel">
        <h2>{t('dash.kpi_month')}</h2>
        {kpiRows.length === 0 ? <Empty title={t('dash.no_data')} /> : (
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={Math.max(160, kpiRows.length * 34 + 30)}>
              <BarChart data={kpiRows} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                <CartesianGrid horizontal={false} stroke={CHART.grid} />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 12, fill: CHART.axis }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 12, fill: '#1B1F3B' }} tickLine={false} axisLine={false} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(35,37,92,.06)' }} />
                <Bar dataKey="kpi" name="KPI" fill={CHART.kpi} radius={[0, 4, 4, 0]} barSize={18}
                  label={{ position: 'right', fontSize: 12, fill: '#1B1F3B', formatter: (v) => fmtNum(v, 1) }}>
                  {kpiRows.map((r) => <Cell key={r.name} fill={CHART.kpi} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
      )}
    </div>
  )
}
