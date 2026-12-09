import { useI18n } from '../i18n/index.jsx'
import { cls, fmtTime, isoDow } from '../lib/utils.js'

// Bitta ishchining oy kalendari (attendance_grid qatorlaridan).
// Kelgan kunlarda kelgan vaqti, erta ketgan kunda pastki chiziq, «Ketdim» avtomatik yopilgan kunda uzuq chegara.
export default function MonthCalendar({ rows, tz, today, legend = true }) {
  const { t } = useI18n()
  if (!rows.length) return null
  const lead = isoDow(rows[0].day) - 1
  const weekdays = t('cal.weekdays').split(',')
  const came = (r) => (r.status === 'present' || r.status === 'late') && r.check_in_at
  const early = (r) => came(r) && r.early_leave_minutes > 0
  const titleOf = (r) => {
    const parts = [t('status.' + r.status)]
    if (r.status === 'late') parts.push(t('unit.min', { n: r.late_minutes }))
    if (came(r)) parts.push(`${fmtTime(r.check_in_at, tz)}–${r.check_out_at ? fmtTime(r.check_out_at, tz) : '…'}`)
    if (early(r)) parts.push(t('cal.early', { n: r.early_leave_minutes }))
    if (r.check_out_auto) parts.push(t('cal.auto_out'))
    return parts.join(', ')
  }
  const hasEarly = rows.some(early)
  const hasAuto = rows.some((r) => r.check_out_auto)
  return (
    <div className="calendar">
      <div className="cal-grid">
        {weekdays.map((w) => <div key={w} className="cal-wd">{w}</div>)}
        {Array.from({ length: lead }).map((_, i) => <div key={'e' + i} />)}
        {rows.map((r) => (
          <div
            key={r.day}
            className={cls('cal-day', `st-${r.status}`, today && r.day < today && 'is-past', early(r) && 'is-early', r.check_out_auto && 'is-auto', r.day === today && 'is-today')}
            title={titleOf(r)}
          >
            <span className="cal-num">{Number(r.day.slice(8, 10))}</span>
            {came(r) && <span className="cal-time">{fmtTime(r.check_in_at, tz)}</span>}
          </div>
        ))}
      </div>
      {legend && <div className="legend">
        {['present', 'late', 'absent', 'excused', 'off', ...(rows.some((r) => r.status === 'holiday') ? ['holiday'] : [])].map((s) => (
          <span key={s} className="legend-item"><i className={cls('legend-sw', `st-${s}`)} />{t('status.' + s)}</span>
        ))}
        {hasEarly && <span className="legend-item"><i className="legend-sw st-present is-early" />{t('cal.early_legend')}</span>}
        {hasAuto && <span className="legend-item"><i className="legend-sw st-present is-auto" />{t('cal.auto_legend')}</span>}
      </div>}
    </div>
  )
}
