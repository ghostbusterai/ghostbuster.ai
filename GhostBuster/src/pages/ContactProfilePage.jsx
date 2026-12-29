import DatePicker from "./DatePicker"
import { TouchpointTracker } from "./ContactTracker"
import AudioRecorder from "./AudioRecorder"
import React, { useEffect, useMemo, useRef, useState } from "react"
import { api } from "../api"
import { capitalizeName, nameInputValue } from "../nameCase"
import { cx, CountBadge, Icon, Button, Avatar, Badge, Field, INPUT_CLASS, EmptyNote, LavenderPanel, parseDay, daysSince, formatDate, healthOf } from "./ui"
import ContactAvatar from "./ContactAvatar"
import TagFields from "./TagPicker"
import { MAX_TAGS } from "../tagOptions"
import { INDUSTRIES, RELATIONSHIP_TYPES, TAGS_HINT } from "./AddContactPage"

const splitList = (s, max = 12) => {
  const seen = new Set()
  return String(s || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
    .slice(0, max)
}

function memoryErrorMessage(err) {
  if (err?.status === 503) return "AI relationship memory isn't available on this server right now."
  if (err?.status === 402) return "AI credits are used up for now. Try again later."
  if (err?.status === 429) return err.message || "Too many AI requests. Wait a moment and try again."
  return err?.message || "Could not generate the relationship memory."
}

const TOUCHPOINT_TYPES = ["Email", "Coffee chat", "Call", "Meeting", "LinkedIn message", "Event", "Other"]
const CHANNEL_ICONS = {
  Email: "mail",
  "Coffee chat": "local_cafe",
  Call: "call",
  Meeting: "groups",
  "LinkedIn message": "chat",
  Event: "event",
}
const TARGET_DAYS = 21

const SMALL_INPUT =
  "w-full rounded bg-light-surface-container-lowest border border-light-outline-variant px-3 py-2 text-body-sm font-body text-light-on-surface focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"

function isoDay(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function defaultDue() {
  const d = new Date()
  d.setDate(d.getDate() + 3)
  return isoDay(d)
}

function dueInfo(r) {
  if (r.done) return { tone: "success", label: "Completed" }
  if (!r.dueDate) return { tone: "lavender", label: "No Due Date" }
  const today = isoDay()
  if (r.dueDate < today) {
    const n = Math.max(1, daysSince(r.dueDate) || 1)
    return { tone: "error", label: `${n}d Overdue` }
  }
  if (r.dueDate === today) return { tone: "warning", label: "Due Today" }
  return { tone: "lavender", label: `Due ${formatDate(r.dueDate)}` }
}

function TaskItem({ r, busy, onToggle, onDate, onDelete }) {
  const text = r.customReason || r.reason || "Follow up"
  const due = dueInfo(r)
  return (
    <li className={cx("flex items-start gap-3 p-2.5 rounded border", r.done ? "bg-light-surface-container-low/30 border-light-outline-variant/60" : "bg-light-surface-container-low/60 border-light-outline-variant")}>
      <input
        type="checkbox"
        checked={Boolean(r.done)}
        disabled={busy}
        onChange={onToggle}
        aria-label={r.done ? `Reopen: ${text}` : `Mark done: ${text}`}
        className="mt-0.5 rounded border-light-outline text-light-primary focus:ring-light-primary"
      />
      <div className="flex flex-col gap-1.5 min-w-0 flex-1">
        <span className={cx("text-body-sm font-body break-words", r.done ? "text-light-on-surface-variant line-through" : "text-light-on-surface")}>{text}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={due.tone}>{due.label}</Badge>
          {r.priority && <Badge tone="neutral">{String(r.priority).charAt(0).toUpperCase() + String(r.priority).slice(1)} Priority</Badge>}
        </div>
        {!r.done && (
          <div className="max-w-[220px]">
            <DatePicker compact value={r.dueDate || ""} onChange={(v) => v && v !== r.dueDate && onDate(v)} ariaLabel={`Change date for ${text}`} />
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onDelete}
        disabled={busy}
        aria-label={`Delete follow-up: ${text}`}
        className="p-1 rounded text-light-on-surface-variant hover:text-light-error hover:bg-light-surface-container-low shrink-0"
      >
        <Icon name="delete" size={16} />
      </button>
    </li>
  )
}

const EDIT_FIELDS = [
  ["name", "Full Name", "text"],
  ["email", "Email", "email"],
  ["phone", "Phone", "tel"],
  ["company", "Company", "text"],
  ["role", "Job Title", "text"],
  ["linkedin", "LinkedIn URL", "url"],
]

export default function ContactProfilePage({ contactId, setPage, openCompose, onDataChanged }) {
  const [contact, setContact] = useState(undefined) // undefined = loading, null = not found
  const [logs, setLogs] = useState(null)
  const [followUp, setFollowUp] = useState(() => ({ reason: "", dueDate: defaultDue() }))
  const [reminders, setReminders] = useState(null)
  const [showCompleted, setShowCompleted] = useState(false)
  const [taskBusy, setTaskBusy] = useState(null)
  const followUpInputRef = useRef(null)
  const followUpSectionRef = useRef(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [note, setNote] = useState({ channel: "Coffee chat", contactedAt: isoDay(), note: "" })
  const [savingNote, setSavingNote] = useState(false)
  const [memoryBusy, setMemoryBusy] = useState(false)
  const [memoryError, setMemoryError] = useState("")
  const [newInterest, setNewInterest] = useState("")

  async function loadReminders() {
    try {
      const res = await api.getReminders()
      setReminders(res?.reminders || [])
    } catch {
      setReminders((prev) => prev || [])
    }
  }

  const contactTasks = useMemo(() => {
    const name = (contact?.name || "").trim().toLowerCase()
    const mine = (reminders || []).filter((r) => name && (r.contactName || "").trim().toLowerCase() === name)
    const byDue = (a, b) => String(a.dueDate || "").localeCompare(String(b.dueDate || ""))
    return {
      open: mine.filter((r) => !r.done).sort(byDue),
      done: mine.filter((r) => r.done).sort((a, b) => byDue(b, a)),
    }
  }, [reminders, contact?.name])

  async function load() {
    try {
      const [{ contacts }, logRes] = await Promise.all([api.getContacts(), api.getOutreachLogs(contactId)])
      const c = (contacts || []).find((x) => String(x.id) === String(contactId)) || null
      setContact(c)
      setLogs((logRes?.logs || []).filter((l) => String(l.contactId) === String(contactId)))
      setError("")
    } catch (e) {
      setError(e.message || "Could not load this contact.")
      setContact((prev) => (prev === undefined ? null : prev))
      setLogs((prev) => prev || [])
    }
  }

  useEffect(() => {
    setContact(undefined)
    setLogs(null)
    setEditing(false)
    setConfirmDelete(false)
    setNotice("")
    setMemoryError("")
    setNewInterest("")
    setShowCompleted(false)
    setFollowUp({ reason: "", dueDate: defaultDue() })
    if (contactId != null) {
      load()
      loadReminders()
    }
    else setContact(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactId])

  const sortedLogs = useMemo(
    () => [...(logs || [])].sort((a, b) => (parseDay(b.contactedAt) || 0) - (parseDay(a.contactedAt) || 0) || (b.id > a.id ? 1 : -1)),
    [logs]
  )

  const stats = useMemo(() => {
    const now = new Date()
    const months = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      months.push({ y: d.getFullYear(), m: d.getMonth(), label: d.toLocaleDateString(undefined, { month: "short" }), count: 0 })
    }
    let recent = 0
    for (const l of logs || []) {
      const t = parseDay(l.contactedAt)
      if (t == null) continue
      if (daysSince(l.contactedAt) <= 90) recent++
      const d = new Date(t)
      const slot = months.find((x) => x.y === d.getFullYear() && x.m === d.getMonth())
      if (slot) slot.count++
    }
    const max = Math.max(1, ...months.map((x) => x.count))
    return { months, recent, max }
  }, [logs])

  const back = () => setPage("contacts")

  if (contact === undefined) {
    return (
      <>
        <BackLink onClick={back} />
        <section aria-label="Loading contact" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-6 shadow-sm flex items-center gap-5 animate-pulse">
          <div className="w-14 h-14 rounded-full bg-light-surface-container-low" />
          <div className="flex-1 flex flex-col gap-2">
            <div className="h-6 w-1/3 rounded bg-light-surface-container-low" />
            <div className="h-4 w-1/2 rounded bg-light-surface-container-low" />
          </div>
        </section>
      </>
    )
  }

  if (contact === null) {
    return (
      <>
        <BackLink onClick={back} />
        {error && <ErrorBox>{error}</ErrorBox>}
        <EmptyNote icon="person_off">This contact could not be found. It may have been deleted.</EmptyNote>
      </>
    )
  }

  const health = healthOf(contact)
  const days = health.days
  const ratio = days == null ? 0 : Math.max(0, 1 - days / 60)
  const healthColor = health.tone === "success" ? "bg-success" : health.tone === "warning" ? "bg-warning" : "bg-light-error"
  const healthText = health.tone === "success" ? "text-success" : health.tone === "warning" ? "text-warning" : "text-light-error"
  const healthIconBox =
    health.tone === "success"
      ? "bg-success-container text-success"
      : health.tone === "warning"
        ? "bg-warning-container text-warning"
        : "bg-light-error-container text-light-error"

  function startEdit() {
    setForm({
      name: contact.name || "",
      email: contact.email || "",
      phone: contact.phone || "",
      company: contact.company || "",
      role: contact.role || "",
      linkedin: contact.linkedin || "",
      notes: contact.notes || "",
      industry: contact.industry || "",
      relationshipType: contact.relationshipType || "",
      location: contact.location || "",
      interests: (contact.interests || []).join(", "),
      tags: (contact.tags || []).join(", "),
      tagCategories: contact.tagCategories || [],
    })
    setEditing(true)
    setNotice("")
  }

  async function saveEdit(e) {
    e.preventDefault()
    if (!form.name.trim() || saving) return
    setSaving(true)
    setError("")
    try {
      await api.updateContact(contact.id, {
        ...form,
        name: capitalizeName(form.name.trim()),
        location: (form.location || "").trim(),
        interests: splitList(form.interests),
        tags: splitList(form.tags, MAX_TAGS),
      })
      setEditing(false)
      setNotice("Contact updated.")
      await load()
      onDataChanged?.()
    } catch (err) {
      setError(err.message || "Could not save changes.")
    } finally {
      setSaving(false)
    }
  }

  // "Create Follow-up" scrolls to the Create follow-up reminder section and focuses the reason field.
  function openFollowUp() {
    followUpSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
    setTimeout(() => followUpInputRef.current?.focus({ preventScroll: true }), 300)
  }

  async function updateTask(r, patch, msg) {
    setError("")
    setTaskBusy(r.id)
    try {
      await api.patchReminder(r.id, patch)
      await loadReminders()
      if (msg) setNotice(msg)
      onDataChanged?.()
    } catch (err) {
      setError(err.message || "Could not update the follow-up.")
    } finally {
      setTaskBusy(null)
    }
  }

  async function deleteTask(r) {
    setError("")
    setTaskBusy(r.id)
    try {
      await api.deleteReminder(r.id)
      await loadReminders()
      onDataChanged?.()
    } catch (err) {
      setError(err.message || "Could not delete the follow-up.")
    } finally {
      setTaskBusy(null)
    }
  }

  async function createFollowUp(e) {
    e?.preventDefault()
    if (!followUp?.dueDate) return
    setError("")
    try {
      const reason = followUp.reason.trim() || "Follow up"
      await api.createReminder({
        contactName: contact.name,
        reason,
        customReason: followUp.reason.trim(),
        dueDate: followUp.dueDate,
        done: false,
      })
      setNotice(`Follow-up reminder created for ${formatDate(followUp.dueDate)}.`)
      setFollowUp({ reason: "", dueDate: defaultDue() })
      await loadReminders()
      onDataChanged?.()
    } catch (err) {
      setError(err.message || "Could not create the follow-up.")
    }
  }

  async function remove() {
    setError("")
    try {
      await api.deleteContact(contact.id)
      onDataChanged?.()
      setPage("contacts")
    } catch (err) {
      setError(err.message || "Could not delete this contact.")
      setConfirmDelete(false)
    }
  }

  async function saveNote(e) {
    e.preventDefault()
    if (savingNote || !note.contactedAt) return
    setSavingNote(true)
    setError("")
    try {
      await api.createOutreachLog({ contactId: contact.id, contactedAt: note.contactedAt, channel: note.channel, note: note.note.trim() })
      setNote((n) => ({ ...n, note: "" }))
      await load()
      onDataChanged?.()
    } catch (err) {
      setError(err.message || "Could not save this conversation.")
    } finally {
      setSavingNote(false)
    }
  }

  async function removeLog(id) {
    setError("")
    try {
      await api.deleteOutreachLog(id)
      await load()
      onDataChanged?.()
    } catch (err) {
      setError(err.message || "Could not delete this conversation.")
    }
  }

  async function generateMemory() {
    if (memoryBusy) return
    setMemoryBusy(true)
    setMemoryError("")
    try {
      const out = await api.generateContactMemory(contact.id)
      setContact((c) => (c ? { ...c, memory: out.memory, interests: out.interests || c.interests } : c))
      onDataChanged?.()
    } catch (err) {
      setMemoryError(memoryErrorMessage(err))
    } finally {
      setMemoryBusy(false)
    }
  }

  async function saveInterests(next) {
    setError("")
    const prev = contact.interests || []
    setContact((c) => ({ ...c, interests: next }))
    try {
      const out = await api.updateContact(contact.id, { interests: next })
      if (out?.contact) setContact((c) => ({ ...c, interests: out.contact.interests || next }))
      onDataChanged?.()
    } catch (err) {
      setContact((c) => ({ ...c, interests: prev }))
      setError(err.message || "Could not update interests.")
    }
  }

  function addInterest(e) {
    e.preventDefault()
    const add = splitList(newInterest)
    if (!add.length) return
    const cur = contact.interests || []
    const next = splitList([...cur, ...add].join(","))
    setNewInterest("")
    saveInterests(next)
  }

  const roleLine = [contact.role, contact.company].filter(Boolean).join(" at ")
  const interests = contact.interests || []
  const tags = contact.tags || []
  const memory = contact.memory
  const hasMemory = memory && (memory.currentFocus || memory.bestWayToConnect || memory.sharedNetwork)

  return (
    <>
      <BackLink onClick={back} />

      <section aria-labelledby="contact-name-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
          <ContactAvatar contact={contact} size={56} />
          <div className="flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 id="contact-name-heading" className="font-headline text-headline-lg text-light-on-surface break-words">
                {contact.name}
              </h1>
              <Badge tone={health.tone}>{health.label}</Badge>
              {contact.source === "gmail" && <Badge tone="lavender">From Gmail</Badge>}
              {contact.pinned && <Badge tone="neutral">Pinned</Badge>}
              {contact.relationshipType && <Badge tone="lavender">{contact.relationshipType}</Badge>}
              {tags.slice(0, 3).map((t) => (
                <Badge key={t} tone="neutral">
                  {t}
                </Badge>
              ))}
            </div>
            {(roleLine || contact.location) && (
              <p className="text-body-lg font-body text-light-on-surface-variant">{[roleLine, contact.location].filter(Boolean).join(" · ")}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-0.5">
              {contact.email && (
                <a href={`mailto:${contact.email}`} className="inline-flex items-center gap-1.5 text-light-primary hover:underline min-w-0">
                  <Icon name="mail" size={16} />
                  <span className="text-body-sm font-body break-all">{contact.email}</span>
                </a>
              )}
              {contact.phone && (
                <a href={`tel:${contact.phone}`} className="inline-flex items-center gap-1.5 text-light-on-surface-variant hover:text-light-primary">
                  <Icon name="call" size={16} />
                  <span className="text-body-sm font-body">{contact.phone}</span>
                </a>
              )}
              <span className="inline-flex items-center gap-1.5 text-light-on-surface-variant">
                <Icon name="schedule" size={16} />
                <span className="font-mono text-mono-sm tabular-nums">
                  Last conversation: {contact.lastContacted ? formatDate(contact.lastContacted) : "none yet"}
                </span>
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button size="sm" icon="mail" onClick={() => openCompose?.({ contactId: contact.id })}>
            Send Message
          </Button>
          <Button size="sm" variant="soft" icon="edit" onClick={editing ? () => setEditing(false) : startEdit}>
            {editing ? "Cancel Edit" : "Edit"}
          </Button>
          <Button size="sm" variant="secondary" icon="add_alert" iconClassName="text-light-primary" onClick={openFollowUp}>
            Create Follow-up
          </Button>
          <Button size="sm" variant="danger" icon="delete" onClick={() => setConfirmDelete(true)}>
            Delete
          </Button>
        </div>
      </section>

      {notice && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-md border border-lavender-border bg-lavender-soft/60 px-4 py-3 text-body-sm font-body text-light-on-surface">
          <span className="inline-flex items-center gap-2">
            <Icon name="check_circle" size={18} className="text-success" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice("")} className="text-label-md font-label text-light-on-surface-variant hover:text-light-on-surface">
            Dismiss
          </button>
        </div>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}

      {confirmDelete && (
        <section role="alertdialog" aria-labelledby="delete-heading" className="rounded-md bg-light-error-container border border-light-error/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="delete-heading" className="text-title-md font-title text-light-on-surface">
              Delete {contact.name}?
            </h2>
            <p className="text-body-sm font-body text-light-on-surface-variant">This removes the contact and can't be undone.</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button size="sm" variant="secondary" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="danger" icon="delete" onClick={remove}>
              Delete Contact
            </Button>
          </div>
        </section>
      )}

      {editing && (
        <form onSubmit={saveEdit} aria-labelledby="edit-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-6 shadow-sm flex flex-col gap-4">
          <h2 id="edit-heading" className="font-headline text-headline-sm text-light-on-surface">
            Edit Contact
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {EDIT_FIELDS.map(([k, label, type]) => (
              <Field key={k} label={k === "name" ? `${label} *` : label} htmlFor={`edit-${k}`}>
                <input
                  id={`edit-${k}`}
                  type={type}
                  required={k === "name"}
                  value={form[k]}
                  onChange={(e) => {
                    const value = k === "name" ? nameInputValue(e) : e.target.value
                    setForm((f) => ({ ...f, [k]: value }))
                  }}
                  className={INPUT_CLASS}
                />
              </Field>
            ))}
            <Field label="Industry" htmlFor="edit-industry">
              <select id="edit-industry" value={form.industry} onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value }))} className={INPUT_CLASS}>
                <option value="">Select industry</option>
                {[...new Set([...INDUSTRIES, form.industry].filter(Boolean))].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Relationship Category" htmlFor="edit-rel">
              <select id="edit-rel" value={form.relationshipType} onChange={(e) => setForm((f) => ({ ...f, relationshipType: e.target.value }))} className={INPUT_CLASS}>
                <option value="">Select category</option>
                {RELATIONSHIP_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Location" htmlFor="edit-location" className="sm:col-span-2">
              <input id="edit-location" type="text" value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} placeholder="e.g., San Francisco, CA" className={INPUT_CLASS} />
            </Field>
            <Field label="Interests (Comma Separated)" htmlFor="edit-interests" className="sm:col-span-2">
              <input id="edit-interests" type="text" value={form.interests} onChange={(e) => setForm((f) => ({ ...f, interests: e.target.value }))} className={INPUT_CLASS} />
            </Field>
            <fieldset className="sm:col-span-2 min-w-0 flex flex-col gap-3 py-4 border-y border-light-outline-variant">
              <legend className="sr-only">Tags</legend>
              <div className="flex flex-col gap-1">
                <h3 className="text-title-sm font-title text-light-on-surface">Tags</h3>
                <p id="edit-tags-hint" className="text-body-sm font-body text-light-on-surface-variant text-pretty">{TAGS_HINT}</p>
              </div>
              <TagFields
                idPrefix="edit-tags"
                describedBy="edit-tags-hint"
                tags={splitList(form.tags, MAX_TAGS)}
                tagCategories={form.tagCategories}
                onChange={(tags, tagCategories) => setForm((f) => ({ ...f, tags: tags.join(", "), tagCategories }))}
              />
            </fieldset>
            <Field label="Notes" htmlFor="edit-notes" className="sm:col-span-2">
              <textarea id="edit-notes" rows={4} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className={INPUT_CLASS} />
            </Field>
          </div>
          <div className="flex flex-wrap justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" icon="check" disabled={saving || !form.name.trim()}>
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <div className="xl:col-span-4 flex flex-col gap-6">
          <section aria-labelledby="contact-health-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-3.5">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={cx("w-7 h-7 rounded flex items-center justify-center shrink-0", healthIconBox)}>
                  <Icon name="favorite" size={16} />
                </span>
                <h2 id="contact-health-heading" className="text-title-md font-title text-light-on-surface whitespace-nowrap">
                  Relationship Health
                </h2>
              </div>
              <Badge tone={health.tone}>{health.label}</Badge>
            </header>
            <div className="flex flex-col gap-1.5">
              <div
                className="h-2.5 w-full rounded-full overflow-hidden bg-light-surface-container-low"
                role="progressbar"
                aria-valuenow={Math.round(ratio * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Relationship health"
              >
                <div className={cx("h-full rounded-full", healthColor)} style={{ width: `${Math.round(ratio * 100)}%` }} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-sm font-label text-light-on-surface-variant">Target: every {TARGET_DAYS}d</span>
                <span className={cx("font-mono text-mono-sm tabular-nums", healthText)}>
                  {days == null ? "No chats yet" : `${days}d since last chat`}
                </span>
              </div>
            </div>
            <div className="pt-2.5 border-t border-light-outline-variant flex items-end justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-label-sm font-label text-light-on-surface">6-month cadence</span>
                <span className="text-body-sm font-body text-light-on-surface-variant tabular-nums">
                  {logs == null ? "Loading..." : `${stats.recent} ${stats.recent === 1 ? "conversation" : "conversations"} in 90d`}
                </span>
              </div>
              <div className="flex items-end gap-1.5 h-8" aria-label="Conversations per month over the last 6 months">
                {stats.months.map((m, i) => (
                  <span
                    key={`${m.y}-${m.m}`}
                    title={`${m.label}: ${m.count} ${m.count === 1 ? "conversation" : "conversations"}`}
                    className={cx("w-2 rounded-sm", m.count === 0 ? "bg-light-surface-container-low" : i === 5 ? "bg-light-primary" : "bg-light-primary/60")}
                    style={{ height: m.count === 0 ? 4 : 8 + Math.round((m.count / stats.max) * 24) }}
                  />
                ))}
              </div>
            </div>
          </section>

          <TouchpointTracker
            contact={contact}
            logs={logs || []}
            onLog={() => {
              const el = document.querySelector('textarea[aria-label="Note"]')
              el?.scrollIntoView({ behavior: "smooth", block: "center" })
              el?.focus({ preventScroll: true })
            }}
          />

          <section aria-labelledby="prof-bg-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-3">
            <header className="flex items-center justify-between gap-2">
              <h2 id="prof-bg-heading" className="text-title-md font-title text-light-on-surface">
                Professional Background
              </h2>
              <Icon name="work_outline" size={18} className="text-light-on-surface-variant" />
            </header>
            <p className="text-body-sm font-body text-light-on-surface">{roleLine || "No role or company yet."}</p>
            {contact.notes ? (
              <p className="text-body-sm font-body text-light-on-surface-variant text-pretty whitespace-pre-line">{contact.notes}</p>
            ) : (
              <p className="text-body-sm font-body text-light-on-surface-variant">No notes yet. Use Edit to add background.</p>
            )}
            {(tags.length > 0 || contact.industry) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {contact.industry && (
                  <span className="px-2.5 py-0.5 rounded bg-light-surface-container-low text-light-on-surface">
                    <span className="text-label-sm font-label">{contact.industry}</span>
                  </span>
                )}
                {tags.map((t) => (
                  <span key={t} className="px-2.5 py-0.5 rounded bg-light-surface-container-low text-light-on-surface-variant">
                    <span className="text-label-sm font-label">{t}</span>
                  </span>
                ))}
              </div>
            )}
            {(contact.linkedin || contact.website) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {contact.linkedin && (
                  <a href={contact.linkedin} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-light-surface-container-low text-light-primary hover:underline">
                    <Icon name="open_in_new" size={14} />
                    <span className="text-label-sm font-label">LinkedIn</span>
                  </a>
                )}
                {contact.website && (
                  <a href={contact.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-light-surface-container-low text-light-primary hover:underline">
                    <Icon name="language" size={14} />
                    <span className="text-label-sm font-label">Website</span>
                  </a>
                )}
              </div>
            )}
          </section>

          <section aria-labelledby="interests-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-3">
            <header className="flex items-center justify-between gap-2">
              <h2 id="interests-heading" className="text-title-md font-title text-light-on-surface">
                Personal Interests
              </h2>
              <Icon name="interests" size={18} className="text-light-on-surface-variant" />
            </header>
            {interests.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {interests.map((t) => (
                  <span key={t} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-lavender-soft border border-lavender-border text-light-on-secondary-container">
                    <span className="text-label-sm font-label">{t}</span>
                    <button
                      type="button"
                      onClick={() => saveInterests(interests.filter((x) => x !== t))}
                      aria-label={`Remove ${t}`}
                      className="inline-flex items-center justify-center w-4 h-4 rounded-full hover:bg-light-surface-container-lowest"
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-body-sm font-body text-light-on-surface-variant">No interests saved yet. Add what they enjoy to make catching up easier.</p>
            )}
            <form onSubmit={addInterest} className="flex items-center gap-2">
              <input
                type="text"
                value={newInterest}
                onChange={(e) => setNewInterest(e.target.value)}
                aria-label="Add interest"
                placeholder="Add an interest"
                className={SMALL_INPUT}
              />
              <Button type="submit" size="sm" variant="secondary" icon="add" disabled={!newInterest.trim() || interests.length >= 12}>
                Add
              </Button>
            </form>
          </section>

          <section aria-labelledby="tasks-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4">
            <header className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 id="tasks-heading" className="text-title-md font-title text-light-on-surface">
                  Follow-up Tasks
                </h2>
                <CountBadge>{contactTasks.open.length}</CountBadge>
              </div>
              <Icon name="task_alt" size={18} className="text-light-on-surface-variant" />
            </header>
            {reminders === null ? (
              <p className="text-body-sm font-body text-light-on-surface-variant">Loading follow-ups...</p>
            ) : contactTasks.open.length === 0 && contactTasks.done.length === 0 ? (
              <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">No follow-ups for {contact.name} yet. Create one below so you remember to reach out.</p>
            ) : (
              <>
                {contactTasks.open.length > 0 ? (
                  <ul className="flex flex-col gap-2.5">
                    {contactTasks.open.map((r) => (
                      <TaskItem key={r.id} r={r} busy={taskBusy === r.id} onToggle={() => updateTask(r, { done: true }, "Follow-up marked done.")} onDate={(v) => updateTask(r, { dueDate: v })} onDelete={() => deleteTask(r)} />
                    ))}
                  </ul>
                ) : (
                  <p className="text-body-sm font-body text-light-on-surface-variant">All follow-ups are done.</p>
                )}
                {contactTasks.done.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCompleted((v) => !v)}
                      aria-expanded={showCompleted}
                      className="self-start inline-flex items-center gap-1 text-label-md font-label text-light-on-surface-variant hover:text-light-on-surface"
                    >
                      <Icon name={showCompleted ? "expand_less" : "expand_more"} size={18} />
                      Completed ({contactTasks.done.length})
                    </button>
                    {showCompleted && (
                      <ul className="flex flex-col gap-2.5">
                        {contactTasks.done.map((r) => (
                          <TaskItem key={r.id} r={r} busy={taskBusy === r.id} onToggle={() => updateTask(r, { done: false }, "Follow-up reopened.")} onDate={(v) => updateTask(r, { dueDate: v })} onDelete={() => deleteTask(r)} />
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          <section ref={followUpSectionRef} id="create-follow-up" aria-labelledby="create-followup-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4 scroll-mt-24">
            <header className="flex items-center justify-between gap-2">
              <h2 id="create-followup-heading" className="text-title-md font-title text-light-on-surface">
                Create Follow-up Reminder
              </h2>
              <Icon name="add_alert" size={18} className="text-light-primary" />
            </header>
            <form onSubmit={createFollowUp} className="flex flex-col gap-3.5">
              <label className="flex flex-col gap-1">
                <span className="text-label-sm font-label text-light-on-surface">Follow-up Task</span>
                <textarea
                  ref={followUpInputRef}
                  rows={2}
                  value={followUp.reason}
                  onChange={(e) => setFollowUp((f) => ({ ...f, reason: e.target.value }))}
                  placeholder={`e.g. Check in with ${contact.name.split(" ")[0]} about the referral`}
                  className="w-full rounded bg-light-surface-container-lowest border border-light-outline-variant px-3 py-2 text-body-sm font-body text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none resize-none"
                />
              </label>
              <div className="flex flex-col gap-1">
                <span className="text-label-sm font-label text-light-on-surface">Remind Me On</span>
                <DatePicker min={isoDay()} value={followUp.dueDate} onChange={(v) => setFollowUp((f) => ({ ...f, dueDate: v }))} ariaLabel="Reminder date" />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <Button type="submit" icon="add_alert" disabled={!followUp.dueDate}>
                  Save Reminder
                </Button>
              </div>
            </form>
          </section>
        </div>

        <div className="xl:col-span-8 flex flex-col gap-6">
          <LavenderPanel aria-labelledby="ai-memory-heading" className="p-5 flex flex-col gap-3.5">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Icon name="auto_awesome" size={20} className="text-light-primary" />
                <h2 id="ai-memory-heading" className="font-headline text-headline-sm text-light-on-surface">
                  AI Relationship Memory
                </h2>
              </div>
              <div className="flex items-center gap-3">
                {memory?.synthesizedAt && (
                  <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                    Synthesized {new Date(memory.synthesizedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </span>
                )}
                {memory && (
                  <Button size="sm" variant="secondary" icon={memoryBusy ? undefined : "refresh"} iconClassName="text-light-primary" onClick={generateMemory} disabled={memoryBusy}>
                    {memoryBusy ? <Spinner label="Refreshing..." /> : "Refresh"}
                  </Button>
                )}
              </div>
            </header>
            {memoryError && <p role="alert" className="text-body-sm font-body text-light-error">{memoryError}</p>}
            {memory ? (
              hasMemory ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    ["Current focus", memory.currentFocus],
                    ["Best way to connect", memory.bestWayToConnect],
                    ["Shared network", memory.sharedNetwork],
                  ].map(([label, text]) => (
                    <div key={label} className="rounded bg-light-surface-container-lowest border border-light-outline-variant p-3.5 flex flex-col gap-1">
                      <span className="text-label-sm font-label text-light-primary">{label}</span>
                      <p className={cx("text-body-sm font-body text-pretty", text ? "text-light-on-surface" : "text-light-on-surface-variant")}>
                        {text || "Not enough information yet."}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                  There isn't enough saved about {contact.name} yet. Add notes or log a conversation, then refresh.
                </p>
              )
            ) : (
              <div className="rounded bg-light-surface-container-lowest border border-light-outline-variant p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                  Summarize your notes, conversations, and shared connections with {contact.name} into a quick memory you can scan before reaching out.
                </p>
                <Button size="sm" icon={memoryBusy ? undefined : "auto_awesome"} onClick={generateMemory} disabled={memoryBusy} className="shrink-0">
                  {memoryBusy ? <Spinner label="Generating..." /> : "Generate"}
                </Button>
              </div>
            )}
          </LavenderPanel>

          <section aria-labelledby="composer-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4">
            <h2 id="composer-heading" className="text-title-lg font-title text-light-on-surface">
              Add Interaction
            </h2>
            <form onSubmit={saveNote} className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-label-sm font-label text-light-on-surface-variant">Conversation Type</span>
                  <select value={note.channel} onChange={(e) => setNote((n) => ({ ...n, channel: e.target.value }))} className={SMALL_INPUT}>
                    {TOUCHPOINT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-label-sm font-label text-light-on-surface-variant">Date</span>
                  <DatePicker max={isoDay()} value={note.contactedAt} onChange={(v) => setNote((n) => ({ ...n, contactedAt: v }))} />
                </label>
              </div>
              <textarea
                rows={3}
                aria-label="Note"
                value={note.note}
                onChange={(e) => setNote((n) => ({ ...n, note: e.target.value }))}
                placeholder="What did you talk about? Add key takeaways or commitments..."
                className="w-full rounded bg-light-surface-container-lowest border border-light-outline-variant px-3 py-2.5 text-body-md font-body text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
              />
              <AudioRecorder onTranscript={(text) => setNote((n) => ({ ...n, note: n.note ? `${n.note.trimEnd()} ${text}` : text }))} />
              <div className="flex items-center justify-end gap-3">
                <Button type="submit" disabled={savingNote}>
                  {savingNote ? "Saving..." : "Save Note"}
                </Button>
              </div>
            </form>
          </section>

          <section aria-labelledby="history-heading" className="flex flex-col gap-4">
            <h2 id="history-heading" className="font-headline text-headline-sm text-light-on-surface">
              Conversation History
            </h2>
            {logs == null ? (
              <EmptyNote icon="hourglass_empty">Loading conversation history...</EmptyNote>
            ) : sortedLogs.length === 0 ? (
              <EmptyNote icon="forum">No conversations logged yet. Add one above after you talk.</EmptyNote>
            ) : (
              <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm divide-y divide-light-outline-variant">
                {sortedLogs.map((l) => (
                  <article key={l.id} className="p-5 flex flex-col gap-2.5">
                    <header className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant flex items-center justify-center shrink-0">
                          <Icon name={CHANNEL_ICONS[l.channel] || "edit_note"} size={16} />
                        </span>
                        <Badge tone="neutral">{l.channel || "Conversation"}</Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">{formatDate(l.contactedAt)}</span>
                        <button
                          type="button"
                          onClick={() => removeLog(l.id)}
                          aria-label="Delete conversation"
                          title="Delete conversation"
                          className="inline-flex items-center justify-center w-8 h-8 rounded text-light-on-surface-variant hover:bg-light-error-container hover:text-light-error transition-colors duration-state-change"
                        >
                          <Icon name="delete" size={18} />
                        </button>
                      </div>
                    </header>
                    {l.note ? (
                      <p className="text-body-md font-body text-light-on-surface-variant text-pretty pl-10 whitespace-pre-line">{l.note}</p>
                    ) : (
                      <p className="text-body-sm font-body text-light-on-surface-variant/70 pl-10">No note</p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  )
}

function BackLink({ onClick }) {
  return (
    <nav aria-label="Breadcrumb">
      <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 text-light-on-surface-variant hover:text-light-primary transition-colors duration-state-change">
        <Icon name="arrow_back" size={18} />
        <span className="text-label-lg font-label">Back To My Network</span>
      </button>
    </nav>
  )
}

function Spinner({ label }) {
  return (
    <span className="inline-flex items-center gap-2" role="status">
      <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
      {label}
    </span>
  )
}

function ErrorBox({ children }) {
  return (
    <div role="alert" className="rounded-md border border-light-error/40 bg-light-error-container px-4 py-3 text-body-sm font-body text-light-error">
      {children}
    </div>
  )
}
