import VIEWER_HASHES from 'viewer-hashes';
import type { ViewerModule } from './renderer';

/**
 * Loads the viewer files next to main.js. Each file is read once, checked
 * against the SHA-256 main.js was built with, and only then run: the
 * bytes checked are the bytes imported. A missing or changed file is an
 * error naming it; nothing else is tried.
 */
export class ViewerFiles {
	private readonly loaded = new Map<string, Promise<ViewerModule>>();

	constructor(
		private readonly read: (path: string) => Promise<ArrayBuffer>,
		private readonly dir: string,
		private readonly hashes: Record<string, string> = VIEWER_HASHES,
		private readonly run: (code: ArrayBuffer) => Promise<unknown> = importCode,
	) {}

	load(file: string): Promise<ViewerModule> {
		let module = this.loaded.get(file);
		if (!module) {
			module = this.verifyAndRun(file);
			this.loaded.set(file, module);
			// Not kept on failure, so a fixed file works on the next draw.
			module.catch(() => this.loaded.delete(file));
		}
		return module;
	}

	private async verifyAndRun(file: string): Promise<ViewerModule> {
		let code: ArrayBuffer;
		try {
			code = await this.read(`${this.dir}/${file}`);
		} catch {
			throw new Error(`${file} is missing from the plugin folder. Copy it there from the same build as main.js.`);
		}
		const hash = await sha256(code);
		if (hash !== this.hashes[file]) {
			throw new Error(
				`${file} in the plugin folder isn't the one main.js was built with, so it wasn't run. Copy it there from the same build as main.js.`,
			);
		}
		return (await this.run(code)) as ViewerModule;
	}
}

async function sha256(code: ArrayBuffer): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', code));
	return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Run an ES module from its bytes. */
async function importCode(code: ArrayBuffer): Promise<unknown> {
	const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
	try {
		// eslint-disable-next-line no-unsanitized/method -- the URL holds only the bytes whose SHA-256 was just checked
		return (await import(url)) as unknown;
	} finally {
		URL.revokeObjectURL(url);
	}
}
