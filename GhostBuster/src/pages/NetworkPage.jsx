import { INDUSTRIES, RELATIONSHIP_TYPES } from "./AddContactPage"
import { TouchpointSparkline } from "./ContactTracker"
import React, { useEffect, useMemo, useState } from "react"
import { api } from "../api"
import WebPeopleFinder from "./WebPeopleFinder"
import GmailContacts, { GMAIL_CONTACTS_RETURN_KEY } from "../components/GmailContacts"
import { cx, Icon, Button, Avatar, Badge, formatDate, healthOf } from "./ui"
import ContactAvatar from "./ContactAvatar"
import ImportContactsModal from "./ImportContactsModal"

const NO_COMPANY = "__none__"

const FILTER_SELECT =
  "w-full rounded bg-light-surface-container-lowest border border-light-outline-variant px-3 py-2 text-body-sm font-body text-light-on-surface focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"

function StatusBadge({ contact }) {
  if (contact.source === "gmail") return <Badge tone="lavender" className="shrink-0">From Gmail</Badge>
  const h = healthOf(contact)
  return (
    <Badge tone={h.tone} className="shrink-0">
      {h.label}
    </Badge>
  )
}

function lastLabel(c) {
  return c.lastContacted ? `Last: ${formatDate(c.lastContacted)}` : "Last: not yet"
}

function OpenProfile({ onClick, compact }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "contact-action-btn inline-flex items-center gap-1 rounded text-light-primary hover:bg-lavender-soft transition-colors duration-state-change",
        compact ? "px-2 py-1" : "px-2.5 py-1"
      )}
    >
      <span className="text-label-md font-label">Open Profile</span>
    </button>
  )
}

function ViewButton({ active, icon, children, onClick }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        "inline-flex items-center gap-1.5 px-3 py-2 rounded border transition-colors duration-state-change",
        active
          ? "bg-lavender-soft border-lavender-border text-light-primary"
          : "bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface-variant hover:bg-lavender-soft/60"
      )}
    >
      <Icon name={icon} size={18} />
      <span className="text-label-md font-label">{children}</span>
    </button>
  )
}

function gmailReturnPending() {
  try {
    return sessionStorage.getItem(GMAIL_CONTACTS_RETURN_KEY) != null
  } catch {
    return false
  }
}

function FilterSelect({ label, value, onChange, allLabel, options }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-label-sm font-label text-light-on-surface-variant">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={FILTER_SELECT}>
        <option value="all">{allLabel}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  )
}

function RelationshipBadge({ contact }) {
  if (!contact.relationshipType) return null
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-lavender-soft border border-lavender-border text-light-on-secondary-container shrink-0">
      <span className="text-label-sm font-label">{contact.relationshipType}</span>
    </span>
  )
}

function TagChips({ tags, max = 3 }) {
  const list = Array.isArray(tags) ? tags.filter(Boolean) : []
  if (!list.length) return null
  return (
    <div className="flex flex-wrap gap-1.5 mt-1">
      {list.slice(0, max).map((t) => (
        <span key={t} className="inline-flex items-center px-2 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant">
          <span className="text-label-sm font-label">{t}</span>
        </span>
      ))}
      {list.length > max && <span className="text-label-sm font-label text-light-on-surface-variant self-center">+{list.length - max}</span>}
    </div>
  )
}

export default function NetworkPage({ setPage, openContact, searchQuery, onDataChanged }) {
  const [contacts, setContacts] = useState(null)
  const [logs, setLogs] = useState([]) // outreach logs, for each contact's touchpoint sparkline
  const [error, setError] = useState("")
  const [search, setSearch] = useState(searchQuery || "")
  const [company, setCompany] = useState("all")
  const [view, setView] = useState("list")
  const [showGmail, setShowGmail] = useState(gmailReturnPending)
  const [showFinder, setShowFinder] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [industry, setIndustry] = useState("all")
  const [relType, setRelType] = useState("all")
  const [tag, setTag] = useState("all")

  useEffect(() => {
    if (searchQuery != null) setSearch(searchQuery)
  }, [searchQuery])

  async function load() {
    try {
      const [{ contacts: list }, logRes] = await Promise.all([
        api.getContacts(),
        api.getOutreachLogs().catch(() => ({ logs: [] })),
      ])
      setContacts(list || [])
      setLogs(logRes?.logs || [])
      setError("")
    } catch (e) {
      setError(e.message || "Could not load contacts.")
      setContacts((prev) => prev || [])
    }
  }
  useEffect(() => {
    load()
  }, [])

  function changed() {
    load()
    onDataChanged?.()
  }

  const all = contacts || []
  const companies = useMemo(() => {
    const set = new Set(all.map((c) => (c.company || "").trim()).filter(Boolean))
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [all])
  const hasNoCompany = all.some((c) => !(c.company || "").trim())
  const optionsOf = (get) => {
    const set = new Set()
    for (const c of all) for (const v of [].concat(get(c) || [])) if (String(v).trim()) set.add(String(v).trim())
    return [...set].sort((a, b) => a.localeCompare(b))
  }
  // Always offer the standard lists, plus any custom values already on contacts.
  const industries = useMemo(() => [...new Set([...INDUSTRIES, ...optionsOf((c) => c.industry)])], [all])
  const relTypes = useMemo(() => [...new Set([...RELATIONSHIP_TYPES, ...optionsOf((c) => c.relationshipType)])], [all])
  const tagOptions = useMemo(() => optionsOf((c) => c.tags), [all])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return all
      .filter((c) => {
        const co = (c.company || "").trim()
        if (company === NO_COMPANY && co) return false
        if (company !== "all" && company !== NO_COMPANY && co !== company) return false
        if (industry !== "all" && (c.industry || "").trim() !== industry) return false
        if (relType !== "all" && (c.relationshipType || "") !== relType) return false
        if (tag !== "all" && !(c.tags || []).some((t) => String(t).trim() === tag)) return false
        if (!q) return true
        return [c.name, c.company, c.role, c.email, c.notes, c.linkedin, c.website, c.industry, c.location, c.relationshipType, (c.tags || []).join(" "), (c.interests || []).join(" ")].some((v) =>
          String(v || "").toLowerCase().includes(q)
        )
      })
      .sort((a, b) => {
        const pin = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
        return pin || String(a.name || "").localeCompare(String(b.name || ""))
      })
  }, [all, search, company, industry, relType, tag])

  const groups = useMemo(() => {
    const map = new Map()
    for (const c of visible) {
      const key = (c.company || "").trim() || "No company listed"
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(c)
    }
    return [...map.entries()].sort((a, b) => {
      if (a[0] === "No company listed") return 1
      if (b[0] === "No company listed") return -1
      return b[1].length - a[1].length || a[0].localeCompare(b[0])
    })
  }, [visible])

  const filtered = search.trim() || company !== "all" || industry !== "all" || relType !== "all" || tag !== "all"
  const resetFilters = () => {
    setSearch("")
    setCompany("all")
    setIndustry("all")
    setRelType("all")
    setTag("all")
  }

  return (
    <>
      <section aria-labelledby="network-heading" className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-prose">
          <h1 id="network-heading" className="font-headline text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance">
            My Network
          </h1>
          <p className="font-body text-body-lg text-light-on-surface-variant text-pretty">
            Browse your relationships by industry, shared interests, skills, and remembered conversations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Button variant="secondary" icon="mail" iconClassName="text-light-primary" aria-pressed={showGmail} onClick={() => setShowGmail((v) => !v)}>
            Add from Gmail
          </Button>
          <Button
            variant="secondary"
            icon="travel_explore"
            iconClassName="text-light-primary"
            aria-pressed={showFinder}
            onClick={() => {
              const opening = !showFinder
              setShowFinder(opening)
              if (opening) {
                setTimeout(() => {
                  const el = document.getElementById("web-finder-section")
                  el?.scrollIntoView({ behavior: "smooth", block: "center" })
                  el?.querySelector("input")?.focus({ preventScroll: true })
                }, 50)
              }
            }}
          >
            Find people on web
          </Button>
          <Button variant="secondary" icon="upload_file" iconClassName="text-light-primary" onClick={() => setShowImport(true)}>
            Import Contacts
          </Button>
          <Button variant="primary" icon="person_add" onClick={() => setPage("addContact")}>
            Add Contact
          </Button>
        </div>
      </section>

      {showImport && <ImportContactsModal onClose={() => setShowImport(false)} onImported={changed} />}

      {showGmail && (
        <section aria-label="Add contacts from Gmail" className="flex flex-col gap-2">
          <div className="flex justify-end">
            <button type="button" onClick={() => setShowGmail(false)} className="text-label-md font-label text-light-on-surface-variant hover:text-light-on-surface">
              Close
            </button>
          </div>
          <GmailContacts onContactsChanged={changed} />
        </section>
      )}

      {showFinder && (
        <section aria-label="Find people on the web" className="flex flex-col gap-2">
          <div className="flex justify-end">
            <button type="button" onClick={() => setShowFinder(false)} className="text-label-md font-label text-light-on-surface-variant hover:text-light-on-surface">
              Close
            </button>
          </div>
          <WebPeopleFinder onContactAdded={changed} />
        </section>
      )}

      <section aria-label="Search and filter contacts" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <label className="relative flex items-center flex-1">
            <Icon name="search" size={20} className="text-light-on-surface-variant absolute left-3.5 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search contacts"
              placeholder="Search by name, company, role, email, or notes..."
              className="w-full rounded bg-light-surface-container-low border border-light-outline-variant pl-10 pr-4 py-2.5 text-body-md font-body text-light-on-surface placeholder:text-light-on-surface-variant/80 focus:bg-light-surface-container-lowest focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none transition-colors duration-state-change"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-end lg:self-auto" role="group" aria-label="View options">
            <ViewButton active={view === "list"} icon="view_list" onClick={() => setView("list")}>
              List
            </ViewButton>
            <ViewButton active={view === "grid"} icon="grid_view" onClick={() => setView("grid")}>
              Grid
            </ViewButton>
            <ViewButton active={view === "company"} icon="apartment" onClick={() => setView("company")}>
              By Company
            </ViewButton>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <FilterSelect label="Industry" value={industry} onChange={setIndustry} allLabel="All industries" options={industries} />
          <label className="flex flex-col gap-1">
            <span className="text-label-sm font-label text-light-on-surface-variant">Company</span>
            <select value={company} onChange={(e) => setCompany(e.target.value)} className={FILTER_SELECT}>
              <option value="all">All companies</option>
              {companies.map((co) => (
                <option key={co} value={co}>
                  {co}
                </option>
              ))}
              {hasNoCompany && <option value={NO_COMPANY}>No company listed</option>}
            </select>
          </label>
          <FilterSelect label="Relationship Type" value={relType} onChange={setRelType} allLabel="All relationship types" options={relTypes} />
          <FilterSelect label="Tags" value={tag} onChange={setTag} allLabel={tagOptions.length ? "All tags" : "No tags yet"} options={tagOptions} />
        </div>
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-light-outline-variant">
          <p className="text-body-sm font-body text-light-on-surface-variant tabular-nums" aria-live="polite">
            {contacts == null
              ? "Loading contacts..."
              : `Showing ${visible.length} ${visible.length === 1 ? "contact" : "contacts"} (${all.length} total)`}
          </p>
          {filtered && (
            <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 text-light-primary hover:underline">
              <span className="text-label-md font-label">Reset Filters</span>
            </button>
          )}
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-md border border-light-error/40 bg-light-error-container px-4 py-3 text-body-sm font-body text-light-error">
          {error}
        </div>
      )}

      {contacts == null ? (
        <section aria-label="Loading contacts" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[0, 1].map((i) => (
            <div key={i} className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4 animate-pulse">
              <div className="h-9 w-1/2 rounded bg-light-surface-container-low" />
              <div className="h-28 rounded bg-light-surface-container-low" />
            </div>
          ))}
        </section>
      ) : visible.length === 0 ? (
        <section className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-10 text-center flex flex-col items-center gap-3">
          <span className="w-11 h-11 rounded-full bg-lavender-soft border border-lavender-border text-light-primary flex items-center justify-center">
            <Icon name={all.length ? "person_search" : "group_add"} size={22} />
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            {all.length ? "No contacts match these filters" : "Your network is empty"}
          </h2>
          <p className="text-body-md font-body text-light-on-surface-variant max-w-md">
            {all.length
              ? "Try clearing a filter or searching by a different name, company, or note."
              : "Add someone you know, pull contacts from Gmail, or find people on the web."}
          </p>
          {all.length ? (
            <button type="button" onClick={resetFilters} className="mt-2 inline-flex items-center px-4 py-2 rounded bg-lavender-soft border border-lavender-border text-light-primary hover:bg-light-primary-container transition-colors duration-state-change">
              <span className="text-label-lg font-label">Clear All Filters</span>
            </button>
          ) : (
            <Button className="mt-2" icon="person_add" onClick={() => setPage("addContact")}>
              Add Contact
            </Button>
          )}
        </section>
      ) : view === "company" ? (
        <section aria-label="Contacts organized by company" className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {groups.map(([name, list]) => (
            <div key={name} className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4">
              <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-light-outline-variant">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded bg-lavender-soft border border-lavender-border text-light-primary flex items-center justify-center shrink-0">
                    <Icon name="apartment" size={18} />
                  </span>
                  <h2 className="text-title-md font-title text-light-on-surface truncate min-w-0">{name}</h2>
                </div>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant tabular-nums">
                  <span className="text-label-sm font-label">
                    {list.length} {list.length === 1 ? "contact" : "contacts"}
                  </span>
                </span>
              </header>
              <div className="grid grid-cols-1 gap-4 flex-1">
                {list.map((c) => (
                  <article key={c.id} className="rounded-md bg-light-surface-container-low/50 border border-light-outline-variant p-4 flex flex-col justify-between gap-3 hover:border-lavender-border transition-colors duration-state-change">
                    <div className="flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <ContactAvatar contact={c} size={40} />
                          <div className="flex flex-col min-w-0">
                            <h3 className="text-title-sm font-title text-light-on-surface truncate">{c.name}</h3>
                            <p className="text-body-sm font-body text-light-on-surface-variant truncate">{c.role || "No role listed"}</p>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <StatusBadge contact={c} />
                          <RelationshipBadge contact={c} />
                        </div>
                      </div>
                      {c.notes && <p className="text-body-sm font-body text-light-on-surface-variant text-pretty line-clamp-3">{c.notes}</p>}
                      <TagChips tags={c.tags} />
                    </div>
                    <footer className="pt-2.5 border-t border-light-outline-variant flex items-center justify-between gap-2">
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">{lastLabel(c)}</span>
                        <TouchpointSparkline contact={c} logs={logs} />
                      </span>
                      <OpenProfile compact onClick={() => openContact(c.id)} />
                    </footer>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </section>
      ) : view === "grid" ? (
        <section aria-label="Contact directory grid" className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {visible.map((c) => (
            <article key={c.id} className="h-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col justify-between gap-4 hover:border-lavender-border transition-colors duration-state-change">
              <div className="flex flex-col gap-4">
                <header className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <ContactAvatar contact={c} size={48} />
                    <div className="flex flex-col min-w-0">
                      <h2 className="text-title-md font-title text-light-on-surface truncate">{c.name}</h2>
                      <p className="text-body-sm font-body text-light-on-surface-variant truncate">
                        {[c.role, c.company].filter(Boolean).join(" • ") || "No role or company yet"}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusBadge contact={c} />
                    <RelationshipBadge contact={c} />
                  </div>
                </header>
                {c.notes && <p className="text-body-sm font-body text-light-on-surface-variant text-pretty line-clamp-3">{c.notes}</p>}
                <TagChips tags={c.tags} />
              </div>
              <footer className="pt-3 border-t border-light-outline-variant flex items-center justify-between gap-2">
                <span className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">{lastLabel(c)}</span>
                  <TouchpointSparkline contact={c} logs={logs} />
                </span>
                <OpenProfile onClick={() => openContact(c.id)} />
              </footer>
            </article>
          ))}
        </section>
      ) : (
        <section aria-label="Contact directory list">
          <div className="w-full overflow-x-auto rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant bg-light-surface-container-low/60">
                  {["Contact", "Company", "Status", "Notes", "Last Contacted", "12-week Rhythm"].map((h) => (
                    <th key={h} scope="col" className="py-3 px-4 text-light-on-surface-variant">
                      <span className="text-label-md font-label">{h}</span>
                    </th>
                  ))}
                  <th scope="col" className="py-3 px-4 text-right text-light-on-surface-variant">
                    <span className="text-label-md font-label">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                {visible.map((c) => (
                  <tr key={c.id} className="hover:bg-lavender-soft/30 transition-colors duration-state-change">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <ContactAvatar contact={c} size={36} />
                        <div className="flex flex-col">
                          <span className="text-title-sm font-title text-light-on-surface">{c.name}</span>
                          <span className="text-body-sm font-body text-light-on-surface-variant">{c.role || ""}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="text-body-sm font-body text-light-on-surface">{c.company || ""}</span>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusBadge contact={c} />
                        <RelationshipBadge contact={c} />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 max-w-xs">
                      <span className="text-body-sm font-body text-light-on-surface-variant truncate block">{c.notes || ""}</span>
                      <TagChips tags={c.tags} max={2} />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap tabular-nums">
                      <span className="font-mono text-mono-sm text-light-on-surface-variant">
                        {c.lastContacted ? formatDate(c.lastContacted) : "Not yet"}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <TouchpointSparkline contact={c} logs={logs} />
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <OpenProfile onClick={() => openContact(c.id)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}
