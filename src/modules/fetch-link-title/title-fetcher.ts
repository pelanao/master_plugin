import { requestUrl } from 'obsidian';
import { browserPageTitle, canUseBrowser } from './browser-title';
import { fileNameOf, hostnameOf, isChallengeTitle, normalizeUrl } from './url';

export interface FetchTitleOptions {
	/**
	 * When the quick fetch gets a bot-check page or no title, load the
	 * page in a hidden browser window instead (desktop only).
	 */
	useBrowser: boolean;
}

/**
 * Sites that answered the quick fetch with a bot-check page. Their links
 * go straight to the hidden window, until Obsidian restarts.
 */
const sitesNeedingBrowser = new Set<string>();

/**
 * Find a page's title. Returns an empty string when there's none to be
 * had: the page can't be reached, or only a bot-check page comes back.
 *
 * First a quick fetch of the page's HTML with Obsidian's `requestUrl`
 * (not limited by browser CORS rules, works on mobile), which runs no
 * page code and takes a fraction of a second. Only if that gets a
 * bot-check page or no title, and `useBrowser` is on, the page is loaded
 * in a hidden browser window, which takes a few seconds.
 */
export async function fetchPageTitle(
	url: string,
	options: FetchTitleOptions,
): Promise<string> {
	const target = normalizeUrl(url);
	const site = hostnameOf(target);
	const browser = options.useBrowser && canUseBrowser();

	if (browser && sitesNeedingBrowser.has(site)) {
		return browserPageTitle(target);
	}

	const quick = await quickTitle(target);
	if (quick.kind !== 'html') return quick.title;

	if (quick.title && !isChallengeTitle(quick.title)) return quick.title;
	if (quick.title) sitesNeedingBrowser.add(site); // It was a bot-check page.

	if (browser) {
		const title = await browserPageTitle(target);
		if (title) return title;
	}
	// A page without a title is named by its address, as before. A bot-check
	// page gets no title at all, which is better than a misleading one.
	return quick.title === null ? target : '';
}

type QuickResult =
	/** A web page; `title` is null if it had none. */
	| { kind: 'html'; title: string | null }
	/** A file, an error or no answer; `title` is final. */
	| { kind: 'final'; title: string };

async function quickTitle(target: string): Promise<QuickResult> {
	// Ask for the headers first, so a PDF or video isn't downloaded just to
	// find out it has no title. Some sites refuse HEAD requests; then this
	// is skipped and the page is fetched anyway.
	const headType = await contentTypeFromHead(target);
	if (headType !== null && !isHtml(headType)) {
		return { kind: 'final', title: fileNameOf(target) };
	}

	try {
		const response = await requestUrl({ url: target, throw: false });
		const contentType = header(response.headers, 'content-type');
		if (contentType && !isHtml(contentType)) {
			return { kind: 'final', title: fileNameOf(target) };
		}
		const title = titleFromHtml(response.text);
		// Bot protection often answers with an error status and a check page.
		if (response.status >= 400 && !(title && isChallengeTitle(title))) {
			return { kind: 'final', title: '' };
		}
		return { kind: 'html', title };
	} catch (error) {
		console.error(`Fetch link title: couldn't load ${target}`, error);
		return { kind: 'final', title: '' };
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
