/** Capitalizes the first letter of every word in a person's name: "mary-jane o'brien" -> "Mary-Jane O'Brien".
 * Other letters keep their case (McDonald, DeShawn), and email addresses are left alone.
 * Keep in step with ghostbuster-server/nameCase.js, which applies the same rule when saving. */
export function capitalizeName(value) {
  const upper = (_, before, letter) => {
    const up = letter.toUpperCase()
    return before + (up.length === letter.length ? up : letter)
  }
  return String(value ?? "").replace(/\S+/g, (word) =>
    word.includes("@")
      ? word
      : word.replace(/(^|[-\u2013(."])(\p{L})/gu, upper).replace(/((?:^|-)\p{L}['\u2019])(\p{L})/gu, upper)
  )
}

/** Reads a name input's value capitalized, without moving the cursor when editing mid-name. */
export function nameInputValue(e) {
  const el = e.target
  const next = capitalizeName(el.value)
  if (next !== el.value && !e.nativeEvent?.isComposing) {
    const { selectionStart, selectionEnd } = el
    el.value = next
    el.setSelectionRange(selectionStart, selectionEnd)
  }
  return el.value
}
