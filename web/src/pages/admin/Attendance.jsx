import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../supabase.js'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider.jsx'
import { useI18n } from '../../i18n/index.jsx'
import { Alert, Button, Empty, FaceBadge, Field, Modal, PageHeader, Spinner, StatusBadge, Tabs, useToast, useConfirm } from '../../components/ui.jsx'
import { exportXlsx } from '../../lib/excel.js'
import { fromMin, toMin } from '../../components/DayTimeline.jsx'
import TimeInput from '../../components/TimeInput.jsx'
import useMembers from './useMembers.js'
import { useBranches } from '../../lib/branches.jsx'
import { cls, errorText, fmtDate, fmtMinutes, fmtTime, todayIn } from '../../lib/utils.js'
import { MonthPicker, DayPicker } from '../../components/DatePickers.jsx'

export default function Attendance() {
  const { t } = useI18n()
  const [sp] = useSearchParams()
  const [tab, setTab] = useState(sp.get('tab') === 'month' ? 'monthly' : 'daily')
  const [excused, setExcused] = useState(false)
  const [version, setVersion] = useState(0) // sababli kunlar saqlangach ro'yxatlar yangilanadi
  return (
    <div className="stack-lg">
      <PageHeader title={t('nav.attendance')}>
        <Button variant="secondary" onClick={() => setExcused(true)}>{t('att.excused_range')}</Button>
      </PageHeader>
      <Tabs value={tab} onChange={setTab} items={[
        { value: 'daily', label: t('att.daily') },
        { value: 'monthly', label: t('att.monthly') },
      ]} />
      {tab === 'daily' ? <Daily key={version} /> : <Monthly key={version} />}
      {excused && <ExcusedRange onClose={() => setExcused(false)} onSaved={() => { setExcused(false); setVersion((v) => v + 1) }} />}
    </div>
  )
}

// Bir necha kunni birdan «Sababli» qilish (kasallik, ta'til). Kelgan kunlarga tegilmaydi.
function ExcusedRange({ onClose, onSaved }) {
  const { t } = useI18n()
  const reasons = { sick: t('att.reason_sick'), vacation: t('att.reason_vacation'), trip: t('att.reason_trip'), other: t('att.reason_other') }
  const { company, member: me } = useAuth()
  const toast = useToast()
  const { members } = useMembers()
  const today = todayIn(company.timezone)
  const list = (members || []).filter((m) => m.status === 'active' && m.track_attendance !== false)
  const [f, setF] = useState({ member: '', from: today, to: today, reason: 'sick', note: '' })
  const [plan, setPlan] = useState(null)
  const [busy, setBusy] = useState(false)
  const from = f.from <= f.to ? f.from : f.to
  const to = f.from <= f.to ? f.to : f.from

  // Qaysi kunlar o'zgarishini oldindan hisoblash
  useEffect(() => {
    if (!f.member) { setPlan(null); return }
    let alive = true
    supabase.rpc('attendance_grid', { p_from: from, p_to: to }).then(({ data }) => {
      if (!alive) return
      const rows = (data || []).filter((r) => r.member_id === f.member && r.expected)
      setPlan({
        change: rows.filter((r) => !['present', 'late'].includes(r.status)),
        came: rows.filter((r) => ['present', 'late'].includes(r.status)).length,
      })
    })
    return () => { alive = false }
  }, [f.member, from, to])

  const save = async () => {
    if (!f.member) return toast(t('att.pick_employee'), 'error')
    if (!plan?.change.length) return toast(t('att.excused_nothing'), 'error')
    setBusy(true)
    const note = [reasons[f.reason], f.note.trim()].filter(Boolean).join(': ')
    const stamp = { status: 'excused', late_minutes: 0, early_leave_minutes: 0, note, edited_by: me.id, edited_at: new Date().toISOString() }
    const upd = plan.change.filter((r) => r.attendance_id).map((r) => r.attendance_id)
    const ins = plan.change.filter((r) => !r.attendance_id)
      .map((r) => ({ ...stamp, company_id: company.id, member_id: f.member, work_date: r.day }))
    let error = null
    if (upd.length) ({ error } = await supabase.from('attendance').update(stamp).in('id', upd))
    if (!error && ins.length) ({ error } = await supabase.from('attendance').insert(ins))
    setBusy(false)
    if (error) return toast(errorText(error, t), 'error')
    toast(t('att.excused_done', { n: plan.change.length }))
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title={t('att.excused_range')}
      footer={<>
        <div className="toolbar-spacer" />
        <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
        <Button onClick={save} loading={busy} disabled={!plan?.change.length}>{t('common.save')}</Button>
      </>}>
      <div className="stack">
        <Field label={t('col.employee')}>
          <select value={f.member} onChange={(e) => setF({ ...f, member: e.target.value })}>
            <option value="">{t('att.pick_employee')}</option>
            {list.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
          </select>
        </Field>
        <div className="grid-2-tight">
          <Field label={t('att.from')}><input type="date" value={f.from} onChange={(e) => e.target.value && setF({ ...f, from: e.target.value })} /></Field>
          <Field label={t('att.to')}><input type="date" value={f.to} onChange={(e) => e.target.value && setF({ ...f, to: e.target.value })} /></Field>
        </div>
        <Field label={t('att.reason')}>
          <select value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>
            {Object.entries(reasons).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label={t('col.note')}>
          <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t('att.note_ph')} />
        </Field>
        {plan && (
          <Alert kind={plan.change.length ? 'info' : 'warn'}>
            {plan.change.length ? t('att.excused_plan', { n: plan.change.length }) : t('att.excused_nothing')}
            {plan.came > 0 && <> {t('att.excused_came', { n: plan.came })}</>}
          </Alert>
        )}
        <p className="muted small" style={{ margin: 0 }}>{t('att.excused_hint')}</p>
      </div>
    </Modal>
  )
}

const ORDER = { late: 0, absent: 1, not_yet: 2, present: 3, excused: 4, holiday: 5, off: 6, future: 7 }

function Daily() {
  const { t } = useI18n()
  const { company } = useAuth()
  const tz = company.timezone
  const today = todayIn(tz)
  const [date, setDate] = useState(today)
  const [allRows, setRows] = useState(null)
  const br = useBranches()
  const [where, setWhere] = useState({}) // attendance_id -> qaysi filialda kelgan (null — asosiy)
  const rows = useMemo(() => allRows && allRows.filter((r) => br.inScope(r.member_id)), [allRows, br.inScope])
  // Boshqa filialda kelgan bo'lsa — o'sha filial nomi
  const otherPlace = (r) => {
    if (!br.multi || !r.attendance_id || !(r.attendance_id in where)) return null
    const at = where[r.attendance_id]
    return at !== (br.homeOf[r.member_id] ?? null) ? br.nameOf(at) : null
  }
  const [urls, setUrls] = useState({})
  const [refs, setRefs] = useState({}) // member_id -> yuz namunasi rasmi
  const [error, setError] = useState(null)
  const [edit, setEdit] = useState(null)
  const [photo, setPhoto] = useState(null)
  const [grace, setGrace] = useState({}) // member_id -> kechikish chegarasi (daqiqa)
  // Bosh sahifadan kelganda: ?f=late (filtr) yoki ?m=<xodim> (tahrirlash oynasi)
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState(params.get('f') || 'all')

  useEffect(() => {
    supabase.from('member_schedule').select('member_id, grace_minutes').eq('company_id', company.id)
      .then(({ data }) => setGrace(Object.fromEntries((data || []).map((g) => [g.member_id, g.grace_minutes || 0]))))
  }, [company.id])

  const load = useCallback(async () => {
    setRows(null)
    const { data, error } = await supabase.rpc('attendance_grid', { p_from: date, p_to: date })
    if (error) { setError(errorText(error, t)); setRows([]); return }
    setError(null)
    const sorted = [...data].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.full_name.localeCompare(b.full_name))
    setRows(sorted)
    if (br.multi) {
      const { data: w } = await supabase.from('attendance').select('id, branch_id').eq('company_id', company.id).eq('work_date', date)
      setWhere(Object.fromEntries((w || []).map((x) => [x.id, x.branch_id ?? null])))
    }
    const { data: profiles } = await supabase.from('face_profiles').select('member_id, photo_path').eq('company_id', company.id)
    setRefs(Object.fromEntries((profiles || []).map((p) => [p.member_id, p.photo_path])))
    const paths = [...sorted.map((r) => r.check_in_selfie), ...(profiles || []).map((p) => p.photo_path)].filter(Boolean)
    if (paths.length) {
      const { data: signed } = await supabase.storage.from('selfies').createSignedUrls(paths, 3600)
      setUrls(Object.fromEntries((signed || []).filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl])))
    } else setUrls({})
  }, [date, t, company.id, br.multi])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => (rows || []).filter((r) => matchFilter(r, filter)), [rows, filter])
  useEffect(() => {
    const m = params.get('m')
    if (!m || !rows) return
    const r = rows.find((x) => x.member_id === m)
    if (r && r.status !== 'future') setEdit(r)
    setParams({}, { replace: true })
  }, [rows, params, setParams])

  const doExport = () => exportXlsx(`davomat-${date}`, [{
    name: date,
    rows: rows.map((r) => ({
      [t('col.employee')]: r.full_name,
      [t('col.position')]: r.position || '',
      ...(br.multi ? { [t('br.branch')]: br.nameOf(br.homeOf[r.member_id] ?? null), [t('br.came_at')]: r.attendance_id && r.attendance_id in where ? br.nameOf(where[r.attendance_id]) : '' } : {}),
      [t('col.status')]: t('status.' + r.status),
      [t('col.in')]: r.check_in_at ? fmtTime(r.check_in_at, tz) : '',
      [t('col.out')]: r.check_out_at ? fmtTime(r.check_out_at, tz) + (r.check_out_auto ? ` (${t('att.auto_out')})` : '') : '',
      [t('col.late_min')]: r.status === 'late' ? r.late_minutes : 0,
      [t('col.early_min')]: r.early_leave_minutes || 0,
      [t('col.worked_min')]: r.worked_minutes ?? '',
      [t('col.distance')]: r.check_in_distance ?? '',
      [t('col.note')]: r.note || '',
    })),
  }])

  return (
    <>
      <div className="toolbar">
        <DayPicker value={date} max={today} onChange={setDate} />
        <div className="toolbar-spacer" />
        <Button variant="secondary" size="sm" onClick={doExport} disabled={!rows?.length}>{t('common.export_excel')}</Button>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty title={t('att.no_employees')} /> : (
        <>
        <DaySummary rows={rows} value={filter} onChange={setFilter} />
        {shown.length === 0 && <p className="muted">{t('att.filter_empty')}</p>}
        {shown.length > 0 && (
        <section className="panel only-mobile">
          <h2>{t('att.who_when')}</h2>
          <Arrivals rows={shown} tz={tz} grace={grace} placeOf={otherPlace} onOpen={(r) => r.status !== 'future' && setEdit(r)} />
        </section>
        )}
        {shown.length > 0 && (() => {
          // Ertalab hech kim ketmagan bo'lsa — bo'sh ustunlar ko'rsatilmaydi
          const hasOut = shown.some((r) => r.check_out_at)
          const hasDist = shown.some((r) => r.check_in_distance != null)
          const hasSelfie = shown.some((r) => r.check_in_selfie)
          return <div className="table-wrap only-desktop">
          <table className="table">
            <thead>
              <tr>
                <th>{t('col.employee')}</th><th>{t('col.status')}</th><th>{t('col.in')}</th>
                {hasOut && <><th>{t('col.out')}</th><th className="num">{t('col.early_min')}</th><th className="num">{t('col.worked')}</th></>}
                {hasDist && <th className="num">{t('col.distance')}</th>}{hasSelfie && <th>{t('col.selfie')}</th>}<th />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.member_id} className={cls(!r.expected && !r.attendance_id && 'row-dim')}>
                  <td><div className="cell-name">{r.full_name}</div>{r.position && <div className="muted small">{r.position}</div>}{otherPlace(r) && <div className="muted small">📍 {otherPlace(r)}</div>}</td>
                  <td><StatusBadge status={r.status} minutes={r.late_minutes} />{r.note && <div className="muted small">{r.note}</div>}</td>
                  <td>{fmtTime(r.check_in_at, tz)}</td>
                  {hasOut && <>
                  <td>{fmtTime(r.check_out_at, tz)}{r.check_out_auto && <span className="auto-tag" title={t('att.auto_out_hint')}>{t('att.auto_out')}</span>}</td>
                  <td className="num">{r.early_leave_minutes ? fmtMinutes(r.early_leave_minutes, t) : '—'}</td>
                  <td className="num">{fmtMinutes(r.worked_minutes, t)}</td>
                  </>}
                  {hasDist && <td className="num">{r.check_in_distance != null ? `${r.check_in_distance} m` : '—'}</td>}
                  {hasSelfie && <td>
                    {urls[r.check_in_selfie] ? (
                      <div className="selfie-cell">
                        <button className="thumb-btn" onClick={() => setPhoto({ ...r, url: urls[r.check_in_selfie], ref: urls[refs[r.member_id]] })}>
                          <img src={urls[r.check_in_selfie]} alt={r.full_name} className="thumb" />
                        </button>
                        <FaceBadge status={r.face_status} distance={r.face_distance} />
                      </div>
                    ) : '—'}
                  </td>}
                  <td className="num">
                    {r.status !== 'future' && <Button size="sm" variant="ghost" className="row-edit" onClick={() => setEdit(r)}>{t('common.edit')}</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        })()}
        </>
      )}
      {edit && (
        <EditRecord
          row={edit} date={date} grace={grace[edit.member_id]} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }}
          selfie={urls[edit.check_in_selfie]} reference={urls[refs[edit.member_id]]}
        />
      )}
      <Modal open={Boolean(photo)} onClose={() => setPhoto(null)} title={photo?.full_name || ''} wide={Boolean(photo?.ref)}>
        {photo && (
          photo.ref ? (
            <div className="stack">
              <div className="face-compare">
                <figure><img src={photo.ref} alt="" /><figcaption>{t('face.reference')}</figcaption></figure>
                <figure><img src={photo.url} alt="" /><figcaption>{t('face.checkin_photo')}, {fmtTime(photo.check_in_at, tz)}</figcaption></figure>
              </div>
              <div><FaceBadge status={photo.face_status} distance={photo.face_distance} /></div>
            </div>
          ) : <img src={photo.url} alt={photo.full_name} className="photo-full" />
        )}
      </Modal>
    </>
  )
}

// Kunlik xulosa: raqamni bosish — faqat o'sha xodimlar ko'rinadi
const came = (r) => r.status === 'present' || r.status === 'late'
const noCheckout = (r) => came(r) && r.check_out_auto
function matchFilter(r, f) {
  if (f === 'all') return true
  if (f === 'came') return came(r)
  if (f === 'no_out') return noCheckout(r)
  if (f === 'early') return came(r) && r.early_leave_minutes > 0
  return r.status === f
}
function DaySummary({ rows, value, onChange }) {
  const { t } = useI18n()
  const items = [
    ['all', t('att.f_all'), rows.length],
    ['came', t('att.f_came'), rows.filter(came).length],
    ['late', t('att.f_late'), rows.filter((r) => r.status === 'late').length],
    ['absent', t('att.f_absent'), rows.filter((r) => r.status === 'absent').length],
    ['not_yet', t('att.f_not_yet'), rows.filter((r) => r.status === 'not_yet').length],
    ['excused', t('att.f_excused'), rows.filter((r) => r.status === 'excused').length],
    ['early', t('att.f_early'), rows.filter((r) => came(r) && r.early_leave_minutes > 0).length],
    ['no_out', t('att.f_no_out'), rows.filter(noCheckout).length],
  ].filter(([k, , n]) => k === 'all' || k === 'came' || n > 0 || value === k)
  return (
    <div className="day-sum" role="group" aria-label={t('att.summary')}>
      {items.map(([k, label, n]) => (
        <button key={k} type="button" className={`day-sum-item sum-${k}`} aria-pressed={value === k} onClick={() => onChange(value === k && k !== 'all' ? 'all' : k)}>
          <b>{n}</b><span>{label}</span>
        </button>
      ))}
    </div>
  )
}

const ARR_ORDER = { present: 0, late: 0, not_yet: 1, absent: 2, excused: 3, holiday: 4, off: 5, future: 6 }

// Telefonda: kim qachon keldi — har bir xodim uchun ish boshlanishi atrofidagi shkala
function Arrivals({ rows, tz, grace = {}, placeOf = () => null, onOpen }) {
  const { t } = useI18n()
  const starts = rows.map((r) => toMin(r.work_start)).filter((v) => v != null)
  const minS = starts.length ? Math.min(...starts) : 540
  const maxS = starts.length ? Math.max(...starts) : 540
  let from = minS - 60
  let to = maxS + 60
  for (const r of rows) {
    if (!r.check_in_at) continue
    const m = toMin(fmtTime(r.check_in_at, tz))
    from = Math.min(from, Math.floor(m / 30) * 30)
    to = Math.max(to, Math.min(maxS + 240, Math.ceil(m / 30) * 30))
  }
  const span = to - from
  const pct = (m) => ((Math.min(to, Math.max(from, m)) - from) / span) * 100
  const sorted = [...rows].sort((a, b) => {
    const d = ARR_ORDER[a.status] - ARR_ORDER[b.status]
    if (d) return d
    if (a.check_in_at && b.check_in_at) return a.check_in_at.localeCompare(b.check_in_at)
    return a.full_name.localeCompare(b.full_name)
  })
  const short = (name) => { const [f, l] = name.split(' '); return l ? `${f} ${l[0]}.` : f }

  return (
    <div className="arrivals">
      <p className="muted small" style={{ margin: '0 0 6px' }}>{t('att.who_when_hint')}</p>
      <div className="arr-axis" aria-hidden="true">
        <span />
        <div className="tl-axis">
          <span style={{ left: '0%' }}>{fromMin(from)}</span>
          <span style={{ left: `${pct(minS)}%` }}>{fromMin(minS)}</span>
          <span style={{ left: '100%' }}>{fromMin(to)}</span>
        </div>
      </div>
      {sorted.map((r) => {
        const ws = toMin(r.work_start)
        const inM = r.check_in_at ? toMin(fmtTime(r.check_in_at, tz)) : null
        const flagged = r.face_status === 'mismatch' || r.face_status === 'no_face'
        return (
          <button key={r.member_id} className="arr-row" onClick={() => onOpen(r)} aria-label={`${r.full_name}: ${t('status.' + r.status)}${inM != null ? ', ' + fromMin(inM) : ''}`}>
            <span className="arr-name">
              <span className="arr-name-top">{short(r.full_name)}{flagged && <span className="arr-flag" title={t('face.mismatch')}>!</span>}</span>
              {placeOf(r) && <span className="arr-out">📍 {placeOf(r)}</span>}
              {inM != null && (
                r.check_out_auto ? <span className="arr-out out-auto">{t('att.out_none')}</span>
                  : r.check_out_at ? <span className={`arr-out${r.early_leave_minutes > 0 ? ' out-early' : ''}`}>{t('att.out_at', { t: fmtTime(r.check_out_at, tz) })}</span>
                    : <span className="arr-out">{t('att.out_still')}</span>
              )}
            </span>
            {inM != null ? (
              <span className="arr-bar">
                {grace[r.member_id] > 0 && (
                  <span className="arr-grace-zone" style={{ left: `${pct(ws)}%`, width: `${pct(ws + grace[r.member_id]) - pct(ws)}%` }} />
                )}
                <span className="arr-start" style={{ left: `${pct(ws)}%` }} />
                {r.status === 'late' && <span className="arr-late-seg" style={{ left: `${pct(ws)}%`, width: `${pct(inM) - pct(ws)}%` }} />}
                <span className="arr-dot" style={{ left: `${pct(inM)}%`, background: r.status === 'late' ? 'var(--saffron)' : 'var(--firuza)' }} />
                <span className="arr-time" style={pct(inM) > 55 ? { left: 10, color: r.status === 'late' ? 'var(--saffron-ink)' : 'var(--firuza-700)' } : { right: 10, color: r.status === 'late' ? 'var(--saffron-ink)' : 'var(--firuza-700)' }}>
                  {fromMin(inM)}{r.status === 'late' ? ` (+${r.late_minutes})` : ''}
                </span>
              </span>
            ) : (
              <span className={`arr-state st-${r.status}`}>{t('status.' + r.status)}{r.note ? `: ${r.note}` : ''}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// Bitta kun yozuvini tahrirlash: avval holat, keyin vaqtlar. Kechikish, erta ketish va ishlangan vaqt
// vaqtlardan serverda avtomatik hisoblanadi (admin_set_checkin / admin_set_checkout).
function EditRecord({ row, date, grace, onClose, onSaved, selfie, reference }) {
  const { t } = useI18n()
  const { company, member } = useAuth()
  const toast = useToast()
  const confirm = useConfirm()
  const tz = company.timezone
  const startKind = came(row) ? 'came' : ['excused', 'absent'].includes(row.status) ? row.status : 'excused'
  const [kind, setKind] = useState(startKind)
  const inInitial = row.check_in_at ? fmtTime(row.check_in_at, tz) : ''
  const outInitial = row.check_out_at ? fmtTime(row.check_out_at, tz) : ''
  const [inT, setInT] = useState(inInitial)
  const [out, setOut] = useState(outInitial)
  const [note, setNote] = useState(row.note || '')
  const [busy, setBusy] = useState(false)

  // Taxminiy kechikish (saqlashda server aniq hisoblaydi)
  const ws = toMin(row.work_start)
  const lateNow = kind === 'came' && inT && ws != null && row.expected ? Math.max(0, toMin(inT) - ws) : 0
  const graceMin = grace ?? 0
  const preview = kind !== 'came' || !inT ? null
    : lateNow > graceMin ? t('att.prev_late', { n: lateNow }) : t('att.prev_ontime')

  const save = async () => {
    setBusy(true)
    const fail = (error) => { setBusy(false); toast(errorText(error, t), 'error') }
    let id = row.attendance_id
    if (kind === 'came') {
      if (!inT) { setBusy(false); return toast(t('att.need_in'), 'error') }
      if (out && toMin(out) < toMin(inT)) { setBusy(false); return toast(t('err.CHECKOUT_BEFORE_CHECKIN'), 'error') }
      if (inT !== inInitial || !came(row)) {
        const r = await supabase.rpc('admin_set_checkin', { p_member: row.member_id, p_date: date, p_time: inT })
        if (r.error) return fail(r.error)
        id = r.data.id
      }
      // Ketish vaqti o'zgarmagan bo'lsa, ishlangan vaqtni admin_set_checkin o'zi qayta hisoblaydi («avto» belgisi saqlanadi)
      if (out !== outInitial) {
        const r = await supabase.rpc('admin_set_checkout', { p_attendance: id, p_time: out || null })
        if (r.error) return fail(r.error)
      }
      if (note.trim() !== (row.note || '')) {
        const { error } = await supabase.from('attendance').update({ note: note.trim() || null }).eq('id', id)
        if (error) return fail(error)
      }
    } else {
      const payload = { status: kind, late_minutes: 0, early_leave_minutes: 0, note: note.trim() || null, edited_by: member.id, edited_at: new Date().toISOString() }
      const { error } = id
        ? await supabase.from('attendance').update(payload).eq('id', id)
        : await supabase.from('attendance').insert({ ...payload, company_id: company.id, member_id: row.member_id, work_date: date })
      if (error) return fail(error)
    }
    setBusy(false)
    toast(t('common.saved'))
    onSaved()
  }

  const remove = async () => {
    if (!await confirm(t('att.delete_confirm'))) return
    const { error } = await supabase.from('attendance').delete().eq('id', row.attendance_id)
    if (error) return toast(errorText(error, t), 'error')
    onSaved()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`${row.full_name}, ${fmtDate(date)}`}
      footer={
        <>
          {row.attendance_id && <Button variant="danger-ghost" onClick={remove}>{t('att.delete_record')}</Button>}
          <div className="toolbar-spacer" />
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={save} loading={busy}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="stack">
        <div className="seg seg-wide" role="group" aria-label={t('col.status')}>
          {[['came', t('att.kind_came')], ['excused', t('att.kind_excused')], ['absent', t('att.kind_absent')]].map(([k, label]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{label}</button>
          ))}
        </div>

        {kind === 'came' && (
          <>
            {row.check_out_auto && out === outInitial && <Alert kind="warn">{t('att.auto_out_hint')}</Alert>}
            <div className="grid-2-tight">
              <Field label={t('att.checkin_time')}>
                <TimeInput value={inT} onChange={setInT} allowEmpty style={{ width: '100%' }} />
              </Field>
              <Field label={t('att.checkout_time')}>
                <TimeInput allowEmpty value={out} onChange={setOut} style={{ width: '100%' }} />
              </Field>
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              {preview && <b className={lateNow > graceMin ? 'text-late' : ''}>{preview}. </b>}
              {t('att.auto_calc', { s: row.work_start ? fromMin(ws) : '—', e: row.work_end ? fromMin(toMin(row.work_end)) : '—' })}
            </p>
          </>
        )}
        {kind === 'excused' && <p className="muted small" style={{ margin: 0 }}>{t('att.excused_hint')}</p>}
        {kind === 'absent' && <p className="muted small" style={{ margin: 0 }}>{t('att.absent_hint')}</p>}

        <Field label={t('col.note')}>
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('att.note_ph')} />
        </Field>

        {selfie && (
          reference ? (
            <div className="stack">
              <div className="face-compare">
                <figure><img src={reference} alt="" /><figcaption>{t('face.reference')}</figcaption></figure>
                <figure><img src={selfie} alt="" /><figcaption>{t('face.checkin_photo')}, {fmtTime(row.check_in_at, tz)}</figcaption></figure>
              </div>
              <div><FaceBadge status={row.face_status} distance={row.face_distance} /></div>
            </div>
          ) : <img src={selfie} alt="" className="photo-full" style={{ maxHeight: 260, objectFit: 'cover' }} />
        )}
      </div>
    </Modal>
  )
}

const CELL = { present: '✓', absent: '✕', excused: 'S', holiday: '★', not_yet: '…', off: '', future: '' }

function Monthly() {
  const { t } = useI18n()
  const { company } = useAuth()
  const [month, setMonth] = useState(todayIn(company.timezone).slice(0, 7))
  const [raw, setData] = useState(null)
  const br = useBranches()
  const data = useMemo(() => raw && { ...raw, matrix: raw.matrix.filter((m) => br.inScope(m.member_id)) }, [raw, br.inScope])
  const [error, setError] = useState(null)
  const [edit, setEdit] = useState(null) // { row, date, selfie }
  const [reload, setReload] = useState(0)
  const [openCard, setOpenCard] = useState(null) // telefonda bir vaqtda faqat bitta kalendar ochiq
  const [grace, setGrace] = useState({})

  useEffect(() => {
    supabase.from('member_schedule').select('member_id, grace_minutes').eq('company_id', company.id)
      .then(({ data }) => setGrace(Object.fromEntries((data || []).map((g) => [g.member_id, g.grace_minutes || 0]))))
  }, [company.id])

  // Kunni bosganda: o'sha kun yozuvini olib, tahrirlash oynasini ochish
  const openDay = async (memberId, day) => {
    const date = `${month}-${String(day).padStart(2, '0')}`
    const { data: rows, error } = await supabase.rpc('attendance_grid', { p_from: date, p_to: date })
    if (error) return setError(errorText(error, t))
    const row = (rows || []).find((r) => r.member_id === memberId)
    if (!row || row.status === 'future') return
    let selfie = null
    if (row.check_in_selfie) {
      const { data: sg } = await supabase.storage.from('selfies').createSignedUrl(row.check_in_selfie, 3600)
      selfie = sg?.signedUrl || null
    }
    setEdit({ row, date, selfie })
  }

  useEffect(() => {
    let alive = true
    setData(null)
    const d = month + '-01'
    Promise.all([
      supabase.rpc('month_matrix', { p_month: d }),
      supabase.rpc('month_report', { p_month: d }),
    ]).then(([mx, rep]) => {
      if (!alive) return
      const err = mx.error || rep.error
      setError(err ? errorText(err, t) : null)
      const byId = Object.fromEntries((rep.data || []).map((r) => [r.member_id, r]))
      setData({ matrix: mx.data || [], byId })
    })
    return () => { alive = false }
  }, [month, t, reload])

  const days = useMemo(() => data?.matrix[0]?.days.map((x) => x.d) || [], [data])
  const today = todayIn(company.timezone)

  const doExport = () => {
    const summary = data.matrix.map((m) => {
      const r = data.byId[m.member_id] || {}
      return {
        [t('col.employee')]: m.full_name,
        ...(br.multi ? { [t('br.branch')]: br.nameOf(br.homeOf[m.member_id] ?? null) } : {}),
        [t('rep.planned')]: r.planned_days, [t('rep.on_time')]: r.on_time_days, [t('rep.late')]: r.late_days,
        [t('rep.absent')]: r.absent_days, [t('rep.excused')]: r.excused_days,
        [t('col.late_min')]: r.late_minutes, [t('col.early_min')]: r.early_minutes,
        [t('col.worked_h')]: r.worked_minutes != null ? Math.round(r.worked_minutes / 6) / 10 : '',
      }
    })
    const matrix = data.matrix.map((m) => {
      const row = { [t('col.employee')]: m.full_name }
      m.days.forEach((x) => { row[String(x.d)] = x.s === 'late' ? `${x.l}'` : CELL[x.s] ?? '' })
      return row
    })
    exportXlsx(`davomat-${month}`, [{ name: t('att.summary'), rows: summary }, { name: t('att.matrix'), rows: matrix }])
  }

  return (
    <>
      <div className="toolbar">
        <MonthPicker value={month} onChange={setMonth} />
        <div className="toolbar-spacer" />
        <Button variant="secondary" size="sm" onClick={doExport} disabled={!data?.matrix.length}>{t('common.export_excel')}</Button>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!data ? <Spinner /> : data.matrix.length === 0 ? <Empty title={t('att.no_employees')} /> : (
        <>
          <div className="m-list only-mobile">
            {data.matrix.map((m) => (
              <MonthCard key={m.member_id} m={m} r={data.byId[m.member_id] || {}} month={month} onOpen={(d) => openDay(m.member_id, d)}
                open={openCard === m.member_id} onToggle={(v) => setOpenCard(v ? m.member_id : null)} />
            ))}
          </div>
          <p className="muted small only-desktop" style={{ margin: '0 0 -6px' }}>{t('att.click_hint')}</p>
          <div className="table-wrap only-desktop" tabIndex={0} role="region" aria-label={t('att.monthly')}>
            <table className="table matrix">
              <thead>
                <tr>
                  <th className="sticky-col">{t('col.employee')}</th>
                  <th className="num">{t('rep.on_time_s')}</th><th className="num">{t('rep.late_s')}</th>
                  <th className="num">{t('rep.absent_s')}</th><th className="num mx-sep">{t('col.late_min')}</th>
                  {days.map((d) => <th key={d} className="mx-day">{d}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.matrix.map((m) => {
                  const r = data.byId[m.member_id] || {}
                  return (
                    <tr key={m.member_id}>
                      <td className="sticky-col cell-name">{m.full_name}</td>
                      <td className="num">{r.on_time_days ?? '—'}</td>
                      <td className="num">{r.late_days ?? '—'}</td>
                      <td className="num">{r.absent_days ?? '—'}</td>
                      <td className="num mx-sep">{r.late_minutes ?? '—'}</td>
                      {m.days.map((x) => (
                        <td key={x.d} className={cls('mx-cell', `st-${x.s}`, `${month}-${String(x.d).padStart(2, '0')}` < today && 'is-past', x.s !== 'future' && 'mx-click')} title={`${x.d}: ${t('status.' + x.s)}${x.s === 'late' ? ` (${x.l} min)` : ''}`}
                          onClick={() => x.s !== 'future' && openDay(m.member_id, x.d)}>
                          {x.s === 'late' ? x.l : CELL[x.s]}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="legend">
            <span className="legend-item"><i className="legend-sw st-present">✓</i>{t('status.present')}</span>
            <span className="legend-item"><i className="legend-sw st-late">15</i>{t('att.legend_late')}</span>
            <span className="legend-item"><i className="legend-sw st-absent">✕</i>{t('status.absent')}</span>
            <span className="legend-item"><i className="legend-sw st-excused">S</i>{t('status.excused')}</span>
            <span className="legend-item"><i className="legend-sw st-holiday">★</i>{t('status.holiday')}</span>
            <span className="legend-item"><i className="legend-sw st-off" />{t('status.off')}</span>
          </div>
        </>
      )}
      {edit && (
        <EditRecord row={edit.row} date={edit.date} grace={grace[edit.row.member_id]} selfie={edit.selfie}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setReload((v) => v + 1) }} />
      )}
    </>
  )
}

// Telefonda: har bir xodim uchun oy kalendari (kunni bosib tahrirlash)
function MonthCard({ m, r, month, onOpen, open, onToggle }) {
  const { t } = useI18n()
  const setOpen = (v) => onToggle(typeof v === 'function' ? v(open) : v)
  const ref = useRef(null)
  // Ochilganda kartochka ekranda ko'rinsin (tepadagi kalendar yopilib, sahifa siljisa ham)
  useEffect(() => {
    if (open) requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }, [open])
  const lead = (new Date(`${month}-01T00:00:00`).getDay() + 6) % 7
  const weekdays = t('cal.weekdays').split(',')
  return (
    <div ref={ref} className="m-card m-card-col month-card">
      <button type="button" className="month-card-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="m-card-title">{m.full_name}</span>
        <span className="month-card-toggle">{open ? t('att.cal_hide') : t('att.cal_show')}</span>
      </button>
      <div className="m-card-facts">
        <span>{t('rep.on_time_s')} <b>{r.on_time_days ?? 0}</b></span>
        <span>{t('rep.late_s')} <b className={r.late_days ? 'text-late' : ''}>{r.late_days ?? 0}</b></span>
        <span>{t('rep.absent_s')} <b className={r.absent_days ? 'text-danger' : ''}>{r.absent_days ?? 0}</b></span>
        {r.excused_days > 0 && <span>{t('rep.excused')} <b>{r.excused_days}</b></span>}
      </div>
      {!open && (
        <button type="button" className="day-strip" onClick={() => setOpen(true)} aria-label={t('att.cal_show')}>
          {m.days.map((x) => <i key={x.d} className={cls('strip-cell', `st-${x.s}`)} />)}
        </button>
      )}
      {open && <div className="mini-cal">
        {weekdays.map((w) => <span key={w} className="mini-wd">{w}</span>)}
        {Array.from({ length: lead }).map((_, i) => <span key={'e' + i} />)}
        {m.days.map((x) => (
          <button key={x.d} type="button" className={cls('mini-day', `st-${x.s}`)} disabled={x.s === 'future'}
            onClick={() => onOpen(x.d)} aria-label={`${x.d}: ${t('status.' + x.s)}`}>
            <span>{x.d}</span>
            {x.s === 'late' && <small>{x.l}'</small>}
          </button>
        ))}
      </div>}
    </div>
  )
}
