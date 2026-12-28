// The narrow page plays the tall version of the film
if (matchMedia('(max-width: 640px)').matches) document.getElementById('film').poster = 'film-tall.jpg'

// The installer only helps on Windows. Everywhere else, offer to take the page there.
const get = document.getElementById('get')
const note = document.getElementById('note')
if (!/win/i.test(navigator.userAgentData?.platform || navigator.platform)) {
  get.textContent = navigator.share ? 'Send this page to your PC' : 'Copy the link'
  note.textContent = 'Remotia runs on Windows 10 and 11. Open this page there to download it.'
  get.addEventListener('click', async (event) => {
    event.preventDefault()
    const url = location.href.split('#')[0]
    try {
      if (navigator.share) return await navigator.share({ title: document.title, url })
      await navigator.clipboard.writeText(url)
      note.textContent = 'Link copied. Open it on your PC.'
    } catch (error) {
      if (error.name !== 'AbortError') note.textContent = `Open ${url} on your PC.`
    }
  })
} else {
  // Asked from GitHub, so that it is right after every release
  fetch('https://api.github.com/repos/Salahovich/remotia/releases/latest')
    .then((answer) => (answer.ok ? answer.json() : Promise.reject(answer.status)))
    .then(({ tag_name: tag, assets }) => {
      const { size } = assets.find(({ name }) => name === 'Remotia-Setup.exe')
      document.getElementById('release').textContent = `, version ${tag.replace('v', '')}, ${Math.round(size / 1e6)}\u00a0MB`
    })
    .catch(() => {})
}
