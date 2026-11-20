import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'export-plugin.mjs',
		'export',
		'versions.json',
		'main.js',
		'viewer-*.js',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
		// Tests run in Node, not Obsidian; see tests/run.mjs.
		'tests',
		// Other writers' git worktrees; each is linted in its own folder.
		'.claude/worktrees',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mts', 'manifest.json'],
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
);
