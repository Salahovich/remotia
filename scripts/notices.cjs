// Writes THIRD-PARTY-NOTICES.md from the packages that end up in the app. Run with: npm run notices
const { existsSync, readdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const root = join(__dirname, '..')
/** Built into the window, so npm counts them as development packages. */
const BUNDLED = ['react', 'react-dom', 'scheduler', 'lucide-react', 'uqr', '@fontsource-variable/dm-sans']

const { packages } = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
const shipped = Object.entries(packages)
  .filter(([path, { dev }]) => path && (!dev || BUNDLED.includes(path.replace('node_modules/', ''))))
  .filter(([path]) => existsSync(join(root, path, 'package.json')))
  .map(([path]) => {
    const { name, version, license } = JSON.parse(readFileSync(join(root, path, 'package.json'), 'utf8'))
    const file = readdirSync(join(root, path)).find((entry) => /^(licen[cs]e|copying)/i.test(entry))
    const text = file && readFileSync(join(root, path, file), 'utf8').replaceAll('\r', '').trim()
    return { name, version, license, text }
  })
  .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))

/** Packages of one family share their licence text. */
const byText = Map.groupBy(shipped, ({ license, text }) => text ?? `Licensed under ${license}. The package has no licence file.`)
const sections = [...byText].map(
  ([text, users]) =>
    `## ${users.map(({ name, version }) => `${name} ${version}`).join(', ')}\n\n${users[0].license}\n\n\`\`\`text\n${text}\n\`\`\``,
)
const head = readFileSync(join(root, 'assets/notices.md'), 'utf8').trim()
writeFileSync(join(root, 'THIRD-PARTY-NOTICES.md'), `${head}\n\n${sections.join('\n\n')}\n`)
console.log(`${shipped.length} packages`)
