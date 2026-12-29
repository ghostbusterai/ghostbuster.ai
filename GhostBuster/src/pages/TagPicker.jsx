/**
 * Contact tags: one searchable dropdown per category. Chosen tags show as removable chips, suggestions
 * narrow while typing, and "Other" (or typing something that isn't listed) adds a custom tag.
 */
import React, { useEffect, useId, useRef, useState } from "react"
import { MAX_TAGS, TAG_GROUPS, canonicalTag, matchTags, rememberCategories, tagCategory } from "../tagOptions"
import { cx, Icon } from "./ui"

// Same limit the server applies when saving.
const MAX_LENGTH = 40

/** All the category dropdowns. tags: every tag; tagCategories: [{ tag, category }] for custom ones. */
export default function TagFields({ idPrefix, tags, tagCategories, onChange, describedBy }) {
  const categoryOf = (t) => tagCategory(t, tagCategories)
  const uncategorized = tags.filter((t) => !categoryOf(t))
  const update = (category, next) => {
    const all = [...tags.filter((t) => categoryOf(t) !== category || next.includes(t)), ...next.filter((t) => !tags.includes(t))]
    onChange(all, rememberCategories(all, (t) => (next.includes(t) ? category : categoryOf(t))))
  }
  const field = (category, label) => {
    const id = `${idPrefix}-${label.toLowerCase().replace(/\s+/g, "-")}`
    return (
      <div key={label} className="flex flex-col gap-1.5 min-w-0">
        <label htmlFor={id} className="text-label-md font-label text-light-on-surface">
          {label}
        </label>
        <TagPicker
          id={id}
          category={category}
          value={tags.filter((t) => categoryOf(t) === category)}
          allTags={tags}
          categoryOf={categoryOf}
          onChange={(next) => update(category, next)}
          describedBy={describedBy}
        />
      </div>
    )
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {TAG_GROUPS.map((g) => field(g.category, g.category))}
      {uncategorized.length > 0 && field("", "Other Tags")}
    </div>
  )
}

function TagPicker({ id, category, value, allTags, categoryOf, onChange, describedBy }) {
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [custom, setCustom] = useState(false)
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const listId = useId()

  const full = allTags.length >= MAX_TAGS
  const typed = canonicalTag(query)
  const has = (t) => allTags.some((v) => v.toLowerCase() === t.toLowerCase())
  const listed = custom ? [] : matchTags(category, query, allTags)
  const elsewhere = typed && has(typed) && !value.some((v) => v.toLowerCase() === typed.toLowerCase())
  const canAddTyped = Boolean(typed) && !has(typed) && !listed.includes(typed)
  // Keyboard order: every suggestion, then the "Other" row.
  const options = [...listed.map((tag) => ({ tag })), ...(canAddTyped ? [{ tag: typed }] : !typed && !custom ? [{ other: true }] : [])]
  const showList = open && !full && (options.length > 0 || elsewhere)

  useEffect(() => {
    if (active >= 0) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active])

  function reset() {
    setQuery("")
    setActive(-1)
    setCustom(false)
  }

  function add(text) {
    const tag = canonicalTag(text)
    if (tag && !has(tag) && !full) onChange([...value, tag])
    reset()
    // Close so the list doesn't cover the dropdowns below; typing or clicking opens it again.
    setOpen(false)
  }

  function choose(option) {
    if (option.other) {
      setCustom(true)
      setActive(-1)
    } else add(option.tag)
    inputRef.current?.focus()
  }

  function onInput(e) {
    const text = e.target.value
    if (text.includes(",")) {
      // Commas finish a tag, so a pasted list adds them all.
      const parts = text.split(",")
      const next = [...value]
      for (const p of parts.slice(0, -1)) {
        const tag = canonicalTag(p).slice(0, MAX_LENGTH).trim()
        const room = allTags.length + next.length - value.length < MAX_TAGS
        if (tag && room && !has(tag) && !next.some((v) => v.toLowerCase() === tag.toLowerCase())) next.push(tag)
      }
      if (next.length !== value.length) onChange(next)
      reset()
      setQuery(parts[parts.length - 1].trimStart().slice(0, MAX_LENGTH))
    } else {
      setQuery(text.slice(0, MAX_LENGTH))
      // Highlight the best match so Enter picks it; "Other" adds exactly what was typed.
      // Retyping a tag that's already added highlights nothing, so Enter doesn't pick a similar one.
      setActive(text.trim() && !has(canonicalTag(text)) ? 0 : -1)
    }
    setOpen(true)
  }

  function onKeyDown(e) {
    if (e.nativeEvent.isComposing) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      if (!showList || !options.length) return setOpen(true)
      const step = e.key === "ArrowDown" ? 1 : -1
      setActive((i) => (i < 0 ? (step > 0 ? 0 : options.length - 1) : (i + step + options.length) % options.length))
    } else if (e.key === "Enter") {
      // Never submits the form from here: it picks the highlighted tag, or adds what was typed.
      e.preventDefault()
      if (showList && options[active]) choose(options[active])
      else if (typed) add(typed)
    } else if (e.key === "Escape" && (open || query)) {
      e.stopPropagation()
      reset()
      setOpen(false)
    } else if (e.key === "Backspace" && !query && value.length) {
      onChange(value.slice(0, -1))
    }
  }

  let index = -1
  const row = (option, label, icon) => {
    index += 1
    const i = index
    return (
      <div
        key={option.other ? "other" : option.tag}
        id={`${listId}-${i}`}
        data-index={i}
        role="option"
        aria-selected={i === active}
        onMouseDown={(e) => e.preventDefault()}
        onMouseMove={() => setActive(i)}
        onClick={() => choose(option)}
        className={cx(
          "flex items-center gap-2 px-3 py-1.5 rounded cursor-pointer text-body-sm font-body",
          i === active ? "bg-lavender-soft text-light-primary" : "text-light-on-surface"
        )}
      >
        {icon && <Icon name={icon} size={16} className="text-light-primary" />}
        <span className="min-w-0 break-words">{label}</span>
      </div>
    )
  }

  return (
    <div className="relative">
      <div
        onClick={(e) => {
          if (e.target.closest("button")) return
          inputRef.current?.focus()
          setOpen(true)
        }}
        className="w-full flex flex-wrap items-center gap-1.5 rounded bg-light-surface-container-lowest border border-light-outline-variant px-3 py-2 cursor-text focus-within:ring-2 focus-within:ring-light-primary focus-within:border-light-primary transition-colors duration-state-change"
      >
        {value.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-lavender-soft border border-lavender-border text-light-on-secondary-container max-w-full">
            <span className="text-label-md font-label truncate">{t}</span>
            <button
              type="button"
              aria-label={`Remove ${t}`}
              onClick={() => {
                onChange(value.filter((v) => v !== t))
                inputRef.current?.focus()
              }}
              className="inline-flex items-center justify-center w-4 h-4 rounded-full hover:bg-lavender-border"
            >
              <Icon name="close" size={13} />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          aria-describedby={describedBy}
          value={query}
          readOnly={full}
          onChange={onInput}
          onKeyDown={onKeyDown}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            // Keep a complete tag that wasn't confirmed with Enter, but not a half-typed suggestion.
            if (typed && (listed.includes(typed) || !listed.length)) add(typed)
            else reset()
            setOpen(false)
          }}
          placeholder={full ? `Up to ${MAX_TAGS} tags` : custom ? "Type your own, press Enter" : value.length ? "Add another" : "Choose or type"}
          className="flex-1 min-w-[6rem] border-0 bg-transparent p-0 py-0.5 text-body-md font-body text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:ring-0"
        />
        <Icon name="expand_more" size={20} className="text-light-on-surface-variant pointer-events-none" />
      </div>

      {showList && (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={`${category || "Tag"} suggestions`}
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-50 left-0 right-0 mt-1.5 max-h-72 overflow-y-auto rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-lg p-1.5"
        >
          {listed.map((tag) => row({ tag }, tag))}
          {elsewhere && (
            <p className="px-3 py-1.5 text-body-sm font-body text-light-on-surface-variant">
              “{typed}” is already added{categoryOf(typed) ? ` under ${categoryOf(typed)}` : ""}.
            </p>
          )}
          {canAddTyped && (
            <div className={cx(listed.length > 0 && "border-t border-light-outline-variant pt-1")}>{row({ tag: typed }, `Other: Add “${typed}”`, "add")}</div>
          )}
          {!typed && !custom && (
            <div className="sticky -bottom-1.5 -mx-1.5 -mb-1.5 p-1.5 border-t border-light-outline-variant bg-light-surface-container-lowest">
              {row({ other: true }, "Other (Type Your Own)", "add")}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
