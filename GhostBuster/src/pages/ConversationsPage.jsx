import DatePicker from "./DatePicker"
import AudioRecorder from "./AudioRecorder"
import React, { useEffect, useMemo, useState } from "react"
import { api } from "../api"
import { cx, Icon, Button, Avatar, Chip, EmptyNote, Field, PageHeader, INPUT_CLASS, SELECT_CLASS, parseDay } from "./ui"

const CHANNELS = ["Email", "Coffee chat", "Call", "Meeting", "LinkedIn message", "Event", "Other"]
const CHANNEL_ICON = {
  Email: "mail",
  "Coffee chat": "local_cafe",
  Call: "call",
  Meeting: "groups",
  "LinkedIn message": "chat",
  Event: "event",
  Other: "edit_note",
}

const noDash = (s) => String(s || "").replace(/\s*—\s*/g, ". ")
const isoDay = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function channelOf(log) {
  const raw = String(log.channel || "").trim().toLowerCase()
  if (!raw) return "Other"
  const exact = CHANNELS.find((c) => c.toLowerCase() === raw)
  if (exact) return exact
  if (raw.includes("linkedin")) return "LinkedIn message"
  if (raw.includes("mail")) return "Email"
  if (raw.includes("coffee")) return "Coffee chat"
  if (raw.includes("call") || raw.includes("phone")) return "Call"
  if (raw.includes("meet")) return "Meeting"
  if (raw.includes("event") || raw.includes("fair")) return "Event"
  return "Other"
}

const dayOf = (log) => new Date(parseDay(log.contactedAt) ?? NaN)
const validDay = (d) => d instanceof Date && !Number.isNaN(d.getTime())

const emptyForm = () => ({ contactId: "", channel: "Coffee chat", contactedAt: isoDay(), note: "" })

export default function ConversationsPage({ openContact, onDataChanged }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [logs, setLogs] = useState([])
  const [contacts, setContacts] = useState([])
  const [channel, setChannel] = useState("All")
  const [query, setQuery] = useState("")
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState(null)

  async function load() {
    const [l, c] = await Promise.allSettled([api.getOutreachLogs(), api.getContacts()])
    if (l.status === "fulfilled") setLogs(l.value?.logs || [])
    else setError("Could not load your conversations. Try refreshing.")
    if (c.status === "fulfilled") setContacts(c.value?.contacts || [])
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  const contactById = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts])

  const presentChannels = useMemo(() => {
    const set = new Set(logs.map(channelOf))
    return CHANNELS.filter((c) => set.has(c))
  }, [logs])

  const peopleCount = useMemo(() => new Set(logs.map((l) => l.contactId)).size, [logs])
  const last30 = useMemo(() => {
    const cutoff = Date.now() - 30 * 864e5
    return logs.filter((l) => validDay(dayOf(l)) && dayOf(l).getTime() >= cutoff).length
  }, [logs])

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = logs
      .filter((l) => channel === "All" || channelOf(l) === channel)
      .filter((l) => {
        if (!q) return true
        const c = contactById.get(l.contactId)
        return [c?.name, c?.company, l.note].some((v) => String(v || "").toLowerCase().includes(q))
      })
      .sort((a, b) => (dayOf(b).getTime() || 0) - (dayOf(a).getTime() || 0))
    const out = []
    for (const l of list) {
      const d = dayOf(l)
      const label = validDay(d) ? d.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "No date"
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] })
      out[out.length - 1].items.push(l)
    }
    return out
  }, [logs, channel, query, contactById])

  async function submit(e) {
    e.preventDefault()
    if (!form.contactId || !form.contactedAt) {
      setError("Pick a contact and a date.")
      return
    }
    setError(null)
    setSaving(true)
    try {
      await api.createOutreachLog({
        contactId: Number(form.contactId),
        contactedAt: form.contactedAt,
        channel: form.channel,
        note: form.note.trim(),
      })
      setForm(emptyForm())
      setShowForm(false)
      await load()
      onDataChanged?.()
    } catch (err) {
      setError(err.message || "Could not log that conversation.")
    } finally {
      setSaving(false)
    }
  }

  async function remove(log) {
    if (!window.confirm("Delete this conversation from your history?")) return
    setBusyId(log.id)
    try {
      await api.deleteOutreachLog(log.id)
      setLogs((list) => list.filter((l) => l.id !== log.id))
      onDataChanged?.()
    } catch (err) {
      setError(err.message || "Could not delete that conversation.")
    } finally {
      setBusyId(null)
    }
  }

  const kicker = loading
    ? "Loading conversations"
    : `${logs.length} ${logs.length === 1 ? "conversation" : "conversations"} • ${peopleCount} ${
        peopleCount === 1 ? "person" : "people"
      } • ${last30} in the last 30 days`

  return (
    <>
      <PageHeader
        kicker={kicker}
        kickerIcon="forum"
        title="Conversations"
        subtitle="Every coffee chat, call, and message you have logged, in one place."
        actions={
          <Button icon="add_comment" onClick={() => setShowForm((v) => !v)} aria-expanded={showForm}>
            Log Conversation
          </Button>
        }
      />

      {showForm && (
        <form
          onSubmit={submit}
          className="rounded-md bg-light-surface-container-lowest border border-lavender-border p-5 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4 items-end"
        >
          <Field label="Contact" htmlFor="cv-contact">
            <select
              id="cv-contact"
              className={SELECT_CLASS}
              value={form.contactId}
              onChange={(e) => setForm({ ...form, contactId: e.target.value })}
            >
              <option value="">Choose a contact</option>
              {[...contacts]
                .sort((a, b) => String(a.name).localeCompare(String(b.name)))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.company ? ` (${c.company})` : ""}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Type" htmlFor="cv-type">
            <select
              id="cv-type"
              className={SELECT_CLASS}
              value={form.channel}
              onChange={(e) => setForm({ ...form, channel: e.target.value })}
            >
              {CHANNELS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Date" htmlFor="cv-date">
            <DatePicker
              id="cv-date"
              max={new Date().toLocaleDateString("en-CA")}
              value={form.contactedAt}
              onChange={(v) => setForm((f) => ({ ...f, contactedAt: v }))}
            />
          </Field>
          <Field label="Note" htmlFor="cv-note" className="md:col-span-3">
            <textarea
              id="cv-note"
              rows={3}
              className={INPUT_CLASS}
              placeholder="What did you talk about? Anything you promised to do?"
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
            <AudioRecorder
              className="mt-2"
              onTranscript={(text) => setForm((f) => ({ ...f, note: f.note ? `${f.note.trimEnd()} ${text}` : text }))}
            />
          </Field>
          <div className="md:col-span-3 flex justify-end gap-2">
            <Button variant="tertiary" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Conversation"}
            </Button>
          </div>
        </form>
      )}

      {error && <EmptyNote icon="error">{error}</EmptyNote>}

      {!loading && logs.length > 0 && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-2 border-b border-light-outline-variant">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by type">
            {["All", ...presentChannels].map((c) => (
              <Chip key={c} className="capitalize" active={channel === c} onClick={() => setChannel(c)}>
                {c}
              </Chip>
            ))}
          </div>
          <label className="relative md:w-72">
            <span className="sr-only">Search by contact</span>
            <Icon
              name="search"
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-light-on-surface-variant pointer-events-none"
            />
            <input
              type="search"
              className={cx(INPUT_CLASS, "pl-9 !py-2")}
              placeholder="Search by contact or note"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
      )}

      {loading ? (
        <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm divide-y divide-light-outline-variant">
          {[0, 1, 2].map((i) => (
            <div key={i} className="p-5 flex items-start gap-3 animate-pulse">
              <div className="w-8 h-8 rounded-full bg-light-surface-container-low shrink-0" />
              <div className="flex-1 flex flex-col gap-2">
                <div className="h-3 w-1/3 rounded bg-light-surface-container-low" />
                <div className="h-3 w-2/3 rounded bg-light-surface-container-low" />
              </div>
            </div>
          ))}
        </div>
      ) : logs.length === 0 ? (
        <EmptyNote icon="forum">
          No conversations yet. Log a coffee chat, call, or message to start building your history.
        </EmptyNote>
      ) : groups.length === 0 ? (
        <EmptyNote icon="search_off">No conversations match this filter.</EmptyNote>
      ) : (
        groups.map((g) => (
          <section key={g.label} className="flex flex-col gap-3" aria-label={g.label}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-headline-sm text-light-on-surface">{g.label}</h2>
              <span className="text-label-sm font-label text-light-on-surface-variant">
                {g.items.length} {g.items.length === 1 ? "conversation" : "conversations"}
              </span>
            </div>
            <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm divide-y divide-light-outline-variant">
              {g.items.map((l) => {
                const c = contactById.get(l.contactId)
                const ch = channelOf(l)
                const d = dayOf(l)
                return (
                  <article key={l.id} className="p-5 flex flex-col gap-2.5 group">
                    <header className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <Avatar name={c?.name || "Unknown contact"} size={32} />
                        {c ? (
                          <button
                            type="button"
                            onClick={() => openContact?.(c.id)}
                            className="text-title-sm font-title text-light-on-surface hover:text-light-primary hover:underline"
                          >
                            {c.name}
                          </button>
                        ) : (
                          <span className="text-title-sm font-title text-light-on-surface-variant">Deleted contact</span>
                        )}
                        {c?.company && (
                          <span className="text-body-sm font-body text-light-on-surface-variant">{c.company}</span>
                        )}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-lavender-soft border border-lavender-border text-light-on-secondary-container">
                          <Icon name={CHANNEL_ICON[ch]} size={14} />
                          <span className="text-label-sm font-label">{l.channel && ch === "Other" ? l.channel : ch}</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                          {validDay(d)
                            ? d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
                            : ""}
                        </span>
                        <button
                          type="button"
                          aria-label="Delete conversation"
                          title="Delete conversation"
                          disabled={busyId === l.id}
                          onClick={() => remove(l)}
                          className="p-1.5 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-error transition-colors duration-state-change disabled:opacity-50"
                        >
                          <Icon name="delete" size={18} />
                        </button>
                      </div>
                    </header>
                    {l.note ? (
                      <p className="text-body-md font-body text-light-on-surface-variant text-pretty whitespace-pre-line pl-10">
                        {noDash(l.note)}
                      </p>
                    ) : (
                      <p className="text-body-sm font-body text-light-on-surface-variant/70 italic pl-10">No note</p>
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        ))
      )}
    </>
  )
}
