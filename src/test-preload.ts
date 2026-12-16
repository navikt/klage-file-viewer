import { mock } from 'bun:test';
import { createRequire } from 'node:module';

// Bun replaces `undici` with a built-in shim that lacks `interceptors.decompress`, which jsdom >= 31.1.0 requires.
const require = createRequire(import.meta.url);
mock.module('undici', () => require(require.resolve('undici/index.js')));

const { JSDOM } = await import('jsdom'); // happy-dom does not support parsing XML from Excel files.

const { DOMParser } = new JSDOM('').window;

globalThis.DOMParser = DOMParser as unknown as typeof globalThis.DOMParser;
