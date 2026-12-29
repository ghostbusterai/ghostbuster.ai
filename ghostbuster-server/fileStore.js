const { profileFields, profileFieldUpdates } = require("./contactFields")
const { capitalizeName } = require("./nameCase")
const { read, write } = require("./store")
const { suggestResumeBucket } = require("./resumeBucketMatch")
const { sanitizeAutofill, fillStatus, fillQuestions } = require("./autofill")
const { sanitizeApplicationKits, sanitizeAppMaterials } = require("./applicationMaterials")
const { normalizePipelineStatus, pipelineFromLegacyStatus, isoDateOnly } = require("./applicationPipeline")

/** Single-tenant JSON file store (no user id). */

function resolveResumeBucketId(data, body, prev = null) {
  const buckets = data.resumeBuckets || []
  if (body.resumeBucketId !== undefined) {
    if (body.resumeBucketId === null || body.resumeBucketId === "") return null
    const id = Number(body.resumeBucketId)
    return Number.isFinite(id) && buckets.some((b) => b.id === id) ? id : null
  }

  const role = body.role !== undefined ? String(body.role ?? "") : String(prev?.role ?? "")
  const roleChanged =
    prev && body.role !== undefined && String(body.role ?? "") !== String(prev.role ?? "")
  if (prev && !roleChanged && prev.resumeBucketId != null) return prev.resumeBucketId

  const suggested = suggestResumeBucket(role, buckets)
  return suggested?.id ?? null
}

function findResumeBucket(data, id) {
  const bid = Number(id)
  if (!Number.isFinite(bid)) return null
  return (data.resumeBuckets || []).find((b) => b.id === bid) || null
}

function ensureBucketVersions(bucket) {
  if (!Array.isArray(bucket.versions)) bucket.versions = []
}

function archiveCurrentBucketResume(bucket) {
  if (!bucket?.text || !String(bucket.text).trim()) return
  ensureBucketVersions(bucket)
  bucket.versions.push({
    id: Date.now(),
    text: bucket.text.trim(),
    fileName: typeof bucket.fileName === "string" ? bucket.fileName : "",
    uploadedAt: typeof bucket.uploadedAt === "string" ? bucket.uploadedAt : new Date().toISOString(),
    archivedAt: new Date().toISOString(),
  })
}

function findResumeVersion(bucket, versionId) {
  const vid = Number(versionId)
  if (!Number.isFinite(vid)) return null
  ensureBucketVersions(bucket)
  return bucket.versions.find((v) => v.id === vid) || null
}

exports.getContacts = async () => {
  const data = read()
  return { contacts: data.contacts || [] }
}

exports.createContact = async (_userId, body) => {
  const { name, email, phone, company, role, notes, lastContacted, linkedin, website } = body || {}
  const data = read()
  if (!Array.isArray(data.resumeBuckets)) data.resumeBuckets = []
  const resumeBucketId = resolveResumeBucketId(data, body)
  const contact = {
    id: Date.now(),
    name: capitalizeName(name.trim()),
    email: email ?? "",
    phone: phone ?? "",
    company: company ?? "",
    role: role ?? "",
    notes: notes ?? "",
    lastContacted: lastContacted ?? "",
    linkedin: linkedin ?? "",
    website: website ?? "",
    ...profileFields(body),
    resumeBucketId,
    pinned: Boolean(body.pinned),
  }
  data.contacts.push(contact)
  write(data)
  return { contact }
}

exports.updateContact = async (_userId, id, body) => {
  const data = read()
  const idx = data.contacts.findIndex((c) => c.id === id)
  if (idx === -1) return null
  const prev = data.contacts[idx]
  const resumeBucketId = resolveResumeBucketId(data, body, prev)
  data.contacts[idx] = {
    ...prev,
    name: typeof body.name === "string" ? capitalizeName(body.name.trim()) : prev.name,
    email: body.email !== undefined ? body.email : prev.email,
    phone: body.phone !== undefined ? body.phone : prev.phone,
    company: body.company !== undefined ? body.company : prev.company,
    role: body.role !== undefined ? body.role : prev.role,
    notes: body.notes !== undefined ? body.notes : prev.notes,
    lastContacted: body.lastContacted !== undefined ? body.lastContacted : prev.lastContacted,
    linkedin: body.linkedin !== undefined ? body.linkedin : (prev.linkedin ?? ""),
    website: body.website !== undefined ? body.website : (prev.website ?? ""),
    ...profileFieldUpdates(body),
    resumeBucketId,
    pinned: body.pinned !== undefined ? Boolean(body.pinned) : Boolean(prev.pinned),
  }
  if (!data.contacts[idx].name) return null
  write(data)
  return { contact: data.contacts[idx] }
}

exports.deleteContact = async (_userId, id) => {
  const data = read()
  const before = data.contacts.length
  data.contacts = data.contacts.filter((c) => c.id !== id)
  if (data.contacts.length === before) return false
  if (!Array.isArray(data.outreachLogs)) data.outreachLogs = []
  data.outreachLogs = data.outreachLogs.filter((log) => log.contactId !== id)
  write(data)
  return true
}

const normPriority = (p) => (["high", "medium", "low"].includes(p) ? p : "")

exports.getReminders = async () => {
  const { reminders } = read()
  return { reminders }
}

exports.createReminder = async (_userId, body) => {
  const { contactName, reason, dueDate, done, customReason, gmailThreadId, gmailKey, priority, waitingOn } = body || {}
  const data = read()
  const reminder = {
    id: Date.now(),
    contactName: contactName.trim(),
    reason: reason ?? "",
    dueDate: dueDate ?? "",
    done: Boolean(done),
    customReason: customReason ?? "",
    googleEventId: "",
    priority: normPriority(priority),
    waitingOn: Boolean(waitingOn),
    ...(gmailKey ? { gmailThreadId: String(gmailThreadId || ""), gmailKey: String(gmailKey) } : {}),
  }
  data.reminders.push(reminder)
  write(data)
  return { reminder }
}

exports.patchReminder = async (_userId, id, body) => {
  const data = read()
  const idx = data.reminders.findIndex((r) => r.id === id)
  if (idx === -1) return null
  const prev = data.reminders[idx]
  data.reminders[idx] = {
    ...prev,
    contactName: body.contactName !== undefined ? String(body.contactName).trim() : prev.contactName,
    reason: body.reason !== undefined ? body.reason : prev.reason,
    dueDate: body.dueDate !== undefined ? body.dueDate : prev.dueDate,
    done: body.done !== undefined ? Boolean(body.done) : prev.done,
    customReason: body.customReason !== undefined ? body.customReason : prev.customReason,
    priority: body.priority !== undefined ? normPriority(body.priority) : prev.priority ?? "",
    waitingOn: body.waitingOn !== undefined ? Boolean(body.waitingOn) : prev.waitingOn,
  }
  write(data)
  return { reminder: data.reminders[idx] }
}

exports.deleteReminder = async (_userId, id) => {
  const data = read()
  const before = data.reminders.length
  data.reminders = data.reminders.filter((r) => r.id !== id)
  if (data.reminders.length === before) return false
  write(data)
  return true
}

function applicationStatus(value, fallback = "todo") {
  const s = String(value || fallback).toLowerCase()
  return s === "completed" ? "completed" : "todo"
}

exports.getApplications = async () => {
  const data = read()
  return { applications: data.applications || [] }
}

exports.createApplication = async (_userId, body) => {
  const now = new Date().toISOString()
  const status = applicationStatus(body?.status)
  const application = {
    id: Date.now(),
    company: typeof body?.company === "string" ? body.company.trim() : "",
    role: typeof body?.role === "string" ? body.role.trim() : "",
    url: typeof body?.url === "string" ? body.url.trim() : "",
    notes: typeof body?.notes === "string" ? body.notes.trim() : "",
    status,
    source: ["ai", "search", "gmail"].includes(body?.source) ? body.source : "manual",
    createdAt: now,
    completedAt: status === "completed" ? now : "",
    fillStatus: "",
    fillQuestions: [],
    fillUpdatedAt: "",
    pipelineStatus: normalizePipelineStatus(
      body?.pipelineStatus,
      pipelineFromLegacyStatus(status)
    ),
    portalUrl: typeof body?.portalUrl === "string" ? body.portalUrl.trim() : "",
    statusNote: typeof body?.statusNote === "string" ? body.statusNote.trim() : "",
    lastPortalCheck: typeof body?.lastPortalCheck === "string" ? body.lastPortalCheck.trim() : "",
    kitId: typeof body?.kitId === "string" ? body.kitId.trim().slice(0, 64) : "",
    coverLetter: typeof body?.coverLetter === "string" ? body.coverLetter.trim().slice(0, 12000) : "",
    writtenAnswers: [],
  }
  const extra = sanitizeAppMaterials(body)
  if (extra.kitId !== undefined) application.kitId = extra.kitId
  if (extra.coverLetter !== undefined) application.coverLetter = extra.coverLetter
  if (extra.writtenAnswers?.length) application.writtenAnswers = extra.writtenAnswers
  if (!application.portalUrl && application.url) application.portalUrl = application.url
  if (!application.company && !application.role && !application.url) {
    throw new Error("empty")
  }
  const data = read()
  if (!Array.isArray(data.applications)) data.applications = []
  data.applications.unshift(application)
  write(data)
  return { application }
}

exports.patchApplication = async (_userId, id, body) => {
  const data = read()
  if (!Array.isArray(data.applications)) data.applications = []
  const idx = data.applications.findIndex((a) => a.id === id)
  if (idx === -1) return null
  const prev = data.applications[idx]
  const status =
    body?.status !== undefined ? applicationStatus(body.status, prev.status) : applicationStatus(prev.status)
  data.applications[idx] = {
    ...prev,
    company: body.company !== undefined ? String(body.company).trim() : prev.company,
    role: body.role !== undefined ? String(body.role).trim() : prev.role,
    url: body.url !== undefined ? String(body.url).trim() : prev.url,
    notes: body.notes !== undefined ? String(body.notes).trim() : prev.notes,
    status,
    completedAt:
      status === "completed" ? prev.completedAt || new Date().toISOString() : "",
  }
  if (body.pipelineStatus !== undefined) {
    data.applications[idx].pipelineStatus = normalizePipelineStatus(
      body.pipelineStatus,
      pipelineFromLegacyStatus(status)
    )
  } else if (status === "completed" && !prev.pipelineStatus && prev.status !== "completed") {
    data.applications[idx].pipelineStatus = "applied"
  } else if (!data.applications[idx].pipelineStatus) {
    data.applications[idx].pipelineStatus = pipelineFromLegacyStatus(status)
  }
  if (body.portalUrl !== undefined) {
    data.applications[idx].portalUrl = String(body.portalUrl).trim()
  }
  if (body.statusNote !== undefined) {
    data.applications[idx].statusNote = String(body.statusNote).trim()
  }
  if (body.lastPortalCheck !== undefined) {
    data.applications[idx].lastPortalCheck = String(body.lastPortalCheck).trim()
  }
  if (body.markPortalChecked) {
    data.applications[idx].lastPortalCheck = isoDateOnly()
  }
  if (body.lastEmailSyncId !== undefined) {
    data.applications[idx].lastEmailSyncId = String(body.lastEmailSyncId)
  }
  if (body.lastEmailSyncAt !== undefined) {
    data.applications[idx].lastEmailSyncAt = String(body.lastEmailSyncAt)
  }
  if (body.portalSyncAt !== undefined) {
    data.applications[idx].portalSyncAt = String(body.portalSyncAt)
  }
  if (body.fillStatus !== undefined) {
    data.applications[idx].fillStatus = fillStatus(body.fillStatus, prev.fillStatus || "")
    data.applications[idx].fillUpdatedAt = new Date().toISOString()
  }
  if (body.fillQuestions !== undefined) {
    data.applications[idx].fillQuestions = fillQuestions(body.fillQuestions)
  }
  const materials = sanitizeAppMaterials(body)
  if (materials.kitId !== undefined) data.applications[idx].kitId = materials.kitId
  if (materials.coverLetter !== undefined) data.applications[idx].coverLetter = materials.coverLetter
  if (materials.writtenAnswers !== undefined) data.applications[idx].writtenAnswers = materials.writtenAnswers
  write(data)
  return { application: data.applications[idx] }
}

exports.deleteApplication = async (_userId, id) => {
  const data = read()
  if (!Array.isArray(data.applications)) data.applications = []
  const before = data.applications.length
  data.applications = data.applications.filter((a) => a.id !== id)
  if (data.applications.length === before) return false
  write(data)
  return true
}

exports.getGoogleCalendarStatus = async () => {
  const data = read()
  const g = data.googleCalendar
  return {
    connected: Boolean(g?.refreshToken),
    connectedAt: g?.connectedAt || "",
  }
}

exports.saveGoogleCalendarTokens = async (_userId, tokens) => {
  const data = read()
  const refreshToken = tokens?.refresh_token || data.googleCalendar?.refreshToken
  if (!refreshToken) throw new Error("missing_refresh_token")
  data.googleCalendar = {
    refreshToken,
    connectedAt: new Date().toISOString(),
  }
  write(data)
  return { connected: true, connectedAt: data.googleCalendar.connectedAt }
}

exports.clearGoogleCalendar = async () => {
  const data = read()
  if (!data.googleCalendar) return false
  data.googleCalendar = null
  write(data)
  return true
}

exports.getGmailScan = async () => read().googleCalendar?.gmailScan || null

exports.setGmailScan = async (_userId, patch) => {
  const data = read()
  if (!data.googleCalendar) return null
  data.googleCalendar.gmailScan = patch ? { ...(data.googleCalendar.gmailScan || {}), ...patch } : null
  write(data)
  return data.googleCalendar.gmailScan
}

exports.gmailReminderKeys = async () => read().reminders.filter((r) => r.gmailKey)

exports.getGoogleRefreshToken = async () => {
  const data = read()
  return data.googleCalendar?.refreshToken || null
}

exports.setReminderGoogleEventId = async (_userId, id, googleEventId) => {
  const data = read()
  const idx = data.reminders.findIndex((r) => r.id === id)
  if (idx === -1) return null
  data.reminders[idx] = {
    ...data.reminders[idx],
    googleEventId: typeof googleEventId === "string" ? googleEventId : "",
  }
  write(data)
  return { reminder: data.reminders[idx] }
}

exports.createScheduledEmail = async (_userId, body) => {
  const { to, subject, body: emailBody, sendAt, contactName } = body || {}
  const when = typeof sendAt === "string" ? sendAt.trim() : ""
  const recipient = typeof to === "string" ? to.trim() : ""
  if (!recipient) throw new Error("recipient")
  if (!when) throw new Error("sendAt")
  const sendMs = new Date(when).getTime()
  if (Number.isNaN(sendMs) || sendMs <= Date.now()) throw new Error("future")

  const data = read()
  if (!Array.isArray(data.scheduledEmails)) data.scheduledEmails = []
  const item = {
    id: Date.now(),
    to: recipient,
    subject: typeof subject === "string" ? subject.trim() : "",
    body: typeof emailBody === "string" ? emailBody : "",
    sendAt: when,
    contactName: typeof contactName === "string" ? contactName.trim() : "",
    status: "pending",
    createdAt: new Date().toISOString(),
    sentAt: "",
    error: "",
  }
  data.scheduledEmails.push(item)
  write(data)
  return { scheduled: item }
}

exports.getDueScheduledEmails = async () => {
  const data = read()
  const list = Array.isArray(data.scheduledEmails) ? data.scheduledEmails : []
  const now = Date.now()
  const refreshToken = await exports.getGoogleRefreshToken()
  return list
    .filter((item) => {
      if (item.status !== "pending") return false
      const t = new Date(item.sendAt).getTime()
      return !Number.isNaN(t) && t <= now
    })
    .map((item) => ({ ...item, userId: "legacy", refreshToken }))
}

exports.markScheduledEmailSent = async (_userId, id, messageId) => {
  const data = read()
  const idx = (data.scheduledEmails || []).findIndex((e) => e.id === id)
  if (idx === -1) return false
  data.scheduledEmails[idx] = {
    ...data.scheduledEmails[idx],
    status: "sent",
    sentAt: new Date().toISOString(),
    messageId: typeof messageId === "string" ? messageId : "",
    error: "",
  }
  write(data)
  return true
}

exports.markScheduledEmailFailed = async (_userId, id, errorMessage) => {
  const data = read()
  const idx = (data.scheduledEmails || []).findIndex((e) => e.id === id)
  if (idx === -1) return false
  data.scheduledEmails[idx] = {
    ...data.scheduledEmails[idx],
    status: "failed",
    error: typeof errorMessage === "string" ? errorMessage : "Send failed",
  }
  write(data)
  return true
}

exports.getProfile = async () => {
  const data = read()
  const p = data.profile || {}
  return {
    profile: {
      name: typeof p.name === "string" ? p.name : "",
      currentRole: typeof p.currentRole === "string" ? p.currentRole : "",
      careerGoals: typeof p.careerGoals === "string" ? p.careerGoals : "",
      lastResumeUpdate: typeof p.lastResumeUpdate === "string" ? p.lastResumeUpdate : "",
      hideGettingStarted: Boolean(p.hideGettingStarted),
      autofill: sanitizeAutofill(p.autofill),
      applicationSync:
        p.applicationSync && typeof p.applicationSync === "object" ? p.applicationSync : {},
      applicationKits: sanitizeApplicationKits(p.applicationKits),
    },
  }
}

exports.patchProfile = async (_userId, body) => {
  const data = read()
  if (!data.profile) data.profile = { name: "", careerGoals: "", lastResumeUpdate: "", hideGettingStarted: false }
  if (body.name !== undefined) {
    data.profile.name = typeof body.name === "string" ? capitalizeName(body.name.trim()) : ""
  }
  if (body.currentRole !== undefined) {
    data.profile.currentRole = typeof body.currentRole === "string" ? body.currentRole.trim().slice(0, 100) : ""
  }
  if (body.careerGoals !== undefined) {
    data.profile.careerGoals = typeof body.careerGoals === "string" ? body.careerGoals : ""
  }
  if (body.lastResumeUpdate !== undefined) {
    data.profile.lastResumeUpdate =
      typeof body.lastResumeUpdate === "string" ? body.lastResumeUpdate : ""
  }
  if (body.hideGettingStarted !== undefined) {
    data.profile.hideGettingStarted = Boolean(body.hideGettingStarted)
  }
  if (body.autofill !== undefined) {
    data.profile.autofill = sanitizeAutofill(body.autofill)
  }
  if (body.applicationSync !== undefined && typeof body.applicationSync === "object") {
    data.profile.applicationSync = {
      ...(data.profile.applicationSync && typeof data.profile.applicationSync === "object"
        ? data.profile.applicationSync
        : {}),
      ...body.applicationSync,
    }
  }
  if (body.applicationKits !== undefined) {
    data.profile.applicationKits = sanitizeApplicationKits(body.applicationKits)
  }
  write(data)
  return exports.getProfile()
}

exports.getResumeUpdates = async () => {
  const data = read()
  const list = Array.isArray(data.resumeUpdates) ? [...data.resumeUpdates] : []
  list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
  return { updates: list }
}

exports.createResumeUpdate = async (_userId, body) => {
  const { title, details, effectiveDate } = body || {}
  const bodyText = typeof details === "string" ? details : ""
  const data = read()
  const effective =
    typeof effectiveDate === "string" && effectiveDate.trim()
      ? effectiveDate.trim().slice(0, 10)
      : new Date().toISOString().slice(0, 10)
  const update = {
    id: Date.now(),
    title: title.trim(),
    details: bodyText,
    effectiveDate: effective,
    createdAt: new Date().toISOString(),
  }
  if (!Array.isArray(data.resumeUpdates)) data.resumeUpdates = []
  data.resumeUpdates.unshift(update)
  if (!data.profile) data.profile = { name: "", careerGoals: "", lastResumeUpdate: "" }
  const prev = data.profile.lastResumeUpdate || ""
  if (!prev || effective > prev) {
    data.profile.lastResumeUpdate = effective
  }
  write(data)
  return { update }
}

exports.getFullResume = async () => {
  const data = read()
  const bucket = (data.resumeBuckets || []).find((b) => typeof b.text === "string" && b.text.trim())
  if (bucket) {
    return {
      resume: {
        text: bucket.text,
        fileName: bucket.fileName || "",
        uploadedAt: bucket.uploadedAt || "",
        bucketId: bucket.id,
        bucketName: bucket.name,
      },
    }
  }
  return { resume: data.fullResume || null }
}

exports.getResumeBuckets = async () => {
  const data = read()
  return { buckets: data.resumeBuckets || [] }
}

exports.createResumeBucket = async (_userId, body) => {
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  if (!name) throw new Error("name")
  const data = read()
  if (!Array.isArray(data.resumeBuckets)) data.resumeBuckets = []
  if (data.resumeBuckets.some((b) => b.name.toLowerCase() === name.toLowerCase())) {
    throw new Error("duplicate")
  }
  const bucket = {
    id: Date.now(),
    name,
    text: "",
    fileName: "",
    uploadedAt: "",
    createdAt: new Date().toISOString(),
    versions: [],
  }
  data.resumeBuckets.push(bucket)
  write(data)
  return { bucket }
}

exports.patchResumeBucket = async (_userId, id, body) => {
  const data = read()
  const bucket = findResumeBucket(data, id)
  if (!bucket) return null
  if (typeof body?.name === "string" && body.name.trim()) {
    const nextName = body.name.trim()
    if (
      (data.resumeBuckets || []).some((b) => b.id !== bucket.id && b.name.toLowerCase() === nextName.toLowerCase())
    ) {
      throw new Error("duplicate")
    }
    bucket.name = nextName
  }
  write(data)
  return { bucket }
}

exports.deleteResumeBucket = async (_userId, id) => {
  const data = read()
  const bid = Number(id)
  const before = (data.resumeBuckets || []).length
  data.resumeBuckets = (data.resumeBuckets || []).filter((b) => b.id !== bid)
  if (data.resumeBuckets.length === before) return false
  data.contacts = (data.contacts || []).map((c) =>
    c.resumeBucketId === bid ? { ...c, resumeBucketId: null } : c
  )
  write(data)
  return true
}

exports.saveBucketResume = async (_userId, bucketId, body) => {
  const { text, fileName } = body || {}
  if (typeof text !== "string" || !text.trim()) throw new Error("empty")
  const data = read()
  const bucket = findResumeBucket(data, bucketId)
  if (!bucket) return null
  archiveCurrentBucketResume(bucket)
  bucket.text = text.trim()
  bucket.fileName = typeof fileName === "string" ? fileName.trim() : ""
  bucket.uploadedAt = new Date().toISOString()
  write(data)
  return { bucket }
}

exports.deleteBucketResume = async (_userId, bucketId) => {
  const data = read()
  const bucket = findResumeBucket(data, bucketId)
  if (!bucket || !bucket.text) return null
  archiveCurrentBucketResume(bucket)
  bucket.text = ""
  bucket.fileName = ""
  bucket.uploadedAt = ""
  write(data)
  return { bucket }
}

exports.restoreResumeVersion = async (_userId, bucketId, versionId) => {
  const data = read()
  const bucket = findResumeBucket(data, bucketId)
  if (!bucket) return null
  const version = findResumeVersion(bucket, versionId)
  if (!version) return null
  ensureBucketVersions(bucket)
  bucket.versions = bucket.versions.filter((v) => v.id !== version.id)
  archiveCurrentBucketResume(bucket)
  bucket.text = version.text
  bucket.fileName = version.fileName || ""
  bucket.uploadedAt = version.uploadedAt || new Date().toISOString()
  write(data)
  return { bucket }
}

exports.deleteResumeVersion = async (_userId, bucketId, versionId) => {
  const data = read()
  const bucket = findResumeBucket(data, bucketId)
  if (!bucket) return null
  const version = findResumeVersion(bucket, versionId)
  if (!version) return null
  ensureBucketVersions(bucket)
  bucket.versions = bucket.versions.filter((v) => v.id !== version.id)
  write(data)
  return { bucket }
}

exports.saveFullResume = async (_userId, body) => {
  const { text, fileName, bucketId } = body || {}
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("empty")
  }
  const data = read()
  if (!Array.isArray(data.resumeBuckets)) data.resumeBuckets = []
  if (bucketId != null) {
    const bucket = findResumeBucket(data, bucketId)
    if (!bucket) throw new Error("bucket")
    archiveCurrentBucketResume(bucket)
    bucket.text = text.trim()
    bucket.fileName = typeof fileName === "string" ? fileName.trim() : ""
    bucket.uploadedAt = new Date().toISOString()
    write(data)
    return {
      resume: {
        text: bucket.text,
        fileName: bucket.fileName,
        uploadedAt: bucket.uploadedAt,
        bucketId: bucket.id,
        bucketName: bucket.name,
      },
    }
  }
  if (data.resumeBuckets.length === 0) {
    data.resumeBuckets.push({
      id: Date.now(),
      name: "General",
      text: text.trim(),
      fileName: typeof fileName === "string" ? fileName.trim() : "",
      uploadedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      versions: [],
    })
  } else {
    const bucket = data.resumeBuckets[0]
    archiveCurrentBucketResume(bucket)
    bucket.text = text.trim()
    bucket.fileName = typeof fileName === "string" ? fileName.trim() : ""
    bucket.uploadedAt = new Date().toISOString()
  }
  const bucket = data.resumeBuckets[0]
  write(data)
  return {
    resume: {
      text: bucket.text,
      fileName: bucket.fileName,
      uploadedAt: bucket.uploadedAt,
      bucketId: bucket.id,
      bucketName: bucket.name,
    },
  }
}

exports.deleteFullResume = async (_userId, body) => {
  const data = read()
  if (body?.bucketId != null) {
    const bucket = findResumeBucket(data, body.bucketId)
    if (!bucket || !bucket.text) return false
    archiveCurrentBucketResume(bucket)
    bucket.text = ""
    bucket.fileName = ""
    bucket.uploadedAt = ""
    write(data)
    return true
  }
  if (!data.fullResume) {
    const first = (data.resumeBuckets || []).find((b) => b.text)
    if (!first) return false
    archiveCurrentBucketResume(first)
    first.text = ""
    first.fileName = ""
    first.uploadedAt = ""
    write(data)
    return true
  }
  data.fullResume = null
  write(data)
  return true
}

exports.deleteResumeUpdate = async (_userId, id) => {
  const data = read()
  if (!Array.isArray(data.resumeUpdates)) data.resumeUpdates = []
  const before = data.resumeUpdates.length
  data.resumeUpdates = data.resumeUpdates.filter((u) => u.id !== id)
  if (data.resumeUpdates.length === before) return false
  write(data)
  return true
}

exports.getOutreachLogs = async (_userId, contactId) => {
  const data = read()
  let logs = Array.isArray(data.outreachLogs) ? [...data.outreachLogs] : []
  if (contactId !== undefined && contactId !== null && contactId !== "") {
    const cid = Number(contactId)
    if (Number.isFinite(cid)) logs = logs.filter((l) => l.contactId === cid)
  }
  logs.sort((a, b) => new Date(b.contactedAt) - new Date(a.contactedAt))
  return { logs }
}

exports.createOutreachLog = async (_userId, body) => {
  const { contactId, contactedAt, channel, note } = body || {}
  const cid = Number(contactId)
  if (!Number.isFinite(cid)) throw new Error("contactId")
  const when = typeof contactedAt === "string" && contactedAt.trim() ? contactedAt.trim() : ""
  if (!when) throw new Error("contactedAt")
  const data = read()
  const exists = data.contacts.some((c) => c.id === cid)
  if (!exists) return null
  if (!Array.isArray(data.outreachLogs)) data.outreachLogs = []
  const log = {
    id: Date.now(),
    contactId: cid,
    contactedAt: when,
    channel: typeof channel === "string" ? channel : "",
    note: typeof note === "string" ? note : "",
  }
  data.outreachLogs.push(log)
  const cidx = data.contacts.findIndex((c) => c.id === cid)
  if (cidx !== -1) {
    const prev = data.contacts[cidx].lastContacted || ""
    const prevT = prev ? new Date(prev).getTime() : 0
    const newT = new Date(when).getTime()
    if (!Number.isNaN(newT) && newT >= prevT) {
      data.contacts[cidx] = { ...data.contacts[cidx], lastContacted: when }
    }
  }
  write(data)
  return { log }
}

exports.deleteOutreachLog = async (_userId, id) => {
  const data = read()
  if (!Array.isArray(data.outreachLogs)) data.outreachLogs = []
  const before = data.outreachLogs.length
  data.outreachLogs = data.outreachLogs.filter((l) => l.id !== id)
  if (data.outreachLogs.length === before) return false
  write(data)
  return true
}

function normalizeGhostIt(raw) {
  if (!raw || typeof raw !== "object") return null
  const id = Number(raw.id)
  if (!Number.isFinite(id)) return null
  return {
    id,
    title: typeof raw.title === "string" ? raw.title : "",
    contactName: typeof raw.contactName === "string" ? raw.contactName : "",
    status: raw.status === "recording" ? "recording" : "completed",
    startedAt: typeof raw.startedAt === "string" ? raw.startedAt : "",
    endedAt: typeof raw.endedAt === "string" ? raw.endedAt : "",
    segments: Array.isArray(raw.segments)
      ? raw.segments
          .filter((s) => s && typeof s === "object")
          .map((s) => ({
            id: Number(s.id) || Date.now(),
            speaker: typeof s.speaker === "string" ? s.speaker : "Speaker",
            text: typeof s.text === "string" ? s.text : "",
            at: typeof s.at === "string" ? s.at : "",
          }))
          .filter((s) => s.text.trim())
      : [],
    summary:
      raw.summary && typeof raw.summary === "object"
        ? {
            overview: typeof raw.summary.overview === "string" ? raw.summary.overview : "",
            keyPoints: Array.isArray(raw.summary.keyPoints)
              ? raw.summary.keyPoints.map((x) => String(x)).filter(Boolean)
              : [],
            actionItems: Array.isArray(raw.summary.actionItems)
              ? raw.summary.actionItems.map((x) => String(x)).filter(Boolean)
              : [],
            followUps: Array.isArray(raw.summary.followUps)
              ? raw.summary.followUps.map((x) => String(x)).filter(Boolean)
              : [],
          }
        : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
  }
}

exports.getGhostIts = async (_userId) => {
  const data = read()
  const list = (data.ghostIts || []).map(normalizeGhostIt).filter(Boolean)
  list.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0))
  return { ghostIts: list }
}

exports.getGhostIt = async (_userId, id) => {
  const data = read()
  const found = (data.ghostIts || []).find((g) => g.id === id)
  const ghostIt = normalizeGhostIt(found)
  return ghostIt ? { ghostIt } : null
}

exports.createGhostIt = async (_userId, body) => {
  const data = read()
  if (!Array.isArray(data.ghostIts)) data.ghostIts = []
  const now = new Date().toISOString()
  const title =
    typeof body?.title === "string" && body.title.trim()
      ? body.title.trim()
      : `Meeting ${new Date().toLocaleString()}`
  const ghostIt = {
    id: Date.now(),
    title,
    contactName: typeof body?.contactName === "string" ? body.contactName.trim() : "",
    status: "recording",
    startedAt: now,
    endedAt: "",
    segments: [],
    summary: null,
    createdAt: now,
    updatedAt: now,
  }
  data.ghostIts.unshift(ghostIt)
  write(data)
  return { ghostIt }
}

exports.patchGhostIt = async (_userId, id, body) => {
  const data = read()
  if (!Array.isArray(data.ghostIts)) data.ghostIts = []
  const idx = data.ghostIts.findIndex((g) => g.id === id)
  if (idx === -1) return null
  const prev = normalizeGhostIt(data.ghostIts[idx])
  const next = {
    ...prev,
    title: typeof body?.title === "string" && body.title.trim() ? body.title.trim() : prev.title,
    contactName:
      body?.contactName !== undefined
        ? typeof body.contactName === "string"
          ? body.contactName.trim()
          : prev.contactName
        : prev.contactName,
    status: body?.status === "recording" || body?.status === "completed" ? body.status : prev.status,
    endedAt: typeof body?.endedAt === "string" ? body.endedAt : prev.endedAt,
    segments: Array.isArray(body?.segments)
      ? body.segments
          .filter((s) => s && typeof s === "object" && typeof s.text === "string" && s.text.trim())
          .map((s) => ({
            id: Number(s.id) || Date.now() + Math.floor(Math.random() * 1000),
            speaker: typeof s.speaker === "string" && s.speaker.trim() ? s.speaker.trim() : "Speaker",
            text: s.text.trim(),
            at: typeof s.at === "string" ? s.at : new Date().toISOString(),
          }))
      : prev.segments,
    summary:
      body?.summary === null
        ? null
        : body?.summary && typeof body.summary === "object"
          ? {
              overview: typeof body.summary.overview === "string" ? body.summary.overview : "",
              keyPoints: Array.isArray(body.summary.keyPoints)
                ? body.summary.keyPoints.map((x) => String(x)).filter(Boolean)
                : [],
              actionItems: Array.isArray(body.summary.actionItems)
                ? body.summary.actionItems.map((x) => String(x)).filter(Boolean)
                : [],
              followUps: Array.isArray(body.summary.followUps)
                ? body.summary.followUps.map((x) => String(x)).filter(Boolean)
                : [],
            }
          : prev.summary,
    updatedAt: new Date().toISOString(),
  }
  data.ghostIts[idx] = next
  write(data)
  return { ghostIt: next }
}

exports.deleteGhostIt = async (_userId, id) => {
  const data = read()
  if (!Array.isArray(data.ghostIts)) data.ghostIts = []
  const before = data.ghostIts.length
  data.ghostIts = data.ghostIts.filter((g) => g.id !== id)
  if (data.ghostIts.length === before) return false
  write(data)
  return true
}

exports.deleteAccount = async () => {
  const err = new Error("Account deletion requires Google sign-in (MongoDB mode).")
  err.code = "legacy"
  throw err
}

exports.numId = (param) => {
  const id = Number(param)
  return Number.isFinite(id) ? id : null
}

// The single-user file store keeps résumé text only; original files need MongoDB.
exports.saveResumeFile = async () => {}
exports.deleteResumeFile = async () => {}
exports.getResumeFiles = async () => []

// Gmail contact import needs MongoDB (multi-user mode); single-user file mode keeps no state.
exports.getGmailContactState = async () => []
exports.setGmailContactState = async () => {}
exports.getGmailContactSuggestions = async () => []
exports.saveGmailContactSuggestions = async () => {}
exports.takeGmailContactSuggestion = async () => null
