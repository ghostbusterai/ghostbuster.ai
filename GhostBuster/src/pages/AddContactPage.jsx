import DatePicker from "./DatePicker"
import TagFields from "./TagPicker"
import { MAX_TAGS } from "../tagOptions"
import AudioRecorder from "./AudioRecorder"
import React, { useState } from "react"
import { api } from "../api"
import { capitalizeName, nameInputValue } from "../nameCase"
import GmailContacts from "../components/GmailContacts"
import { Icon, Button, INPUT_CLASS, formatDate } from "./ui"

const TOUCHPOINT_TYPES = ["Email", "Coffee chat", "Call", "Meeting", "LinkedIn message", "Event", "Other"]

function isoDay(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const EMPTY = { name: "", email: "", phone: "", role: "", company: "", linkedin: "", notes: "", industry: "", relationshipType: "", location: "", interests: "", tags: "", tagCategories: [] }

export const INDUSTRIES = [
  "Technology", "Software", "Finance", "Fintech", "Consulting", "Healthcare", "Biotech", "Education", "Government",
  "Nonprofit", "Media", "Marketing", "Retail", "Manufacturing", "Energy", "Real estate", "Law", "Research", "Venture capital", "Other",
]
export const RELATIONSHIP_TYPES = ["Inner circle", "Mentor", "Peer", "Recruiter", "Alumni", "Advisor", "Investor", "Other"]
/** Explains tags wherever they're typed. */
export const TAGS_HINT =
  "Tags are short labels that describe a contact's professional interests, relationship, expertise, or networking relevance. For example, Priya could have Product Management, Mentor, Technology."
const splitList = (s, max = 12) => {
  const seen = new Set()
  return String(s || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
    .slice(0, max)
}
const EMPTY_TOUCH = { enabled: false, channel: "Coffee chat", contactedAt: isoDay(), note: "" }

const FIELDS = [
  ["name", "Full Name *", "text", "e.g., Jordan Lee"],
  ["email", "Email", "email", "jordan@company.com"],
  ["phone", "Phone", "tel", "+1 (415) 555-0142"],
  ["role", "Job Title", "text", "e.g., Head of Product"],
  ["company", "Company", "text", "e.g., Vercel"],
  ["linkedin", "LinkedIn URL", "url", "https://www.linkedin.com/in/username"],
]

const norm = (s) => String(s || "").trim().toLowerCase()

export default function AddContactPage({ setPage, openContact, onDataChanged }) {
  const [form, setForm] = useState(EMPTY)
  const [touch, setTouch] = useState(EMPTY_TOUCH)
  const [followUp, setFollowUp] = useState(true)
  const [followUpDate, setFollowUpDate] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 3)
    return isoDay(d)
  })
  const [showGmail, setShowGmail] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [duplicate, setDuplicate] = useState(null)

  const set = (k) => (e) => {
    const value = k === "name" ? nameInputValue(e) : e.target.value
    setForm((f) => ({ ...f, [k]: value }))
    setDuplicate(null)
  }
  const setT = (k) => (e) => setTouch((t) => ({ ...t, [k]: e.target.value }))

  function clear() {
    setForm(EMPTY)
    setTouch({ ...EMPTY_TOUCH, contactedAt: isoDay() })
    setFollowUp(true)
    setError("")
    setDuplicate(null)
  }

  async function save(e) {
    e.preventDefault()
    const name = capitalizeName(form.name.trim())
    if (!name || saving) return
    setSaving(true)
    setError("")
    try {
      if (!duplicate) {
        const { contacts } = await api.getContacts()
        const dup = (contacts || []).find(
          (c) =>
            (norm(form.email) && norm(c.email) === norm(form.email)) ||
            (norm(c.name) === norm(name) && norm(c.company) === norm(form.company))
        )
        if (dup) {
          setDuplicate(dup)
          setSaving(false)
          return
        }
      }
      const payload = { ...form, name }
      for (const k of Object.keys(payload)) payload[k] = String(payload[k]).trim()
      payload.interests = splitList(form.interests)
      payload.tags = splitList(form.tags, MAX_TAGS)
      payload.tagCategories = form.tagCategories
      if (touch.enabled && touch.contactedAt) payload.lastContacted = touch.contactedAt
      const res = await api.createContact(payload)
      const id = res?.contact?.id
      if (id != null && touch.enabled && touch.contactedAt) {
        await api.createOutreachLog({ contactId: id, contactedAt: touch.contactedAt, channel: touch.channel, note: touch.note.trim() })
      }
      if (followUp && followUpDate) {
        await api.createReminder({ contactName: name, reason: "Send a quick thank-you note", customReason: "", dueDate: followUpDate, done: false })
      }
      onDataChanged?.()
      if (id != null) openContact(id)
      else setPage("contacts")
    } catch (err) {
      setError(err.message || "Could not save this contact.")
    } finally {
      setSaving(false)
    }
  }

  const roleLine = [form.role.trim(), form.company.trim()].filter(Boolean).join(" at ")
  const notes = form.notes.trim()
  const excerpt = notes.length > 220 ? `${notes.slice(0, 220).trimEnd()}...` : notes

  // Duplicate and error messages, shown next to both save buttons.
  const notices = (
    <>
      {duplicate && (
        <div role="alert" className="rounded border border-warning/40 bg-warning-container p-3 flex flex-col gap-2">
          <span className="text-body-sm font-body text-light-on-surface">
            {duplicate.name}
            {duplicate.company ? ` at ${duplicate.company}` : ""} is already in your network.
          </span>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => openContact(duplicate.id)}>
              Open Existing
            </Button>
            <Button size="sm" variant="tertiary" type="submit">
              Save Anyway
            </Button>
          </div>
        </div>
      )}
      {error && (
        <div role="alert" className="rounded border border-light-error/40 bg-light-error-container px-3 py-2 text-body-sm font-body text-light-error">
          {error}
        </div>
      )}
    </>
  )

  return (
    <>
      <div className="flex flex-col gap-3">
        <nav aria-label="Breadcrumb">
          <button type="button" onClick={() => setPage("contacts")} className="inline-flex items-center gap-1.5 text-light-on-surface-variant hover:text-light-primary transition-colors duration-state-change">
            <Icon name="arrow_back" size={18} />
            <span className="text-label-lg font-label">Back To My Network</span>
          </button>
        </nav>
        <div className="flex flex-col gap-1.5 max-w-prose">
          <h1 className="font-headline text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance">Add Contact &amp; Conversation</h1>
          <p className="font-body text-body-lg text-light-on-surface-variant text-pretty">
            Add someone manually or pull them in from Gmail, log how you met, and GhostBuster keeps the follow-up on your radar.
          </p>
        </div>
      </div>

      <form onSubmit={save} className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <div className="xl:col-span-7 flex flex-col gap-6 min-w-0">
          <section aria-labelledby="import-sources-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-6 shadow-sm flex flex-col gap-5">
            <h2 id="import-sources-heading" className="font-headline text-headline-sm text-light-on-surface">
              Import From LinkedIn Or Gmail
            </h2>
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded bg-lavender-soft border border-lavender-border text-light-primary flex items-center justify-center shrink-0">
                <Icon name="extension" size={19} />
              </span>
              <div className="flex flex-col min-w-0">
                <span className="text-title-sm font-title text-light-on-surface">Save profiles from LinkedIn</span>
                <span className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                  Use the GhostBuster Chrome extension on a LinkedIn profile to save that person straight to your network. You can also paste their profile URL below.
                </span>
              </div>
            </div>
            <div className="pt-4 border-t border-light-outline-variant flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded bg-lavender-soft border border-lavender-border text-light-primary flex items-center justify-center shrink-0">
                    <Icon name="mail" size={19} />
                  </span>
                  <div className="flex flex-col min-w-0">
                    <span className="text-title-sm font-title text-light-on-surface">Add contacts from Gmail</span>
                    <span className="text-body-sm font-body text-light-on-surface-variant">Review people you email with and add them in one click.</span>
                  </div>
                </div>
                <Button variant="secondary" size="sm" icon={showGmail ? "close" : "sync"} iconClassName="text-light-primary" onClick={() => setShowGmail((v) => !v)}>
                  {showGmail ? "Hide Gmail" : "Find In Gmail"}
                </Button>
              </div>
              {showGmail && <GmailContacts onContactsChanged={() => onDataChanged?.()} />}
            </div>
          </section>

          <section aria-labelledby="manual-form-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-6 shadow-sm flex flex-col gap-4">
            <header className="flex items-center justify-between gap-2">
              <h2 id="manual-form-heading" className="font-headline text-headline-sm text-light-on-surface">
                Contact Details
              </h2>
              <Icon name="badge" size={20} className="text-light-on-surface-variant" />
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {FIELDS.map(([k, label, type, ph]) => (
                <label key={k} className="flex flex-col gap-1.5">
                  <span className="text-label-md font-label text-light-on-surface">{label}</span>
                  <input type={type} required={k === "name"} value={form[k]} onChange={set(k)} placeholder={ph} className={INPUT_CLASS} />
                </label>
              ))}
              <label className="sm:col-span-2 flex flex-col gap-1.5">
                <span className="text-label-md font-label text-light-on-surface">Notes</span>
                <textarea rows={3} value={form.notes} onChange={set("notes")} placeholder="How you know them, what they work on, anything to remember..." className={INPUT_CLASS} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-label-md font-label text-light-on-surface">Industry</span>
                <select value={form.industry} onChange={set("industry")} className={INPUT_CLASS}>
                  <option value="">Select industry</option>
                  {INDUSTRIES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-label-md font-label text-light-on-surface">Relationship Category</span>
                <select value={form.relationshipType} onChange={set("relationshipType")} className={INPUT_CLASS}>
                  <option value="">Select category</option>
                  {RELATIONSHIP_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sm:col-span-2 flex flex-col gap-1.5">
                <span className="text-label-md font-label text-light-on-surface">Location</span>
                <input type="text" value={form.location} onChange={set("location")} placeholder="e.g., San Francisco, CA" className={INPUT_CLASS} />
              </label>
              <label className="sm:col-span-2 flex flex-col gap-1.5">
                <span className="text-label-md font-label text-light-on-surface">Interests</span>
                <input type="text" value={form.interests} onChange={set("interests")} placeholder="e.g., Trail running, brutalist architecture" className={INPUT_CLASS} />
                <span className="text-body-sm font-body text-light-on-surface-variant">Separate interests with commas.</span>
              </label>
              <fieldset className="sm:col-span-2 min-w-0 flex flex-col gap-3 pt-4 border-t border-light-outline-variant">
                <legend className="sr-only">Tags</legend>
                <div className="flex flex-col gap-1">
                  <h3 className="text-title-sm font-title text-light-on-surface">Tags</h3>
                  <p id="add-tags-hint" className="text-body-sm font-body text-light-on-surface-variant text-pretty">{TAGS_HINT}</p>
                </div>
                <TagFields
                  idPrefix="add-tags"
                  describedBy="add-tags-hint"
                  tags={splitList(form.tags, MAX_TAGS)}
                  tagCategories={form.tagCategories}
                  onChange={(tags, tagCategories) => setForm((f) => ({ ...f, tags: tags.join(", "), tagCategories }))}
                />
              </fieldset>
            </div>
            {notices}
            <div className="flex justify-end pt-4 border-t border-light-outline-variant">
              <Button type="submit" icon="check_circle" disabled={saving || !form.name.trim()}>
                {saving ? "Saving..." : "Save Contact"}
              </Button>
            </div>
          </section>

          <section aria-labelledby="capture-convo-heading" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-6 shadow-sm flex flex-col gap-4">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="capture-convo-heading" className="font-headline text-headline-sm text-light-on-surface">
                First Conversation
              </h2>
              <span className="text-label-sm font-label text-light-on-surface-variant">Optional</span>
            </header>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={touch.enabled}
                onChange={(e) => setTouch((t) => ({ ...t, enabled: e.target.checked }))}
                className="mt-0.5 rounded border-light-outline text-light-primary focus:ring-light-primary"
              />
              <span className="text-body-sm font-body text-light-on-surface">Log a conversation you already had with this person</span>
            </label>
            {touch.enabled && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-label-md font-label text-light-on-surface">Conversation Type</span>
                    <select value={touch.channel} onChange={setT("channel")} className={INPUT_CLASS}>
                      {TOUCHPOINT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-label-md font-label text-light-on-surface">When You Met</span>
                    <DatePicker max={isoDay()} value={touch.contactedAt} onChange={(v) => setT("contactedAt")({ target: { value: v } })} />
                  </label>
                </div>
                <label className="flex flex-col gap-1.5">
                  <span className="text-label-md font-label text-light-on-surface">Conversation Notes</span>
                  <textarea rows={4} value={touch.note} onChange={setT("note")} placeholder="What you talked about, promises made, potential intros..." className={INPUT_CLASS} />
                </label>
                <AudioRecorder onTranscript={(text) => setTouch((t) => ({ ...t, note: t.note ? `${t.note.trimEnd()} ${text}` : text }))} />
              </>
            )}
          </section>
        </div>

        <div className="xl:col-span-5 flex flex-col gap-6 min-w-0">
          <section aria-labelledby="preview-heading" className="rounded-lg bg-lavender-soft/60 border border-lavender-border p-6 flex flex-col gap-5">
            <header className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Icon name="visibility" size={20} className="text-light-primary" />
                <h2 id="preview-heading" className="font-headline text-headline-sm text-light-on-surface">
                  Summary Preview
                </h2>
              </div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-light-surface-container-lowest border border-lavender-border text-light-primary">
                <span className="text-label-sm font-label">Live</span>
              </span>
            </header>
            <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">Check what will be saved before you add this contact.</p>
            <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-col min-w-0">
                  <span className="text-title-md font-title text-light-on-surface truncate">{form.name.trim() || "New contact"}</span>
                  <span className="text-body-sm font-body text-light-on-surface-variant truncate">{roleLine || "Role & company will appear here"}</span>
                  {form.email.trim() && <span className="font-mono text-mono-sm text-light-primary truncate">{form.email.trim()}</span>}
                </div>
                {form.relationshipType && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-lavender-soft border border-lavender-border text-light-on-secondary-container shrink-0">
                    <span className="text-label-sm font-label">{form.relationshipType}</span>
                  </span>
                )}
              </div>
              <div className="pt-3 border-t border-light-outline-variant flex flex-col gap-2.5">
                <div className="flex flex-col gap-0.5">
                  <span className="text-label-sm font-label text-light-primary">Notes</span>
                  <p className="text-body-sm font-body text-light-on-surface-variant text-pretty break-words">{excerpt || "Add notes to see them here."}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-label-sm font-label text-light-primary">Personal Interests</span>
                    <span className="text-body-sm font-body text-light-on-surface-variant break-words">{splitList(form.interests).join(", ") || "None added"}</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-label-sm font-label text-light-primary">Tags</span>
                    <span className="text-body-sm font-body text-light-on-surface-variant break-words">{splitList(form.tags, MAX_TAGS).join(", ") || "None added"}</span>
                  </div>
                </div>
                {(form.industry || form.location.trim()) && (
                  <div className="flex flex-col gap-0.5">
                    <span className="text-label-sm font-label text-light-primary">Industry And Location</span>
                    <span className="text-body-sm font-body text-light-on-surface-variant">{[form.industry, form.location.trim()].filter(Boolean).join(" · ")}</span>
                  </div>
                )}
                <div className="flex flex-col gap-0.5">
                  <span className="text-label-sm font-label text-light-primary">First Conversation</span>
                  <span className="text-body-sm font-body text-light-on-surface-variant">
                    {touch.enabled ? `${touch.channel} on ${formatDate(touch.contactedAt) || "a date you pick"}` : "None logged"}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-label-sm font-label text-light-primary">Suggested Next Step</span>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body-sm font-body text-light-on-surface">Send a quick thank-you note</span>
                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                      {followUp && followUpDate ? formatDate(followUpDate) : "Not scheduled"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-2.5 rounded bg-light-surface-container-lowest border border-lavender-border p-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} className="mt-0.5 rounded border-light-outline text-light-primary focus:ring-light-primary" />
                <span className="text-body-sm font-body text-light-on-surface">Also create a follow-up reminder</span>
              </label>
              {followUp && (
                <div className="pl-7">
                  <DatePicker min={isoDay()} value={followUpDate} onChange={setFollowUpDate} ariaLabel="Follow-up date" />
                </div>
              )}
            </div>

            {notices}

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="submit"
                disabled={saving || !form.name.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded bg-light-primary text-light-on-primary font-label transition-colors duration-state-change ease-state-change hover:bg-light-on-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Icon name="check_circle" size={18} />
                <span className="text-label-lg font-label">{saving ? "Saving..." : "Save Contact"}</span>
              </button>
              <button type="button" onClick={clear} className="w-full inline-flex items-center justify-center px-4 py-2 rounded text-light-on-surface-variant hover:bg-light-surface-container-lowest transition-colors duration-state-change">
                <span className="text-label-md font-label">Clear Form</span>
              </button>
            </div>
          </section>
        </div>
      </form>
    </>
  )
}
