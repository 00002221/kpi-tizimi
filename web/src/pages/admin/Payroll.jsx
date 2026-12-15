import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../supabase.js'
import { useAuth } from '../../auth/AuthProvider.jsx'
import { useI18n } from '../../i18n/index.jsx'
import { useBranches } from '../../lib/branches.jsx'
import { Alert, Button, Empty, Field, Modal, PageHeader, Spinner, useConfirm, useToast } from '../../components/ui.jsx'
import MoneyInput from '../../components/MoneyInput.jsx'
import { groupAdvances, loadAdvances, sumAdvances } from '../../lib/advances.js'
import KpiBreakdown from '../../components/KpiBreakdown.jsx'
import { exportXlsx } from '../../lib/excel.js'
import { errorText, fmtMinutes, fmtMoney, fmtNum, monthEnd, todayIn } from '../../lib/utils.js'
import { MonthPicker } from '../../components/DatePickers.jsx'

// Vaqtida kelish ulushi: kelgan kunlarning nechtasida vaqtida kelgan (pulga ta'sir qilmaydi, faqat ko'rsatish)
// Vaqtida kelgan kunlar — barcha ish kunlaridan (kelmagan kunlar ham kiradi), xodim ilovasidagi bilan bir xil
const onTimePct = (r) => {
  const work = (r.on_time_days || 0) + (r.late_days || 0) + (r.absent_days || 0)
  return work ? (100 * (r.on_time_days || 0)) / work : null
}
const pctCls = (p) => (p == null || p >= 90 ? '' : p >= 70 ? 'text-late' : 'text-danger')

function kpiClass(k) {
  if (k == null) return ''
  return k >= 85 ? 'kpi-good' : k >= 60 ? 'kpi-mid' : 'kpi-low'
}

export default function Payroll() {
  const { t } = useI18n()
  const { company } = useAuth()
  const toast = useToast()
  const confirm = useConfirm()
  const cur = company.currency
  // Oddiy rejim (KPI ulushi 0): oylik to'liq qat'iy, KPI ustunlari ko'rsatilmaydi
  const simple = Number(company.kpi_salary_share) === 0
  const thisMonth = todayIn(company.timezone).slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const [allRows, setRows] = useState(null)
  const br = useBranches()
  const rows = useMemo(() => allRows && allRows.filter((r) => br.inScope(r.member_id)), [allRows, br.inScope])
  const [error, setError] = useState(null)
  const [detail, setDetail] = useState(null)
  const [adv, setAdv] = useState({}) // member_id -> avanslar ro'yxati
  const [advForm, setAdvForm] = useState(null) // { member } — avans berish oynasi
  const [advVer, setAdvVer] = useState(0)
  const [grid, setGrid] = useState(null) // member_id -> shu oy kunlari («Batafsil» uchun)

  // «Batafsil» ochilganda: shu oyning kunlari (kim qachon kech qoldi / kelmadi)
  const needGrid = Boolean(detail)
  useEffect(() => {
    if (!needGrid) return
    let alive = true
    setGrid(null)
    supabase.rpc('attendance_grid', { p_from: month + '-01', p_to: monthEnd(month + '-01') }).then(({ data }) => {
      if (!alive) return
      const by = {}
      for (const r of data || []) (by[r.member_id] ||= []).push(r)
      setGrid(by)
    })
    return () => { alive = false }
  }, [month, needGrid])

  useEffect(() => {
    let alive = true
    loadAdvances(month).then(({ list, error }) => {
      if (!alive) return
      if (error) setError(errorText(error, t))
      setAdv(groupAdvances(list))
    })
    return () => { alive = false }
  }, [month, advVer, t])

  const advOf = (id) => sumAdvances(adv[id])
  const advScoped = Object.entries(adv).filter(([id]) => br.inScope(id))
  const anyAdv = advScoped.length > 0
  const totalAdv = advScoped.reduce((s, [, l]) => s + sumAdvances(l), 0)

  const deleteAdvance = async (a) => {
    if (!await confirm(t('adv.delete_confirm', { n: fmtMoney(a.amount, cur) }))) return
    const { error } = await supabase.from('advances').delete().eq('id', a.id)
    if (error) return toast(errorText(error, t), 'error')
    toast(t('adv.deleted'))
    setAdvVer((v) => v + 1)
  }

  useEffect(() => {
    let alive = true
    setRows(null)
    supabase.rpc('month_report', { p_month: month + '-01' }).then(({ data, error }) => {
      if (!alive) return
      setError(error ? errorText(error, t) : null)
      setRows(data || [])
    })
    return () => { alive = false }
  }, [month, t])

  const total = (k) => (rows || []).reduce((s, r) => s + Number(r[k] || 0), 0)

  const doExport = () => exportXlsx(`kpi-oylik-${month}`, [{
    name: month,
    rows: rows.map((r) => ({
      [t('col.employee')]: r.full_name,
      [t('col.position')]: r.position || '',
      ...(br.multi ? { [t('br.branch')]: br.nameOf(br.homeOf[r.member_id] ?? null) } : {}),
      [t('rep.planned')]: r.planned_days,
      [t('rep.on_time')]: r.on_time_days,
      [t('rep.late')]: r.late_days,
      [t('rep.absent')]: r.absent_days,
      [t('rep.excused')]: r.excused_days,
      [t('col.late_min')]: r.late_minutes,
      [t('col.early_min')]: r.early_minutes,
      [t('rep.tasks')]: `${r.tasks_done_on_time + r.tasks_done_late}/${r.tasks_total}`,
      [t('rep.rating')]: r.rating ?? '',
      [t('kpi.attendance') + ' %']: r.attendance_score ?? '',
      [t('kpi.tasks') + ' %']: r.task_score ?? '',
      [t('kpi.rating') + ' %']: r.rating_score ?? '',
      KPI: r.kpi ?? '',
      [t('pay.base')]: Number(r.base_salary),
      [t('pay.fixed_part')]: Number(r.fixed_part),
      [t('pay.kpi_part')]: Number(r.kpi_part),
      [t('pay.absence')]: Number(r.absence_deduction),
      [t('pay.late_fine')]: Number(r.late_fine),
      [t('pay.early_fine')]: Number(r.early_fine),
      [t('pay.total')]: Number(r.salary),
      [t('pay.advance')]: advOf(r.member_id),
      [t('pay.to_hand')]: Number(r.salary) - advOf(r.member_id),
    })),
  }])

  return (
    <div className="stack-lg">
      <PageHeader title={simple ? t('nav.salary') : t('nav.payroll')} sub={month === thisMonth ? t('pay.current_note') : undefined}>
        <Button variant="secondary" onClick={() => setAdvForm({ member: '' })} disabled={!rows?.length}>{t('adv.give')}</Button>
        <Button variant="secondary" onClick={doExport} disabled={!rows?.length}>{t('common.export_excel')}</Button>
      </PageHeader>
      <div className="toolbar">
        <MonthPicker value={month} max={thisMonth} onChange={setMonth} />
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty title={t('att.no_employees')} /> : (<>
        <div className="m-list only-mobile">
          {rows.map((r) => {
            const ded = Number(r.absence_deduction) + Number(r.late_fine) + Number(r.early_fine)
            return (
              <button key={r.member_id} type="button" className="m-card m-card-col" onClick={() => setDetail(r)}>
                <div className="m-card-row">
                  <div className="m-card-main">
                    <div className="m-card-title">{r.full_name}</div>
                    {r.position && <div className="m-card-sub">{r.position}</div>}
                  </div>
                  {!simple && <span className={`kpi-pill ${kpiClass(r.kpi)}`}>{r.kpi == null ? '—' : fmtNum(r.kpi, 1)}</span>}
                </div>
                <div className="m-card-money">
                  <span className="muted small">{advOf(r.member_id) ? t('pay.to_hand') : t('pay.total')}</span>
                  <b className={Number(r.salary) < advOf(r.member_id) ? 'text-danger' : ''}>{fmtMoney(Number(r.salary) - advOf(r.member_id), cur)}</b>
                </div>
                {ded > 0 && (
                  <div className="m-card-money m-card-ded">
                    <span className="muted small">{t('pay.deductions')}</span>
                    <span className="text-danger">−{fmtMoney(ded, cur)}</span>
                  </div>
                )}
                {advOf(r.member_id) > 0 && (
                  <div className="m-card-money m-card-ded">
                    <span className="muted small">{t('pay.advance')}</span>
                    <span className="text-danger">−{fmtMoney(advOf(r.member_id), cur)}</span>
                  </div>
                )}
                {r.late_days > 0 && (
                  <div className="late-strip">{t('pay.late_strip', { n: r.late_days, m: fmtMinutes(r.late_minutes, t) })}</div>
                )}
                <div className="m-card-facts">
                  {!simple && <span>{t('kpi.attendance')} <b>{r.attendance_score == null ? '—' : fmtNum(r.attendance_score, 1)}</b></span>}
                  {onTimePct(r) != null && <span>{t('pay.on_time')} <b className={pctCls(onTimePct(r))}>{fmtNum(onTimePct(r), 0)}%</b></span>}
                  {simple && <span>{t('rep.absent')} <b className={r.absent_days ? 'text-danger' : ''}>{r.absent_days}</b></span>}
                  {!simple && <span>{t('kpi.tasks')} <b>{r.task_score == null ? '—' : fmtNum(r.task_score, 1)}</b></span>}
                  {!simple && <span>{t('kpi.rating')} <b>{r.rating ?? '—'}</b></span>}
                </div>
              </button>
            )
          })}
          <div className="m-card m-card-total">
            <span>{t('pay.sum')}</span>
            <b>{fmtMoney(total('salary') - totalAdv, cur)}</b>
          </div>
        </div>
        <div className="table-wrap only-desktop">
          <table className={`table${anyAdv ? ' table-tight' : ''}`}>
            <thead>
              <tr>
                <th>{t('col.employee')}</th>
                {!simple && <th className="num">KPI</th>}
                <th className="num">{simple ? t('pay.on_time') : t('kpi.attendance')}</th>
                {simple && <th className="num">{t('rep.absent')}</th>}
                {!simple && <th className="num">{t('kpi.tasks')}</th>}
                {!simple && <th className="num">{t('kpi.rating')}</th>}
                <th className="num">{t('pay.base')}</th>
                <th className="num">{t('pay.deductions')}</th>
                {anyAdv && <th className="num">{t('pay.advance')}</th>}
                <th className="num">{anyAdv ? t('pay.to_hand') : t('pay.total')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const ded = Number(r.absence_deduction) + Number(r.late_fine) + Number(r.early_fine)
                return (
                  <tr key={r.member_id}>
                    <td><div className="cell-name">{r.full_name}</div><div className="muted small">{r.position || ''}</div></td>
                    {!simple && <td className="num"><span className={`kpi-pill ${kpiClass(r.kpi)}`}>{r.kpi == null ? '—' : fmtNum(r.kpi, 1)}</span></td>}
                    <td className="num">
                      {simple
                        ? (onTimePct(r) == null ? '—' : <span className={pctCls(onTimePct(r))}>{fmtNum(onTimePct(r), 0)}%</span>)
                        : (r.attendance_score == null ? '—' : fmtNum(r.attendance_score, 1))}
                      {r.late_days > 0 && <div><span className="late-chip" title={fmtMinutes(r.late_minutes, t)}>{t('pay.late_short', { n: r.late_days })}</span></div>}
                    </td>
                    {simple && <td className="num">{r.absent_days || '—'}</td>}
                    {!simple && <td className="num">{r.task_score == null ? '—' : fmtNum(r.task_score, 1)}</td>}
                    {!simple && <td className="num">{r.rating ?? '—'}</td>}
                    <td className="num">{fmtMoney(r.base_salary, cur)}</td>
                    <td className="num text-danger">{ded ? `−${fmtMoney(ded, cur)}` : '—'}</td>
                    {anyAdv && <td className={`num ${advOf(r.member_id) ? 'text-danger' : 'muted'}`}>{advOf(r.member_id) ? `−${fmtMoney(advOf(r.member_id), cur)}` : '—'}</td>}
                    <td className={`num${Number(r.salary) < advOf(r.member_id) ? ' text-danger' : ''}`}><b>{fmtMoney(Number(r.salary) - advOf(r.member_id), cur)}</b></td>
                    <td className="num"><Button size="sm" variant="ghost" onClick={() => setDetail(r)}>{t('pay.details')}</Button></td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={simple ? 3 : 5}>{t('pay.sum')}</td>
                <td className="num">{fmtMoney(total('base_salary'), cur)}</td>
                <td className="num">−{fmtMoney(total('absence_deduction') + total('late_fine') + total('early_fine'), cur)}</td>
                {anyAdv && <td className="num">−{fmtMoney(totalAdv, cur)}</td>}
                <td className="num"><b>{fmtMoney(total('salary') - totalAdv, cur)}</b></td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </>)}

      <section className="panel formula">
        <h2>{t('pay.how_title')}</h2>
        {simple ? (
          <ol>
            <li>{t('pay.how_s1')}</li>
            <li>{t('pay.how_s2')}</li>
            <li>{t('pay.how_s3', { g: company.grace_minutes })}</li>
            {company.early_fine_from_salary && <li>{t('pay.how_s4')}</li>}
            <li>{t('pay.how_s5')}</li>
            <li>{t('pay.how_adv')}</li>
          </ol>
        ) : <ol>
          <li>{t('pay.how_1', { a: company.w_attendance, b: company.w_tasks, c: company.w_rating })}</li>
          <li>{t('pay.how_2', { credit: fmtNum(Number(company.late_day_credit) * 100) })}</li>
          <li>{t('pay.how_3')}</li>
          <li>{t('pay.how_4', { share: company.kpi_salary_share, fixed: 100 - company.kpi_salary_share })}</li>
          <li>{t('pay.how_5')}</li>
          <li>{t('pay.how_adv')}</li>
        </ol>}
      </section>

      <Modal open={Boolean(detail) && !advForm} onClose={() => setDetail(null)} title={detail?.full_name || ''} wide
        footer={<>
          <div className="toolbar-spacer" />
          <Button variant="secondary" onClick={() => setAdvForm({ member: detail.member_id })}>{t('adv.give')}</Button>
        </>}>
        {detail && <KpiBreakdown row={detail} company={company} advances={adv[detail.member_id] || []} onDeleteAdvance={deleteAdvance} days={grid ? grid[detail.member_id] || [] : null} />}
      </Modal>

      {advForm && (
        <AdvanceForm month={month} rows={rows || []} adv={adv} initialMember={advForm.member}
          onClose={() => setAdvForm(null)}
          onSaved={() => { setAdvForm(null); setAdvVer((v) => v + 1) }} />
      )}
    </div>
  )
}

// Avans berish: summa shu oyning oyligidan ayriladi
function AdvanceForm({ month, rows, adv, initialMember, onClose, onSaved }) {
  const { t } = useI18n()
  const { company, member: me } = useAuth()
  const toast = useToast()
  const cur = company.currency
  const today = todayIn(company.timezone)
  const first = `${month}-01`
  const last = monthEnd(first)
  const [f, setF] = useState({ member: initialMember || '', amount: '', day: today >= first && today <= last ? today : last, note: '' })
  const [busy, setBusy] = useState(false)
  const row = rows.find((r) => r.member_id === f.member)
  const amount = Number(f.amount) || 0
  const given = sumAdvances(adv[f.member])
  const left = row ? Number(row.salary) - given - amount : null

  const save = async () => {
    if (!f.member) return toast(t('att.pick_employee'), 'error')
    if (amount <= 0) return toast(t('adv.amount_err'), 'error')
    setBusy(true)
    const { error } = await supabase.from('advances').insert({
      company_id: company.id, member_id: f.member, amount, given_on: f.day, note: f.note.trim() || null, created_by: me.id,
    })
    setBusy(false)
    if (error) return toast(errorText(error, t), 'error')
    toast(t('adv.saved'))
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title={t('adv.give')}
      footer={<>
        <div className="toolbar-spacer" />
        <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
        <Button onClick={save} loading={busy}>{t('common.save')}</Button>
      </>}>
      <div className="stack">
        <Field label={t('col.employee')}>
          <select value={f.member} onChange={(e) => setF({ ...f, member: e.target.value })}>
            <option value="">{t('att.pick_employee')}</option>
            {rows.map((r) => <option key={r.member_id} value={r.member_id}>{r.full_name}</option>)}
          </select>
        </Field>
        <div className="grid-2-tight">
          <Field label={t('adv.amount')}>
            <MoneyInput value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="500 000" autoFocus={Boolean(initialMember)} />
          </Field>
          <Field label={t('common.date')}>
            <input type="date" value={f.day} min={first} max={last} onChange={(e) => e.target.value && setF({ ...f, day: e.target.value })} />
          </Field>
        </div>
        <Field label={t('col.note')}>
          <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t('adv.note_ph')} />
        </Field>
        {row && (
          <table className="salary-table adv-preview">
            <tbody>
              <tr><td>{month === today.slice(0, 7) ? t('pay.earned_so_far') : t('pay.earned')}</td><td>{fmtMoney(row.salary, cur)}</td></tr>
              {given > 0 && <tr className="minus"><td>{t('adv.given_before')}</td><td>−{fmtMoney(given, cur)}</td></tr>}
              {amount > 0 && <tr className="minus"><td>{t('adv.this_one')}</td><td>−{fmtMoney(amount, cur)}</td></tr>}
              <tr className={`total${left < 0 ? ' over' : ''}`}><td>{t('pay.to_hand')}</td><td>{fmtMoney(left, cur)}</td></tr>
            </tbody>
          </table>
        )}
        <p className="muted small" style={{ margin: 0 }}>{t('adv.hint')}</p>
      </div>
    </Modal>
  )
}
