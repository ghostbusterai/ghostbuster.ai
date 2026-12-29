/**
 * Date field with a pop-up calendar: click the field to open a month view with quick picks
 * (Today, Tomorrow, In 3 days, Next week). Value is a "YYYY-MM-DD" string like <input type="date">.
 * Keyboard: arrows move the day, Enter picks, Escape closes.
 */
import React, { useEffect, useRef, useState } from "react"
import { Icon, cx, INPUT_CLASS } from "./ui"

const pad = (n) => String(n).padStart(2, "0")
const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const fromIso = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || "") ? new Date(`${s}T12:00:00`) : null)
const addDays = (d, n) => {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]

function nextMonday(from) {
  const d = new Date(from)
  const add = ((8 - d.getDay()) % 7) || 7
  return addDays(d, add)
}

export default function DatePicker({ id, value, onChange, min, max, placeholder = "Pick a date", className = "", compact = false, ariaLabel }) {
  const [open, setOpen] = useState(false)
  const [alignRight, setAlignRight] = useState(false) // open leftward when the field is near the right edge
  const today = new Date()
  today.setHours(12, 0, 0, 0)
  const selected = fromIso(value)
  const [view, setView] = useState(() => {
    const base = selected || today
    return new Date(base.getFullYear(), base.getMonth(), 1)
  })
  const [focusDay, setFocusDay] = useState(() => selected || today)
  const rootRef = useRef(null)
  const gridRef = useRef(null)

  const minD = fromIso(min)
  const maxD = fromIso(max)
  const disabled = (d) => (minD && toIso(d) < toIso(minD)) || (maxD && toIso(d) > toIso(maxD))

  useEffect(() => {
    if (!open) return
    const base = selected || today
    setView(new Date(base.getFullYear(), base.getMonth(), 1))
    setFocusDay(base)
    const onDown = (e) => rootRef.current && !rootRef.current.contains(e.target) && setOpen(false)
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (open) gridRef.current?.querySelector('[data-focus="true"]')?.focus()
  }, [open, focusDay])

  function pick(d) {
    if (disabled(d)) return
    onChange(toIso(d))
    setOpen(false)
  }

  function moveFocus(days) {
    const d = addDays(focusDay, days)
    setFocusDay(d)
    if (d.getMonth() !== view.getMonth() || d.getFullYear() !== view.getFullYear()) {
      setView(new Date(d.getFullYear(), d.getMonth(), 1))
    }
  }

  function onGridKey(e) {
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (moves[e.key]) {
      e.preventDefault()
      moveFocus(moves[e.key])
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      pick(focusDay)
    } else if (e.key === "Escape") {
      setOpen(false)
    }
  }

  // Six-week grid starting on the Sunday before the 1st.
  const start = addDays(view, -view.getDay())
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i))

  const label = selected
    ? selected.toLocaleDateString(undefined, { weekday: compact ? undefined : "short", month: "short", day: "numeric", year: "numeric" })
    : ""

  const quick = [
    ["Today", today],
    ["Tomorrow", addDays(today, 1)],
    ["In 3 Days", addDays(today, 3)],
    ["Next Week", nextMonday(today)],
  ]

  return (
    <div ref={rootRef} className={cx("relative", className)}>
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setAlignRight(r.left + 300 > window.innerWidth - 16)
          setOpen((o) => !o)
        }}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className={cx(INPUT_CLASS, "flex items-center justify-between gap-2 text-left", compact && "!w-auto !py-1.5")}
      >
        <span className={selected ? "tabular-nums" : "text-light-on-surface-variant/70"}>{label || placeholder}</span>
        <Icon name="calendar_month" size={18} className="text-light-primary shrink-0" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose a date"
          className={cx(
            "absolute z-50 mt-2 rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-lg p-4 flex flex-col gap-3",
            alignRight ? "right-0" : "left-0"
          )}
          style={{ width: 300, maxWidth: "calc(100vw - 32px)" }}
        >
          <div className="flex flex-wrap gap-1.5">
            {quick.map(([name, d]) => (
              <button
                key={name}
                type="button"
                disabled={disabled(d)}
                onClick={() => pick(d)}
                className={cx(
                  "px-2.5 py-1 rounded-full border text-label-sm font-label transition-colors duration-state-change disabled:opacity-40",
                  value === toIso(d)
                    ? "bg-lavender-soft border-lavender-border text-light-primary"
                    : "bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:bg-lavender-soft hover:border-lavender-border"
                )}
              >
                {name}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
              className="w-8 h-8 inline-flex items-center justify-center rounded text-light-on-surface-variant hover:bg-lavender-soft hover:text-light-primary"
            >
              <Icon name="chevron_left" size={20} />
            </button>
            <span className="text-title-sm font-title text-light-on-surface">
              {view.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </span>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
              className="w-8 h-8 inline-flex items-center justify-center rounded text-light-on-surface-variant hover:bg-lavender-soft hover:text-light-primary"
            >
              <Icon name="chevron_right" size={20} />
            </button>
          </div>

          <div ref={gridRef} role="grid" onKeyDown={onGridKey} className="grid grid-cols-7 gap-1">
            {WEEKDAYS.map((w) => (
              <span key={w} className="h-7 flex items-center justify-center text-label-sm font-label text-light-on-surface-variant">
                {w}
              </span>
            ))}
            {days.map((d) => {
              const iso = toIso(d)
              const inMonth = d.getMonth() === view.getMonth()
              const isSel = value === iso
              const isToday = toIso(today) === iso
              const isFocus = toIso(focusDay) === iso
              const off = disabled(d)
              return (
                <button
                  key={iso}
                  type="button"
                  role="gridcell"
                  aria-selected={isSel}
                  aria-label={d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                  tabIndex={isFocus ? 0 : -1}
                  data-focus={isFocus}
                  disabled={off}
                  onClick={() => pick(d)}
                  className={cx(
                    "h-9 rounded text-body-sm font-body tabular-nums transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary",
                    isSel
                      ? "bg-light-primary text-light-on-primary"
                      : isToday
                        ? "border border-lavender-border bg-lavender-soft text-light-primary font-semibold"
                        : inMonth
                          ? "text-light-on-surface hover:bg-lavender-soft"
                          : "text-light-on-surface-variant/50 hover:bg-light-surface-container-low",
                    off && "opacity-30 cursor-not-allowed hover:bg-transparent"
                  )}
                >
                  {d.getDate()}
                </button>
              )
            })}
          </div>

          {value && (
            <button
              type="button"
              onClick={() => {
                onChange("")
                setOpen(false)
              }}
              className="self-start text-label-sm font-label text-light-on-surface-variant hover:text-light-on-surface"
            >
              Clear Date
            </button>
          )}
        </div>
      )}
    </div>
  )
}
