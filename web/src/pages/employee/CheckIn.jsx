import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../supabase.js'
import { useAuth } from '../../auth/AuthProvider.jsx'
import { useI18n } from '../../i18n/index.jsx'
import { Alert, Button, Modal, Spinner, useToast } from '../../components/ui.jsx'
import OpenInBrowser from '../../components/OpenInBrowser.jsx'
import CameraCapture from '../../components/CameraCapture.jsx'
import FaceEnroll from '../../components/FaceEnroll.jsx'
import SlideConfirm from '../../components/SlideConfirm.jsx'
import DayTimeline, { fromMin, toMin } from '../../components/DayTimeline.jsx'
import { faceDescriptor, loadFaceModels } from '../../lib/face.js'
import { addDays, cls, distanceM, errorText, fmtMinutes, fmtNum, fmtTime, getPosition, hhmm, isoDow, monthStart, nowTimeIn } from '../../lib/utils.js'
import MonthCalendar from '../../components/MonthCalendar.jsx'

const WEEKDAYS = { uz: ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'] }
const MONTHS = { uz: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'] }

function longDate(dateStr, lang) {
  const d = new Date(dateStr + 'T12:00:00Z')
  if (lang === 'uz') return `${WEEKDAYS.uz[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS.uz[d.getUTCMonth()]}`
  const s = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d)
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const fmtDist = (m) => (m >= 1000 ? `${fmtNum(m / 1000, 1)} km` : `${Math.round(m)} m`)

// Qoida bo'yicha rad etishlar — brauzerda ham xuddi shunday bo'ladi
const BUSINESS_ERRORS = ['ALREADY_CHECKED_IN', 'ALREADY_CHECKED_OUT', 'NOT_CHECKED_IN', 'WORKDAY_OVER', 'NOT_ACTIVE', 'NOT_MEMBER']

export default function CheckIn({ embedded }) {
  const { t, lang } = useI18n()
  const { member, company } = useAuth()
  const toast = useToast()
  const tz = company?.timezone || 'Asia/Tashkent'
  const [today, setToday] = useState(null)
  const [month, setMonth] = useState(null)
  const [week, setWeek] = useState([])
  const [loadErr, setLoadErr] = useState(null)
  const [clock, setClock] = useState(nowTimeIn(tz))
  const [phase, setPhase] = useState('idle') // idle | locating | camera | face | sending
  const [action, setAction] = useState(null) // 'in' | 'out'
  const [pos, setPos] = useState(null)
  const [error, setErrorText] = useState(null)
  const [errCode, setErrCode] = useState(null)
  // Xato matni va kodi (kod — bot ichida «Brauzerda ochish»ni ko'rsatish uchun)
  const setError = (txt, e) => { setErrorText(txt); setErrCode(txt ? (e?.message || 'OTHER') : null) }
  const [confirmEarly, setConfirmEarly] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_today')
    if (error) return setLoadErr(errorText(error, t))
    setToday(data)
    setLoadErr(null)
    const mon = addDays(data.date, 1 - isoDow(data.date))
    const [rep, wk] = await Promise.all([
      supabase.rpc('month_report', { p_month: monthStart(data.date) }),
      supabase.rpc('attendance_grid', { p_from: mon, p_to: addDays(mon, 6) }),
    ])
    setMonth((rep.data || []).find((r) => r.member_id === member.id) || null)
    setWeek((wk.data || []).filter((r) => r.member_id === member.id))
  }, [t, member.id])

  useEffect(() => { load() }, [load])
  const faceRequired = Boolean(today?.face?.required)
  const selfieRequired = Boolean(today?.office?.require_selfie)
  // Selfida yuz bo'lishi shart — model oldindan yuklanib turadi
  useEffect(() => { if (faceRequired || selfieRequired) loadFaceModels().catch(() => {}) }, [faceRequired, selfieRequired])
  useEffect(() => {
    const id = setInterval(() => setClock(nowTimeIn(tz)), 1000 * 15)
    return () => clearInterval(id)
  }, [tz])

  if (loadErr) return <div className="today-body" style={{ paddingTop: 16 }}><Alert kind="error">{loadErr}</Alert></div>
  if (!today) return <Spinner />

  const office = today.office
  // Belgi qo'yish mumkin bo'lgan joylar (filiallar). Eski baza — faqat 'office'
  const places = today.offices?.length ? today.offices
    : office.lat != null ? [{ lat: office.lat, lng: office.lng, radius_m: office.radius_m, name: null, is_home: true }] : []
  const hasPlace = places.length > 0
  const multi = Boolean(today.multi_branch)
  const att = today.attendance
  const s = today.schedule
  const checkedIn = Boolean(att?.check_in_at)
  const checkedOut = Boolean(att?.check_out_at)
  const needsFace = today.face?.required && !today.face.enrolled
  const busy = ['locating', 'refining', 'face', 'sending'].includes(phase)

  const locate = async (onRefine) => {
    const target = places.map((x) => ({ lat: x.lat, lng: x.lng, radius: x.radius_m }))
    const c = await getPosition(target, { onRefine })
    const p = { latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy }
    // Eng mos joy: hududi ichidagi (o'z filiali afzal), bo'lmasa eng yaqini — serverdagi tartib bilan bir xil
    const best = places
      .map((x) => ({ ...x, d: distanceM(x.lat, x.lng, p.latitude, p.longitude) }))
      .sort((a, b) => (b.d <= b.radius_m) - (a.d <= a.radius_m) || b.is_home - a.is_home || a.d - b.d)[0]
    p.distance = best ? best.d : null
    p.radius = best?.radius_m
    p.place = best?.name || null
    setPos(p)
    return p
  }

  const checkLocation = async () => {
    setError(null)
    try { await locate() } catch (e) { setError(errorText(e, t), e) }
  }

  const start = async (kind) => {
    setError(null)
    setAction(kind)
    setPhase('locating')
    try {
      const p = await locate(() => setPhase('refining'))
      if (p.distance != null && p.distance > p.radius) {
        setError(t('err.OUT_OF_RANGE', { n: Math.round(p.distance) }), { message: 'OUT_OF_RANGE' })
        return setPhase('idle')
      }
      if (kind === 'in') {
        if (office.require_selfie) return setPhase('camera')
        return send('in', p, null)
      }
      if (today.is_workday && s.work_end && clock < hhmm(s.work_end)) {
        setPhase('idle')
        return setConfirmEarly(p)
      }
      return send('out', p)
    } catch (e) {
      setError(errorText(e, t), e)
      setPhase('idle')
    }
  }

  const send = async (kind, p, blob, descriptor = null) => {
    setPhase('sending')
    try {
      let selfiePath = null
      let face = descriptor
      if (kind === 'in' && blob && !face) {
        setPhase('face')
        try { face = await faceDescriptor(blob) } catch { face = null } // model yuklanmasa — "shubhali" bo'ladi
        setPhase('sending')
      }
      if (kind === 'in' && blob) {
        selfiePath = `${member.company_id}/${member.user_id}/${today.date}-${Date.now()}.jpg`
        const up = await supabase.storage.from('selfies').upload(selfiePath, blob, { contentType: 'image/jpeg' })
        if (up.error) throw up.error
      }
      const { data, error } = kind === 'in'
        ? await supabase.rpc('check_in', { p_lat: p.latitude, p_lng: p.longitude, p_accuracy: p.accuracy, p_selfie: selfiePath, p_face: face })
        : await supabase.rpc('check_out', { p_lat: p.latitude, p_lng: p.longitude, p_accuracy: p.accuracy })
      if (error) throw error
      if (kind === 'in') {
        toast(data.status === 'late' ? t('checkin.done_late', { n: data.late_minutes }) : t('checkin.done_ok'), data.status === 'late' ? 'warn' : 'ok')
        if (data.face_status === 'mismatch' || data.face_status === 'no_face') toast(t('face.flagged'), 'warn')
      } else {
        toast(t('checkout.done'))
      }
      await load()
    } catch (e) {
      setError(errorText(e, t), e)
    }
    setPhase('idle')
  }

  // Holat: ekran rangi va xabar
  const nowM = toMin(clock)
  const ws = toMin(s.work_start)
  const we = toMin(s.work_end)
  const graceEnd = ws + (s.grace_minutes || 0)
  let state, msg
  if (checkedOut) { state = 'done'; msg = t('today.done_msg', { d: fmtMinutes(att.worked_minutes ?? 0, t) }) }
  else if (checkedIn) {
    state = att.status === 'late' ? 'late' : 'ontime'
    msg = att.status === 'late' ? t('today.late_msg', { n: att.late_minutes }) : t('today.ontime_msg')
    // Kelgandan bir soat o'tgach — ish tugashigacha qolgan vaqt
    const inM = att.check_in_at ? toMin(fmtTime(att.check_in_at, company?.timezone)) : nowM
    if (we != null && nowM >= inM + 60 && nowM < we) msg = t('today.until_end', { d: fmtMinutes(we - nowM, t) })
    if (nowM > toMin(s.work_end)) msg = t('today.leave_reminder')
  } else if (!today.is_workday) { state = 'off'; msg = today.holiday ? t('checkin.holiday', { name: today.holiday }) : t('checkin.day_off') }
  else if (nowM < ws) { state = 'before'; msg = t('today.starts_in', { d: fmtMinutes(ws - nowM, t) }) }
  else if (nowM <= graceEnd) { state = 'before'; msg = t('today.grace_left', { time: fromMin(graceEnd) }) }
  else if (nowM <= we) {
    state = 'missing'
    // Ikki soatdan oshsa, «8 soat 48 daq kechikyapsiz» o'rniga oddiy eslatma
    msg = nowM - ws > 120 ? t('today.not_yet_long', { time: fromMin(ws) }) : t('today.late_now', { d: fmtMinutes(nowM - ws, t) })
  }
  else { state = 'missing'; msg = t('today.not_checked') }
  // Ish kuni tugagach «Keldim» belgilanmaydi (server ham qabul qilmaydi)
  const dayOver = !checkedIn && today.is_workday && nowM > we

  const inside = pos && pos.distance != null && pos.distance <= pos.radius
  const busyLabel = phase === 'locating' ? t('checkin.locating') : phase === 'refining' ? t('checkin.refining') : phase === 'face' ? t('face.checking') : t('today.sending')

  return (
    <div className={cls('today', embedded && 'today-embedded')}>
      <section className={`hero hero-${state}`}>
        <div className="hero-top">
          <span className="hero-company">{company?.name}{office.branch ? ` · ${office.branch}` : ''}</span>
        </div>
        <div className="hero-date">{longDate(today.date, lang)}</div>
        <div className="hero-clock">{clock}</div>
        <div className="hero-msg">{msg}</div>
        <div className="hero-chips">
          {checkedIn && <span className="hero-fact">{t('today.came_at', { time: fmtTime(att.check_in_at, tz) })}</span>}
          {checkedOut && <span className="hero-fact">{t('today.left_at', { time: fmtTime(att.check_out_at, tz) })}</span>}
          {!checkedOut && !dayOver && hasPlace && (
            pos ? (
              <button className={cls('chip', !inside && 'chip-bad')} onClick={checkLocation}>
                {inside && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>}
                {inside ? t('today.in_office', { n: Math.round(pos.distance) }) : t('today.far', { d: fmtDist(pos.distance) })}{multi && pos.place ? ` · ${pos.place}` : ''}
              </button>
            ) : (
              <button className="chip" onClick={checkLocation}>{t('today.check_location')}</button>
            )
          )}
          {pos && pos.accuracy != null && !checkedOut && <span className="chip">{t('today.gps', { n: Math.round(pos.accuracy) })}</span>}
        </div>
      </section>

      <div className="today-body">
        {!hasPlace && <Alert kind="warn">{t('checkin.no_office')}</Alert>}
        {error && (
          <Alert kind="error" action={action && <Button variant="ghost" size="sm" onClick={() => start(action)}>{t('common.retry')}</Button>}>
            {error}
          </Alert>
        )}
        {error && !BUSINESS_ERRORS.includes(errCode) && <OpenInBrowser />}
        {!checkedIn && needsFace && !dayOver && <FaceEnroll onDone={load} />}

        <section className="timeline-card">
          <h2>{t('today.timeline')}</h2>
          <DayTimeline
            schedule={s}
            now={checkedOut ? null : clock}
            checkIn={att?.check_in_at ? fmtTime(att.check_in_at, tz) : null}
            checkInLate={att?.status === 'late'}
            checkOut={att?.check_out_at ? fmtTime(att.check_out_at, tz) : null}
          />
        </section>

        {month && (
          <div className="mini-tiles">
            <div className="mini-tile"><span>{t('today.month_label')}</span><b>{month.on_time_days}<small className="of">/{month.on_time_days + month.late_days + month.absent_days}</small> <small>{t('today.days_ontime')}</small></b></div>
            <div className="mini-tile"><span>{t('today.late_total')}</span><b style={{ color: month.late_minutes ? 'var(--saffron-ink)' : undefined }}>{month.late_minutes} <small>{t('today.minutes')}</small></b></div>
          </div>
        )}

        {week.length === 7 && (
          <section className="timeline-card week-card">
            <h2>{t('today.this_week')}</h2>
            <MonthCalendar rows={week} tz={tz} today={today.date} legend={false} />
          </section>
        )}
      </div>

      <div className="today-actions">
        {dayOver && <p className="day-over-note">{t('today.day_over', { time: fromMin(we) })}</p>}
        {!checkedIn && !needsFace && !dayOver && (
          <>
            <p className="slide-hint">{office.require_selfie ? t('today.hint_selfie') : t('today.hint_gps')}</p>
            <SlideConfirm label={t('today.slide_in')} clickLabel={t('today.click_in')} busyLabel={busyLabel} loading={busy} disabled={!hasPlace} onConfirm={() => start('in')} />
          </>
        )}
        {checkedIn && !checkedOut && (
          <SlideConfirm light label={t('today.slide_out')} clickLabel={t('today.click_out')} busyLabel={busyLabel} loading={busy} onConfirm={() => start('out')} />
        )}
        {checkedOut && <p className="done-note">{t('checkin.day_done')}</p>}
      </div>

      <CameraCapture requireFace open={phase === 'camera'} onClose={() => setPhase('idle')} onCapture={(blob, d) => send('in', pos, blob, d)} />

      <Modal
        open={Boolean(confirmEarly)}
        onClose={() => setConfirmEarly(null)}
        title={t('checkout.early_title')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmEarly(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" onClick={() => { const p = confirmEarly; setConfirmEarly(null); send('out', p) }}>{t('checkout.early_confirm')}</Button>
          </>
        }
      >
        <p>{t('checkout.early_text2', { time: hhmm(s.work_end), d: fmtMinutes(Math.max(0, toMin(s.work_end) - toMin(clock)), t) })}</p>
        {(company?.early_fine_from_salary || Number(company?.early_fine_per_minute) > 0) && (
          <p className="text-danger" style={{ fontWeight: 600 }}>{t('checkout.early_money')}</p>
        )}
      </Modal>
    </div>
  )
}
