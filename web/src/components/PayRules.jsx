import { useI18n } from '../i18n/index.jsx'
import { Field, Toggle } from './ui.jsx'
import MoneyInput from './MoneyInput.jsx'

// Oylik qoidalari: har bir hodisa (kechikish, erta ketish, kelmagan kun) uchun bitta tanlov va KPI tarkibi.
// Bazadagi ustunlardan o'qish — payRulesFromDb(), yozish — payRulesToDb(), tekshiruv — payRulesError().

const n = (v) => Number(v) || 0

// Kompaniya ustunlaridan tanlovlarni chiqarish
export function payRulesFromDb(c) {
  const credit = Math.round(n(c.late_day_credit) * 100)
  const late_mode = c.late_fine_from_salary ? 'min_salary'
    : n(c.late_fine_per_minute) > 0 ? 'min_fixed'
      : n(c.late_fine_per_case) > 0 ? 'case'
        : credit < 100 && n(c.w_attendance) > 0 ? 'kpi' : 'none'
  const early_mode = c.early_fine_from_salary ? 'min_salary' : n(c.early_fine_per_minute) > 0 ? 'min_fixed' : 'none'
  return {
    pay_mode: n(c.kpi_salary_share) === 0 ? 'simple' : 'kpi',
    late_mode, early_mode,
    absent_mode: c.deduct_absent_days ? 'day' : 'kpi',
    late_fine_per_case: c.late_fine_per_case, late_fine_per_minute: c.late_fine_per_minute,
    early_fine_per_minute: c.early_fine_per_minute,
    late_fine_after_grace: !!c.late_fine_after_grace,
    late_day_credit: credit,
    use_attendance: n(c.w_attendance) > 0, use_tasks: n(c.w_tasks) > 0, use_rating: n(c.w_rating) > 0,
    w_attendance: c.w_attendance, w_tasks: c.w_tasks, w_rating: c.w_rating,
    kpi_salary_share: c.kpi_salary_share,
  }
}

// Tanlovlarni bazadagi ustunlarga o'girish (bitta hodisa — bitta joyda jazolanadi)
export function payRulesToDb(f) {
  if (f.pay_mode === 'simple') {
    // Oddiy: oylik to'liq qat'iy; kelmagan kun = kunlik oylik, kech/erta daqiqa = daqiqalik oylik
    const sumOk = weightSum(f) === 100
    return {
      kpi_salary_share: 0,
      deduct_absent_days: true,
      late_fine_from_salary: true, late_fine_per_minute: 0, late_fine_per_case: 0, late_day_credit: 1,
      late_fine_after_grace: f.late_fine_after_grace,
      early_fine_from_salary: f.early_mode !== 'none', early_fine_per_minute: 0,
      w_attendance: sumOk && f.use_attendance ? n(f.w_attendance) : sumOk ? 0 : 100,
      w_tasks: sumOk && f.use_tasks ? n(f.w_tasks) : 0,
      w_rating: sumOk && f.use_rating ? n(f.w_rating) : 0,
    }
  }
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
    w_attendance: f.use_attendance ? n(f.w_attendance) : 0,
    w_tasks: f.use_tasks ? n(f.w_tasks) : 0,
    w_rating: f.use_rating ? n(f.w_rating) : 0,
    kpi_salary_share: n(f.kpi_salary_share),
  }
}

// Saqlashdan oldin: tanlangan usulga summa kiritilganmi, ulushlar to'g'rimi
export function payRulesError(f, t) {
  if (f.pay_mode === 'simple') return null
  if (f.late_mode === 'min_fixed' && !(n(f.late_fine_per_minute) > 0)) return t('pr.err_amount', { what: t('pr.late_lbl') })
  if (f.late_mode === 'case' && !(n(f.late_fine_per_case) > 0)) return t('pr.err_amount', { what: t('pr.late_lbl') })
  if (f.early_mode === 'min_fixed' && !(n(f.early_fine_per_minute) > 0)) return t('pr.err_amount', { what: t('pr.early_lbl') })
  if (f.late_mode === 'kpi' && (n(f.late_day_credit) < 0 || n(f.late_day_credit) > 99)) return t('pr.err_credit')
  if (![f.use_attendance, f.use_tasks, f.use_rating].some(Boolean)) return t('pr.kpi_none')
  if (n(f.kpi_salary_share) < 1 || n(f.kpi_salary_share) > 100) return t('pr.err_share')
  if (weightSum(f) !== 100) return t('set.weights_error', { n: weightSum(f) })
  return null
}

export function weightSum(f) {
  return (f.use_attendance ? n(f.w_attendance) : 0) + (f.use_tasks ? n(f.w_tasks) : 0) + (f.use_rating ? n(f.w_rating) : 0)
}

export default function PayRules({ f, setF }) {
  const { t } = useI18n()
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const cur = f.currency || 'UZS'
  const grace = n(f.grace_minutes)
  const lateByMinute = f.late_mode === 'min_salary' || f.late_mode === 'min_fixed'

  const toggleKpi = (k, on) => setF((x) => {
    const y = { ...x, [k]: on }
    const list = [['use_attendance', 'w_attendance'], ['use_tasks', 'w_tasks'], ['use_rating', 'w_rating']].filter(([u]) => y[u])
    if (list.length === 1) y[list[0][1]] = 100
    // O'chirilgan qismning ulushi qolganlardan birinchisiga o'tadi — yig'indi 100 bo'lib qoladi
    if (!on && list.length > 1) {
      const wk = { use_attendance: 'w_attendance', use_tasks: 'w_tasks', use_rating: 'w_rating' }[k]
      y[list[0][1]] = n(y[list[0][1]]) + n(x[wk])
    }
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

  const setMode = (m) => setF((x) => {
    if (m === 'simple') return { ...x, pay_mode: m, early_mode: x.early_mode === 'none' ? 'none' : 'min_salary' }
    const y = { ...x, pay_mode: m }
    if (n(y.kpi_salary_share) === 0) y.kpi_salary_share = 30
    if (y.late_mode === 'none' || y.late_mode === 'kpi') y.late_mode = 'min_salary'
    if (!y.use_attendance && !y.use_tasks && !y.use_rating) Object.assign(y, { use_attendance: true, w_attendance: 100 })
    return y
  })
  const simple = f.pay_mode === 'simple'

  const modePanel = (
    <section className="panel">
      <h2>{t('pr.mode_h')}</h2>
      <div className="seg" role="group" aria-label={t('pr.mode_h')}>
        <button type="button" aria-pressed={simple} onClick={() => setMode('simple')}>{t('pr.mode_simple')}</button>
        <button type="button" aria-pressed={!simple} onClick={() => setMode('kpi')}>{t('pr.mode_kpi')}</button>
      </div>
      {simple ? (
        <>
          <div className="simple-rule">
            <b>{t('pr.simple_formula')}</b>
            <ul>
              <li>{t('pr.simple_absent')}</li>
              <li>{t('pr.simple_late', { g: grace })}</li>
              {f.early_mode !== 'none' && <li>{t('pr.simple_early')}</li>}
            </ul>
            <span className="muted small">{t('pr.simple_price')}</span>
          </div>
          <Toggle checked={f.late_fine_after_grace} onChange={(v) => set('late_fine_after_grace', v)}
            label={t('pr.after_grace', { n: grace })}
            hint={f.late_fine_after_grace ? t('pr.after_grace_on', { a: grace + 10, g: grace }) : t('pr.after_grace_off', { a: grace + 10 })} />
          <Toggle checked={f.early_mode !== 'none'} onChange={(v) => set('early_mode', v ? 'min_salary' : 'none')}
            label={t('pr.simple_early_toggle')} hint={t('pr.simple_early_hint')} />
        </>
      ) : (
        <p className="muted small" style={{ marginBottom: 0 }}>{t('pr.mode_kpi_hint')}</p>
      )}
    </section>
  )
  if (simple) return modePanel

  return (
    <>
      {modePanel}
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
            <input type="number" min="1" max="100" value={f.kpi_salary_share} onChange={(e) => set('kpi_salary_share', e.target.value)} />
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

    </>
  )
}
