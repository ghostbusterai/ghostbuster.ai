import React, { useEffect, useMemo, useRef, useState } from "react"
import { api } from "../api"
import { Avatar, Button, Icon, PageHeader, cx } from "./ui"
import { SuggestedIntroductionsCard } from "./OpportunityRadarPage"

const PROMPTS = [
  "Who should I reconnect with this week?",
  "Who do I know at a company I'm applying to?",
  "What did I discuss with this person last time?",
  "Which applications haven't I heard back from?",
  "Who could refer me?",
  "Which contacts have I promised to follow up with?",
]

const TYPE_LABEL = {
  contact: "Contact",
  outreach: "Outreach",
  reminder: "Reminder",
  application: "Application",
  note: "Meeting note",
  resume: "Resume",
}

const TYPE_ICON = {
  contact: "person",
  outreach: "send",
  reminder: "notifications",
  application: "work",
  note: "sticky_note_2",
  resume: "description",
}

const CITE_RE = /(\*\*[^*]+\*\*|\[\[[a-z]+-[\d-]+\]\])/g

function contactIdOf(source) {
  if (source?.type !== "contact") return null
  const m = String(source.id).match(/^contact-(\d+)$/)
  return m ? Number(m[1]) : null
}

/** Page this source can open, or null when it has no page in the redesigned app. */
function targetOf(source) {
  if (contactIdOf(source) != null) return { contactId: contactIdOf(source) }
  if (source?.page === "reminders") return { page: "reminders" }
  if (source?.page === "contacts") return { page: "contacts" }
  return null
}

function renderInline(text, sourceIndex, onSource, keyBase) {
  return String(text)
    .split(CITE_RE)
    .map((part, i) => {
      const key = `${keyBase}-${i}`
      const cite = part.match(/^\[\[([a-z]+-[\d-]+)\]\]$/)
      if (cite) {
        const n = sourceIndex.get(cite[1])
        if (!n) return null
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSource(cite[1])}
            title="Open source"
            className="inline-flex items-center justify-center min-w-5 h-5 px-1 mx-0.5 align-text-top rounded-full bg-lavender-soft border border-lavender-border text-light-primary text-label-sm font-label tabular-nums hover:bg-light-primary-container transition-colors duration-state-change"
          >
            {n}
          </button>
        )
      }
      if (/^\*\*[^*]+\*\*$/.test(part)) return <span key={key} className="font-semibold">{part.slice(2, -2)}</span>
      return <React.Fragment key={key}>{part}</React.Fragment>
    })
}

function Answer({ text, sources, onSource }) {
  const sourceIndex = new Map(sources.map((s, i) => [s.id, i + 1]))
  const blocks = []
  let list = null
  String(text)
    .split("\n")
    .forEach((raw) => {
      const line = raw.trim()
      const item = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/)
      if (item) {
        if (!list) {
          list = []
          blocks.push({ list })
        }
        list.push(item[1])
        return
      }
      list = null
      if (line) blocks.push({ p: line.replace(/^#+\s*/, "") })
    })
  return (
    <div className="flex flex-col gap-2 text-body-md font-body text-light-on-surface text-pretty">
      {blocks.map((b, i) =>
        b.list ? (
          <ul key={i} className="list-disc pl-5 flex flex-col gap-1">
            {b.list.map((li, j) => (
              <li key={j}>{renderInline(li, sourceIndex, onSource, `${i}-${j}`)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{renderInline(b.p, sourceIndex, onSource, `${i}`)}</p>
        )
      )}
    </div>
  )
}

export default function AssistantPage({ setPage, openContact, openCompose, user, onDataChanged }) {
  const [contacts, setContacts] = useState(null) // null while loading
  const [contactsError, setContactsError] = useState(false)
  const [messages, setMessages] = useState([]) // { role, content, sources? }
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const inputRef = useRef(null)
  const endRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    api
      .getContacts()
      .then((r) => !cancelled && setContacts(r?.contacts || []))
      .catch(() => {
        if (cancelled) return
        setContactsError(true)
        setContacts([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (messages.length || loading) endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [messages, loading])

  const contactsById = useMemo(() => new Map((contacts || []).map((c) => [Number(c.id), c])), [contacts])

  async function ask(question) {
    const q = String(question || "").trim()
    if (!q || loading) return
    setError("")
    setInput("")
    const history = messages.map(({ role, content }) => ({ role, content }))
    setMessages((m) => [...m, { role: "user", content: q }])
    setLoading(true)
    try {
      const out = await api.ask(q, history)
      setMessages((m) => [...m, { role: "assistant", content: out?.answer || "", sources: out?.sources || [] }])
    } catch (e) {
      setError(e.message || "Something went wrong. Try again.")
      setMessages((m) => m.slice(0, -1))
      setInput(q)
    } finally {
      setLoading(false)
      inputRef.current?.focus()
    }
  }

  function openSource(source) {
    const t = targetOf(source)
    if (!t) return
    if (t.contactId != null) openContact(t.contactId)
    else setPage(t.page)
  }

  function openSourceById(id) {
    const msg = [...messages].reverse().find((m) => m.sources?.some((s) => s.id === id))
    const src = msg?.sources.find((s) => s.id === id)
    if (src) openSource(src)
  }

  function newPrompt() {
    setMessages([])
    setError("")
    setInput("")
    inputRef.current?.focus()
  }

  const latest = [...messages].reverse().find((m) => m.role === "assistant")
  const relevantPeople = (latest?.sources || [])
    .map((s) => ({ source: s, id: contactIdOf(s) }))
    .filter((x) => x.id != null)
    .filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i)
    .map(({ source, id }) => ({ id, source, contact: contactsById.get(id) }))

  const userName = user?.name || "You"

  const kicker =
    contacts == null
      ? "Loading your network…"
      : contactsError
        ? "Answers from your saved data"
        : `${contacts.length} ${contacts.length === 1 ? "contact" : "contacts"} indexed`

  return (
    <>
      <PageHeader
        kicker={kicker}
        kickerIcon="auto_awesome"
        title="AI Networking Assistant"
        subtitle="Ask questions about your contacts, notes, reminders, outreach, and applications. Every answer links back to the records it came from."
        actions={
          <Button variant="secondary" icon="add" iconClassName="text-light-primary" onClick={newPrompt} disabled={loading}>
            New Prompt
          </Button>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <div className="xl:col-span-7 flex flex-col gap-6 min-w-0">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Suggested assistant prompts">
            {PROMPTS.map((p, i) => (
              <button
                key={p}
                type="button"
                onClick={() => ask(p)}
                disabled={loading}
                className={cx(
                  "px-3 py-1.5 rounded-full border transition-colors duration-state-change disabled:opacity-50 text-left",
                  i === 0
                    ? "bg-lavender-soft border-lavender-border text-light-primary hover:bg-light-primary-container"
                    : "bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface-variant hover:bg-lavender-soft/60"
                )}
              >
                <span className="text-label-md font-label">{p}</span>
              </button>
            ))}
          </div>

          <section
            aria-label="Assistant conversation"
            className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm flex flex-col"
          >
            <div className="p-4 sm:p-6 flex flex-col gap-6" aria-live="polite">
              {messages.length === 0 && !loading && (
                <div className="flex items-start gap-3">
                  <span className="w-8 h-8 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center shrink-0 mt-0.5">
                    <Icon name="auto_awesome" size={17} />
                  </span>
                  <p className="text-body-md font-body text-light-on-surface-variant text-pretty">
                    Ask anything about your network. Pick a prompt above or type your own below. Answers come only from
                    what you have saved in GhostBuster.
                  </p>
                </div>
              )}

              {messages.map((m, i) =>
                m.role === "user" ? (
                  <div key={i} className="flex items-start justify-end gap-3">
                    <div className="rounded-md bg-lavender-soft border border-lavender-border px-4 py-3 max-w-xl min-w-0">
                      <p className="text-body-md font-body text-light-on-surface whitespace-pre-wrap break-words">{m.content}</p>
                    </div>
                    <Avatar name={userName} size={32} />
                  </div>
                ) : (
                  <AssistantReply
                    key={i}
                    message={m}
                    contactsById={contactsById}
                    onSource={openSource}
                    onSourceId={openSourceById}
                    openCompose={openCompose}
                  />
                )
              )}

              {loading && (
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
                    <Icon name="auto_awesome" size={17} className="animate-pulse" />
                  </span>
                  <span className="text-body-md font-body text-light-on-surface-variant">Searching your records…</span>
                </div>
              )}

              {error && (
                <p role="alert" className="flex items-center gap-2 text-body-sm font-body text-light-error">
                  <Icon name="error" size={18} />
                  {error}
                </p>
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                ask(input)
              }}
              className="p-4 border-t border-light-outline-variant bg-light-surface-container-low/50 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
            >
              <label className="relative flex items-center flex-1">
                <span className="sr-only">Ask GhostBuster a question</span>
                <Icon name="chat_bubble_outline" size={18} className="text-light-primary absolute left-3 pointer-events-none" />
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  maxLength={2000}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about a contact, search notes, or check on applications…"
                  className="w-full rounded bg-light-surface-container-lowest border border-light-outline-variant pl-9 pr-3 py-2.5 text-body-md font-body text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-primary text-light-on-primary font-label hover:bg-light-on-primary-container transition-colors duration-state-change shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span className="text-label-lg font-label">Ask GhostBuster</span>
                <Icon name="arrow_upward" size={18} />
              </button>
            </form>
          </section>
          <p className="text-body-sm font-body text-light-on-surface-variant">
            AI answers can be wrong. Check the linked sources.
          </p>
        </div>

        <div className="xl:col-span-5 flex flex-col gap-6 min-w-0">
          <section
            aria-labelledby="relevant-people-heading"
            className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4"
          >
            <header className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Icon name="person_search" size={19} className="text-light-primary" />
                <h2 id="relevant-people-heading" className="text-title-md font-title text-light-on-surface">
                  Relevant People
                </h2>
              </div>
              <button type="button" onClick={() => setPage("contacts")} className="text-light-primary hover:underline">
                <span className="text-label-md font-label">Directory</span>
              </button>
            </header>

            {relevantPeople.length === 0 ? (
              <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                {latest
                  ? "The latest answer didn't cite any contacts."
                  : "People cited in an answer show up here, so you can jump to their profile."}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {relevantPeople.map(({ id, source, contact }) => {
                  const name = contact?.name || source.label
                  const sub = [contact?.role, contact?.company].filter(Boolean).join(" · ")
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-3 p-3 rounded bg-light-surface-container-low/60 border border-light-outline-variant"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={name} size={36} />
                        <div className="flex flex-col min-w-0">
                          <span className="text-title-sm font-title text-light-on-surface truncate">{name}</span>
                          {sub && <span className="text-body-sm font-body text-light-on-surface-variant truncate">{sub}</span>}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openContact(id)}
                        className="px-2.5 py-1 rounded text-light-primary hover:bg-lavender-soft transition-colors duration-state-change shrink-0"
                      >
                        <span className="text-label-md font-label">Profile</span>
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <SuggestedIntroductionsCard setPage={setPage} openCompose={openCompose} onDataChanged={onDataChanged} />

          <section
            aria-labelledby="draft-heading"
            className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4"
          >
            <header className="flex items-center gap-2">
              <Icon name="mail" size={19} className="text-light-primary" />
              <h2 id="draft-heading" className="text-title-md font-title text-light-on-surface">
                Draft A Message
              </h2>
            </header>
            <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
              Write a check-in, thank-you, or referral ask with your default tone and background.
            </p>
            <div>
              <Button variant="primary" icon="edit_note" onClick={() => openCompose(null)}>
                Open Composer
              </Button>
            </div>
          </section>
        </div>
      </div>
    </>
  )
}

function AssistantReply({ message, contactsById, onSource, onSourceId, openCompose }) {
  const sources = message.sources || []
  const firstContact = sources.map((s) => ({ s, id: contactIdOf(s) })).find((x) => x.id != null)
  const firstName = firstContact
    ? String(contactsById.get(firstContact.id)?.name || firstContact.s.label || "").split(/\s+/)[0]
    : ""

  return (
    <div className="flex items-start gap-3">
      <span className="w-8 h-8 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center shrink-0 mt-0.5">
        <Icon name="auto_awesome" size={17} />
      </span>
      <div className="flex flex-col gap-3.5 flex-1 min-w-0">
        <Answer text={message.content} sources={sources} onSource={onSourceId} />

        {sources.map((s, i) => {
          const clickable = targetOf(s) != null
          const Tag = clickable ? "button" : "div"
          const contact = contactIdOf(s) != null ? contactsById.get(contactIdOf(s)) : null
          const sub = contact ? [contact.role, contact.company].filter(Boolean).join(" · ") : ""
          return (
            <Tag
              key={s.id}
              {...(clickable ? { type: "button", onClick: () => onSource(s) } : {})}
              className={cx(
                "w-full text-left rounded bg-light-surface-container-low border border-light-outline-variant p-4 flex flex-col gap-2",
                clickable && "hover:border-lavender-border hover:bg-lavender-soft/40 transition-colors duration-state-change"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {s.type === "contact" ? (
                    <Avatar name={contact?.name || s.label} size={28} />
                  ) : (
                    <span className="w-7 h-7 rounded-full bg-lavender-soft border border-lavender-border text-light-primary flex items-center justify-center shrink-0">
                      <Icon name={TYPE_ICON[s.type] || "description"} size={16} />
                    </span>
                  )}
                  <span className="text-title-sm font-title text-light-on-surface truncate">{s.label}</span>
                </div>
                <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                  {i + 1} · {TYPE_LABEL[s.type] || "Record"}
                </span>
              </div>
              {sub && <p className="text-body-sm font-body text-light-on-surface-variant">{sub}</p>}
            </Tag>
          )
        })}

        {firstContact && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button variant="soft" size="sm" icon="edit_note" onClick={() => openCompose({ contactId: firstContact.id })}>
              {`Generate Follow-up To ${firstName || "This Contact"}`}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
