const { normalizePipelineStatus, pipelineFromLegacyStatus, isoDateOnly } = require("./applicationPipeline")

const PIPELINE_ORDER = ["saved", "applied", "screening", "interview", "offer", "rejected", "withdrawn"]

function classifyEmailStatus(subject, snippet) {
  const text = `${subject} ${snippet}`.toLowerCase()

  if (/\b(reject|not moving forward|unfortunately|regret to inform|not selected|no longer consider)\b/.test(text)) {
    return { pipelineStatus: "rejected", note: subject.trim() }
  }
  if (/\b(offer|pleased to offer|congratulations on your offer|extend an offer)\b/.test(text)) {
    return { pipelineStatus: "offer", note: subject.trim() }
  }
  if (/\b(interview|speak with|schedule.*call|meet the team|calendar invite|onsite)\b/.test(text)) {
    return { pipelineStatus: "interview", note: subject.trim() }
  }
  if (/\b(assessment|hacker ?rank|codesignal|take[- ]home|questionnaire|complete the following|coding challenge|oa)\b/.test(text)) {
    return { pipelineStatus: "screening", note: subject.trim() }
  }
  if (/\b(thank you for applying|application received|received your application|application submitted|we received your)\b/.test(text)) {
    return { pipelineStatus: "applied", note: subject.trim() }
  }
  return null
}

function canAdvancePipeline(from, to) {
  if (to === "rejected" || to === "withdrawn") return true
  const a = PIPELINE_ORDER.indexOf(from)
  const b = PIPELINE_ORDER.indexOf(to)
  if (a < 0 || b < 0) return true
  return b >= a
}

function tokenizeCompany(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2)
}

function matchScore(app, email) {
  const blob = `${email.subject} ${email.snippet} ${email.from}`.toLowerCase()
  let score = 0
  const company = (app.company || "").toLowerCase()
  const role = (app.role || "").toLowerCase()

  if (company && blob.includes(company)) score += 12
  else {
    for (const tok of tokenizeCompany(app.company)) {
      if (tok.length > 3 && blob.includes(tok)) score += 4
    }
  }

  if (role) {
    if (blob.includes(role)) score += 8
    else {
      const first = role.split(/\s+/)[0]
      if (first.length > 3 && blob.includes(first)) score += 3
    }
  }

  try {
    const host = new URL(app.portalUrl || app.url || "").hostname.replace(/^www\./, "")
    const brand = host.split(".")[0]
    if (brand.length > 3 && blob.includes(brand)) score += 4
  } catch {
    /* no url */
  }

  return score
}

const GENERIC_FROM_BRANDS = new Set([
  "greenhouse",
  "workday",
  "myworkday",
  "lever",
  "ashby",
  "linkedin",
  "indeed",
  "handshake",
  "google",
  "mail",
  "noreply",
])

function normKey(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/** Best-effort company + role from recruiting email metadata (for new pipeline rows). */
function parseApplicationFromEmail(email) {
  const classified = classifyEmailStatus(email.subject, email.snippet)
  if (!classified) return null

  const subject = String(email.subject || "").trim()
  const snippet = String(email.snippet || "").trim()
  const from = String(email.from || "").trim()
  const blob = `${subject} ${snippet} ${from}`

  let company = ""
  let role = ""

  const atCo = blob.match(/\bat\s+([A-Za-z0-9][A-Za-z0-9&.'\- ]{1,56})(?:\s|$|[.,!;])/i)
  if (atCo) company = atCo[1].trim().replace(/\s+/g, " ")

  const forRole =
    subject.match(/(?:application|applied|position|candidacy)[\s:]+(?:for|to)\s+(.+?)(?:\s+at\s+|\s*[-–|(]|$)/i) ||
    subject.match(/^thank you for applying(?:\s+to)?\s+(.+?)(?:\s+at\s+|\s*[-–|(]|$)/i)
  if (forRole) role = forRole[1].trim().replace(/\s+/g, " ").slice(0, 120)

  if (!company) {
    const mail = from.match(/@([a-z0-9-]+)\./i)
    if (mail && !GENERIC_FROM_BRANDS.has(mail[1].toLowerCase())) {
      const brand = mail[1]
      company = brand.charAt(0).toUpperCase() + brand.slice(1).replace(/-/g, " ")
    }
  }

  if (!company && from) {
    const name = from.replace(/<[^>]+>/, "").trim()
    const recruiting = name.match(/^(.+?)\s+(recruiting|talent|hr|careers|university|campus)/i)
    if (recruiting) company = recruiting[1].trim()
  }

  if (!role) {
    const cleanSubject = subject.replace(/^(re:|fwd:)\s*/i, "").trim()
    if (cleanSubject.length > 8 && cleanSubject.length < 100) role = cleanSubject
  }

  if (!company && !role) return null

  return {
    kind: "import",
    messageId: email.id,
    company: company.slice(0, 80),
    role: (role || "Role from email").slice(0, 120),
    pipelineStatus: classified.pipelineStatus,
    statusNote: classified.note || subject,
    subject,
  }
}

function pickMatch(applications, email) {
  let best = null
  let bestScore = 0
  for (const app of applications) {
    const score = matchScore(app, email)
    if (score > bestScore) {
      bestScore = score
      best = app
    }
  }
  if (!best || bestScore < 8) return null
  return { application: best, score: bestScore }
}

/**
 * Scan Gmail metadata and return patches (does not write).
 */
function planEmailSync(applications, messages) {
  const updates = []
  const unmatched = []

  for (const email of messages) {
    const classified = classifyEmailStatus(email.subject, email.snippet)
    if (!classified) continue

    const match = pickMatch(applications, email)
    if (!match) {
      const parsed = parseApplicationFromEmail(email)
      if (parsed) unmatched.push(parsed)
      else unmatched.push({ messageId: email.id, subject: email.subject, ...classified })
      continue
    }

    const app = match.application
    const prevPipeline = app.pipelineStatus
      ? normalizePipelineStatus(app.pipelineStatus)
      : pipelineFromLegacyStatus(app.status)

    if (app.lastEmailSyncId === email.id) continue
    if (!canAdvancePipeline(prevPipeline, classified.pipelineStatus)) continue

    const patch = {
      applicationId: app.id,
      messageId: email.id,
      subject: email.subject,
      previousPipeline: prevPipeline,
      pipelineStatus: classified.pipelineStatus,
      statusNote: classified.note,
      markPortalChecked: true,
      lastEmailSyncId: email.id,
      lastEmailSyncAt: new Date().toISOString(),
    }

    if (classified.pipelineStatus !== "saved") {
      patch.status = "completed"
    }

    updates.push(patch)

    // So multiple emails in one batch don't double-match the same stale row
    app.pipelineStatus = classified.pipelineStatus
    app.lastEmailSyncId = email.id
  }

  return { updates, unmatched, scanned: messages.length }
}

/** Suggest new applications from unmatched recruiting mail (skip if already tied to a saved row). */
function proposedImportsFromUnmatched(applications, unmatched) {
  const apps = applications || []
  const out = []
  const seenMsg = new Set()
  for (const row of unmatched || []) {
    if (!row?.messageId || seenMsg.has(row.messageId)) continue
    if (apps.some((a) => a.lastEmailSyncId === row.messageId)) continue
    const company = row.company || ""
    const role = row.role || ""
    if (company && role) {
      const dup = apps.some(
        (a) => normKey(a.company) === normKey(company) && normKey(a.role) === normKey(role)
      )
      if (dup) continue
    } else if (!company && !role && !row.subject) {
      continue
    }
    seenMsg.add(row.messageId)
    out.push({
      kind: "import",
      messageId: row.messageId,
      company,
      role: role || "Role from email",
      pipelineStatus: row.pipelineStatus || "applied",
      statusNote: row.statusNote || row.note || row.subject || "",
      subject: row.subject || "",
    })
  }
  return out
}

module.exports = {
  classifyEmailStatus,
  planEmailSync,
  proposedImportsFromUnmatched,
  parseApplicationFromEmail,
  canAdvancePipeline,
  isoDateOnly,
}