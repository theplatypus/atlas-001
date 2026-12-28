/**
 * The spaces French sets that no line may break at: before `:`, `;`, `?`, `!`,
 * `%` and inside « », between the thousands of a number, and before a unit.
 * Texts are written with plain spaces and pass through here.
 */
export function spaced(text: string): string {
	return text
		.replace(/ (?=[:;?!%»])|(?<=«) /g, '\u00a0')
		.replace(/(?<=\d) (?=\d{3}(?!\d))/g, '\u202f')
		.replace(/(?<=\d) (?=(?:°C|km|cm|mm|m|ms|ans?|Ma)(?![\p{L}\d]))/gu, '\u00a0');
}
