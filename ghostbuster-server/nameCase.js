/** Capitalizes the first letter of every word in a person's name: "mary-jane o'brien" -> "Mary-Jane O'Brien".
 * Other letters keep their case (McDonald, DeShawn), and email addresses are left alone. */
function capitalizeName(value) {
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

module.exports = { capitalizeName }
