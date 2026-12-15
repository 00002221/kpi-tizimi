import { lazy, Suspense, useState } from 'react'
import { supabase } from '../supabase.js'
import { useAuth } from '../auth/AuthProvider.jsx'
import { useI18n } from '../i18n/index.jsx'
import { Button, Field, Modal, Spinner, Toggle, useConfirm, useToast } from './ui.jsx'
import { errorText, getPosition, hhmm } from '../lib/utils.js'
import { validLatLng } from '../lib/geo.js'
import { useBranches } from '../lib/branches.jsx'
import LocationFinder from './LocationFinder.jsx'
import TimeInput from './TimeInput.jsx'
import { WeekdayPicker } from '../pages/admin/Settings.jsx'

const MapPicker = lazy(() => import('./MapPicker.jsx'))

// Sozlamalar → Filiallar. Asosiy filial — yuqoridagi «Ishxona joylashuvi» va «Ish jadvali».
export default function BranchesSettings() {
  const { t } = useI18n()
  const { company } = useAuth()
  const { branches, homeOf, mainName, reload } = useBranches()
  const [edit, setEdit] = useState(null) // filial obyekti | { new: true } | { main: true }
  const count = (id) => Object.values(homeOf).filter((b) => (b ?? null) === id).length
  const sched = (b) => b.own_schedule
    ? `${hhmm(b.work_start || company.work_start)}–${hhmm(b.work_end || company.work_end)}`
    : t('br.common_schedule')
  const active = branches.filter((b) => !b.archived)
  const archived = branches.filter((b) => b.archived)

  return (
    <section className="panel">
      <h2>{t('br.title')}</h2>
      <p className="muted">{active.length ? t('br.hint_multi') : t('br.hint_single')}</p>
      <div className="br-list">
        <button type="button" className="br-row" onClick={() => setEdit({ main: true })}>
          <span className="br-main">
            <b>{mainName}</b>
            <span className="muted small">{t('br.main_sub')} · {t('br.n_emp', { n: count(null) })}</span>
          </span>
          <span className="link-btn">{t('common.edit')}</span>
        </button>
        {active.map((b) => (
          <button type="button" key={b.id} className="br-row" onClick={() => setEdit(b)}>
            <span className="br-main">
              <b>{b.name}</b>
              <span className="muted small">
                {b.office_lat == null ? t('br.no_location') : t('br.radius', { n: b.radius_m })} · {sched(b)} · {t('br.n_emp', { n: count(b.id) })}
              </span>
            </span>
            <span className="link-btn">{t('common.edit')}</span>
          </button>
        ))}
        {archived.map((b) => (
          <button type="button" key={b.id} className="br-row br-archived" onClick={() => setEdit(b)}>
            <span className="br-main"><b>{b.name}</b><span className="muted small">{t('br.archived')}</span></span>
            <span className="link-btn">{t('common.edit')}</span>
          </button>
        ))}
      </div>
      <div><Button variant="secondary" onClick={() => setEdit({ new: true })}>+ {t('br.add')}</Button></div>
      {edit?.main && <MainNameForm onClose={() => setEdit(null)} />}
      {edit && !edit.main && (
        <BranchForm b={edit.new ? null : edit} members={edit.new ? 0 : count(edit.id)}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload() }} />
      )}
    </section>
  )
}

function MainNameForm({ onClose }) {
  const { t } = useI18n()
  const { company, refresh } = useAuth()
  const toast = useToast()
  const [name, setName] = useState(company.main_branch_name || '')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const { error } = await supabase.from('companies').update({ main_branch_name: name.trim() || null }).eq('id', company.id)
    setBusy(false)
    if (error) return toast(errorText(error, t), 'error')
    toast(t('common.saved'))
    await refresh()
    onClose()
  }
  return (
    <Modal open onClose={onClose} title={t('br.main')} footer={<>
      <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
      <Button onClick={save} loading={busy}>{t('common.save')}</Button>
    </>}>
      <div className="stack">
        <Field label={t('br.name')} hint={t('br.main_name_hint')}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t('br.main')} />
        </Field>
        <p className="muted small">{t('br.main_where')}</p>
      </div>
    </Modal>
  )
}

function BranchForm({ b, members, onClose, onSaved }) {
  const { t } = useI18n()
  const { company } = useAuth()
  const toast = useToast()
  const confirm = useConfirm()
  const [f, setF] = useState(() => ({
    name: b?.name || '', office_lat: b?.office_lat ?? '', office_lng: b?.office_lng ?? '', radius_m: b?.radius_m ?? company.radius_m ?? 100,
    own_schedule: b?.own_schedule ?? false,
    work_start: hhmm(b?.work_start || company.work_start), work_end: hhmm(b?.work_end || company.work_end),
    grace_minutes: b?.grace_minutes ?? company.grace_minutes ?? 0,
    break_start: b?.own_schedule ? (b.break_start ? hhmm(b.break_start) : '') : (company.break_start ? hhmm(company.break_start) : ''),
    break_end: b?.own_schedule ? (b.break_end ? hhmm(b.break_end) : '') : (company.break_end ? hhmm(company.break_end) : ''),
    work_days: b?.work_days || company.work_days || [],
  }))
  const [busy, setBusy] = useState(false)
  const [locBusy, setLocBusy] = useState(false)
  const setV = (k, v) => setF((x) => ({ ...x, [k]: v }))

  const myLocation = async () => {
    setLocBusy(true)
    try {
      const c = await getPosition()
      setF((x) => ({ ...x, office_lat: +c.latitude.toFixed(6), office_lng: +c.longitude.toFixed(6) }))
      toast(t('set.loc_taken', { n: Math.round(c.accuracy) }))
    } catch (e) { toast(errorText(e, t), 'error') }
    setLocBusy(false)
  }

  const save = async () => {
    if (!f.name.trim()) return toast(t('br.name_required'), 'error')
    const coord = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')))
    const lat = coord(f.office_lat), lng = coord(f.office_lng)
    if (lat == null || lng == null || !validLatLng(lat, lng)) return toast(t('br.location_required'), 'error')
    const payload = {
      company_id: company.id, name: f.name.trim(), office_lat: lat, office_lng: lng,
      radius_m: Math.min(5000, Math.max(10, Number(f.radius_m) || 100)),
      own_schedule: f.own_schedule,
      ...(f.own_schedule
        ? { work_start: f.work_start, work_end: f.work_end, grace_minutes: Number(f.grace_minutes) || 0,
            break_start: f.break_start || null, break_end: f.break_end || null, work_days: f.work_days }
        : { work_start: null, work_end: null, grace_minutes: null, break_start: null, break_end: null, work_days: null }),
    }
    setBusy(true)
    const { error } = b
      ? await supabase.from('branches').update(payload).eq('id', b.id)
      : await supabase.from('branches').insert(payload)
    setBusy(false)
    if (error) return toast(errorText(error, t), 'error')
    toast(t('common.saved'))
    onSaved()
  }

  const setArchived = async (v) => {
    if (v && !await confirm(t('br.archive_confirm', { name: b.name }))) return
    setBusy(true)
    const { error } = await supabase.from('branches').update({ archived: v }).eq('id', b.id)
    setBusy(false)
    if (error) return toast(errorText(error, t), 'error')
    onSaved()
  }

  const remove = async () => {
    if (!await confirm(t('br.delete_confirm', { name: b.name }))) return
    setBusy(true)
    const { error } = await supabase.from('branches').delete().eq('id', b.id)
    setBusy(false)
    if (error) return toast(error.code === '23503' ? t('br.in_use') : errorText(error, t), 'error')
    onSaved()
  }

  return (
    <Modal open wide onClose={onClose} title={b ? b.name : t('br.add')} footer={<>
      {b && !b.archived && <Button variant="danger-ghost" onClick={members ? () => toast(t('err.BRANCH_HAS_MEMBERS'), 'error') : remove} disabled={busy}>{t('common.delete')}</Button>}
      {b?.archived && <Button variant="ghost" onClick={() => setArchived(false)} disabled={busy}>{t('br.unarchive')}</Button>}
      <div className="toolbar-spacer" />
      <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
      <Button onClick={save} loading={busy}>{t('common.save')}</Button>
    </>}>
      <div className="stack">
        <Field label={t('br.name')}><input value={f.name} onChange={(e) => setV('name', e.target.value)} maxLength={60} placeholder={t('br.name_ph')} /></Field>

        <h3 className="sub-h">{t('set.office')}</h3>
        <LocationFinder onPick={(lat, lng) => setF((x) => ({ ...x, office_lat: lat, office_lng: lng }))} />
        <Suspense fallback={<div className="map-box"><Spinner /></div>}>
          <MapPicker lat={f.office_lat === '' ? null : f.office_lat} lng={f.office_lng === '' ? null : f.office_lng} radius={Number(f.radius_m) || 100}
            onPick={(lat, lng) => setF((x) => ({ ...x, office_lat: +lat.toFixed(6), office_lng: +lng.toFixed(6) }))} />
        </Suspense>
        <Button variant="secondary" onClick={myLocation} loading={locBusy}>{t('set.use_my_location')}</Button>
        <div className="grid-2-tight">
          <Field label={t('set.lat')}><input type="text" inputMode="decimal" autoComplete="off" value={f.office_lat ?? ''} onChange={(e) => setV('office_lat', e.target.value)} /></Field>
          <Field label={t('set.lng')}><input type="text" inputMode="decimal" autoComplete="off" value={f.office_lng ?? ''} onChange={(e) => setV('office_lng', e.target.value)} /></Field>
        </div>
        <Field label={t('set.radius', { n: f.radius_m })} hint={t('set.radius_hint')}>
          <input type="range" min="20" max="1000" step="10" value={f.radius_m} onChange={(e) => setV('radius_m', e.target.value)} />
        </Field>

        <h3 className="sub-h">{t('set.schedule')}</h3>
        <Toggle checked={f.own_schedule} onChange={(v) => setV('own_schedule', v)} label={t('br.own_schedule')}
          hint={f.own_schedule ? undefined : t('br.own_schedule_hint', { s: `${hhmm(company.work_start)}–${hhmm(company.work_end)}` })} />
        {f.own_schedule && (<>
          <div className="time-pair">
            <Field label={t('set.work_start')}><TimeInput value={f.work_start} onChange={(v) => setV('work_start', v)} /></Field>
            <Field label={t('set.work_end')}><TimeInput value={f.work_end} onChange={(v) => setV('work_end', v)} /></Field>
          </div>
          <label className="field">
            <span className="grace-row"><span className="field-label">{t('set.grace')}</span><b>{t('unit.min', { n: f.grace_minutes || 0 })}</b></span>
            <input type="range" min="0" max="60" step="1" value={f.grace_minutes || 0} onChange={(e) => setV('grace_minutes', e.target.value)} />
          </label>
          <Toggle checked={Boolean(f.break_start)} onChange={(v) => setF((x) => ({ ...x, break_start: v ? '13:00' : '', break_end: v ? '14:00' : '' }))} label={t('set.has_break')} />
          {f.break_start && (
            <div className="time-pair">
              <Field label={t('set.break_start')}><TimeInput value={f.break_start} onChange={(v) => setV('break_start', v)} /></Field>
              <Field label={t('set.break_end')}><TimeInput value={f.break_end} onChange={(v) => setV('break_end', v)} /></Field>
            </div>
          )}
          <Field label={t('set.work_days')}><WeekdayPicker value={f.work_days} onChange={(v) => setV('work_days', v)} /></Field>
        </>)}
        {b && !b.archived && members === 0 && (
          <button type="button" className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={() => setArchived(true)}>{t('br.archive')}</button>
        )}
      </div>
    </Modal>
  )
}
