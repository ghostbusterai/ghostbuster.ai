import React, { useEffect, useState } from "react"
import { api } from "../api"
import { Icon, Button } from "./ui"

const MAX_ROWS = 500

/** RFC 4180-ish CSV parser: quoted fields, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(text) {
  const rows = []
  let row = []
  let field = ""
  let inQuotes = false
  const src = String(text || "").replace(/^﻿/, "")
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += ch
    } else if (ch === '"') inQuotes = true
    else if (ch === ",") {
      row.push(field)
      field = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++
      row.push(field)
      rows.push(row)
      row = []
      field = ""
    } else field += ch
  }
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => String(c).trim()))
}

const HEADER_ALIASES = {
  name: ["name", "full name", "fullname", "contact name", "display name"],
  firstName: ["first name", "firstname", "given name"],
  lastName: ["last name", "lastname", "surname", "family name"],
  email: ["email", "email address", "e-mail", "e-mail address", "e-mail 1 - value", "email 1 - value", "primary email"],
  company: ["company", "organization", "organization name", "organization 1 - name", "employer", "company name"],
  role: ["title", "role", "position", "job title", "organization 1 - title", "occupation"],
  phone: ["phone", "phone number", "mobile", "phone 1 - value", "mobile phone"],
  linkedin: ["linkedin", "linkedin url", "url", "profile url", "linkedin profile"],
  location: ["location", "city", "address", "address 1 - formatted"],
  tags: ["tags", "labels", "group membership"],
  notes: ["notes", "note", "description", "comments"],
}

/** Maps header names to field keys. LinkedIn exports start with a few lines of notes before the header row. */
function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const map = {}
    rows[i].forEach((h, idx) => {
      const k = String(h).trim().toLowerCase()
      for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
        if (aliases.includes(k) && map[field] === undefined) map[field] = idx
      }
    })
    if (map.name !== undefined || map.firstName !== undefined || map.lastName !== undefined) return { index: i, map }
  }
  return null
}

export function rowsToContacts(rows) {
  const header = findHeader(rows)
  if (!header) return { contacts: [], error: "Couldn't find a name column. Add a header row with Name (or First Name and Last Name)." }
  const { map, index } = header
  const get = (r, k) => (map[k] === undefined ? "" : String(r[map[k]] ?? "").trim())
  const contacts = []
  for (const r of rows.slice(index + 1)) {
    const name = get(r, "name") || [get(r, "firstName"), get(r, "lastName")].filter(Boolean).join(" ")
    if (!name) continue
    const tags = get(r, "tags")
      .split(/[,;]|:::/)
      .map((t) => t.replace(/^\*\s*/, "").trim())
      .filter((t) => t && !/^(my ?contacts|starred)$/i.test(t))
    contacts.push({
      name,
      email: get(r, "email"),
      company: get(r, "company"),
      role: get(r, "role"),
      phone: get(r, "phone"),
      linkedin: get(r, "linkedin"),
      location: get(r, "location"),
      tags,
      notes: get(r, "notes"),
    })
  }
  return { contacts, error: contacts.length ? "" : "No rows with a name were found in this file." }
}

export default function ImportContactsModal({ onClose, onImported }) {
  const [fileName, setFileName] = useState("")
  const [parsed, setParsed] = useState([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onClose])

  async function pick(e) {
    const file = e.target.files?.[0]
    setResult(null)
    setError("")
    setParsed([])
    if (!file) return
    setFileName(file.name)
    try {
      const text = await file.text()
      const { contacts, error: err } = rowsToContacts(parseCsv(text))
      if (err) setError(err)
      else if (contacts.length > MAX_ROWS) setError(`This file has ${contacts.length} contacts. Import up to ${MAX_ROWS} at a time.`)
      setParsed(contacts)
    } catch {
      setError("Couldn't read this file.")
    }
  }

  async function doImport() {
    if (!parsed.length || busy) return
    setBusy(true)
    setError("")
    try {
      const out = await api.importContacts(parsed.slice(0, MAX_ROWS))
      setResult(out)
      if (out?.created) onImported?.()
    } catch (err) {
      setError(err.message || "Import failed.")
    } finally {
      setBusy(false)
    }
  }

  const tooMany = parsed.length > MAX_ROWS

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-light-on-surface/30" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="import-heading" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg bg-light-surface-container-lowest border border-light-outline-variant shadow-lg p-6 flex flex-col gap-5">
        <header className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded bg-lavender-soft border border-lavender-border text-light-primary flex items-center justify-center shrink-0">
              <Icon name="upload_file" size={19} />
            </span>
            <div className="flex flex-col">
              <h2 id="import-heading" className="font-headline text-headline-sm text-light-on-surface">Import Contacts</h2>
              <p className="text-body-sm font-body text-light-on-surface-variant">
                Upload a CSV from Google Contacts, LinkedIn connections, or any spreadsheet with a name column.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="p-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low">
            <Icon name="close" size={20} />
          </button>
        </header>

        <label className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-lavender-border bg-lavender-soft/40 p-6 cursor-pointer hover:bg-lavender-soft/70 transition-colors duration-state-change">
          <Icon name="csv" size={24} className="text-light-primary" />
          <span className="text-label-lg font-label text-light-on-surface">{fileName || "Choose A .csv File"}</span>
          <span className="text-body-sm font-body text-light-on-surface-variant">Columns like Name, Email, Company, Title, Phone, LinkedIn, Location, Tags, Notes</span>
          <input type="file" accept=".csv,text/csv" onChange={pick} className="sr-only" />
        </label>

        {parsed.length > 0 && (
          <section aria-label="Preview" className="flex flex-col gap-2">
            <p className="text-body-sm font-body text-light-on-surface tabular-nums">
              {parsed.length} {parsed.length === 1 ? "contact" : "contacts"} found. Showing the first {Math.min(5, parsed.length)}.
            </p>
            <div className="overflow-x-auto rounded border border-light-outline-variant">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-surface-container-low/60 border-b border-light-outline-variant">
                    {["Name", "Email", "Company", "Title"].map((h) => (
                      <th key={h} scope="col" className="py-2 px-3 text-label-md font-label text-light-on-surface-variant">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant">
                  {parsed.slice(0, 5).map((c, i) => (
                    <tr key={i}>
                      <td className="py-2 px-3 text-body-sm font-body text-light-on-surface">{c.name}</td>
                      <td className="py-2 px-3 font-mono text-mono-sm text-light-on-surface-variant">{c.email}</td>
                      <td className="py-2 px-3 text-body-sm font-body text-light-on-surface-variant">{c.company}</td>
                      <td className="py-2 px-3 text-body-sm font-body text-light-on-surface-variant">{c.role}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-body-sm font-body text-light-on-surface-variant">People already in your network (same email, or same name and company) are skipped.</p>
          </section>
        )}

        {error && (
          <div role="alert" className="rounded border border-light-error/40 bg-light-error-container px-3 py-2 text-body-sm font-body text-light-error">
            {error}
          </div>
        )}
        {result && (
          <div role="status" className="rounded border border-lavender-border bg-lavender-soft px-3 py-2 text-body-sm font-body text-light-on-surface">
            Imported {result.created}, skipped {result.skipped} {result.skipped === 1 ? "duplicate" : "duplicates"}
            {result.invalid ? `, ${result.invalid} without a name` : ""}.
          </div>
        )}

        <footer className="flex justify-end gap-2">
          <Button variant="tertiary" onClick={onClose} disabled={busy}>
            {result ? "Done" : "Cancel"}
          </Button>
          {!result && (
            <Button variant="primary" icon="upload" onClick={doImport} disabled={!parsed.length || busy || tooMany}>
              {busy ? "Importing..." : `Import ${parsed.length || ""}`.trim()}
            </Button>
          )}
        </footer>
      </div>
    </div>
  )
}
