import { build } from 'esbuild'
import { PNG } from 'pngjs'
import { readFileSync, writeFileSync } from 'node:fs'
const notices = ['react', 'react-dom', 'scheduler', 'lucide-react', '@fontsource-variable/public-sans'].map(
  (name) => name + '\n' + readFileSync('node_modules/' + name + '/LICENSE', 'utf8'),
)
writeFileSync('dist/THIRD_PARTY_NOTICES.txt', notices.join('\n\n'))
await build({
  entryPoints: ['src/content.ts', 'src/worker.ts'],
  bundle: true,
  minify: true,
  outdir: 'dist',
  target: 'chrome116',
})
// Keep the deep red toolbar mark legible at small sizes using supersampling.
for (const n of [16, 32, 48, 128]) {
  const png = new PNG({ width: n, height: n })
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let a = 0,
        w = 0
      for (let i = 0; i < 16; i++) {
        const u = ((x + ((i % 4) + 0.5) / 4) * 32) / n,
          v = ((y + (Math.floor(i / 4) + 0.5) / 4) * 32) / n
        if (Math.hypot(Math.max(Math.abs(u - 16) - 8, 0), Math.max(Math.abs(v - 16) - 8, 0)) > 8) continue
        a++
        if (
          (v >= 7 && v < 10 && u >= 7 && u < 25) ||
          (u > 7 && u < 22 && Math.abs(v - (u < 14 ? u + 8 : 36 - u)) < 2.2)
        )
          w++
      }
      png.data.set(
        [160, 35, 55].map((c) => c + ((255 - c) * w) / (a || 1)).concat(Math.round((a * 255) / 16)),
        4 * (y * n + x),
      )
    }
  writeFileSync('dist/icon' + n + '.png', PNG.sync.write(png))
}
