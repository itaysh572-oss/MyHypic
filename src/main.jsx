import { Component } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

// If something does go wrong, show what happened instead of a blank page, so it can be reported and fixed.
class Guard extends Component {
  state = { err: null }
  static getDerivedStateFromError(err) { return { err } }
  componentDidCatch(err) { console.error(err) }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div style={{ padding: 24, color: '#fff', fontSize: 14, lineHeight: 1.5 }}>
        <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>Something went wrong</div>
        <div style={{ color: '#8e8e93', marginBottom: 16, wordBreak: 'break-word' }}>{String(this.state.err?.message || this.state.err)}</div>
        <button onClick={() => location.reload()} style={{ background: '#fff', color: '#000', borderRadius: 999, padding: '10px 20px', fontWeight: 600 }}>Reload</button>
      </div>
    )
  }
}
createRoot(document.getElementById('root')).render(<Guard><App /></Guard>)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))
}
