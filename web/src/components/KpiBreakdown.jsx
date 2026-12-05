import { useI18n } from '../i18n/index.jsx'
import { fmtDate, fmtMinutes, fmtMoney, fmtNum } from '../lib/utils.js'
import { sumAdvances } from '../lib/advances.js'

function Meter({ label, value, weight }) {
  const { t } = useI18n()
  return (
    <div className="meter">
      <div className="meter-head">
        <span>{label}</span>
        <span className="muted small">{t('kpi.weight', { n: weight })}</span>
        <b>{value == null ? '—' : `${fmtNum(value, 1)}%`}</b>
      </div>
      <div className="meter-track"><div className="meter-fill" style={{ width: `${Math.min(100, value ?? 0)}%` }} /></div>
    </div>
  )
}

// Bitta ishchining oylik KPI va maosh tafsiloti (month_report qatoridan)
export default function KpiBreakdown({ row, company, showSalary = true, showFacts = true, inProgress = false, advances = [], onDeleteAdvance }) {
  const { t } = useI18n()
  const cur = company?.currency || 'UZS'
  const rate = (fromSalary, fixed) => Math.round(Number(fromSalary ? row.minute_price : fixed) || 0)
  const lateRate = rate(company.late_fine_from_salary, company.late_fine_per_minute)
  const earlyRate = rate(company.early_fine_from_salary, company.early_fine_per_minute)
  // Oddiy rejim: oylik to'liq qat'iy, KPI pulga ta'sir qilmaydi — KPI ko'rsatilmaydi
  const simple = Number(company.kpi_salary_share) === 0
  const prorated = Number(row.fixed_part) + Number(row.kpi_part) < Number(row.base_salary)
  // Avans: hisoblangan oylikdan ayriladi, qolgani qo'lga beriladi
  const adv = sumAdvances(advances)
  const toHand = Number(row.salary) - adv
  return (
    <div className="kpi-breakdown">
      {!simple && (<>
        <div className="kpi-hero">
          <span className="kpi-hero-num">{row.kpi == null ? '—' : fmtNum(row.kpi, 1)}</span>
          <span className="kpi-hero-label">{t('kpi.total')}</span>
        </div>
        <div className="meters">
          <Meter label={t('kpi.attendance')} value={row.attendance_score} weight={company.w_attendance} />
          <Meter label={t('kpi.tasks')} value={row.task_score} weight={company.w_tasks} />
          <Meter label={t('kpi.rating')} value={row.rating_score} weight={company.w_rating} />
        </div>
      </>)}

      {showFacts && <dl className="facts">
        <div><dt>{t('rep.on_time')}</dt><dd>{row.on_time_days}</dd></div>
        <div><dt>{t('rep.late')}</dt><dd>{row.late_days}</dd></div>
        <div><dt>{t('rep.absent')}</dt><dd>{row.absent_days}</dd></div>
        <div><dt>{t('rep.excused')}</dt><dd>{row.excused_days}</dd></div>
        <div><dt>{t('rep.late_min')}</dt><dd>{fmtMinutes(row.late_minutes, t)}</dd></div>
        {company.late_fine_after_grace && row.fined_late_minutes !== row.late_minutes && (
          <div><dt>{t('rep.fined_min')}</dt><dd>{fmtMinutes(row.fined_late_minutes, t)}</dd></div>
        )}
        <div><dt>{t('rep.early_min')}</dt><dd>{fmtMinutes(row.early_minutes, t)}</dd></div>
        {!simple && <div><dt>{t('rep.tasks')}</dt><dd>{row.tasks_done_on_time + row.tasks_done_late} / {row.tasks_total}</dd></div>}
        {!simple && <div><dt>{t('rep.rating')}</dt><dd>{row.rating ?? '—'}{row.rating ? ' / 10' : ''}</dd></div>}
      </dl>}

      {showSalary && (
        <table className="salary-table">
          <tbody>
            <tr><td>{t('pay.base')}</td><td>{fmtMoney(row.base_salary, cur)}</td></tr>
            {simple
              ? prorated && <tr><td>{t('pay.prorated')}</td><td>{fmtMoney(row.fixed_part, cur)}</td></tr>
              : (<>
                <tr><td>{t('pay.fixed_part')}</td><td>{fmtMoney(row.fixed_part, cur)}</td></tr>
                <tr><td>{t('pay.kpi_part')}</td><td>{fmtMoney(row.kpi_part, cur)}</td></tr>
              </>)}
            {Number(row.absence_deduction) > 0 && <tr className="minus"><td>{t('pay.absence')}</td><td>−{fmtMoney(row.absence_deduction, cur)}</td></tr>}
            {Number(row.late_fine) > 0 && (
              <tr className="minus">
                <td>{t('pay.late_fine')}{lateRate > 0 && row.fined_late_minutes > 0 && <small className="muted"> ({t('pay.min_x', { n: row.fined_late_minutes, p: fmtMoney(lateRate, cur) })})</small>}</td>
                <td>−{fmtMoney(row.late_fine, cur)}</td>
              </tr>
            )}
            {Number(row.early_fine) > 0 && (
              <tr className="minus">
                <td>{t('pay.early_fine')}{earlyRate > 0 && <small className="muted"> ({t('pay.min_x', { n: row.early_minutes, p: fmtMoney(earlyRate, cur) })})</small>}</td>
                <td>−{fmtMoney(row.early_fine, cur)}</td>
              </tr>
            )}
            {adv > 0 ? (<>
              <tr className="subtotal"><td>{inProgress ? t('pay.earned_so_far') : t('pay.earned')}</td><td>{fmtMoney(row.salary, cur)}</td></tr>
              {advances.map((a) => (
                <tr key={a.id} className="minus adv-row">
                  <td><span className="adv-cell">
                    {t('pay.advance')} <small className="muted">{fmtDate(a.given_on).slice(0, 5)}{a.note ? ` · ${a.note}` : ''}</small>
                    {onDeleteAdvance && <button type="button" className="adv-del" onClick={() => onDeleteAdvance(a)} aria-label={t('common.delete')}>×</button>}
                  </span></td>
                  <td>−{fmtMoney(a.amount, cur)}</td>
                </tr>
              ))}
              <tr className={`total${toHand < 0 ? ' over' : ''}`}><td>{t('pay.to_hand')}</td><td>{fmtMoney(toHand, cur)}</td></tr>
            </>) : (
              <tr className="total"><td>{inProgress ? t('pay.total_so_far') : t('pay.total')}</td><td>{fmtMoney(row.salary, cur)}</td></tr>
            )}
          </tbody>
        </table>
      )}
      {showSalary && toHand < 0 && <p className="text-danger small" style={{ margin: '8px 0 0' }}>{t('pay.over_advance', { n: fmtMoney(-toHand, cur) })}</p>}
      {showSalary && inProgress && <p className="muted small" style={{ margin: '8px 0 0' }}>{t('pay.so_far_note')}</p>}
    </div>
  )
}
