import { App, getFrontMatterInfo, Notice, parseYaml, TFile } from 'obsidian';

/*
 * Entry guard: Obsidian rewrites the whole frontmatter to set one property,
 * so each date write is checked for anything else it removed. It only
 * warns: restoring here could overwrite typing done since the write.
 */

/** Each property (`tags`), each value or list item (`tags: "a"`), and each nonempty body line of a note. */
export function entries(text: string, skipKeys: readonly string[] = []): string[] {
	const info = getFrontMatterInfo(text);
	const out: string[] = [];
	const frontmatter = (info.exists ? parseYaml(info.frontmatter) : null) as Record<string, unknown> | null;
	for (const [key, value] of Object.entries(frontmatter ?? {})) {
		if (!skipKeys.includes(key)) addEntries(key, value, out);
	}
	for (const line of text.slice(info.contentStart).split('\n')) if (line) out.push(`body: ${line}`);
	return out;
}

function addEntries(path: string, value: unknown, out: string[]): void {
	out.push(path);
	if (Array.isArray(value)) for (const item of value) addValue(path, item, out);
	else addValue(path, value, out);
}

function addValue(path: string, value: unknown, out: string[]): void {
	if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
		for (const [key, inner] of Object.entries(value)) addEntries(`${path}.${key}`, inner, out);
	} else if (value != null) {
		out.push(`${path}: ${JSON.stringify(value)}`);
	}
}

/** Entries of `before` that `after` no longer has, counting repeats. */
export function missingEntries(before: readonly string[], after: readonly string[]): string[] {
	const left = new Map<string, number>();
	for (const entry of after) left.set(entry, (left.get(entry) ?? 0) + 1);
	return before.filter((entry) => {
		const count = left.get(entry) ?? 0;
		left.set(entry, count - 1);
		return count <= 0;
	});
}

const LISTED = 5;

const ORDER = ['created', 'modified', 'aliases'];

/** Puts the properties in ORDER in that order, in the places they take up now; the others stay where they are. */
export function sortProperties(frontmatter: Record<string, unknown>): void {
	const before = { ...frontmatter };
	const sorted = ORDER.filter((key) => key in before);
	for (const key of Object.keys(before)) {
		const next = ORDER.includes(key) ? sorted.shift()! : key;
		delete frontmatter[next]; // Set again, a key goes last.
		frontmatter[next] = before[next];
	}
}

/** `processFrontMatter`, with the properties sorted, then a warning if it removed anything but `keys`, the properties `change` sets. */
export async function writeFrontmatter(
	app: App,
	file: TFile,
	keys: readonly string[],
	change: (frontmatter: Record<string, unknown>) => void,
): Promise<void> {
	const before = await app.vault.read(file);
	await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
		change(frontmatter);
		sortProperties(frontmatter);
	});
	const missing = missingEntries(entries(before, keys), entries(await app.vault.read(file), keys));
	if (missing.length === 0) return;
	const listed = missing.slice(0, LISTED).join('\n') + (missing.length > LISTED ? `\n…and ${missing.length - LISTED} more` : '');
	new Notice(`Writing the date to ${file.basename} removed:\n${listed}\nRestore it with File recovery.`, 0);
}
