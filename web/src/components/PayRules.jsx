import { useState } from 'react'
import { useI18n } from '../i18n/index.jsx'
import { fmtNum } from '../lib/utils.js'
import { Field, Toggle } from './ui.jsx'
import MoneyInput from './MoneyInput.jsx'

// Oylik qoidalari: har bir hodisa (kechikish, erta ketish, kelmagan kun) uchun bitta tanlov,
// KPI tarkibi va jonli «Oy misoli». Bazadagi ustunlarga o'girish — payRulesToDb().

const n = (v) => Number(v) || 0
const toMin = (hm) => { const [h, m] = String(hm || '0:0').split(':').map(Number); return h * 60 + (m || 0) }

// Kompaniya ustunlaridan tanlovlarni chiqarish
export function payRulesFromDb(c) {
  const credit = Math.round(n(c.late_day_credit) * 100)
  const late_mode = c.late_fine_from_salary ? 'min_salary'
    : n(c.late_fine_per_minute) > 0 ? 'min_fixed'
      : n(c.late_fine_per_case) > 0 ? 'case'
        : credit < 100 ? 'kpi' : 'none'
  const early_mode = c.early_fine_from_salary ? 'min_salary' : n(c.early_fine_per_minute) > 0 ? 'min_fixed' : 'none'
  return {
    late_mode, early_mode,
    absent_mode: c.deduct_absent_days ? 'day' : 'kpi',
    late_fine_per_case: c.late_fine_per_case, late_fine_per_minute: c.late_fine_per_minute,
    early_fine_per_minute: c.early_fine_per_minute,
    late_fine_after_grace: !!c.late_fine_after_grace,
    late_day_credit: credit,
    minute_price_days: c.minute_price_days ?? '',
    use_attendance: n(c.w_attendance) > 0, use_tasks: n(c.w_tasks) > 0, use_rating: n(c.w_rating) > 0,
    w_attendance: c.w_attendance, w_tasks: c.w_tasks, w_rating: c.w_rating,
    kpi_salary_share: c.kpi_salary_share,
  }
}

// Tanlovlarni bazadagi ustunlarga o'girish (bitta hodisa — bitta joyda jazolanadi)
export function payRulesToDb(f) {
  const lm = f.late_mode, em = f.early_mode
  return {
    late_fine_from_salary: lm === 'min_salary',
    late_fine_per_minute: lm === 'min_fixed' ? n(f.late_fine_per_minute) : 0,
    late_fine_per_case: lm === 'case' ? n(f.late_fine_per_case) : 0,
    late_day_credit: lm === 'kpi' && f.use_attendance ? Math.min(100, Math.max(0, n(f.late_day_credit))) / 100 : 1,
    late_fine_after_grace: f.late_fine_after_grace,
    early_fine_from_salary: em === 'min_salary',
    early_fine_per_minute: em === 'min_fixed' ? n(f.early_fine_per_minute) : 0,
    deduct_absent_days: f.absent_mode === 'day',
    minute_price_days: f.minute_price_days === '' ? null : n(f.minute_price_days),
    w_attendance: f.use_attendance ? n(f.w_attendance) : 0,
    w_tasks: f.use_tasks ? n(f.w_tasks) : 0,
    w_rating: f.use_rating ? n(f.w_rating) : 0,
    kpi_salary_share: n(f.kpi_salary_share),
  }
}

export function weightSum(f) {
  return (f.use_attendance ? n(f.w_attendance) : 0) + (f.use_tasks ? n(f.w_tasks) : 0) + (f.use_rating ? n(f.w_rating) : 0)
}

function monthDays(f) {
  const now = new Date(), y = now.getFullYear(), mo = now.getMonth()
  const last = new Date(y, mo + 1, 0).getDate()
  let days = 0
  for (let d = 1; d <= last; d++) { const w = new Date(y, mo, d).getDay() || 7; if ((f.work_days || []).includes(w)) days++ }
  let day = toMin(f.work_end) - toMin(f.work_start)
  if (day <= 0) day += 1440
  if (f.break_start && f.break_end && toMin(f.break_end) > toMin(f.break_start)) day -= toMin(f.break_end) - toMin(f.break_start)
  return { days, day: Math.max(0, day) }
}

export default function PayRules({ f, setF }) {
  const { t } = useI18n()
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const cur = f.currency || 'UZS'
  const grace = n(f.grace_minutes)
  const { days, day } = monthDays(f)
  const priceDays = f.minute_price_days === '' ? days : n(f.minute_price_days)
  const usesSalaryMinute = f.late_mode === 'min_salary' || f.early_mode === 'min_salary'
  const lateByMinute = f.late_mode === 'min_salary' || f.late_mode === 'min_fixed'

  const toggleKpi = (k, on) => setF((x) => {
    const y = { ...x, [k]: on }
    const list = [['use_attendance', 'w_attendance'], ['use_tasks', 'w_tasks'], ['use_rating', 'w_rating']].filter(([u]) => y[u])
    if (list.length === 1) y[list[0][1]] = 100
    if (on && list.length > 1) {
      const wk = { use_attendance: 'w_attendance', use_tasks: 'w_tasks', use_rating: 'w_rating' }[k]
      const others = list.filter(([u]) => u !== k).reduce((sum, [, w]) => sum + n(y[w]), 0)
      y[wk] = Math.max(0, 100 - others)
    }
    if (!on && k === 'use_attendance' && y.late_mode === 'kpi') y.late_mode = 'none'
    return y
  })
  const kpiOn = [f.use_attendance, f.use_tasks, f.use_rating].filter(Boolean).length
  const wSum = weightSum(f)

  const lateHint = {
    min_salary: t('pr.h_min_salary'), min_fixed: t('pr.h_min_fixed'), case: t('pr.h_case'),
    kpi: t('pr.h_kpi'), none: t('pr.h_none'),
  }[f.late_mode]
  const earlyHint = { min_salary: t('pr.h_min_salary'), min_fixed: t('pr.h_min_fixed'), none: t('pr.h_none') }[f.early_mode]
  const absentHint = f.absent_mode === 'day' ? t('pr.h_absent_day') : t('pr.h_absent_kpi')
  const parts = [
    ['use_attendance', 'w_attendance', t('kpi.attendance'), t('pr.part_att')],
    ['use_tasks', 'w_tasks', t('kpi.tasks'), t('pr.part_tasks')],
    ['use_rating', 'w_rating', t('kpi.rating'), t('pr.part_rating')],
  ]

  return (
    <>
      <section className="panel">
        <h2>{t('pr.rules_h')}</h2>
        <p className="muted small" style={{ marginTop: -4, marginBottom: 14 }}>{t('pr.grace_note', { g: grace })}</p>
        <div className="form-grid">
          <Field label={t('pr.late_lbl')} hint={lateHint}>
            <select value={f.late_mode} onChange={(e) => { const v = e.target.value; set('late_mode', v); if (v === 'kpi' && n(f.late_day_credit) >= 100) set('late_day_credit', 50) }}>
              <option value="min_salary">{t('pr.o_min_salary')}</option>
              <option value="min_fixed">{t('pr.o_min_fixed')}</option>
              <option value="case">{t('pr.o_case')}</option>
              {f.use_attendance && <option value="kpi">{t('pr.o_kpi')}</option>}
              <option value="none">{t('pr.o_none')}</option>
            </select>
          </Field>
          {f.late_mode === 'min_fixed' && (
            <Field label={t('pr.per_min', { cur })}><MoneyInput value={f.late_fine_per_minute} onChange={(e) => set('late_fine_per_minute', e.target.value)} /></Field>
          )}
          {f.late_mode === 'case' && (
            <Field label={t('pr.per_case', { cur })}><MoneyInput value={f.late_fine_per_case} onChange={(e) => set('late_fine_per_case', e.target.value)} /></Field>
          )}
          {f.late_mode === 'kpi' && (
            <Field label={t('pr.credit')} hint={t('pr.credit_hint', { n: n(f.late_day_credit) })}>
              <input type="number" min="0" max="99" value={f.late_day_credit} onChange={(e) => set('late_day_credit', e.target.value)} />
            </Field>
          )}
          <Field label={t('pr.early_lbl')} hint={earlyHint}>
            <select value={f.early_mode} onChange={(e) => set('early_mode', e.target.value)}>
              <option value="min_salary">{t('pr.o_min_salary')}</option>
              <option value="min_fixed">{t('pr.o_min_fixed')}</option>
              <option value="none">{t('pr.o_none')}</option>
            </select>
          </Field>
          {f.early_mode === 'min_fixed' && (
            <Field label={t('pr.per_min', { cur })}><MoneyInput value={f.early_fine_per_minute} onChange={(e) => set('early_fine_per_minute', e.target.value)} /></Field>
          )}
          <Field label={t('pr.absent_lbl')} hint={absentHint}>
            <select value={f.absent_mode} onChange={(e) => set('absent_mode', e.target.value)}>
              <option value="day">{t('pr.o_absent_day')}</option>
              <option value="kpi">{t('pr.o_absent_kpi')}</option>
            </select>
          </Field>
          {usesSalaryMinute && (
            <Field label={t('pr.price_days')} hint={t('pr.price_days_hint')}>
              <select value={f.minute_price_days} onChange={(e) => set('minute_price_days', e.target.value)}>
                <option value="">{t('pr.price_days_real', { n: days })}</option>
                {[22, 24, 26].map((d) => <option key={d} value={d}>{t('pr.price_days_fixed', { n: d })}</option>)}
              </select>
            </Field>
          )}
        </div>
        {lateByMinute && (
          <Toggle checked={f.late_fine_after_grace} onChange={(v) => set('late_fine_after_grace', v)}
            label={t('pr.after_grace', { n: grace })}
            hint={f.late_fine_after_grace ? t('pr.after_grace_on', { a: grace + 10, g: grace }) : t('pr.after_grace_off', { a: grace + 10 })} />
        )}
      </section>

      <section className="panel">
        <h2>{t('set.kpi')}</h2>
        <div className="form-grid">
          <Field label={t('set.kpi_share')} hint={t('set.kpi_share_hint', { n: f.kpi_salary_share, m: 100 - n(f.kpi_salary_share) })}>
            <input type="number" min="0" max="100" value={f.kpi_salary_share} onChange={(e) => set('kpi_salary_share', e.target.value)} />
          </Field>
        </div>
        <span className="field-label">{t('pr.kpi_parts')}</span>
        <div className="kpi-rows">
          {parts.map(([u, w, label, hint]) => (
            <div key={u} className="kpi-row">
              <Toggle checked={f[u]} onChange={(v) => toggleKpi(u, v)} label={label} hint={hint} />
              {f[u] && (kpiOn > 1
                ? <span className="kpi-w"><input type="number" min="1" max="100" value={f[w]} onChange={(e) => set(w, e.target.value)} aria-label={label} />%</span>
                : <b className="kpi-w">100%</b>)}
            </div>
          ))}
        </div>
        {kpiOn === 0 && <p className="text-danger small">{t('pr.kpi_none')}</p>}
        {kpiOn > 1 && <p className={wSum === 100 ? 'muted small' : 'text-danger small'}>{t('set.weights_sum', { n: wSum })}</p>}
      </section>

      <MonthExample f={f} days={days} day={day} priceDays={priceDays} />
    </>
  )
}

// Bitta xodim uchun butun oy hisobi (month_report bilan bir xil formula)
function MonthExample({ f, days, day, priceDays }) {
  const { t } = useI18n()
  const cur = f.currency || 'UZS'
  const [s, setS] = useState({ salary: 3500000, absent: 1, lateN: 2, lateMin: 25, earlyN: 1, earlyMin: 40 })
  const up = (k) => (e) => setS((x) => ({ ...x, [k]: e.target.value }))
  const db = payRulesToDb(f)
  const salary = n(s.salary), absent = Math.min(n(s.absent), days), lateN = Math.min(n(s.lateN), days - absent)
  const grace = n(f.grace_minutes)
  const lateMinEach = Math.max(n(s.lateMin), grace + 1)
  const price = priceDays && day ? salary / (priceDays * day) : 0
  const share = n(f.kpi_salary_share) / 100
  const fixed = salary * (1 - share), kpiBase = salary * share
  const att = days ? (days - absent - lateN + lateN * db.late_day_credit) / days * 100 : 0
  const parts = [[db.w_attendance, att], [db.w_tasks, 100], [db.w_rating, 100]].filter(([w]) => w > 0)
  const wTot = parts.reduce((a, [w]) => a + w, 0)
  const kpi = wTot ? parts.reduce((a, [w, v]) => a + w * v, 0) / wTot : 0
  const mKpi = kpiBase * kpi / 100
  const mAbs = db.deduct_absent_days && days ? fixed * absent / days : 0
  const finedLate = lateN * (db.late_fine_after_grace ? lateMinEach - grace : lateMinEach)
  const lateRate = db.late_fine_from_salary ? price : db.late_fine_per_minute
  const mLate = lateN * db.late_fine_per_case + finedLate * lateRate
  const earlyTotal = n(s.earlyN) * n(s.earlyMin)
  const earlyRate = db.early_fine_from_salary ? price : db.early_fine_per_minute
  const mEarly = earlyTotal * earlyRate
  const total = Math.max(0, Math.round(fixed) + Math.round(mKpi) - Math.round(mAbs) - Math.round(mLate) - Math.round(mEarly))
  const lostKpi = kpiBase - mKpi
  const money = (v) => fmtNum(Math.round(v)).replace(/\s/g, '\u00a0')
  const Num = ({ k, max }) => <input type="number" min="0" max={max} value={s[k]} onChange={up(k)} />

  return (
    <details className="panel month-ex">
      <summary>
        <h2>{t('pr.ex_h')}</h2>
        <span className="muted small">{t('pr.ex_summary', { a: money(salary), b: money(total) })}</span>
      </summary>
      <p className="muted small">{t('pr.ex_intro', { days, h: fmtNum(day / 60, day % 60 ? 1 : 0) })}</p>
      <div className="ex-grid">
        <Field label={t('pr.ex_salary', { cur })}><MoneyInput value={s.salary} onChange={up('salary')} /></Field>
        <Field label={t('pr.ex_absent')}><Num k="absent" max={days} /></Field>
        <Field label={t('pr.ex_late_n')}><Num k="lateN" max={days} /></Field>
        <Field label={t('pr.ex_late_min')}><Num k="lateMin" /></Field>
        <Field label={t('pr.ex_early_n')}><Num k="earlyN" max={days} /></Field>
        <Field label={t('pr.ex_early_min')}><Num k="earlyMin" /></Field>
      </div>
      <table className="salary-table">
        <tbody>
          <tr><td>{t('pay.fixed_part')}</td><td>{money(fixed)}</td></tr>
          <tr><td>{t('pr.ex_kpi_part', { k: fmtNum(kpi, 1) })}</td><td>{money(mKpi)}</td></tr>
          {mAbs >= 1 && <tr className="minus"><td>{t('pr.ex_abs_line', { n: absent })}</td><td>−{money(mAbs)}</td></tr>}
          {mLate >= 1 && <tr className="minus"><td>{t('pr.ex_late_line')}{lateRate > 0 && <small className="muted"> ({t('pay.min_x', { n: finedLate, p: money(lateRate) })})</small>}</td><td>−{money(mLate)}</td></tr>}
          {mEarly >= 1 && <tr className="minus"><td>{t('pr.ex_early_line')}<small className="muted"> ({t('pay.min_x', { n: earlyTotal, p: money(earlyRate) })})</small></td><td>−{money(mEarly)}</td></tr>}
          <tr className="total"><td>{t('pay.total')}</td><td>{money(total)} {cur}</td></tr>
        </tbody>
      </table>
      <p className="muted small">{t('pr.ex_notes', { v: money(salary - total), k: money(lostKpi), p: fmtNum(price, 1), d: priceDays })}</p>
      {(db.w_tasks > 0 || db.w_rating > 0) && <p className="muted small">{t('pr.ex_assume')}</p>}
    </details>
  )
}
