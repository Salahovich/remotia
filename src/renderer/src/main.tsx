import '@fontsource-variable/dm-sans'
import { createRoot } from 'react-dom/client'
import type { RemotiaApi } from '../../shared/types'
import { App } from './App'
import './styles.css'

declare global {
  interface Window {
    remotia: RemotiaApi
  }
}

createRoot(document.getElementById('root')!).render(<App />)
