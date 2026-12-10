/**
 * `feld`: Schlüssel des Werte-Felds; markiert den Wert fürs Bearbeiten auf der Seite (#337).
 * `links` (#410): die Einträge eines Felds mit „als Link“, je { Text, Href? }; mit Href
 * führt ein Eintrag zur Ergebnisseite, zu den anderen Werken mit diesem Wert.
 */
export function Eigenschaft({ titel, wert, feld, links }) {
  return (
    wert &&
    wert !== "-" && (
      <p className="py-1">
        <span className="font-semibold text-gray-500 dark:text-gray-400">{titel}: </span>
        {links ? links.map((l, i) => <span key={i}>{i > 0 && ", "}
          {l.Href ? <a className="text-blue-800 dark:text-blue-400 hover:underline" href={l.Href}
                       title={`Alle Werke mit „${l.Text}“`}>{l.Text}</a> : l.Text}
        </span>)
          : feld ? <span data-feld={feld}>{wert}</span> : wert}
      </p>
    )
  );
}

export function EigenschaftMitLink({ titel, wert, href }) {
  return (
    wert &&
    wert !== "-" && (
      <p className="py-1">
        <span className="font-semibold text-gray-500 dark:text-gray-400">{titel}: </span>

        <a className="text-blue-800 dark:text-blue-400" href={href}>
          {" "}
          {wert}
        </a>
      </p>
    )
  );
}
