/*
 * Plain text helpers for spotting and formatting links.
 * No Obsidian imports, so this file can be tested on its own.
 */

const URL_START = /^(https?:\/\/|www\.)/i;
const IMAGE_EXTENSION = /\.(gif|jpe?g|tiff?|png|webp|avif|svg|bmp|tga|psd|ai)$/i;
const MARKDOWN_LINK = /\[([^[\]]*)\]\(([^()\s]+)\)/g;
const BARE_URL = /(?:https?:\/\/|www\.)\S+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?'"]+$/;

/** Add `https://` to links that start with `www.`. */
export function normalizeUrl(text: string): string {
	const trimmed = text.trim();
	return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** True for a single web address such as `https://example.com/page` or `www.example.com`. */
export function isUrl(text: string): boolean {
	const trimmed = text.trim();
	if (!URL_START.test(trimmed) || /\s/.test(trimmed)) return false;
	try {
		return new URL(normalizeUrl(trimmed)).hostname.includes('.');
	} catch {
		return false;
	}
}

/** True when the address points straight at an image file. */
export function isImageUrl(text: string): boolean {
	try {
		return IMAGE_EXTENSION.test(new URL(normalizeUrl(text)).pathname);
	} catch {
		return false;
	}
}

export function hostnameOf(url: string): string {
	try {
		return new URL(normalizeUrl(url)).hostname;
	} catch {
		return url;
	}
}

/** Last part of the address path, used as the title for files such as PDFs. */
export function fileNameOf(url: string): string {
	try {
		const parts = new URL(normalizeUrl(url)).pathname.split('/');
		const name = parts.pop() || parts.pop();
		return name ? decodeURIComponent(name) : hostnameOf(url);
	} catch {
		return 'File';
	}
}

/** Split a comma or line separated blocklist into entries. */
export function parseBlocklist(blocklist: string): string[] {
	return blocklist
		.split(/,|\n/)
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0);
}

export function isBlocked(url: string, blocklist: string): boolean {
	return parseBlocklist(blocklist).some((entry) => url.includes(entry));
}

/** Escape characters that would break the link text or format it. */
export function escapeMarkdown(text: string): string {
	return text
		.replace(/\\([*_`~\\[\]])/g, '$1')
		.replace(/([*_`|<>~\\[\]])/g, '\\$1');
}

/*
 * Titles of "checking your browser" pages that bot protection sends to
 * requests that can't run its JavaScript, instead of the real page.
 */
const CHALLENGE_TITLES = [
	/checking (if the site connection is secure|your browser)/i,
	/^just a moment/i,
	/attention required/i,
	/verify(ing)? (that )?you are (a )?human/i,
	/are you a robot/i,
	/^(security|browser) (check|verification)/i,
	/ddos-guard/i,
	/^one more step/i,
	/^please wait/i,
];

/** True for the title of a bot-check page rather than a real one. */
export function isChallengeTitle(title: string): boolean {
	return CHALLENGE_TITLES.some((pattern) => pattern.test(title.trim()));
}

/** Put a page title on one line and remove extra spaces. */
export function cleanTitle(title: string): string {
	return title.replace(/\s+/g, ' ').trim();
}

/** Cut a title longer than `max` characters to `max` characters plus "...". 0 means no limit. */
export function shortenTitle(title: string, max: number): string {
	if (max <= 0 || title.length <= max) return title;
	return `${title.slice(0, max)}...`;
}

export interface LinkInLine {
	/** Character offset where the link starts in the line. */
	from: number;
	/** Character offset just after the link ends. */
	to: number;
	url: string;
}

/**
 * Find the link at character `ch` of `line`: a markdown link
 * `[text](url)` first, otherwise a bare web address.
 */
export function findLinkAt(line: string, ch: number): LinkInLine | null {
	for (const match of line.matchAll(MARKDOWN_LINK)) {
		const from = match.index;
		const to = from + match[0].length;
		const url = match[2] ?? '';
		if (from <= ch && ch <= to && isUrl(url)) return { from, to, url };
	}

	for (const match of line.matchAll(BARE_URL)) {
		const url = trimUrlEnd(match[0]);
		const from = match.index;
		const to = from + url.length;
		if (from <= ch && ch <= to && isUrl(url)) return { from, to, url };
	}

	return null;
}

/** Drop punctuation and unmatched closing brackets that end a sentence, not the address. */
function trimUrlEnd(url: string): string {
	let result = url.replace(TRAILING_PUNCTUATION, '');
	while (
		result.endsWith(')') &&
		countOf(result, ')') > countOf(result, '(')
	) {
		result = result.slice(0, -1).replace(TRAILING_PUNCTUATION, '');
	}
	return result;
}

function countOf(text: string, char: string): number {
	return text.split(char).length - 1;
}
