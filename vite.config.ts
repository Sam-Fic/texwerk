import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * pdf.js needs CMap tables (for CID fonts such as XeLaTeX/ctex Fandol subsets),
 * standard fonts and decoder WASM binaries at runtime. Vite does not copy them
 * from node_modules on its own; without cmaps, CJK glyphs silently fail to load
 * (`Ensure that the cMapUrl API parameter is provided`) and render blank.
 */
function copyPdfJsAssets(): Plugin {
  return {
    name: 'texwerk-copy-pdfjs-assets',
    closeBundle() {
      const root = resolve(__dirname, 'node_modules/pdfjs-dist');
      const out = resolve(__dirname, 'dist/client');
      for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
        const src = resolve(root, dir);
        if (!existsSync(src)) continue;
        const dest = resolve(out, dir);
        mkdirSync(dest, { recursive: true });
        cpSync(src, dest, { recursive: true });
      }
    },
  };
}

/**
 * y-codemirror.next hands remote cursors to Yjs as raw JSON. A caret at the
 * very end of a document serializes without its `item` field, and Yjs then
 * dereferences undefined — crashing the remote-selection plugin in every
 * other participant's editor. Parse the JSON properly first.
 */
function fixRemoteCursors(): Plugin {
  return {
    name: 'texwerk-fix-y-codemirror-cursors',
    transform(code, id) {
      if (!id.includes('y-codemirror.next') || !id.endsWith('y-remote-selections.js')) return null;
      const fixed = code
        .replace('Y.createAbsolutePositionFromRelativePosition(cursor.anchor, ydoc)', 'Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(cursor.anchor), ydoc)')
        .replace('Y.createAbsolutePositionFromRelativePosition(cursor.head, ydoc)', 'Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(cursor.head), ydoc)');
      if (fixed === code) this.error('y-codemirror cursor fix no longer applies — check the library version');
      return fixed;
    },
  };
}

/** The browser client. `npm run build` emits dist/client, which the server serves. */
export default defineConfig({
  root: resolve(__dirname, 'src/client'),
  plugins: [fixRemoteCursors(), copyPdfJsAssets()],
  base: './',
  resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  build: {
    outDir: resolve(__dirname, 'dist/client'),
    emptyOutDir: true,
    assetsDir: 'app',
    chunkSizeWarningLimit: 3000,
  },
  server: {
    port: 5811,
    proxy: {
      '/ws': { target: 'ws://localhost:5810', ws: true },
      '/api': 'http://localhost:5810',
      '/raw': 'http://localhost:5810',
      '/pdf': 'http://localhost:5810',
      '/texwerk-connect.mjs': 'http://localhost:5810',
    },
  },
});
