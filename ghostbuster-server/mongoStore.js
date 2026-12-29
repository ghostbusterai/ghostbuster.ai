const { profileFields, profileFieldUpdates } = require("./contactFields")
const { capitalizeName } = require("./nameCase")
const crypto = require("crypto")
const { ObjectId } = require("mongodb")
const { getDb } = require("./db")
const { suggestResumeBucket } = require("./resumeBucketMatch")
const { sanitizeAutofill, fillStatus, fillQuestions } = require("./autofill")
const { sanitizeApplicationKits, sanitizeAppMaterials } = require("./applicationMaterials")
const { normalizePipelineStatus, pipelineFromLegacyStatus, isoDateOnly } = require("./applicationPipeline")

function uid(userId) {
  if (!userId) throw new Error("userId required")
  return String(userId)
}

function nextNumericId() {
  return Date.now() + Math.floor(Math.random() * 1000)
}

function stripMongo(doc) {
  if (!doc) return null
  const { _id, userId, ...rest } = doc
  return rest
}

async function resolveResumeBucketId(userId, body, prev = null) {
  const buckets = await getDb().collection("resumeBuckets").find({ userId: uid(userId) }).toArray()
  if (body.resumeBucketId !== undefined) {
    if (body.resumeBucketId === null || body.resumeBucketId === "") return null
    const id = Number(body.resumeBucketId)
    return Number.isFinite(id) && buckets.some((b) => b.id === id) ? id : null
  }

  const role = body.role !== undefined ? String(body.role ?? "") : String(prev?.role ?? "")
  const roleChanged =
    prev && body.role !== undefined && String(body.role ?? "") !== String(prev.role ?? "")
  if (prev && !roleChanged && prev.resumeBucketId != null) return prev.resumeBucketId

  const suggested = suggestResumeBucket(role, buckets.map(stripMongo))
  return suggested?.id ?? null
}

async function findResumeBucket(userId, id) {
  const bid = Number(id)
  if (!Number.isFinite(bid)) return null
  return getDb().collection("resumeBuckets").findOne({ userId: uid(userId), id: bid })
}

function publicUser(doc) {
  if (!doc) return null
  return {
    id: String(doc._id),
    email: doc.email || "",
    name: doc.name || "",
    picture: doc.picture || "",
    demo: Boolean(doc.demo),
  }
}

// —— Users / auth ——

exports.findUserById = async (userId) => {
  if (!userId || !ObjectId.isValid(userId)) return null
  return getDb().collection("users").findOne({ _id: new ObjectId(userId) })
}

// —— Demo accounts (reviewers without Google sign-in; see demo.js) ——

exports.createDemoUser = async ({ ttlDays }) => {
  const now = new Date()
  const doc = {
    demo: true,
    // users.googleId has a unique index, so each demo account needs its own placeholder value.
    googleId: `demo:${crypto.randomUUID()}`,
    email: "",
    name: "Demo User",
    picture: "",
    aiCalls: 0,
    createdAt: now.toISOString(),
    demoExpiresAt: new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString(),
  }
  const { insertedId } = await getDb().collection("users").insertOne(doc)
  return { ...doc, _id: insertedId }
}

/** Counts one AI request against a demo account's cap. Always true for regular accounts. */
exports.useDemoAiCall = async (userId, limit) => {
  if (!userId || !ObjectId.isValid(userId)) return true
  const users = getDb().collection("users")
  const _id = new ObjectId(userId)
  const out = await users.updateOne({ _id, demo: true, aiCalls: { $lt: limit } }, { $inc: { aiCalls: 1 } })
  if (out.modifiedCount) return true
  return !(await users.findOne({ _id, demo: true }))
}

exports.expiredDemoUserIds = async () => {
  const users = await getDb()
    .collection("users")
    .find({ demo: true, demoExpiresAt: { $lt: new Date().toISOString() } }, { projection: { _id: 1 } })
    .toArray()
  return users.map((u) => String(u._id))
}

exports.findUserByGoogleId = async (googleId) => {
  return getDb().collection("users").findOne({ googleId: String(googleId) })
}

exports.upsertGoogleUser = async ({ googleId, email, name, picture }) => {
  const users = getDb().collection("users")
  const now = new Date().toISOString()
  const existing = await users.findOne({ googleId: String(googleId) })
  if (existing) {
    await users.updateOne(
      { _id: existing._id },
      {
        $set: {
          email: email || existing.email || "",
          name: name || existing.name || "",
          picture: picture || existing.picture || "",
          updatedAt: now,
        },
      }
    )
    return users.findOne({ _id: existing._id })
  }
  const doc = {
    googleId: String(googleId),
    email: email || "",
    name: name || "",
    picture: picture || "",
    googleRefreshToken: null,
    googleConnectedAt: "",
    createdAt: now,
    updatedAt: now,
  }
  const result = await users.insertOne(doc)
  return users.findOne({ _id: result.insertedId })
}

exports.toPublicUser = publicUser

exports.ensureProfile = async (userId, defaults = {}) => {
  const profiles = getDb().collection("profiles")
  const existing = await profiles.findOne({ userId: uid(userId) })
  if (existing) return existing
  const profile = {
    userId: uid(userId),
    name: typeof defaults.name === "string" ? defaults.name : "",
    careerGoals: "",
    lastResumeUpdate: "",
    hideGettingStarted: false,
  }
  await profiles.insertOne(profile)
  return profile
}

// —— Contacts ——

exports.getContacts = async (userId) => {
  const contacts = await getDb()
    .collection("contacts")
    .find({ userId: uid(userId) })
    .sort({ id: -1 })
    .toArray()
  return { contacts: contacts.map(stripMongo) }
}

exports.createContact = async (userId, body) => {
  const { name, email, phone, company, role, notes, lastContacted, linkedin, website, source } = body || {}
  const resumeBucketId = await resolveResumeBucketId(userId, body)
  const contact = {
    userId: uid(userId),
    id: nextNumericId(),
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
    ...(source === "gmail" ? { source: "gmail" } : {}),
  }
  await getDb().collection("contacts").insertOne(contact)
  return { contact: stripMongo(contact) }
}

exports.updateContact = async (userId, id, body) => {
  const col = getDb().collection("contacts")
  const prev = await col.findOne({ userId: uid(userId), id })
  if (!prev) return null
  const resumeBucketId = await resolveResumeBucketId(userId, body, prev)
  const next = {
    name: typeof body.name === "string" ? capitalizeName(body.name.trim()) : prev.name,
    email: body.email !== undefined ? body.email : prev.email,
    phone: body.phone !== undefined ? body.phone : prev.phone,
    company: body.company !== undefined ? body.company : prev.company,
    role: body.role !== undefined ? body.role : prev.role,
    notes: body.notes !== undefined ? body.notes : prev.notes,
    lastContacted: body.lastContacted !== undefined ? body.lastContacted : prev.lastContacted,
    linkedin: body.linkedin !== undefined ? body.linkedin : prev.linkedin ?? "",
    website: body.website !== undefined ? body.website : prev.website ?? "",
    ...profileFieldUpdates(body),
    resumeBucketId,
  }
  if (!next.name) return null
  await col.updateOne({ _id: prev._id }, { $set: next })
  return { contact: stripMongo({ ...prev, ...next }) }
}

exports.deleteContact = async (userId, id) => {
  const contact = await getDb().collection("contacts").findOneAndDelete({ userId: uid(userId), id })
  if (!contact) return false
  // Someone added from Gmail and then deleted shouldn't come back on the next scan.
  if (contact.source === "gmail" && contact.email) {
    await exports.setGmailContactState(userId, [
      { email: String(contact.email).toLowerCase(), status: "removed", updatedAt: new Date().toISOString() },
    ])
  }
  await getDb().collection("outreachLogs").deleteMany({ userId: uid(userId), contactId: id })
  return true
}

// —— Reminders ——

const normPriority = (p) => (["high", "medium", "low"].includes(p) ? p : "")

exports.getReminders = async (userId) => {
  const reminders = await getDb()
    .collection("reminders")
    .find({ userId: uid(userId) })
    .sort({ id: -1 })
    .toArray()
  return { reminders: reminders.map(stripMongo) }
}

exports.createReminder = async (userId, body) => {
  const { contactName, reason, dueDate, done, customReason, gmailThreadId, gmailKey, priority, waitingOn } = body || {}
  const reminder = {
    userId: uid(userId),
    id: nextNumericId(),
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
  await getDb().collection("reminders").insertOne(reminder)
  return { reminder: stripMongo(reminder) }
}

exports.patchReminder = async (userId, id, body) => {
  const col = getDb().collection("reminders")
  const prev = await col.findOne({ userId: uid(userId), id })
  if (!prev) return null
  const next = {
    contactName: body.contactName !== undefined ? String(body.contactName).trim() : prev.contactName,
    reason: body.reason !== undefined ? body.reason : prev.reason,
    dueDate: body.dueDate !== undefined ? body.dueDate : prev.dueDate,
    done: body.done !== undefined ? Boolean(body.done) : prev.done,
    customReason: body.customReason !== undefined ? body.customReason : prev.customReason,
    priority: body.priority !== undefined ? normPriority(body.priority) : prev.priority ?? "",
    waitingOn: body.waitingOn !== undefined ? Boolean(body.waitingOn) : prev.waitingOn,
  }
  await col.updateOne({ _id: prev._id }, { $set: next })
  return { reminder: stripMongo({ ...prev, ...next }) }
}

exports.deleteReminder = async (userId, id) => {
  const result = await getDb().collection("reminders").deleteOne({ userId: uid(userId), id })
  return result.deletedCount > 0
}

// —— Applications ——

function applicationStatus(value, fallback = "todo") {
  const s = String(value || fallback).toLowerCase()
  return s === "completed" ? "completed" : "todo"
}

exports.getApplications = async (userId) => {
  const applications = await getDb()
    .collection("applications")
    .find({ userId: uid(userId) })
    .sort({ id: -1 })
    .toArray()
  return { applications: applications.map(stripMongo) }
}

exports.createApplication = async (userId, body) => {
  const now = new Date().toISOString()
  const status = applicationStatus(body?.status)
  const application = {
    userId: uid(userId),
    id: nextNumericId(),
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
  await getDb().collection("applications").insertOne(application)
  return { application: stripMongo(application) }
}

exports.patchApplication = async (userId, id, body) => {
  const col = getDb().collection("applications")
  const prev = await col.findOne({ userId: uid(userId), id })
  if (!prev) return null
  const status =
    body?.status !== undefined ? applicationStatus(body.status, prev.status) : applicationStatus(prev.status)
  const next = {
    company: body.company !== undefined ? String(body.company).trim() : prev.company,
    role: body.role !== undefined ? String(body.role).trim() : prev.role,
    url: body.url !== undefined ? String(body.url).trim() : prev.url,
    notes: body.notes !== undefined ? String(body.notes).trim() : prev.notes,
    status,
    completedAt:
      status === "completed"
        ? prev.completedAt || new Date().toISOString()
        : "",
  }
  if (body.pipelineStatus !== undefined) {
    next.pipelineStatus = normalizePipelineStatus(body.pipelineStatus, pipelineFromLegacyStatus(status))
  } else if (status === "completed" && !prev.pipelineStatus && prev.status !== "completed") {
    next.pipelineStatus = "applied"
  } else if (!prev.pipelineStatus) {
    next.pipelineStatus = pipelineFromLegacyStatus(status)
  }
  if (body.portalUrl !== undefined) next.portalUrl = String(body.portalUrl).trim()
  if (body.statusNote !== undefined) next.statusNote = String(body.statusNote).trim()
  if (body.lastPortalCheck !== undefined) next.lastPortalCheck = String(body.lastPortalCheck).trim()
  if (body.markPortalChecked) next.lastPortalCheck = isoDateOnly()
  if (body.lastEmailSyncId !== undefined) next.lastEmailSyncId = String(body.lastEmailSyncId)
  if (body.lastEmailSyncAt !== undefined) next.lastEmailSyncAt = String(body.lastEmailSyncAt)
  if (body.portalSyncAt !== undefined) next.portalSyncAt = String(body.portalSyncAt)
  if (body.fillStatus !== undefined) {
    next.fillStatus = fillStatus(body.fillStatus, prev.fillStatus || "")
    next.fillUpdatedAt = new Date().toISOString()
  }
  if (body.fillQuestions !== undefined) next.fillQuestions = fillQuestions(body.fillQuestions)
  const materials = sanitizeAppMaterials(body)
  if (materials.kitId !== undefined) next.kitId = materials.kitId
  if (materials.coverLetter !== undefined) next.coverLetter = materials.coverLetter
  if (materials.writtenAnswers !== undefined) next.writtenAnswers = materials.writtenAnswers
  await col.updateOne({ _id: prev._id }, { $set: next })
  return { application: stripMongo({ ...prev, ...next }) }
}

exports.deleteApplication = async (userId, id) => {
  const result = await getDb().collection("applications").deleteOne({ userId: uid(userId), id })
  return result.deletedCount > 0
}

exports.setReminderGoogleEventId = async (userId, id, googleEventId) => {
  const col = getDb().collection("reminders")
  const prev = await col.findOne({ userId: uid(userId), id })
  if (!prev) return null
  const googleEventIdStr = typeof googleEventId === "string" ? googleEventId : ""
  await col.updateOne({ _id: prev._id }, { $set: { googleEventId: googleEventIdStr } })
  return { reminder: stripMongo({ ...prev, googleEventId: googleEventIdStr }) }
}

// —— Google Calendar / Gmail tokens (per user) ——

exports.getGoogleCalendarStatus = async (userId) => {
  const user = await exports.findUserById(userId)
  return {
    connected: Boolean(user?.googleRefreshToken),
    connectedAt: user?.googleConnectedAt || "",
  }
}

exports.saveGoogleCalendarTokens = async (userId, tokens) => {
  const user = await exports.findUserById(userId)
  if (!user) throw new Error("user not found")
  const refreshToken = tokens?.refresh_token || user.googleRefreshToken
  if (!refreshToken) throw new Error("missing_refresh_token")
  const connectedAt = new Date().toISOString()
  await getDb().collection("users").updateOne(
    { _id: user._id },
    { $set: { googleRefreshToken: refreshToken, googleConnectedAt: connectedAt } }
  )
  return { connected: true, connectedAt }
}

exports.clearGoogleCalendar = async (userId) => {
  const user = await exports.findUserById(userId)
  if (!user?.googleRefreshToken) return false
  await getDb().collection("users").updateOne(
    { _id: user._id },
    { $set: { googleRefreshToken: null, googleConnectedAt: "", gmailScan: null } }
  )
  return true
}

/** Gmail follow-up scanning: { enabled, lastScanAt } or null. */
exports.getGmailScan = async (userId) => {
  const user = await exports.findUserById(userId)
  return user?.gmailScan || null
}

exports.setGmailScan = async (userId, patch) => {
  const user = await exports.findUserById(userId)
  if (!user) return null
  const next = patch ? { ...(user.gmailScan || {}), ...patch } : null
  await getDb().collection("users").updateOne({ _id: user._id }, { $set: { gmailScan: next } })
  return next
}

/** Gmail threads that already produced a reminder (thread:lastMessage keys). */
exports.gmailReminderKeys = async (userId) => {
  const rows = await getDb()
    .collection("reminders")
    .find({ userId: uid(userId), gmailKey: { $exists: true } }, { projection: { gmailKey: 1, gmailThreadId: 1, done: 1 } })
    .toArray()
  return rows
}

exports.getGoogleRefreshToken = async (userId) => {
  const user = await exports.findUserById(userId)
  return user?.googleRefreshToken || null
}

// —— Scheduled emails ——

exports.createScheduledEmail = async (userId, body) => {
  const { to, subject, body: emailBody, sendAt, contactName } = body || {}
  const when = typeof sendAt === "string" ? sendAt.trim() : ""
  const recipient = typeof to === "string" ? to.trim() : ""
  if (!recipient) throw new Error("recipient")
  if (!when) throw new Error("sendAt")
  const sendMs = new Date(when).getTime()
  if (Number.isNaN(sendMs) || sendMs <= Date.now()) throw new Error("future")

  const item = {
    userId: uid(userId),
    id: nextNumericId(),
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
  await getDb().collection("scheduledEmails").insertOne(item)
  return { scheduled: stripMongo(item) }
}

/** Due pending emails across all users, each enriched with that user's refresh token. */
exports.getDueScheduledEmails = async () => {
  const now = Date.now()
  const pending = await getDb().collection("scheduledEmails").find({ status: "pending" }).toArray()
  const result = []
  for (const item of pending) {
    const t = new Date(item.sendAt).getTime()
    if (Number.isNaN(t) || t > now) continue
    const token = await exports.getGoogleRefreshToken(item.userId)
    result.push({ ...stripMongo(item), userId: item.userId, refreshToken: token })
  }
  return result
}

exports.markScheduledEmailSent = async (_userId, id, messageId) => {
  const col = getDb().collection("scheduledEmails")
  const filter = _userId ? { userId: uid(_userId), id } : { id }
  const result = await col.updateOne(filter, {
    $set: {
      status: "sent",
      sentAt: new Date().toISOString(),
      messageId: typeof messageId === "string" ? messageId : "",
      error: "",
    },
  })
  return result.matchedCount > 0
}

exports.markScheduledEmailFailed = async (_userId, id, errorMessage) => {
  const col = getDb().collection("scheduledEmails")
  const filter = _userId ? { userId: uid(_userId), id } : { id }
  const result = await col.updateOne(filter, {
    $set: {
      status: "failed",
      error: typeof errorMessage === "string" ? errorMessage : "Send failed",
    },
  })
  return result.matchedCount > 0
}

// —— Profile ——

exports.getProfile = async (userId) => {
  const p = (await getDb().collection("profiles").findOne({ userId: uid(userId) })) || {}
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

exports.patchProfile = async (userId, body) => {
  await exports.ensureProfile(userId)
  const $set = {}
  if (body.name !== undefined) {
    $set.name = typeof body.name === "string" ? capitalizeName(body.name.trim()) : ""
  }
  if (body.currentRole !== undefined) {
    $set.currentRole = typeof body.currentRole === "string" ? body.currentRole.trim().slice(0, 100) : ""
  }
  if (body.careerGoals !== undefined) {
    $set.careerGoals = typeof body.careerGoals === "string" ? body.careerGoals : ""
  }
  if (body.lastResumeUpdate !== undefined) {
    $set.lastResumeUpdate = typeof body.lastResumeUpdate === "string" ? body.lastResumeUpdate : ""
  }
  if (body.hideGettingStarted !== undefined) {
    $set.hideGettingStarted = Boolean(body.hideGettingStarted)
  }
  if (body.autofill !== undefined) {
    $set.autofill = sanitizeAutofill(body.autofill)
  }
  if (body.applicationSync !== undefined && typeof body.applicationSync === "object") {
    const existing = await getDb().collection("profiles").findOne({ userId: uid(userId) })
    $set.applicationSync = {
      ...(existing?.applicationSync && typeof existing.applicationSync === "object" ? existing.applicationSync : {}),
      ...body.applicationSync,
    }
  }
  if (body.applicationKits !== undefined) {
    $set.applicationKits = sanitizeApplicationKits(body.applicationKits)
  }
  if (Object.keys($set).length) {
    await getDb().collection("profiles").updateOne({ userId: uid(userId) }, { $set })
  }
  return exports.getProfile(userId)
}

// —— Resume updates ——

exports.getResumeUpdates = async (userId) => {
  const list = await getDb()
    .collection("resumeUpdates")
    .find({ userId: uid(userId) })
    .toArray()
  list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
  return { updates: list.map(stripMongo) }
}

exports.createResumeUpdate = async (userId, body) => {
  const { title, details, effectiveDate } = body || {}
  const bodyText = typeof details === "string" ? details : ""
  const effective =
    typeof effectiveDate === "string" && effectiveDate.trim()
      ? effectiveDate.trim().slice(0, 10)
      : new Date().toISOString().slice(0, 10)
  const update = {
    userId: uid(userId),
    id: nextNumericId(),
    title: title.trim(),
    details: bodyText,
    effectiveDate: effective,
    createdAt: new Date().toISOString(),
  }
  await getDb().collection("resumeUpdates").insertOne(update)

  await exports.ensureProfile(userId)
  const profile = await getDb().collection("profiles").findOne({ userId: uid(userId) })
  const prev = profile?.lastResumeUpdate || ""
  if (!prev || effective > prev) {
    await getDb()
      .collection("profiles")
      .updateOne({ userId: uid(userId) }, { $set: { lastResumeUpdate: effective } })
  }
  return { update: stripMongo(update) }
}

exports.deleteResumeUpdate = async (userId, id) => {
  const result = await getDb().collection("resumeUpdates").deleteOne({ userId: uid(userId), id })
  return result.deletedCount > 0
}

// —— Resume buckets ——

exports.getFullResume = async (userId) => {
  const buckets = await getDb().collection("resumeBuckets").find({ userId: uid(userId) }).toArray()
  const bucket = buckets.find((b) => typeof b.text === "string" && b.text.trim())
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
  return { resume: null }
}

exports.getResumeBuckets = async (userId) => {
  const buckets = await getDb()
    .collection("resumeBuckets")
    .find({ userId: uid(userId) })
    .sort({ id: 1 })
    .toArray()
  return { buckets: buckets.map(stripMongo) }
}

exports.createResumeBucket = async (userId, body) => {
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  if (!name) throw new Error("name")
  const col = getDb().collection("resumeBuckets")
  const existing = await col
    .find({ userId: uid(userId) })
    .toArray()
  if (existing.some((b) => b.name.toLowerCase() === name.toLowerCase())) {
    throw new Error("duplicate")
  }
  const bucket = {
    userId: uid(userId),
    id: nextNumericId(),
    name,
    text: "",
    fileName: "",
    uploadedAt: "",
    createdAt: new Date().toISOString(),
    versions: [],
  }
  await col.insertOne(bucket)
  return { bucket: stripMongo(bucket) }
}

exports.patchResumeBucket = async (userId, id, body) => {
  const bucket = await findResumeBucket(userId, id)
  if (!bucket) return null
  if (typeof body?.name === "string" && body.name.trim()) {
    const nextName = body.name.trim()
    const existing = await getDb().collection("resumeBuckets").find({ userId: uid(userId) }).toArray()
    if (existing.some((b) => b.id !== bucket.id && b.name.toLowerCase() === nextName.toLowerCase())) {
      throw new Error("duplicate")
    }
    await getDb().collection("resumeBuckets").updateOne({ _id: bucket._id }, { $set: { name: nextName } })
    bucket.name = nextName
  }
  return { bucket: stripMongo(bucket) }
}

exports.deleteResumeBucket = async (userId, id) => {
  const bid = Number(id)
  const result = await getDb().collection("resumeBuckets").deleteOne({ userId: uid(userId), id: bid })
  if (result.deletedCount === 0) return false
  await getDb().collection("resumeFiles").deleteMany({ userId: uid(userId), bucketId: bid })
  await getDb()
    .collection("contacts")
    .updateMany({ userId: uid(userId), resumeBucketId: bid }, { $set: { resumeBucketId: null } })
  return true
}

// Original résumé files (PDF/DOCX), kept apart from buckets so bucket lists stay small. Only the
// current file per bucket is kept; older versions keep their text only.

exports.saveResumeFile = async (userId, bucketId, { fileName, mimeType, buffer }) => {
  await getDb().collection("resumeFiles").updateOne(
    { userId: uid(userId), bucketId: Number(bucketId) },
    { $set: { fileName, mimeType, data: buffer, size: buffer.length, uploadedAt: new Date().toISOString() } },
    { upsert: true }
  )
}

exports.deleteResumeFile = async (userId, bucketId) => {
  await getDb().collection("resumeFiles").deleteOne({ userId: uid(userId), bucketId: Number(bucketId) })
}

/** [{ bucketId, bucketName, fileName, mimeType, data: Buffer }] for buckets that have a file. */
exports.getResumeFiles = async (userId) => {
  const db = getDb()
  const files = await db.collection("resumeFiles").find({ userId: uid(userId) }).toArray()
  if (!files.length) return []
  const buckets = await db.collection("resumeBuckets").find({ userId: uid(userId) }).toArray()
  const names = new Map(buckets.map((b) => [b.id, b.name]))
  return files
    .filter((f) => names.has(f.bucketId))
    .map((f) => ({
      bucketId: f.bucketId,
      bucketName: names.get(f.bucketId) || "Résumé",
      fileName: f.fileName,
      mimeType: f.mimeType,
      data: Buffer.from(f.data.buffer || f.data),
    }))
}

function ensureBucketVersions(bucket) {
  if (!Array.isArray(bucket.versions)) bucket.versions = []
}

function archiveCurrentBucketResume(bucket) {
  if (!bucket?.text || !String(bucket.text).trim()) return
  ensureBucketVersions(bucket)
  bucket.versions.push({
    id: nextNumericId(),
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

exports.saveBucketResume = async (userId, bucketId, body) => {
  const { text, fileName } = body || {}
  if (typeof text !== "string" || !text.trim()) throw new Error("empty")
  const bucket = await findResumeBucket(userId, bucketId)
  if (!bucket) return null
  ensureBucketVersions(bucket)
  archiveCurrentBucketResume(bucket)
  const $set = {
    text: text.trim(),
    fileName: typeof fileName === "string" ? fileName.trim() : "",
    uploadedAt: new Date().toISOString(),
    versions: bucket.versions,
  }
  await getDb().collection("resumeBuckets").updateOne({ _id: bucket._id }, { $set })
  return { bucket: stripMongo({ ...bucket, ...$set }) }
}

exports.deleteBucketResume = async (userId, bucketId) => {
  const bucket = await findResumeBucket(userId, bucketId)
  if (!bucket || !bucket.text) return null
  ensureBucketVersions(bucket)
  archiveCurrentBucketResume(bucket)
  const $set = { text: "", fileName: "", uploadedAt: "", versions: bucket.versions }
  await getDb().collection("resumeBuckets").updateOne({ _id: bucket._id }, { $set })
  return { bucket: stripMongo({ ...bucket, ...$set }) }
}

exports.restoreResumeVersion = async (userId, bucketId, versionId) => {
  const bucket = await findResumeBucket(userId, bucketId)
  if (!bucket) return null
  const version = findResumeVersion(bucket, versionId)
  if (!version) return null
  ensureBucketVersions(bucket)
  bucket.versions = bucket.versions.filter((v) => v.id !== version.id)
  archiveCurrentBucketResume(bucket)
  const $set = {
    text: version.text,
    fileName: version.fileName || "",
    uploadedAt: version.uploadedAt || new Date().toISOString(),
    versions: bucket.versions,
  }
  await getDb().collection("resumeBuckets").updateOne({ _id: bucket._id }, { $set })
  return { bucket: stripMongo({ ...bucket, ...$set }) }
}

exports.deleteResumeVersion = async (userId, bucketId, versionId) => {
  const bucket = await findResumeBucket(userId, bucketId)
  if (!bucket) return null
  const version = findResumeVersion(bucket, versionId)
  if (!version) return null
  ensureBucketVersions(bucket)
  const versions = bucket.versions.filter((v) => v.id !== version.id)
  await getDb().collection("resumeBuckets").updateOne({ _id: bucket._id }, { $set: { versions } })
  return { bucket: stripMongo({ ...bucket, versions }) }
}

exports.saveFullResume = async (userId, body) => {
  const { text, fileName, bucketId } = body || {}
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("empty")
  }
  if (bucketId != null) {
    const out = await exports.saveBucketResume(userId, bucketId, { text, fileName })
    if (!out) throw new Error("bucket")
    const bucket = out.bucket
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
  const { buckets } = await exports.getResumeBuckets(userId)
  let bucket
  if (buckets.length === 0) {
    const created = await exports.createResumeBucket(userId, { name: "General" })
    bucket = created.bucket
  } else {
    bucket = buckets[0]
  }
  const out = await exports.saveBucketResume(userId, bucket.id, { text, fileName })
  bucket = out.bucket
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

exports.deleteFullResume = async (userId, body) => {
  if (body?.bucketId != null) {
    const out = await exports.deleteBucketResume(userId, body.bucketId)
    return Boolean(out)
  }
  const { buckets } = await exports.getResumeBuckets(userId)
  const first = buckets.find((b) => b.text)
  if (!first) return false
  const out = await exports.deleteBucketResume(userId, first.id)
  return Boolean(out)
}

// —— Outreach logs ——

exports.getOutreachLogs = async (userId, contactId) => {
  const filter = { userId: uid(userId) }
  if (contactId !== undefined && contactId !== null && contactId !== "") {
    const cid = Number(contactId)
    if (Number.isFinite(cid)) filter.contactId = cid
  }
  const logs = await getDb().collection("outreachLogs").find(filter).toArray()
  logs.sort((a, b) => new Date(b.contactedAt) - new Date(a.contactedAt))
  return { logs: logs.map(stripMongo) }
}

exports.createOutreachLog = async (userId, body) => {
  const { contactId, contactedAt, channel, note } = body || {}
  const cid = Number(contactId)
  if (!Number.isFinite(cid)) throw new Error("contactId")
  const when = typeof contactedAt === "string" && contactedAt.trim() ? contactedAt.trim() : ""
  if (!when) throw new Error("contactedAt")

  const contact = await getDb().collection("contacts").findOne({ userId: uid(userId), id: cid })
  if (!contact) return null

  const log = {
    userId: uid(userId),
    id: nextNumericId(),
    contactId: cid,
    contactedAt: when,
    channel: typeof channel === "string" ? channel : "",
    note: typeof note === "string" ? note : "",
  }
  await getDb().collection("outreachLogs").insertOne(log)

  const prev = contact.lastContacted || ""
  const prevT = prev ? new Date(prev).getTime() : 0
  const newT = new Date(when).getTime()
  if (!Number.isNaN(newT) && newT >= prevT) {
    await getDb()
      .collection("contacts")
      .updateOne({ _id: contact._id }, { $set: { lastContacted: when } })
  }
  return { log: stripMongo(log) }
}

exports.deleteOutreachLog = async (userId, id) => {
  const result = await getDb().collection("outreachLogs").deleteOne({ userId: uid(userId), id })
  return result.deletedCount > 0
}

function stripGhostIt(doc) {
  if (!doc) return null
  const { _id, userId, ...rest } = doc
  return {
    ...rest,
    segments: Array.isArray(rest.segments) ? rest.segments : [],
    summary: rest.summary || null,
  }
}

exports.getGhostIts = async (userId) => {
  const list = await getDb()
    .collection("ghostIts")
    .find({ userId: uid(userId) })
    .sort({ updatedAt: -1 })
    .toArray()
  return { ghostIts: list.map(stripGhostIt) }
}

exports.getGhostIt = async (userId, id) => {
  const doc = await getDb().collection("ghostIts").findOne({ userId: uid(userId), id })
  return doc ? { ghostIt: stripGhostIt(doc) } : null
}

exports.createGhostIt = async (userId, body) => {
  const now = new Date().toISOString()
  const title =
    typeof body?.title === "string" && body.title.trim()
      ? body.title.trim()
      : `Meeting ${new Date().toLocaleString()}`
  const ghostIt = {
    userId: uid(userId),
    id: nextNumericId(),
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
  await getDb().collection("ghostIts").insertOne(ghostIt)
  return { ghostIt: stripGhostIt(ghostIt) }
}

exports.patchGhostIt = async (userId, id, body) => {
  const col = getDb().collection("ghostIts")
  const prev = await col.findOne({ userId: uid(userId), id })
  if (!prev) return null
  const $set = { updatedAt: new Date().toISOString() }
  if (typeof body?.title === "string" && body.title.trim()) $set.title = body.title.trim()
  if (body?.contactName !== undefined) {
    $set.contactName = typeof body.contactName === "string" ? body.contactName.trim() : ""
  }
  if (body?.status === "recording" || body?.status === "completed") $set.status = body.status
  if (typeof body?.endedAt === "string") $set.endedAt = body.endedAt
  if (Array.isArray(body?.segments)) {
    $set.segments = body.segments
      .filter((s) => s && typeof s === "object" && typeof s.text === "string" && s.text.trim())
      .map((s) => ({
        id: Number(s.id) || nextNumericId(),
        speaker: typeof s.speaker === "string" && s.speaker.trim() ? s.speaker.trim() : "Speaker",
        text: s.text.trim(),
        at: typeof s.at === "string" ? s.at : new Date().toISOString(),
      }))
  }
  if (body?.summary === null) {
    $set.summary = null
  } else if (body?.summary && typeof body.summary === "object") {
    $set.summary = {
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
  }
  await col.updateOne({ _id: prev._id }, { $set })
  const updated = await col.findOne({ _id: prev._id })
  return { ghostIt: stripGhostIt(updated) }
}

exports.deleteGhostIt = async (userId, id) => {
  const result = await getDb().collection("ghostIts").deleteOne({ userId: uid(userId), id })
  return result.deletedCount > 0
}

/** Wipe this user's documents, account row, and stored sessions. Returns Google refresh token if one existed. */
exports.deleteAccount = async (userId) => {
  const id = uid(userId)
  const db = getDb()
  const user = ObjectId.isValid(id) ? await db.collection("users").findOne({ _id: new ObjectId(id) }) : null
  const refreshToken = user?.googleRefreshToken || null

  const collections = [
    "contacts",
    "reminders",
    "outreachLogs",
    "resumeUpdates",
    "resumeBuckets",
    "scheduledEmails",
    "profiles",
    "ghostIts",
    "applications",
    "resumeFiles",
    "aiCalls",
    "recordEmbeddings",
    "gmailContactState",
    "gmailContactSuggestions",
  ]
  for (const name of collections) {
    await db.collection(name).deleteMany({ userId: id })
  }

  if (user) {
    await db.collection("users").deleteOne({ _id: user._id })
  }

  try {
    await db.collection("sessions").deleteMany({ "session.userId": id })
  } catch {
    /* session collection shape can vary */
  }

  return { refreshToken }
}

exports.numId = (param) => {
  const id = Number(param)
  return Number.isFinite(id) ? id : null
}

/** Bulk import from legacy app-data.json shape into a user (one-time migration). */
exports.importLegacyData = async (userId, data) => {
  const user = uid(userId)
  const db = getDb()

  if (data.profile && typeof data.profile === "object") {
    await exports.ensureProfile(user, { name: data.profile.name })
    await db.collection("profiles").updateOne(
      { userId: user },
      {
        $set: {
          name: typeof data.profile.name === "string" ? data.profile.name : "",
          currentRole: typeof data.profile.currentRole === "string" ? data.profile.currentRole : "",
          careerGoals: typeof data.profile.careerGoals === "string" ? data.profile.careerGoals : "",
          lastResumeUpdate:
            typeof data.profile.lastResumeUpdate === "string" ? data.profile.lastResumeUpdate : "",
          hideGettingStarted: Boolean(data.profile.hideGettingStarted),
        },
      }
    )
  } else {
    await exports.ensureProfile(user)
  }

  const contactMap = new Map()
  for (const c of data.contacts || []) {
    const oldId = c.id
    const contact = {
      userId: user,
      id: typeof c.id === "number" ? c.id : nextNumericId(),
      name: c.name || "",
      email: c.email || "",
      phone: c.phone || "",
      company: c.company || "",
      role: c.role || "",
      notes: c.notes || "",
      lastContacted: c.lastContacted || "",
      linkedin: c.linkedin || "",
      website: c.website || "",
      resumeBucketId: c.resumeBucketId ?? null,
    }
    await db.collection("contacts").insertOne(contact)
    contactMap.set(oldId, contact.id)
  }

  for (const r of data.reminders || []) {
    await db.collection("reminders").insertOne({
      userId: user,
      id: typeof r.id === "number" ? r.id : nextNumericId(),
      contactName: r.contactName || "",
      reason: r.reason || "",
      dueDate: r.dueDate || "",
      done: Boolean(r.done),
      customReason: r.customReason || "",
      googleEventId: r.googleEventId || "",
    })
  }

  for (const u of data.resumeUpdates || []) {
    await db.collection("resumeUpdates").insertOne({
      userId: user,
      id: typeof u.id === "number" ? u.id : nextNumericId(),
      title: u.title || "",
      details: u.details || "",
      effectiveDate: u.effectiveDate || "",
      createdAt: u.createdAt || new Date().toISOString(),
    })
  }

  for (const b of data.resumeBuckets || []) {
    await db.collection("resumeBuckets").insertOne({
      userId: user,
      id: typeof b.id === "number" ? b.id : nextNumericId(),
      name: b.name || "General",
      text: b.text || "",
      fileName: b.fileName || "",
      uploadedAt: b.uploadedAt || "",
      createdAt: b.createdAt || new Date().toISOString(),
    })
  }

  if (
    (!data.resumeBuckets || data.resumeBuckets.length === 0) &&
    data.fullResume?.text
  ) {
    await db.collection("resumeBuckets").insertOne({
      userId: user,
      id: nextNumericId(),
      name: "General",
      text: data.fullResume.text,
      fileName: data.fullResume.fileName || "",
      uploadedAt: data.fullResume.uploadedAt || new Date().toISOString(),
      createdAt: new Date().toISOString(),
    })
  }

  for (const l of data.outreachLogs || []) {
    const mappedContactId = contactMap.has(l.contactId) ? contactMap.get(l.contactId) : l.contactId
    await db.collection("outreachLogs").insertOne({
      userId: user,
      id: typeof l.id === "number" ? l.id : nextNumericId(),
      contactId: mappedContactId,
      contactedAt: l.contactedAt || "",
      channel: l.channel || "",
      note: l.note || "",
    })
  }

  for (const e of data.scheduledEmails || []) {
    await db.collection("scheduledEmails").insertOne({
      userId: user,
      id: typeof e.id === "number" ? e.id : nextNumericId(),
      to: e.to || "",
      subject: e.subject || "",
      body: e.body || "",
      sendAt: e.sendAt || "",
      contactName: e.contactName || "",
      status: e.status || "pending",
      createdAt: e.createdAt || new Date().toISOString(),
      sentAt: e.sentAt || "",
      error: e.error || "",
    })
  }

  for (const a of data.applications || []) {
    const status = a.status === "completed" ? "completed" : "todo"
    await db.collection("applications").insertOne({
      userId: user,
      id: typeof a.id === "number" ? a.id : nextNumericId(),
      company: a.company || "",
      role: a.role || "",
      url: a.url || "",
      notes: a.notes || "",
      status,
      source: a.source === "ai" ? "ai" : "manual",
      createdAt: a.createdAt || new Date().toISOString(),
      completedAt: status === "completed" ? a.completedAt || new Date().toISOString() : "",
    })
  }

  if (data.googleCalendar?.refreshToken) {
    await db.collection("users").updateOne(
      { _id: new ObjectId(user) },
      {
        $set: {
          googleRefreshToken: data.googleCalendar.refreshToken,
          googleConnectedAt: data.googleCalendar.connectedAt || new Date().toISOString(),
        },
      }
    )
  }

  await db.collection("meta").updateOne(
    { key: "legacyMigrated" },
    { $set: { key: "legacyMigrated", userId: user, at: new Date().toISOString() } },
    { upsert: true }
  )
}

exports.hasLegacyMigrated = async () => {
  const doc = await getDb().collection("meta").findOne({ key: "legacyMigrated" })
  return Boolean(doc)
}

// —— Contacts found in Gmail (gmailContacts.js) ——

/** [{ email, status: added|suggested|seen|dismissed|removed, convoAt }] */
exports.getGmailContactState = async (userId) =>
  getDb()
    .collection("gmailContactState")
    .find({ userId: uid(userId) }, { projection: { _id: 0, userId: 0 } })
    .toArray()

exports.setGmailContactState = async (userId, entries) => {
  if (!entries?.length) return
  await getDb()
    .collection("gmailContactState")
    .bulkWrite(
      entries.map(({ email, ...rest }) => ({
        updateOne: {
          filter: { userId: uid(userId), email: String(email).toLowerCase() },
          update: { $set: rest },
          upsert: true,
        },
      })),
      { ordered: false }
    )
}

exports.getGmailContactSuggestions = async (userId) =>
  getDb()
    .collection("gmailContactSuggestions")
    .find({ userId: uid(userId) }, { projection: { _id: 0, userId: 0 } })
    .sort({ lastAt: -1 })
    .toArray()

exports.saveGmailContactSuggestions = async (userId, list) => {
  if (!list?.length) return
  await getDb()
    .collection("gmailContactSuggestions")
    .bulkWrite(
      list.map(({ email, ...rest }) => ({
        updateOne: {
          filter: { userId: uid(userId), email: String(email).toLowerCase() },
          update: { $set: rest },
          upsert: true,
        },
      })),
      { ordered: false }
    )
}

exports.takeGmailContactSuggestion = async (userId, email) =>
  getDb()
    .collection("gmailContactSuggestions")
    .findOneAndDelete({ userId: uid(userId), email: String(email).toLowerCase() }, { projection: { _id: 0, userId: 0 } })
