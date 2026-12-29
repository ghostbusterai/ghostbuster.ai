/**
 * "Find specific people on the web" panel from the My Network design. Searches the public web with
 * Claude (server: peopleFinder.js). Every result links to the page it was found on, and nothing is
 * added until the user clicks "Add to network". LinkedIn is not searched (its terms forbid it).
 */
import React, { useState } from "react"
import { api } from "../api"
import { Icon, cx } from "./ui"

const SOURCES = [
  { id: "team_pages", label: "Company Team Pages" },
  { id: "linkedin", label: "LinkedIn Public", disabled: true, note: "LinkedIn doesn't allow automated search. Use the GhostBuster Chrome extension on a profile instead." },
  { id: "speakers", label: "Conference Speakers" },
  { id: "github", label: "GitHub" },
]

const FIELD =
  "w-full rounded bg-light-surface-container-lowest border border-light-outline-variant pl-9 pr-3 py-2 text-body-sm font-body text-light-on-surface placeholder:text-light-on-surface-variant/75 focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"

function sourceLabel(url, title) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "")
    return title ? `${host} • ${title}` : host
  } catch {
    return title || url
  }
}

export default function WebPeopleFinder({ onContactAdded }) {
  const [query, setQuery] = useState("")
  const [company, setCompany] = useState("")
  const [sources, setSources] = useState(["team_pages"])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState(null) // { people, note }
  const [added, setAdded] = useState({})
  const [hint, setHint] = useState("")

  const toggle = (s) => {
    if (s.disabled) {
      setHint(s.note)
      return
    }
    setHint("")
    setSources((cur) => (cur.includes(s.id) ? cur.filter((x) => x !== s.id) : [...cur, s.id]))
  }

  async function scan(e) {
    e.preventDefault()
    if (loading) return
    if (!query.trim() && !company.trim()) {
      setError("Describe who you're looking for, or enter a company.")
      return
    }
    setLoading(true)
    setError("")
    setResult(null)
    try {
      setResult(await api.findPeople({ query: query.trim(), company: company.trim(), sources }))
    } catch (err) {
      setError(
        err.status === 503
          ? "Web search isn't set up on the server yet."
          : err.status === 402
            ? "The AI credit balance is used up. Try again later."
            : err.status === 429
              ? "Too many searches right now. Try again in a minute."
              : err.message || "Search failed. Try again."
      )
    } finally {
      setLoading(false)
    }
  }

  async function add(p) {
    const key = p.sourceUrl + p.name
    setAdded((a) => ({ ...a, [key]: "saving" }))
    try {
      await api.createContact({
        name: p.name,
        company: p.company,
        role: p.role,
        notes: [p.why, `Found via: ${p.sourceUrl}`].filter(Boolean).join("\n"),
      })
      setAdded((a) => ({ ...a, [key]: "added" }))
      onContactAdded?.()
    } catch (err) {
      setAdded((a) => ({ ...a, [key]: undefined }))
      setError(err.message || "Couldn't add that person.")
    }
  }

  return (
    <section
      id="web-finder-section"
      aria-labelledby="web-finder-heading"
      className="rounded-md bg-lavender-soft/45 border border-lavender-border p-5 shadow-sm flex flex-col gap-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded bg-light-surface-container-lowest border border-lavender-border text-light-primary flex items-center justify-center shrink-0">
            <Icon name="travel_explore" size={18} />
          </span>
          <div className="flex flex-col">
            <h2 id="web-finder-heading" className="text-title-md font-title text-light-on-surface">
              Find Specific People On The Web
            </h2>
            <p className="text-body-sm font-body text-light-on-surface-variant">
              Search public company pages, speaker lists, and profiles to discover and add new contacts.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center self-start sm:self-auto px-2.5 py-0.5 rounded-full bg-light-surface-container-lowest border border-lavender-border text-light-primary shrink-0">
          <span className="text-label-sm font-label">Web Search</span>
        </span>
      </div>

      <form onSubmit={scan} className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
        <label className="relative flex items-center lg:col-span-6">
          <Icon name="person_search" size={18} className="text-light-on-surface-variant absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={200}
            aria-label="Who are you looking for"
            placeholder="e.g., Head of Design at Linear, or AI safety researchers in SF..."
            className={FIELD}
          />
        </label>
        <label className="relative flex items-center lg:col-span-4">
          <Icon name="apartment" size={18} className="text-light-on-surface-variant absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            maxLength={200}
            aria-label="Company or domain"
            placeholder="Company or domain (optional)"
            className={FIELD}
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="lg:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-on-primary-container transition-colors duration-state-change disabled:opacity-60"
        >
          <Icon name={loading ? "progress_activity" : "search"} size={17} className={loading ? "animate-spin" : ""} />
          <span className="text-label-md font-label">{loading ? "Scanning…" : "Scan Web"}</span>
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-label-sm font-label text-light-on-surface-variant mr-1">Sources:</span>
        {SOURCES.map((s) => {
          const on = sources.includes(s.id)
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              aria-disabled={s.disabled || undefined}
              title={s.note}
              onClick={() => toggle(s)}
              className={cx(
                "inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border",
                on
                  ? "border-lavender-border text-light-primary"
                  : "border-light-outline-variant text-light-on-surface-variant hover:border-lavender-border",
                s.disabled && "opacity-60"
              )}
            >
              <span className="text-label-sm font-label">{s.label}</span>
            </button>
          )
        })}
      </div>
      {hint && <p className="text-body-sm font-body text-light-on-surface-variant -mt-2">{hint}</p>}

      {loading && (
        <p className="text-body-sm font-body text-light-on-surface-variant">
          Searching the public web. This usually takes 20 to 60 seconds.
        </p>
      )}
      {error && <p className="text-body-sm font-body text-light-error">{error}</p>}

      {result && (
        <div className="pt-3 border-t border-lavender-border flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-label-md font-label text-light-primary">
              {result.people.length
                ? `Found ${result.people.length} matching ${result.people.length === 1 ? "person" : "people"} from public web sources`
                : "No one found with a source we could verify. Try a broader description."}
            </span>
            <button
              type="button"
              onClick={() => setResult(null)}
              className="text-label-sm font-label text-light-on-surface-variant hover:text-light-on-surface"
            >
              Clear Results
            </button>
          </div>
          {result.people.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {result.people.map((p) => {
                const key = p.sourceUrl + p.name
                const state = added[key]
                return (
                  <div
                    key={key}
                    className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className="text-title-sm font-title text-light-on-surface truncate">{p.name}</span>
                          <span className="text-body-sm font-body text-light-on-surface-variant truncate">
                            {[p.role, p.company].filter(Boolean).join(" • ")}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(state)}
                          onClick={() => add(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-lavender-soft border border-lavender-border text-light-primary hover:bg-light-primary-container transition-colors duration-state-change shrink-0 disabled:opacity-70"
                        >
                          <Icon name={state === "added" ? "check" : "person_add"} size={15} />
                          <span className="text-label-sm font-label">
                            {state === "added" ? "Added" : state === "saving" ? "Adding…" : "Add To Network"}
                          </span>
                        </button>
                      </div>
                      <a
                        href={p.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-mono-sm text-light-primary truncate hover:underline"
                      >
                        {sourceLabel(p.sourceUrl, p.sourceTitle)}
                      </a>
                      {p.why && <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">{p.why}</p>}
                      {p.suggestedOpener && (
                        <p className="text-body-sm font-body text-light-on-surface-variant italic text-pretty">
                          Opener: “{p.suggestedOpener}”
                        </p>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          {result.note && <p className="text-body-sm font-body text-light-on-surface-variant">{result.note}</p>}
        </div>
      )}
    </section>
  )
}
