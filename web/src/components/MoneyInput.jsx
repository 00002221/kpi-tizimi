import { useLayoutEffect, useRef } from 'react'

// Pul maydoni: yozish paytida xonalarga bo'linadi (3 000 000). Ichki qiymat — oddiy son matni ("3000000").
// onChange oddiy input kabi chaqiriladi: onChange({ target: { value: '3000000' } }).
const clean = (s) => {
  let v = String(s ?? '').replace(/[\s  ]/g, '').replace(',', '.').replace(/[^\d.]/g, '')
  const dot = v.indexOf('.')
  if (dot !== -1) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '').slice(0, 2)
  return v.replace(/^0+(?=\d)/, '')
}
const group = (v) => {
  const [int, dec] = v.split('.')
  const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return dec === undefined ? g : `${g},${dec}`
}

export default function MoneyInput({ value, onChange, ...rest }) {
  const ref = useRef(null)
  const caret = useRef(null) // kursordan oldingi raqamlar soni
  const shown = group(clean(value))

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || caret.current == null || document.activeElement !== el) return
    let n = caret.current, pos = 0
    while (pos < shown.length && n > 0) { if (/[\d,]/.test(shown[pos])) n--; pos++ }
    el.setSelectionRange(pos, pos)
    caret.current = null
  })

  const handle = (e) => {
    const raw = e.target.value
    const before = raw.slice(0, e.target.selectionStart ?? raw.length)
    caret.current = before.replace(/[^\d.,]/g, '').length
    onChange?.({ target: { value: clean(raw) } })
  }

  return <input ref={ref} type="text" inputMode="decimal" autoComplete="off" value={shown} onChange={handle} {...rest} />
}
