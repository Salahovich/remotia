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
}
