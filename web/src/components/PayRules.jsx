import { useState } from 'react'
import { useI18n } from '../i18n/index.jsx'
import { fmtNum } from '../lib/utils.js'
import { Field } from './ui.jsx'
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

function Choice({ name, value, current, onPick, label, hint, children }) {
  const on = current === value
  return (
    <div className={`choice${on ? ' on' : ''}`}>
      <label className="choice-row">
        <input type="radio" name={name} checked={on} onChange={() => onPick(value)} />
        <span>
          <span className="choice-label">{label}</span>
          {hint && <span className="choice-hint">{hint}</span>}
        </span>
      </label>
      {on && children && <div className="choice-body">{children}</div>}
    </div>
  )
}

export default function PayRules({ f, setF }) {
  const { t } = useI18n()
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const cur = f.currency || 'UZS'
  const grace = n(f.grace_minutes)
  const { days, day } = monthDays(f)
  const priceDays = f.minute_price_days === '' ? days : n(f.minute_price_days)
  const usesSalaryMinute = f.late_mode === 'min_salary' || f.early_mode === 'min_salary'

  const toggleKpi = (k, on) => setF((x) => {
    const y = { ...x, [k]: on }
    const list = [['use_attendance', 'w_attendance'], ['use_tasks', 'w_tasks'], ['use_rating', 'w_rating']].filter(([u]) => y[u])
    if (list.length === 1) y[list[0][1]] = 100
    if (on && list.length > 1) {
      const wk = { use_attendance: 'w_attendance', use_tasks: 'w_tasks', use_rating: 'w_rating' }[k]
      const others = list.filter(([u]) => u !== k).reduce((s, [, w]) => s + n(y[w]), 0)
      y[wk] = Math.max(0, 100 - others)
    }
    if (!on && y.late_mode === 'kpi' && k === 'use_attendance') y.late_mode = 'none'
    return y
  })
  const kpiOn = [f.use_attendance, f.use_tasks, f.use_rating].filter(Boolean).length
  const wSum = weightSum(f)

  const priceNote = usesSalaryMinute && (
    <div>
      <Field label={t('pr.price_days')} hint={t('pr.price_days_hint', { a: days, b: 22 })}>
        <select value={f.minute_price_days} onChange={(e) => set('minute_price_days', e.target.value)}>
          <option value="">{t('pr.price_days_real', { n: days })}</option>
          {[22, 24, 26].map((d) => <option key={d} value={d}>{t('pr.price_days_fixed', { n: d })}</option>)}
        </select>
      </Field>
    </div>
  )

  return (
    <>
      <section className="panel pay-rules">
        <h2>{t('pr.late_h')}</h2>
        <p className="muted small">{t('pr.late_intro', { g: grace })}</p>
        <div className="choices">
          <Choice name="late" value="min_salary" current={f.late_mode} onPick={(v) => set('late_mode', v)}
            label={t('pr.min_salary')} hint={t('pr.min_salary_hint')} />
          <Choice name="late" value="min_fixed" current={f.late_mode} onPick={(v) => set('late_mode', v)} label={t('pr.min_fixed')}>
            <Field label={t('pr.per_min', { cur })}><MoneyInput value={f.late_fine_per_minute} onChange={(e) => set('late_fine_per_minute', e.target.value)} /></Field>
          </Choice>
          <Choice name="late" value="case" current={f.late_mode} onPick={(v) => set('late_mode', v)} label={t('pr.case')}>
            <Field label={t('pr.per_case', { cur })}><MoneyInput value={f.late_fine_per_case} onChange={(e) => set('late_fine_per_case', e.target.value)} /></Field>
          </Choice>
          {f.use_attendance && (
            <Choice name="late" value="kpi" current={f.late_mode} onPick={(v) => { set('late_mode', v); if (n(f.late_day_credit) >= 100) set('late_day_credit', 50) }}
              label={t('pr.kpi_only')} hint={t('pr.kpi_only_hint')}>
              <Field label={t('pr.credit')} hint={t('pr.credit_hint', { n: n(f.late_day_credit) })}>
                <input type="number" min="0" max="99" value={f.late_day_credit} onChange={(e) => set('late_day_credit', e.target.value)} />
              </Field>
            </Choice>
          )}
          <Choice name="late" value="none" current={f.late_mode} onPick={(v) => set('late_mode', v)} label={t('pr.none')} hint={t('pr.none_late_hint')} />
        </div>
        {(f.late_mode === 'min_salary' || f.late_mode === 'min_fixed') && (
          <label className="check-row">
            <input type="checkbox" checked={f.late_fine_after_grace} onChange={(e) => set('late_fine_after_grace', e.target.checked)} />
            <span>
              {t('pr.after_grace', { n: grace })}
              <span className="choice-hint">{f.late_fine_after_grace ? t('pr.after_grace_on', { a: grace + 10, g: grace }) : t('pr.after_grace_off', { a: grace + 10 })}</span>
            </span>
          </label>
        )}
      </section>

      <section className="panel pay-rules">
        <h2>{t('pr.early_h')}</h2>
        <div className="choices">
          <Choice name="early" value="min_salary" current={f.early_mode} onPick={(v) => set('early_mode', v)}
            label={t('pr.min_salary')} hint={t('pr.min_salary_hint')} />
          <Choice name="early" value="min_fixed" current={f.early_mode} onPick={(v) => set('early_mode', v)} label={t('pr.min_fixed')}>
            <Field label={t('pr.per_min', { cur })}><MoneyInput value={f.early_fine_per_minute} onChange={(e) => set('early_fine_per_minute', e.target.value)} /></Field>
          </Choice>
          <Choice name="early" value="none" current={f.early_mode} onPick={(v) => set('early_mode', v)} label={t('pr.none')} />
        </div>
      </section>

      {usesSalaryMinute && <section className="panel pay-rules">{priceNote}</section>}

      <section className="panel pay-rules">
        <h2>{t('pr.absent_h')}</h2>
        <p className="muted small">{t('pr.absent_intro')}</p>
        <div className="choices">
          <Choice name="absent" value="day" current={f.absent_mode} onPick={(v) => set('absent_mode', v)}
            label={t('pr.absent_day')} hint={t('pr.absent_day_hint')} />
          <Choice name="absent" value="kpi" current={f.absent_mode} onPick={(v) => set('absent_mode', v)}
            label={t('pr.absent_kpi')} hint={t('pr.absent_kpi_hint')} />
        </div>
      </section>

      <section className="panel pay-rules">
        <h2>{t('set.kpi')}</h2>
        <Field label={t('set.kpi_share')} hint={t('set.kpi_share_hint', { n: f.kpi_salary_share, m: 100 - n(f.kpi_salary_share) })}>
          <input type="number" min="0" max="100" value={f.kpi_salary_share} onChange={(e) => set('kpi_salary_share', e.target.value)} />
        </Field>
        <p className="field-label" style={{ marginTop: 14 }}>{t('pr.kpi_parts')}</p>
        <div className="kpi-parts">
          {[['use_attendance', 'w_attendance', t('kpi.attendance'), t('pr.part_att')], ['use_tasks', 'w_tasks', t('kpi.tasks'), t('pr.part_tasks')], ['use_rating', 'w_rating', t('kpi.rating'), t('pr.part_rating')]].map(([u, w, label, hint]) => (
            <div key={u} className={`kpi-part${f[u] ? ' on' : ''}`}>
              <label className="check-row">
                <input type="checkbox" checked={f[u]} onChange={(e) => toggleKpi(u, e.target.checked)} />
                <span>{label}<span className="choice-hint">{hint}</span></span>
              </label>
              {f[u] && kpiOn > 1 && (
                <span className="kpi-w"><input type="number" min="1" max="100" value={f[w]} onChange={(e) => set(w, e.target.value)} />%</span>
              )}
              {f[u] && kpiOn === 1 && <b className="kpi-w">100%</b>}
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
  const money = (v) => fmtNum(Math.round(v))
  const Num = ({ k, max }) => <input type="number" min="0" max={max} value={s[k]} onChange={up(k)} />

  return (
    <section className="panel month-ex">
      <h2>{t('pr.ex_h')}</h2>
      <p className="muted small">{t('pr.ex_intro', { days, h: fmtNum(day / 60, day % 60 ? 1 : 0) })}</p>
      <div className="ex-inputs">
        <Field label={t('pr.ex_salary', { cur })}><MoneyInput value={s.salary} onChange={up('salary')} /></Field>
        <div className="ex-line"><b>{t('pr.ex_absent')}</b><Num k="absent" max={days} /><span>{t('pr.ex_days')}</span></div>
        <div className="ex-line"><b>{t('pr.ex_late')}</b><Num k="lateN" max={days} /><span>{t('pr.ex_times')}</span><Num k="lateMin" /><span>{t('pr.ex_min_each')}</span></div>
        <div className="ex-line"><b>{t('pr.ex_early')}</b><Num k="earlyN" max={days} /><span>{t('pr.ex_times')}</span><Num k="earlyMin" /><span>{t('pr.ex_min_each')}</span></div>
      </div>
      <table className="ex-table">
        <tbody>
          <tr><td>{t('pay.fixed_part')}</td><td>{money(fixed)}</td></tr>
          <tr><td>{t('pr.ex_kpi_part', { k: fmtNum(kpi, 1) })}{lostKpi >= 1 && <small className="muted"> {t('pr.ex_kpi_lost', { v: money(lostKpi) })}</small>}</td><td>{money(mKpi)}</td></tr>
          {mAbs >= 1 && <tr className="minus"><td>{t('pr.ex_abs_line', { n: absent })}</td><td>−{money(mAbs)}</td></tr>}
          {mLate >= 1 && <tr className="minus"><td>{t('pr.ex_late_line')}{lateRate > 0 && <small className="muted"> ({t('pay.min_x', { n: finedLate, p: money(lateRate) })})</small>}</td><td>−{money(mLate)}</td></tr>}
          {mEarly >= 1 && <tr className="minus"><td>{t('pr.ex_early_line')}<small className="muted"> ({t('pay.min_x', { n: earlyTotal, p: money(earlyRate) })})</small></td><td>−{money(mEarly)}</td></tr>}
          <tr className="total"><td>{t('pay.total')}</td><td>{money(total)} {cur}</td></tr>
        </tbody>
      </table>
      <p className="muted small">{t('pr.ex_loss', { v: money(salary - total) })}</p>
      {(db.w_tasks > 0 || db.w_rating > 0) && <p className="muted small">{t('pr.ex_assume')}</p>}
      {price > 0 && <p className="muted small">{t('pr.ex_price', { p: fmtNum(price, 1), d: priceDays, m: day })}</p>}
    </section>
  )
}
