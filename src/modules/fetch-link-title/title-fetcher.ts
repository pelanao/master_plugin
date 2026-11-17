import { requestUrl } from 'obsidian';
import { fileNameOf, normalizeUrl } from './url';

/**
 * Download a page and read its title. Returns an empty string when the
 * page can't be reached.
 *
 * Uses Obsidian's `requestUrl`, which isn't limited by browser CORS rules
 * and works on desktop and mobile.
 */
export async function fetchPageTitle(url: string): Promise<string> {
	const target = normalizeUrl(url);

	// Ask for the headers first, so a PDF or video isn't downloaded just to
	// find out it has no title. Some sites refuse HEAD requests; then this
	// is skipped and the page is fetched anyway.
	const headType = await contentTypeFromHead(target);
	if (headType !== null && !isHtml(headType)) return fileNameOf(target);

	try {
		const response = await requestUrl({ url: target, throw: false });
		if (response.status >= 400) return '';
		const contentType = header(response.headers, 'content-type');
		if (contentType && !isHtml(contentType)) return fileNameOf(target);
		return titleFromHtml(response.text) ?? target;
	} catch (error) {
		console.error(`Fetch link title: couldn't load ${target}`, error);
		return '';
	}
}

/**
 * Read a title from page HTML: the `<title>` element, then its
 * `no-title` attribute (used by some script-built sites), then the
 * Open Graph `og:title` tag.
 */
export function titleFromHtml(html: string): string | null {
	const doc = new DOMParser().parseFromString(html, 'text/html');
	const titleEl = doc.querySelector('title');

	const candidates = [
		titleEl?.textContent,
		titleEl?.getAttribute('no-title'),
		doc
			.querySelector('meta[property="og:title"], meta[name="og:title"]')
			?.getAttribute('content'),
	];
	for (const candidate of candidates) {
		const text = candidate?.trim();
		if (text) return text;
	}
	return null;
}

async function contentTypeFromHead(url: string): Promise<string | null> {
	try {
		const response = await requestUrl({
			url,
			method: 'HEAD',
			throw: false,
		});
		if (response.status >= 400) return null;
		return header(response.headers, 'content-type');
	} catch {
		return null;
	}
}

function isHtml(contentType: string): boolean {
	return /text\/html|application\/xhtml/i.test(contentType);
}

function header(headers: Record<string, string>, name: string): string | null {
	const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
	return key ? (headers[key] ?? null) : null;
}
